//! Управление sync через `matrix_sdk_ui::room_list_service::RoomListService`.
//!
//! Модуль держит задачу sync, отменяет её и переводит фазы `SyncView`.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use futures_util::StreamExt;
use matrix_sdk::Client;
use matrix_sdk_ui::room_list_service::RoomListService;
use tokio::task::JoinHandle;

use crate::error::{CoreError, CoreErrorCode};
use crate::rooms::{publish_snapshot, RoomListWatcher, RoomViews};
use crate::snapshot::SnapshotStore;
use crate::views::{RoomSummaryView, SyncPhase, SyncView};

/// Сервис списка комнат и его задача sync.
struct SyncRuntime {
    /// Сервис списка комнат SDK.
    service: Arc<RoomListService>,
    /// Задача цикла sync.
    task: Option<JoinHandle<()>>,
}

/// Общее состояние контроллера.
struct SyncShared {
    /// Текущая задача sync.
    runtime: Mutex<Option<SyncRuntime>>,
    /// Замок последовательных операций старта и остановки.
    operation: tokio::sync::Mutex<()>,
    /// Поколение запуска. Растёт при каждой отмене.
    generation: AtomicU64,
}

/// Пауза между итерациями sync.
const SYNC_INTERVAL: Duration = Duration::from_millis(1000);

/// Владелец задач sync и состояния `SyncView`.
pub(crate) struct SyncController {
    shared: Arc<SyncShared>,
}

impl SyncController {
    /// Создаёт контроллер без задач sync.
    pub(crate) fn new() -> Self {
        Self {
            shared: Arc::new(SyncShared {
                runtime: Mutex::new(None),
                operation: tokio::sync::Mutex::new(()),
                generation: AtomicU64::new(0),
            }),
        }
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
    pub(crate) async fn start(
        &self,
        client: Option<Client>,
        view: &SnapshotStore<SyncView>,
        rooms: &SnapshotStore<Vec<RoomSummaryView>>,
        views: &RoomViews,
        watcher: &RoomListWatcher,
    ) -> Result<(), CoreError> {
        let _operation = self.shared.operation.lock().await;

        if self.is_running() {
            return Ok(());
        }

        let service = match self.service() {
            Some(service) => service,
            None => {
                let Some(client) = client else {
                    return Err(CoreError::new(
                        CoreErrorCode::Unauthorized,
                        "сессия не восстановлена",
                    ));
                };

                if client.available_sliding_sync_versions().await.is_empty() {
                    let message = "сервер не поддерживает sliding sync".to_owned();

                    view.publish(SyncView {
                        phase: SyncPhase::Error,
                        error: Some(message.clone()),
                    });

                    return Err(CoreError::new(CoreErrorCode::Unsupported, message));
                }

                let service = match RoomListService::new(client).await {
                    Ok(service) => Arc::new(service),
                    Err(error) => {
                        let message = error.to_string();

                        view.publish(SyncView {
                            phase: SyncPhase::Error,
                            error: Some(message.clone()),
                        });

                        return Err(CoreError::new(CoreErrorCode::Network, message));
                    }
                };

                *self.lock_runtime() = Some(SyncRuntime {
                    service: Arc::clone(&service),
                    task: None,
                });

                service
            }
        };

        view.publish(SyncView {
            phase: SyncPhase::Syncing,
            error: None,
        });

        watcher
            .start(service.clone(), rooms.clone(), views.clone())
            .await;

        self.spawn_sync(service, view.clone(), rooms.clone(), views.clone());

        Ok(())
    }

    /// Останавливает sync и отменяет задачи.
    pub(crate) async fn stop(&self, view: &SnapshotStore<SyncView>) -> Result<(), CoreError> {
        let _operation = self.shared.operation.lock().await;
        self.shared.generation.fetch_add(1, Ordering::AcqRel);

        if let Some(runtime) = self.take_runtime() {
            if let Some(task) = runtime.task {
                task.abort();
            }

            let _ = runtime.service.stop_sync();
        }

        view.publish(SyncView {
            phase: SyncPhase::Stopped,
            error: None,
        });

        Ok(())
    }

    /// Отменяет задачи без ожидания сети.
    ///
    /// Метод не паникует: `Drop` ядра вызывает его, а паника в деструкторе
    /// обрывает тестовый процесс.
    pub(crate) fn shutdown(&self, view: &SnapshotStore<SyncView>) {
        self.shared.generation.fetch_add(1, Ordering::AcqRel);

        let Some(runtime) = self.take_runtime() else {
            return;
        };

        if let Some(task) = runtime.task {
            task.abort();
        }

        let _ = runtime.service.stop_sync();

        view.publish(SyncView {
            phase: SyncPhase::Stopped,
            error: None,
        });
    }

    /// Возвращает сервис списка комнат текущего запуска.
    pub(crate) fn service(&self) -> Option<Arc<RoomListService>> {
        self.lock_runtime()
            .as_ref()
            .map(|runtime| Arc::clone(&runtime.service))
    }

    /// Запускает цикл sync и следит за его результатом.
    fn spawn_sync(
        &self,
        service: Arc<RoomListService>,
        view: SnapshotStore<SyncView>,
        rooms: SnapshotStore<Vec<RoomSummaryView>>,
        views: RoomViews,
    ) {
        let generation = self.shared.generation.load(Ordering::Acquire);
        let shared = Arc::clone(&self.shared);
        let client = service.client().clone();

        let task = tokio::spawn(async move {
            let stream = service.sync();
            let mut stream = std::pin::pin!(stream);
            let mut prepared = false;

            while let Some(result) = stream.next().await {
                if shared.generation.load(Ordering::Acquire) != generation {
                    break;
                }

                match result {
                    Ok(()) => {
                        if !prepared {
                            prepared = true;

                            publish_snapshot(&client, &rooms, &views).await;

                            view.publish(SyncView {
                                phase: SyncPhase::Prepared,
                                error: None,
                            });
                        }

                        tokio::time::sleep(SYNC_INTERVAL).await;
                    }
                    Err(error) => {
                        view.publish(SyncView {
                            phase: SyncPhase::Error,
                            error: Some(error.to_string()),
                        });

                        break;
                    }
                }
            }
        });

        if let Some(runtime) = self.lock_runtime().as_mut() {
            runtime.task = Some(task);
        } else {
            task.abort();
        }
    }

    /// Проверяет работу задачи sync.
    fn is_running(&self) -> bool {
        self.lock_runtime()
            .as_ref()
            .and_then(|runtime| runtime.task.as_ref())
            .is_some_and(|task| !task.is_finished())
    }

    fn lock_runtime(&self) -> MutexGuard<'_, Option<SyncRuntime>> {
        self.shared
            .runtime
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }

    fn take_runtime(&self) -> Option<SyncRuntime> {
        self.lock_runtime().take()
    }
}
