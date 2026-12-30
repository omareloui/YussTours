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
UP=0
for i in $(seq 1 120); do curl -s "http://127.0.0.1:$PORT/health" > /dev/null && { UP=1; break; }; sleep 0.25; done
if [ "$UP" != 1 ]; then echo "E2E: the server did not start on port $PORT"; cat "$TMP/server.log"; kill "$PID" 2>/dev/null; exit 1; fi
cd "$HERE"
APP_URL="http://127.0.0.1:$PORT" SERVER_LOG="$TMP/server.log" node e2e_auth_test.js
CODE=$?
kill "$PID" 2>/dev/null
wait "$PID" 2>/dev/null   # let the port free up before anything else uses it
exit $CODE
