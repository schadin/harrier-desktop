//! Цикл работы sync: start, stop, повторный start, retry, logout, отмена задач.

mod support;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use harrier_core::{CoreErrorCode, HarrierCore, SyncPhase};
use serde_json::json;
use support::{
    header, login, matrix_server, mount_login_ok, mount_logout_ok, mount_sync, mount_versions,
    requests_to, settle, start_server, sync_request_count, wait_for_phase, PhaseLog, LOGOUT_PATH,
    SLIDING_SYNC_PATH,
};
use wiremock::matchers::{method, path};
use wiremock::{Mock, ResponseTemplate};

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn start_moves_sync_from_syncing_to_prepared() {
    let server = matrix_server().await;
    let core = HarrierCore::new();
    login(&core, &server).await;

    let sync = core.sync();
    assert_eq!(
        sync.get().value.phase,
        SyncPhase::Idle,
        "до start фаза должна быть idle"
    );

    let (log, _subscription) = PhaseLog::attach(&sync);

    core.start().await.expect("start должен запустить sync");
    wait_for_phase(&sync, SyncPhase::Prepared).await;

    let syncing = log
        .position(SyncPhase::Syncing)
        .expect("sync должен пройти фазу syncing");
    let prepared = log
        .position(SyncPhase::Prepared)
        .expect("sync должен дойти до фазы prepared");

    assert!(syncing < prepared, "сначала syncing, затем prepared");

    let snapshots = log.snapshots();
    assert!(
        snapshots.len() >= 3,
        "нужны снимки idle, syncing и prepared: {:?}",
        log.phases()
    );
    assert!(
        snapshots
            .windows(2)
            .all(|pair| pair[0].revision < pair[1].revision),
        "ревизия должна возрастать: {:?}",
        snapshots
            .iter()
            .map(|snapshot| snapshot.revision)
            .collect::<Vec<_>>()
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn second_start_does_not_create_second_sync() {
    let server = matrix_server().await;
    let core = HarrierCore::new();
    login(&core, &server).await;

    let sync = core.sync();
    core.start().await.expect("start должен запустить sync");
    let prepared = wait_for_phase(&sync, SyncPhase::Prepared).await;

    let (log, _subscription) = PhaseLog::attach(&sync);

    core.start()
        .await
        .expect("повторный start должен быть безопасен");
    tokio::time::sleep(Duration::from_millis(500)).await;

    let phases = log.phases();
    assert!(
        !phases.contains(&SyncPhase::Syncing),
        "повторный start не перезапускает sync: {phases:?}"
    );

    let current = sync.get();
    assert_eq!(current.value.phase, SyncPhase::Prepared);
    assert!(
        current.revision >= prepared.revision,
        "ревизия не уменьшается после повторного start"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn stop_moves_sync_to_stopped_and_cancels_tasks() {
    let server = matrix_server().await;
    let core = HarrierCore::new();
    login(&core, &server).await;

    let sync = core.sync();
    core.start().await.expect("start должен запустить sync");
    wait_for_phase(&sync, SyncPhase::Prepared).await;

    core.stop()
        .await
        .expect("stop должен завершиться без ошибки");
    wait_for_phase(&sync, SyncPhase::Stopped).await;

    let before = sync_request_count(&server).await;
    settle().await;
    let after = sync_request_count(&server).await;

    assert!(
        after <= before + 1,
        "после stop не должно быть новых запросов sync: {before} → {after}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn retry_sync_recovers_after_error() {
    let server = start_server().await;
    mount_versions(&server).await;
    mount_login_ok(&server).await;
    Mock::given(method("POST"))
        .and(path(SLIDING_SYNC_PATH))
        .respond_with(ResponseTemplate::new(500).set_body_json(json!({
            "errcode": "M_UNKNOWN",
            "error": "sync failed",
        })))
        .mount(&server)
        .await;

    let core = HarrierCore::new();
    login(&core, &server).await;

    let sync = core.sync();
    let _ = core.start().await;
    let failed = wait_for_phase(&sync, SyncPhase::Error).await;
    assert!(
        failed.value.error.is_some(),
        "ошибка sync должна попасть в SyncView"
    );

    server.reset().await;
    mount_versions(&server).await;
    mount_sync(&server).await;

    core.retry_sync()
        .await
        .expect("retry_sync должен повторить sync");
    wait_for_phase(&sync, SyncPhase::Prepared).await;

    let recovered = sync.get();
    assert_eq!(recovered.value.phase, SyncPhase::Prepared);
    assert!(recovered.value.error.is_none(), "ошибка должна очиститься");
    assert!(
        recovered.revision > failed.revision,
        "ревизия растёт после восстановления"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn logout_revokes_session_and_stops_sync() {
    let server = matrix_server().await;
    mount_logout_ok(&server).await;

    let core = HarrierCore::new();
    let session = login(&core, &server).await;

    let sync = core.sync();
    core.start().await.expect("start должен запустить sync");
    wait_for_phase(&sync, SyncPhase::Prepared).await;

    core.logout().await.expect("logout должен пройти");

    let logouts = requests_to(&server, LOGOUT_PATH).await;
    assert_eq!(logouts.len(), 1, "logout отправляет один запрос");
    let expected = format!("Bearer {}", session.access_token);
    assert_eq!(
        header(&logouts[0], "authorization"),
        Some(expected.as_str()),
        "logout идёт с токеном сессии"
    );

    wait_for_phase(&sync, SyncPhase::Stopped).await;

    let error = core.start().await.expect_err("после logout сессии нет");
    assert_eq!(error.code, CoreErrorCode::Unauthorized);

    core.logout()
        .await
        .expect("повторный logout не должен паниковать");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn drop_cancels_sync_tasks() {
    let server = matrix_server().await;
    let core = HarrierCore::new();
    login(&core, &server).await;

    let sync = core.sync();
    core.start().await.expect("start должен запустить sync");
    wait_for_phase(&sync, SyncPhase::Prepared).await;

    drop(core);
    tokio::time::sleep(Duration::from_millis(300)).await;
    let before = sync_request_count(&server).await;
    settle().await;
    let after = sync_request_count(&server).await;

    assert!(
        after <= before + 2,
        "после drop задачи sync должны завершиться: {before} → {after}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn shutdown_cancels_sync_tasks() {
    let server = matrix_server().await;
    let core = HarrierCore::new();
    login(&core, &server).await;

    let sync = core.sync();
    core.start().await.expect("start должен запустить sync");
    wait_for_phase(&sync, SyncPhase::Prepared).await;

    core.shutdown();
    tokio::time::sleep(Duration::from_millis(300)).await;
    let before = sync_request_count(&server).await;
    settle().await;
    let after = sync_request_count(&server).await;

    assert!(
        after <= before + 2,
        "shutdown должен отменить задачи sync: {before} → {after}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn subscription_gets_initial_snapshot_and_stops_after_drop() {
    let server = matrix_server().await;
    let core = HarrierCore::new();
    login(&core, &server).await;

    let sync = core.sync();
    let calls = Arc::new(AtomicUsize::new(0));
    let counter = Arc::clone(&calls);

    let subscription = sync.subscribe(move |snapshot| {
        assert_eq!(snapshot.revision, 0, "первым приходит начальный снимок");
        counter.fetch_add(1, Ordering::SeqCst);
    });

    assert_eq!(
        calls.load(Ordering::SeqCst),
        1,
        "подписка сразу даёт снимок"
    );
    drop(subscription);

    core.start().await.expect("start должен запустить sync");
    wait_for_phase(&sync, SyncPhase::Prepared).await;

    assert_eq!(
        calls.load(Ordering::SeqCst),
        1,
        "после drop подписка не вызывает слушателя"
    );
}
