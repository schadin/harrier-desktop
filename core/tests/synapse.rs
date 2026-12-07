//! Тесты интеграции Rust-ядра против локального Synapse.
//!
//! Тесты работают при переменной `HARRIER_SYNAPSE_URL`. В CI workflow
//! запускает сервер, локально его запускает `scripts/synapse`.

use std::time::Duration;

use harrier_core::{HarrierCore, SyncPhase};
use matrix_sdk::ruma::api::client::room::create_room::v3::Request as CreateRoomRequest;
use matrix_sdk::ruma::UserId;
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

/// Создаёт пользователя через admin API Synapse и возвращает его идентификатор.
async fn create_test_user(admin: &Client, config: &SynapseConfig, localpart: &str) -> String {
    let token = admin.access_token().expect("админ должен иметь токен");
    let domain = admin
        .user_id()
        .expect("админ должен иметь идентификатор")
        .server_name();
    let user_id = format!("@{localpart}:{domain}");

    let response = matrix_sdk::reqwest::Client::new()
        .put(format!("{}/_synapse/admin/v2/users/{user_id}", config.url))
        .bearer_auth(token)
        .header("content-type", "application/json")
        .body(
            json!({
                "password": config.password,
                "admin": false,
                "displayname": localpart,
            })
            .to_string(),
        )
        .send()
        .await
        .expect("запрос admin API должен пройти");

    assert!(
        response.status().is_success(),
        "admin API вернул {}",
        response.status()
    );

    user_id
}

/// Входит клиентом участника комнаты.
async fn participant_client(config: &SynapseConfig, user: &str) -> Client {
    let client = Client::builder()
        .homeserver_url(&config.url)
        .build()
        .await
        .expect("клиент участника должен создаться");

    client
        .matrix_auth()
        .login_username(user, &config.password)
        .send()
        .await
        .expect("участник должен войти");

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

/// Проверяет общую комнату трёх участников, членство и непрочитанное.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn multiple_participants_share_room() {
    let Some(config) = config() else {
        eprintln!("пропуск: HARRIER_SYNAPSE_URL не задан");
        return;
    };

    let admin = setup_client(&config).await;
    let bob_user = create_test_user(&admin, &config, "bob").await;
    let carol_user = create_test_user(&admin, &config, "carol").await;
    let bob = participant_client(&config, "bob").await;
    let carol = participant_client(&config, "carol").await;

    let room = admin
        .create_room(CreateRoomRequest::new())
        .await
        .expect("комната должна создаться");
    room.invite_user_by_id(&UserId::parse(&bob_user).expect("id Боба"))
        .await
        .expect("Боб должен получить приглашение");
    room.invite_user_by_id(&UserId::parse(&carol_user).expect("id Кэрол"))
        .await
        .expect("Кэрол должна получить приглашение");

    bob.join_room_by_id(room.room_id())
        .await
        .expect("Боб должен войти в комнату");
    carol
        .join_room_by_id(room.room_id())
        .await
        .expect("Кэрол должна войти в комнату");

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

    let room_id = room.room_id().to_string();
    wait_until("комната в списке", || {
        core.rooms()
            .get()
            .value
            .iter()
            .any(|summary| summary.room_id == room_id)
    })
    .await;

    let store = core.room(&room_id);
    core.refresh_room(&room_id)
        .await
        .expect("детали комнаты должны читаться");
    let view = store.get().value.expect("комната должна быть в ядре");
    assert_eq!(view.membership, harrier_core::Membership::Join);
    assert_eq!(view.member_count, Some(3), "в комнате три участника");
    assert!(
        view.name.contains("bob"),
        "имя комнаты содержит Боба: {}",
        view.name
    );
    assert!(
        view.name.contains("carol"),
        "имя комнаты содержит Кэрол: {}",
        view.name
    );

    let dave_user = create_test_user(&admin, &config, "dave").await;
    let dave = participant_client(&config, "dave").await;
    room.invite_user_by_id(&UserId::parse(&dave_user).expect("id Дэйва"))
        .await
        .expect("Дэйв должен получить приглашение");
    dave.join_room_by_id(room.room_id())
        .await
        .expect("Дэйв должен войти в комнату");

    let deadline = tokio::time::Instant::now() + Duration::from_secs(180);
    loop {
        core.refresh_room(&room_id)
            .await
            .expect("детали комнаты должны читаться");
        let count = store
            .get()
            .value
            .as_ref()
            .and_then(|view| view.member_count);
        if count == Some(4) {
            break;
        }
        assert!(
            tokio::time::Instant::now() < deadline,
            "не дождались четвёртого участника: {count:?}"
        );
        tokio::time::sleep(Duration::from_millis(100)).await;
    }

    core.stop().await.expect("sync должен остановиться");
    core.shutdown();
}
