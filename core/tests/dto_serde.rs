//! Проверки JSON-формы DTO фазы 1 против контракта `@harrier/core`.

use harrier_core::{
    CoreError, CoreErrorCode, JsonValue, LoginResponseView, RoomSummaryView, RoomView,
    ServerDiscoveryView, SessionView, SyncPhase, SyncView, TimelineItem, TimelineView,
    UnreadCountView,
};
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

#[test]
fn session_view_uses_camel_case() {
    let expected = json!({
        "userId": "@alice:example.org",
        "deviceId": "DEVICEID",
        "ready": true,
    });

    assert_eq!(roundtrip::<SessionView>(expected.clone()), expected);
}

#[test]
fn session_view_rejects_snake_case_keys() {
    let snake = json!({
        "user_id": "@alice:example.org",
        "device_id": "DEVICEID",
        "ready": true,
    });

    assert!(
        serde_json::from_value::<SessionView>(snake).is_err(),
        "DTO не должен принимать snake_case ключи"
    );
}

#[test]
fn login_response_view_roundtrip() {
    let expected = json!({
        "accessToken": "syt_token",
        "deviceId": "DEVICEID",
        "userId": "@alice:example.org",
    });

    assert_eq!(roundtrip::<LoginResponseView>(expected.clone()), expected);
}

#[test]
fn server_discovery_view_roundtrip() {
    let expected = json!({
        "m.homeserver": { "base_url": "https://matrix.example.org" },
    });

    assert_eq!(roundtrip::<ServerDiscoveryView>(expected.clone()), expected);
}

#[test]
fn sync_view_roundtrip_omits_missing_error() {
    let idle = json!({ "phase": "idle" });
    assert_eq!(roundtrip::<SyncView>(idle.clone()), idle);

    let failed = json!({ "phase": "error", "error": "sync failed" });
    assert_eq!(roundtrip::<SyncView>(failed.clone()), failed);

    let text = serde_json::to_string(&SyncPhase::Prepared).expect("фаза должна сериализоваться");
    assert_eq!(text, "\"prepared\"");
}

#[test]
fn room_summary_view_roundtrip() {
    let expected = json!({
        "roomId": "!room:example.org",
        "name": "Комната",
        "lastActiveTimestamp": 1700000000000i64,
        "membership": "join",
        "isDirect": false,
        "isSpace": false,
    });

    assert_eq!(roundtrip::<RoomSummaryView>(expected.clone()), expected);
}

#[test]
fn room_summary_view_keeps_optional_fields() {
    let expected = json!({
        "roomId": "!room:example.org",
        "name": "Комната",
        "lastActiveTimestamp": 1700000000000i64,
        "membership": "invite",
        "isDirect": true,
        "isSpace": false,
        "roomType": "m.space",
        "unread": { "total": 3, "highlight": 1 },
        "notificationMode": "mentions",
    });

    assert_eq!(roundtrip::<RoomSummaryView>(expected.clone()), expected);
    assert_eq!(
        roundtrip::<UnreadCountView>(json!({ "total": 0, "highlight": 0 })),
        json!({ "total": 0, "highlight": 0 })
    );
}

#[test]
fn room_view_roundtrip_with_required_fields_only() {
    let expected = json!({
        "roomId": "!room:example.org",
        "name": "Комната",
        "lastActiveTimestamp": 1700000000000i64,
        "membership": "join",
        "isDirect": false,
        "isSpace": false,
        "encrypted": true,
        "viaServers": ["example.org"],
        "spaceChildren": [],
    });

    assert_eq!(roundtrip::<RoomView>(expected.clone()), expected);
}

#[test]
fn room_view_keeps_optional_details() {
    let expected = json!({
        "roomId": "!room:example.org",
        "name": "Комната",
        "lastActiveTimestamp": 1700000000000i64,
        "membership": "join",
        "isDirect": false,
        "isSpace": false,
        "roomType": "m.space",
        "unread": { "total": 2, "highlight": 0 },
        "notificationMode": "mute",
        "topic": "Тема",
        "encrypted": false,
        "guestCanJoin": true,
        "memberCount": 2,
        "historyVisibility": "shared",
        "joinRule": "public",
        "joinRuleContent": { "join_rule": "public" },
        "roomVersion": "10",
        "canonicalAlias": "#room:example.org",
        "dmUserId": "@bob:example.org",
        "avatarMxc": "mxc://example.org/avatar",
        "dmAvatarMxc": "mxc://example.org/dm",
        "viaServers": ["example.org", "alt.example.org"],
        "spaceChildren": ["!child:example.org"],
    });

    assert_eq!(roundtrip::<RoomView>(expected.clone()), expected);
}

#[test]
fn timeline_view_roundtrip() {
    let empty = json!({
        "roomId": "!room:example.org",
        "items": [],
        "hasBackwardHistory": false,
    });
    assert_eq!(roundtrip::<TimelineView>(empty.clone()), empty);

    let filled = json!({
        "roomId": "!room:example.org",
        "items": [
            {
                "kind": "redacted",
                "eventId": "$event1",
                "roomId": "!room:example.org",
                "sender": "@alice:example.org",
                "timestamp": 1700000000000i64,
                "eventType": "m.room.message",
                "preview": "",
            },
        ],
        "hasBackwardHistory": true,
        "readUpTo": "$event2",
        "unreadStartIndex": 1,
        "focusedEventId": "$event3",
    });
    assert_eq!(roundtrip::<TimelineView>(filled.clone()), filled);
}

#[test]
fn core_error_roundtrip_omits_empty_optionals() {
    let expected = json!({
        "code": "unauthorized",
        "message": "Неверный токен",
        "retryable": false,
    });

    assert_eq!(roundtrip::<CoreError>(expected.clone()), expected);
}

#[test]
fn core_error_keeps_retry_metadata() {
    let expected = json!({
        "code": "rate-limited",
        "message": "Слишком много запросов",
        "retryable": true,
        "httpStatus": 429,
        "errcode": "M_LIMIT_EXCEEDED",
        "data": { "errcode": "M_LIMIT_EXCEEDED" },
        "retryAfterMs": 1000,
    });

    assert_eq!(roundtrip::<CoreError>(expected.clone()), expected);
}

#[test]
fn core_error_codes_use_kebab_case() {
    for (code, expected) in [
        (CoreErrorCode::Unknown, "unknown"),
        (CoreErrorCode::Network, "network"),
        (CoreErrorCode::Unauthorized, "unauthorized"),
        (CoreErrorCode::Forbidden, "forbidden"),
        (CoreErrorCode::NotFound, "not-found"),
        (CoreErrorCode::InvalidRequest, "invalid-request"),
        (CoreErrorCode::Conflict, "conflict"),
        (CoreErrorCode::RateLimited, "rate-limited"),
        (CoreErrorCode::Unsupported, "unsupported"),
        (CoreErrorCode::Cancelled, "cancelled"),
    ] {
        assert_eq!(
            serde_json::to_value(code).expect("код должен сериализоваться"),
            json!(expected)
        );
    }
}

#[test]
fn json_value_stays_recursive_in_dto_fields() {
    let nested = json!({
        "code": "unknown",
        "message": "Ошибка",
        "retryable": false,
        "data": { "list": [1, true, null, "text", { "deep": 2.5 }] },
    });

    let dto: CoreError = serde_json::from_value(nested.clone()).expect("JSON должен разбираться");
    match dto.data {
        Some(JsonValue::Object(_)) => {}
        other => panic!("ожидался объект JsonValue, получено {other:?}"),
    }
    assert_eq!(
        serde_json::to_value(&dto).expect("DTO должен сериализоваться"),
        nested
    );
}

#[test]
fn timeline_item_kind_tag_is_required() {
    let without_kind = json!({
        "eventId": "$event1",
        "roomId": "!room:example.org",
        "sender": "@alice:example.org",
        "timestamp": 1700000000000i64,
        "eventType": "m.room.message",
        "preview": "привет",
        "content": { "msgtype": "m.text", "body": "привет", "raw": {} },
        "status": "sent",
    });

    assert!(serde_json::from_value::<TimelineItem>(without_kind).is_err());
}
