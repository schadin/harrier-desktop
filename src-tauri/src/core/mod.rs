//! Tauri-слой Rust-ядра: состояние, команды и каналы.
//!
//! Обёртки `#[tauri::command]` только переводят аргументы IPC в вызовы
//! `CoreCommands`. Логика живёт в [`commands`] и [`channels`]. Async-команды
//! работают на общем Tokio runtime Tauri вместе с задачами ядра.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use harrier_core::{
    CoreError, HarrierCore, LoginFlowsView, LoginResponseView, ServerDiscoveryView, SessionView,
};

use crate::core::channels::{ChannelKey, ChannelSubscription, SnapshotSink};
use crate::core::commands::CoreCommands;
use crate::core::dto::{ChannelArgs, ChannelSnapshot, CoreChannel, LoginRequest, RestoreSession};

pub mod channels;
pub mod commands;
pub mod dto;

/// Состояние Rust-ядра для Tauri.
pub struct CoreState {
    /// Слой команд.
    pub commands: CoreCommands,
    /// Живые подписки IPC: ключ канала и handle.
    subscriptions: Mutex<HashMap<ChannelKey, ChannelSubscription>>,
}

impl CoreState {
    /// Создаёт состояние без активной сессии.
    pub fn new() -> Self {
        Self {
            commands: CoreCommands::new(HarrierCore::new()),
            subscriptions: Mutex::new(HashMap::new()),
        }
    }

    /// Сохраняет подписку IPC.
    ///
    /// Новый handle вытесняет старый handle того же канала. Канал остаётся
    /// открытым до последнего handle.
    fn register_subscription(&self, key: ChannelKey, subscription: ChannelSubscription) {
        let previous = self.lock_subscriptions().insert(key, subscription);

        drop(previous);
    }

    /// Убирает подписку IPC.
    fn forget_subscription(&self, key: &ChannelKey) {
        let _ = self.lock_subscriptions().remove(key);
    }

    /// Убирает все подписки IPC.
    fn clear_subscriptions(&self) {
        self.lock_subscriptions().clear();
    }

    /// Блокирует реестр подписок IPC.
    fn lock_subscriptions(&self) -> MutexGuard<'_, HashMap<ChannelKey, ChannelSubscription>> {
        self.subscriptions
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }

    /// Останавливает sync и закрывает каналы.
    pub async fn stop(&self) -> Result<(), CoreError> {
        let result = self.commands.stop().await;

        self.clear_subscriptions();
        result
    }

    /// Завершает сессию и закрывает каналы.
    pub async fn logout(&self) -> Result<(), CoreError> {
        let result = self.commands.logout().await;

        self.clear_subscriptions();
        result
    }
}

impl Default for CoreState {
    fn default() -> Self {
        Self::new()
    }
}

/// Читает discovery сервера.
#[tauri::command]
#[specta::specta]
pub async fn core_discover(
    state: tauri::State<'_, CoreState>,
    server: String,
) -> Result<ServerDiscoveryView, CoreError> {
    state.commands.discover(&server).await
}

/// Выполняет вход.
#[tauri::command]
#[specta::specta]
pub async fn core_login(
    state: tauri::State<'_, CoreState>,
    base_url: String,
    request: LoginRequest,
) -> Result<LoginResponseView, CoreError> {
    state.commands.login(&base_url, request).await
}

/// Возвращает способы входа сервера.
#[tauri::command]
#[specta::specta]
pub async fn core_login_flows(
    state: tauri::State<'_, CoreState>,
    base_url: String,
) -> Result<LoginFlowsView, CoreError> {
    state.commands.login_flows(&base_url).await
}

/// Восстанавливает сессию.
#[tauri::command]
#[specta::specta]
pub async fn core_restore(
    state: tauri::State<'_, CoreState>,
    session: RestoreSession,
) -> Result<SessionView, CoreError> {
    state.commands.restore(session).await
}

/// Запускает sync.
#[tauri::command]
#[specta::specta]
pub async fn core_start(state: tauri::State<'_, CoreState>) -> Result<(), CoreError> {
    state.commands.start().await
}

/// Останавливает sync.
#[tauri::command]
#[specta::specta]
pub async fn core_stop(state: tauri::State<'_, CoreState>) -> Result<(), CoreError> {
    state.stop().await
}

/// Повторяет sync.
#[tauri::command]
#[specta::specta]
pub async fn core_retry_sync(state: tauri::State<'_, CoreState>) -> Result<(), CoreError> {
    state.commands.retry_sync().await
}

/// Завершает сессию.
#[tauri::command]
#[specta::specta]
pub async fn core_logout(state: tauri::State<'_, CoreState>) -> Result<(), CoreError> {
    state.logout().await
}

/// Возвращает snapshot списка комнат.
#[tauri::command]
#[specta::specta]
pub fn core_room_list(state: tauri::State<'_, CoreState>) -> Result<ChannelSnapshot, CoreError> {
    state.commands.room_list()
}

/// Возвращает snapshot деталей комнаты.
#[tauri::command]
#[specta::specta]
pub async fn core_room(
    state: tauri::State<'_, CoreState>,
    room_id: String,
) -> Result<ChannelSnapshot, CoreError> {
    state.commands.room(&room_id)
}

/// Возвращает snapshot таймлайна комнаты.
#[tauri::command]
#[specta::specta]
pub async fn core_timeline(
    state: tauri::State<'_, CoreState>,
    room_id: String,
) -> Result<ChannelSnapshot, CoreError> {
    state.commands.timeline(&room_id)
}

/// Подгружает историю таймлайна назад.
#[tauri::command]
#[specta::specta]
pub async fn core_paginate_backward(
    state: tauri::State<'_, CoreState>,
    room_id: String,
    limit: u32,
) -> Result<(), CoreError> {
    state.commands.paginate_backward(&room_id, limit).await
}

/// Открывает канал snapshots.
#[tauri::command]
#[specta::specta]
pub async fn core_subscribe(
    state: tauri::State<'_, CoreState>,
    channel: CoreChannel,
    args: ChannelArgs,
    stream: tauri::ipc::Channel<ChannelSnapshot>,
) -> Result<(), CoreError> {
    let key = ChannelKey::new(channel, args.room_id.as_deref());
    let sink: SnapshotSink = Arc::new(move |snapshot| {
        let _ = stream.send(snapshot);
    });
    let subscription = state.commands.subscribe(channel, args, sink)?;

    state.register_subscription(key, subscription);

    Ok(())
}

/// Закрывает канал snapshots.
#[tauri::command]
#[specta::specta]
pub fn core_unsubscribe(
    state: tauri::State<'_, CoreState>,
    channel: CoreChannel,
    args: ChannelArgs,
) -> Result<bool, CoreError> {
    let key = ChannelKey::new(channel, args.room_id.as_deref());
    let closed = state.commands.unsubscribe(channel, &args)?;

    state.forget_subscription(&key);

    Ok(closed)
}

/// Возвращает путь файла привязок команд.
pub fn generated_bindings_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../client/packages/core-tauri/src/generated/commands.ts")
}

/// Записывает привязки команд в файл.
pub fn export_bindings_to(path: &Path) -> Result<(), String> {
    let builder =
        tauri_specta::Builder::<tauri::Wry>::new().commands(tauri_specta::collect_commands![
            core_discover,
            core_login,
            core_login_flows,
            core_restore,
            core_start,
            core_stop,
            core_retry_sync,
            core_logout,
            core_room_list,
            core_room,
            core_timeline,
            core_paginate_backward,
            core_subscribe,
            core_unsubscribe,
        ]);

    builder
        .export(specta_typescript::Typescript::default(), path)
        .map_err(|error| format!("экспорт привязок завершился ошибкой: {error}"))
}

/// Записывает привязки команд в каталог `core-tauri`.
pub fn export_bindings() -> Result<(), String> {
    export_bindings_to(&generated_bindings_path())
}

#[cfg(test)]
#[allow(dead_code)]
mod tests;
