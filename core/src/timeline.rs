//! Таймлайн комнаты: хранилища снимков, проекция и история.
//!
//! Фаза 1: модуль содержит заглушки. Шаги 5.2 и 5.6 добавят проектор
//! `TimelineView` и backward pagination.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use crate::error::{CoreError, CoreErrorCode};
use crate::snapshot::SnapshotStore;
use crate::views::TimelineView;

/// Реестр хранилищ таймлайнов.
///
/// Один `roomId` всегда возвращает одно и то же хранилище снимков.
#[derive(Clone)]
pub(crate) struct Timelines {
    stores: Arc<Mutex<HashMap<String, SnapshotStore<TimelineView>>>>,
}

impl Timelines {
    /// Создаёт пустой реестр.
    pub(crate) fn new() -> Self {
        Self {
            stores: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Возвращает общее хранилище таймлайна комнаты.
    pub(crate) fn store(&self, room_id: &str) -> SnapshotStore<TimelineView> {
        let mut stores = self
            .stores
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        stores
            .entry(room_id.to_owned())
            .or_insert_with(|| SnapshotStore::new(initial_view(room_id)))
            .clone()
    }

    /// Подгружает историю назад.
    ///
    /// Заглушка: шаг 5.6 реализует backward pagination.
    pub(crate) async fn paginate_backward(
        &self,
        room_id: &str,
        limit: u32,
    ) -> Result<(), CoreError> {
        let _ = (room_id, limit);

        Err(CoreError::new(
            CoreErrorCode::Unsupported,
            "backward pagination таймлайна не реализована",
        ))
    }

    /// Освобождает хранилище и задачи таймлайна комнаты.
    pub(crate) fn release(&self, room_id: &str) {
        let mut stores = self
            .stores
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        stores.remove(room_id);
    }

    /// Освобождает все хранилища и задачи таймлайнов.
    pub(crate) fn shutdown(&self) {
        let mut stores = self
            .stores
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        stores.clear();
    }
}

/// Начальный снимок таймлайна без событий.
fn initial_view(room_id: &str) -> TimelineView {
    TimelineView {
        room_id: room_id.to_owned(),
        items: Vec::new(),
        has_backward_history: false,
        read_up_to: None,
        unread_start_index: None,
        focused_event_id: None,
    }
}
