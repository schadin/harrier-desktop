//! Рекурсивное представление JSON без `any` и типов браузера.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// Рекурсивное значение JSON.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(untagged)]
pub enum JsonValue {
    /// Значение `null`.
    Null,
    /// Логическое значение.
    Bool(bool),
    /// Число без потери целого вида.
    Number(#[specta(type = specta_typescript::Number)] serde_json::Number),
    /// Строка.
    String(String),
    /// Массив значений.
    Array(Vec<JsonValue>),
    /// Объект с произвольными ключами.
    Object(JsonObject),
}

/// JSON-объект с произвольными ключами.
pub type JsonObject = BTreeMap<String, JsonValue>;
