#!/usr/bin/env bash
# Starts the real server on a throwaway database, runs the sign-in end-to-end test against it
# (sign up, log in, own data, password reset by emailed link, backup import), then stops the server.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
TMP="$(mktemp -d)"
PORT="${PORT:-8124}"
cd "$ROOT"
DB_CONNECTION_STRING="$TMP/e2e.db" JWT_SECRET="$(python3 -c "print('k' * 48)")" RATE_LIMIT_DISABLED=1 \
  python3 -m uvicorn app.main:app --port "$PORT" > "$TMP/server.log" 2>&1 &
PID=$!
for i in $(seq 1 60); do curl -s "http://127.0.0.1:$PORT/health" > /dev/null && break; sleep 0.25; done
cd "$HERE"
APP_URL="http://127.0.0.1:$PORT" SERVER_LOG="$TMP/server.log" node e2e_auth_test.js
CODE=$?
kill "$PID" 2>/dev/null
exit $CODE
