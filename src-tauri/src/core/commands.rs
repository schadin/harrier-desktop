//! Тестируемое ядро слоя команд.
//!
//! `CoreCommands` не зависит от Tauri runtime: он держит `HarrierCore` и
//! возвращает DTO контракта. Обёртки `#[tauri::command]` вызывают этот слой.

use std::sync::Arc;

use harrier_core::{
    CoreError, CoreErrorCode, HarrierCore, LoginFlowsView, LoginResponseView, ServerDiscoveryView,
    SessionView,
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
    /// Ядро Harrier.
    core: Arc<HarrierCore>,
    /// Реестр подписок каналов.
    channels: Arc<ChannelRegistry>,
}

impl CoreCommands {
    /// Создаёт слой команд для ядра.
    pub fn new(core: HarrierCore) -> Self {
        let core = Arc::new(core);
        let release = Arc::clone(&core);
        let channels = Arc::new(ChannelRegistry::with_close_handler(move |key| {
            if key.channel != CoreChannel::Timeline {
                return;
            }

            if let Some(room_id) = key.room_id.as_deref() {
                release.release_timeline(room_id);
            }
        }));

        Self { core, channels }
    }

    /// Возвращает ядро.
    pub fn core(&self) -> &HarrierCore {
        self.core.as_ref()
    }

    /// Возвращает реестр каналов. Нужен тестам слоя команд.
    #[cfg(test)]
    pub(crate) fn channels(&self) -> &Arc<ChannelRegistry> {
        &self.channels
    }

    /// Читает discovery сервера.
    pub async fn discover(&self, server: &str) -> Result<ServerDiscoveryView, CoreError> {
        self.core.discover(server).await
    }

    /// Возвращает способы входа сервера.
    pub async fn login_flows(&self, base_url: &str) -> Result<LoginFlowsView, CoreError> {
        self.core.login_flows(base_url).await
    }

    /// Выполняет вход по паролю или токену.
    pub async fn login(
        &self,
        base_url: &str,
        request: LoginRequest,
    ) -> Result<LoginResponseView, CoreError> {
        if let Some(password) = request.password.as_deref() {
            let user = request
                .identifier
                .as_ref()
                .and_then(|identifier| identifier.user.as_deref())
                .filter(|user| !user.is_empty())
                .ok_or_else(|| {
                    CoreError::new(
                        CoreErrorCode::InvalidRequest,
                        "вход по паролю требует идентификатор пользователя",
                    )
                })?;

            return self
                .core
                .login_password(
                    base_url,
                    user,
                    password,
                    request.initial_device_display_name.as_deref(),
                )
                .await;
        }

        if let Some(token) = request.token.as_deref() {
            let user_id = request
                .identifier
                .as_ref()
                .and_then(|identifier| identifier.user.as_deref())
                .unwrap_or_default();

            return self.core.login_token(base_url, token, "", user_id).await;
        }

        Err(CoreError::new(
            CoreErrorCode::InvalidRequest,
            "запрос входа не содержит пароль или токен",
        ))
    }

    /// Восстанавливает сессию.
    pub async fn restore(&self, session: RestoreSession) -> Result<SessionView, CoreError> {
        let RestoreSession {
            base_url,
            access_token,
            user_id,
            device_id,
        } = session;

        let login = LoginResponseView {
            access_token,
            device_id,
            user_id,
        };

        self.core.restore(&base_url, &login).await
    }

    /// Запускает sync.
    pub async fn start(&self) -> Result<(), CoreError> {
        let result = self.core.start().await;

        self.close_on_session_error(result)
    }

    /// Останавливает sync и закрывает каналы.
    pub async fn stop(&self) -> Result<(), CoreError> {
        let result = self.core.stop().await;

        self.channels.close_all();
        result
    }

    /// Повторяет sync.
    pub async fn retry_sync(&self) -> Result<(), CoreError> {
        let result = self.core.retry_sync().await;

        self.close_on_session_error(result)
    }

    /// Завершает сессию и закрывает каналы.
    pub async fn logout(&self) -> Result<(), CoreError> {
        let result = self.core.logout().await;

        self.channels.close_all();
        result
    }

    /// Возвращает текущий snapshot sync.
    pub fn sync_snapshot(&self) -> Result<ChannelSnapshot, CoreError> {
        let snapshot = self.core.sync().get();

        ChannelSnapshot::from_snapshot(&snapshot)
    }

    /// Возвращает текущий snapshot списка комнат.
    pub fn room_list(&self) -> Result<ChannelSnapshot, CoreError> {
        let snapshot = self.core.rooms().get();

        ChannelSnapshot::from_snapshot(&snapshot)
    }

    /// Возвращает текущий snapshot деталей комнаты.
    pub fn room(&self, room_id: &str) -> Result<ChannelSnapshot, CoreError> {
        let snapshot = self.core.room(room_id).get();

        ChannelSnapshot::from_snapshot(&snapshot)
    }

    /// Возвращает текущий snapshot таймлайна комнаты.
    pub fn timeline(&self, room_id: &str) -> Result<ChannelSnapshot, CoreError> {
        let snapshot = self.core.timeline(room_id).get();

        ChannelSnapshot::from_snapshot(&snapshot)
    }

    /// Подгружает историю таймлайна назад.
    pub async fn paginate_backward(&self, room_id: &str, limit: u32) -> Result<(), CoreError> {
        let result = self.core.paginate_backward(room_id, limit).await;

        self.close_on_session_error(result)
    }

    /// Открывает подписку на канал.
    pub fn subscribe(
        &self,
        channel: CoreChannel,
        args: ChannelArgs,
        sink: SnapshotSink,
    ) -> Result<ChannelSubscription, CoreError> {
        let key = ChannelKey::new(channel, args.room_id.as_deref());

        match channel {
            CoreChannel::Sync => {
                let source = Arc::new(self.core.sync());

                self.channels.subscribe(key, source, sink)
            }
            CoreChannel::Rooms => {
                let source = Arc::new(self.core.rooms());

                self.channels.subscribe(key, source, sink)
            }
            CoreChannel::Room => {
                let room_id = args.require_room_id()?;
                let source = Arc::new(self.core.room(room_id));

                self.channels.subscribe(key, source, sink)
            }
            CoreChannel::Timeline => {
                let room_id = args.require_room_id()?;
                let source = Arc::new(self.core.timeline(room_id));

                self.channels.subscribe(key, source, sink)
            }
        }
    }

    /// Закрывает подписку на канал.
    pub fn unsubscribe(&self, channel: CoreChannel, args: &ChannelArgs) -> Result<bool, CoreError> {
        let key = ChannelKey::new(channel, args.room_id.as_deref());

        Ok(self.channels.unsubscribe(&key))
    }

    /// Отправляет сообщение. Команда записи вне профиля.
    pub async fn send_message(&self, room_id: &str, body: &str) -> Result<(), CoreError> {
        let _ = (room_id, body);

        Err(write_unsupported("core.sendMessage"))
    }

    /// Изменяет сообщение. Команда записи вне профиля.
    pub async fn edit_message(
        &self,
        room_id: &str,
        event_id: &str,
        body: &str,
    ) -> Result<(), CoreError> {
        let _ = (room_id, event_id, body);

        Err(write_unsupported("core.editMessage"))
    }

    /// Удаляет сообщение. Команда записи вне профиля.
    pub async fn redact(&self, room_id: &str, event_id: &str) -> Result<(), CoreError> {
        let _ = (room_id, event_id);

        Err(write_unsupported("core.redact"))
    }

    /// Ставит реакцию. Команда записи вне профиля.
    pub async fn react(&self, room_id: &str, event_id: &str, key: &str) -> Result<(), CoreError> {
        let _ = (room_id, event_id, key);

        Err(write_unsupported("core.react"))
    }

    /// Ставит отметку о прочтении. Команда записи вне профиля.
    pub async fn mark_read(&self, room_id: &str, event_id: &str) -> Result<(), CoreError> {
        let _ = (room_id, event_id);

        Err(write_unsupported("core.markRead"))
    }

    /// Отправляет состояние набора текста. Команда записи вне профиля.
    pub async fn set_typing(&self, room_id: &str, typing: bool) -> Result<(), CoreError> {
        let _ = (room_id, typing);

        Err(write_unsupported("core.setTyping"))
    }

    /// Входит в комнату. Команда записи вне профиля.
    pub async fn join_room(&self, room_id_or_alias: &str) -> Result<(), CoreError> {
        let _ = room_id_or_alias;

        Err(write_unsupported("core.joinRoom"))
    }

    /// Покидает комнату. Команда записи вне профиля.
    pub async fn leave_room(&self, room_id: &str) -> Result<(), CoreError> {
        let _ = room_id;

        Err(write_unsupported("core.leaveRoom"))
    }

    /// Закрывает каналы, если ядро вернуло ошибку сессии.
    fn close_on_session_error(&self, result: Result<(), CoreError>) -> Result<(), CoreError> {
        if matches!(&result, Err(error) if error.code == CoreErrorCode::Unauthorized) {
            self.channels.close_all();
        }

        result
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

/// Создаёт ошибку команды записи вне профиля ядра.
fn write_unsupported(operation: &str) -> CoreError {
    CoreError::unsupported(format!("{operation}: операция вне профиля ядра"))
}
