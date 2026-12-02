//! Рекурсивное представление JSON без `any` и типов браузера.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// Рекурсивное значение JSON.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub enum JsonValue {
    Null,
    Bool(bool),
    Number(serde_json::Number),
    String(String),
    Array(Vec<JsonValue>),
    Object(JsonObject),
}

/// JSON-объект с произвольными ключами.
pub type JsonObject = BTreeMap<String, JsonValue>;
