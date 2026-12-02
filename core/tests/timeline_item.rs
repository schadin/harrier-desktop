//! Tagged union `TimelineItem`: варианты `kind` и их JSON-форма.

use harrier_core::TimelineItem;
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{json, Value};

fn roundtrip<T>(value: Value) -> Value
where
    T: Serialize + DeserializeOwned,
{
    let text = serde_json::to_string(&value).expect("входной JSON должен сериализоваться");
    let dto: T = serde_json::from_str(&text).expect("JSON должен разбираться в DTO");
    serde_json::to_value(&dto).expect("DTO должен сериализоваться")
}

fn base(event_type: &str) -> Value {
    json!({
        "eventId": "$event1",
        "roomId": "!room:example.org",
        "sender": "@alice:example.org",
        "timestamp": 1700000000000i64,
        "eventType": event_type,
        "preview": "привет",
    })
}

fn with_base(kind: &str, event_type: &str, extra: Value) -> Value {
    let mut item = base(event_type);
    let object = item.as_object_mut().expect("базовый элемент — объект");
    object.insert("kind".to_string(), json!(kind));
    for (key, value) in extra.as_object().expect("дополнение — объект") {
        object.insert(key.clone(), value.clone());
    }
    item
}

#[test]
fn message_item_roundtrip() {
    let expected = with_base(
        "message",
        "m.room.message",
        json!({
            "content": {
                "msgtype": "m.text",
                "body": "привет",
                "formattedBody": "<b>привет</b>",
                "format": "org.matrix.custom.html",
                "raw": { "msgtype": "m.text", "body": "привет" },
            },
            "status": "sent",
            "localId": "local-1",
            "edited": true,
            "editEventId": "$edit",
            "replyTo": "$root",
        }),
    );

    assert_eq!(roundtrip::<TimelineItem>(expected.clone()), expected);
}

#[test]
fn message_item_omits_empty_optional_fields() {
    let expected = with_base(
        "message",
        "m.room.message",
        json!({
            "content": { "msgtype": "m.text", "body": "привет", "raw": {} },
            "status": "sending",
        }),
    );

    let parsed = roundtrip::<TimelineItem>(expected.clone());
    assert_eq!(parsed, expected);
    for key in ["localId", "edited", "editEventId", "replyTo"] {
        assert!(
            parsed.get(key).is_none(),
            "пустое поле {key} не должно попадать в JSON"
        );
    }
}

#[test]
fn sticker_item_roundtrip() {
    let expected = with_base(
        "sticker",
        "m.sticker",
        json!({
            "content": {
                "body": "кот",
                "url": "mxc://example.org/sticker",
                "info": { "w": 128, "h": 128 },
            },
        }),
    );

    assert_eq!(roundtrip::<TimelineItem>(expected.clone()), expected);
}

#[test]
fn state_item_roundtrip() {
    let expected = with_base(
        "state",
        "m.room.topic",
        json!({
            "stateKey": "",
            "content": { "topic": "Тема" },
            "prevContent": { "topic": "Старая тема" },
        }),
    );

    assert_eq!(roundtrip::<TimelineItem>(expected.clone()), expected);
}

#[test]
fn encrypted_item_roundtrip_without_message_text() {
    let expected = with_base(
        "encrypted",
        "m.room.encrypted",
        json!({
            "content": {
                "algorithm": "m.megolm.v1.aes-sha2",
                "ciphertext": "AwgAEnB",
                "sender_key": "sender-key",
                "session_id": "session-id",
            },
            "failure": "missing-keys",
            "failureCode": "MEGOLM_KEY_WITHHELD",
        }),
    );

    let parsed = roundtrip::<TimelineItem>(expected.clone());
    assert_eq!(parsed, expected);
    assert!(
        parsed.get("body").is_none(),
        "encrypted элемент не должен содержать текст сообщения"
    );
    assert!(
        parsed.get("decrypted").is_none(),
        "encrypted элемент не должен сообщать статус расшифровки"
    );
}

#[test]
fn redacted_item_roundtrip() {
    let expected = with_base(
        "redacted",
        "m.room.message",
        json!({
            "redactionReason": "спам",
            "redactionEventId": "$redaction",
        }),
    );

    assert_eq!(roundtrip::<TimelineItem>(expected.clone()), expected);
}

#[test]
fn unsupported_item_roundtrip() {
    let expected = with_base(
        "unsupported",
        "org.example.custom",
        json!({
            "content": { "payload": { "nested": [1, 2, 3] } },
        }),
    );

    assert_eq!(roundtrip::<TimelineItem>(expected.clone()), expected);
}

#[test]
fn unknown_kind_is_rejected() {
    let unknown = with_base("poll", "org.matrix.msc3381.poll", json!({ "content": {} }));

    assert!(serde_json::from_value::<TimelineItem>(unknown).is_err());
}
