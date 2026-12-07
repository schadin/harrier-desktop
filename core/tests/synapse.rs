//! Тесты интеграции Rust-ядра против локального Synapse.
//!
//! Тесты работают при переменной `HARRIER_SYNAPSE_URL`. В CI workflow
//! запускает сервер, локально его запускает `scripts/synapse`.

use std::time::Duration;

use harrier_core::{HarrierCore, SyncPhase};
use matrix_sdk::ruma::api::client::room::create_room::v3::Request as CreateRoomRequest;
use matrix_sdk::Client;
use serde_json::{json, Value};

/// Параметры тестового Synapse.
struct SynapseConfig {
    url: String,
    user: String,
    password: String,
}

/// Читает параметры сервера из окружения. Без адреса тесты не работают.
fn config() -> Option<SynapseConfig> {
    let url = std::env::var("HARRIER_SYNAPSE_URL").ok()?;

    Some(SynapseConfig {
        url,
        user: std::env::var("HARRIER_SYNAPSE_USER").unwrap_or_else(|_| "harrier".to_owned()),
        password: std::env::var("HARRIER_SYNAPSE_PASSWORD")
            .unwrap_or_else(|_| "harrier-test-password".to_owned()),
    })
}

/// Поднимает клиент Synapse для подготовки комнат.
async fn setup_client(config: &SynapseConfig) -> Client {
    let client = Client::builder()
        .homeserver_url(&config.url)
        .build()
        .await
        .expect("клиент Synapse должен создаться");

    client
        .matrix_auth()
        .login_username(&config.user, &config.password)
        .send()
        .await
        .expect("тестовый пользователь должен войти");

    client
}

/// Отправляет текстовое сообщение и возвращает идентификатор события.
async fn send_text(room: &matrix_sdk::Room, body: &str) -> String {
    room.send_raw(
        "m.room.message",
        json!({ "msgtype": "m.text", "body": body }),
    )
    .await
    .expect("сообщение должно отправиться")
    .response
    .event_id
    .to_string()
}

/// Ждёт выполнения условия.
async fn wait_until(description: &str, mut ready: impl FnMut() -> bool) {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(90);

    loop {
        if ready() {
            return;
        }
        if tokio::time::Instant::now() >= deadline {
            panic!("не дождались: {description}");
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

/// Ждёт фазу sync.
async fn wait_phase(core: &HarrierCore, phase: SyncPhase) {
    let store = core.sync();
    wait_until(&format!("фаза sync {phase:?}"), || {
        store.get().value.phase == phase
    })
    .await;
}

/// Возвращает JSON таймлайна комнаты.
fn timeline_json(core: &HarrierCore, room_id: &str) -> Value {
    serde_json::to_value(core.timeline(room_id).get().value)
        .expect("таймлайн должен сериализоваться")
}

/// Возвращает идентификаторы элементов таймлайна.
fn item_ids(timeline: &Value) -> Vec<String> {
    timeline["items"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item["eventId"].as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

/// Проверяет вход, восстановление сессии, sync и список комнат.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn login_restore_sync_and_room_list() {
    let Some(config) = config() else {
        eprintln!("пропуск: HARRIER_SYNAPSE_URL не задан");
        return;
    };

    let setup = setup_client(&config).await;
    let room = setup
        .create_room(CreateRoomRequest::new())
        .await
        .expect("комната должна создаться");
    send_text(&room, "initial").await;
    let room_id = room.room_id().to_string();

    let core = HarrierCore::new();
    let session = core
        .login_password(
            &config.url,
            &config.user,
            &config.password,
            Some("harrier-test"),
        )
        .await
        .expect("вход должен пройти");

    let restored = HarrierCore::new();
    let view = restored
        .restore(&config.url, &session)
        .await
        .expect("сессия должна восстановиться");
    assert!(view.ready, "сессия должна быть готова");

    restored.start().await.expect("sync должен запуститься");
    wait_phase(&restored, SyncPhase::Prepared).await;
    wait_until(&format!("комната {room_id} в списке"), || {
        restored
            .rooms()
            .get()
            .value
            .iter()
            .any(|summary| summary.room_id == room_id)
    })
    .await;

    restored.stop().await.expect("sync должен остановиться");
    restored.shutdown();
    core.shutdown();
    drop(setup);
}

/// Проверяет живую ленту, пагинацию и событие с шифрованием.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn live_timeline_pagination_and_encrypted_event() {
    let Some(config) = config() else {
        eprintln!("пропуск: HARRIER_SYNAPSE_URL не задан");
        return;
    };

    let setup = setup_client(&config).await;
    let room = setup
        .create_room(CreateRoomRequest::new())
        .await
        .expect("комната должна создаться");
    let room_id = room.room_id().to_string();

    for index in 0..60 {
        send_text(&room, &format!("old {index}")).await;
    }

    let encrypted_room = setup
        .create_room(CreateRoomRequest::new())
        .await
        .expect("шифруемая комната должна создаться");
    encrypted_room
        .send_state_event_raw(
            "m.room.encryption",
            "",
            json!({ "algorithm": "m.megolm.v1.aes-sha2" }),
        )
        .await
        .expect("состояние шифрования должно отправиться");
    let encrypted_id = encrypted_room
        .send_raw(
            "m.room.encrypted",
            json!({ "algorithm": "m.megolm.v1.aes-sha2", "ciphertext": "secret" }),
        )
        .await
        .expect("зашифрованное событие должно отправиться")
        .response
        .event_id
        .to_string();

    let core = HarrierCore::new();
    core.login_password(
        &config.url,
        &config.user,
        &config.password,
        Some("harrier-test"),
    )
    .await
    .expect("вход должен пройти");
    core.start().await.expect("sync должен запуститься");
    wait_phase(&core, SyncPhase::Prepared).await;

    wait_until("начальные события ленты", || {
        timeline_json(&core, &room_id)["items"]
            .as_array()
            .is_none_or(|items| !items.is_empty())
    })
    .await;

    let live_id = send_text(&room, "live").await;
    wait_until("живое сообщение в ленте", || {
        item_ids(&timeline_json(&core, &room_id)).contains(&live_id)
    })
    .await;

    let before = item_ids(&timeline_json(&core, &room_id)).len();
    core.paginate_backward(&room_id, 20)
        .await
        .expect("история должна подгрузиться");
    wait_until(
        "страница истории добавилась",
        || item_ids(&timeline_json(&core, &room_id)).len() > before,
    )
    .await;

    let encrypted_room_id = encrypted_room.room_id().to_string();
    wait_until(
        "зашифрованное событие в ленте",
        || {
            timeline_json(&core, &encrypted_room_id)["items"]
                .as_array()
                .map(|items| {
                    items
                        .iter()
                        .any(|item| item["eventId"].as_str() == Some(encrypted_id.as_str()))
                })
                .unwrap_or(false)
        },
    )
    .await;
    let encrypted = timeline_json(&core, &encrypted_room_id)["items"]
        .as_array()
        .and_then(|items| {
            items
                .iter()
                .find(|item| item["eventId"].as_str() == Some(encrypted_id.as_str()))
                .cloned()
        })
        .expect("зашифрованный элемент должен найтись");
    assert_eq!(
        encrypted["kind"], "encrypted",
        "вид зашифрованного элемента"
    );
    assert!(
        !encrypted.to_string().contains("secret"),
        "зашифрованный элемент не должен раскрывать текст"
    );

    core.stop().await.expect("sync должен остановиться");
    core.shutdown();
    drop(setup);
}
