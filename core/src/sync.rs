//! Управление sync через `matrix_sdk_ui::sync_service::SyncService`.
//!
//! Модуль держит задачи sync, отменяет их и переводит фазы `SyncView`.

#![allow(unused_variables)]

use crate::error::CoreError;
use crate::snapshot::SnapshotStore;
use crate::views::{SyncPhase, SyncView};

/// Владелец задач sync и состояния `SyncView`.
pub(crate) struct SyncController {
    /// Задачи и cancellation token добавит реализация P3.
    _private: (),
}

impl SyncController {
    /// Создаёт контроллер без задач sync.
    pub(crate) fn new() -> Self {
        Self { _private: () }
    }

    /// Начальный снимок состояния sync.
    pub(crate) fn initial_view() -> SyncView {
        SyncView {
            phase: SyncPhase::Idle,
            error: None,
        }
    }

    /// Запускает sync.
    ///
    /// Повторный вызов не создаёт вторую задачу sync.
    pub(crate) async fn start(&self, view: &SnapshotStore<SyncView>) -> Result<(), CoreError> {
        todo!("P3: запуск SyncService и публикация фаз syncing → prepared")
    }

    /// Останавливает sync и отменяет задачи.
    pub(crate) async fn stop(&self) -> Result<(), CoreError> {
        todo!("P3: остановка SyncService и отмена задач")
    }

    /// Повторяет sync после ошибки.
    pub(crate) async fn retry(&self) -> Result<(), CoreError> {
        todo!("P3: повтор sync после ошибки")
    }

    /// Отменяет задачи без ожидания сети.
    ///
    /// Заглушка не паникует: `Drop` ядра вызывает этот метод, а паника в
    /// деструкторе обрывает тестовый процесс. Реализация P3 отменит здесь
    /// задачи sync и подписки.
    pub(crate) fn shutdown(&self) {}
}
