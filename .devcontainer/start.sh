#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
docker compose up -d anvil
node chain/bootstrap.ts
docker compose up -d alto
for attempt in {1..30}; do
  if curl --fail --silent --max-time 2 http://127.0.0.1:4337/health >/dev/null; then
    break
  fi
  if [[ "$attempt" == 30 ]]; then
    docker compose logs --tail=35 alto
    echo "Alto no respondió en el puerto 4337." >&2
    exit 1
  fi
  sleep 1
done

if [[ "${1:-}" == "--test" ]]; then
  npm test
  npm run test:chain
else
  exec npm run dev
fi
