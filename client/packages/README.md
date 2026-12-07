# Harrier Core — контрактный слой

Этот каталог содержит четыре приватных npm-пакета. Они отделяют UI от `matrix-js-sdk`.

| Пакет | Назначение |
|-------|------------|
| `@harrier/core` | Чистый контракт: типы, интерфейсы, view-модели, `SnapshotStore`, `CoreError`. Не зависит от SDK, React или Tauri. |
| `@harrier/core-matrix-js` | Единственная реализация контракта поверх `matrix-js-sdk`. Все прямые импорты SDK и крипто-бэкенда находятся здесь. |
| `@harrier/core-contract-tests` | Общий контрактный сьют, harness, фикстуры и JSON-профили. Не импортирует SDK. |
| `@harrier/core-tauri` | TS-адаптер Rust-ядра через Tauri IPC. |

## Шов между ядром и UI

Правило: UI не получает `MatrixClient`, `Room` или `MatrixEvent`.

Вместо этого:

- состояние приходит через `SnapshotStore<T>` (`revision`, `getSnapshot`, `subscribe`);
- команды возвращают `CoreResult<T>`: значение или `CoreError`;
- события и данные приходят как plain data (`RoomView`, `TimelineItem`, `DeviceView`, `VerificationRequestView` и т. д.).

React получает ядро через `CoreProvider` / `useCore()`. Для типовых задач есть хуки `useCoreRoom`, `useCoreRoomMeta`, `useCoreTimeline`, `useUserPresence`, `useDeviceList` и другие.
UI работает через контракт ядра без legacy-мостов.

## Движки ядра

`VITE_HARRIER_CORE_ENGINE` выбирает движок: `js` или `rust`. Пустое значение означает `js`.

- `js` — `@harrier/core-matrix-js` поверх `matrix-js-sdk`, движок релиза.
- `rust` — `@harrier/core-tauri` поверх Rust-ядра, read-only профиль фазы 1.

В одной сборке работает только один движок. Выбор движка: `client/src/client/runtime/`.

## Rust-ядро

`desktop/core` — crate `harrier-core` в Cargo workspace с `src-tauri`. Crate не зависит от Tauri и React. Он держит DTO, проекции и сессию `matrix-rust-sdk`.

- Публичный API: `HarrierCore`, `SnapshotStore`, view-модели и `CoreError`.
- `desktop/src-tauri/src/core/` — Tauri commands и Channels.
- JSON контракта строят типы Rust.

## Генерация типов

```sh
npm run generate:core-types
npm run check:core-types
```

`generate:core-types` пишет `client/packages/core/src/generated/` и `client/packages/core-tauri/src/generated/`.
`check:core-types` падает при расхождении с Rust DTO. Generated-файлы не редактируют вручную.

## Профили контракта

Read-only профили лежат в `client/packages/core-contract-tests/profiles/read-only/v1/*.json`. Документ описывает фикстуру sync, заглушки транспорта, операции и ожидаемые snapshots.

- JS-runner: `client/packages/core-contract-tests/src/profile/runner.ts`.
- Rust-runner: `desktop/core/tests/contract/`.
- Оба runner применяют одинаковую нормализацию JSON.

Полный императивный Vitest-сьют остаётся обязательным для JS. Rust исполняет только read-only профиль.

## Модули контракта

- `auth` — сессия, sync lifecycle, logout.
- `rooms` — комнаты, membership, state, участники, команды create/join/leave/invite.
- `timeline` — лента событий, пагинация, reply/edit/reaction/redaction, receipts.
- `presence` — присутствие, typing, свой статус.
- `send` — отправка сообщений и событий, локальные ID и статусы.
- `uploads` — загрузка файлов и прогресс.
- `crypto` — устройства, доверие, верификация SAS, бэкап и secret storage.
- `notifications` — настройки уведомлений, inbox и push rules.
- `calls` — опциональная capability, активные звонки и участники.
- `media` — MXC-URL, загрузка и расшифровка вложений, previews и media config.

## Как запустить контрактные тесты

Контрактный сьют живёт в `@harrier/core-contract-tests`. Его запускает адаптер в `packages/core-matrix-js/src/testing/contract.test.ts`:

```sh
cd desktop/client
npx vitest run packages
```

Чтобы добавить сценарий:

1. Опишите его в `packages/core-contract-tests/src/cases/<domain>.ts` через `contractTest`.
2. Экспортируйте массив из `packages/core-contract-tests/src/index.ts`.
3. Подключите его в `packages/core-matrix-js/src/testing/contract.test.ts`.
4. При необходимости расширьте фикстуры в `packages/core-contract-tests/src/harness.ts` и драйвер в `packages/core-matrix-js/src/testing/driver.ts`.

Тесты работают только на публичном API ядра: без `MatrixClient`, `Room`, `MatrixEvent` и приватных `processSyncResponse`.

## Как добавить новый адаптер

1. Реализуйте интерфейс `HarrierCore` из `@harrier/core`.
2. Верните `CoreResult<T>` и `CoreError` вместо SDK-ошибок.
3. Публикуйте состояние через `SnapshotStore`, а не через SDK-события.
4. Добавьте harness.
5. Прогоните общий контрактный сьют без изменения assertions.

## Правило импортов

`matrix-js-sdk` и `matrix-js-sdk/*` работают **только** в `packages/core-matrix-js/**`. Остальной клиент не импортирует SDK: он использует `useCore()` и модуль ядра. ESLint проверяет это правило через `no-restricted-imports`.
