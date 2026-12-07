# Локальный Synapse для тестов интеграции

Сервер нужен для тестов `core/tests/synapse.rs`. Тесты требуют переменную
`HARRIER_SYNAPSE_URL`.

## Запуск

Автоматически:

```sh
./scripts/synapse/run-tests.sh
```

Скрипт готовит конфигурацию, поднимает контейнер в Podman, создаёт пользователя
и запускает тесты.

## Вручную

```sh
podman volume inspect harrier-synapse-data > /dev/null 2>&1 || podman volume create harrier-synapse-data
podman run --rm -v harrier-synapse-data:/data \
  -e SYNAPSE_SERVER_NAME=localhost \
  -e SYNAPSE_REPORT_STATS=no \
  docker.io/matrixdotorg/synapse:latest generate
podman run -d --name harrier-synapse -p 8008:8008 \
  -v harrier-synapse-data:/data \
  docker.io/matrixdotorg/synapse:latest
(printf '\n'; cat scripts/synapse/ratelimit.yaml) | podman exec -i harrier-synapse sh -c 'cat >> /data/homeserver.yaml'
podman restart harrier-synapse
podman exec harrier-synapse register_new_matrix_user \
  -c /data/homeserver.yaml http://localhost:8008 \
  -u harrier -p harrier-test-password -a
```

Команда `generate` создаёт конфигурацию один раз. Тесты выключают ограничения
частоты, чтобы быстро отправить сотню сообщений.

## Прогон тестов

```sh
HARRIER_SYNAPSE_URL=http://localhost:8008 \
HARRIER_SYNAPSE_USER=harrier \
HARRIER_SYNAPSE_PASSWORD=harrier-test-password \
cargo test -p harrier-core --test synapse -- --nocapture
```

## Остановка

```sh
podman rm -f harrier-synapse
podman volume rm harrier-synapse-data
```
