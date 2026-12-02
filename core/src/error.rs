//! Ошибки ядра в виде простого DTO.

use serde::{Deserialize, Serialize};

use crate::json::JsonValue;

/// Код ошибки ядра.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub enum CoreErrorCode {
    Unknown,
    Network,
    Unauthorized,
    Forbidden,
    NotFound,
    InvalidRequest,
    Conflict,
    RateLimited,
    Unsupported,
    Cancelled,
}

/// Ошибка ядра в форме контракта.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct CoreError {
    pub code: CoreErrorCode,
    pub message: String,
    pub retryable: bool,
    pub http_status: Option<u16>,
    pub errcode: Option<String>,
    pub data: Option<JsonValue>,
    pub retry_after_ms: Option<u64>,
}
