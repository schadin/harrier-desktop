//! Discovery, вход, восстановление и выход из сессии.
//!
//! Модуль скрывает `matrix_sdk` и Ruma. Публичные методы ядра отдают только
//! view-модели контракта.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

use matrix_sdk::reqwest::Client as HttpClient;
use matrix_sdk::ruma::UserId;
use matrix_sdk::{
    authentication::matrix::MatrixSession, store::RoomLoadSettings, Client, ClientBuildError,
    SessionMeta, SessionTokens,
};
use tracing::info;

use crate::error::{CoreError, CoreErrorCode};
use crate::json::JsonValue;
use crate::rooms::install_push_rules_handler;
use crate::views::{
    HomeserverInfo, LoginFlowsView, LoginResponseView, NotificationMode, ServerDiscoveryView,
    SessionView,
};

/// Путь discovery well-known.
const WELL_KNOWN_PATH: &str = "/.well-known/matrix/client";
/// Путь проверки версий сервера.
const VERSIONS_PATH: &str = "/_matrix/client/versions";
/// Путь списка способов входа.
const LOGIN_PATH: &str = "/_matrix/client/v3/login";

/// Состояние сессии Matrix внутри ядра.
pub(crate) struct SessionManager {
    /// Клиент SDK текущей сессии.
    client: Mutex<Option<Client>>,
    /// Режимы уведомлений из правил push.
    push_modes: Arc<Mutex<HashMap<String, NotificationMode>>>,
}

impl SessionManager {
    /// Создаёт менеджер без активной сессии.
    pub(crate) fn new(push_modes: Arc<Mutex<HashMap<String, NotificationMode>>>) -> Self {
        Self {
            client: Mutex::new(None),
            push_modes,
        }
    }

    /// Читает discovery сервера.
    ///
    /// Запрашивает `/.well-known/matrix/client` и `/_matrix/client/versions`.
    pub(crate) async fn discover(&self, server: &str) -> Result<ServerDiscoveryView, CoreError> {
        let server = normalize_url(server);
        let http = HttpClient::new();

        let well_known = http
            .get(format!("{server}{WELL_KNOWN_PATH}"))
            .send()
            .await
            .map_err(network_error)?;
        let status = well_known.status().as_u16();

        let base_url = if (200..300).contains(&status) {
            let body = well_known.text().await.map_err(network_error)?;
            let parsed: ServerDiscoveryView = serde_json::from_str(&body)
                .map_err(|error| invalid_response("well-known", &error))?;
            normalize_url(&parsed.homeserver.base_url)
        } else if status == 404 {
            server
        } else {
            let body = well_known.text().await.unwrap_or_default();
            return Err(error_from_response(status, &body));
        };

        let versions = http
            .get(format!("{base_url}{VERSIONS_PATH}"))
            .send()
            .await
            .map_err(network_error)?;
        let status = versions.status().as_u16();
        let body = versions.text().await.map_err(network_error)?;

        if !(200..300).contains(&status) {
            return Err(error_from_response(status, &body));
        }

        serde_json::from_str::<JsonValue>(&body)
            .map_err(|error| invalid_response("versions", &error))?;

        info!(homeserver = %base_url, "discovery finished");

        Ok(ServerDiscoveryView {
            homeserver: HomeserverInfo { base_url },
        })
    }

    /// Возвращает список способов входа сервера.
    pub(crate) async fn login_flows(&self, base_url: &str) -> Result<LoginFlowsView, CoreError> {
        let base_url = normalize_url(base_url);
        let http = HttpClient::new();

        let response = http
            .get(format!("{base_url}{LOGIN_PATH}"))
            .send()
            .await
            .map_err(network_error)?;
        let status = response.status().as_u16();
        let body = response.text().await.map_err(network_error)?;

        if !(200..300).contains(&status) {
            return Err(error_from_response(status, &body));
        }

        serde_json::from_str::<LoginFlowsView>(&body)
            .map_err(|error| invalid_response("login flows", &error))
    }

    /// Выполняет вход по паролю.
    pub(crate) async fn login_password(
        &self,
        base_url: &str,
        user: &str,
        password: &str,
        device_name: Option<&str>,
    ) -> Result<LoginResponseView, CoreError> {
        let client = build_client(&normalize_url(base_url), &self.push_modes).await?;
        let mut builder = client.matrix_auth().login_username(user, password);

        if let Some(name) = device_name.filter(|value| !value.is_empty()) {
            builder = builder.initial_device_display_name(name);
        }

        let response = builder.send().await.map_err(CoreError::from)?;
        let view = LoginResponseView {
            access_token: response.access_token,
            device_id: response.device_id.to_string(),
            user_id: response.user_id.to_string(),
        };

        self.store_client(client);
        info!(user = %view.user_id, device = %view.device_id, "password login finished");

        Ok(view)
    }

    /// Выполняет вход по токену.
    pub(crate) async fn login_token(
        &self,
        base_url: &str,
        token: &str,
        device_id: &str,
        _user_id: &str,
    ) -> Result<LoginResponseView, CoreError> {
        let client = build_client(&normalize_url(base_url), &self.push_modes).await?;
        let response = client
            .matrix_auth()
            .login_token(token)
            .device_id(device_id)
            .send()
            .await
            .map_err(CoreError::from)?;

        let view = LoginResponseView {
            access_token: response.access_token,
            device_id: response.device_id.to_string(),
            user_id: response.user_id.to_string(),
        };

        self.store_client(client);
        info!(user = %view.user_id, device = %view.device_id, "token login finished");

        Ok(view)
    }

    /// Восстанавливает сессию из DTO.
    ///
    /// Вызывает `matrix_auth().restore_session` и не читает JS-хранилища.
    pub(crate) async fn restore(
        &self,
        base_url: &str,
        session: &LoginResponseView,
    ) -> Result<SessionView, CoreError> {
        let base_url = normalize_url(base_url);
        let user_id = UserId::parse(session.user_id.as_str()).map_err(|error| {
            CoreError::new(
                CoreErrorCode::InvalidRequest,
                format!("неверный идентификатор пользователя: {error}"),
            )
        })?;

        let matrix_session = MatrixSession {
            meta: SessionMeta {
                user_id: user_id.to_owned(),
                device_id: session.device_id.as_str().into(),
            },
            tokens: SessionTokens {
                access_token: session.access_token.clone(),
                refresh_token: None,
            },
        };

        let client = build_client(&base_url, &self.push_modes).await?;
        client
            .matrix_auth()
            .restore_session(matrix_session, RoomLoadSettings::default())
            .await
            .map_err(CoreError::from)?;

        self.store_client(client);
        info!(user = %session.user_id, device = %session.device_id, "session restored");

        Ok(SessionView {
            user_id: session.user_id.clone(),
            device_id: session.device_id.clone(),
            ready: true,
        })
    }

    /// Завершает сессию на сервере и очищает клиент.
    pub(crate) async fn logout(&self) -> Result<(), CoreError> {
        let Some(client) = self.take_client() else {
            return Ok(());
        };

        match client.matrix_auth().logout().await {
            Ok(_) => {
                info!("session ended");
                Ok(())
            }
            Err(error) => Err(CoreError::from(error)),
        }
    }

    /// Возвращает текущий клиент SDK.
    pub(crate) fn client(&self) -> Option<Client> {
        self.lock_client().clone()
    }

    /// Проверяет наличие активной сессии.
    #[allow(dead_code)]
    pub(crate) fn is_ready(&self) -> bool {
        self.lock_client().is_some()
    }

    fn lock_client(&self) -> MutexGuard<'_, Option<Client>> {
        self.client
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }

    fn store_client(&self, client: Client) {
        *self.lock_client() = Some(client);
    }

    fn take_client(&self) -> Option<Client> {
        self.lock_client().take()
    }
}

/// Создаёт клиент SDK для базового адреса.
async fn build_client(
    base_url: &str,
    push_modes: &Arc<Mutex<HashMap<String, NotificationMode>>>,
) -> Result<Client, CoreError> {
    let client = Client::builder()
        .homeserver_url(base_url)
        .build()
        .await
        .map_err(|error| {
            let message = error.to_string();

            match error {
                ClientBuildError::Url(_)
                | ClientBuildError::InvalidServerName
                | ClientBuildError::MissingHomeserver => {
                    CoreError::new(CoreErrorCode::InvalidRequest, message)
                }
                _ => CoreError::new(CoreErrorCode::Network, message),
            }
        })?;

    install_push_rules_handler(&client, Arc::clone(push_modes));

    Ok(client)
}

/// Убирает пробелы и косые черты в конце адреса.
fn normalize_url(url: &str) -> String {
    url.trim().trim_end_matches('/').to_owned()
}

/// Создаёт ошибку сети.
fn network_error(error: impl std::fmt::Display) -> CoreError {
    CoreError::new(
        CoreErrorCode::Network,
        format!("ошибка сети при запросе: {error}"),
    )
}

/// Создаёт ошибку формата ответа.
fn invalid_response(what: &str, error: &impl std::fmt::Display) -> CoreError {
    CoreError::new(
        CoreErrorCode::InvalidRequest,
        format!("ответ {what} имеет неверный формат: {error}"),
    )
}

/// Преобразует ошибочный ответ сервера в `CoreError`.
fn error_from_response(status: u16, body: &str) -> CoreError {
    let mut error =
        CoreError::from_http_status(status, format!("сервер вернул HTTP-статус {status}"));

    if let Ok(JsonValue::Object(object)) = serde_json::from_str::<JsonValue>(body) {
        if let Some(JsonValue::String(message)) = object.get("error") {
            error.message = message.clone();
        }
        if let Some(JsonValue::String(errcode)) = object.get("errcode") {
            error.errcode = Some(errcode.clone());
        }
        if let Some(JsonValue::Number(value)) = object.get("retry_after_ms") {
            error.retry_after_ms = value.as_u64();
        }
    }

    error
}
