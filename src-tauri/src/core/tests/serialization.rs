//! Тесты сериализации DTO и защиты payload от типов SDK и секретов.

use harrier_core::{
    CoreError, CoreErrorCode, HomeserverInfo, LoginFlowView, LoginFlowsView, LoginResponseView,
    Membership, RoomSummaryView, RoomView, ServerDiscoveryView, SessionView, SyncPhase, SyncView,
    TimelineView,
};
use serde_json::json;

use crate::core::dto::{ChannelSnapshot, CoreChannel};
use harrier_core::JsonValue;

fn room_summary() -> RoomSummaryView {
    RoomSummaryView {
        room_id: "!room:example.org".to_owned(),
        name: "Комната".to_owned(),
        last_active_timestamp: 1_700_000_000_000,
        membership: Membership::Join,
        is_direct: false,
        is_space: false,
        room_type: None,
        unread: None,
        notification_mode: None,
    }
}

fn room_view() -> RoomView {
    RoomView {
        room_id: "!room:example.org".to_owned(),
        name: "Комната".to_owned(),
        last_active_timestamp: 1_700_000_000_000,
        membership: Membership::Join,
        is_direct: false,
        is_space: false,
        room_type: None,
        unread: None,
        notification_mode: None,
        topic: None,
        encrypted: false,
        guest_can_join: None,
        member_count: None,
        history_visibility: None,
        join_rule: None,
        join_rule_content: None,
        room_version: None,
        canonical_alias: None,
        dm_user_id: None,
        avatar_mxc: None,
        dm_avatar_mxc: None,
        via_servers: Vec::new(),
        space_children: Vec::new(),
    }
}

fn timeline_view() -> TimelineView {
    TimelineView {
        room_id: "!room:example.org".to_owned(),
        items: Vec::new(),
        has_backward_history: false,
        read_up_to: None,
        unread_start_index: None,
        focused_event_id: None,
    }
}

fn login_response() -> LoginResponseView {
    LoginResponseView {
        access_token: "secret-access-token".to_owned(),
        device_id: "DEVICE".to_owned(),
        user_id: "@user:example.org".to_owned(),
    }
}

fn json_value<T: serde::Serialize>(value: &T) -> serde_json::Value {
    serde_json::to_value(value).expect("DTO должен сериализоваться")
}

#[test]
fn session_view_uses_camel_case() {
    let value = json_value(&SessionView {
        user_id: "@user:example.org".to_owned(),
        device_id: "DEVICE".to_owned(),
        ready: true,
    });

    assert_eq!(
        value,
        json!({
            "userId": "@user:example.org",
            "deviceId": "DEVICE",
            "ready": true,
        })
    );
}

#[test]
fn discovery_keeps_protocol_key_and_snake_case_url() {
    let value = json_value(&ServerDiscoveryView {
        homeserver: HomeserverInfo {
            base_url: "https://matrix.example.org".to_owned(),
        },
    });

    assert_eq!(
        value,
        json!({
            "m.homeserver": {"base_url": "https://matrix.example.org"},
        })
    );
}

#[test]
fn login_flows_use_contract_field_names_and_omit_optional() {
    let value = json_value(&LoginFlowsView {
        flows: vec![LoginFlowView {
            flow_type: "m.login.password".to_owned(),
            identity_providers: None,
        }],
    });

    assert_eq!(
        value,
        json!({
            "flows": [{"type": "m.login.password"}],
        })
    );
}

#[test]
fn room_summary_uses_camel_case_and_omits_optional_fields() {
    let value = json_value(&room_summary());

    assert_eq!(value["roomId"], json!("!room:example.org"));
    assert_eq!(value["lastActiveTimestamp"], json!(1_700_000_000_000_i64));
    assert_eq!(value["membership"], json!("join"));
    assert_eq!(value["isDirect"], json!(false));
    assert!(value.get("roomType").is_none());
    assert!(value.get("unread").is_none());
    assert!(value.get("notificationMode").is_none());
}

#[test]
fn room_view_uses_camel_case_and_omits_optional_fields() {
    let value = json_value(&room_view());

    assert_eq!(value["roomId"], json!("!room:example.org"));
    assert_eq!(value["encrypted"], json!(false));
    assert_eq!(value["viaServers"], json!([]));
    assert_eq!(value["spaceChildren"], json!([]));
    assert!(value.get("roomVersion").is_none());
    assert!(value.get("dmUserId").is_none());
}

#[test]
fn timeline_view_uses_camel_case_and_omits_optional_fields() {
    let value = json_value(&timeline_view());

    assert_eq!(value["roomId"], json!("!room:example.org"));
    assert_eq!(value["items"], json!([]));
    assert_eq!(value["hasBackwardHistory"], json!(false));
    assert!(value.get("readUpTo").is_none());
    assert!(value.get("unreadStartIndex").is_none());
    assert!(value.get("focusedEventId").is_none());
}

#[test]
fn core_error_uses_kebab_code_and_omits_absent_fields() {
    let value = json_value(&CoreError::new(
        CoreErrorCode::Unsupported,
        "операция вне профиля",
    ));

    assert_eq!(value["code"], json!("unsupported"));
    assert_eq!(value["message"], json!("операция вне профиля"));
    assert_eq!(value["retryable"], json!(false));
    assert!(value.get("httpStatus").is_none());
    assert!(value.get("errcode").is_none());
    assert!(value.get("retryAfterMs").is_none());
    assert!(value.get("data").is_none());
}

#[test]
fn channel_snapshot_has_only_revision_and_value() {
    let snapshot = ChannelSnapshot {
        revision: 3,
        value: serde_json::from_value::<JsonValue>(json!({
            "phase": SyncPhase::Idle,
        }))
        .expect("значение канала должно читаться"),
    };

    let value = json_value(&snapshot);
    let object = value
        .as_object()
        .expect("snapshot канала должен быть объектом");

    assert_eq!(object.len(), 2, "payload канала не содержит лишних полей");
    assert_eq!(value["revision"], json!(3));
    assert_eq!(value["value"]["phase"], json!("idle"));
}

#[test]
fn channel_payloads_do_not_contain_session_secrets() {
    let payloads = [
        ChannelSnapshot::from_snapshot(&harrier_core::Snapshot {
            revision: 0,
            value: SyncView {
                phase: SyncPhase::Prepared,
                error: None,
            },
        })
        .expect("sync snapshot"),
        ChannelSnapshot::from_snapshot(&harrier_core::Snapshot {
            revision: 1,
            value: vec![room_summary()],
        })
        .expect("rooms snapshot"),
        ChannelSnapshot::from_snapshot(&harrier_core::Snapshot {
            revision: 2,
            value: Some(room_view()),
        })
        .expect("room snapshot"),
        ChannelSnapshot::from_snapshot(&harrier_core::Snapshot {
            revision: 3,
            value: timeline_view(),
        })
        .expect("timeline snapshot"),
    ];

    for payload in payloads {
        let text = json_value(&payload).to_string();

        for secret in [
            "accessToken",
            "access_token",
            "password",
            "secret-access-token",
        ] {
            assert!(
                !text.contains(secret),
                "payload канала не должен содержать {secret}: {text}"
            );
        }
    }
}

#[test]
fn login_response_is_the_only_payload_with_access_token() {
    let value = json_value(&login_response());

    assert_eq!(value["accessToken"], json!("secret-access-token"));
    assert_eq!(value["deviceId"], json!("DEVICE"));
    assert_eq!(value["userId"], json!("@user:example.org"));
}

#[test]
fn command_layer_does_not_reference_sdk_types() {
    let sources = [
        ("dto.rs", include_str!("../dto.rs")),
        ("commands.rs", include_str!("../commands.rs")),
        ("channels.rs", include_str!("../channels.rs")),
    ];

    for (name, source) in sources {
        for forbidden in ["matrix_sdk::", "matrix_sdk_ui::", "ruma::", "MatrixSession"] {
            assert!(
                !source.contains(forbidden),
                "{name} не должен содержать {forbidden}"
            );
        }
    }
}

#[test]
fn channel_names_match_contract() {
    let names: Vec<&str> = CoreChannel::all()
        .iter()
        .map(|channel| channel.name())
        .collect();

    assert_eq!(
        names,
        vec!["core:sync", "core:rooms", "core:room", "core:timeline"]
    );
}
