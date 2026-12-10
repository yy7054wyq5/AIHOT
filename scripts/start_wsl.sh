#!/usr/bin/env bash
set -euo pipefail

export PATH="/home/w/.nvm/versions/node/v24.23.0/bin:$PATH"
ROOT_DIR="/home/w/www/AIHOT"
LOG_DIR="$ROOT_DIR/.data/logs"
PID_DIR="$ROOT_DIR/.data/pids"
mkdir -p "$LOG_DIR" "$PID_DIR"

stop_one() {
  local name="$1"
  local pf="$PID_DIR/$name.pid"
  if [[ -f "$pf" ]]; then
    local pid
    pid=$(cat "$pf" 2>/dev/null || true)
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      sleep 1
    fi
    rm -f "$pf"
  fi
}

stop_one api
stop_one worker
stop_one web

cd "$ROOT_DIR"
NODE_ENV=production nohup node --env-file=.env apps/api/src/main.ts >>"$LOG_DIR/api.log" 2>&1 &
echo $! > "$PID_DIR/api.pid"

NODE_ENV=production nohup node --env-file=.env apps/worker/src/main.ts >>"$LOG_DIR/worker.log" 2>&1 &
echo $! > "$PID_DIR/worker.pid"

(
  cd "$ROOT_DIR/apps/web"
  NODE_ENV=production nohup node --env-file=../../.env server.ts >>"$LOG_DIR/web.log" 2>&1 &
  echo $! > "$PID_DIR/web.pid"
)

sleep 2
echo "Started: api=$(cat "$PID_DIR/api.pid") worker=$(cat "$PID_DIR/worker.pid") web=$(cat "$PID_DIR/web.pid")"
curl -fsS -o /dev/null -w "web_local_3100=%{http_code}\n" http://127.0.0.1:3100/
