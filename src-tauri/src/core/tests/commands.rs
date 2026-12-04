//! Тесты слоя команд: каналы, завершение и команды записи.

use std::sync::Arc;

use harrier_core::{CoreErrorCode, HarrierCore};
use serde_json::json;

use super::Recorder;
use crate::core::channels::ChannelKey;
use crate::core::commands::CoreCommands;
use crate::core::dto::{ChannelArgs, CoreChannel};

const ROOM_ID: &str = "!room:example.org";

fn commands() -> CoreCommands {
    CoreCommands::new(HarrierCore::new())
}

fn key(channel: CoreChannel, args: &ChannelArgs) -> ChannelKey {
    ChannelKey::new(channel, args.room_id.as_deref())
}

#[test]
fn sync_channel_starts_with_idle_snapshot() {
    let commands = commands();
    let recorder = Recorder::default();

    let subscription = commands
        .subscribe(CoreChannel::Sync, ChannelArgs::default(), recorder.sink())
        .expect("подписка на sync должна открыться");

    let snapshots = recorder.json();

    assert_eq!(snapshots.len(), 1, "первым приходит текущий snapshot");
    assert_eq!(snapshots[0]["revision"], json!(0));
    assert_eq!(
        snapshots[0]["value"],
        json!({"phase": "idle"}),
        "sync начинается в фазе idle"
    );

    drop(subscription);
}

#[test]
fn rooms_channel_starts_with_empty_list() {
    let commands = commands();
    let recorder = Recorder::default();

    let subscription = commands
        .subscribe(CoreChannel::Rooms, ChannelArgs::default(), recorder.sink())
        .expect("подписка на rooms должна открыться");

    assert_eq!(recorder.json(), vec![json!({"revision": 0, "value": []})]);

    drop(subscription);
}

#[test]
fn room_channel_starts_with_null_and_requires_room_id() {
    let commands = commands();
    let recorder = Recorder::default();
    let args = ChannelArgs::room(ROOM_ID);

    let subscription = commands
        .subscribe(CoreChannel::Room, args.clone(), recorder.sink())
        .expect("подписка на комнату должна открыться");

    assert_eq!(recorder.json(), vec![json!({"revision": 0, "value": null})]);

    drop(subscription);

    let error = commands
        .subscribe(
            CoreChannel::Room,
            ChannelArgs::default(),
            Recorder::default().sink(),
        )
        .expect_err("канал комнаты без roomId должен вернуть ошибку");

    assert_eq!(error.code, CoreErrorCode::InvalidRequest);
}

#[test]
fn timeline_channel_starts_with_empty_timeline() {
    let commands = commands();
    let recorder = Recorder::default();
    let args = ChannelArgs::room(ROOM_ID);

    let subscription = commands
        .subscribe(CoreChannel::Timeline, args.clone(), recorder.sink())
        .expect("подписка на timeline должна открыться");

    assert_eq!(
        recorder.json(),
        vec![json!({
            "revision": 0,
            "value": {
                "roomId": ROOM_ID,
                "items": [],
                "hasBackwardHistory": false,
            },
        })]
    );
    assert_eq!(
        commands
            .channels()
            .refcount(&key(CoreChannel::Timeline, &args)),
        1
    );

    drop(subscription);
}

#[test]
fn unsubscribe_closes_last_subscription() {
    let commands = commands();
    let recorder = Recorder::default();
    let key = key(CoreChannel::Sync, &ChannelArgs::default());

    let subscription = commands
        .subscribe(CoreChannel::Sync, ChannelArgs::default(), recorder.sink())
        .expect("подписка на sync должна открыться");

    assert_eq!(commands.channels().refcount(&key), 1);

    assert!(
        commands
            .unsubscribe(CoreChannel::Sync, &ChannelArgs::default())
            .expect("unsubscribe должен пройти"),
        "unsubscribe закрывает канал"
    );
    assert_eq!(commands.channels().refcount(&key), 0);
    assert!(!commands.channels().is_open(&key));

    drop(subscription);

    assert_eq!(
        commands.channels().refcount(&key),
        0,
        "drop после unsubscribe не уводит refcount ниже нуля"
    );
}

#[tokio::test]
async fn stop_closes_all_channels() {
    let commands = commands();
    let sync_args = ChannelArgs::default();
    let rooms_args = ChannelArgs::default();

    let sync_subscription = commands
        .subscribe(
            CoreChannel::Sync,
            sync_args.clone(),
            Recorder::default().sink(),
        )
        .expect("sync канал должен открыться");
    let rooms_subscription = commands
        .subscribe(
            CoreChannel::Rooms,
            rooms_args.clone(),
            Recorder::default().sink(),
        )
        .expect("rooms канал должен открыться");

    assert_eq!(commands.channels().open_count(), 2);

    commands
        .stop()
        .await
        .expect("stop без активной сессии должен пройти");

    assert_eq!(
        commands.channels().open_count(),
        0,
        "stop закрывает каналы ядра"
    );
    assert!(!commands
        .channels()
        .is_open(&key(CoreChannel::Sync, &sync_args)));
    assert!(!commands
        .channels()
        .is_open(&key(CoreChannel::Rooms, &rooms_args)));

    drop(sync_subscription);
    drop(rooms_subscription);
}

#[tokio::test]
async fn logout_closes_all_channels() {
    let commands = commands();
    let args = ChannelArgs::default();

    let subscription = commands
        .subscribe(CoreChannel::Sync, args.clone(), Recorder::default().sink())
        .expect("sync канал должен открыться");

    commands
        .logout()
        .await
        .expect("logout без сессии должен пройти");

    assert_eq!(
        commands.channels().open_count(),
        0,
        "logout закрывает каналы ядра"
    );
    assert!(!commands.channels().is_open(&key(CoreChannel::Sync, &args)));

    drop(subscription);
}

#[test]
fn drop_releases_channel_registry() {
    let weak;

    {
        let commands = commands();
        let _subscription = commands
            .subscribe(
                CoreChannel::Sync,
                ChannelArgs::default(),
                Recorder::default().sink(),
            )
            .expect("sync канал должен открыться");
        weak = Arc::downgrade(commands.channels());
    }

    assert!(
        weak.upgrade().is_none(),
        "drop слоя команд освобождает реестр каналов"
    );
}

#[tokio::test]
async fn write_commands_answer_unsupported_without_network() {
    let server = wiremock::MockServer::start().await;
    let commands = commands();

    let results = vec![
        commands.send_message(ROOM_ID, "hello").await,
        commands.edit_message(ROOM_ID, "$event", "new").await,
        commands.redact(ROOM_ID, "$event").await,
        commands.react(ROOM_ID, "$event", "👍").await,
        commands.mark_read(ROOM_ID, "$event").await,
        commands.set_typing(ROOM_ID, true).await,
        commands.join_room(ROOM_ID).await,
        commands.leave_room(ROOM_ID).await,
    ];

    for result in results {
        match result {
            Err(error) => assert_eq!(
                error.code,
                CoreErrorCode::Unsupported,
                "команда записи возвращает unsupported"
            ),
            Ok(()) => panic!("команда записи не должна сообщать успех"),
        }
    }

    let requests = server.received_requests().await.unwrap_or_default();
    assert!(
        requests.is_empty(),
        "команды записи не должны обращаться к сети"
    );
}
