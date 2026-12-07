//! Rust-runner read-only профилей контракта.
//!
//! Документы лежат в `client/packages/core-contract-tests/profiles/read-only/v1`.
//! Runner применяет фикстуры через mock transport SDK и проверяет публичные
//! snapshots `HarrierCore`.

mod fixture;
mod profile;
mod runner;

use runner::{document, Run};

/// Прогоняет профиль auth.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn runs_auth_profile() {
    Run::new(document("auth.json")).await.execute().await;
}

/// Прогоняет профиль комнат.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn runs_rooms_profile() {
    Run::new(document("rooms.json")).await.execute().await;
}

/// Прогоняет профиль таймлайна.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn runs_timeline_profile() {
    Run::new(document("timeline.json")).await.execute().await;
}
