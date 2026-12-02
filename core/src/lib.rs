//! Ядро Harrier: DTO, ошибки и доступ к Matrix без Tauri и React.

#![forbid(unsafe_code)]

pub mod error;
pub mod exports;
pub mod json;
pub mod views;

pub use error::{CoreError, CoreErrorCode};
pub use json::{JsonObject, JsonValue};
pub use views::*;
