# Локальный Synapse для тестов интеграции

Сервер нужен для тестов `core/tests/synapse.rs`. Тесты требуют переменную
`HARRIER_SYNAPSE_URL`.

## Запуск

```sh
cd scripts/synapse
docker compose up -d
docker compose exec synapse sh -c 'cat /ratelimit.yaml >> /data/homeserver.yaml'
docker compose restart synapse
docker compose exec synapse register_new_matrix_user \
  -c /data/homeserver.yaml http://localhost:8008 \
  -u harrier -p harrier-test-password -a
```

Тесты выключают ограничения частоты, чтобы быстро отправить сотню сообщений.

## Прогон тестов

Автоматически, с запуском и остановкой сервера:

```sh
./scripts/synapse/run-tests.sh
```

Вручную, если Synapse уже работает:

```sh
HARRIER_SYNAPSE_URL=http://localhost:8008 \
HARRIER_SYNAPSE_USER=harrier \
HARRIER_SYNAPSE_PASSWORD=harrier-test-password \
cargo test -p harrier-core --test synapse -- --nocapture
```

## Остановка

```sh
docker compose down
```

Данные Synapse лежат в томе `synapse-data`. Удалить их: `docker compose down -v`.
