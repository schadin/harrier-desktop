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
#[serde(rename_all = "camelCase")]
pub struct SessionView {
    /// Идентификатор пользователя.
    pub user_id: UserId,
    /// Идентификатор устройства.
    pub device_id: String,
    /// Сессия готова к работе.
    pub ready: bool,
}

/// Ответ на успешный вход.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LoginResponseView {
    /// Токен доступа.
    pub access_token: String,
    /// Идентификатор устройства.
    pub device_id: String,
    /// Идентификатор пользователя.
    pub user_id: UserId,
}

/// Провайдер идентификации для входа SSO.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct IdentityProviderView {
    /// Идентификатор провайдера.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    /// Имя провайдера.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Иконка провайдера.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    /// Бренд провайдера.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub brand: Option<String>,
}

/// Способ входа, который объявил сервер.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LoginFlowView {
    /// Тип входа, например `m.login.password`.
    #[serde(rename = "type")]
    pub flow_type: String,
    /// Провайдеры идентификации для входа SSO.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identity_providers: Option<Vec<IdentityProviderView>>,
}

/// Список способов входа сервера.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LoginFlowsView {
    /// Способы входа.
    pub flows: Vec<LoginFlowView>,
}

/// Описание homeserver из discovery.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct HomeserverInfo {
    /// Базовый адрес homeserver.
    pub base_url: String,
}

/// Ответ discovery сервера.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct ServerDiscoveryView {
    /// Данные homeserver под ключом протокола.
    #[serde(rename = "m.homeserver")]
    pub homeserver: HomeserverInfo,
}

/// Фаза синхронизации.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum SyncPhase {
    /// Синхронизация не работает.
    Idle,
    /// Идёт первичная синхронизация.
    Syncing,
    /// Синхронизация готова.
    Prepared,
    /// Синхронизация завершилась ошибкой.
    Error,
    /// Синхронизация прекратила работу.
    Stopped,
}

/// Состояние синхронизации.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SyncView {
    /// Текущая фаза.
    pub phase: SyncPhase,
    /// Текст ошибки.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Членство пользователя в комнате.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum Membership {
    /// Пользователь в комнате.
    Join,
    /// Приглашение пользователю.
    Invite,
    /// Пользователь вышел.
    Leave,
    /// Блокировка пользователя.
    Ban,
    /// Пользователь запросил вход.
    Knock,
}

/// Режим уведомлений комнаты.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum NotificationMode {
    /// Все сообщения.
    All,
    /// Только упоминания.
    Mentions,
    /// Режим без уведомлений.
    Mute,
}

/// Статус отправки сообщения.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "lowercase")]
pub enum SendStatus {
    /// Идёт отправка сообщения.
    Sending,
    /// Отправка завершилась.
    Sent,
    /// Отправка завершилась ошибкой.
    Failed,
}

/// Счётчики событий без прочтения.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct UnreadCountView {
    /// Всего событий без прочтения.
    #[specta(type = specta_typescript::Number)]
    pub total: u64,
    /// События с упоминанием.
    #[specta(type = specta_typescript::Number)]
    pub highlight: u64,
}

/// Краткая карточка комнаты в списке.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RoomSummaryView {
    /// Идентификатор комнаты.
    pub room_id: RoomId,
    /// Отображаемое имя.
    pub name: String,
    /// Время последней активности.
    #[specta(type = specta_typescript::Number)]
    pub last_active_timestamp: Timestamp,
    /// Членство пользователя.
    pub membership: Membership,
    /// Признак личного диалога.
    pub is_direct: bool,
    /// Признак пространства.
    pub is_space: bool,
    /// Тип комнаты.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room_type: Option<String>,
    /// Счётчики непрочитанного.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unread: Option<UnreadCountView>,
    /// Режим уведомлений.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notification_mode: Option<NotificationMode>,
}

/// Детали комнаты.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RoomView {
    /// Идентификатор комнаты.
    pub room_id: RoomId,
    /// Отображаемое имя.
    pub name: String,
    /// Время последней активности.
    #[specta(type = specta_typescript::Number)]
    pub last_active_timestamp: Timestamp,
    /// Членство пользователя.
    pub membership: Membership,
    /// Признак личного диалога.
    pub is_direct: bool,
    /// Признак пространства.
    pub is_space: bool,
    /// Тип комнаты.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room_type: Option<String>,
    /// Счётчики непрочитанного.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unread: Option<UnreadCountView>,
    /// Режим уведомлений.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notification_mode: Option<NotificationMode>,
    /// Тема комнаты.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub topic: Option<String>,
    /// Комната использует шифрование.
    pub encrypted: bool,
    /// Гости могут войти.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guest_can_join: Option<bool>,
    /// Число участников.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(type = specta_typescript::Number)]
    pub member_count: Option<u64>,
    /// Видимость истории.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub history_visibility: Option<String>,
    /// Правило входа.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub join_rule: Option<String>,
    /// Содержимое правила входа.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub join_rule_content: Option<JsonObject>,
    /// Версия комнаты.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room_version: Option<String>,
    /// Канонический псевдоним.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub canonical_alias: Option<String>,
    /// Пользователь личного диалога.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dm_user_id: Option<String>,
    /// Аватар комнаты.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_mxc: Option<String>,
    /// Аватар собеседника личного диалога.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dm_avatar_mxc: Option<String>,
    /// Серверы для входа в комнату.
    pub via_servers: Vec<String>,
    /// Дочерние комнаты пространства.
    pub space_children: Vec<String>,
}

/// Код ошибки расшифровки из SDK.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DecryptionFailureCode {
    /// Нет входящей сессии Megolm.
    MegolmUnknownInboundSessionId,
    /// Отсутствует ключ Megolm.
    MegolmKeyWithheld,
    /// Нет ключа Megolm для устройства без проверки.
    MegolmKeyWithheldForUnverifiedDevice,
    /// Нет индекса сообщения Olm.
    OlmUnknownMessageIndex,
    /// Нет резервной копии ключей для истории.
    HistoricalMessageNoKeyBackup,
    /// Резервная копия ключей без настройки.
    HistoricalMessageBackupUnconfigured,
    /// Резервная копия ключей работает.
    HistoricalMessageWorkingBackup,
    /// Пользователь не состоял в комнате.
    HistoricalMessageUserNotJoined,
    /// Отправитель был проверен ранее.
    SenderIdentityPreviouslyVerified,
    /// Устройство отправителя без подписи.
    UnsignedSenderDevice,
    /// Нет данных об устройстве отправителя.
    UnknownSenderDevice,
    /// Неизвестная ошибка.
    UnknownError,
}

/// Причина ошибки расшифровки.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "kebab-case")]
pub enum DecryptionFailureReason {
    /// Не хватает ключей.
    MissingKeys,
    /// Нет данных об устройстве.
    UnknownDevice,
    /// Причина без данных.
    Unknown,
}

/// Содержимое сообщения.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MessageContentView {
    /// Тип сообщения.
    pub msgtype: String,
    /// Текст сообщения.
    pub body: String,
    /// Форматированный текст.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub formatted_body: Option<String>,
    /// Формат текста.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
    /// Исходное содержимое события.
    pub raw: JsonObject,
}

/// Элемент таймлайна. Тег `kind` задаёт вариант.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TimelineItem {
    /// Обычное сообщение.
    Message {
        /// Идентификатор события.
        event_id: EventId,
        /// Идентификатор комнаты.
        room_id: RoomId,
        /// Отправитель.
        sender: UserId,
        /// Время события.
        #[specta(type = specta_typescript::Number)]
        timestamp: Timestamp,
        /// Тип события.
        event_type: String,
        /// Короткий текст для списка.
        preview: String,
        /// Содержимое сообщения.
        content: MessageContentView,
        /// Статус отправки.
        status: SendStatus,
        /// Локальный идентификатор.
        #[serde(skip_serializing_if = "Option::is_none")]
        local_id: Option<String>,
        /// Сообщение изменено.
        #[serde(skip_serializing_if = "Option::is_none")]
        edited: Option<bool>,
        /// Идентификатор события изменения.
        #[serde(skip_serializing_if = "Option::is_none")]
        edit_event_id: Option<EventId>,
        /// Идентификатор события, на которое отвечают.
        #[serde(skip_serializing_if = "Option::is_none")]
        reply_to: Option<EventId>,
    },
    /// Стикер.
    Sticker {
        /// Идентификатор события.
        event_id: EventId,
        /// Идентификатор комнаты.
        room_id: RoomId,
        /// Отправитель.
        sender: UserId,
        /// Время события.
        #[specta(type = specta_typescript::Number)]
        timestamp: Timestamp,
        /// Тип события.
        event_type: String,
        /// Короткий текст для списка.
        preview: String,
        /// Содержимое стикера.
        content: JsonObject,
    },
    /// Событие состояния.
    State {
        /// Идентификатор события.
        event_id: EventId,
        /// Идентификатор комнаты.
        room_id: RoomId,
        /// Отправитель.
        sender: UserId,
        /// Время события.
        #[specta(type = specta_typescript::Number)]
        timestamp: Timestamp,
        /// Тип события.
        event_type: String,
        /// Короткий текст для списка.
        preview: String,
        /// Ключ состояния.
        state_key: String,
        /// Содержимое события.
        content: JsonObject,
        /// Предыдущее содержимое.
        #[serde(skip_serializing_if = "Option::is_none")]
        prev_content: Option<JsonObject>,
    },
    /// Зашифрованное событие.
    Encrypted {
        /// Идентификатор события.
        event_id: EventId,
        /// Идентификатор комнаты.
        room_id: RoomId,
        /// Отправитель.
        sender: UserId,
        /// Время события.
        #[specta(type = specta_typescript::Number)]
        timestamp: Timestamp,
        /// Тип события.
        event_type: String,
        /// Короткий текст для списка.
        preview: String,
        /// Содержимое события.
        content: JsonObject,
        /// Причина ошибки расшифровки.
        #[serde(skip_serializing_if = "Option::is_none")]
        failure: Option<DecryptionFailureReason>,
        /// Код ошибки расшифровки.
        #[serde(skip_serializing_if = "Option::is_none")]
        failure_code: Option<DecryptionFailureCode>,
    },
    /// Удалённое событие.
    Redacted {
        /// Идентификатор события.
        event_id: EventId,
        /// Идентификатор комнаты.
        room_id: RoomId,
        /// Отправитель.
        sender: UserId,
        /// Время события.
        #[specta(type = specta_typescript::Number)]
        timestamp: Timestamp,
        /// Тип события.
        event_type: String,
        /// Короткий текст для списка.
        preview: String,
        /// Причина удаления.
        #[serde(skip_serializing_if = "Option::is_none")]
        redaction_reason: Option<String>,
        /// Идентификатор события удаления.
        #[serde(skip_serializing_if = "Option::is_none")]
        redaction_event_id: Option<EventId>,
    },
    /// Неподдерживаемое событие.
    Unsupported {
        /// Идентификатор события.
        event_id: EventId,
        /// Идентификатор комнаты.
        room_id: RoomId,
        /// Отправитель.
        sender: UserId,
        /// Время события.
        #[specta(type = specta_typescript::Number)]
        timestamp: Timestamp,
        /// Тип события.
        event_type: String,
        /// Короткий текст для списка.
        preview: String,
        /// Содержимое события.
        content: JsonObject,
    },
}

/// Таймлайн комнаты.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct TimelineView {
    /// Идентификатор комнаты.
    pub room_id: RoomId,
    /// Элементы таймлайна.
    pub items: Vec<TimelineItem>,
    /// Есть история для подгрузки назад.
    pub has_backward_history: bool,
    /// Событие, до которого прочитано.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub read_up_to: Option<EventId>,
    /// Индекс первого элемента после отметки.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(type = specta_typescript::Number)]
    pub unread_start_index: Option<u64>,
    /// Событие в фокусе.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focused_event_id: Option<EventId>,
}
