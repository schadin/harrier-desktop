//! Таймлайн комнаты: хранилища снимков, проекция и история.
//!
//! Модуль строит `TimelineView` из `matrix_sdk_ui::Timeline` и не выпускает
//! типы SDK за пределы crate. Один `roomId` получает одно хранилище, один
//! timeline и один набор слушателей.

use std::collections::{BTreeSet, HashMap};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::StreamExt;
use matrix_sdk::ruma::events::receipt::{ReceiptThread, ReceiptType};
use matrix_sdk::ruma::events::{AnyMessageLikeEventContent, AnySyncTimelineEvent};
use matrix_sdk::ruma::room_version_rules::RoomVersionRules;
use matrix_sdk::ruma::EventId;
use matrix_sdk::{Client, Room};
use matrix_sdk_ui::timeline::{
    default_event_filter, EventSendState, EventTimelineItem, MsgLikeKind, TimelineBuilder,
    TimelineFocus, TimelineItemContent,
};
use matrix_sdk_ui::Timeline;
use serde_json::Value;
use tokio::task::JoinHandle;
use tokio::time::Instant;
use tracing::warn;

use crate::error::{CoreError, CoreErrorCode};
use crate::json::JsonObject;
use crate::snapshot::SnapshotStore;
use crate::views::{
    MessageAttachmentKind, MessageAttachmentView, MessageContentView, ReactionCountView,
    SendStatus, TimelineItem, TimelineRelationView, TimelineView,
};

/// Предел ожидания готовности timeline при истории.
const READY_TIMEOUT: Duration = Duration::from_secs(10);
/// Шаг проверки готовности timeline.
const READY_POLL: Duration = Duration::from_millis(5);

/// Реестр хранилищ таймлайнов.
///
/// Один `roomId` всегда возвращает одно и то же хранилище снимков.
#[derive(Clone)]
pub(crate) struct Timelines {
    entries: Arc<Mutex<HashMap<String, Arc<TimelineEntry>>>>,
}

impl Timelines {
    /// Создаёт пустой реестр.
    pub(crate) fn new() -> Self {
        Self {
            entries: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Возвращает общее хранилище таймлайна комнаты.
    ///
    /// Первый вызов запускает построение `Timeline` и слушателей. Повторный
    /// вызов возвращает готовое хранилище.
    pub(crate) fn store(
        &self,
        room_id: &str,
        client: Option<Client>,
    ) -> SnapshotStore<TimelineView> {
        let entry = self.entry(room_id);
        entry.start(client);

        entry.store.clone()
    }

    /// Подгружает историю назад.
    pub(crate) async fn paginate_backward(
        &self,
        room_id: &str,
        limit: u32,
        client: Option<Client>,
    ) -> Result<(), CoreError> {
        let entry = self.entry(room_id);
        entry.start(client.clone());

        // Предел вложенности типов теста требует упаковать future истории.
        Box::pin(entry.paginate(limit, client)).await
    }

    /// Освобождает хранилище и задачи таймлайна комнаты.
    pub(crate) fn release(&self, room_id: &str) {
        let entry = self
            .entries
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(room_id);

        if let Some(entry) = entry {
            entry.abort();
        }
    }

    /// Освобождает все хранилища и задачи таймлайнов.
    pub(crate) fn shutdown(&self) {
        let entries: Vec<Arc<TimelineEntry>> = {
            let mut entries = self
                .entries
                .lock()
                .unwrap_or_else(|error| error.into_inner());

            entries.drain().map(|(_, entry)| entry).collect()
        };

        for entry in entries {
            entry.abort();
        }
    }

    /// Возвращает запись комнаты без запуска задач.
    fn entry(&self, room_id: &str) -> Arc<TimelineEntry> {
        let mut entries = self
            .entries
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        Arc::clone(
            entries
                .entry(room_id.to_owned())
                .or_insert_with(|| Arc::new(TimelineEntry::new(room_id))),
        )
    }
}

/// Состояние построения и задачи таймлайна комнаты.
#[derive(Default)]
struct EntryStatus {
    /// Построение уже началось.
    started: bool,
    /// Построение завершилось ошибкой.
    failed: bool,
    /// Задача слушателей таймлайна.
    task: Option<JoinHandle<()>>,
    /// Готовый timeline SDK.
    timeline: Option<Arc<Timeline>>,
}

/// Состояние публикации снимков.
struct Published {
    /// Прошлый снимок.
    last: Option<TimelineView>,
    /// Сервер сообщил о наличии истории.
    has_backward_history: bool,
    /// Старые элементы в порядке от старых к новым.
    history: Vec<TimelineItem>,
    /// Токен следующего запроса истории.
    history_token: Option<String>,
    /// Идёт загрузка пакета истории.
    paginating: bool,
}

/// Хранилище и задачи таймлайна одной комнаты.
struct TimelineEntry {
    /// Идентификатор комнаты.
    room_id: String,
    /// Хранилище снимков комнаты.
    store: SnapshotStore<TimelineView>,
    /// Состояние построения.
    status: Mutex<EntryStatus>,
    /// Публикация снимков и пакет истории.
    published: tokio::sync::Mutex<Published>,
}

impl TimelineEntry {
    /// Создаёт запись с пустым снимком.
    fn new(room_id: &str) -> Self {
        Self {
            room_id: room_id.to_owned(),
            store: SnapshotStore::new(initial_view(room_id)),
            status: Mutex::new(EntryStatus::default()),
            published: tokio::sync::Mutex::new(Published {
                last: None,
                has_backward_history: false,
                history: Vec::new(),
                history_token: None,
                paginating: false,
            }),
        }
    }

    /// Запускает построение timeline один раз.
    fn start(self: &Arc<Self>, client: Option<Client>) {
        let mut status = self
            .status
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        if status.started {
            return;
        }

        status.started = true;

        let Some(client) = client else {
            status.failed = true;
            return;
        };

        let Ok(handle) = tokio::runtime::Handle::try_current() else {
            status.failed = true;
            return;
        };

        let entry = Arc::clone(self);

        status.task = Some(handle.spawn(async move {
            entry.run(client).await;
        }));
    }

    /// Строит timeline и обслуживает обновления.
    async fn run(self: Arc<Self>, client: Client) {
        let Ok(room_id) = matrix_sdk::ruma::RoomId::parse(self.room_id()) else {
            warn!(room = %self.room_id, "неверный идентификатор комнаты таймлайна");
            self.mark_failed();
            return;
        };

        let Some(room) = client.get_room(&room_id) else {
            warn!(room = %self.room_id, "комната таймлайна не найдена");
            self.mark_failed();
            return;
        };

        let timeline = match TimelineBuilder::new(&room)
            .with_focus(TimelineFocus::Live {
                hide_threaded_events: false,
            })
            .event_filter(visible_event)
            .build()
            .await
        {
            Ok(timeline) => Arc::new(timeline),
            Err(error) => {
                warn!(room = %self.room_id, %error, "не удалось построить таймлайн");
                self.mark_failed();
                return;
            }
        };

        let history_token = resolve_history_token(&room).await;
        let has_backward_history = history_token.is_some();

        {
            let mut status = self
                .status
                .lock()
                .unwrap_or_else(|error| error.into_inner());

            status.timeline = Some(Arc::clone(&timeline));
        }

        {
            let mut published = self.published.lock().await;
            published.has_backward_history = has_backward_history;
            published.history_token = history_token;
        }

        let (_, stream) = timeline.subscribe().await;
        let mut updates = std::pin::pin!(stream);

        self.publish_if_changed(&timeline, &room).await;

        while updates.next().await.is_some() {
            self.publish_if_changed(&timeline, &room).await;
        }
    }

    /// Подгружает историю назад и публикует итоговый снимок один раз.
    async fn paginate(&self, limit: u32, client: Option<Client>) -> Result<(), CoreError> {
        let client = client.ok_or_else(|| {
            CoreError::new(CoreErrorCode::Unauthorized, "сессия не восстановлена")
        })?;

        let timeline = self.wait_ready().await?;
        let room = timeline.room().clone();

        let mut published = self.published.lock().await;

        if !published.has_backward_history {
            return Ok(());
        }

        let token = match published.history_token.clone() {
            Some(token) => token,
            None => match Box::pin(resolve_history_token(&room)).await {
                Some(token) => token,
                None => {
                    published.has_backward_history = false;
                    return Ok(());
                }
            },
        };

        published.paginating = true;

        let chunk = match Box::pin(fetch_history(&client, self.room_id(), &token, limit)).await {
            Ok(chunk) => chunk,
            Err(error) => {
                published.paginating = false;
                return Err(error);
            }
        };

        let end = chunk.end;
        let mut history = project_history(self.room_id(), &chunk.events);
        let known: BTreeSet<String> = published
            .history
            .iter()
            .map(|item| event_id_of(item).to_owned())
            .collect();

        history.retain(|item| !known.contains(event_id_of(item)));
        history.append(&mut published.history);

        published.history = history;
        published.history_token = end.clone();
        published.has_backward_history = end.as_deref().is_some_and(|value| value != token);
        published.paginating = false;

        let view = Box::pin(project(
            &room,
            self.room_id(),
            &timeline,
            &published.history,
            published.has_backward_history,
        ))
        .await;

        published.last = Some(view.clone());

        self.store.publish(view);

        Ok(())
    }

    /// Публикует снимок, когда элементы изменились.
    async fn publish_if_changed(&self, timeline: &Timeline, room: &Room) {
        let mut published = self.published.lock().await;

        if published.paginating {
            return;
        }

        let view = Box::pin(project(
            room,
            self.room_id(),
            timeline,
            &published.history,
            published.has_backward_history,
        ))
        .await;

        if published.last.as_ref() == Some(&view) {
            return;
        }

        published.last = Some(view.clone());

        self.store.publish(view);
    }

    /// Ждёт готовности timeline.
    async fn wait_ready(&self) -> Result<Arc<Timeline>, CoreError> {
        let deadline = Instant::now() + READY_TIMEOUT;

        loop {
            {
                let status = self
                    .status
                    .lock()
                    .unwrap_or_else(|error| error.into_inner());

                if status.failed {
                    return Err(CoreError::new(
                        CoreErrorCode::Unsupported,
                        "таймлайн комнаты не построен",
                    ));
                }

                if let Some(timeline) = &status.timeline {
                    return Ok(Arc::clone(timeline));
                }
            }

            if Instant::now() >= deadline {
                return Err(CoreError::new(
                    CoreErrorCode::Network,
                    "таймлайн комнаты не готов",
                ));
            }

            tokio::time::sleep(READY_POLL).await;
        }
    }

    /// Помечает построение неуспешным.
    fn mark_failed(&self) {
        self.status
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .failed = true;
    }

    /// Отменяет задачу и освобождает timeline.
    fn abort(&self) {
        let mut status = self
            .status
            .lock()
            .unwrap_or_else(|error| error.into_inner());

        if let Some(task) = status.task.take() {
            task.abort();
        }

        status.timeline = None;
    }

    /// Возвращает идентификатор комнаты.
    fn room_id(&self) -> &str {
        &self.room_id
    }
}

/// Начальный снимок таймлайна без событий.
fn initial_view(room_id: &str) -> TimelineView {
    TimelineView {
        room_id: room_id.to_owned(),
        items: Vec::new(),
        has_backward_history: false,
        read_up_to: None,
        unread_start_index: None,
        focused_event_id: None,
    }
}

/// Событие таймлайна после первичного разбора.
struct ParsedEvent {
    event_id: String,
    sender: String,
    timestamp: i64,
    event_type: String,
    content: Value,
    prev_content: Option<Value>,
    state_key: Option<String>,
    relation: Option<TimelineRelationView>,
    reply_to: Option<String>,
    thread_root: Option<String>,
    reactions: Option<Vec<ReactionCountView>>,
    status: SendStatus,
    local_id: Option<String>,
    edited: bool,
    edit_event_id: Option<String>,
    redaction_event_id: Option<String>,
    redaction_reason: Option<String>,
    kind: EventKind,
}

/// Вид элемента после первичного разбора.
#[derive(Clone, Copy, PartialEq, Eq)]
enum EventKind {
    /// Обычное сообщение.
    Message,
    /// Стикер.
    Sticker,
    /// Событие состояния.
    State,
    /// Событие без расшифровки.
    Encrypted,
    /// Событие после удаления.
    Redacted,
    /// Неподдерживаемое событие.
    Unsupported,
}

/// Правка сообщения, которую SDK не применил.
struct Edit {
    event_id: String,
    content: Value,
    timestamp: i64,
}

/// Отбирает события для ленты.
///
/// Стандартный отбор SDK скрывает события неизвестных типов. Лента показывает
/// их как неподдерживаемые элементы.
fn visible_event(event: &AnySyncTimelineEvent, rules: &RoomVersionRules) -> bool {
    if default_event_filter(event, rules) {
        return true;
    }

    matches!(
        event,
        AnySyncTimelineEvent::MessageLike(message)
            if matches!(
                message.original_content(),
                Some(AnyMessageLikeEventContent::_Custom { .. })
            )
    )
}

/// Строит снимок таймлайна.
async fn project(
    room: &Room,
    room_id: &str,
    timeline: &Timeline,
    history: &[TimelineItem],
    has_backward_history: bool,
) -> TimelineView {
    let events = timeline.items().await;
    let mut parsed = Vec::new();
    let mut edits: HashMap<String, Edit> = HashMap::new();

    for item in events.iter() {
        let Some(event) = item.as_event() else {
            continue;
        };
        let Some(event_id) = event.event_id() else {
            continue;
        };
        let Some(raw) = event.original_json() else {
            continue;
        };
        let Ok(value) = raw.deserialize_as::<Value>() else {
            continue;
        };

        let base_content = value.get("content").cloned().unwrap_or(Value::Null);
        let edit_target = edit_target(&base_content);

        if let Some(target) = edit_target {
            let timestamp = timestamp_of(&value);

            edits
                .entry(target.to_owned())
                .and_modify(|edit| {
                    if timestamp >= edit.timestamp {
                        *edit = Edit {
                            event_id: event_id.to_string(),
                            content: base_content.clone(),
                            timestamp,
                        };
                    }
                })
                .or_insert_with(|| Edit {
                    event_id: event_id.to_string(),
                    content: base_content.clone(),
                    timestamp,
                });

            continue;
        }

        let (content, applied_edit, edit_event_id) = applied_content(event, base_content);
        let relation = relation_of(&content);
        let reply_to = relation
            .as_ref()
            .and_then(|relation| relation.in_reply_to.clone());
        let kind = event_kind(&value, &content, event.content());
        let (redaction_event_id, redaction_reason) = redaction_of(&value);

        parsed.push(ParsedEvent {
            event_id: event_id.to_string(),
            sender: event.sender().to_string(),
            timestamp: timestamp_of(&value),
            event_type: event_type_of(&value),
            content,
            prev_content: prev_content_of(&value),
            state_key: state_key_of(&value),
            relation,
            reply_to,
            thread_root: thread_root(event),
            reactions: reactions_of(event),
            status: send_status(event),
            local_id: event.transaction_id().map(|id| id.to_string()),
            edited: applied_edit,
            edit_event_id,
            redaction_event_id,
            redaction_reason: redaction_reason
                .or_else(|| event.redaction_reason().map(str::to_owned)),
            kind,
        });
    }

    let read_up_to = own_read_marker(room).await;
    let mut items = Vec::with_capacity(history.len() + parsed.len());
    let mut seen: BTreeSet<String> = history
        .iter()
        .map(|item| event_id_of(item).to_owned())
        .collect();

    items.extend(history.iter().cloned());

    for event in parsed {
        let mut event = event;

        if let Some(edit) = edits.remove(&event.event_id) {
            event.content = edit_content(&edit.content);
            event.edited = true;
            event.edit_event_id = Some(edit.event_id);
        }

        if !seen.insert(event.event_id.clone()) {
            continue;
        }

        let read_by = match event.kind {
            EventKind::Message | EventKind::Sticker => readers(room, &event.event_id).await,
            _ => None,
        };

        items.push(build_item(room_id, event, read_by));
    }

    let unread_start_index = read_up_to.as_ref().and_then(|read_up_to| {
        items
            .iter()
            .position(|item| event_id_of(item) == read_up_to)
            .map(|index| index as u64 + 1)
    });

    TimelineView {
        room_id: room_id.to_owned(),
        items,
        has_backward_history,
        read_up_to,
        unread_start_index,
        focused_event_id: None,
    }
}

/// Строит старые элементы из пакета истории.
///
/// Пакет сервера идёт от новых событий к старым. Результат идёт от старых к
/// новым и не содержит правок, реакций и самих событий удаления.
fn project_history(room_id: &str, chunk: &[Value]) -> Vec<TimelineItem> {
    let mut edits: HashMap<String, Edit> = HashMap::new();
    let mut redactions: HashMap<String, (Option<String>, Option<String>)> = HashMap::new();
    let mut ordered = Vec::with_capacity(chunk.len());

    for value in chunk {
        let Some(event_id) = value.get("event_id").and_then(Value::as_str) else {
            continue;
        };
        let content = value.get("content").cloned().unwrap_or(Value::Null);
        let event_type = event_type_of(value);
        let timestamp = timestamp_of(value);

        if let Some(target) = edit_target(&content) {
            edits
                .entry(target.to_owned())
                .and_modify(|edit| {
                    if timestamp >= edit.timestamp {
                        *edit = Edit {
                            event_id: event_id.to_owned(),
                            content: content.clone(),
                            timestamp,
                        };
                    }
                })
                .or_insert_with(|| Edit {
                    event_id: event_id.to_owned(),
                    content: content.clone(),
                    timestamp,
                });

            continue;
        }

        if event_type == "m.reaction" {
            continue;
        }

        if event_type == "m.room.redaction" {
            if let Some(target) = redaction_target(value, &content) {
                let (redaction_event_id, reason) = redaction_of(value);
                let reason = reason.or_else(|| reason_of(&content));

                redactions.insert(
                    target.to_owned(),
                    (
                        redaction_event_id.or_else(|| Some(event_id_of_value(value))),
                        reason,
                    ),
                );
            }

            continue;
        }

        ordered.push(value.clone());
    }

    let mut seen = BTreeSet::new();
    let mut items = Vec::with_capacity(ordered.len());

    for value in ordered.into_iter().rev() {
        let Some(event_id) = value
            .get("event_id")
            .and_then(Value::as_str)
            .map(str::to_owned)
        else {
            continue;
        };

        if !seen.insert(event_id.clone()) {
            continue;
        }

        let content = value.get("content").cloned().unwrap_or(Value::Null);
        let relation = relation_of(&content);
        let reply_to = relation
            .as_ref()
            .and_then(|relation| relation.in_reply_to.clone());
        let (redaction_event_id, redaction_reason) = redaction_of(&value);
        let mut kind = event_kind_raw(&value, &content);

        if redaction_event_id.is_some() {
            kind = EventKind::Redacted;
        }

        let mut event = ParsedEvent {
            event_id,
            sender: sender_of(&value),
            timestamp: timestamp_of(&value),
            event_type: event_type_of(&value),
            content,
            prev_content: prev_content_of(&value),
            state_key: state_key_of(&value),
            relation,
            reply_to,
            thread_root: None,
            reactions: None,
            status: SendStatus::Sent,
            local_id: None,
            edited: false,
            edit_event_id: None,
            redaction_event_id,
            redaction_reason,
            kind,
        };

        if let Some(edit) = edits.remove(&event.event_id) {
            event.content = edit_content(&edit.content);
            event.edited = true;
            event.edit_event_id = Some(edit.event_id);
        }

        if let Some((redaction_event_id, redaction_reason)) = redactions.remove(&event.event_id) {
            event.kind = EventKind::Redacted;
            event.redaction_event_id = redaction_event_id;
            event.redaction_reason = redaction_reason;
        }

        items.push(build_item(room_id, event, None));
    }

    items
}

/// Возвращает токен начала истории комнаты.
///
/// Основной источник — `prev_batch` последнего sync. Если он пуст, модуль
/// читает токен разрыва из кеша событий SDK.
async fn resolve_history_token(room: &Room) -> Option<String> {
    if let Some(token) = room.last_prev_batch() {
        return Some(token);
    }

    let client = room.client();
    let cache = client.event_cache()?;
    let (room_cache, _handles) = Box::pin(cache.room(room.room_id())).await.ok()?;

    room_cache
        .debug_string()
        .await
        .iter()
        .rev()
        .find_map(|line| gap_token(line))
}

/// Возвращает токен разрыва из строки отладки кеша.
fn gap_token(line: &str) -> Option<String> {
    let start = line.find("gap['")? + "gap['".len();
    let end = line.rfind("']")?;

    (end > start).then(|| line[start..end].to_owned())
}

/// Загружает пакет истории назад.
async fn fetch_history(
    client: &Client,
    room_id: &str,
    token: &str,
    limit: u32,
) -> Result<HistoryChunk, CoreError> {
    let mut url = client.homeserver();
    {
        let mut segments = url
            .path_segments_mut()
            .map_err(|_| CoreError::new(CoreErrorCode::Network, "неверный адрес homeserver"))?;

        segments
            .push("_matrix")
            .push("client")
            .push("v3")
            .push("rooms")
            .push(room_id)
            .push("messages");
    }

    let limit = limit.max(1);
    url.query_pairs_mut()
        .append_pair("dir", "b")
        .append_pair("limit", &limit.to_string())
        .append_pair("from", token);

    let mut request = client.http_client().raw().get(url);

    if let Some(access_token) = client.access_token() {
        request = request.bearer_auth(access_token);
    }

    let response = request
        .send()
        .await
        .map_err(|error| CoreError::new(CoreErrorCode::Network, error.to_string()))?;

    if !response.status().is_success() {
        return Err(CoreError::new(
            CoreErrorCode::Network,
            format!("история вернула код {}", response.status().as_u16()),
        ));
    }

    let text = response
        .text()
        .await
        .map_err(|error| CoreError::new(CoreErrorCode::Network, error.to_string()))?;
    let body: Value = serde_json::from_str(&text)
        .map_err(|error| CoreError::new(CoreErrorCode::Network, error.to_string()))?;

    let events = body
        .get("chunk")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let end = body.get("end").and_then(Value::as_str).map(str::to_owned);

    Ok(HistoryChunk { events, end })
}

/// Пакет истории комнаты.
struct HistoryChunk {
    /// События пакета от новых к старым.
    events: Vec<Value>,
    /// Токен следующего пакета.
    end: Option<String>,
}

/// Строит элемент таймлайна из данных события.
fn build_item(room_id: &str, event: ParsedEvent, read_by: Option<Vec<String>>) -> TimelineItem {
    let event_type = event.event_type.clone();
    let preview = preview_of(&event);
    let content = message_content(&event);

    match event.kind {
        EventKind::Message => TimelineItem::Message {
            event_id: event.event_id,
            room_id: room_id.to_owned(),
            sender: event.sender,
            timestamp: event.timestamp,
            event_type,
            preview,
            relation: event.relation,
            reactions: event.reactions,
            content,
            status: event.status,
            local_id: event.local_id,
            edited: event.edited.then_some(true),
            edit_event_id: event.edit_event_id,
            reply_to: event.reply_to,
            read_by,
            thread_root: event.thread_root,
        },
        EventKind::Sticker => TimelineItem::Sticker {
            event_id: event.event_id,
            room_id: room_id.to_owned(),
            sender: event.sender,
            timestamp: event.timestamp,
            event_type,
            preview,
            relation: event.relation,
            reactions: event.reactions,
            content: object_of(&event.content),
        },
        EventKind::State => TimelineItem::State {
            event_id: event.event_id,
            room_id: room_id.to_owned(),
            sender: event.sender,
            timestamp: event.timestamp,
            event_type,
            preview,
            relation: event.relation,
            reactions: event.reactions,
            state_key: event.state_key.unwrap_or_default(),
            content: object_of(&event.content),
            prev_content: event.prev_content.as_ref().map(object_of),
        },
        EventKind::Encrypted => TimelineItem::Encrypted {
            event_id: event.event_id,
            room_id: room_id.to_owned(),
            sender: event.sender,
            timestamp: event.timestamp,
            preview,
            event_type,
            relation: event.relation,
            reactions: event.reactions,
            content: object_of(&event.content),
            failure: None,
            failure_code: None,
        },
        EventKind::Redacted => TimelineItem::Redacted {
            event_id: event.event_id,
            room_id: room_id.to_owned(),
            sender: event.sender,
            timestamp: event.timestamp,
            event_type,
            preview,
            relation: event.relation,
            reactions: event.reactions,
            redaction_reason: event.redaction_reason,
            redaction_event_id: event.redaction_event_id,
        },
        EventKind::Unsupported => TimelineItem::Unsupported {
            event_id: event.event_id,
            room_id: room_id.to_owned(),
            sender: event.sender,
            timestamp: event.timestamp,
            event_type,
            preview,
            relation: event.relation,
            reactions: event.reactions,
            content: object_of(&event.content),
        },
    }
}

/// Возвращает содержимое сообщения для элемента.
fn message_content(event: &ParsedEvent) -> MessageContentView {
    let msgtype = event
        .content
        .get("msgtype")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    let body = event
        .content
        .get("body")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();

    MessageContentView {
        attachment: attachment_of(&msgtype, &event.content),
        format: event
            .content
            .get("format")
            .and_then(Value::as_str)
            .map(str::to_owned),
        formatted_body: event
            .content
            .get("formatted_body")
            .and_then(Value::as_str)
            .map(str::to_owned),
        body,
        msgtype,
        raw: object_of(&event.content),
    }
}

/// Строит описание вложения.
fn attachment_of(msgtype: &str, content: &Value) -> Option<MessageAttachmentView> {
    let kind = match msgtype {
        "m.image" => MessageAttachmentKind::Image,
        "m.video" => MessageAttachmentKind::Video,
        "m.audio" => MessageAttachmentKind::Audio,
        "m.file" => MessageAttachmentKind::File,
        "m.location" => MessageAttachmentKind::Location,
        _ => return None,
    };

    let info = content.get("info");
    let number = |name: &str| info.and_then(|info| info.get(name)).and_then(Value::as_u64);
    let text = |value: Option<&Value>| value.and_then(Value::as_str).map(str::to_owned);

    let filename = text(content.get("filename")).or_else(|| {
        let fallback = matches!(
            kind,
            MessageAttachmentKind::Image
                | MessageAttachmentKind::Video
                | MessageAttachmentKind::Audio
                | MessageAttachmentKind::File
        );

        if fallback {
            text(content.get("body"))
        } else {
            None
        }
    });

    Some(MessageAttachmentView {
        kind,
        mxc_url: text(content.get("url")),
        filename,
        mimetype: text(info.and_then(|info| info.get("mimetype"))),
        size: number("size"),
        width: number("w"),
        height: number("h"),
        duration: number("duration"),
        geo_uri: text(content.get("geo_uri")),
    })
}

/// Возвращает короткий текст элемента.
fn preview_of(event: &ParsedEvent) -> String {
    match event.kind {
        EventKind::Message | EventKind::Sticker => event
            .content
            .get("body")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        EventKind::Redacted => "Message deleted".to_owned(),
        EventKind::Encrypted => "Unable to decrypt message".to_owned(),
        _ => event.event_type.clone(),
    }
}

/// Возвращает связь события с другим событием.
fn relation_of(content: &Value) -> Option<TimelineRelationView> {
    let relation = content.get("m.relates_to")?;

    let rel_type = relation.get("rel_type").and_then(Value::as_str);
    let event_id = relation.get("event_id").and_then(Value::as_str);
    let key = relation.get("key").and_then(Value::as_str);
    let in_reply_to = relation
        .get("m.in_reply_to")
        .and_then(|reply| reply.get("event_id"))
        .and_then(Value::as_str);

    if rel_type.is_none() && event_id.is_none() && in_reply_to.is_none() {
        return None;
    }

    Some(TimelineRelationView {
        rel_type: rel_type.unwrap_or("m.in_reply_to").to_owned(),
        event_id: event_id.map(str::to_owned),
        key: key.map(str::to_owned),
        in_reply_to: in_reply_to.map(str::to_owned),
    })
}

/// Возвращает цель правки из содержимого события.
fn edit_target(content: &Value) -> Option<&str> {
    let relation = content.get("m.relates_to")?;

    if relation.get("rel_type").and_then(Value::as_str) != Some("m.replace") {
        return None;
    }

    relation.get("event_id").and_then(Value::as_str)
}

/// Возвращает содержимое с учётом применённой SDK правки.
fn applied_content(event: &EventTimelineItem, base: Value) -> (Value, bool, Option<String>) {
    let edited = event
        .content()
        .as_message()
        .is_some_and(|message| message.is_edited());

    if !edited {
        return (base, false, None);
    }

    let edit = event
        .latest_edit_json()
        .and_then(|raw| raw.deserialize_as::<Value>().ok());
    let edit_event_id = edit
        .as_ref()
        .and_then(|value| value.get("event_id"))
        .and_then(Value::as_str)
        .map(str::to_owned);
    let applied = edit
        .and_then(|value| value.get("content").cloned())
        .map(|content| edit_content(&content));

    match applied {
        Some(content) => (content, true, edit_event_id),
        None => (base, true, edit_event_id),
    }
}

/// Возвращает содержимое после правки.
fn edit_content(content: &Value) -> Value {
    content
        .get("m.new_content")
        .filter(|value| value.is_object())
        .cloned()
        .unwrap_or_else(|| content.clone())
}

/// Возвращает вид элемента.
fn event_kind(value: &Value, content: &Value, sdk: &TimelineItemContent) -> EventKind {
    let kind = event_kind_raw(value, content);

    if matches!(
        kind,
        EventKind::Message | EventKind::Sticker | EventKind::Unsupported
    ) && matches!(
        sdk,
        TimelineItemContent::MsgLike(msglike) if matches!(msglike.kind, MsgLikeKind::Redacted)
    ) {
        return EventKind::Redacted;
    }

    kind
}

/// Возвращает вид элемента по сырому событию.
fn event_kind_raw(value: &Value, content: &Value) -> EventKind {
    if state_key_of(value).is_some() {
        return EventKind::State;
    }

    if event_type_of(value) == "m.room.encrypted" {
        return EventKind::Encrypted;
    }

    match event_type_of(value).as_str() {
        "m.room.message" => EventKind::Message,
        "m.sticker" => EventKind::Sticker,
        _ => {
            if content.get("msgtype").is_some() && content.get("body").is_some() {
                EventKind::Message
            } else {
                EventKind::Unsupported
            }
        }
    }
}

/// Возвращает тип события из сырого JSON.
fn event_type_of(value: &Value) -> String {
    value
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}

/// Возвращает отправителя из сырого JSON.
fn sender_of(value: &Value) -> String {
    value
        .get("sender")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}

/// Возвращает идентификатор события из сырого JSON.
fn event_id_of_value(value: &Value) -> String {
    value
        .get("event_id")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}

/// Возвращает ключ состояния из сырого JSON.
fn state_key_of(value: &Value) -> Option<String> {
    value
        .get("state_key")
        .and_then(Value::as_str)
        .map(str::to_owned)
}

/// Возвращает цель удаления из события удаления.
fn redaction_target<'a>(value: &'a Value, content: &'a Value) -> Option<&'a str> {
    value
        .get("redacts")
        .and_then(Value::as_str)
        .or_else(|| content.get("redacts").and_then(Value::as_str))
}

/// Возвращает событие и причину удаления из `unsigned`.
fn redaction_of(value: &Value) -> (Option<String>, Option<String>) {
    let Some(because) = value
        .get("unsigned")
        .and_then(|unsigned| unsigned.get("redacted_because"))
    else {
        return (None, None);
    };

    let event_id = because
        .get("event_id")
        .and_then(Value::as_str)
        .map(str::to_owned);
    let reason = because
        .get("content")
        .and_then(|content| content.get("reason"))
        .and_then(Value::as_str)
        .map(str::to_owned);

    (event_id, reason)
}

/// Возвращает причину из содержимого события.
fn reason_of(content: &Value) -> Option<String> {
    content
        .get("reason")
        .and_then(Value::as_str)
        .map(str::to_owned)
}

/// Возвращает время события из сырого JSON.
fn timestamp_of(value: &Value) -> i64 {
    value
        .get("origin_server_ts")
        .and_then(Value::as_i64)
        .unwrap_or_default()
}

/// Возвращает прошлое содержимое события состояния.
fn prev_content_of(value: &Value) -> Option<Value> {
    value
        .get("unsigned")
        .and_then(|unsigned| unsigned.get("prev_content"))
        .cloned()
}

/// Возвращает корень ветки.
fn thread_root(event: &EventTimelineItem) -> Option<String> {
    event
        .content()
        .as_msglike()
        .and_then(|msglike| msglike.thread_root.as_ref())
        .map(ToString::to_string)
}

/// Возвращает сводку реакций.
fn reactions_of(event: &EventTimelineItem) -> Option<Vec<ReactionCountView>> {
    if event.reactions().is_empty() {
        return None;
    }

    let counts = event
        .reactions()
        .iter()
        .map(|(key, senders)| ReactionCountView {
            key: key.clone(),
            count: senders.len() as u64,
            senders: senders.keys().map(ToString::to_string).collect(),
            shortcode: None,
            events: Vec::new(),
        })
        .collect();

    Some(counts)
}

/// Возвращает статус отправки события.
fn send_status(event: &EventTimelineItem) -> SendStatus {
    match event.send_state() {
        Some(EventSendState::NotSentYet { .. }) => SendStatus::Sending,
        Some(EventSendState::SendingFailed { .. }) => SendStatus::Failed,
        _ => SendStatus::Sent,
    }
}

/// Читает отметку прочтения своего пользователя.
async fn own_read_marker(room: &Room) -> Option<String> {
    let own_user_id = room.own_user_id();

    for receipt_type in [ReceiptType::Read, ReceiptType::ReadPrivate] {
        for thread in [ReceiptThread::Unthreaded, ReceiptThread::Main] {
            let receipt = room
                .load_user_receipt(receipt_type.clone(), &thread, own_user_id)
                .await;

            if let Ok(Some((event_id, _))) = receipt {
                return Some(event_id.to_string());
            }
        }
    }

    None
}

/// Читает идентификаторы пользователей с отметкой прочтения.
async fn readers(room: &Room, event_id: &str) -> Option<Vec<String>> {
    let Ok(event_id) = EventId::parse(event_id) else {
        return None;
    };

    let mut users = BTreeSet::new();

    for thread in [ReceiptThread::Unthreaded, ReceiptThread::Main] {
        let receipts = room
            .load_event_receipts(ReceiptType::Read, &thread, &event_id)
            .await;

        if let Ok(receipts) = receipts {
            users.extend(receipts.into_iter().map(|(user_id, _)| user_id.to_string()));
        }
    }

    (!users.is_empty()).then(|| users.into_iter().collect())
}

/// Возвращает идентификатор события любого варианта.
fn event_id_of(item: &TimelineItem) -> &str {
    match item {
        TimelineItem::Message { event_id, .. }
        | TimelineItem::Sticker { event_id, .. }
        | TimelineItem::State { event_id, .. }
        | TimelineItem::Encrypted { event_id, .. }
        | TimelineItem::Redacted { event_id, .. }
        | TimelineItem::Unsupported { event_id, .. } => event_id,
    }
}

/// Преобразует JSON в объект контракта.
fn object_of(value: &Value) -> JsonObject {
    serde_json::from_value::<JsonObject>(value.clone()).unwrap_or_default()
}
