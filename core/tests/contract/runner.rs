//! Исполнение документов контрактного профиля через публичный `HarrierCore`.

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use harrier_core::{CoreError, CoreErrorCode, HarrierCore, SyncPhase};
use serde_json::{json, Map, Value};
use wiremock::matchers::{method, path, path_regex};
use wiremock::{Mock, MockServer, Request, ResponseTemplate};

use super::fixture::{
    history_chunk, incremental_updates, initial_updates, sync_response, EventClock, TEST_USER_ID,
};
use super::profile::{
    ProfileDocument, ProfileOperation, SnapshotExpectation, SyncFixture, TransportStub,
};

/// Путь версий сервера.
const VERSIONS_PATH: &str = "/_matrix/client/versions";
/// Путь упрощённого sliding sync.
const SLIDING_SYNC_PATH: &str = "/_matrix/client/unstable/org.matrix.simplified_msc3575/sync";
/// Путь входа.
const LOGIN_PATH: &str = "/_matrix/client/v3/login";
/// Предел ожидания смены состояния.
const WAIT_LIMIT: Duration = Duration::from_secs(30);

/// Ответ истории комнаты.
struct HistoryChunk {
    chunk: Value,
    end: Option<String>,
}

/// Очередь ответов sliding sync.
struct SyncQueue {
    responses: VecDeque<Value>,
    pos: String,
}

/// Состояние одного прогона документа.
pub struct Run {
    document: ProfileDocument,
    server: MockServer,
    sync: Arc<Mutex<SyncQueue>>,
    histories: Arc<Mutex<HashMap<String, HistoryChunk>>>,
    core: HarrierCore,
    clock: EventClock,
    bump: u64,
}

impl Run {
    /// Готовит сервер, ядро и начальную фикстуру.
    pub async fn new(document: ProfileDocument) -> Self {
        let server = MockServer::start().await;
        mount_versions(&server).await;
        mount_transport(&server, &document.transport).await;

        let sync = Arc::new(Mutex::new(SyncQueue {
            responses: VecDeque::new(),
            pos: "0".to_owned(),
        }));
        mount_sync(&server, Arc::clone(&sync)).await;

        let histories = Arc::new(Mutex::new(HashMap::<String, HistoryChunk>::new()));
        mount_messages(&server, Arc::clone(&histories)).await;

        let core = HarrierCore::new();
        let mut run = Self {
            document,
            server,
            sync,
            histories,
            core,
            clock: EventClock::default(),
            bump: 100,
        };

        if let Some(fixture) = run.document.fixture.clone() {
            run.push_fixture(&fixture, true);
            run.login().await;
            run.start().await;
            run.wait_for_fixture(&fixture).await;
        }

        run
    }

    /// Выполняет вход на mock-сервере.
    async fn login(&self) {
        self.core
            .login_password(
                &self.server.uri(),
                "tester",
                "correct-horse-battery-staple",
                None,
            )
            .await
            .expect("вход на mock-сервере должен пройти");
    }

    /// Запускает sync и ждёт фазу `prepared`.
    async fn start(&self) {
        self.core.start().await.expect("sync должен запуститься");
        wait_for_phase(&self.core, SyncPhase::Prepared).await;
    }

    /// Добавляет ответ фикстуры в очередь sync.
    fn push_fixture(&mut self, fixture: &SyncFixture, initial: bool) {
        let updates = if initial {
            initial_updates(&fixture.rooms, &mut self.clock)
        } else {
            let updates = incremental_updates(&fixture.rooms, &mut self.clock, self.bump);
            self.bump += fixture.rooms.len() as u64 + 1;
            updates
        };

        let mut queue = self.sync.lock().unwrap_or_else(|error| error.into_inner());
        let pos = (queue.pos.parse::<u64>().unwrap_or(0) + 1).to_string();
        queue.pos = pos.clone();
        queue.responses.push_back(sync_response(
            &pos,
            updates.rooms,
            updates.account_data,
            updates.receipts,
        ));
    }

    /// Ждёт появления фикстуры в публичных snapshots.
    async fn wait_for_fixture(&self, fixture: &SyncFixture) {
        for room in &fixture.rooms {
            let room_id = room.room_id.clone();
            if let Some(name) = &room.name {
                let name = name.clone();
                wait_until(&format!("имя комнаты {room_id} = {name}"), || {
                    self.core
                        .rooms()
                        .get()
                        .value
                        .iter()
                        .any(|summary| summary.room_id == room_id && summary.name == name)
                })
                .await;
            }
            if room.membership == "join" {
                wait_until(&format!("членство {room_id} = join"), || {
                    self.core.rooms().get().value.iter().any(|summary| {
                        summary.room_id == room_id
                            && summary.membership == harrier_core::Membership::Join
                    })
                })
                .await;
            }
            for message in room
                .messages
                .iter()
                .filter(|message| message.replaces.is_none())
            {
                let event_id = message.event_id.clone();
                wait_until(
                    &format!("событие {event_id} в таймлайне"),
                    || {
                        self.core
                            .timeline(&room_id)
                            .get()
                            .value
                            .items
                            .iter()
                            .any(|item| event_id_of(item) == event_id)
                    },
                )
                .await;
            }
        }
    }

    /// Регистрирует историю комнаты для `/messages`.
    fn register_history(&self, fixture: &SyncFixture) {
        let mut histories = self
            .histories
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        for room in &fixture.rooms {
            if let Some(history) = &room.history {
                let mut clock = EventClock::default();
                histories.insert(
                    room.room_id.clone(),
                    HistoryChunk {
                        chunk: history_chunk(history, &mut clock),
                        end: history.next_token.clone(),
                    },
                );
            }
        }
    }

    /// Исполняет документ целиком.
    pub async fn execute(mut self) {
        if let Some(fixture) = &self.document.fixture {
            self.register_history(fixture);
        }

        let operations = self.document.operations.clone();
        let declared_homeserver = self.declared_homeserver();
        for operation in &operations {
            let actual = self.execute_operation(operation).await;
            check_operation(
                operation,
                actual,
                declared_homeserver.as_deref(),
                &self.server.uri(),
            );
        }

        let snapshots = self.document.snapshots.clone();
        for snapshot in &snapshots {
            let actual = self.read_snapshot(snapshot);
            assert_json_eq(&snapshot.expect, &actual, &snapshot_context(snapshot));
        }

        self.core.stop().await.expect("stop должен завершиться");
        self.assert_no_write_requests().await;
    }

    /// Возвращает адрес homeserver из заглушки well-known.
    fn declared_homeserver(&self) -> Option<String> {
        self.document
            .transport
            .iter()
            .find(|stub| stub.path == "/.well-known/matrix/client")
            .and_then(|stub| stub.body.pointer("/m.homeserver/base_url"))
            .and_then(Value::as_str)
            .map(ToOwned::to_owned)
    }

    /// Проверяет, что прогон не отправил запросы записи.
    async fn assert_no_write_requests(&self) {
        let forbidden = [
            "/send/",
            "/redact/",
            "/receipt/",
            "/typing",
            "/upload",
            "/logout",
        ];
        let requests = self.server.received_requests().await.unwrap_or_default();

        for request in requests {
            let request_path = request.url.path();
            for fragment in forbidden {
                assert!(
                    !request_path.contains(fragment),
                    "профиль отправил запрос записи: {} {}",
                    request.method,
                    request_path
                );
            }
        }
    }

    /// Исполняет одну операцию и возвращает JSON результата.
    async fn execute_operation(&mut self, operation: &ProfileOperation) -> OperationResult {
        match operation.op.as_str() {
            "auth.discover" => {
                let result = self.core.discover(&self.server.uri()).await;
                OperationResult::from_value(result.map(|view| to_value(&view)))
            }
            "auth.loginFlows" => {
                let result = self.core.login_flows(&self.server.uri()).await;
                OperationResult::from_value(result.map(|view| to_value(&view)))
            }
            "auth.login" => {
                let request = operation.args.get(1).cloned().unwrap_or(Value::Null);
                let result = login(&self.core, &self.server.uri(), &request).await;
                OperationResult::from_value(result.map(|view| to_value(&view)))
            }
            "rooms.all" => {
                let value = to_value(&self.core.rooms().get().value);
                OperationResult::from_value(Ok(value))
            }
            "rooms.room" => {
                let room_id = string_arg(operation, 0);
                let store = self.core.room(&room_id);
                self.core
                    .refresh_room(&room_id)
                    .await
                    .expect("детали комнаты должны читаться");
                let value = to_value(&store.get().value);
                OperationResult::from_value(Ok(value))
            }
            "timeline.timeline" => {
                let room_id = string_arg(operation, 0);
                let value = to_value(&self.core.timeline(&room_id).get().value);
                OperationResult::from_value(Ok(value))
            }
            "timeline.paginateBackward" => {
                let room_id = string_arg(operation, 0);
                let limit = operation.args.get(1).and_then(Value::as_u64).unwrap_or(10) as u32;
                let before = self.core.timeline(&room_id).get().value.items.len();
                let result = self.core.paginate_backward(&room_id, limit).await;
                match result {
                    Ok(()) => {
                        wait_until(
                            "история таймлайна добавилась",
                            || self.core.timeline(&room_id).get().value.items.len() > before,
                        )
                        .await;
                        OperationResult::Ok
                    }
                    Err(error) => OperationResult::Error(error),
                }
            }
            "sync.applyFixture" => {
                let fixture: SyncFixture =
                    serde_json::from_value(operation.args.first().cloned().unwrap_or(Value::Null))
                        .unwrap_or_default();
                self.push_fixture(&fixture, false);
                self.wait_for_fixture(&fixture).await;
                OperationResult::Ok
            }
            other => panic!("неизвестная операция профиля: {other}"),
        }
    }

    /// Читает ожидаемый snapshot.
    fn read_snapshot(&self, snapshot: &SnapshotExpectation) -> Value {
        match snapshot.store.as_str() {
            "rooms.all" => to_value(&self.core.rooms().get().value),
            "rooms.list" => to_value(
                &self
                    .core
                    .rooms()
                    .get()
                    .value
                    .into_iter()
                    .filter(|summary| summary.membership == harrier_core::Membership::Join)
                    .collect::<Vec<_>>(),
            ),
            "rooms.room" => {
                let room_id = snapshot
                    .args
                    .as_ref()
                    .and_then(|args| args.first())
                    .and_then(Value::as_str)
                    .expect("snapshot rooms.room требует roomId");
                to_value(&self.core.room(room_id).get().value)
            }
            "timeline.timeline" => {
                let room_id = snapshot
                    .args
                    .as_ref()
                    .and_then(|args| args.first())
                    .and_then(Value::as_str)
                    .expect("snapshot timeline.timeline требует roomId");
                to_value(&self.core.timeline(room_id).get().value)
            }
            other => panic!("хранилище snapshot не поддержано Rust-runner: {other}"),
        }
    }
}

/// Результат операции.
enum OperationResult {
    /// Успешное значение.
    Value(Value),
    /// Успех без значения.
    Ok,
    /// Ошибка.
    Error(CoreError),
}

impl OperationResult {
    /// Строит результат из `Result` со значением.
    fn from_value(result: Result<Value, CoreError>) -> Self {
        match result {
            Ok(value) => Self::Value(value),
            Err(error) => Self::Error(error),
        }
    }

    /// Преобразует результат в JSON.
    fn to_json(&self) -> Value {
        match self {
            Self::Value(value) => json!({ "ok": true, "value": value }),
            Self::Ok => json!({ "ok": true }),
            Self::Error(error) => json!({ "ok": false, "error": to_value(error) }),
        }
    }
}

/// Проверяет результат операции против ожидания.
fn check_operation(
    operation: &ProfileOperation,
    actual: OperationResult,
    declared_homeserver: Option<&str>,
    mock_homeserver: &str,
) {
    if let Some(expected) = &operation.expect_error {
        let OperationResult::Error(error) = &actual else {
            panic!(
                "{}: ожидалась ошибка {}, получен {}",
                operation.id,
                expected.code,
                actual.to_json()
            );
        };
        assert_eq!(
            expected.code,
            serde_json::to_value(error.code)
                .expect("код ошибки должен сериализоваться")
                .as_str()
                .unwrap_or_default(),
            "{}: код ошибки",
            operation.id
        );
        if let Some(retryable) = expected.retryable {
            assert_eq!(
                retryable, error.retryable,
                "{}: признак повтора",
                operation.id
            );
        }
        return;
    }

    let mut expected = operation
        .expect
        .clone()
        .unwrap_or_else(|| json!({ "ok": true }));
    if let Some(declared) = declared_homeserver {
        rewrite_strings(&mut expected, declared, mock_homeserver);
    }
    assert_json_eq(
        &expected,
        &actual.to_json(),
        &format!("операция {}", operation.id),
    );
}

/// Заменяет строку во всех значениях JSON.
fn rewrite_strings(value: &mut Value, from: &str, to: &str) {
    match value {
        Value::String(text) => {
            if text == from {
                *text = to.to_owned();
            }
        }
        Value::Array(items) => items
            .iter_mut()
            .for_each(|item| rewrite_strings(item, from, to)),
        Value::Object(items) => items
            .values_mut()
            .for_each(|item| rewrite_strings(item, from, to)),
        _ => {}
    }
}

/// Выполняет вход по запросу профиля.
async fn login(core: &HarrierCore, base_url: &str, request: &Value) -> Result<Value, CoreError> {
    if let Some(password) = request.get("password").and_then(Value::as_str) {
        let user = request
            .pointer("/identifier/user")
            .and_then(Value::as_str)
            .filter(|user| !user.is_empty())
            .ok_or_else(|| {
                CoreError::new(
                    CoreErrorCode::InvalidRequest,
                    "вход по паролю требует идентификатор пользователя",
                )
            })?;
        let device_name = request
            .get("initial_device_display_name")
            .and_then(Value::as_str);

        return core
            .login_password(base_url, user, password, device_name)
            .await
            .map(|view| to_value(&view));
    }

    if let Some(token) = request.get("token").and_then(Value::as_str) {
        let user_id = request
            .pointer("/identifier/user")
            .and_then(Value::as_str)
            .unwrap_or_default();

        return core
            .login_token(base_url, token, "", user_id)
            .await
            .map(|view| to_value(&view));
    }

    Err(CoreError::new(
        CoreErrorCode::InvalidRequest,
        "запрос входа не содержит пароль или токен",
    ))
}

/// Возвращает строковый аргумент операции.
fn string_arg(operation: &ProfileOperation, index: usize) -> String {
    operation
        .args
        .get(index)
        .and_then(Value::as_str)
        .unwrap_or_else(|| panic!("{}: аргумент {index} должен быть строкой", operation.id))
        .to_owned()
}

/// Возвращает идентификатор события любого варианта элемента.
fn event_id_of(item: &harrier_core::TimelineItem) -> String {
    match item {
        harrier_core::TimelineItem::Message { event_id, .. }
        | harrier_core::TimelineItem::Sticker { event_id, .. }
        | harrier_core::TimelineItem::State { event_id, .. }
        | harrier_core::TimelineItem::Encrypted { event_id, .. }
        | harrier_core::TimelineItem::Redacted { event_id, .. }
        | harrier_core::TimelineItem::Unsupported { event_id, .. } => event_id.clone(),
    }
}

/// Сериализует значение.
fn to_value<T: serde::Serialize>(value: &T) -> Value {
    serde_json::to_value(value).expect("значение контракта должно сериализоваться")
}

/// Контекст ожидания snapshot.
fn snapshot_context(snapshot: &SnapshotExpectation) -> String {
    format!(
        "snapshot {} ({})",
        snapshot.id.as_deref().unwrap_or("без id"),
        snapshot.store
    )
}

/// Ждёт выполнения условия с пределом времени.
async fn wait_until(description: &str, mut ready: impl FnMut() -> bool) {
    let deadline = tokio::time::Instant::now() + WAIT_LIMIT;

    loop {
        if ready() {
            return;
        }
        if tokio::time::Instant::now() >= deadline {
            panic!("не дождались: {description}");
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

/// Ждёт фазу sync.
async fn wait_for_phase(core: &HarrierCore, phase: SyncPhase) {
    let store = core.sync();
    wait_until(&format!("фаза sync {phase:?}"), || {
        store.get().value.phase == phase
    })
    .await;
}

/// Поднимает обработчик версий сервера.
async fn mount_versions(server: &MockServer) {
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

/// Поднимает заглушки транспорта профиля.
async fn mount_transport(server: &MockServer, stubs: &[TransportStub]) {
    let mut grouped: HashMap<(String, String), VecDeque<ResponseTemplate>> = HashMap::new();

    for stub in stubs {
        let status = stub.status.unwrap_or(200);
        let mut body = stub.body.clone();
        if stub.path == "/.well-known/matrix/client" {
            if let Some(base_url) = body.pointer_mut("/m.homeserver/base_url") {
                *base_url = json!(server.uri());
            }
        }
        grouped
            .entry((stub.method.to_uppercase(), stub.path.clone()))
            .or_default()
            .push_back(ResponseTemplate::new(status).set_body_json(body));
    }

    let has_login = grouped.contains_key(&("POST".to_owned(), LOGIN_PATH.to_owned()));
    for ((stub_method, stub_path), queue) in grouped {
        let queue = Arc::new(Mutex::new(queue));
        Mock::given(method(stub_method.as_str()))
            .and(path(stub_path.as_str()))
            .respond_with(move |_request: &Request| {
                queue
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .pop_front()
                    .unwrap_or_else(|| {
                        ResponseTemplate::new(404).set_body_json(json!({
                            "errcode": "M_NOT_FOUND",
                            "error": "заглушка транспорта закончилась",
                        }))
                    })
            })
            .mount(server)
            .await;
    }

    if !has_login {
        Mock::given(method("POST"))
            .and(path(LOGIN_PATH))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "user_id": TEST_USER_ID,
                "access_token": "profile-access-token",
                "device_id": "PROFILEDEVICE",
                "home_server": "example.org",
            })))
            .mount(server)
            .await;
    }
}

/// Поднимает обработчик sliding sync.
async fn mount_sync(server: &MockServer, queue: Arc<Mutex<SyncQueue>>) {
    Mock::given(method("POST"))
        .and(path(SLIDING_SYNC_PATH))
        .respond_with(move |request: &Request| {
            let body: Value = serde_json::from_slice(&request.body).unwrap_or(Value::Null);
            if body.get("conn_id").and_then(Value::as_str) == Some("encrypted-rooms") {
                return ResponseTemplate::new(200).set_body_json(json!({
                    "pos": "encrypted",
                    "lists": { "all_rooms": { "count": 0 } },
                    "rooms": {},
                }));
            }

            let mut queue = queue.lock().unwrap_or_else(|error| error.into_inner());
            match queue.responses.pop_front() {
                Some(response) => {
                    if let Some(pos) = response.get("pos").and_then(Value::as_str) {
                        queue.pos = pos.to_owned();
                    }
                    ResponseTemplate::new(200).set_body_json(response)
                }
                None => ResponseTemplate::new(200).set_body_json(json!({
                    "pos": queue.pos,
                    "lists": { "all_rooms": { "count": 0 } },
                    "rooms": {},
                })),
            }
        })
        .mount(server)
        .await;
}

/// Поднимает обработчик истории `/messages`.
async fn mount_messages(server: &MockServer, histories: Arc<Mutex<HashMap<String, HistoryChunk>>>) {
    Mock::given(method("GET"))
        .and(path_regex(r"/rooms/.+/messages$"))
        .respond_with(move |request: &Request| {
            let path = request.url.path();
            let room_id = path
                .split("/rooms/")
                .nth(1)
                .and_then(|tail| tail.split('/').next())
                .map(decode_path_segment)
                .unwrap_or_default();
            let histories = histories.lock().unwrap_or_else(|error| error.into_inner());
            match histories.get(&room_id) {
                Some(history) => ResponseTemplate::new(200).set_body_json(json!({
                    "chunk": history.chunk,
                    "start": request.url.query_pairs().find(|(key, _)| key == "from").map(|(_, value)| value.to_string()).unwrap_or_else(|| "history-token".to_owned()),
                    "end": history.end,
                })),
                None => ResponseTemplate::new(404).set_body_json(json!({
                    "errcode": "M_NOT_FOUND",
                    "error": "история комнаты не задана",
                })),
            }
        })
        .mount(server)
        .await;
}

/// Декодирует сегмент пути.
fn decode_path_segment(segment: &str) -> String {
    segment
        .replace("%21", "!")
        .replace("%3A", ":")
        .replace("%3a", ":")
}

/// Сравнивает JSON с понятным сообщением.
#[track_caller]
fn assert_json_eq(expected: &Value, actual: &Value, context: &str) {
    let expected = normalize_json(expected);
    let actual = normalize_json(actual);
    if expected == actual {
        return;
    }

    let mut lines = Vec::new();
    collect_diff(&expected, &actual, "$", &mut lines);
    panic!(
        "{context}: значения расходятся\n{}\nожидалось: {}\nполучено: {}",
        lines.join("\n"),
        serde_json::to_string_pretty(&expected).unwrap_or_default(),
        serde_json::to_string_pretty(&actual).unwrap_or_default(),
    );
}

/// Приводит JSON к общему виду.
///
/// Нормализация сортирует списки комнат по `roomId`: порядок хранилища не
/// входит в контракт, список сортирует интерфейс.
fn normalize_json(value: &Value) -> Value {
    match value {
        Value::Array(items) => {
            let mut items: Vec<Value> = items.iter().map(normalize_json).collect();
            if items
                .iter()
                .all(|item| item.get("roomId").is_some_and(Value::is_string))
            {
                items.sort_by_key(|item| {
                    item.get("roomId")
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_owned()
                });
            }
            Value::Array(items)
        }
        Value::Object(items) => {
            let mut keys: Vec<&String> = items.keys().collect();
            keys.sort();
            let mut normalized = Map::new();
            for key in keys {
                normalized.insert(key.clone(), normalize_json(&items[key]));
            }

            let is_timeline_item = normalized.get("kind").is_some_and(Value::is_string)
                && normalized.contains_key("eventId");
            if is_timeline_item {
                // Движки по-разному представляют служебные поля элемента.
                normalized.remove("readBy");
                normalized.remove("relation");
                if normalized.get("kind").and_then(Value::as_str) == Some("encrypted") {
                    normalized.remove("content");
                    normalized.remove("failure");
                    normalized.remove("failureCode");
                }
                if let Some(Value::Array(reactions)) = normalized.get_mut("reactions") {
                    for reaction in reactions {
                        if let Value::Object(reaction) = reaction {
                            reaction.remove("events");
                        }
                    }
                }
            }

            Value::Object(normalized)
        }
        other => other.clone(),
    }
}

/// Собирает различия JSON-значений.
fn collect_diff(expected: &Value, actual: &Value, path: &str, lines: &mut Vec<String>) {
    if expected == actual {
        return;
    }

    match (expected, actual) {
        (Value::Array(left), Value::Array(right)) => {
            let length = left.len().max(right.len());
            for index in 0..length {
                let item_path = format!("{path}[{index}]");
                match (left.get(index), right.get(index)) {
                    (Some(left), Some(right)) => collect_diff(left, right, &item_path, lines),
                    (Some(left), None) => {
                        lines.push(format!("- {item_path}: ожидалось {left}, значения нет"))
                    }
                    (None, Some(right)) => lines.push(format!(
                        "+ {item_path}: ожидалось значение, получено {right}"
                    )),
                    (None, None) => {}
                }
            }
        }
        (Value::Object(left), Value::Object(right)) => {
            let mut keys: Vec<&String> = left.keys().chain(right.keys()).collect();
            keys.sort();
            keys.dedup();
            for key in keys {
                let item_path = format!("{path}.{key}");
                match (left.get(key), right.get(key)) {
                    (Some(left), Some(right)) => collect_diff(left, right, &item_path, lines),
                    (Some(left), None) => {
                        lines.push(format!("- {item_path}: ожидалось {left}, значения нет"))
                    }
                    (None, Some(right)) => lines.push(format!(
                        "+ {item_path}: ожидалось значение, получено {right}"
                    )),
                    (None, None) => {}
                }
            }
        }
        (left, right) => lines.push(format!("~ {path}: ожидалось {left}, получено {right}")),
    }
}

/// Возвращает документ профиля по имени файла.
pub fn document(file: &str) -> ProfileDocument {
    super::profile::documents()
        .into_iter()
        .find(|(name, _)| name == file)
        .map(|(_, document)| document)
        .unwrap_or_else(|| panic!("нет документа профиля {file}"))
}
