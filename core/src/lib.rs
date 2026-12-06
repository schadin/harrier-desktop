//! Ядро Harrier: DTO, ошибки и доступ к Matrix без Tauri и React.

#![forbid(unsafe_code)]
// Большие future matrix-sdk требуют большего предела рекурсии.
#![recursion_limit = "256"]

pub mod core;
pub mod error;
pub mod exports;
pub mod json;
pub mod rooms;
pub mod session;
pub mod snapshot;
pub mod sync;
pub mod timeline;
pub mod views;

pub use core::{CoreCapabilities, HarrierCore};
pub use error::{CoreError, CoreErrorCode};
pub use json::{JsonObject, JsonValue};
pub use snapshot::{Snapshot, SnapshotStore, Subscription};
pub use views::*;
