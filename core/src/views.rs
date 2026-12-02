//! DTO и view-модели фазы 1. Форма JSON повторяет контракт `@harrier/core`.

use serde::{Deserialize, Serialize};

use crate::json::JsonObject;

/// Идентификатор комнаты Matrix.
pub type RoomId = String;
/// Идентификатор события Matrix.
pub type EventId = String;
/// Идентификатор пользователя Matrix.
pub type UserId = String;
/// Время события или активности в миллисекундах.
pub type Timestamp = i64;

/// Состояние текущей сессии.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct SessionView {
    pub user_id: UserId,
    pub device_id: String,
    pub ready: bool,
}

/// Ответ на успешный вход.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct LoginResponseView {
    pub access_token: String,
    pub device_id: String,
    pub user_id: UserId,
}

/// Описание homeserver из discovery.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct HomeserverInfo {
    pub base_url: String,
}

/// Ответ discovery сервера.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct ServerDiscoveryView {
    pub homeserver: HomeserverInfo,
}

/// Фаза синхронизации.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
pub enum SyncPhase {
    Idle,
    Syncing,
    Prepared,
    Error,
    Stopped,
}

/// Состояние синхронизации.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct SyncView {
    pub phase: SyncPhase,
    pub error: Option<String>,
}

/// Членство пользователя в комнате.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
pub enum Membership {
    Join,
    Invite,
    Leave,
    Ban,
    Knock,
}

/// Режим уведомлений комнаты.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
pub enum NotificationMode {
    All,
    Mentions,
    Mute,
}

/// Статус отправки сообщения.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
pub enum SendStatus {
    Sending,
    Sent,
    Failed,
}

/// Счётчики событий без прочтения.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct UnreadCountView {
    pub total: u64,
    pub highlight: u64,
}

/// Краткая карточка комнаты в списке.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct RoomSummaryView {
    pub room_id: RoomId,
    pub name: String,
    pub last_active_timestamp: Timestamp,
    pub membership: Membership,
    pub is_direct: bool,
    pub is_space: bool,
    pub room_type: Option<String>,
    pub unread: Option<UnreadCountView>,
    pub notification_mode: Option<NotificationMode>,
}

/// Детали комнаты.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct RoomView {
    pub room_id: RoomId,
    pub name: String,
    pub last_active_timestamp: Timestamp,
    pub membership: Membership,
    pub is_direct: bool,
    pub is_space: bool,
    pub room_type: Option<String>,
    pub unread: Option<UnreadCountView>,
    pub notification_mode: Option<NotificationMode>,
    pub topic: Option<String>,
    pub encrypted: bool,
    pub guest_can_join: Option<bool>,
    pub member_count: Option<u64>,
    pub history_visibility: Option<String>,
    pub join_rule: Option<String>,
    pub join_rule_content: Option<JsonObject>,
    pub room_version: Option<String>,
    pub canonical_alias: Option<String>,
    pub dm_user_id: Option<String>,
    pub avatar_mxc: Option<String>,
    pub dm_avatar_mxc: Option<String>,
    pub via_servers: Vec<String>,
    pub space_children: Vec<String>,
}

/// Код ошибки расшифровки из SDK.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
pub enum DecryptionFailureCode {
    MegolmUnknownInboundSessionId,
    MegolmKeyWithheld,
    MegolmKeyWithheldForUnverifiedDevice,
    OlmUnknownMessageIndex,
    HistoricalMessageNoKeyBackup,
    HistoricalMessageBackupUnconfigured,
    HistoricalMessageWorkingBackup,
    HistoricalMessageUserNotJoined,
    SenderIdentityPreviouslyVerified,
    UnsignedSenderDevice,
    UnknownSenderDevice,
    UnknownError,
}

/// Причина ошибки расшифровки.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
pub enum DecryptionFailureReason {
    MissingKeys,
    UnknownDevice,
    Unknown,
}

/// Содержимое сообщения.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct MessageContentView {
    pub msgtype: String,
    pub body: String,
    pub formatted_body: Option<String>,
    pub format: Option<String>,
    pub raw: JsonObject,
}

/// Элемент таймлайна. Тег `kind` задаёт вариант.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub enum TimelineItem {
    Message {
        event_id: EventId,
        room_id: RoomId,
        sender: UserId,
        timestamp: Timestamp,
        event_type: String,
        preview: String,
        content: MessageContentView,
        status: SendStatus,
        local_id: Option<String>,
        edited: Option<bool>,
        edit_event_id: Option<EventId>,
        reply_to: Option<EventId>,
    },
    Sticker {
        event_id: EventId,
        room_id: RoomId,
        sender: UserId,
        timestamp: Timestamp,
        event_type: String,
        preview: String,
        content: JsonObject,
    },
    State {
        event_id: EventId,
        room_id: RoomId,
        sender: UserId,
        timestamp: Timestamp,
        event_type: String,
        preview: String,
        state_key: String,
        content: JsonObject,
        prev_content: Option<JsonObject>,
    },
    Encrypted {
        event_id: EventId,
        room_id: RoomId,
        sender: UserId,
        timestamp: Timestamp,
        event_type: String,
        preview: String,
        content: JsonObject,
        failure: Option<DecryptionFailureReason>,
        failure_code: Option<DecryptionFailureCode>,
    },
    Redacted {
        event_id: EventId,
        room_id: RoomId,
        sender: UserId,
        timestamp: Timestamp,
        event_type: String,
        preview: String,
        redaction_reason: Option<String>,
        redaction_event_id: Option<EventId>,
    },
    Unsupported {
        event_id: EventId,
        room_id: RoomId,
        sender: UserId,
        timestamp: Timestamp,
        event_type: String,
        preview: String,
        content: JsonObject,
    },
}

/// Таймлайн комнаты.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct TimelineView {
    pub room_id: RoomId,
    pub items: Vec<TimelineItem>,
    pub has_backward_history: bool,
    pub read_up_to: Option<EventId>,
    pub unread_start_index: Option<u64>,
    pub focused_event_id: Option<EventId>,
}
