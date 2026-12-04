//! Тесты реестра каналов: начальный snapshot, ревизии и refcount.

use std::sync::Arc;

use serde_json::json;

use super::{FakeSource, Recorder, TestValue};
use crate::core::channels::{ChannelKey, ChannelRegistry, SnapshotSource};
use crate::core::dto::CoreChannel;

fn timeline_key() -> ChannelKey {
    ChannelKey::new(CoreChannel::Timeline, Some("!room:example.org"))
}

#[test]
fn first_subscription_gets_current_snapshot_then_new_revisions() {
    let registry = Arc::new(ChannelRegistry::new());
    let source = FakeSource::new(TestValue::new("a", 0));
    let dynamic: Arc<dyn SnapshotSource<TestValue>> = Arc::new(source.clone());
    let recorder = Recorder::default();

    let subscription = registry
        .subscribe(timeline_key(), dynamic, recorder.sink())
        .expect("первая подписка должна открыть канал");

    assert_eq!(
        recorder.len(),
        1,
        "подписка сразу получает текущий snapshot"
    );
    assert_eq!(
        recorder.json()[0],
        json!({"revision": 0, "value": {"name": "a", "count": 0}})
    );

    source.publish(TestValue::new("b", 1));

    assert_eq!(recorder.len(), 2, "новая ревизия приходит подписчику");
    assert_eq!(
        recorder.json()[1],
        json!({"revision": 1, "value": {"name": "b", "count": 1}})
    );

    drop(subscription);
}

#[test]
fn second_subscription_shares_one_source_and_gets_current_snapshot() {
    let registry = Arc::new(ChannelRegistry::new());
    let source = FakeSource::new(TestValue::new("a", 0));
    let dynamic: Arc<dyn SnapshotSource<TestValue>> = Arc::new(source.clone());
    let first = Recorder::default();
    let second = Recorder::default();

    let first_subscription = registry
        .subscribe(timeline_key(), Arc::clone(&dynamic), first.sink())
        .expect("первая подписка должна открыть канал");

    source.publish(TestValue::new("b", 1));

    let second_subscription = registry
        .subscribe(timeline_key(), Arc::clone(&dynamic), second.sink())
        .expect("вторая подписка должна присоединиться к каналу");

    assert_eq!(registry.refcount(&timeline_key()), 2);
    assert_eq!(
        source.listen_calls(),
        1,
        "вторая подписка не открывает второй listener ядра"
    );
    assert_eq!(first.len(), 2, "первый подписчик не получает дубль");
    assert_eq!(
        second.len(),
        1,
        "второй подписчик получает текущий snapshot"
    );
    assert_eq!(
        second.json()[0],
        json!({"revision": 1, "value": {"name": "b", "count": 1}})
    );

    source.publish(TestValue::new("c", 2));

    assert_eq!(
        first.json().last().expect("есть snapshot")["revision"],
        json!(2)
    );
    assert_eq!(
        second.json().last().expect("есть snapshot")["revision"],
        json!(2)
    );

    drop(first_subscription);
    drop(second_subscription);
}

#[test]
fn first_drop_keeps_channel_open_and_last_drop_closes_it() {
    let registry = Arc::new(ChannelRegistry::new());
    let source = FakeSource::new(TestValue::new("a", 0));
    let dynamic: Arc<dyn SnapshotSource<TestValue>> = Arc::new(source.clone());
    let first = Recorder::default();
    let second = Recorder::default();

    let first_subscription = registry
        .subscribe(timeline_key(), Arc::clone(&dynamic), first.sink())
        .expect("подписка должна открыть канал");
    let second_subscription = registry
        .subscribe(timeline_key(), Arc::clone(&dynamic), second.sink())
        .expect("подписка должна присоединиться");

    drop(first_subscription);

    assert_eq!(
        registry.refcount(&timeline_key()),
        1,
        "refcount уменьшается"
    );
    assert!(registry.is_open(&timeline_key()), "канал ещё работает");
    assert!(
        !source.is_closed(),
        "источник не закрывается раньше времени"
    );

    let first_before = first.len();
    source.publish(TestValue::new("b", 1));
    assert_eq!(second.len(), 2, "оставшийся подписчик получает ревизию");
    assert_eq!(
        first.len(),
        first_before,
        "снятый подписчик больше не вызывается"
    );

    drop(second_subscription);

    assert_eq!(registry.refcount(&timeline_key()), 0);
    assert!(
        !registry.is_open(&timeline_key()),
        "последний drop закрывает канал"
    );
    assert!(source.is_closed(), "источник освобождается");
}

#[test]
fn unsubscribe_closes_channel_and_is_idempotent() {
    let registry = Arc::new(ChannelRegistry::new());
    let source = FakeSource::new(TestValue::new("a", 0));
    let dynamic: Arc<dyn SnapshotSource<TestValue>> = Arc::new(source.clone());
    let recorder = Recorder::default();

    let subscription = registry
        .subscribe(timeline_key(), dynamic, recorder.sink())
        .expect("подписка должна открыть канал");

    assert!(
        registry.unsubscribe(&timeline_key()),
        "unsubscribe закрывает работающий канал"
    );
    assert_eq!(registry.refcount(&timeline_key()), 0);
    assert!(source.is_closed());

    assert!(
        !registry.unsubscribe(&timeline_key()),
        "повторный unsubscribe не находит канал"
    );

    drop(subscription);

    assert_eq!(
        registry.refcount(&timeline_key()),
        0,
        "drop после unsubscribe не уводит refcount ниже нуля"
    );
}

#[test]
fn close_all_closes_every_channel() {
    let registry = Arc::new(ChannelRegistry::new());
    let sync_source = FakeSource::new(TestValue::new("sync", 0));
    let timeline_source = FakeSource::new(TestValue::new("timeline", 0));
    let sync_key = ChannelKey::new(CoreChannel::Sync, None);

    let sync_dynamic: Arc<dyn SnapshotSource<TestValue>> = Arc::new(sync_source.clone());
    let timeline_dynamic: Arc<dyn SnapshotSource<TestValue>> = Arc::new(timeline_source.clone());

    let sync_subscription = registry
        .subscribe(sync_key.clone(), sync_dynamic, Recorder::default().sink())
        .expect("sync канал должен открыться");
    let timeline_subscription = registry
        .subscribe(timeline_key(), timeline_dynamic, Recorder::default().sink())
        .expect("timeline канал должен открыться");

    assert_eq!(registry.open_count(), 2);

    registry.close_all();

    assert_eq!(registry.open_count(), 0);
    assert_eq!(registry.refcount(&sync_key), 0);
    assert!(sync_source.is_closed());
    assert!(timeline_source.is_closed());

    drop(sync_subscription);
    drop(timeline_subscription);
}

#[test]
fn registry_drop_closes_sources_and_releases_memory() {
    let source = FakeSource::new(TestValue::new("a", 0));
    let weak;

    {
        let registry = Arc::new(ChannelRegistry::new());
        let dynamic: Arc<dyn SnapshotSource<TestValue>> = Arc::new(source.clone());
        let _subscription = registry
            .subscribe(timeline_key(), dynamic, Recorder::default().sink())
            .expect("подписка должна открыть канал");
        weak = Arc::downgrade(&registry);
    }

    assert!(
        weak.upgrade().is_none(),
        "реестр освобождается после последней ссылки"
    );
    assert!(source.is_closed(), "drop реестра освобождает listener ядра");
}
