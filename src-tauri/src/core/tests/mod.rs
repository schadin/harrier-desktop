//! Общие помощники тестов слоя команд.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use harrier_core::Snapshot;
use serde::Serialize;

use crate::core::channels::{SnapshotListener, SnapshotSink, SnapshotSource, SourceSubscription};
use crate::core::dto::ChannelSnapshot;

mod bindings;
mod channels;
mod commands;
mod serialization;

/// Запись сообщений канала.
#[derive(Clone, Default)]
pub struct Recorder {
    snapshots: Arc<Mutex<Vec<ChannelSnapshot>>>,
}

impl Recorder {
    /// Возвращает приёмник для подписки.
    pub fn sink(&self) -> SnapshotSink {
        let snapshots = Arc::clone(&self.snapshots);

        Arc::new(move |snapshot| {
            snapshots
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .push(snapshot);
        })
    }

    /// Возвращает принятые сообщения.
    pub fn snapshots(&self) -> Vec<ChannelSnapshot> {
        self.snapshots
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    }

    /// Возвращает принятые сообщения в форме JSON.
    pub fn json(&self) -> Vec<serde_json::Value> {
        self.snapshots()
            .iter()
            .map(|snapshot| {
                serde_json::to_value(snapshot).expect("snapshot канала должен сериализоваться")
            })
            .collect()
    }

    /// Возвращает число принятых сообщений.
    pub fn len(&self) -> usize {
        self.snapshots
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .len()
    }

    /// Проверяет, что сообщений нет.
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// Значение тестового источника.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestValue {
    /// Имя значения.
    pub name: String,
    /// Счётчик значения.
    pub count: i64,
}

impl TestValue {
    /// Создаёт значение с именем.
    pub fn new(name: &str, count: i64) -> Self {
        Self {
            name: name.to_owned(),
            count,
        }
    }
}

/// Управляемый источник снимков.
#[derive(Clone)]
pub struct FakeSource {
    inner: Arc<FakeInner>,
}

struct FakeInner {
    current: Mutex<Snapshot<TestValue>>,
    listeners: Mutex<Vec<(u64, SnapshotListener<TestValue>)>>,
    next_id: AtomicU64,
    listen_calls: AtomicU64,
    closed: AtomicBool,
}

impl FakeSource {
    /// Создаёт источник с начальным значением.
    pub fn new(value: TestValue) -> Self {
        Self {
            inner: Arc::new(FakeInner {
                current: Mutex::new(Snapshot { revision: 0, value }),
                listeners: Mutex::new(Vec::new()),
                next_id: AtomicU64::new(0),
                listen_calls: AtomicU64::new(0),
                closed: AtomicBool::new(false),
            }),
        }
    }

    /// Публикует новое значение с новой ревизией.
    pub fn publish(&self, value: TestValue) {
        let snapshot = {
            let mut current = self
                .inner
                .current
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            current.revision += 1;
            current.value = value;
            current.clone()
        };

        let listeners: Vec<SnapshotListener<TestValue>> = self
            .inner
            .listeners
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .iter()
            .map(|(_, listener)| Arc::clone(listener))
            .collect();

        for listener in listeners {
            listener(snapshot.clone());
        }
    }

    /// Возвращает число открытий источника.
    pub fn listen_calls(&self) -> u64 {
        self.inner.listen_calls.load(Ordering::SeqCst)
    }

    /// Проверяет, завершил ли источник работу.
    pub fn is_closed(&self) -> bool {
        self.inner.closed.load(Ordering::SeqCst)
    }
}

impl SnapshotSource<TestValue> for FakeSource {
    fn current(&self) -> Snapshot<TestValue> {
        self.inner
            .current
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
    }

    fn listen(&self, listener: SnapshotListener<TestValue>) -> SourceSubscription {
        let id = self.inner.next_id.fetch_add(1, Ordering::SeqCst);
        self.inner.listen_calls.fetch_add(1, Ordering::SeqCst);
        self.inner.closed.store(false, Ordering::SeqCst);

        self.inner
            .listeners
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .push((id, Arc::clone(&listener)));

        listener(self.current());

        let inner = Arc::clone(&self.inner);

        SourceSubscription::new(move || {
            inner
                .listeners
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .retain(|(listener_id, _)| *listener_id != id);
            inner.closed.store(true, Ordering::SeqCst);
        })
    }
}
