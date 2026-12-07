#!/usr/bin/env bash
# Поднимает Synapse, готовит пользователя и запускает тесты интеграции.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
url="http://localhost:8008"
image="docker.io/matrixdotorg/synapse:latest"
container="harrier-synapse"
volume="harrier-synapse-data"
user="harrier"
password="harrier-test-password"

cleanup() {
  podman rm -f "$container" > /dev/null 2>&1 || true
}
trap cleanup EXIT

wait_for_synapse() {
  for _ in $(seq 1 60); do
    if curl -fsS "$url/_matrix/client/versions" > /dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  echo "Synapse не ответил" >&2
  return 1
}

cd "$root"
podman rm -f "$container" > /dev/null 2>&1 || true
podman volume inspect "$volume" > /dev/null 2>&1 || podman volume create "$volume" > /dev/null

if ! podman run --rm -v "$volume:/data" --entrypoint sh "$image" \
  -c 'test -f /data/homeserver.yaml'; then
  podman run --rm -v "$volume:/data" \
    -e SYNAPSE_SERVER_NAME=localhost \
    -e SYNAPSE_REPORT_STATS=no \
    "$image" generate
fi

podman run -d --name "$container" -p 8008:8008 \
  -v "$volume:/data" \
  "$image" > /dev/null
wait_for_synapse

if ! podman exec "$container" grep -q 'per_second: 1000' /data/homeserver.yaml; then
  { printf '\n'; cat scripts/synapse/ratelimit.yaml; } |
    podman exec -i "$container" sh -c 'cat >> /data/homeserver.yaml' 
  podman restart "$container" > /dev/null
  wait_for_synapse
fi

podman exec "$container" register_new_matrix_user \
  -c /data/homeserver.yaml "$url" -u "$user" -p "$password" -a || true

HARRIER_SYNAPSE_URL="$url" \
HARRIER_SYNAPSE_USER="$user" \
HARRIER_SYNAPSE_PASSWORD="$password" \
  cargo test -p harrier-core --test synapse -- --nocapture
