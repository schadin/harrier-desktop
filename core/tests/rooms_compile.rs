//! Compile test: публичный интерфейс комнат не требует типов SDK и Ruma.

use harrier_core::{
    CoreError, HarrierCore, RoomSummaryView, RoomView, SnapshotStore, Subscription,
};

/// Проверяет, что хранилище работает с обычными DTO.
fn accepts_summary_store(store: &SnapshotStore<Vec<RoomSummaryView>>) -> u64 {
    store.get().revision
}

/// Проверяет, что детали комнаты работают с обычными DTO.
fn accepts_room_store(store: &SnapshotStore<Option<RoomView>>) -> bool {
    store.get().value.is_some()
}

/// Проверяет вызов обновления комнаты без типов SDK.
fn accepts_future(future: impl std::future::Future<Output = Result<(), CoreError>>) -> bool {
    let _ = future;
    true
}

#[test]
fn rooms_api_compiles_without_sdk_and_ruma_types() {
    let core = HarrierCore::new();

    let summaries: SnapshotStore<Vec<RoomSummaryView>> = core.rooms();
    let details: SnapshotStore<Option<RoomView>> = core.room("!room:example.org");
    let _revision = accepts_summary_store(&summaries);
    let _has_details = accepts_room_store(&details);
    let future_accepted = accepts_future(core.refresh_room("!room:example.org"));

    assert!(future_accepted);
}

#[test]
fn room_dtos_compile_as_plain_values() {
    let summary = RoomSummaryView {
        room_id: "!room:example.org".to_owned(),
        name: "Room".to_owned(),
        last_active_timestamp: 42,
        membership: harrier_core::Membership::Join,
        is_direct: false,
        is_space: false,
        room_type: None,
        unread: None,
        notification_mode: None,
    };

    let json = serde_json::to_value(&summary).expect("DTO должен сериализоваться");

    assert_eq!(json["roomId"], "!room:example.org");
    assert_eq!(json["lastActiveTimestamp"], 42);
    assert!(json.get("unread").is_none());
    assert_eq!(
        json["membership"], "join",
        "membership должен использовать строку контракта"
    );

    let _subscription: Option<Subscription> = None;
}
