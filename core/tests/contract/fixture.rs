//! Перевод фикстуры контракта в ответы sliding sync и `/messages`.

use serde_json::{json, Map, Value};

use super::profile::{FixtureRoom, History, Message, Reaction, TimelineStateEvent};

/// Пользователь тестовой сессии.
pub const TEST_USER_ID: &str = "@tester:example.org";

/// Базовая метка времени фикстуры.
const BASE_TS: i64 = 1_700_000_000_000;

/// Счётчик событий фикстуры для стабильных меток времени.
#[derive(Default)]
pub struct EventClock {
    /// Последний номер.
    next: i64,
}

impl EventClock {
    /// Возвращает следующую метку времени.
    pub fn tick(&mut self) -> i64 {
        self.next += 1;
        BASE_TS + self.next
    }
}

/// Событие состояния для `required_state`.
fn state_event(
    event_id: &str,
    event_type: &str,
    state_key: &str,
    sender: &str,
    content: Value,
    timestamp: i64,
) -> Value {
    json!({
        "type": event_type,
        "event_id": event_id,
        "sender": sender,
        "origin_server_ts": timestamp,
        "state_key": state_key,
        "content": content,
    })
}

/// Короткое событие состояния для `invite_state`.
fn stripped_event(event_type: &str, state_key: &str, sender: &str, content: Value) -> Value {
    json!({
        "type": event_type,
        "sender": sender,
        "state_key": state_key,
        "content": content,
    })
}

/// Событие таймлайна сообщения. Повторяет правила JS-driver.
pub fn message_event(room_id: &str, message: &Message, timestamp: i64) -> Value {
    let _ = room_id;
    let mut relation = Map::new();

    if let Some(replaces) = &message.replaces {
        relation.insert("rel_type".into(), json!("m.replace"));
        relation.insert("event_id".into(), json!(replaces));
    }
    if let Some(reply_to) = &message.reply_to {
        relation.insert("m.in_reply_to".into(), json!({ "event_id": reply_to }));
    }
    if let Some(thread_root) = &message.thread_root {
        relation.insert("rel_type".into(), json!("m.thread"));
        relation.insert("event_id".into(), json!(thread_root));
        relation.insert("m.in_reply_to".into(), json!({ "event_id": thread_root }));
    }

    let mut content = if let Some(content) = &message.content {
        content.as_object().cloned().unwrap_or_default()
    } else if message.encrypted {
        let mut content = Map::new();
        content.insert("algorithm".into(), json!("m.megolm.v1.aes-sha2"));
        content.insert("ciphertext".into(), json!(message.body));
        if !relation.is_empty() {
            content.insert("m.relates_to".into(), Value::Object(relation.clone()));
        }
        content
    } else {
        let mut content = Map::new();
        content.insert(
            "msgtype".into(),
            json!(message.msgtype.as_deref().unwrap_or("m.text")),
        );
        content.insert("body".into(), json!(message.body));
        if let Some(formatted) = &message.formatted_body {
            content.insert("formatted_body".into(), json!(formatted));
            content.insert("format".into(), json!("org.matrix.custom.html"));
        }
        if let Some(url) = &message.url {
            content.insert("url".into(), json!(url));
        }
        if let Some(filename) = &message.filename {
            content.insert("filename".into(), json!(filename));
        }
        if let Some(info) = &message.info {
            content.insert("info".into(), info.clone());
        }
        if message.replaces.is_some() {
            content.insert("m.new_content".into(), new_content(message));
        }
        if !relation.is_empty() {
            content.insert("m.relates_to".into(), Value::Object(relation.clone()));
        }
        content
    };

    if let Some(formatted) = &message.formatted_body {
        content.insert("formatted_body".into(), json!(formatted));
        content.insert("format".into(), json!("org.matrix.custom.html"));
    }
    if let Some(url) = &message.url {
        content.insert("url".into(), json!(url));
    }
    if let Some(filename) = &message.filename {
        content.insert("filename".into(), json!(filename));
    }
    if let Some(info) = &message.info {
        content.insert("info".into(), info.clone());
    }
    if message.replaces.is_some() && !content.contains_key("m.new_content") {
        content.insert("m.new_content".into(), new_content(message));
    }
    if message.replaces.is_some() || message.reply_to.is_some() || message.thread_root.is_some() {
        content.insert("m.relates_to".into(), Value::Object(relation));
    }
    if message.redacted && message.content.is_none() {
        content.clear();
    }

    let event_type = message.event_type.clone().unwrap_or_else(|| {
        if message.encrypted {
            "m.room.encrypted".to_owned()
        } else {
            "m.room.message".to_owned()
        }
    });
    let mut event = Map::new();
    event.insert("type".into(), json!(event_type));
    event.insert("event_id".into(), json!(message.event_id));
    event.insert("sender".into(), json!(message.sender));
    event.insert("origin_server_ts".into(), json!(timestamp));
    event.insert("content".into(), Value::Object(content));
    if let Some(state_key) = &message.state_key {
        event.insert("state_key".into(), json!(state_key));
    }
    if let Some(unsigned) = &message.unsigned {
        event.insert("unsigned".into(), unsigned.clone());
    }

    Value::Object(event)
}

/// Содержимое правки для `m.new_content`.
fn new_content(message: &Message) -> Value {
    let mut content = Map::new();
    content.insert(
        "msgtype".into(),
        json!(message.msgtype.as_deref().unwrap_or("m.text")),
    );
    content.insert("body".into(), json!(message.body));
    if let Some(formatted) = &message.formatted_body {
        content.insert("formatted_body".into(), json!(formatted));
        content.insert("format".into(), json!("org.matrix.custom.html"));
    }

    Value::Object(content)
}

/// Событие реакции.
pub fn reaction_event(room_id: &str, reaction: &Reaction, timestamp: i64) -> Value {
    let _ = room_id;
    json!({
        "type": "m.reaction",
        "event_id": reaction.event_id,
        "sender": reaction.sender,
        "origin_server_ts": timestamp,
        "content": {
            "m.relates_to": {
                "rel_type": "m.annotation",
                "event_id": reaction.target,
                "key": reaction.key,
            },
        },
    })
}

/// Событие удаления сообщения.
pub fn redaction_event(
    sender: &str,
    target: &str,
    event_id: &str,
    reason: Option<&str>,
    timestamp: i64,
) -> Value {
    json!({
        "type": "m.room.redaction",
        "event_id": event_id,
        "sender": sender,
        "origin_server_ts": timestamp,
        "redacts": target,
        "content": reason.map_or_else(Map::new, |reason| {
            let mut content = Map::new();
            content.insert("reason".into(), json!(reason));
            content
        }),
    })
}

/// Событие состояния из таймлайна.
pub fn timeline_state_event(event: &TimelineStateEvent, timestamp: i64) -> Value {
    let mut value = json!({
        "type": event.event_type,
        "event_id": event.event_id,
        "sender": event.sender,
        "origin_server_ts": timestamp,
        "state_key": event.state_key,
        "content": event.content,
    });
    if let Some(prev_content) = &event.prev_content {
        value["unsigned"] = json!({ "prev_content": prev_content });
    }

    value
}

/// Собирает события таймлайна комнаты в порядке фикстуры.
pub fn room_timeline(room: &FixtureRoom, clock: &mut EventClock) -> Vec<Value> {
    let mut events = Vec::new();

    for message in &room.messages {
        let timestamp = message.timestamp.unwrap_or_else(|| clock.tick());
        events.push(message_event(&room.room_id, message, timestamp));
        if message.redacted {
            let redaction_id = message
                .redaction_event_id
                .as_deref()
                .unwrap_or("$redaction");
            events.push(redaction_event(
                &message.sender,
                &message.event_id,
                redaction_id,
                message.redaction_reason.as_deref(),
                timestamp + 1,
            ));
        }
    }
    for reaction in &room.reactions {
        events.push(reaction_event(&room.room_id, reaction, clock.tick()));
    }
    for state in &room.timeline_state_events {
        let timestamp = state.timestamp.unwrap_or_else(|| clock.tick());
        events.push(timeline_state_event(state, timestamp));
    }

    events
}

/// События истории для `/messages` в порядке от новых к старым.
pub fn history_chunk(history: &History, clock: &mut EventClock) -> Value {
    let mut chunk: Vec<Value> = history
        .messages
        .iter()
        .map(|message| {
            let timestamp = message.timestamp.unwrap_or_else(|| clock.tick());
            message_event("", message, timestamp)
        })
        .collect();
    chunk.reverse();

    json!(chunk)
}

/// Ответ sync с комнатами и расширениями.
pub fn sync_response(pos: &str, rooms: Value, account_data: Value, receipts: Value) -> Value {
    let mut response = json!({
        "pos": pos,
        "lists": { "all_rooms": { "count": room_count(&rooms) } },
        "rooms": rooms,
    });
    let mut extensions = Map::new();
    if account_data
        .as_array()
        .is_some_and(|items| !items.is_empty())
    {
        extensions.insert("account_data".into(), json!({ "global": account_data }));
    }
    if receipts.as_object().is_some_and(|items| !items.is_empty()) {
        extensions.insert("receipts".into(), json!({ "rooms": receipts }));
    }
    if !extensions.is_empty() {
        response["extensions"] = Value::Object(extensions);
    }

    response
}

/// Число комнат в ответе.
fn room_count(rooms: &Value) -> usize {
    rooms.as_object().map_or(0, Map::len)
}

/// Данные комнат и расширения для ответа sync.
pub struct RoomUpdates {
    /// Карта комнат.
    pub rooms: Value,
    /// Глобальные account data.
    pub account_data: Value,
    /// Метки прочтения по комнатам.
    pub receipts: Value,
}

/// Собирает начальное обновление комнат из фикстуры.
pub fn initial_updates(fixture_rooms: &[FixtureRoom], clock: &mut EventClock) -> RoomUpdates {
    let mut rooms = Map::new();
    let mut account_data = Vec::new();
    let mut receipts = Map::new();
    let mut direct = Vec::new();
    let mut push_rules = Vec::new();

    for (index, room) in fixture_rooms.iter().enumerate() {
        let bump_stamp = index as u64 + 1;
        let entry = if room.membership == "invite" {
            json!({
                "initial": true,
                "bump_stamp": bump_stamp,
                "invite_state": [
                    stripped_event("m.room.member", TEST_USER_ID, &room.room_id, json!({
                        "membership": "invite",
                    })),
                    stripped_event("m.room.name", "", TEST_USER_ID, json!({
                        "name": room.name.clone().unwrap_or_default(),
                    })),
                ],
            })
        } else {
            let mut required_state = Vec::new();
            let mut timestamp = clock.tick();

            if let Some(version) = &room.room_version {
                required_state.push(state_event(
                    "$create",
                    "m.room.create",
                    "",
                    TEST_USER_ID,
                    json!({ "room_version": version }),
                    timestamp,
                ));
            } else if room.space {
                required_state.push(state_event(
                    "$create",
                    "m.room.create",
                    "",
                    TEST_USER_ID,
                    json!({ "type": "m.space" }),
                    timestamp,
                ));
            }
            if let Some(room_type) = &room.room_type {
                required_state.push(state_event(
                    "$create-type",
                    "m.room.create",
                    "",
                    TEST_USER_ID,
                    json!({ "type": room_type }),
                    timestamp,
                ));
            }
            if let Some(name) = &room.name {
                required_state.push(state_event(
                    "$name",
                    "m.room.name",
                    "",
                    TEST_USER_ID,
                    json!({ "name": name }),
                    timestamp,
                ));
            }
            if let Some(topic) = &room.topic {
                required_state.push(state_event(
                    "$topic",
                    "m.room.topic",
                    "",
                    TEST_USER_ID,
                    json!({ "topic": topic }),
                    timestamp,
                ));
            }
            if room.encrypted {
                required_state.push(state_event(
                    "$encryption",
                    "m.room.encryption",
                    "",
                    TEST_USER_ID,
                    json!({ "algorithm": "m.megolm.v1.aes-sha2" }),
                    timestamp,
                ));
            }
            for child in &room.children {
                required_state.push(state_event(
                    "$child",
                    "m.space.child",
                    child,
                    TEST_USER_ID,
                    json!({ "via": ["example.org"] }),
                    timestamp,
                ));
            }
            for member in &room.members {
                let mut member_content = json!({
                    "membership": member.membership.as_deref().unwrap_or("join"),
                    "displayname": member.display_name,
                });
                if let Some(avatar_url) = &member.avatar_url {
                    member_content["avatar_url"] = json!(avatar_url);
                }
                required_state.push(state_event(
                    "$member",
                    "m.room.member",
                    &member.user_id,
                    &member.user_id,
                    member_content,
                    timestamp,
                ));
            }
            if room.membership == "leave" {
                required_state.push(state_event(
                    "$leave",
                    "m.room.member",
                    TEST_USER_ID,
                    TEST_USER_ID,
                    json!({ "membership": "leave" }),
                    timestamp,
                ));
            }

            timestamp = clock.tick();
            let timeline = room_timeline(room, clock);
            let mut entry = Map::new();
            entry.insert("initial".into(), json!(true));
            entry.insert("bump_stamp".into(), json!(bump_stamp));
            entry.insert("is_dm".into(), json!(room.direct));
            entry.insert("required_state".into(), Value::Array(required_state));
            entry.insert("timeline".into(), Value::Array(timeline));
            entry.insert("limited".into(), json!(true));
            if let Some(token) = &room.backward_token {
                entry.insert("prev_batch".into(), json!(token));
            }
            if let Some(unread) = &room.unread {
                entry.insert("notification_count".into(), json!(unread.total));
                entry.insert("highlight_count".into(), json!(unread.highlight));
            }
            Value::Object(entry)
        };

        rooms.insert(room.room_id.clone(), entry);
        if room.direct {
            direct.push(json!(room.room_id));
        }
        if let Some(mode) = &room.notification_mode {
            if mode != "all" {
                push_rules.push(json!({
                    "rule_id": room.room_id,
                    "enabled": true,
                    "actions": if mode == "mute" { json!([]) } else { json!(["highlight"]) },
                    "conditions": [{ "kind": "event_match", "key": "room_id", "pattern": room.room_id }],
                }));
            }
        }
        if !room.receipts.is_empty() {
            let mut content = Map::new();
            for receipt in &room.receipts {
                content
                    .entry(receipt.event_id.clone())
                    .or_insert_with(|| json!({ "m.read": {} }))["m.read"][&receipt.user_id] =
                    json!({ "ts": 1 });
            }
            receipts.insert(
                room.room_id.clone(),
                json!({ "type": "m.receipt", "content": content }),
            );
        }
    }

    if !direct.is_empty() {
        account_data.push(json!({
            "type": "m.direct",
            "content": { TEST_USER_ID: direct },
        }));
    }
    if !push_rules.is_empty() {
        account_data.push(json!({
            "type": "m.push_rules",
            "content": { "global": { "override": push_rules } },
        }));
    }

    RoomUpdates {
        rooms: Value::Object(rooms),
        account_data: Value::Array(account_data),
        receipts: Value::Object(receipts),
    }
}

/// Собирает инкрементальное обновление комнат из фикстуры.
///
/// Имя и членство приходят через `required_state`, новые сообщения через
/// `timeline`.
pub fn incremental_updates(
    fixture_rooms: &[FixtureRoom],
    clock: &mut EventClock,
    bump_start: u64,
) -> RoomUpdates {
    let mut rooms = Map::new();
    let mut receipts = Map::new();

    for (index, room) in fixture_rooms.iter().enumerate() {
        let bump_stamp = bump_start + index as u64;
        let timestamp = clock.tick();
        let mut required_state = Vec::new();

        if let Some(name) = &room.name {
            required_state.push(state_event(
                &format!("$name-{bump_stamp}"),
                "m.room.name",
                "",
                TEST_USER_ID,
                json!({ "name": name }),
                timestamp,
            ));
        }
        if room.membership == "join" {
            required_state.push(state_event(
                &format!("$join-{bump_stamp}"),
                "m.room.member",
                TEST_USER_ID,
                TEST_USER_ID,
                json!({ "membership": "join" }),
                timestamp,
            ));
        }

        let timeline = room_timeline(room, clock);
        let mut entry = Map::new();
        entry.insert("bump_stamp".into(), json!(bump_stamp));
        if !required_state.is_empty() {
            entry.insert("required_state".into(), Value::Array(required_state));
        }
        if !timeline.is_empty() {
            entry.insert("timeline".into(), Value::Array(timeline));
            entry.insert("limited".into(), json!(false));
        }
        rooms.insert(room.room_id.clone(), Value::Object(entry));

        if !room.receipts.is_empty() {
            let mut content = Map::new();
            for receipt in &room.receipts {
                content
                    .entry(receipt.event_id.clone())
                    .or_insert_with(|| json!({ "m.read": {} }))["m.read"][&receipt.user_id] =
                    json!({ "ts": 1 });
            }
            receipts.insert(
                room.room_id.clone(),
                json!({ "type": "m.receipt", "content": content }),
            );
        }
    }

    RoomUpdates {
        rooms: Value::Object(rooms),
        account_data: json!([]),
        receipts: Value::Object(receipts),
    }
}
