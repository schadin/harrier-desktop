//! DTO и параметры слоя команд.
//!
//! Модуль задаёт формы IPC-контракта: имена каналов, аргументы подписки,
//! сообщения канала и запросы входа. Публичные типы не содержат
//! `matrix_sdk`, Ruma и внутренних handle ядра.

use harrier_core::{CoreError, CoreErrorCode, JsonValue, Snapshot};
use serde::{Deserialize, Serialize};

/// Канал snapshots ядра.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, specta::Type)]
pub enum CoreChannel {
    /// Состояние sync.
    #[serde(rename = "core:sync")]
    Sync,
    /// Список комнат.
    #[serde(rename = "core:rooms")]
    Rooms,
    /// Детали одной комнаты.
    #[serde(rename = "core:room")]
    Room,
    /// Таймлайн одной комнаты.
    #[serde(rename = "core:timeline")]
    Timeline,
}

impl CoreChannel {
    /// Возвращает имя канала из IPC-контракта.
    pub fn name(self) -> &'static str {
        match self {
            Self::Sync => "core:sync",
            Self::Rooms => "core:rooms",
            Self::Room => "core:room",
            Self::Timeline => "core:timeline",
        }
    }

    /// Возвращает все каналы контракта.
    pub fn all() -> &'static [Self] {
        &[Self::Sync, Self::Rooms, Self::Room, Self::Timeline]
    }

    /// Проверяет, что канал работает с одной комнатой.
    pub fn is_room_scoped(self) -> bool {
        matches!(self, Self::Room | Self::Timeline)
    }
}

/// Аргументы подписки на канал.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChannelArgs {
    /// Идентификатор комнаты для каналов `core:room` и `core:timeline`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room_id: Option<String>,
}

impl ChannelArgs {
    /// Создаёт аргументы подписки на канал одной комнаты.
    pub fn room(room_id: impl Into<String>) -> Self {
        Self {
            room_id: Some(room_id.into()),
        }
    }

    /// Возвращает идентификатор комнаты или ошибку `invalid-request`.
    pub fn require_room_id(&self) -> Result<&str, CoreError> {
        self.room_id.as_deref().ok_or_else(|| {
            CoreError::new(
                CoreErrorCode::InvalidRequest,
                "канал требует аргумент roomId",
            )
        })
    }
}

/// Одно сообщение канала.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ChannelSnapshot {
    /// Номер ревизии.
    #[specta(type = specta_typescript::Number)]
    pub revision: u64,
    /// Значение snapshot в форме JSON-контракта.
    pub value: JsonValue,
}

impl ChannelSnapshot {
    /// Преобразует snapshot ядра в сообщение канала.
    pub fn from_snapshot<T: Serialize>(snapshot: &Snapshot<T>) -> Result<Self, CoreError> {
        let value = serde_json::to_value(&snapshot.value).map_err(|error| {
            CoreError::new(
                CoreErrorCode::Unknown,
                format!("не удалось сериализовать snapshot: {error}"),
            )
        })?;
        let value = serde_json::from_value(value).map_err(|error| {
            CoreError::new(
                CoreErrorCode::Unknown,
                format!("не удалось преобразовать snapshot в JSON: {error}"),
            )
        })?;

        Ok(Self {
            revision: snapshot.revision,
            value,
        })
    }
}

/// Идентификатор пользователя в запросе входа.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LoginIdentifier {
    /// Тип идентификатора, например `m.id.user`.
    #[serde(rename = "type")]
    pub id_type: String,
    /// Имя пользователя или полный Matrix ID.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user: Option<String>,
    /// Канал идентификатора: `email` или `msisdn`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub medium: Option<String>,
    /// Адрес почты или номер телефона.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub address: Option<String>,
}

/// Запрос входа из TypeScript.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LoginRequest {
    /// Способ входа, например `m.login.password`.
    #[serde(rename = "type")]
    pub flow_type: String,
    /// Идентификатор пользователя.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identifier: Option<LoginIdentifier>,
    /// Пароль для входа по паролю.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    /// Токен для входа по токену.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    /// Имя нового устройства.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub initial_device_display_name: Option<String>,
}

/// Сессия для восстановления.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RestoreSession {
    /// Базовый адрес homeserver.
    pub base_url: String,
    /// Токен доступа.
    pub access_token: String,
    /// Идентификатор пользователя.
    pub user_id: String,
    /// Идентификатор устройства.
    pub device_id: String,
}
