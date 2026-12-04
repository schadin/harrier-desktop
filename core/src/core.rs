//! Публичный handle ядра.
//!
//! `HarrierCore` скрывает SDK и владеет сессией, задачами sync и подписками.
//! Публичные типы не содержат `matrix_sdk`, Ruma и Tauri.

use std::sync::Arc;

use tokio::task::JoinHandle;

use crate::error::{CoreError, CoreErrorCode};
use crate::rooms::{RoomListWatcher, RoomViews};
use crate::session::SessionManager;
use crate::snapshot::SnapshotStore;
use crate::sync::SyncController;
use crate::timeline::Timelines;
use crate::views::{
    LoginFlowsView, LoginResponseView, RoomSummaryView, RoomView, ServerDiscoveryView, SessionView,
    SyncView, TimelineView,
};

/// Возможности ядра для UI.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CoreCapabilities {
    /// Ядро работает только на чтение.
    pub read_only: bool,
    /// Доступны звонки.
    pub calls: bool,
    /// Доступны треды.
    pub threads: bool,
    /// Доступна криптография.
    pub crypto: bool,
}

struct CoreInner {
    session: SessionManager,
    sync: SyncController,
    sync_view: SnapshotStore<SyncView>,
    rooms: SnapshotStore<Vec<RoomSummaryView>>,
    room_views: RoomViews,
    room_list: RoomListWatcher,
    timelines: Timelines,
}

/// Ядро Harrier.
pub struct HarrierCore {
    inner: Arc<CoreInner>,
}

impl HarrierCore {
    /// Создаёт ядро без активной сессии и без задач sync.
    pub fn new() -> Self {
        let room_views = RoomViews::new();

        Self {
            inner: Arc::new(CoreInner {
                session: SessionManager::new(room_views.push_modes()),
                sync: SyncController::new(),
                sync_view: SnapshotStore::new(SyncController::initial_view()),
                rooms: SnapshotStore::new(Vec::new()),
                room_views,
                room_list: RoomListWatcher::new(),
                timelines: Timelines::new(),
            }),
        }
    }

    /// Возвращает возможности ядра.
    pub fn capabilities(&self) -> CoreCapabilities {
        CoreCapabilities {
            read_only: true,
            calls: false,
            threads: false,
            crypto: false,
        }
    }

    /// Читает discovery сервера.
    pub async fn discover(&self, server: &str) -> Result<ServerDiscoveryView, CoreError> {
        self.inner.session.discover(server).await
    }

    /// Возвращает список способов входа.
    pub async fn login_flows(&self, base_url: &str) -> Result<LoginFlowsView, CoreError> {
        self.inner.session.login_flows(base_url).await
    }

    /// Выполняет вход по паролю.
    pub async fn login_password(
        &self,
        base_url: &str,
        user: &str,
        password: &str,
        device_name: Option<&str>,
    ) -> Result<LoginResponseView, CoreError> {
        self.inner
            .session
            .login_password(base_url, user, password, device_name)
            .await
    }

    /// Выполняет вход по токену.
    pub async fn login_token(
        &self,
        base_url: &str,
        token: &str,
        device_id: &str,
        user_id: &str,
    ) -> Result<LoginResponseView, CoreError> {
        self.inner
            .session
            .login_token(base_url, token, device_id, user_id)
            .await
    }

    /// Восстанавливает сессию из DTO.
    pub async fn restore(
        &self,
        base_url: &str,
        session: &LoginResponseView,
    ) -> Result<SessionView, CoreError> {
        self.inner.session.restore(base_url, session).await
    }

    /// Запускает sync.
    pub async fn start(&self) -> Result<(), CoreError> {
        join(spawn_start(Arc::clone(&self.inner))).await
    }

    /// Останавливает sync и отменяет задачи.
    pub async fn stop(&self) -> Result<(), CoreError> {
        join(spawn_stop(Arc::clone(&self.inner))).await
    }

    /// Повторяет sync после ошибки.
    pub async fn retry_sync(&self) -> Result<(), CoreError> {
        join(spawn_start(Arc::clone(&self.inner))).await
    }

    /// Завершает сессию и отменяет задачи.
    pub async fn logout(&self) -> Result<(), CoreError> {
        join(spawn_logout(Arc::clone(&self.inner))).await
    }

    /// Возвращает хранилище состояния sync.
    pub fn sync(&self) -> SnapshotStore<SyncView> {
        self.inner.sync_view.clone()
    }

    /// Возвращает хранилище списка комнат.
    pub fn rooms(&self) -> SnapshotStore<Vec<RoomSummaryView>> {
        self.inner.rooms.clone()
    }

    /// Возвращает хранилище деталей комнаты.
    pub fn room(&self, room_id: &str) -> SnapshotStore<Option<RoomView>> {
        let store = self.inner.room_views.store(room_id);
        self.spawn_room_refresh(room_id);
        store
    }

    /// Обновляет детали комнаты.
    pub async fn refresh_room(&self, room_id: &str) -> Result<(), CoreError> {
        join(spawn_refresh_room(
            Arc::clone(&self.inner),
            room_id.to_owned(),
        ))
        .await
    }

    /// Возвращает хранилище таймлайна комнаты.
    pub fn timeline(&self, room_id: &str) -> SnapshotStore<TimelineView> {
        self.inner
            .timelines
            .store(room_id, self.inner.session.client())
    }

    /// Подгружает историю таймлайна назад.
    pub async fn paginate_backward(&self, room_id: &str, limit: u32) -> Result<(), CoreError> {
        self.inner
            .timelines
            .paginate_backward(room_id, limit, self.inner.session.client())
            .await
    }

    /// Освобождает таймлайн комнаты.
    pub fn release_timeline(&self, room_id: &str) {
        self.inner.timelines.release(room_id);
    }

    /// Отменяет задачи ядра.
    pub fn shutdown(&self) {
        self.inner.room_list.stop();
        self.inner.timelines.shutdown();
        self.inner.sync.shutdown(&self.inner.sync_view);
    }

    /// Запускает фоновое обновление деталей комнаты.
    fn spawn_room_refresh(&self, room_id: &str) {
        let Some(client) = self.inner.session.client() else {
            return;
        };

        let Ok(handle) = tokio::runtime::Handle::try_current() else {
            return;
        };

        let views = self.inner.room_views.clone();
        let room_id = room_id.to_owned();

        handle.spawn(async move {
            if let Err(error) = views.refresh(&client, &room_id).await {
                tracing::warn!(message = %error.message, room = %room_id, "не удалось обновить комнату");
            }
        });
    }
}

/// Запускает задачу старта sync.
fn spawn_start(inner: Arc<CoreInner>) -> JoinHandle<Result<(), CoreError>> {
    tokio::spawn(async move {
        inner
            .sync
            .start(
                inner.session.client(),
                &inner.sync_view,
                &inner.rooms,
                &inner.room_views,
                &inner.room_list,
            )
            .await
    })
}

/// Запускает задачу остановки sync.
fn spawn_stop(inner: Arc<CoreInner>) -> JoinHandle<Result<(), CoreError>> {
    tokio::spawn(async move {
        inner.room_list.stop();
        inner.timelines.shutdown();
        inner.sync.stop(&inner.sync_view).await
    })
}

/// Запускает задачу выхода из сессии.
fn spawn_logout(inner: Arc<CoreInner>) -> JoinHandle<Result<(), CoreError>> {
    tokio::spawn(async move {
        inner.room_list.stop();
        inner.room_views.clear();
        inner.timelines.shutdown();
        let logout = inner.session.logout().await;
        let stopped = inner.sync.stop(&inner.sync_view).await;

        logout?;

        stopped
    })
}

/// Запускает задачу обновления комнаты.
fn spawn_refresh_room(inner: Arc<CoreInner>, room_id: String) -> JoinHandle<Result<(), CoreError>> {
    tokio::spawn(async move {
        let Some(client) = inner.session.client() else {
            return Err(CoreError::new(
                CoreErrorCode::Unauthorized,
                "сессия не восстановлена",
            ));
        };

        inner.room_views.refresh(&client, &room_id).await
    })
}

/// Ожидает задачу ядра и преобразует её сбой.
async fn join<T>(handle: JoinHandle<Result<T, CoreError>>) -> Result<T, CoreError> {
    match handle.await {
        Ok(result) => result,
        Err(error) => Err(CoreError::new(
            CoreErrorCode::Unknown,
            format!("задача ядра завершилась ошибкой: {error}"),
        )),
    }
}

impl Default for HarrierCore {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for HarrierCore {
    fn drop(&mut self) {
        if Arc::strong_count(&self.inner) == 1 {
            self.inner.room_list.stop();
            self.inner.timelines.shutdown();
            self.inner.sync.shutdown(&self.inner.sync_view);
        }
    }
}

impl std::fmt::Debug for HarrierCore {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("HarrierCore")
    }
}
