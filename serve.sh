#!/usr/bin/env bash
# Run Raccoon Face on this box: nohup'd on loopback, pidfile-guarded (no systemd here).
#
#   ./serve.sh start | stop | restart | status
#
# Env (all optional):
#   RACCOON_FACE_PORT   loopback port   default 8799
#   RACCOON_FACE_STATE  pidfile + log   default ~/.local/state/raccoon-face
#
# A phone needs https for the camera: put a proxy such as `tailscale serve` in front.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
port="${RACCOON_FACE_PORT:-8799}"
state="${RACCOON_FACE_STATE:-$HOME/.local/state/raccoon-face}"
pidfile="$state/face-$port.pid"
log="$state/face-$port.log"
mkdir -p "$state"

running_pid() {
  local pid
  pid="$(cat "$pidfile" 2>/dev/null || true)"
  # a pid from before a reboot may belong to something else by now
  [[ -n "$pid" ]] && tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null | grep -qF "$here/server.py" && echo "$pid"
}

healthy() {
  curl -fsS -m 3 "http://127.0.0.1:$port/health" >/dev/null 2>&1
}

start() {
  if pid="$(running_pid)"; then
    echo "raccoon-face already running (pid $pid, port $port)"
    return 0
  fi
  if healthy; then
    echo "port $port already answers /health but not from our pidfile, not starting a second copy" >&2
    return 1
  fi
  nohup python3 "$here/server.py" "$port" >>"$log" 2>&1 </dev/null &
  echo $! >"$pidfile"
  for _ in $(seq 1 30); do
    healthy && { echo "raccoon-face up (pid $(cat "$pidfile"), http://127.0.0.1:$port)"; return 0; }
    sleep 0.3
  done
  echo "raccoon-face did not come up, see $log" >&2
  return 1
}

stop() {
  if pid="$(running_pid)"; then
    kill "$pid"
    for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
    echo "stopped raccoon-face (pid $pid)"
  else
    echo "raccoon-face not running on port $port"
  fi
  rm -f "$pidfile"
}

status() {
  if pid="$(running_pid)"; then
    echo "running pid $pid port $port"
    curl -fsS -m 3 "http://127.0.0.1:$port/health"; echo
  else
    echo "not running (port $port)"
    return 1
  fi
}

case "${1:-status}" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status) status ;;
  *) echo "usage: $0 start|stop|restart|status" >&2; exit 2 ;;
esac
