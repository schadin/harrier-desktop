//! Реестр подписок каналов с refcount.
//!
//! Один канал на пару «имя канала + комната» открывает один listener ядра.
//! Первая подписка открывает канал, последняя закрывает его. Слушатель сразу
//! получает текущий snapshot, затем только новые ревизии.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

use harrier_core::{CoreError, Snapshot, SnapshotStore};
use serde::Serialize;

use crate::core::dto::{ChannelSnapshot, CoreChannel};

/// Ключ подписки: имя канала и комната.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct ChannelKey {
    /// Имя канала.
    pub channel: CoreChannel,
    /// Идентификатор комнаты для каналов одной комнаты.
    pub room_id: Option<String>,
}

impl ChannelKey {
    /// Создаёт ключ подписки.
    pub fn new(channel: CoreChannel, room_id: Option<&str>) -> Self {
        Self {
            channel,
            room_id: room_id.map(ToOwned::to_owned),
        }
    }
}

/// Получатель сообщений канала.
pub type SnapshotSink = Arc<dyn Fn(ChannelSnapshot) + Send + Sync>;

/// Слушатель снимков источника.
pub type SnapshotListener<T> = Arc<dyn Fn(Snapshot<T>) + Send + Sync + 'static>;

/// Источник снимков для канала.
///
/// Трейт отделяет реестр подписок от `SnapshotStore` ядра и даёт тестам
/// управляемый источник ревизий.
pub trait SnapshotSource<T: Clone>: Send + Sync + 'static {
    /// Возвращает текущий snapshot.
    fn current(&self) -> Snapshot<T>;

    /// Открывает слушатель. Источник сразу передаёт текущий snapshot.
    fn listen(&self, listener: SnapshotListener<T>) -> SourceSubscription;
}

impl<T> SnapshotSource<T> for SnapshotStore<T>
where
    T: Clone + Send + 'static,
{
    fn current(&self) -> Snapshot<T> {
        self.get()
    }

    fn listen(&self, listener: SnapshotListener<T>) -> SourceSubscription {
        let subscription = self.subscribe(move |snapshot| listener(snapshot));

        SourceSubscription::new(move || drop(subscription))
    }
}

/// Подписка на источник. `Drop` закрывает её.
pub struct SourceSubscription {
    cancel: Option<Box<dyn FnOnce() + Send + Sync>>,
}

impl SourceSubscription {
    /// Создаёт подписку с функцией отмены.
    pub fn new(cancel: impl FnOnce() + Send + Sync + 'static) -> Self {
        Self {
            cancel: Some(Box::new(cancel)),
        }
    }
}

impl Drop for SourceSubscription {
    fn drop(&mut self) {
        if let Some(cancel) = self.cancel.take() {
            cancel();
        }
    }
}

impl std::fmt::Debug for SourceSubscription {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("SourceSubscription")
    }
}

/// Состояние открытого канала.
#[derive(Default)]
struct ChannelState {
    /// Идентификатор следующей подписки.
    next_id: u64,
    /// Подписчики канала.
    subscribers: HashMap<u64, SnapshotSink>,
    /// Последний snapshot канала.
    current: Option<ChannelSnapshot>,
}

/// Открытый канал: подписчики, последний snapshot и listener ядра.
struct ChannelEntry {
    /// Подписчики и последний snapshot.
    state: Mutex<ChannelState>,
    /// Listener ядра. `Drop` источника закрывает его.
    listener: Mutex<Option<SourceSubscription>>,
}

impl ChannelEntry {
    /// Создаёт канал без подписчиков и без listener.
    fn new() -> Self {
        Self {
            state: Mutex::new(ChannelState::default()),
            listener: Mutex::new(None),
        }
    }

    /// Блокирует состояние канала.
    fn lock_state(&self) -> MutexGuard<'_, ChannelState> {
        self.state.lock().unwrap_or_else(|error| error.into_inner())
    }

    /// Добавляет подписчика и сразу отдаёт ему текущий snapshot.
    ///
    /// Канал отдаёт snapshot под замком состояния: так подписчик не получит
    /// новую ревизию раньше текущей.
    fn add(&self, sink: SnapshotSink) -> u64 {
        let mut state = self.lock_state();
        let id = state.next_id;
        state.next_id += 1;
        state.subscribers.insert(id, Arc::clone(&sink));

        if let Some(current) = state.current.clone() {
            sink(current);
        }

        id
    }

    /// Публикует snapshot всем подписчикам.
    ///
    /// Канал отдаёт snapshot под замком состояния: так каждый подписчик
    /// получает ревизии по порядку.
    fn publish(&self, snapshot: ChannelSnapshot) {
        let mut state = self.lock_state();
        state.current = Some(snapshot.clone());

        for sink in state.subscribers.values() {
            sink(snapshot.clone());
        }
    }

    /// Снимает подписчика. Возвращает `true`, если подписчиков не осталось.
    fn remove(&self, id: u64) -> bool {
        let mut state = self.lock_state();
        state.subscribers.remove(&id);
        state.subscribers.is_empty()
    }
}

/// Обработчик закрытия канала.
type CloseHandler = Arc<dyn Fn(&ChannelKey) + Send + Sync>;

/// Реестр подписок каналов.
pub struct ChannelRegistry {
    /// Открытые каналы.
    channels: Mutex<HashMap<ChannelKey, Arc<ChannelEntry>>>,
    /// Обработчик закрытия канала.
    on_close: Option<CloseHandler>,
}

impl ChannelRegistry {
    /// Создаёт пустой реестр.
    pub fn new() -> Self {
        Self {
            channels: Mutex::new(HashMap::new()),
            on_close: None,
        }
    }

    /// Создаёт пустой реестр с обработчиком закрытия канала.
    ///
    /// Реестр зовёт обработчик после закрытия канала, вне замка реестра.
    pub fn with_close_handler(handler: impl Fn(&ChannelKey) + Send + Sync + 'static) -> Self {
        Self {
            channels: Mutex::new(HashMap::new()),
            on_close: Some(Arc::new(handler)),
        }
    }

    /// Блокирует реестр.
    fn lock_channels(&self) -> MutexGuard<'_, HashMap<ChannelKey, Arc<ChannelEntry>>> {
        self.channels
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }

    /// Добавляет подписчика канала.
    ///
    /// Первая подписка открывает канал: реестр подключает `source` и передаёт
    /// текущий snapshot в `sink`. Следующие подписки получают только текущий
    /// snapshot и новые ревизии.
    pub fn subscribe<T>(
        self: &Arc<Self>,
        key: ChannelKey,
        source: Arc<dyn SnapshotSource<T>>,
        sink: SnapshotSink,
    ) -> Result<ChannelSubscription, CoreError>
    where
        T: Clone + Serialize + Send + 'static,
    {
        let mut channels = self.lock_channels();

        if let Some(entry) = channels.get(&key).cloned() {
            let id = entry.add(sink);

            return Ok(ChannelSubscription::new(Arc::downgrade(self), key, id));
        }

        let entry = Arc::new(ChannelEntry::new());
        let id = entry.add(sink);
        let listener = open_listener(&entry, source.as_ref());
        *entry
            .listener
            .lock()
            .unwrap_or_else(|error| error.into_inner()) = Some(listener);
        channels.insert(key.clone(), entry);

        Ok(ChannelSubscription::new(Arc::downgrade(self), key, id))
    }

    /// Закрывает канал целиком и возвращает `true`, если канал работал.
    pub fn unsubscribe(&self, key: &ChannelKey) -> bool {
        let closed = self.lock_channels().remove(key).is_some();

        if closed {
            self.notify_closed(key);
        }

        closed
    }

    /// Возвращает число подписчиков канала.
    pub fn refcount(&self, key: &ChannelKey) -> usize {
        let channels = self.lock_channels();

        channels.get(key).map_or(0, |entry| {
            entry
                .state
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .subscribers
                .len()
        })
    }

    /// Проверяет, работает ли канал.
    pub fn is_open(&self, key: &ChannelKey) -> bool {
        self.lock_channels().contains_key(key)
    }

    /// Возвращает число открытых каналов.
    pub fn open_count(&self) -> usize {
        self.lock_channels().len()
    }

    /// Закрывает все каналы и освобождает listener ядра.
    pub fn close_all(&self) {
        let keys: Vec<ChannelKey> = {
            let mut channels = self.lock_channels();
            let keys = channels.keys().cloned().collect();
            channels.clear();

            keys
        };

        for key in &keys {
            self.notify_closed(key);
        }
    }

    /// Убирает одного подписчика канала.
    fn release(&self, key: &ChannelKey, id: u64) {
        let closed = {
            let mut channels = self.lock_channels();
            let Some(entry) = channels.get(key).cloned() else {
                return;
            };

            let empty = entry.remove(id);

            if empty {
                channels.remove(key);
            }

            empty
        };

        if closed {
            self.notify_closed(key);
        }
    }

    /// Сообщает обработчику о закрытии канала.
    fn notify_closed(&self, key: &ChannelKey) {
        if let Some(handler) = &self.on_close {
            handler(key);
        }
    }
}

impl Default for ChannelRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl std::fmt::Debug for ChannelRegistry {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("ChannelRegistry")
            .field("open", &self.open_count())
            .finish()
    }
}

/// Открывает listener источника и пересылает ревизии подписчикам канала.
fn open_listener<T>(entry: &Arc<ChannelEntry>, source: &dyn SnapshotSource<T>) -> SourceSubscription
where
    T: Clone + Serialize + Send + 'static,
{
    let entry = Arc::downgrade(entry);

    let listener: SnapshotListener<T> = Arc::new(move |snapshot: Snapshot<T>| {
        let Some(entry) = entry.upgrade() else {
            return;
        };

        if let Ok(published) = ChannelSnapshot::from_snapshot(&snapshot) {
            entry.publish(published);
        }
    });

    source.listen(listener)
}

/// Подписка на канал. `Drop` уменьшает refcount.
pub struct ChannelSubscription {
    registry: std::sync::Weak<ChannelRegistry>,
    key: ChannelKey,
    id: u64,
}

impl ChannelSubscription {
    /// Создаёт handle подписки.
    pub fn new(registry: std::sync::Weak<ChannelRegistry>, key: ChannelKey, id: u64) -> Self {
        Self { registry, key, id }
    }

    /// Возвращает ключ подписки.
    pub fn key(&self) -> &ChannelKey {
        &self.key
    }
}

impl Drop for ChannelSubscription {
    fn drop(&mut self) {
        if let Some(registry) = self.registry.upgrade() {
            registry.release(&self.key, self.id);
        }
    }
}

impl std::fmt::Debug for ChannelSubscription {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("ChannelSubscription")
            .field("key", &self.key)
            .field("id", &self.id)
            .finish()
    }
}
