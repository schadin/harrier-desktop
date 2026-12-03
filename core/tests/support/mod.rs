//! Общие помощники тестов P3: mock HTTP, вход и ожидание фаз sync.

#![allow(dead_code)]

use std::sync::{Arc, Mutex};
use std::time::Duration;

use harrier_core::{
    HarrierCore, LoginResponseView, Snapshot, SnapshotStore, Subscription, SyncPhase, SyncView,
};
use serde_json::{json, Value};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

/// Идентификатор пользователя в ответах mock-сервера.
pub const USER_ID: &str = "@alice:example.org";
/// Идентификатор устройства в ответах mock-сервера.
pub const DEVICE_ID: &str = "HARRIERDEVICE";
/// Токен доступа в ответах mock-сервера.
pub const ACCESS_TOKEN: &str = "syt_harrier_secret_access_token";
/// Пароль, который используют тесты входа.
pub const PASSWORD: &str = "correct-horse-battery-staple";
/// Путь списка способов входа.
pub const LOGIN_PATH: &str = "/_matrix/client/v3/login";
/// Путь выхода из сессии.
pub const LOGOUT_PATH: &str = "/_matrix/client/v3/logout";
/// Путь проверки версий сервера.
pub const VERSIONS_PATH: &str = "/_matrix/client/versions";
/// Путь упрощённого sliding sync.
pub const SLIDING_SYNC_PATH: &str = "/_matrix/client/unstable/org.matrix.simplified_msc3575/sync";
/// Путь обычного sync.
pub const SYNC_PATH: &str = "/_matrix/client/v3/sync";

/// Поднимает пустой mock-сервер.
pub async fn start_server() -> MockServer {
    MockServer::start().await
}

/// Поднимает сервер с полным набором обработчиков для входа и sync.
pub async fn matrix_server() -> MockServer {
    let server = start_server().await;
    mount_versions(&server).await;
    mount_sync(&server).await;
    mount_login_ok(&server).await;
    server
}

/// Отвечает на проверку версий и объявляет поддержку sliding sync.
pub async fn mount_versions(server: &MockServer) {
    Mock::given(method("GET"))
        .and(path(VERSIONS_PATH))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "versions": ["v1.10", "v1.11"],
            "unstable_features": {
                "org.matrix.simplified_msc3575": true,
            },
        })))
        .mount(server)
        .await;
}

/// Отвечает на запросы sync пустым результатом.
pub async fn mount_sync(server: &MockServer) {
    let sliding = json!({
        "pos": "1",
        "lists": {
            "all_rooms": { "count": 0 },
        },
    });

    Mock::given(method("POST"))
        .and(path(SLIDING_SYNC_PATH))
        .respond_with(ResponseTemplate::new(200).set_body_json(sliding))
        .mount(server)
        .await;

    Mock::given(method("GET"))
        .and(path(SYNC_PATH))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "next_batch": "1",
            "rooms": {},
            "to_device": { "events": [] },
        })))
        .mount(server)
        .await;
}

/// Отвечает на успешный вход.
pub async fn mount_login_ok(server: &MockServer) {
    Mock::given(method("POST"))
        .and(path(LOGIN_PATH))
        .respond_with(ResponseTemplate::new(200).set_body_json(login_body()))
        .mount(server)
        .await;
}

/// Отвечает на выход из сессии.
pub async fn mount_logout_ok(server: &MockServer) {
    Mock::given(method("POST"))
        .and(path(LOGOUT_PATH))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
        .mount(server)
        .await;
}

/// Тело успешного ответа входа.
pub fn login_body() -> Value {
    json!({
        "user_id": USER_ID,
        "access_token": ACCESS_TOKEN,
        "device_id": DEVICE_ID,
        "home_server": "example.org",
    })
}

/// Выполняет вход по паролю на mock-сервере.
pub async fn login(core: &HarrierCore, server: &MockServer) -> LoginResponseView {
    core.login_password(&server.uri(), "alice", PASSWORD, Some("Harrier test"))
        .await
        .expect("вход по паролю должен пройти")
}

/// Возвращает запросы, путь которых совпадает с `url_path`.
pub async fn requests_to(server: &MockServer, url_path: &str) -> Vec<wiremock::Request> {
    server
        .received_requests()
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|request| request.url.path() == url_path)
        .collect()
}

/// Возвращает число запросов sync.
pub async fn sync_request_count(server: &MockServer) -> usize {
    requests_to(server, SLIDING_SYNC_PATH).await.len() + requests_to(server, SYNC_PATH).await.len()
}

/// Разбирает тело запроса как JSON.
pub fn body_json(request: &wiremock::Request) -> Value {
    serde_json::from_slice(&request.body).unwrap_or_else(|error| {
        panic!(
            "тело запроса должно быть JSON: {error}\n{}",
            String::from_utf8_lossy(&request.body)
        )
    })
}

/// Возвращает значение заголовка запроса.
pub fn header<'a>(request: &'a wiremock::Request, name: &str) -> Option<&'a str> {
    request
        .headers
        .get(name)
        .and_then(|value| value.to_str().ok())
}

/// Свободный порт без слушателя. Нужен для ошибки сети.
pub fn unused_base_url() -> String {
    let listener =
        std::net::TcpListener::bind("127.0.0.1:0").expect("свободный порт должен открыться");
    let address = listener
        .local_addr()
        .expect("локальный адрес должен читаться");
    drop(listener);
    format!("http://{address}")
}

/// Журнал снимков sync из подписки.
#[derive(Clone, Default)]
pub struct PhaseLog {
    snapshots: Arc<Mutex<Vec<Snapshot<SyncView>>>>,
}

impl PhaseLog {
    /// Добавляет подписчика к хранилищу. Подписку нужно держать живой.
    pub fn attach(store: &SnapshotStore<SyncView>) -> (Self, Subscription) {
        let log = Self::default();
        let sink = Arc::clone(&log.snapshots);
        let subscription = store.subscribe(move |snapshot| {
            sink.lock()
                .unwrap_or_else(|error| error.into_inner())
                .push(snapshot);
        });
        (log, subscription)
    }

    /// Возвращает накопленные снимки.
    pub fn snapshots(&self) -> Vec<Snapshot<SyncView>> {
        self.snapshots
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    }

    /// Возвращает последовательность фаз.
    pub fn phases(&self) -> Vec<SyncPhase> {
        self.snapshots()
            .into_iter()
            .map(|snapshot| snapshot.value.phase)
            .collect()
    }

    /// Возвращает номер первого снимка с фазой.
    pub fn position(&self, phase: SyncPhase) -> Option<usize> {
        self.phases().iter().position(|seen| *seen == phase)
    }
}

/// Ждёт фазу sync и возвращает её снимок.
pub async fn wait_for_phase(
    store: &SnapshotStore<SyncView>,
    phase: SyncPhase,
) -> Snapshot<SyncView> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(20);

    loop {
        let snapshot = store.get();
        if snapshot.value.phase == phase {
            return snapshot;
        }

        if tokio::time::Instant::now() >= deadline {
            panic!(
                "sync не дошёл до фазы {phase:?}. Текущая фаза {:?}, ошибка {:?}",
                snapshot.value.phase, snapshot.value.error
            );
        }

        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// Ждёт появления записи в журнале и возвращает ошибку, если фаза не наступила.
pub async fn expect_phase_timeout(
    store: &SnapshotStore<SyncView>,
    phase: SyncPhase,
) -> Option<String> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);

    loop {
        let snapshot = store.get();
        if snapshot.value.phase == phase {
            return None;
        }
        if tokio::time::Instant::now() >= deadline {
            return Some(format!(
                "не дождались фазы {phase:?}, сейчас {:?}",
                snapshot.value.phase
            ));
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// Пауза, чтобы увидеть отсутствие новых запросов и событий.
pub async fn settle() {
    tokio::time::sleep(Duration::from_millis(700)).await;
}
