//! Тестируемое ядро слоя команд.
//!
//! `CoreCommands` не зависит от Tauri runtime: он держит `HarrierCore` и
//! возвращает DTO контракта. Обёртки `#[tauri::command]` вызывают этот слой.

use std::sync::Arc;

use harrier_core::{
    CoreError, HarrierCore, LoginFlowsView, LoginResponseView, ServerDiscoveryView, SessionView,
};

use crate::core::channels::{ChannelKey, ChannelRegistry, ChannelSubscription, SnapshotSink};
use crate::core::dto::{ChannelArgs, ChannelSnapshot, CoreChannel, LoginRequest, RestoreSession};

/// Описание команды IPC-контракта.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CommandSpec {
    /// Имя команды для `invoke`.
    pub name: &'static str,
    /// Имена аргументов в порядке контракта.
    pub args: &'static [&'static str],
}

/// Команды фазы 1 в порядке `CORE_COMMANDS`.
pub const COMMANDS: &[CommandSpec] = &[
    CommandSpec {
        name: "core_discover",
        args: &["server"],
    },
    CommandSpec {
        name: "core_login",
        args: &["baseUrl", "request"],
    },
    CommandSpec {
        name: "core_login_flows",
        args: &["baseUrl"],
    },
    CommandSpec {
        name: "core_restore",
        args: &["session"],
    },
    CommandSpec {
        name: "core_start",
        args: &[],
    },
    CommandSpec {
        name: "core_stop",
        args: &[],
    },
    CommandSpec {
        name: "core_retry_sync",
        args: &[],
    },
    CommandSpec {
        name: "core_logout",
        args: &[],
    },
    CommandSpec {
        name: "core_room_list",
        args: &[],
    },
    CommandSpec {
        name: "core_room",
        args: &["roomId"],
    },
    CommandSpec {
        name: "core_timeline",
        args: &["roomId"],
    },
    CommandSpec {
        name: "core_paginate_backward",
        args: &["roomId", "limit"],
    },
    CommandSpec {
        name: "core_subscribe",
        args: &["channel", "args", "stream"],
    },
    CommandSpec {
        name: "core_unsubscribe",
        args: &["channel", "args"],
    },
];

/// Слой команд поверх публичного ядра.
pub struct CoreCommands {
    core: HarrierCore,
    channels: Arc<ChannelRegistry>,
}

impl CoreCommands {
    /// Создаёт слой команд для ядра.
    pub fn new(core: HarrierCore) -> Self {
        Self {
            core,
            channels: Arc::new(ChannelRegistry::new()),
        }
    }

    /// Возвращает ядро.
    pub fn core(&self) -> &HarrierCore {
        &self.core
    }

    /// Возвращает реестр каналов.
    pub(crate) fn channels(&self) -> &Arc<ChannelRegistry> {
        &self.channels
    }

    /// Читает discovery сервера.
    pub async fn discover(&self, server: &str) -> Result<ServerDiscoveryView, CoreError> {
        let _ = server;

        todo!("P7: команда discovery")
    }

    /// Возвращает способы входа сервера.
    pub async fn login_flows(&self, base_url: &str) -> Result<LoginFlowsView, CoreError> {
        let _ = base_url;

        todo!("P7: команда login flows")
    }

    /// Выполняет вход по паролю или токену.
    pub async fn login(
        &self,
        base_url: &str,
        request: LoginRequest,
    ) -> Result<LoginResponseView, CoreError> {
        let _ = (base_url, request);

        todo!("P7: команда login")
    }

    /// Восстанавливает сессию.
    pub async fn restore(&self, session: RestoreSession) -> Result<SessionView, CoreError> {
        let _ = session;

        todo!("P7: команда restore")
    }

    /// Запускает sync.
    pub async fn start(&self) -> Result<(), CoreError> {
        todo!("P7: команда start")
    }

    /// Останавливает sync и закрывает каналы.
    pub async fn stop(&self) -> Result<(), CoreError> {
        todo!("P7: команда stop")
    }

    /// Повторяет sync.
    pub async fn retry_sync(&self) -> Result<(), CoreError> {
        todo!("P7: команда retry sync")
    }

    /// Завершает сессию и закрывает каналы.
    pub async fn logout(&self) -> Result<(), CoreError> {
        todo!("P7: команда logout")
    }

    /// Возвращает текущий snapshot sync.
    pub fn sync_snapshot(&self) -> Result<ChannelSnapshot, CoreError> {
        todo!("P7: snapshot sync")
    }

    /// Возвращает текущий snapshot списка комнат.
    pub fn room_list(&self) -> Result<ChannelSnapshot, CoreError> {
        todo!("P7: snapshot списка комнат")
    }

    /// Возвращает текущий snapshot деталей комнаты.
    pub fn room(&self, room_id: &str) -> Result<ChannelSnapshot, CoreError> {
        let _ = room_id;

        todo!("P7: snapshot комнаты")
    }

    /// Возвращает текущий snapshot таймлайна комнаты.
    pub fn timeline(&self, room_id: &str) -> Result<ChannelSnapshot, CoreError> {
        let _ = room_id;

        todo!("P7: snapshot таймлайна")
    }

    /// Подгружает историю таймлайна назад.
    pub async fn paginate_backward(&self, room_id: &str, limit: u32) -> Result<(), CoreError> {
        let _ = (room_id, limit);

        todo!("P7: backward pagination")
    }

    /// Открывает подписку на канал.
    pub fn subscribe(
        &self,
        channel: CoreChannel,
        args: ChannelArgs,
        sink: SnapshotSink,
    ) -> Result<ChannelSubscription, CoreError> {
        let _ = (channel, args, sink);

        todo!("P7: подписка на канал")
    }

    /// Закрывает подписку на канал.
    pub fn unsubscribe(&self, channel: CoreChannel, args: &ChannelArgs) -> Result<bool, CoreError> {
        let key = ChannelKey::new(channel, args.room_id.as_deref());
        let _ = (channel, key);

        todo!("P7: отмена подписки на канал")
    }

    /// Отправляет сообщение. Команда записи вне профиля.
    pub async fn send_message(&self, room_id: &str, body: &str) -> Result<(), CoreError> {
        let _ = (room_id, body);

        todo!("P7: команда записи send message")
    }

    /// Изменяет сообщение. Команда записи вне профиля.
    pub async fn edit_message(
        &self,
        room_id: &str,
        event_id: &str,
        body: &str,
    ) -> Result<(), CoreError> {
        let _ = (room_id, event_id, body);

        todo!("P7: команда записи edit message")
    }

    /// Удаляет сообщение. Команда записи вне профиля.
    pub async fn redact(&self, room_id: &str, event_id: &str) -> Result<(), CoreError> {
        let _ = (room_id, event_id);

        todo!("P7: команда записи redact message")
    }

    /// Ставит реакцию. Команда записи вне профиля.
    pub async fn react(&self, room_id: &str, event_id: &str, key: &str) -> Result<(), CoreError> {
        let _ = (room_id, event_id, key);

        todo!("P7: команда записи reaction")
    }

    /// Ставит отметку о прочтении. Команда записи вне профиля.
    pub async fn mark_read(&self, room_id: &str, event_id: &str) -> Result<(), CoreError> {
        let _ = (room_id, event_id);

        todo!("P7: команда записи read receipt")
    }

    /// Отправляет состояние набора текста. Команда записи вне профиля.
    pub async fn set_typing(&self, room_id: &str, typing: bool) -> Result<(), CoreError> {
        let _ = (room_id, typing);

        todo!("P7: команда записи typing")
    }

    /// Входит в комнату. Команда записи вне профиля.
    pub async fn join_room(&self, room_id_or_alias: &str) -> Result<(), CoreError> {
        let _ = room_id_or_alias;

        todo!("P7: команда записи join room")
    }

    /// Покидает комнату. Команда записи вне профиля.
    pub async fn leave_room(&self, room_id: &str) -> Result<(), CoreError> {
        let _ = room_id;

        todo!("P7: команда записи leave room")
    }
}

impl Default for CoreCommands {
    fn default() -> Self {
        Self::new(HarrierCore::new())
    }
}

impl std::fmt::Debug for CoreCommands {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("CoreCommands")
            .field("commands", &COMMANDS.len())
            .finish_non_exhaustive()
    }
}
