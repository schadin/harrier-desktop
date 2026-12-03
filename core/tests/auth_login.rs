//! Вход по паролю и токену, восстановление сессии, преобразование ошибок HTTP.

mod support;

use harrier_core::{CoreErrorCode, HarrierCore, LoginResponseView};
use serde_json::json;
use support::{
    body_json, matrix_server, mount_versions, requests_to, start_server, DEVICE_ID, LOGIN_PATH,
    PASSWORD, USER_ID,
};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

async fn mount_login_response(server: &MockServer, status: u16, body: serde_json::Value) {
    Mock::given(method("POST"))
        .and(path(LOGIN_PATH))
        .respond_with(ResponseTemplate::new(status).set_body_json(body))
        .mount(server)
        .await;
}

async fn login_server(status: u16, body: serde_json::Value) -> MockServer {
    let server = start_server().await;
    mount_versions(&server).await;
    mount_login_response(&server, status, body).await;
    server
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn login_password_sends_password_flow() {
    let server = matrix_server().await;
    let core = HarrierCore::new();

    let view = core
        .login_password(
            &server.uri(),
            "alice",
            PASSWORD,
            Some("Harrier test device"),
        )
        .await
        .expect("вход по паролю должен пройти");

    assert_eq!(view.user_id, USER_ID);
    assert_eq!(view.device_id, DEVICE_ID);
    assert_eq!(view.access_token, support::ACCESS_TOKEN);

    let logins = requests_to(&server, LOGIN_PATH).await;
    assert_eq!(logins.len(), 1, "вход отправляет один запрос");

    let body = body_json(&logins[0]);
    assert_eq!(body["type"], "m.login.password");
    assert_eq!(body["identifier"]["type"], "m.id.user");
    assert_eq!(body["identifier"]["user"], "alice");
    assert_eq!(body["password"], PASSWORD);
    assert_eq!(body["initial_device_display_name"], "Harrier test device");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn login_password_omits_empty_device_name() {
    let server = matrix_server().await;
    let core = HarrierCore::new();

    core.login_password(&server.uri(), "alice", PASSWORD, None)
        .await
        .expect("вход без имени устройства должен пройти");

    let logins = requests_to(&server, LOGIN_PATH).await;
    let body = body_json(&logins[0]);
    assert!(
        body.get("initial_device_display_name").is_none(),
        "без имени устройства поле не отправляют: {body}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn login_token_sends_token_flow() {
    let server = matrix_server().await;
    let core = HarrierCore::new();

    let view = core
        .login_token(&server.uri(), "login-token-value", "TOKENDEVICE", USER_ID)
        .await
        .expect("вход по токену должен пройти");

    assert_eq!(view.user_id, USER_ID);
    assert_eq!(view.device_id, DEVICE_ID);
    assert_eq!(view.access_token, support::ACCESS_TOKEN);

    let logins = requests_to(&server, LOGIN_PATH).await;
    assert_eq!(logins.len(), 1, "вход отправляет один запрос");

    let body = body_json(&logins[0]);
    assert_eq!(body["type"], "m.login.token");
    assert_eq!(body["token"], "login-token-value");
    assert_eq!(body["device_id"], "TOKENDEVICE");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn restore_returns_ready_session() {
    let server = start_server().await;
    mount_versions(&server).await;
    let core = HarrierCore::new();
    let session = LoginResponseView {
        access_token: support::ACCESS_TOKEN.to_owned(),
        device_id: DEVICE_ID.to_owned(),
        user_id: USER_ID.to_owned(),
    };

    let view = core
        .restore(&server.uri(), &session)
        .await
        .expect("восстановление сессии должно пройти");

    assert_eq!(view.user_id, USER_ID);
    assert_eq!(view.device_id, DEVICE_ID);
    assert!(view.ready, "после restore сессия готова к работе");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn login_maps_401_to_unauthorized() {
    let server = login_server(
        401,
        json!({ "errcode": "M_FORBIDDEN", "error": "Invalid password" }),
    )
    .await;
    let core = HarrierCore::new();

    let error = core
        .login_password(&server.uri(), "alice", "wrong", None)
        .await
        .expect_err("неверный пароль должен дать ошибку");

    assert_eq!(error.code, CoreErrorCode::Unauthorized);
    assert_eq!(error.http_status, Some(401));
    assert_eq!(error.errcode.as_deref(), Some("M_FORBIDDEN"));
    assert!(!error.retryable, "ошибка авторизации не требует повтора");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn login_maps_429_to_rate_limited() {
    let server = login_server(
        429,
        json!({
            "errcode": "M_LIMIT_EXCEEDED",
            "error": "Too many requests",
            "retry_after_ms": 2500,
        }),
    )
    .await;
    let core = HarrierCore::new();

    let error = core
        .login_password(&server.uri(), "alice", PASSWORD, None)
        .await
        .expect_err("ограничение частоты должно дать ошибку");

    assert_eq!(error.code, CoreErrorCode::RateLimited);
    assert_eq!(error.retry_after_ms, Some(2500));
    assert!(error.retryable, "ограничение частоты допускает повтор");
    assert_eq!(error.http_status, Some(429));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn login_maps_500_to_network() {
    let server = login_server(
        500,
        json!({ "errcode": "M_UNKNOWN", "error": "Internal server error" }),
    )
    .await;
    let core = HarrierCore::new();

    let error = core
        .login_password(&server.uri(), "alice", PASSWORD, None)
        .await
        .expect_err("ответ 5xx должен дать ошибку");

    assert_eq!(error.code, CoreErrorCode::Network);
    assert!(error.retryable, "ошибка 5xx допускает повтор");
}
