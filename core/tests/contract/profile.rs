//! Типы документов контрактного профиля read-only v1.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::Value;

/// Каталог профилей относительно корня crate.
pub fn profiles_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../client/packages/core-contract-tests/profiles/read-only/v1")
}

/// Читает документы профиля в порядке имён файлов.
pub fn documents() -> Vec<(String, ProfileDocument)> {
    let mut paths: Vec<PathBuf> = fs::read_dir(profiles_dir())
        .expect("каталог профилей должен читаться")
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension == "json")
        })
        .collect();
    paths.sort();

    paths
        .into_iter()
        .map(|path| {
            let name = path
                .file_name()
                .and_then(|name| name.to_str())
                .expect("имя профиля должно быть строкой")
                .to_owned();
            let text = fs::read_to_string(&path).expect("документ профиля должен читаться");
            let document: ProfileDocument =
                serde_json::from_str(&text).expect("документ профиля должен разбираться");
            assert_eq!(document.version, 1, "версия профиля {name}");
            assert_eq!(document.profile, "read-only", "имя профиля {name}");
            assert!(!document.name.is_empty(), "имя документа {name}");
            (name, document)
        })
        .collect()
}

/// Документ профиля.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileDocument {
    /// Версия формата.
    pub version: u32,
    /// Имя профиля.
    pub profile: String,
    /// Имя документа.
    pub name: String,
    /// Фикстура синка.
    #[serde(default)]
    pub fixture: Option<SyncFixture>,
    /// Декларативные заглушки транспорта.
    #[serde(default)]
    pub transport: Vec<TransportStub>,
    /// Операции по порядку.
    pub operations: Vec<ProfileOperation>,
    /// Ожидаемые snapshots после операций.
    #[serde(default)]
    pub snapshots: Vec<SnapshotExpectation>,
}

/// Декларативная заглушка HTTP-ответа.
#[derive(Debug, Clone, Deserialize)]
pub struct TransportStub {
    /// HTTP-метод.
    pub method: String,
    /// Путь запроса.
    pub path: String,
    /// HTTP-статус ответа.
    #[serde(default)]
    pub status: Option<u16>,
    /// Тело ответа.
    pub body: Value,
}

/// Операция профиля.
#[derive(Debug, Clone, Deserialize)]
pub struct ProfileOperation {
    /// Идентификатор.
    pub id: String,
    /// Имя операции.
    pub op: String,
    /// Аргументы.
    #[serde(default)]
    pub args: Vec<Value>,
    /// Ожидаемый результат.
    #[serde(default)]
    pub expect: Option<Value>,
    /// Ожидаемая ошибка.
    #[serde(default, rename = "expectError")]
    pub expect_error: Option<ErrorExpectation>,
}

/// Ожидаемая ошибка операции.
#[derive(Debug, Clone, Deserialize)]
pub struct ErrorExpectation {
    /// Код ошибки.
    pub code: String,
    /// Признак повтора.
    #[serde(default)]
    pub retryable: Option<bool>,
}

/// Ожидание snapshot.
#[derive(Debug, Clone, Deserialize)]
pub struct SnapshotExpectation {
    /// Идентификатор.
    #[serde(default)]
    pub id: Option<String>,
    /// Имя хранилища.
    pub store: String,
    /// Аргументы хранилища.
    #[serde(default)]
    pub args: Option<Vec<Value>>,
    /// Ожидаемое значение.
    pub expect: Value,
}

/// Фикстура синка: комнаты и прочие элементы.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncFixture {
    /// Комнаты.
    #[serde(default)]
    pub rooms: Vec<FixtureRoom>,
}

/// Комната фикстуры.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixtureRoom {
    /// Идентификатор комнаты.
    pub room_id: String,
    /// Членство пользователя.
    pub membership: String,
    /// Отображаемое имя.
    #[serde(default)]
    pub name: Option<String>,
    /// Личный диалог.
    #[serde(default)]
    pub direct: bool,
    /// Пространство.
    #[serde(default)]
    pub space: bool,
    /// Тип комнаты.
    #[serde(default)]
    pub room_type: Option<String>,
    /// Дочерние комнаты пространства.
    #[serde(default)]
    pub children: Vec<String>,
    /// События таймлайна.
    #[serde(default)]
    pub messages: Vec<Message>,
    /// Реакции.
    #[serde(default)]
    pub reactions: Vec<Reaction>,
    /// Метки прочтения.
    #[serde(default)]
    pub receipts: Vec<Receipt>,
    /// Токен истории.
    #[serde(default)]
    pub backward_token: Option<String>,
    /// История для pagination.
    #[serde(default)]
    pub history: Option<History>,
    /// Число сообщений без прочтения.
    #[serde(default)]
    pub unread: Option<Unread>,
    /// Режим уведомлений.
    #[serde(default)]
    pub notification_mode: Option<String>,
    /// Тема комнаты.
    #[serde(default)]
    pub topic: Option<String>,
    /// Комната использует шифрование.
    #[serde(default)]
    pub encrypted: bool,
    /// Версия комнаты.
    #[serde(default)]
    pub room_version: Option<String>,
    /// События состояния таймлайна.
    #[serde(default)]
    pub timeline_state_events: Vec<TimelineStateEvent>,
    /// Участники.
    #[serde(default)]
    pub members: Vec<Member>,
}

/// Событие таймлайна из фикстуры.
///
/// Поля полного профиля: Rust-ядро фазы 1 не расшифровывает события.
#[allow(dead_code)]
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    /// Идентификатор события.
    pub event_id: String,
    /// Отправитель.
    pub sender: String,
    /// Текст.
    #[serde(default)]
    pub body: String,
    /// Тип сообщения.
    #[serde(default)]
    pub msgtype: Option<String>,
    /// HTML-текст.
    #[serde(default)]
    pub formatted_body: Option<String>,
    /// Ссылка на медиа.
    #[serde(default)]
    pub url: Option<String>,
    /// Имя файла.
    #[serde(default)]
    pub filename: Option<String>,
    /// Сведения о вложении.
    #[serde(default)]
    pub info: Option<Value>,
    /// Заменяемое событие.
    #[serde(default)]
    pub replaces: Option<String>,
    /// Событие-ответ.
    #[serde(default)]
    pub reply_to: Option<String>,
    /// Флаг удаления события.
    #[serde(default)]
    pub redacted: bool,
    /// Статус отправки.
    #[serde(default)]
    pub status: Option<String>,
    /// Признак шифрования события.
    #[serde(default)]
    pub encrypted: bool,
    /// Причина невозможности расшифровки.
    #[serde(default)]
    pub failure: Option<String>,
    /// Код невозможности расшифровки.
    #[serde(default)]
    pub failure_code: Option<String>,
    /// Содержимое после расшифровки.
    #[serde(default)]
    pub decrypted_content: Option<Value>,
    /// Тип после расшифровки.
    #[serde(default)]
    pub decrypted_type: Option<String>,
    /// Тип события.
    #[serde(default)]
    pub event_type: Option<String>,
    /// Содержимое события.
    #[serde(default)]
    pub content: Option<Value>,
    /// Служебные данные.
    #[serde(default)]
    pub unsigned: Option<Value>,
    /// Причина удаления.
    #[serde(default)]
    pub redaction_reason: Option<String>,
    /// Идентификатор события удаления.
    #[serde(default)]
    pub redaction_event_id: Option<String>,
    /// Корень треда.
    #[serde(default)]
    pub thread_root: Option<String>,
    /// Метка времени.
    #[serde(default)]
    pub timestamp: Option<i64>,
    /// Ключ состояния.
    #[serde(default)]
    pub state_key: Option<String>,
}

/// Реакция из фикстуры.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reaction {
    /// Идентификатор события.
    pub event_id: String,
    /// Целевое событие.
    pub target: String,
    /// Отправитель.
    pub sender: String,
    /// Ключ реакции.
    pub key: String,
}

/// Метка прочтения.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Receipt {
    /// Событие.
    pub event_id: String,
    /// Пользователь.
    pub user_id: String,
}

/// История комнаты.
#[derive(Debug, Clone, Deserialize)]
pub struct History {
    /// События истории.
    #[serde(default)]
    pub messages: Vec<Message>,
    /// Следующий токен.
    #[serde(default)]
    pub next_token: Option<String>,
}

/// Число сообщений без прочтения.
#[derive(Debug, Clone, Deserialize)]
pub struct Unread {
    /// Всего.
    pub total: u64,
    /// С упоминанием.
    pub highlight: u64,
}

/// Событие состояния таймлайна.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineStateEvent {
    /// Идентификатор.
    pub event_id: String,
    /// Отправитель.
    pub sender: String,
    /// Тип.
    #[serde(rename = "type")]
    pub event_type: String,
    /// Ключ состояния.
    pub state_key: String,
    /// Содержимое.
    pub content: Value,
    /// Содержимое до изменения.
    #[serde(default)]
    pub prev_content: Option<Value>,
    /// Метка времени.
    #[serde(default)]
    pub timestamp: Option<i64>,
}

/// Участник комнаты.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    /// Идентификатор.
    pub user_id: String,
    /// Имя.
    pub display_name: String,
    /// Членство.
    #[serde(default)]
    pub membership: Option<String>,
    /// Аватар.
    #[serde(default)]
    pub avatar_url: Option<String>,
}
