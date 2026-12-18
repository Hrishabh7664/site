#!/usr/bin/env bash
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:8080}"

echo "Checking health..."
curl -fsS "$BASE_URL/api/health" | grep -q '"ok":true'
curl -fsS "$BASE_URL/api/games" | grep -q '"id":"slither"'

suffix="$(date +%s)"
login="$(curl -fsS -X POST "$BASE_URL/api/auth/dev-login" -H 'Content-Type: application/json' -d "{\"username\":\"smoke${suffix}\",\"displayName\":\"Smoke Test\"}")"
token="$(printf '%s' "$login" | sed -E 's/.*"token":"([^"]+)".*/\1/')"
auth="Authorization: Bearer $token"
room="$(curl -fsS -X POST "$BASE_URL/api/rooms" -H "$auth" -H 'Content-Type: application/json' -d '{"gameId":"slither","map":"Arena 1","mode":"ffa","visibility":"public","maxPlayers":2}')"
code="$(printf '%s' "$room" | sed -E 's/.*"code":"([A-Z0-9]{6})".*/\1/')"
curl -fsS "$BASE_URL/api/rooms/code/$code" -H "$auth" | grep -q '"status":"waiting"'
curl -fsS -X POST "$BASE_URL/api/rooms/$code/start" -H "$auth" -H 'Content-Type: application/json' -d '{}' | grep -q '"connection"'
curl -fsS -X POST "$BASE_URL/api/rooms/$code/leave" -H "$auth" -H 'Content-Type: application/json' -d '{}' >/dev/null

echo "Smoke test passed."
