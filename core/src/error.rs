//! Ошибки ядра в виде простого DTO.

use serde::{Deserialize, Serialize};

use crate::json::JsonValue;

/// Код ошибки ядра.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "kebab-case")]
pub enum CoreErrorCode {
    /// Неизвестная ошибка.
    Unknown,
    /// Ошибка сети или транспорта.
    Network,
    /// Нет прав или сессия истекла.
    Unauthorized,
    /// Нет доступа к действию.
    Forbidden,
    /// Объект отсутствует.
    NotFound,
    /// Некорректный запрос.
    InvalidRequest,
    /// Конфликт состояния.
    Conflict,
    /// Сервер ограничил частоту запросов.
    RateLimited,
    /// Операция вне профиля ядра.
    Unsupported,
    /// Отмена операции.
    Cancelled,
}

impl CoreErrorCode {
    /// Возвращает код по HTTP-статусу ответа.
    pub fn from_http_status(status: u16) -> Self {
        match status {
            401 => Self::Unauthorized,
            403 => Self::Forbidden,
            404 => Self::NotFound,
            409 => Self::Conflict,
            422 => Self::InvalidRequest,
            429 => Self::RateLimited,
            500..=599 => Self::Network,
            _ => Self::Unknown,
        }
    }
}

/// Ошибка ядра в форме контракта.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CoreError {
    /// Код ошибки.
    pub code: CoreErrorCode,
    /// Текст ошибки.
    pub message: String,
    /// Повтор запроса может помочь.
    pub retryable: bool,
    /// HTTP-статус ответа.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub http_status: Option<u16>,
    /// Код ошибки Matrix.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub errcode: Option<String>,
    /// Дополнительные данные ответа.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<JsonValue>,
    /// Задержка перед повтором в миллисекундах.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[specta(type = specta_typescript::Number)]
    pub retry_after_ms: Option<u64>,
}

impl CoreError {
    /// Создаёт ошибку без дополнительных данных.
    pub fn new(code: CoreErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            retryable: matches!(
                code,
                CoreErrorCode::Network | CoreErrorCode::RateLimited | CoreErrorCode::Conflict
            ),
            http_status: None,
            errcode: None,
            data: None,
            retry_after_ms: None,
        }
    }

    /// Создаёт ошибку по HTTP-статусу ответа.
    pub fn from_http_status(status: u16, message: impl Into<String>) -> Self {
        Self {
            http_status: Some(status),
            ..Self::new(CoreErrorCode::from_http_status(status), message)
        }
    }

    /// Создаёт ошибку вне профиля ядра.
    pub fn unsupported(operation: impl Into<String>) -> Self {
        Self::new(CoreErrorCode::Unsupported, operation.into())
    }
}

impl From<matrix_sdk::Error> for CoreError {
    fn from(error: matrix_sdk::Error) -> Self {
        match &error {
            matrix_sdk::Error::Http(http) => map_http_error(http.as_ref()),
            _ => Self::new(CoreErrorCode::Unknown, error.to_string()),
        }
    }
}

impl From<matrix_sdk::HttpError> for CoreError {
    fn from(error: matrix_sdk::HttpError) -> Self {
        map_http_error(&error)
    }
}

/// Преобразует HTTP-ошибку SDK в `CoreError`.
fn map_http_error(error: &matrix_sdk::HttpError) -> CoreError {
    let Some(api) = error.as_client_api_error() else {
        return CoreError::new(CoreErrorCode::Network, error.to_string());
    };

    let mut mapped = CoreError::from_http_status(api.status_code.as_u16(), api.to_string());

    if let Some(kind) = api.error_kind() {
        mapped.errcode = Some(kind.errcode().to_string());

        if let matrix_sdk::ruma::api::error::ErrorKind::LimitExceeded(data) = kind {
            if let Some(matrix_sdk::ruma::api::error::RetryAfter::Delay(delay)) = data.retry_after {
                mapped.retry_after_ms = Some(delay.as_millis().min(u128::from(u64::MAX)) as u64);
            }
        }
    }

    mapped
}
