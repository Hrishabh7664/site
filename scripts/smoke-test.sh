#!/usr/bin/env bash
set -euo pipefail
BASE_URL="${BASE_URL:-http://localhost:8080}"

node "$(dirname "$0")/../apps/server/tests/smoke.mjs" "$BASE_URL"
