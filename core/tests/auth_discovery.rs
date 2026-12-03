//! Discovery сервера и список способов входа.

mod support;

use harrier_core::{CoreErrorCode, HarrierCore};
use serde_json::json;
use support::{mount_versions, requests_to, start_server, unused_base_url, VERSIONS_PATH};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

async fn mount_well_known(server: &MockServer, body: serde_json::Value) {
    Mock::given(method("GET"))
        .and(path("/.well-known/matrix/client"))
        .respond_with(ResponseTemplate::new(200).set_body_json(body))
        .mount(server)
        .await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn discovery_returns_homeserver_from_well_known() {
    let server = start_server().await;
    let base_url = server.uri();
    mount_well_known(
        &server,
        json!({ "m.homeserver": { "base_url": base_url.clone() } }),
    )
    .await;
    mount_versions(&server).await;

    let core = HarrierCore::new();
    let view = core
        .discover(&base_url)
        .await
        .expect("discovery должен пройти для рабочего сервера");

    assert_eq!(view.homeserver.base_url, base_url);

    let versions = requests_to(&server, VERSIONS_PATH).await;
    assert!(
        !versions.is_empty(),
        "discovery должен запросить {VERSIONS_PATH}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn discovery_without_well_known_uses_base_url() {
    let server = start_server().await;
    let base_url = server.uri();
    Mock::given(method("GET"))
        .and(path("/.well-known/matrix/client"))
        .respond_with(ResponseTemplate::new(404).set_body_json(json!({
            "errcode": "M_NOT_FOUND",
            "error": "not found",
        })))
        .mount(&server)
        .await;
    mount_versions(&server).await;

    let core = HarrierCore::new();
    let view = core
        .discover(&base_url)
        .await
        .expect("без well-known discovery берёт базовый адрес");

    assert_eq!(view.homeserver.base_url, base_url);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn discovery_maps_network_error() {
    let base_url = unused_base_url();

    let core = HarrierCore::new();
    let error = core
        .discover(&base_url)
        .await
        .expect_err("недоступный сервер должен дать ошибку");

    assert_eq!(error.code, CoreErrorCode::Network);
    assert!(error.retryable, "сетевая ошибка допускает повтор");
    assert!(!error.message.is_empty(), "ошибка должна иметь текст");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn discovery_rejects_malformed_well_known() {
    let server = start_server().await;
    let base_url = server.uri();
    Mock::given(method("GET"))
        .and(path("/.well-known/matrix/client"))
        .respond_with(
            ResponseTemplate::new(200).set_body_raw("{\"m.homeserver\": ", "application/json"),
        )
        .mount(&server)
        .await;
    mount_versions(&server).await;

    let core = HarrierCore::new();
    let error = core
        .discover(&base_url)
        .await
        .expect_err("битый JSON не должен разбираться");

    assert_eq!(error.code, CoreErrorCode::InvalidRequest);
    assert!(!error.retryable, "ошибка формата не требует повтора");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn login_flows_lists_server_flows() {
    let server = start_server().await;
    Mock::given(method("GET"))
        .and(path("/_matrix/client/v3/login"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "flows": [
                { "type": "m.login.password" },
                {
                    "type": "m.login.sso",
                    "identity_providers": [
                        {
                            "id": "oidc",
                            "name": "OIDC",
                            "icon": "mxc://example.org/icon",
                            "brand": "oidc",
                        }
                    ],
                },
                { "type": "m.login.token" },
            ],
        })))
        .mount(&server)
        .await;

    let core = HarrierCore::new();
    let view = core
        .login_flows(&server.uri())
        .await
        .expect("список способов входа должен читаться");

    assert_eq!(view.flows.len(), 3);
    assert_eq!(view.flows[0].flow_type, "m.login.password");
    assert_eq!(view.flows[1].flow_type, "m.login.sso");
    assert_eq!(view.flows[2].flow_type, "m.login.token");

    let providers = view.flows[1]
        .identity_providers
        .as_ref()
        .expect("у SSO должны быть провайдеры");
    assert_eq!(providers.len(), 1);
    assert_eq!(providers[0].id.as_deref(), Some("oidc"));
    assert_eq!(providers[0].name.as_deref(), Some("OIDC"));
    assert_eq!(providers[0].icon.as_deref(), Some("mxc://example.org/icon"));
    assert_eq!(providers[0].brand.as_deref(), Some("oidc"));

    let requests = requests_to(&server, "/_matrix/client/v3/login").await;
    assert_eq!(requests.len(), 1, "список способов входа читают один раз");
}
