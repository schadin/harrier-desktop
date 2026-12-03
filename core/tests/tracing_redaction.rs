//! Защита секретов в tracing.

mod support;

use std::sync::{Arc, Mutex};

use harrier_core::{HarrierCore, LoginResponseView};
use support::{
    login, matrix_server, mount_versions, start_server, ACCESS_TOKEN, DEVICE_ID, PASSWORD, USER_ID,
};
use tracing::field::{Field, Visit};
use tracing::span::Attributes;
use tracing::{Event, Subscriber};
use tracing_subscriber::layer::{Context, Layer, SubscriberExt};
use tracing_subscriber::registry::LookupSpan;
use tracing_subscriber::Registry;

/// Записи tracing из перехвата.
#[derive(Clone, Default)]
struct Records {
    lines: Arc<Mutex<Vec<String>>>,
}

impl Records {
    fn push(&self, line: String) {
        self.lines
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .push(line);
    }

    fn is_empty(&self) -> bool {
        self.lines
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .is_empty()
    }

    fn text(&self) -> String {
        self.lines
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .join("\n")
    }
}

/// Собирает поля записи в строку.
struct FieldText(String);

impl Visit for FieldText {
    fn record_str(&mut self, field: &Field, value: &str) {
        self.0.push_str(field.name());
        self.0.push('=');
        self.0.push_str(value);
        self.0.push(' ');
    }

    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        self.0.push_str(field.name());
        self.0.push('=');
        self.0.push_str(&format!("{value:?}"));
        self.0.push(' ');
    }
}

struct Capture(Records);

impl<S> Layer<S> for Capture
where
    S: Subscriber + for<'lookup> LookupSpan<'lookup>,
{
    fn on_event(&self, event: &Event<'_>, _context: Context<'_, S>) {
        let mut text = FieldText(String::from("event "));
        event.record(&mut text);
        self.0.push(text.0);
    }

    fn on_new_span(
        &self,
        attributes: &Attributes<'_>,
        _id: &tracing::span::Id,
        _context: Context<'_, S>,
    ) {
        let mut text = FieldText(String::from("span "));
        attributes.record(&mut text);
        self.0.push(text.0);
    }
}

#[tokio::test]
async fn login_does_not_leak_secrets_into_logs() {
    let server = matrix_server().await;
    let records = Records::default();
    let subscriber = Registry::default().with(Capture(records.clone()));
    let _guard = tracing::subscriber::set_default(subscriber);

    let core = HarrierCore::new();
    login(&core, &server).await;

    assert!(
        !records.is_empty(),
        "перехват записей tracing должен работать"
    );

    let text = records.text();
    assert!(
        !text.contains(ACCESS_TOKEN),
        "записи не содержат access token:\n{text}"
    );
    assert!(
        !text.contains(PASSWORD),
        "записи не содержат пароль:\n{text}"
    );
    assert!(
        !text.contains("correct-horse-battery"),
        "записи не содержат часть пароля:\n{text}"
    );
}

#[tokio::test]
async fn restore_does_not_leak_session_dto_into_logs() {
    let server = start_server().await;
    mount_versions(&server).await;
    let records = Records::default();
    let subscriber = Registry::default().with(Capture(records.clone()));
    let _guard = tracing::subscriber::set_default(subscriber);

    let session = LoginResponseView {
        access_token: "syt_restore_secret_token".to_owned(),
        device_id: DEVICE_ID.to_owned(),
        user_id: USER_ID.to_owned(),
    };

    let core = HarrierCore::new();
    core.restore(&server.uri(), &session)
        .await
        .expect("восстановление сессии должно пройти");

    let text = records.text();
    let serialized = serde_json::to_string(&session).expect("LoginResponseView сериализуется");

    assert!(
        !text.contains("syt_restore_secret_token"),
        "записи не содержат access token:\n{text}"
    );
    assert!(
        !text.contains(&serialized),
        "записи не содержат JSON сессии:\n{text}"
    );
}
