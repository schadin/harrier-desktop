//! Discovery, вход, восстановление и выход из сессии.
//!
//! Модуль скрывает `matrix_sdk` и Ruma. Публичные методы ядра отдают только
//! view-модели контракта.

#![allow(unused_variables)]

use crate::error::CoreError;
use crate::views::{LoginFlowsView, LoginResponseView, ServerDiscoveryView, SessionView};

/// Состояние сессии Matrix внутри ядра.
pub(crate) struct SessionManager {
    /// Клиент SDK добавит реализация P3.
    _private: (),
}

impl SessionManager {
    /// Создаёт менеджер без активной сессии.
    pub(crate) fn new() -> Self {
        Self { _private: () }
    }

    /// Читает discovery сервера.
    ///
    /// Запрашивает `/.well-known/matrix/client` и `/_matrix/client/versions`.
    pub(crate) async fn discover(&self, server: &str) -> Result<ServerDiscoveryView, CoreError> {
        todo!("P3: discovery через /.well-known/matrix/client и /_matrix/client/versions")
    }

    /// Возвращает список способов входа сервера.
    pub(crate) async fn login_flows(&self, base_url: &str) -> Result<LoginFlowsView, CoreError> {
        todo!("P3: найдите способ входа через /_matrix/client/v3/login")
    }

    /// Выполняет вход по паролю.
    pub(crate) async fn login_password(
        &self,
        base_url: &str,
        user: &str,
        password: &str,
        device_name: Option<&str>,
    ) -> Result<LoginResponseView, CoreError> {
        todo!("P3: вход m.login.password и преобразование ответа в LoginResponseView")
    }

    /// Выполняет вход по токену.
    pub(crate) async fn login_token(
        &self,
        base_url: &str,
        token: &str,
        device_id: &str,
        user_id: &str,
    ) -> Result<LoginResponseView, CoreError> {
        todo!("P3: вход m.login.token и преобразование ответа в LoginResponseView")
    }

    /// Восстанавливает сессию из DTO.
    ///
    /// Вызывает `matrix_auth().restore_session` и не читает JS-хранилища.
    pub(crate) async fn restore(
        &self,
        base_url: &str,
        session: &LoginResponseView,
    ) -> Result<SessionView, CoreError> {
        todo!("P3: восстановление через matrix_auth().restore_session")
    }

    /// Завершает сессию на сервере и очищает клиент.
    pub(crate) async fn logout(&self) -> Result<(), CoreError> {
        todo!("P3: отзыв сессии и очистка клиента")
    }

    /// Проверяет наличие активной сессии.
    #[allow(dead_code)]
    pub(crate) fn is_ready(&self) -> bool {
        false
    }
}
