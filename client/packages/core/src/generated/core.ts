// Сгенерировано из Rust DTO harrier-core. Не правьте файл вручную.
/**  Ошибка ядра в форме контракта. */
export type CoreError = {
	/**  Код ошибки. */
	code: CoreErrorCode,
	/**  Текст ошибки. */
	message: string,
	/**  Повтор запроса может помочь. */
	retryable: boolean,
	/**  HTTP-статус ответа. */
	httpStatus?: number,
	/**  Код ошибки Matrix. */
	errcode?: string,
	/**  Дополнительные данные ответа. */
	data?: JsonValue,
	/**  Задержка перед повтором в миллисекундах. */
	retryAfterMs?: number,
};

/**  Код ошибки ядра. */
export type CoreErrorCode = 
/**  Неизвестная ошибка. */
"unknown" | 
/**  Ошибка сети или транспорта. */
"network" | 
/**  Нет прав или сессия истекла. */
"unauthorized" | 
/**  Нет доступа к действию. */
"forbidden" | 
/**  Объект отсутствует. */
"not-found" | 
/**  Некорректный запрос. */
"invalid-request" | 
/**  Конфликт состояния. */
"conflict" | 
/**  Сервер ограничил частоту запросов. */
"rate-limited" | 
/**  Операция вне профиля ядра. */
"unsupported" | 
/**  Отмена операции. */
"cancelled";

/**  Код ошибки расшифровки из SDK. */
export type DecryptionFailureCode = 
/**  Нет входящей сессии Megolm. */
"MEGOLM_UNKNOWN_INBOUND_SESSION_ID" | 
/**  Отсутствует ключ Megolm. */
"MEGOLM_KEY_WITHHELD" | 
/**  Нет ключа Megolm для устройства без проверки. */
"MEGOLM_KEY_WITHHELD_FOR_UNVERIFIED_DEVICE" | 
/**  Нет индекса сообщения Olm. */
"OLM_UNKNOWN_MESSAGE_INDEX" | 
/**  Нет резервной копии ключей для истории. */
"HISTORICAL_MESSAGE_NO_KEY_BACKUP" | 
/**  Резервная копия ключей без настройки. */
"HISTORICAL_MESSAGE_BACKUP_UNCONFIGURED" | 
/**  Резервная копия ключей работает. */
"HISTORICAL_MESSAGE_WORKING_BACKUP" | 
/**  Пользователь не состоял в комнате. */
"HISTORICAL_MESSAGE_USER_NOT_JOINED" | 
/**  Отправитель был проверен ранее. */
"SENDER_IDENTITY_PREVIOUSLY_VERIFIED" | 
/**  Устройство отправителя без подписи. */
"UNSIGNED_SENDER_DEVICE" | 
/**  Нет данных об устройстве отправителя. */
"UNKNOWN_SENDER_DEVICE" | 
/**  Неизвестная ошибка. */
"UNKNOWN_ERROR";

/**  Причина ошибки расшифровки. */
export type DecryptionFailureReason = 
/**  Не хватает ключей. */
"missing-keys" | 
/**  Нет данных об устройстве. */
"unknown-device" | 
/**  Причина без данных. */
"unknown";

/**  Описание homeserver из discovery. */
export type HomeserverInfo = {
	/**  Базовый адрес homeserver. */
	base_url: string,
};

/**  Провайдер идентификации для входа SSO. */
export type IdentityProviderView = {
	/**  Идентификатор провайдера. */
	id?: string,
	/**  Имя провайдера. */
	name?: string,
	/**  Иконка провайдера. */
	icon?: string,
	/**  Бренд провайдера. */
	brand?: string,
};

/**  Рекурсивное значение JSON. */
export type JsonValue = 
/**  Значение `null`. */
null | 
/**  Логическое значение. */
boolean | 
/**  Число без потери целого вида. */
number | 
/**  Строка. */
string | 
/**  Массив значений. */
JsonValue[] | 
/**  Объект с произвольными ключами. */
{ [key in string]: JsonValue };

/**  Способ входа, который объявил сервер. */
export type LoginFlowView = {
	/**  Тип входа, например `m.login.password`. */
	type: string,
	/**  Провайдеры идентификации для входа SSO. */
	identity_providers?: IdentityProviderView[],
};

/**  Список способов входа сервера. */
export type LoginFlowsView = {
	/**  Способы входа. */
	flows: LoginFlowView[],
};

/**  Ответ на успешный вход. */
export type LoginResponseView = {
	/**  Токен доступа. */
	accessToken: string,
	/**  Идентификатор устройства. */
	deviceId: string,
	/**  Идентификатор пользователя. */
	userId: string,
};

/**  Членство пользователя в комнате. */
export type Membership = 
/**  Пользователь в комнате. */
"join" | 
/**  Приглашение пользователю. */
"invite" | 
/**  Пользователь вышел. */
"leave" | 
/**  Блокировка пользователя. */
"ban" | 
/**  Пользователь запросил вход. */
"knock";

/**  Содержимое сообщения. */
export type MessageContentView = {
	/**  Тип сообщения. */
	msgtype: string,
	/**  Текст сообщения. */
	body: string,
	/**  Форматированный текст. */
	formattedBody?: string,
	/**  Формат текста. */
	format?: string,
	/**  Исходное содержимое события. */
	raw: { [key in string]: JsonValue },
};

/**  Режим уведомлений комнаты. */
export type NotificationMode = 
/**  Все сообщения. */
"all" | 
/**  Только упоминания. */
"mentions" | 
/**  Режим без уведомлений. */
"mute";

/**  Краткая карточка комнаты в списке. */
export type RoomSummaryView = {
	/**  Идентификатор комнаты. */
	roomId: string,
	/**  Отображаемое имя. */
	name: string,
	/**  Время последней активности. */
	lastActiveTimestamp: number,
	/**  Членство пользователя. */
	membership: Membership,
	/**  Признак личного диалога. */
	isDirect: boolean,
	/**  Признак пространства. */
	isSpace: boolean,
	/**  Тип комнаты. */
	roomType?: string,
	/**  Счётчики непрочитанного. */
	unread?: UnreadCountView,
	/**  Режим уведомлений. */
	notificationMode?: NotificationMode,
};

/**  Детали комнаты. */
export type RoomView = {
	/**  Идентификатор комнаты. */
	roomId: string,
	/**  Отображаемое имя. */
	name: string,
	/**  Время последней активности. */
	lastActiveTimestamp: number,
	/**  Членство пользователя. */
	membership: Membership,
	/**  Признак личного диалога. */
	isDirect: boolean,
	/**  Признак пространства. */
	isSpace: boolean,
	/**  Тип комнаты. */
	roomType?: string,
	/**  Счётчики непрочитанного. */
	unread?: UnreadCountView,
	/**  Режим уведомлений. */
	notificationMode?: NotificationMode,
	/**  Тема комнаты. */
	topic?: string,
	/**  Комната использует шифрование. */
	encrypted: boolean,
	/**  Гости могут войти. */
	guestCanJoin?: boolean,
	/**  Число участников. */
	memberCount?: number,
	/**  Видимость истории. */
	historyVisibility?: string,
	/**  Правило входа. */
	joinRule?: string,
	/**  Содержимое правила входа. */
	joinRuleContent?: { [key in string]: JsonValue },
	/**  Версия комнаты. */
	roomVersion?: string,
	/**  Канонический псевдоним. */
	canonicalAlias?: string,
	/**  Пользователь личного диалога. */
	dmUserId?: string,
	/**  Аватар комнаты. */
	avatarMxc?: string,
	/**  Аватар собеседника личного диалога. */
	dmAvatarMxc?: string,
	/**  Серверы для входа в комнату. */
	viaServers: string[],
	/**  Дочерние комнаты пространства. */
	spaceChildren: string[],
};

/**  Статус отправки сообщения. */
export type SendStatus = 
/**  Идёт отправка сообщения. */
"sending" | 
/**  Отправка завершилась. */
"sent" | 
/**  Отправка завершилась ошибкой. */
"failed";

/**  Ответ discovery сервера. */
export type ServerDiscoveryView = {
	/**  Данные homeserver под ключом протокола. */
	"m.homeserver": HomeserverInfo,
};

/**  Состояние текущей сессии. */
export type SessionView = {
	/**  Идентификатор пользователя. */
	userId: string,
	/**  Идентификатор устройства. */
	deviceId: string,
	/**  Сессия готова к работе. */
	ready: boolean,
};

/**  Фаза синхронизации. */
export type SyncPhase = 
/**  Синхронизация не работает. */
"idle" | 
/**  Идёт первичная синхронизация. */
"syncing" | 
/**  Синхронизация готова. */
"prepared" | 
/**  Синхронизация завершилась ошибкой. */
"error" | 
/**  Синхронизация прекратила работу. */
"stopped";

/**  Состояние синхронизации. */
export type SyncView = {
	/**  Текущая фаза. */
	phase: SyncPhase,
	/**  Текст ошибки. */
	error?: string,
};

/**  Элемент таймлайна. Тег `kind` задаёт вариант. */
export type TimelineItem = 
/**  Обычное сообщение. */
{ kind: "message"; 
/**  Идентификатор события. */
eventId: string; 
/**  Идентификатор комнаты. */
roomId: string; 
/**  Отправитель. */
sender: string; 
/**  Время события. */
timestamp: number; 
/**  Тип события. */
eventType: string; 
/**  Короткий текст для списка. */
preview: string; 
/**  Содержимое сообщения. */
content: MessageContentView; 
/**  Статус отправки. */
status: SendStatus; 
/**  Локальный идентификатор. */
localId?: string; 
/**  Сообщение изменено. */
edited?: boolean; 
/**  Идентификатор события изменения. */
editEventId?: string; 
/**  Идентификатор события, на которое отвечают. */
replyTo?: string } | 
/**  Стикер. */
{ kind: "sticker"; 
/**  Идентификатор события. */
eventId: string; 
/**  Идентификатор комнаты. */
roomId: string; 
/**  Отправитель. */
sender: string; 
/**  Время события. */
timestamp: number; 
/**  Тип события. */
eventType: string; 
/**  Короткий текст для списка. */
preview: string; 
/**  Содержимое стикера. */
content: { [key in string]: JsonValue } } | 
/**  Событие состояния. */
{ kind: "state"; 
/**  Идентификатор события. */
eventId: string; 
/**  Идентификатор комнаты. */
roomId: string; 
/**  Отправитель. */
sender: string; 
/**  Время события. */
timestamp: number; 
/**  Тип события. */
eventType: string; 
/**  Короткий текст для списка. */
preview: string; 
/**  Ключ состояния. */
stateKey: string; 
/**  Содержимое события. */
content: { [key in string]: JsonValue }; 
/**  Предыдущее содержимое. */
prevContent?: { [key in string]: JsonValue } } | 
/**  Зашифрованное событие. */
{ kind: "encrypted"; 
/**  Идентификатор события. */
eventId: string; 
/**  Идентификатор комнаты. */
roomId: string; 
/**  Отправитель. */
sender: string; 
/**  Время события. */
timestamp: number; 
/**  Тип события. */
eventType: string; 
/**  Короткий текст для списка. */
preview: string; 
/**  Содержимое события. */
content: { [key in string]: JsonValue }; 
/**  Причина ошибки расшифровки. */
failure?: DecryptionFailureReason; 
/**  Код ошибки расшифровки. */
failureCode?: DecryptionFailureCode } | 
/**  Удалённое событие. */
{ kind: "redacted"; 
/**  Идентификатор события. */
eventId: string; 
/**  Идентификатор комнаты. */
roomId: string; 
/**  Отправитель. */
sender: string; 
/**  Время события. */
timestamp: number; 
/**  Тип события. */
eventType: string; 
/**  Короткий текст для списка. */
preview: string; 
/**  Причина удаления. */
redactionReason?: string; 
/**  Идентификатор события удаления. */
redactionEventId?: string } | 
/**  Неподдерживаемое событие. */
{ kind: "unsupported"; 
/**  Идентификатор события. */
eventId: string; 
/**  Идентификатор комнаты. */
roomId: string; 
/**  Отправитель. */
sender: string; 
/**  Время события. */
timestamp: number; 
/**  Тип события. */
eventType: string; 
/**  Короткий текст для списка. */
preview: string; 
/**  Содержимое события. */
content: { [key in string]: JsonValue } };

/**  Таймлайн комнаты. */
export type TimelineView = {
	/**  Идентификатор комнаты. */
	roomId: string,
	/**  Элементы таймлайна. */
	items: TimelineItem[],
	/**  Есть история для подгрузки назад. */
	hasBackwardHistory: boolean,
	/**  Событие, до которого прочитано. */
	readUpTo?: string,
	/**  Индекс первого элемента после отметки. */
	unreadStartIndex?: number,
	/**  Событие в фокусе. */
	focusedEventId?: string,
};

/**  Счётчики событий без прочтения. */
export type UnreadCountView = {
	/**  Всего событий без прочтения. */
	total: number,
	/**  События с упоминанием. */
	highlight: number,
};
