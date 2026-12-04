//! Общие помощники тестов P3: mock HTTP, вход и ожидание фаз sync.

#![allow(dead_code)]

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use harrier_core::{
    HarrierCore, LoginResponseView, RoomSummaryView, Snapshot, SnapshotStore, Subscription,
    SyncPhase, SyncView,
};
use serde_json::{json, Value};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, Request, ResponseTemplate};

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

/// Отвечает на проверку версий без поддержки sliding sync.
pub async fn mount_versions_without_sliding_sync(server: &MockServer) {
    Mock::given(method("GET"))
        .and(path(VERSIONS_PATH))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "versions": ["v1.10", "v1.11"],
            "unstable_features": {},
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

/// Комната с membership `join` в исходной фикстуре.
pub const JOINED_ROOM: &str = "!joined:example.org";
/// Комната с membership `invite` в исходной фикстуре.
pub const INVITED_ROOM: &str = "!invited:example.org";
/// Комната с membership `leave` в исходной фикстуре.
pub const LEFT_ROOM: &str = "!left:example.org";
/// Личный диалог из канала `m.direct`.
pub const DIRECT_ROOM: &str = "!dm:example.org";
/// Пространство из `m.room.create` с типом `m.space`.
pub const SPACE_ROOM: &str = "!space:example.org";
/// Комната без событий и без времени активности.
pub const EMPTY_ROOM: &str = "!empty:example.org";
/// Дочерняя комната пространства.
pub const CHILD_ROOM: &str = "!child:example.org";
/// Второй участник комнат фикстуры.
pub const BOB: &str = "@bob:example.org";
/// Метка времени события в фикстуре.
pub const ACTIVITY_TS: i64 = 1_700_000_000_000;

/// Полное событие состояния для поля `required_state`.
pub fn state_event(
    event_id: &str,
    event_type: &str,
    state_key: &str,
    sender: &str,
    content: Value,
) -> Value {
    json!({
        "content": content,
        "event_id": event_id,
        "origin_server_ts": ACTIVITY_TS,
        "sender": sender,
        "state_key": state_key,
        "type": event_type,
    })
}

/// Событие состояния для поля `invite_state` без полной истории.
pub fn stripped_event(event_type: &str, state_key: &str, sender: &str, content: Value) -> Value {
    json!({
        "content": content,
        "sender": sender,
        "state_key": state_key,
        "type": event_type,
    })
}

/// Событие таймлайна с заданной меткой времени.
pub fn timeline_event(event_id: &str, sender: &str, origin_server_ts: i64) -> Value {
    json!({
        "content": { "body": "Привет", "msgtype": "m.text" },
        "event_id": event_id,
        "origin_server_ts": origin_server_ts,
        "sender": sender,
        "type": "m.room.message",
    })
}

/// Ответ sliding sync с комнатами и позицией из аргументов.
pub fn rooms_response(pos: &str, rooms: Value, account_data: Value) -> Value {
    json!({
        "pos": pos,
        "lists": {
            "all_rooms": { "count": 6 },
        },
        "rooms": rooms,
        "extensions": {
            "account_data": { "global": account_data },
        },
    })
}

/// Комнаты исходной фикстуры sliding sync.
pub fn initial_rooms() -> Value {
    json!({
        JOINED_ROOM: {
            "initial": true,
            "bump_stamp": 6,
            "is_dm": false,
            "joined_count": 2,
            "notification_count": 3,
            "highlight_count": 1,
            "required_state": [
                state_event("$joined-name", "m.room.name", "", USER_ID, json!({ "name": "General" })),
                state_event("$joined-create", "m.room.create", "", USER_ID, json!({
                    "type": "org.matrix.msc3417.call",
                    "room_version": "10",
                })),
                state_event("$joined-topic", "m.room.topic", "", USER_ID, json!({
                    "topic": "Discuss Harrier",
                })),
                state_event("$joined-join-rules", "m.room.join_rules", "", USER_ID, json!({
                    "join_rule": "public",
                })),
                state_event("$joined-encryption", "m.room.encryption", "", USER_ID, json!({
                    "algorithm": "m.megolm.v1.aes-sha2",
                })),
                state_event("$joined-alice", "m.room.member", USER_ID, USER_ID, json!({
                    "membership": "join",
                })),
                state_event("$joined-bob", "m.room.member", BOB, BOB, json!({
                    "membership": "join",
                })),
            ],
        },
        INVITED_ROOM: {
            "initial": true,
            "bump_stamp": 5,
            "invite_state": [
                stripped_event("m.room.member", USER_ID, BOB, json!({ "membership": "invite" })),
                stripped_event("m.room.name", "", BOB, json!({ "name": "Invited" })),
            ],
        },
        LEFT_ROOM: {
            "initial": true,
            "bump_stamp": 4,
            "required_state": [
                state_event("$left-name", "m.room.name", "", USER_ID, json!({ "name": "Left" })),
                state_event("$left-member", "m.room.member", USER_ID, USER_ID, json!({
                    "membership": "leave",
                })),
            ],
        },
        DIRECT_ROOM: {
            "initial": true,
            "bump_stamp": 3,
            "is_dm": true,
            "required_state": [
                state_event("$dm-name", "m.room.name", "", USER_ID, json!({ "name": "Alice" })),
            ],
        },
        SPACE_ROOM: {
            "initial": true,
            "bump_stamp": 2,
            "required_state": [
                state_event("$space-name", "m.room.name", "", USER_ID, json!({ "name": "Team" })),
                state_event("$space-create", "m.room.create", "", USER_ID, json!({
                    "type": "m.space",
                    "room_version": "12",
                })),
                state_event("$space-child", "m.space.child", CHILD_ROOM, USER_ID, json!({
                    "via": ["example.org"],
                })),
            ],
        },
        EMPTY_ROOM: {
            "initial": true,
            "bump_stamp": 1,
            "required_state": [
                state_event("$empty-name", "m.room.name", "", USER_ID, json!({ "name": "Empty" })),
            ],
        },
    })
}

/// Глобальные account data исходной фикстуры.
pub fn initial_account_data() -> Value {
    json!([
        { "type": "m.direct", "content": { BOB: [DIRECT_ROOM] } },
        {
            "type": "m.push_rules",
            "content": {
                "global": {
                    "override": [
                        { "rule_id": JOINED_ROOM, "actions": ["dont_notify"] },
                    ],
                },
            },
        },
    ])
}

/// Ответ повторного sync с новым именем и членством.
pub fn incremental_rooms() -> Value {
    json!({
        JOINED_ROOM: {
            "bump_stamp": 7,
            "required_state": [
                state_event("$joined-renamed", "m.room.name", "", USER_ID, json!({
                    "name": "Renamed",
                })),
            ],
        },
        INVITED_ROOM: {
            "bump_stamp": 8,
            "required_state": [
                state_event("$invited-name", "m.room.name", "", USER_ID, json!({
                    "name": "Invited",
                })),
                state_event("$invited-join", "m.room.member", USER_ID, USER_ID, json!({
                    "membership": "join",
                })),
            ],
        },
    })
}

/// Поднимает mock-сервер с комнатами и вторым ответом sync.
pub async fn rooms_server() -> MockServer {
    let server = start_server().await;
    mount_versions(&server).await;
    mount_login_ok(&server).await;

    let requests = Arc::new(AtomicUsize::new(0));

    Mock::given(method("POST"))
        .and(path(SLIDING_SYNC_PATH))
        .respond_with(move |request: &Request| {
            let body = body_json(request);
            if body.get("conn_id").and_then(Value::as_str) == Some("encrypted-rooms") {
                return ResponseTemplate::new(200).set_body_json(rooms_response(
                    "encrypted-1",
                    json!({}),
                    json!([]),
                ));
            }

            let count = requests.fetch_add(1, Ordering::SeqCst);
            if count == 0 {
                ResponseTemplate::new(200).set_body_json(rooms_response(
                    "1",
                    initial_rooms(),
                    initial_account_data(),
                ))
            } else {
                ResponseTemplate::new(200).set_body_json(rooms_response(
                    "2",
                    incremental_rooms(),
                    json!([]),
                ))
            }
        })
        .mount(&server)
        .await;

    server
}

/// Выполняет вход, запускает sync и ждёт фазу `prepared`.
pub async fn login_and_start(core: &HarrierCore, server: &MockServer) -> Snapshot<SyncView> {
    login(core, server).await;
    core.start()
        .await
        .expect("start должен запустить sync с комнатами");
    wait_for_phase(&core.sync(), SyncPhase::Prepared).await
}

/// Ждёт список комнат заданной длины и возвращает снимок.
pub async fn wait_for_rooms(
    store: &SnapshotStore<Vec<RoomSummaryView>>,
    expected: usize,
) -> Snapshot<Vec<RoomSummaryView>> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(10);

    loop {
        let snapshot = store.get();
        if snapshot.value.len() >= expected {
            return snapshot;
        }

        if tokio::time::Instant::now() >= deadline {
            panic!(
                "список комнат не заполнился: ждали {expected}, получили {}",
                snapshot.value.len()
            );
        }

        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// Находит карточку комнаты по идентификатору.
pub fn summary<'a>(rooms: &'a [RoomSummaryView], room_id: &str) -> &'a RoomSummaryView {
    rooms
        .iter()
        .find(|room| room.room_id == room_id)
        .unwrap_or_else(|| panic!("комната {room_id} отсутствует в списке"))
}
