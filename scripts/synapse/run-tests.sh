#!/usr/bin/env bash
# Поднимает Synapse, готовит пользователя и запускает тесты интеграции.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
compose=(docker compose -f "$root/scripts/synapse/docker-compose.yml")
url="http://localhost:8008"
user="harrier"
password="harrier-test-password"

cleanup() {
  "${compose[@]}" down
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
"${compose[@]}" up -d
wait_for_synapse

if ! "${compose[@]}" exec -T synapse grep -q 'per_second: 1000' /data/homeserver.yaml; then
  "${compose[@]}" exec -T synapse sh -c 'cat >> /data/homeserver.yaml' \
    < scripts/synapse/ratelimit.yaml
  "${compose[@]}" restart synapse
  wait_for_synapse
fi

"${compose[@]}" exec -T synapse register_new_matrix_user \
  -c /data/homeserver.yaml "$url" -u "$user" -p "$password" -a || true

HARRIER_SYNAPSE_URL="$url" \
HARRIER_SYNAPSE_USER="$user" \
HARRIER_SYNAPSE_PASSWORD="$password" \
  cargo test -p harrier-core --test synapse -- --nocapture
