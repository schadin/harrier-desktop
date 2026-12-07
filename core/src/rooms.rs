//! Проекция комнат: список, карточка и детали комнаты.
//!
//! Модуль строит view-модели из данных `matrix-sdk` и не выпускает типы SDK
//! за пределы crate.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::StreamExt;
use matrix_sdk::latest_events::LatestEventValue;
use matrix_sdk::ruma::events::room::guest_access::GuestAccess;
use matrix_sdk::ruma::events::space::child::SpaceChildEventContent;
use matrix_sdk::ruma::events::AnySyncTimelineEvent;
use matrix_sdk::ruma::events::{
    False, GlobalAccountDataEvent, GlobalAccountDataEventContent, GlobalAccountDataEventType,
    StaticEventContent,
};
use matrix_sdk::ruma::RoomId;
use matrix_sdk::{Client, Room, RoomMemberships, RoomState};
use matrix_sdk_ui::room_list_service::{filters, RoomListService};
use serde::{Deserialize, Serialize};
use tokio::task::JoinHandle;
use tracing::warn;

use crate::error::{CoreError, CoreErrorCode};
use crate::snapshot::SnapshotStore;
use crate::views::{Membership, NotificationMode, RoomSummaryView, RoomView, UnreadCountView};

/// Размер страницы динамического списка комнат.
const ROOM_LIST_PAGE: usize = 500;
/// Предел числа серверов в `via_servers`.
const MAX_VIA_SERVERS: usize = 3;
/// Пауза перед публикацией пакета изменений комнат.
const PUBLISH_DELAY: Duration = Duration::from_millis(20);

/// Реестр хранилищ деталей комнат.
///
/// Один `roomId` всегда возвращает одно и то же хранилище снимков.
#[derive(Clone)]
pub(crate) struct RoomViews {
    stores: Arc<Mutex<HashMap<String, SnapshotStore<Option<RoomView>>>>>,
    unread: Arc<Mutex<HashMap<String, UnreadCountView>>>,
    push_modes: Arc<Mutex<HashMap<String, NotificationMode>>>,
}

impl RoomViews {
    /// Создаёт пустой реестр.
    pub(crate) fn new() -> Self {
        Self {
            stores: Arc::new(Mutex::new(HashMap::new())),
            unread: Arc::new(Mutex::new(HashMap::new())),
            push_modes: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Возвращает общий набор режимов уведомлений.
    pub(crate) fn push_modes(&self) -> Arc<Mutex<HashMap<String, NotificationMode>>> {
        Arc::clone(&self.push_modes)
    }

    /// Возвращает режим уведомлений комнаты.
    fn notification_mode(&self, room_id: &str) -> NotificationMode {
        self.push_modes
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .get(room_id)
            .copied()
            .unwrap_or(NotificationMode::All)
    }

    /// Возвращает счётчики событий без прочтения.
    ///
    /// SDK сбрасывает счётчики, когда ответ sync их не содержит. Модуль хранит
    /// последние ненулевые значения и отдаёт их до нового ненулевого ответа.
    fn unread(&self, room: &Room) -> Option<UnreadCountView> {
        let counts = room.unread_notification_counts();
        let fresh = UnreadCountView {
            total: counts.notification_count,
            highlight: counts.highlight_count,
        };

        let mut cache = self
            .unread
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        if fresh.total == 0 && fresh.highlight == 0 {
            return cache.get(room.room_id().as_str()).cloned();
        }

        cache.insert(room.room_id().to_string(), fresh.clone());

        Some(fresh)
    }

    /// Забывает прошлые счётчики событий без прочтения и правила уведомлений.
    pub(crate) fn clear(&self) {
        self.unread
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clear();

        self.push_modes
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clear();
    }

    /// Возвращает хранилище деталей комнаты.
    pub(crate) fn store(&self, room_id: &str) -> SnapshotStore<Option<RoomView>> {
        let mut stores = self
            .stores
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        stores
            .entry(room_id.to_owned())
            .or_insert_with(|| SnapshotStore::new(None))
            .clone()
    }

    /// Возвращает идентификаторы комнат, для которых есть хранилище.
    fn room_ids(&self) -> Vec<String> {
        let stores = self
            .stores
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        stores.keys().cloned().collect()
    }

    /// Публикует детали комнаты во всех её хранилищах.
    fn publish(&self, room_id: &str, view: Option<RoomView>) {
        let store = {
            let stores = self
                .stores
                .lock()
                .unwrap_or_else(|error| error.into_inner());

            stores.get(room_id).cloned()
        };

        if let Some(store) = store {
            store.publish(view);
        }
    }

    /// Строит детали комнаты и публикует новый снимок.
    pub(crate) async fn refresh(&self, client: &Client, room_id: &str) -> Result<(), CoreError> {
        let parsed = parse_room_id(room_id)?;
        let room = client.get_room(&parsed).ok_or_else(|| {
            CoreError::new(
                CoreErrorCode::NotFound,
                format!("комната {room_id} не найдена"),
            )
        })?;

        let view = build_view(&room, self).await;
        self.publish(room_id, Some(view));

        Ok(())
    }
}

/// Задача слежения за списком комнат.
pub(crate) struct RoomListWatcher {
    task: Mutex<Option<JoinHandle<()>>>,
}

impl RoomListWatcher {
    /// Создаёт наблюдатель без активной задачи.
    pub(crate) fn new() -> Self {
        Self {
            task: Mutex::new(None),
        }
    }

    /// Проверяет работу задачи.
    pub(crate) fn is_running(&self) -> bool {
        self.lock_task()
            .as_ref()
            .is_some_and(|task| !task.is_finished())
    }

    /// Запускает слежение за списком комнат.
    pub(crate) async fn start(
        &self,
        service: Arc<RoomListService>,
        rooms: SnapshotStore<Vec<RoomSummaryView>>,
        views: RoomViews,
    ) {
        if self.is_running() {
            return;
        }

        self.stop();

        let (ready_sender, ready_receiver) = tokio::sync::oneshot::channel();

        let task = tokio::spawn(async move {
            let client = service.client().clone();
            let Ok(room_list) = service.all_rooms().await else {
                warn!("динамический список комнат недоступен");
                return;
            };

            let (stream, controller) = room_list.entries_with_dynamic_adapters(ROOM_LIST_PAGE);
            controller.set_filter(Box::new(filters::new_filter_all(Vec::new())));

            let mut stream = std::pin::pin!(stream);

            if stream.next().await.is_some() {
                tokio::time::sleep(PUBLISH_DELAY).await;
                publish_snapshot(&client, &rooms, &views).await;
            }

            let _ = ready_sender.send(());

            while stream.next().await.is_some() {
                tokio::time::sleep(PUBLISH_DELAY).await;
                publish_snapshot(&client, &rooms, &views).await;
            }
        });

        *self.lock_task() = Some(task);

        let _ = ready_receiver.await;
    }

    /// Останавливает задачу слежения.
    pub(crate) fn stop(&self) {
        if let Some(task) = self.lock_task().take() {
            task.abort();
        }
    }

    fn lock_task(&self) -> std::sync::MutexGuard<'_, Option<JoinHandle<()>>> {
        self.task.lock().unwrap_or_else(|error| error.into_inner())
    }
}

/// Публикует список комнат и обновляет хранилища деталей, которые уже есть.
pub(crate) async fn publish_snapshot(
    client: &Client,
    rooms: &SnapshotStore<Vec<RoomSummaryView>>,
    views: &RoomViews,
) {
    let mut summaries = Vec::new();

    for room in client.rooms() {
        summaries.push(build_summary(&room, views).await);
    }

    rooms.publish(summaries);

    for room_id in views.room_ids() {
        let view = match parse_room_id(&room_id)
            .ok()
            .and_then(|id| client.get_room(&id))
        {
            Some(room) => Some(build_view(&room, views).await),
            None => None,
        };

        views.publish(&room_id, view);
    }
}

/// Строит карточку комнаты.
pub(crate) async fn build_summary(room: &Room, views: &RoomViews) -> RoomSummaryView {
    let unread = views.unread(room);

    RoomSummaryView {
        room_id: room.room_id().to_string(),
        name: display_name(room).await,
        last_active_timestamp: last_active_timestamp(room),
        membership: membership_of(room.state()),
        is_direct: room.is_direct().await.unwrap_or(false),
        is_space: room.is_space(),
        room_type: room.room_type().map(|kind| kind.as_str().to_owned()),
        unread,
        notification_mode: Some(views.notification_mode(room.room_id().as_str())),
    }
}

/// Строит детали комнаты.
pub(crate) async fn build_view(room: &Room, views: &RoomViews) -> RoomView {
    let summary = build_summary(room, views).await;

    RoomView {
        room_id: summary.room_id,
        name: summary.name,
        last_active_timestamp: summary.last_active_timestamp,
        membership: summary.membership,
        is_direct: summary.is_direct,
        is_space: summary.is_space,
        room_type: summary.room_type,
        unread: summary.unread,
        notification_mode: summary.notification_mode,
        topic: room.topic(),
        encrypted: room.encryption_state().is_encrypted(),
        guest_can_join: Some(matches!(room.guest_access(), GuestAccess::CanJoin)),
        member_count: Some(room.joined_members_count()),
        history_visibility: room.history_visibility().map(|visibility| {
            serde_json::to_value(visibility)
                .ok()
                .and_then(|value| value.as_str().map(str::to_owned))
                .unwrap_or_default()
        }),
        join_rule: Some(
            room.join_rule()
                .map(|rule| rule.as_str().to_owned())
                .unwrap_or_else(|| "invite".to_owned()),
        ),
        join_rule_content: None,
        room_version: room
            .create_content()
            .map(|content| content.room_version.as_str().to_owned()),
        canonical_alias: room.canonical_alias().map(|alias| alias.to_string()),
        dm_user_id: Some(dm_user_id(room).await),
        avatar_mxc: room.avatar_url().map(|url| url.to_string()),
        dm_avatar_mxc: None,
        via_servers: via_servers(room).await,
        space_children: space_children(room).await,
    }
}

/// Возвращает отображаемое имя комнаты.
async fn display_name(room: &Room) -> String {
    match room.display_name().await {
        Ok(name) => name.to_string(),
        Err(error) => {
            warn!(%error, room = %room.room_id(), "не удалось вычислить имя комнаты");
            room.name().unwrap_or_default()
        }
    }
}

/// Минимальная метка времени контракта для комнаты без активности.
const MIN_ACTIVITY_TIMESTAMP: i64 = -9_007_199_254_740_991;

/// Возвращает метку времени последней активности.
///
/// События состояния не считаются активностью: они меняют описание комнаты,
/// но не ленту.
fn last_active_timestamp(room: &Room) -> i64 {
    if room.state() != RoomState::Joined {
        return MIN_ACTIVITY_TIMESTAMP;
    }

    match room.latest_event() {
        LatestEventValue::RemoteInvite { .. } => return MIN_ACTIVITY_TIMESTAMP,
        LatestEventValue::Remote(event) => {
            let is_state = event
                .raw()
                .deserialize()
                .map(|event| matches!(event, AnySyncTimelineEvent::State(_)))
                .unwrap_or(false);
            if is_state {
                return MIN_ACTIVITY_TIMESTAMP;
            }
        }
        _ => {}
    }

    room.latest_event_timestamp()
        .map(|timestamp| i64::try_from(u64::from(timestamp.0)).unwrap_or(i64::MAX))
        .unwrap_or(MIN_ACTIVITY_TIMESTAMP)
}

/// Переводит состояние комнаты в членство контракта.
fn membership_of(state: RoomState) -> Membership {
    match state {
        RoomState::Joined => Membership::Join,
        RoomState::Invited => Membership::Invite,
        RoomState::Left => Membership::Leave,
        RoomState::Banned => Membership::Ban,
        RoomState::Knocked => Membership::Knock,
    }
}

/// Ставит обработчик глобальных правил push.
pub(crate) fn install_push_rules_handler(
    client: &Client,
    modes: Arc<Mutex<HashMap<String, NotificationMode>>>,
) {
    client.add_event_handler(
        move |event: GlobalAccountDataEvent<LenientPushRulesContent>| {
            let modes = Arc::clone(&modes);

            async move {
                let parsed = parse_notification_modes(&event.content.global);

                *modes.lock().unwrap_or_else(|error| error.into_inner()) = parsed;
            }
        },
    );
}

/// Содержимое правил push без строгой проверки полей.
///
/// SDK отбрасывает событие `m.push_rules`, если правило не проходит строгую
/// схему Ruma. Контракт читает только `rule_id` и `actions`, поэтому модуль
/// принимает остальные поля как есть.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct LenientPushRulesContent {
    /// Глобальные правила push.
    #[serde(default)]
    global: serde_json::Value,
}

impl StaticEventContent for LenientPushRulesContent {
    const TYPE: &'static str = "m.push_rules";
    type IsPrefix = False;
}

impl GlobalAccountDataEventContent for LenientPushRulesContent {
    fn event_type(&self) -> GlobalAccountDataEventType {
        GlobalAccountDataEventType::PushRules
    }
}

/// Собирает режимы уведомлений из глобальных правил push.
fn parse_notification_modes(global: &serde_json::Value) -> HashMap<String, NotificationMode> {
    let mut modes = HashMap::new();

    let Some(rules) = global.get("override").and_then(|rules| rules.as_array()) else {
        return modes;
    };

    for rule in rules {
        let Some(rule_id) = rule.get("rule_id").and_then(|value| value.as_str()) else {
            continue;
        };

        let action = rule
            .get("actions")
            .and_then(|actions| actions.as_array())
            .and_then(|actions| actions.first())
            .and_then(|action| action.as_str());

        let mode = match action {
            None | Some("dont_notify") => NotificationMode::Mute,
            Some("notify") => NotificationMode::All,
            Some(_) => NotificationMode::Mentions,
        };

        modes.insert(rule_id.to_owned(), mode);
    }

    modes
}

/// Возвращает собеседника личного диалога.
///
/// Берёт первого участника по идентификатору. Для диалога один-к-одному он
/// единственный. Без других участников возвращает собственный идентификатор.
async fn dm_user_id(room: &Room) -> String {
    let own = room.own_user_id().to_owned();
    let Ok(members) = room.members_no_sync(RoomMemberships::JOIN).await else {
        return own.to_string();
    };

    members
        .into_iter()
        .map(|member| member.user_id().to_owned())
        .filter(|user| user != &own)
        .min_by(|left, right| left.as_str().cmp(right.as_str()))
        .unwrap_or(own)
        .to_string()
}

/// Собирает серверы для входа в комнату.
async fn via_servers(room: &Room) -> Vec<String> {
    let mut servers: Vec<String> = Vec::new();

    // Версии до 12 не хранят отдельный список создателей. Там сервер создателя
    // берётся из power levels, поэтому здесь его не добавляем.
    let creators_supported = room.create_content().is_some_and(|content| {
        !matches!(
            content.room_version.as_str(),
            "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "11"
        )
    });
    if creators_supported {
        if let Some(creator) = room
            .creators()
            .and_then(|creators| creators.into_iter().next())
        {
            servers.push(creator.server_name().to_string());
        }
    }

    let mut population: BTreeMap<String, usize> = BTreeMap::new();

    match room.members_no_sync(RoomMemberships::JOIN).await {
        Ok(members) => {
            for member in members {
                // Свой сервер не нужен как подсказка для входа: пользователь уже в комнате.
                if member.user_id() == room.own_user_id() {
                    continue;
                }
                *population
                    .entry(member.user_id().server_name().to_string())
                    .or_default() += 1;
            }
        }
        Err(error) => {
            warn!(%error, room = %room.room_id(), "не удалось прочитать участников комнаты");
        }
    }

    let mut ranked: Vec<(String, usize)> = population.into_iter().collect();
    ranked.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.0.cmp(&right.0)));

    for (server, _) in ranked {
        if servers.len() >= MAX_VIA_SERVERS {
            break;
        }

        if !servers.iter().any(|known| known == &server) {
            servers.push(server);
        }
    }

    servers.truncate(MAX_VIA_SERVERS);
    servers
}

/// Собирает дочерние комнаты пространства.
async fn space_children(room: &Room) -> Vec<String> {
    let Ok(events) = room
        .get_state_events_static::<SpaceChildEventContent>()
        .await
    else {
        return Vec::new();
    };

    let mut children = Vec::new();

    for event in events {
        let Ok(value) = serde_json::to_value(&event) else {
            continue;
        };

        let has_via = value
            .get("content")
            .and_then(|content| content.get("via"))
            .is_some_and(|via| via.is_array());

        if !has_via {
            continue;
        }

        if let Some(child) = value.get("state_key").and_then(|key| key.as_str()) {
            if !child.is_empty() {
                children.push(child.to_owned());
            }
        }
    }

    children
}

/// Разбирает идентификатор комнаты.
fn parse_room_id(room_id: &str) -> Result<matrix_sdk::ruma::OwnedRoomId, CoreError> {
    RoomId::parse(room_id).map_err(|error| {
        CoreError::new(
            CoreErrorCode::InvalidRequest,
            format!("неверный идентификатор комнаты: {error}"),
        )
    })
}
