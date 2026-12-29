#!/usr/bin/env bash
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:8080}"

curl -fsS "$BASE_URL/api/health" | node -e '
  const health = JSON.parse(require("fs").readFileSync(0, "utf8"));
  if (!health.ok || !health.db || !health.redis) process.exit(1);
'
curl -fsS "$BASE_URL/api/games" | node -e '
  const registry = JSON.parse(require("fs").readFileSync(0, "utf8"));
  const active = new Set(registry.filter(game => game.status === "active").map(game => game.id));
  if (["slither", "paperio", "chess", "tankwars"].some(game => !active.has(game))) process.exit(1);
'
for route in / /gaming /admin/login /games/slither/; do
  curl -fsS "$BASE_URL$route" >/dev/null
done
for route in /api/admin/users /api/matches '/api/rooms?gameId=chess'; do
  status="$(curl -sS -o /dev/null -w '%{http_code}' "$BASE_URL$route")"
  if [[ "$status" != 401 ]]; then
    echo "Expected HTTP 401 for $route, received $status" >&2
    exit 1
  fi
done

echo "Guild read-only smoke test passed."
