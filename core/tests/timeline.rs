//! Таймлайн: live-события, проекции, история и отмена задач.
//!
//! Тесты шага 5 идут через публичный интерфейс `HarrierCore` и mock HTTP.
//! Проектор и pagination пока отсутствуют, поэтому тесты падают.

mod support;

use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use harrier_core::{
    HarrierCore, JsonValue, MessageAttachmentKind, SendStatus, Snapshot, SnapshotStore,
    Subscription, SyncPhase, TimelineItem, TimelineView,
};
use serde_json::{json, Value};
use support::{
    body_json, login_and_start, mount_login_ok, mount_logout_ok, mount_versions, start_server,
    sync_request_count, wait_for_phase,
};
use wiremock::matchers::{method, path, path_regex};
use wiremock::{Mock, MockServer, Request, ResponseTemplate};

/// Комната тестов таймлайна.
const ROOM: &str = "!room:example.org";
/// Основной пользователь сессии.
const ALICE: &str = "@alice:example.org";
/// Второй участник комнаты.
const BOB: &str = "@bob:example.org";
/// Третий участник комнаты.
const CAROL: &str = "@carol:example.org";
/// Автор live-сообщения.
const DAVE: &str = "@dave:example.org";

// ---------- Очередь ответов sliding sync ----------

struct ScriptInner {
    responses: Mutex<VecDeque<Value>>,
    served: AtomicUsize,
}

/// Очередь ответов mock-сервера sliding sync.
///
/// Тест добавляет ответ в очередь и тем самым управляет моментом события.
#[derive(Clone)]
struct SyncScript {
    inner: Arc<ScriptInner>,
}

impl SyncScript {
    fn new(initial: Vec<Value>) -> Self {
        Self {
            inner: Arc::new(ScriptInner {
                responses: Mutex::new(initial.into()),
                served: AtomicUsize::new(0),
            }),
        }
    }

    /// Добавляет следующий ответ sync.
    fn push(&self, response: Value) {
        self.inner
            .responses
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .push_back(response);
    }

    fn next(&self) -> Value {
        let queued = self
            .inner
            .responses
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .pop_front();

        queued.unwrap_or_else(|| empty_response(&self.next_pos()))
    }

    fn next_pos(&self) -> String {
        let index = self.inner.served.fetch_add(1, Ordering::SeqCst);
        format!("pos-{index}")
    }
}

/// Поднимает сервер с очередью ответов sliding sync.
async fn scripted_server(initial: Vec<Value>) -> (MockServer, SyncScript) {
    let server = start_server().await;
    mount_versions(&server).await;
    mount_login_ok(&server).await;
    mount_logout_ok(&server).await;

    let script = SyncScript::new(initial);
    let shared = script.clone();

    Mock::given(method("POST"))
        .and(path(support::SLIDING_SYNC_PATH))
        .respond_with(move |request: &Request| {
            let body = body_json(request);
            let connection = body
                .get("conn_id")
                .and_then(Value::as_str)
                .unwrap_or("room-list");

            if connection != "room-list" {
                return ResponseTemplate::new(200).set_body_json(empty_response("encrypted-1"));
            }

            ResponseTemplate::new(200).set_body_json(shared.next())
        })
        .mount(&server)
        .await;

    (server, script)
}

/// Ответ sync без изменений комнат.
fn empty_response(pos: &str) -> Value {
    json!({
        "pos": pos,
        "lists": { "all_rooms": { "count": 1 } },
        "rooms": {},
    })
}

// ---------- Фикстуры событий ----------

/// Событие сообщения и его содержимое.
fn message(event_id: &str, sender: &str, content: Value, timestamp: i64) -> Value {
    json!({
        "type": "m.room.message",
        "event_id": event_id,
        "sender": sender,
        "origin_server_ts": timestamp,
        "content": content,
    })
}

/// Текстовое сообщение.
fn text_message(event_id: &str, sender: &str, body: &str, timestamp: i64) -> Value {
    message(
        event_id,
        sender,
        json!({ "msgtype": "m.text", "body": body }),
        timestamp,
    )
}

/// Сообщение и текст в формате HTML.
fn formatted_message(
    event_id: &str,
    sender: &str,
    body: &str,
    formatted: &str,
    timestamp: i64,
) -> Value {
    message(
        event_id,
        sender,
        json!({
            "msgtype": "m.text",
            "body": body,
            "format": "org.matrix.custom.html",
            "formatted_body": formatted,
        }),
        timestamp,
    )
}

/// Сообщение с изображением.
fn image_message(event_id: &str, sender: &str, timestamp: i64) -> Value {
    message(
        event_id,
        sender,
        json!({
            "msgtype": "m.image",
            "body": "cat.png",
            "url": "mxc://example.org/cat",
            "filename": "cat.png",
            "info": {
                "mimetype": "image/png",
                "size": 1024,
                "w": 320,
                "h": 240,
            },
        }),
        timestamp,
    )
}

/// Ответ на сообщение.
fn reply_message(event_id: &str, sender: &str, body: &str, target: &str, timestamp: i64) -> Value {
    message(
        event_id,
        sender,
        json!({
            "msgtype": "m.text",
            "body": body,
            "m.relates_to": { "m.in_reply_to": { "event_id": target } },
        }),
        timestamp,
    )
}

/// Изменение сообщения.
fn edit_message(
    event_id: &str,
    sender: &str,
    body: &str,
    formatted: &str,
    target: &str,
    timestamp: i64,
) -> Value {
    message(
        event_id,
        sender,
        json!({
            "msgtype": "m.text",
            "body": body,
            "format": "org.matrix.custom.html",
            "formatted_body": formatted,
            "m.relates_to": { "rel_type": "m.replace", "event_id": target },
        }),
        timestamp,
    )
}

/// Реакция на сообщение.
fn reaction(event_id: &str, sender: &str, target: &str, key: &str, timestamp: i64) -> Value {
    json!({
        "type": "m.reaction",
        "event_id": event_id,
        "sender": sender,
        "origin_server_ts": timestamp,
        "content": {
            "m.relates_to": {
                "rel_type": "m.annotation",
                "event_id": target,
                "key": key,
            },
        },
    })
}

/// Событие удаления сообщения.
fn redaction(event_id: &str, sender: &str, target: &str, timestamp: i64) -> Value {
    json!({
        "type": "m.room.redaction",
        "event_id": event_id,
        "sender": sender,
        "origin_server_ts": timestamp,
        "redacts": target,
        "content": {},
    })
}

/// Событие шифрования без расшифровки.
fn encrypted_message(event_id: &str, sender: &str, timestamp: i64) -> Value {
    json!({
        "type": "m.room.encrypted",
        "event_id": event_id,
        "sender": sender,
        "origin_server_ts": timestamp,
        "content": {
            "algorithm": "m.megolm.v1.aes-sha2",
            "ciphertext": "AwgAEnB1c2VjcmV0",
            "sender_key": "sender-key",
            "session_id": "session-id",
            "device_id": "DEVICE",
        },
    })
}

/// Событие неизвестного типа.
fn custom_event(event_id: &str, sender: &str, timestamp: i64) -> Value {
    json!({
        "type": "org.example.custom",
        "event_id": event_id,
        "sender": sender,
        "origin_server_ts": timestamp,
        "content": { "custom": true },
    })
}

/// Событие темы комнаты с прошлым содержимым.
fn topic_state(event_id: &str, sender: &str, timestamp: i64) -> Value {
    json!({
        "type": "m.room.topic",
        "event_id": event_id,
        "sender": sender,
        "origin_server_ts": timestamp,
        "state_key": "",
        "content": { "topic": "Topic" },
        "unsigned": { "prev_content": { "topic": "Old topic" } },
    })
}

/// Событие состояния комнаты.
fn state_event(event_id: &str, event_type: &str, state_key: &str, content: Value) -> Value {
    json!({
        "type": event_type,
        "event_id": event_id,
        "sender": ALICE,
        "origin_server_ts": 0,
        "state_key": state_key,
        "content": content,
    })
}

/// Исходная лента событий комнаты.
fn initial_timeline() -> Value {
    json!([
        text_message("$1", ALICE, "first", 1000),
        formatted_message("$2", BOB, "bold", "<b>bold</b>", 2000),
        image_message("$3", ALICE, 3000),
        reply_message("$4", CAROL, "answer", "$1", 4000),
        edit_message("$5", BOB, "fixed", "<i>fixed</i>", "$2", 5000),
        text_message("$6", ALICE, "secret", 6000),
        redaction("$redaction", ALICE, "$6", 6500),
        encrypted_message("$7", ALICE, 7000),
        custom_event("$8", ALICE, 8000),
        topic_state("$state", ALICE, 9000),
        reaction("$r1", BOB, "$1", "👍", 9500),
        reaction("$r2", CAROL, "$1", "👍", 9600),
    ])
}

/// Данные комнаты в ответе sliding sync.
fn room_update(initial: bool, timeline: Value, prev_batch: Option<&str>, limited: bool) -> Value {
    json!({
        "initial": initial,
        "bump_stamp": 1,
        "joined_count": 2,
        "required_state": [
            state_event("$create", "m.room.create", "", json!({ "room_version": "10" })),
            state_event("$name", "m.room.name", "", json!({ "name": "Room" })),
            state_event("$alice", "m.room.member", ALICE, json!({ "membership": "join" })),
            state_event("$bob", "m.room.member", BOB, json!({ "membership": "join" })),
        ],
        "timeline": timeline,
        "prev_batch": prev_batch,
        "limited": limited,
    })
}

/// Ответ sync с обновлением комнаты.
fn room_response(pos: &str, room: Value) -> Value {
    json!({
        "pos": pos,
        "lists": { "all_rooms": { "count": 1 } },
        "rooms": { ROOM: room },
    })
}

/// Ответ sync с метками прочтения.
fn receipts_response(pos: &str, room: Value) -> Value {
    json!({
        "pos": pos,
        "lists": { "all_rooms": { "count": 1 } },
        "rooms": { ROOM: room },
        "extensions": {
            "receipts": {
                "rooms": {
                    ROOM: {
                        "type": "m.receipt",
                        "content": {
                            "$1": { "m.read": { BOB: { "ts": 1000 } } },
                            "$4": { "m.read": { ALICE: { "ts": 4000 } } },
                        },
                    },
                },
            },
        },
    })
}

/// Пакет старых событий для `/messages` в порядке от новых к старым.
fn history_batch(count: usize) -> Value {
    let mut events = Vec::with_capacity(count);

    for index in (1..=count).rev() {
        events.push(text_message(
            &format!("$old-{index}"),
            ALICE,
            &format!("old {index}"),
            index as i64,
        ));
    }

    Value::Array(events)
}

// ---------- Помощники проверок ----------

/// Возвращает идентификатор события любого варианта элемента.
fn event_id_of(item: &TimelineItem) -> &str {
    match item {
        TimelineItem::Message { event_id, .. }
        | TimelineItem::Sticker { event_id, .. }
        | TimelineItem::State { event_id, .. }
        | TimelineItem::Encrypted { event_id, .. }
        | TimelineItem::Redacted { event_id, .. }
        | TimelineItem::Unsupported { event_id, .. } => event_id,
    }
}

/// Возвращает идентификаторы элементов в порядке ленты.
fn item_ids(view: &TimelineView) -> Vec<String> {
    view.items
        .iter()
        .map(|item| event_id_of(item).to_owned())
        .collect()
}

/// Находит элемент по идентификатору события.
fn item<'a>(view: &'a TimelineView, event_id: &str) -> &'a TimelineItem {
    view.items
        .iter()
        .find(|item| event_id_of(item) == event_id)
        .unwrap_or_else(|| panic!("в таймлайне нет события {event_id}: {:?}", item_ids(view)))
}

/// Ждёт снимок таймлайна, который удовлетворяет условию.
async fn wait_for_timeline(
    store: &SnapshotStore<TimelineView>,
    description: &str,
    ready: impl Fn(&TimelineView) -> bool,
) -> Snapshot<TimelineView> {
    wait_for_timeline_secs(store, description, 30, ready).await
}

/// Ждёт снимок таймлайна с явным пределом ожидания.
async fn wait_for_timeline_secs(
    store: &SnapshotStore<TimelineView>,
    description: &str,
    seconds: u64,
    ready: impl Fn(&TimelineView) -> bool,
) -> Snapshot<TimelineView> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(seconds);

    loop {
        let snapshot = store.get();
        if ready(&snapshot.value) {
            return snapshot;
        }

        if tokio::time::Instant::now() >= deadline {
            panic!(
                "таймлайн не дошёл до состояния «{description}»: ревизия {}, элементов {}, ids {:?}",
                snapshot.revision,
                snapshot.value.items.len(),
                item_ids(&snapshot.value)
            );
        }

        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

/// Журнал снимков таймлайна.
#[derive(Clone, Default)]
struct TimelineLog {
    snapshots: Arc<Mutex<Vec<Snapshot<TimelineView>>>>,
}

impl TimelineLog {
    fn attach(store: &SnapshotStore<TimelineView>) -> (Self, Subscription) {
        let log = Self::default();
        let sink = Arc::clone(&log.snapshots);
        let subscription = store.subscribe(move |snapshot| {
            sink.lock()
                .unwrap_or_else(|error| error.into_inner())
                .push(snapshot);
        });
        (log, subscription)
    }

    fn snapshots(&self) -> Vec<Snapshot<TimelineView>> {
        self.snapshots
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    }
}

/// Подключает ответ `/messages` для пакета событий.
async fn mount_messages(server: &MockServer, chunk: Value, end: Value) {
    Mock::given(method("GET"))
        .and(path_regex(r"/rooms/.+/messages$"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "chunk": chunk,
            "start": "history-token",
            "end": end,
        })))
        .mount(server)
        .await;
}

/// Возвращает запросы `/messages`.
async fn messages_requests(server: &MockServer) -> Vec<Request> {
    server
        .received_requests()
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|request| request.url.path().ends_with("/messages"))
        .collect()
}

/// Возвращает значение параметра запроса.
fn query_value(request: &Request, name: &str) -> Option<String> {
    request
        .url
        .query_pairs()
        .find(|(key, _)| key == name)
        .map(|(_, value)| value.into_owned())
}

// ---------- Live-события ----------

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn timeline_publishes_live_messages_state_and_redaction_in_order() {
    let initial = room_response(
        "1",
        room_update(true, initial_timeline(), Some("history-token"), true),
    );
    let (server, script) = scripted_server(vec![initial]).await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let store = core.timeline(ROOM);
    let snapshot = wait_for_timeline(&store, "исходные события", |view| {
        view.items.len() >= 8
    })
    .await;

    assert_eq!(snapshot.value.room_id, ROOM);
    assert_eq!(
        item_ids(&snapshot.value),
        vec!["$1", "$2", "$3", "$4", "$6", "$7", "$8", "$state"],
        "порядок элементов должен идти по времени"
    );

    let TimelineItem::Message {
        sender,
        timestamp,
        preview,
        status,
        ..
    } = item(&snapshot.value, "$1")
    else {
        panic!("$1 должен быть сообщением");
    };

    assert_eq!(sender, ALICE);
    assert_eq!(*timestamp, 1000);
    assert_eq!(preview, "first");
    assert_eq!(*status, SendStatus::Sent);
    assert_eq!(event_id_of(item(&snapshot.value, "$6")), "$6");

    let live = room_response(
        "2",
        room_update(
            false,
            json!([text_message("$live", DAVE, "live", 10_000)]),
            None,
            false,
        ),
    );
    script.push(live);

    let updated = wait_for_timeline(&store, "live-сообщение", |view| {
        view.items.iter().any(|item| event_id_of(item) == "$live")
    })
    .await;

    assert_eq!(
        updated.value.items.last().map(event_id_of),
        Some("$live"),
        "live-сообщение должно быть последним"
    );
    assert!(
        updated.revision > snapshot.revision,
        "live-событие повышает ревизию"
    );

    let again = core.timeline(ROOM).get();
    assert_eq!(
        item_ids(&again.value),
        item_ids(&updated.value),
        "повторный запрос возвращает те же идентификаторы"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn timeline_projects_formatted_body_attachment_reply_edit_and_reactions() {
    let initial = room_response(
        "1",
        room_update(true, initial_timeline(), Some("history-token"), true),
    );
    let (server, _script) = scripted_server(vec![initial]).await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let store = core.timeline(ROOM);
    let snapshot = wait_for_timeline(&store, "проекции событий", |view| {
        view.items.len() >= 8
    })
    .await;
    let view = &snapshot.value;

    let TimelineItem::Message {
        content, edited, ..
    } = item(view, "$2")
    else {
        panic!("$2 должен быть сообщением");
    };

    assert_eq!(content.body, "fixed", "изменение заменяет текст сообщения");
    assert_eq!(
        content.formatted_body.as_deref(),
        Some("<i>fixed</i>"),
        "изменение заменяет форматированный текст"
    );
    assert_eq!(*edited, Some(true), "изменённое сообщение помечено");

    let TimelineItem::Message { content, .. } = item(view, "$3") else {
        panic!("$3 должен быть сообщением");
    };
    let attachment = content
        .attachment
        .as_ref()
        .expect("у изображения должно быть вложение");

    assert_eq!(attachment.kind, MessageAttachmentKind::Image);
    assert_eq!(attachment.mxc_url.as_deref(), Some("mxc://example.org/cat"));
    assert_eq!(attachment.filename.as_deref(), Some("cat.png"));
    assert_eq!(attachment.mimetype.as_deref(), Some("image/png"));
    assert_eq!(attachment.size, Some(1024));
    assert_eq!(attachment.width, Some(320));
    assert_eq!(attachment.height, Some(240));

    let TimelineItem::Message { reply_to, .. } = item(view, "$4") else {
        panic!("$4 должен быть сообщением");
    };
    assert_eq!(reply_to.as_deref(), Some("$1"), "ответ хранит цель");

    let TimelineItem::Message {
        reactions: Some(reactions),
        ..
    } = item(view, "$1")
    else {
        panic!("у $1 должны быть реакции");
    };

    let group = reactions
        .iter()
        .find(|group| group.key == "👍")
        .expect("реакция 👍 должна быть в сводке");

    assert_eq!(group.count, 2, "две реакции с одним ключом");
    assert!(group.senders.iter().any(|sender| sender == BOB));
    assert!(group.senders.iter().any(|sender| sender == CAROL));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn timeline_reads_markers_and_readers_without_write_commands() {
    let initial = receipts_response(
        "1",
        room_update(true, initial_timeline(), Some("history-token"), true),
    );
    let (server, _script) = scripted_server(vec![initial]).await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let store = core.timeline(ROOM);
    let snapshot = wait_for_timeline(&store, "метки прочтения", |view| {
        view.items.len() >= 8 && view.read_up_to.is_some()
    })
    .await;

    assert_eq!(
        snapshot.value.read_up_to.as_deref(),
        Some("$4"),
        "readUpTo берётся из отметки своего пользователя"
    );
    assert_eq!(
        snapshot.value.unread_start_index,
        Some(4),
        "индекс непрочитанного идёт после отметки"
    );

    let TimelineItem::Message { read_by, .. } = item(&snapshot.value, "$4") else {
        panic!("$4 должен быть сообщением");
    };
    assert!(
        read_by
            .as_ref()
            .is_some_and(|readers| readers.iter().any(|reader| reader == ALICE)),
        "читатели $4 должны содержать Alice: {read_by:?}"
    );

    let TimelineItem::Message { read_by, .. } = item(&snapshot.value, "$1") else {
        panic!("$1 должен быть сообщением");
    };
    assert!(
        read_by
            .as_ref()
            .is_some_and(|readers| readers.iter().any(|reader| reader == BOB)),
        "читатели $1 должны содержать Bob: {read_by:?}"
    );

    assert!(
        core.capabilities().read_only,
        "ядро объявляет режим только для чтения"
    );

    let writes: Vec<String> = server
        .received_requests()
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|request| {
            let path = request.url.path();
            path.contains("/receipt/")
                || path.ends_with("/read_markers")
                || path.contains("/send/")
                || path.contains("/redact/")
        })
        .map(|request| request.url.path().to_owned())
        .collect();

    assert!(
        writes.is_empty(),
        "ядро не отправляет команды записи: {writes:?}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn timeline_keeps_encrypted_and_unsupported_items_without_fake_decryption() {
    let initial = room_response(
        "1",
        room_update(true, initial_timeline(), Some("history-token"), true),
    );
    let (server, _script) = scripted_server(vec![initial]).await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let store = core.timeline(ROOM);
    let snapshot = wait_for_timeline(&store, "зашифрованное событие", |view| {
        view.items.len() >= 8
    })
    .await;

    let TimelineItem::Encrypted {
        event_type,
        content,
        ..
    } = item(&snapshot.value, "$7")
    else {
        panic!("$7 должен быть зашифрованным элементом");
    };

    assert_eq!(event_type, "m.room.encrypted");
    assert_eq!(
        content.get("ciphertext"),
        Some(&JsonValue::String("AwgAEnB1c2VjcmV0".to_owned())),
        "содержимое шифртекста сохраняется"
    );
    assert!(
        content.get("body").is_none(),
        "зашифрованный элемент не содержит текст сообщения"
    );
    assert!(
        content.get("msgtype").is_none(),
        "зашифрованный элемент не содержит тип сообщения"
    );

    let text =
        serde_json::to_string(item(&snapshot.value, "$7")).expect("элемент должен сериализоваться");

    for forbidden in ["decrypted", "plaintext", "m.bad.encrypted"] {
        assert!(
            !text.contains(forbidden),
            "нет ложного статуса расшифровки: {forbidden}"
        );
    }

    let TimelineItem::Unsupported {
        event_type,
        preview,
        content,
        ..
    } = item(&snapshot.value, "$8")
    else {
        panic!("$8 должен быть неподдерживаемым элементом");
    };

    assert_eq!(event_type, "org.example.custom");
    assert_eq!(preview, "org.example.custom");
    assert_eq!(content.get("custom"), Some(&JsonValue::Bool(true)));
}

// ---------- История ----------

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn paginate_backward_adds_history_before_current_items() {
    let initial = room_response(
        "1",
        room_update(
            true,
            json!([
                text_message("$1", ALICE, "first", 1000),
                text_message("$2", BOB, "second", 2000),
            ]),
            Some("history-token"),
            true,
        ),
    );
    let (server, _script) = scripted_server(vec![initial]).await;
    mount_messages(
        &server,
        json!([
            text_message("$old2", ALICE, "older", 1500),
            text_message("$old1", ALICE, "oldest", 500),
        ]),
        Value::Null,
    )
    .await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let store = core.timeline(ROOM);
    let before = wait_for_timeline(&store, "исходная лента", |view| {
        view.items.len() >= 2
    })
    .await;

    assert!(
        before.value.has_backward_history,
        "сервер сообщил о наличии истории"
    );

    core.paginate_backward(ROOM, 10)
        .await
        .expect("paginate_backward должен добавить историю");

    let after = wait_for_timeline(&store, "история добавлена", |view| {
        view.items.len() >= 4
    })
    .await;

    assert_eq!(
        item_ids(&after.value),
        vec!["$old1", "$old2", "$1", "$2"],
        "старые события идут перед текущими"
    );
    assert!(
        !after.value.has_backward_history,
        "конец истории снимает флаг hasBackwardHistory"
    );
    assert!(
        after.revision > before.revision,
        "ревизия растёт после истории"
    );

    let requests = messages_requests(&server).await;
    assert_eq!(requests.len(), 1, "нужен один запрос истории");
    assert_eq!(query_value(&requests[0], "dir").as_deref(), Some("b"));
    assert_eq!(query_value(&requests[0], "limit").as_deref(), Some("10"));
    assert_eq!(
        query_value(&requests[0], "from").as_deref(),
        Some("history-token")
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn ten_thousand_event_batch_has_no_intermediate_revisions() {
    let initial = room_response(
        "1",
        room_update(
            true,
            json!([text_message("$1", ALICE, "latest", 1_000_000)]),
            Some("history-token"),
            true,
        ),
    );
    let (server, _script) = scripted_server(vec![initial]).await;
    mount_messages(&server, history_batch(10_000), Value::Null).await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let store = core.timeline(ROOM);
    let before = wait_for_timeline(&store, "последнее сообщение", |view| {
        !view.items.is_empty()
    })
    .await;
    let base_len = before.value.items.len();

    let (log, _subscription) = TimelineLog::attach(&store);

    core.paginate_backward(ROOM, 10_000)
        .await
        .expect("пакет истории должен загрузиться");

    let after = wait_for_timeline_secs(&store, "пакет 10k событий", 180, |view| {
        view.items.len() >= 10_001
    })
    .await;

    let final_len = after.value.items.len();
    assert_eq!(final_len, 10_001, "все старые события попали в ленту");
    assert_eq!(
        after.value.items.first().map(event_id_of),
        Some("$old-1"),
        "лента начинается с самого старого события"
    );
    assert_eq!(
        after.value.items.last().map(event_id_of),
        Some("$1"),
        "лента заканчивается последним событием"
    );

    let revisions: Vec<u64> = log
        .snapshots()
        .into_iter()
        .filter(|snapshot| snapshot.revision > before.revision)
        .map(|snapshot| snapshot.revision)
        .collect();

    assert!(
        revisions.len() <= 2,
        "пакет публикует не больше двух ревизий: {revisions:?}"
    );

    for snapshot in log
        .snapshots()
        .into_iter()
        .filter(|snapshot| snapshot.revision > before.revision)
    {
        let len = snapshot.value.items.len();
        assert!(
            len == base_len || len >= final_len,
            "внутри пакета нет промежуточной ревизии: {len} из {final_len}"
        );
    }

    assert!(
        after.revision > before.revision,
        "ревизия растёт после пакета"
    );
}

// ---------- Повторные подписки и отмена задач ----------

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn repeated_timeline_subscription_uses_one_store_and_one_listener_set() {
    let initial = room_response(
        "1",
        room_update(
            true,
            json!([text_message("$1", ALICE, "first", 1000)]),
            Some("history-token"),
            true,
        ),
    );
    let (server, script) = scripted_server(vec![initial]).await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let first = core.timeline(ROOM);
    let second = core.timeline(ROOM);

    wait_for_timeline(&first, "первое сообщение", |view| {
        !view.items.is_empty()
    })
    .await;

    let (first_log, first_subscription) = TimelineLog::attach(&first);
    let (second_log, _second_subscription) = TimelineLog::attach(&second);

    script.push(room_response(
        "2",
        room_update(
            false,
            json!([text_message("$live", DAVE, "live", 10_000)]),
            None,
            false,
        ),
    ));

    let first_ready = wait_for_timeline(&first, "live в первом хранилище", |view| {
        view.items.iter().any(|item| event_id_of(item) == "$live")
    })
    .await;
    let second_ready = wait_for_timeline(
        &second,
        "live во втором хранилище",
        |view| view.items.iter().any(|item| event_id_of(item) == "$live"),
    )
    .await;

    assert_eq!(
        first_ready.revision, second_ready.revision,
        "оба хранилища получают одну ревизию"
    );
    assert_eq!(
        item_ids(&first_ready.value),
        item_ids(&second_ready.value),
        "оба хранилища показывают одну ленту"
    );
    assert_eq!(
        item_ids(&first_ready.value)
            .iter()
            .filter(|event_id| event_id.as_str() == "$live")
            .count(),
        1,
        "live-событие добавлено один раз"
    );
    assert_eq!(
        first_log
            .snapshots()
            .last()
            .map(|snapshot| snapshot.revision),
        second_log
            .snapshots()
            .last()
            .map(|snapshot| snapshot.revision),
        "набор слушателей общий"
    );

    drop(first_subscription);

    let current = first.get();
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(
        first.get().revision,
        current.revision,
        "drop подписки не меняет хранилище"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn release_timeline_stops_live_updates_after_last_unsubscribe() {
    let initial = room_response(
        "1",
        room_update(
            true,
            json!([text_message("$1", ALICE, "first", 1000)]),
            Some("history-token"),
            true,
        ),
    );
    let (server, script) = scripted_server(vec![initial]).await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let store = core.timeline(ROOM);
    wait_for_timeline(&store, "первое сообщение", |view| {
        !view.items.is_empty()
    })
    .await;

    let subscription = store.subscribe(|_| {});
    drop(subscription);

    let before = store.get();
    core.release_timeline(ROOM);

    script.push(room_response(
        "2",
        room_update(
            false,
            json!([text_message("$live", DAVE, "live", 10_000)]),
            None,
            false,
        ),
    ));

    tokio::time::sleep(Duration::from_millis(1500)).await;

    let after = store.get();
    assert_eq!(
        after.revision, before.revision,
        "после release_timeline снимок не меняется"
    );
    assert!(
        !after
            .value
            .items
            .iter()
            .any(|item| event_id_of(item) == "$live"),
        "после освобождения live-событие не попадает в старую ленту"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn stop_cancels_timeline_tasks() {
    let initial = room_response(
        "1",
        room_update(
            true,
            json!([text_message("$1", ALICE, "first", 1000)]),
            Some("history-token"),
            true,
        ),
    );
    let (server, script) = scripted_server(vec![initial]).await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let store = core.timeline(ROOM);
    wait_for_timeline(&store, "первое сообщение", |view| {
        !view.items.is_empty()
    })
    .await;

    core.stop().await.expect("stop должен завершиться");
    wait_for_phase(&core.sync(), SyncPhase::Stopped).await;

    let before = store.get();
    script.push(room_response(
        "2",
        room_update(
            false,
            json!([text_message("$live", DAVE, "live", 10_000)]),
            None,
            false,
        ),
    ));

    tokio::time::sleep(Duration::from_millis(1500)).await;

    assert_eq!(
        store.get().revision,
        before.revision,
        "после stop таймлайн не обновляется"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn logout_cancels_timeline_tasks() {
    let initial = room_response(
        "1",
        room_update(
            true,
            json!([text_message("$1", ALICE, "first", 1000)]),
            Some("history-token"),
            true,
        ),
    );
    let (server, script) = scripted_server(vec![initial]).await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let store = core.timeline(ROOM);
    wait_for_timeline(&store, "первое сообщение", |view| {
        !view.items.is_empty()
    })
    .await;

    core.logout().await.expect("logout должен пройти");

    let before = store.get();
    script.push(room_response(
        "2",
        room_update(
            false,
            json!([text_message("$live", DAVE, "live", 10_000)]),
            None,
            false,
        ),
    ));

    tokio::time::sleep(Duration::from_millis(1500)).await;

    assert_eq!(
        store.get().revision,
        before.revision,
        "после logout таймлайн не обновляется"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn drop_cancels_timeline_tasks() {
    let initial = room_response(
        "1",
        room_update(
            true,
            json!([text_message("$1", ALICE, "first", 1000)]),
            Some("history-token"),
            true,
        ),
    );
    let (server, script) = scripted_server(vec![initial]).await;

    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let store = core.timeline(ROOM);
    wait_for_timeline(&store, "первое сообщение", |view| {
        !view.items.is_empty()
    })
    .await;

    drop(core);

    let before = store.get();
    script.push(room_response(
        "2",
        room_update(
            false,
            json!([text_message("$live", DAVE, "live", 10_000)]),
            None,
            false,
        ),
    ));

    tokio::time::sleep(Duration::from_millis(1500)).await;

    assert_eq!(
        store.get().revision,
        before.revision,
        "после drop таймлайн не обновляется"
    );

    let requests_before = sync_request_count(&server).await;
    tokio::time::sleep(Duration::from_millis(1500)).await;
    let requests_after = sync_request_count(&server).await;

    assert!(
        requests_after <= requests_before + 1,
        "после drop задачи sync завершаются: {requests_before} → {requests_after}"
    );
}
