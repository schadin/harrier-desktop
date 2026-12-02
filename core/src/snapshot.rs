//! Снимки состояния и подписки на обновления.
//!
//! Каждое значение идёт вместе с номером ревизии. Ревизия возрастает при
//! каждом обновлении. Подписка сразу получает текущий снимок, затем только
//! новые ревизии.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

/// Снимок значения с номером ревизии.
#[derive(Debug, Clone, PartialEq)]
pub struct Snapshot<T> {
    /// Номер ревизии.
    pub revision: u64,
    /// Значение снимка.
    pub value: T,
}

/// Слушатель обновлений.
///
/// Обёртка с мьютексом позволяет хранить замыкание без требования `Sync` и
/// вызывать его без удержания реестра подписчиков.
type Listener<T> = Arc<Mutex<Box<dyn Fn(Snapshot<T>) + Send + 'static>>>;

struct StoreInner<T> {
    current: Mutex<Snapshot<T>>,
    listeners: Mutex<Vec<(u64, Listener<T>)>>,
    next_listener_id: AtomicU64,
}

impl<T> StoreInner<T> {
    fn lock_current(&self) -> MutexGuard<'_, Snapshot<T>> {
        self.current
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }

    fn lock_listeners(&self) -> MutexGuard<'_, Vec<(u64, Listener<T>)>> {
        self.listeners
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }
}

/// Хранилище текущего снимка и подписчиков.
pub struct SnapshotStore<T> {
    inner: Arc<StoreInner<T>>,
}

impl<T> Clone for SnapshotStore<T> {
    fn clone(&self) -> Self {
        Self {
            inner: Arc::clone(&self.inner),
        }
    }
}

impl<T: Clone + Send + 'static> SnapshotStore<T> {
    /// Создаёт хранилище с начальным значением и нулевой ревизией.
    pub(crate) fn new(value: T) -> Self {
        Self {
            inner: Arc::new(StoreInner {
                current: Mutex::new(Snapshot { revision: 0, value }),
                listeners: Mutex::new(Vec::new()),
                next_listener_id: AtomicU64::new(0),
            }),
        }
    }

    /// Возвращает текущий снимок.
    pub fn get(&self) -> Snapshot<T> {
        self.inner.lock_current().clone()
    }

    /// Добавляет подписчика обновлений.
    ///
    /// Слушатель сразу получает текущий снимок. `Drop` подписки отменяет
    /// дальнейшие вызовы.
    pub fn subscribe(&self, listener: impl Fn(Snapshot<T>) + Send + 'static) -> Subscription {
        let listener: Listener<T> = Arc::new(Mutex::new(Box::new(listener)));
        let id = self.inner.next_listener_id.fetch_add(1, Ordering::Relaxed);
        let current = self.get();

        self.inner
            .lock_listeners()
            .push((id, Arc::clone(&listener)));

        call_listener(&listener, current);

        let inner = Arc::clone(&self.inner);

        Subscription::new(move || {
            inner
                .listeners
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .retain(|(listener_id, _)| *listener_id != id);
        })
    }

    /// Публикует новое значение и увеличивает ревизию.
    #[allow(dead_code)]
    pub(crate) fn publish(&self, value: T) {
        let snapshot = {
            let mut current = self.inner.lock_current();
            current.revision += 1;
            current.value = value;
            current.clone()
        };

        let listeners: Vec<Listener<T>> = self
            .inner
            .lock_listeners()
            .iter()
            .map(|(_, listener)| Arc::clone(listener))
            .collect();

        for listener in listeners {
            call_listener(&listener, snapshot.clone());
        }
    }
}

fn call_listener<T: Clone>(listener: &Listener<T>, snapshot: Snapshot<T>) {
    let callback = listener.lock().unwrap_or_else(|error| error.into_inner());
    callback(snapshot);
}

/// Подписка на обновления хранилища.
///
/// `Drop` отменяет подписку.
pub struct Subscription {
    cancel: Option<Box<dyn FnOnce() + Send + Sync + 'static>>,
}

impl Subscription {
    pub(crate) fn new(cancel: impl FnOnce() + Send + Sync + 'static) -> Self {
        Self {
            cancel: Some(Box::new(cancel)),
        }
    }
}

impl Drop for Subscription {
    fn drop(&mut self) {
        if let Some(cancel) = self.cancel.take() {
            cancel();
        }
    }
}

impl std::fmt::Debug for Subscription {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Subscription")
    }
}
