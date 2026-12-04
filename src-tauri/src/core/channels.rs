//! Реестр подписок каналов с refcount.
//!
//! Один канал на пару «имя канала + комната» открывает один listener ядра.
//! Первая подписка открывает канал, последняя закрывает его. Слушатель сразу
//! получает текущий snapshot, затем только новые ревизии.

use std::sync::{Arc, Weak};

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

/// Реестр подписок каналов.
///
/// Заглушка P7: реализация ведёт refcount и удержание listener ядра.
#[derive(Debug, Default)]
pub struct ChannelRegistry {
    /// Место для состояния реестра.
    _private: (),
}

impl ChannelRegistry {
    /// Создаёт пустой реестр.
    pub fn new() -> Self {
        Self::default()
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
        let _ = (key, source, sink);

        todo!("P7: реестр подписок каналов")
    }

    /// Закрывает канал целиком и возвращает `true`, если канал работал.
    pub fn unsubscribe(&self, key: &ChannelKey) -> bool {
        let _ = key;

        todo!("P7: закрытие канала по unsubscribe")
    }

    /// Возвращает число подписчиков канала.
    pub fn refcount(&self, key: &ChannelKey) -> usize {
        let _ = key;

        todo!("P7: refcount канала")
    }

    /// Проверяет, работает ли канал.
    pub fn is_open(&self, key: &ChannelKey) -> bool {
        let _ = key;

        todo!("P7: состояние канала")
    }

    /// Возвращает число открытых каналов.
    pub fn open_count(&self) -> usize {
        todo!("P7: число открытых каналов")
    }

    /// Закрывает все каналы и освобождает listener ядра.
    pub fn close_all(&self) {
        todo!("P7: закрытие всех каналов")
    }

    /// Убирает одного подписчика канала.
    fn release(&self, key: &ChannelKey, id: u64) {
        let _ = (key, id);

        todo!("P7: снятие подписчика канала")
    }
}

/// Подписка на канал. `Drop` уменьшает refcount.
pub struct ChannelSubscription {
    registry: Weak<ChannelRegistry>,
    key: ChannelKey,
    id: u64,
}

impl ChannelSubscription {
    /// Создаёт handle подписки.
    pub fn new(registry: Weak<ChannelRegistry>, key: ChannelKey, id: u64) -> Self {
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
