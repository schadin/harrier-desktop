//! Управление sync через `matrix_sdk_ui::sync_service::SyncService`.
//!
//! Модуль держит задачи sync, отменяет их и переводит фазы `SyncView`.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use matrix_sdk::Client;
use matrix_sdk_ui::sync_service::{State, SyncService};
use tokio::task::JoinHandle;

use crate::error::{CoreError, CoreErrorCode};
use crate::snapshot::SnapshotStore;
use crate::views::{SyncPhase, SyncView};

/// Задача sync и её наблюдатель состояния.
struct SyncRuntime {
    /// Сервис синхронизации SDK.
    service: Arc<SyncService>,
    /// Наблюдатель переходов состояния.
    watcher: JoinHandle<()>,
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
    ) -> Result<(), CoreError> {
        let _operation = self.shared.operation.lock().await;

        if let Some((service, state)) = self.current_service() {
            match state {
                State::Running => return Ok(()),
                State::Error(_) => {
                    view.publish(SyncView {
                        phase: SyncPhase::Syncing,
                        error: None,
                    });
                    service.start().await;
                    return Ok(());
                }
                State::Idle | State::Terminated | State::Offline => {
                    if let Some(runtime) = self.take_runtime() {
                        runtime.watcher.abort();
                        runtime.service.stop().await;
                    }
                }
            }
        }

        let Some(client) = client else {
            return Err(CoreError::new(
                CoreErrorCode::Unauthorized,
                "сессия не восстановлена",
            ));
        };

        let generation = self.shared.generation.load(Ordering::Acquire);
        view.publish(SyncView {
            phase: SyncPhase::Syncing,
            error: None,
        });

        let service = match SyncService::builder(client).build().await {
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

        if self.shared.generation.load(Ordering::Acquire) != generation {
            service.stop().await;
            view.publish(SyncView {
                phase: SyncPhase::Stopped,
                error: None,
            });
            return Err(CoreError::new(
                CoreErrorCode::Cancelled,
                "запуск sync отменён",
            ));
        }

        let mut states = service.state();
        let shared = Arc::clone(&self.shared);
        let watcher_view = view.clone();
        let watcher = tokio::spawn(async move {
            while let Some(state) = states.next().await {
                if shared.generation.load(Ordering::Acquire) != generation {
                    break;
                }

                match state {
                    State::Running => watcher_view.publish(SyncView {
                        phase: SyncPhase::Prepared,
                        error: None,
                    }),
                    State::Error(error) => watcher_view.publish(SyncView {
                        phase: SyncPhase::Error,
                        error: Some(error.to_string()),
                    }),
                    State::Terminated => {
                        watcher_view.publish(SyncView {
                            phase: SyncPhase::Stopped,
                            error: None,
                        });
                        break;
                    }
                    State::Idle | State::Offline => {}
                }
            }
        });

        *self.lock_runtime() = Some(SyncRuntime {
            service: Arc::clone(&service),
            watcher,
        });
        service.start().await;

        Ok(())
    }

    /// Останавливает sync и отменяет задачи.
    pub(crate) async fn stop(&self, view: &SnapshotStore<SyncView>) -> Result<(), CoreError> {
        let _operation = self.shared.operation.lock().await;
        self.shared.generation.fetch_add(1, Ordering::AcqRel);

        if let Some(runtime) = self.take_runtime() {
            runtime.watcher.abort();
            runtime.service.stop().await;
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

        runtime.watcher.abort();
        let service = Arc::clone(&runtime.service);

        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            handle.spawn(async move {
                service.stop().await;
            });
        }

        view.publish(SyncView {
            phase: SyncPhase::Stopped,
            error: None,
        });
    }

    fn current_service(&self) -> Option<(Arc<SyncService>, State)> {
        let runtime = self.lock_runtime();
        runtime
            .as_ref()
            .map(|runtime| (Arc::clone(&runtime.service), runtime.service.state().get()))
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
