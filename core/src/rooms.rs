//! Проекция комнат: заглушки фазы P4.
//!
//! Реализация проекции появится в следующем шаге. Модуль даёт публичному API
//! стабильные хранилища снимков и не раскрывает типы `matrix-sdk` и Ruma.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use crate::snapshot::SnapshotStore;
use crate::views::RoomView;

/// Реестр хранилищ деталей комнат.
///
/// Один `roomId` всегда возвращает одно и то же хранилище снимков.
pub(crate) struct RoomViews {
    stores: Arc<Mutex<HashMap<String, SnapshotStore<Option<RoomView>>>>>,
}

impl RoomViews {
    /// Создаёт пустой реестр.
    pub(crate) fn new() -> Self {
        Self {
            stores: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Возвращает хранилище деталей комнаты.
    pub(crate) fn store(&self, room_id: &str) -> SnapshotStore<Option<RoomView>> {
        let mut stores = self
            .stores
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        stores
            .entry(room_id.to_owned())
            .or_insert_with(|| SnapshotStore::new(None))
            .clone()
    }
}
