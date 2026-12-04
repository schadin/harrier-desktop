//! Публичные сценарии sync и комнат через mock HTTP.

mod support;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use harrier_core::{
    CoreErrorCode, HarrierCore, Membership, NotificationMode, RoomSummaryView, RoomView, Snapshot,
    SyncPhase, UnreadCountView,
};

use serde_json::json;
use support::{
    login, login_and_start, mount_login_ok, mount_versions, mount_versions_without_sliding_sync,
    requests_to, rooms_server, start_server, summary, wait_for_phase, wait_for_rooms, CHILD_ROOM,
    DIRECT_ROOM, EMPTY_ROOM, INVITED_ROOM, JOINED_ROOM, LEFT_ROOM, SLIDING_SYNC_PATH, SPACE_ROOM,
    SYNC_PATH,
};
use wiremock::matchers::{method, path};
use wiremock::{Mock, ResponseTemplate};

/// Журнал снимков списка комнат.
#[derive(Clone, Default)]
struct RoomsLog {
    snapshots: Arc<Mutex<Vec<Snapshot<Vec<RoomSummaryView>>>>>,
}

impl RoomsLog {
    /// Подключает слушателя к хранилищу комнат.
    fn attach(
        store: &harrier_core::SnapshotStore<Vec<RoomSummaryView>>,
    ) -> (Self, harrier_core::Subscription) {
        let log = Self::default();
        let sink = Arc::clone(&log.snapshots);
        let subscription = store.subscribe(move |snapshot| {
            sink.lock()
                .unwrap_or_else(|error| error.into_inner())
                .push(snapshot);
        });
        (log, subscription)
    }

    /// Возвращает снимки из журнала.
    fn snapshots(&self) -> Vec<Snapshot<Vec<RoomSummaryView>>> {
        self.snapshots
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    }
}

/// Ждёт снимок деталей комнаты с заданной минимальной ревизией.
async fn wait_for_room_view(
    store: &harrier_core::SnapshotStore<Option<RoomView>>,
    min_revision: u64,
) -> RoomView {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(10);

    loop {
        let snapshot = store.get();
        if snapshot.revision >= min_revision {
            if let Some(view) = snapshot.value {
                return view;
            }
        }

        if tokio::time::Instant::now() >= deadline {
            panic!(
                "детали комнаты не появились: ревизия {}, значение {:?}",
                snapshot.revision, snapshot.value
            );
        }

        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// Ждёт нового имени комнаты в списке.
async fn wait_for_renamed_room(
    store: &harrier_core::SnapshotStore<Vec<RoomSummaryView>>,
    room_id: &str,
    name: &str,
) -> Snapshot<Vec<RoomSummaryView>> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(10);

    loop {
        let snapshot = store.get();
        if snapshot
            .value
            .iter()
            .any(|room| room.room_id == room_id && room.name == name)
        {
            return snapshot;
        }

        if tokio::time::Instant::now() >= deadline {
            panic!(
                "комната {room_id} не получила имя {name}: {:?}",
                snapshot.value
            );
        }

        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn initial_sync_publishes_joined_invited_and_left_rooms() {
    let server = rooms_server().await;
    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let snapshot = wait_for_rooms(&core.rooms(), 6).await;
    let rooms = snapshot.value;

    assert_eq!(summary(&rooms, JOINED_ROOM).membership, Membership::Join);
    assert_eq!(summary(&rooms, INVITED_ROOM).membership, Membership::Invite);
    assert_eq!(summary(&rooms, LEFT_ROOM).membership, Membership::Leave);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn initial_sync_keeps_room_ids_stable() {
    let server = rooms_server().await;
    let core = HarrierCore::new();
    let rooms_store = core.rooms();
    let (log, _subscription) = RoomsLog::attach(&rooms_store);

    login_and_start(&core, &server).await;
    let snapshot = wait_for_rooms(&rooms_store, 6).await;
    let ids: Vec<&str> = snapshot
        .value
        .iter()
        .map(|room| room.room_id.as_str())
        .collect();

    for expected in [
        JOINED_ROOM,
        INVITED_ROOM,
        LEFT_ROOM,
        DIRECT_ROOM,
        SPACE_ROOM,
        EMPTY_ROOM,
    ] {
        assert!(ids.contains(&expected), "нет комнаты {expected}: {ids:?}");
    }

    let snapshots = log.snapshots();
    assert!(
        snapshots
            .windows(2)
            .all(|pair| pair[0].revision < pair[1].revision),
        "ревизия должна возрастать: {:?}",
        snapshots
            .iter()
            .map(|item| item.revision)
            .collect::<Vec<_>>()
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn summary_marks_direct_space_and_room_type() {
    let server = rooms_server().await;
    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let rooms = wait_for_rooms(&core.rooms(), 6).await.value;

    assert!(
        summary(&rooms, DIRECT_ROOM).is_direct,
        "личный диалог должен иметь isDirect"
    );
    assert!(
        !summary(&rooms, JOINED_ROOM).is_direct,
        "обычная комната не должна быть личным диалогом"
    );
    assert!(
        summary(&rooms, SPACE_ROOM).is_space,
        "пространство должно иметь isSpace"
    );
    assert_eq!(
        summary(&rooms, SPACE_ROOM).room_type.as_deref(),
        Some("m.space")
    );
    assert_eq!(
        summary(&rooms, JOINED_ROOM).room_type.as_deref(),
        Some("org.matrix.msc3417.call")
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn summary_exposes_unread_and_notification_mode() {
    let server = rooms_server().await;
    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let rooms = wait_for_rooms(&core.rooms(), 6).await.value;
    let joined = summary(&rooms, JOINED_ROOM);

    assert_eq!(
        joined.unread,
        Some(UnreadCountView {
            total: 3,
            highlight: 1,
        })
    );
    assert_eq!(joined.notification_mode, Some(NotificationMode::Mute));
    assert_eq!(
        summary(&rooms, INVITED_ROOM).notification_mode,
        Some(NotificationMode::All)
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn empty_room_has_activity_timestamp() {
    let server = rooms_server().await;
    let core = HarrierCore::new();
    login_and_start(&core, &server).await;

    let rooms = wait_for_rooms(&core.rooms(), 6).await.value;
    let timestamp = summary(&rooms, EMPTY_ROOM).last_active_timestamp;

    assert!(
        timestamp <= 0,
        "пустая комната должна давать неположительную метку времени: {timestamp}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn room_view_exposes_topic_encryption_version_join_rule_and_members() {
    let server = rooms_server().await;
    let core = HarrierCore::new();
    login_and_start(&core, &server).await;
    wait_for_rooms(&core.rooms(), 6).await;

    let view = wait_for_room_view(&core.room(JOINED_ROOM), 1).await;

    assert_eq!(view.room_id, JOINED_ROOM);
    assert_eq!(view.topic.as_deref(), Some("Discuss Harrier"));
    assert!(view.encrypted, "комната должна быть зашифрованной");
    assert_eq!(view.room_version.as_deref(), Some("10"));
    assert_eq!(view.join_rule.as_deref(), Some("public"));
    assert_eq!(view.member_count, Some(2));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn room_view_exposes_via_servers_and_space_children() {
    let server = rooms_server().await;
    let core = HarrierCore::new();
    login_and_start(&core, &server).await;
    wait_for_rooms(&core.rooms(), 6).await;

    let joined = wait_for_room_view(&core.room(JOINED_ROOM), 1).await;
    let space = wait_for_room_view(&core.room(SPACE_ROOM), 1).await;

    assert!(
        joined
            .via_servers
            .iter()
            .any(|server| server == "example.org"),
        "viaServers должен содержать сервер создателя: {:?}",
        joined.via_servers
    );
    assert!(
        space.space_children.iter().any(|child| child == CHILD_ROOM),
        "spaceChildren должен содержать дочернюю комнату: {:?}",
        space.space_children
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn incremental_sync_updates_name_and_membership() {
    let server = rooms_server().await;
    let core = HarrierCore::new();
    let rooms_store = core.rooms();
    login_and_start(&core, &server).await;

    let initial = wait_for_rooms(&rooms_store, 6).await;
    assert_eq!(summary(&initial.value, JOINED_ROOM).name, "General");
    assert_eq!(
        summary(&initial.value, INVITED_ROOM).membership,
        Membership::Invite
    );

    let updated = wait_for_renamed_room(&rooms_store, JOINED_ROOM, "Renamed").await;

    assert_eq!(
        summary(&updated.value, INVITED_ROOM).membership,
        Membership::Join
    );
    assert!(
        updated.revision > initial.revision,
        "ревизия должна расти после incremental sync"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn incremental_sync_keeps_other_rooms_and_monotonic_revision() {
    let server = rooms_server().await;
    let core = HarrierCore::new();
    let rooms_store = core.rooms();
    let (log, _subscription) = RoomsLog::attach(&rooms_store);

    login_and_start(&core, &server).await;
    wait_for_renamed_room(&rooms_store, JOINED_ROOM, "Renamed").await;

    let rooms = rooms_store.get().value;
    for room_id in [
        JOINED_ROOM,
        INVITED_ROOM,
        LEFT_ROOM,
        DIRECT_ROOM,
        SPACE_ROOM,
        EMPTY_ROOM,
    ] {
        assert!(
            rooms.iter().any(|room| room.room_id == room_id),
            "комната {room_id} пропала после incremental sync"
        );
    }

    let snapshots = log.snapshots();
    assert!(
        snapshots.len() >= 2,
        "нужны снимки initial и incremental sync"
    );
    assert!(
        snapshots
            .windows(2)
            .all(|pair| pair[0].revision < pair[1].revision),
        "ревизии должны только возрастать: {:?}",
        snapshots
            .iter()
            .map(|item| item.revision)
            .collect::<Vec<_>>()
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn refresh_room_publishes_new_snapshot() {
    let server = rooms_server().await;
    let core = HarrierCore::new();
    login_and_start(&core, &server).await;
    wait_for_rooms(&core.rooms(), 6).await;

    let store = core.room(JOINED_ROOM);
    let before = store.get();

    core.refresh_room(JOINED_ROOM)
        .await
        .expect("refresh_room должен обновить комнату");

    let view = wait_for_room_view(&store, before.revision + 1).await;
    assert_eq!(view.room_id, JOINED_ROOM);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn sync_without_sliding_sync_returns_core_error_without_js_fallback() {
    let server = start_server().await;
    mount_versions_without_sliding_sync(&server).await;
    mount_login_ok(&server).await;
    let core = HarrierCore::new();
    login(&core, &server).await;

    let error = core
        .start()
        .await
        .expect_err("без sliding sync старт даёт ошибку");

    assert_eq!(error.code, CoreErrorCode::Unsupported);
    assert!(
        error.message.to_lowercase().contains("sync"),
        "сообщение должно объяснять причину: {}",
        error.message
    );
    assert!(
        requests_to(&server, SYNC_PATH).await.is_empty(),
        "Rust-ядро не должно переходить на JS-fallback sync"
    );

    let sync = core.sync().get();
    assert_eq!(sync.value.phase, SyncPhase::Error);
    assert!(
        sync.value.error.is_some(),
        "ошибка должна попасть в SyncView"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn sync_server_failure_sets_view_error_without_js_fallback() {
    let server = start_server().await;
    mount_versions(&server).await;
    mount_login_ok(&server).await;

    Mock::given(method("POST"))
        .and(path(SLIDING_SYNC_PATH))
        .respond_with(ResponseTemplate::new(500).set_body_json(json!({
            "errcode": "M_UNKNOWN",
            "error": "sliding sync failed",
        })))
        .mount(&server)
        .await;

    let core = HarrierCore::new();
    login(&core, &server).await;

    let _ = core.start().await;
    let failed = wait_for_phase(&core.sync(), SyncPhase::Error).await;

    assert!(
        failed.value.error.is_some(),
        "SyncView.error должен содержать текст ошибки"
    );
    assert!(
        requests_to(&server, SYNC_PATH).await.is_empty(),
        "при ошибке sync не должен начинаться обычный sync из JS-движка"
    );
}
