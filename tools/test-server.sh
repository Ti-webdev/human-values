#!/usr/bin/env bash
# Smoke-тест backend через curl.
# Запускает server.js на свободном порту, проверяет GET /, POST /api/save, GET /<hash>.

set -euo pipefail

cd "$(dirname "$0")/.."

PORT="${PORT:-18081}"
HOST="127.0.0.1"
DATA_DIR="$(pwd)/data"

# Чистый старт: убрать тестовые артефакты, оставить data/ для других хешей нетронутым нельзя —
# мы используем настоящий хеш, который воспроизводим. Чтобы тест был детерминированным,
# зафиксируем тело запроса и удалим только наш хеш.
PAYLOAD='{"v":1,"step":"result","values":[{"id":"a","name":"А"},{"id":"b","name":"Б"},{"id":"c","name":"В"},{"id":"d","name":"Г"},{"id":"e","name":"Д"},{"id":"f","name":"Е"},{"id":"g","name":"Ж"},{"id":"h","name":"З"},{"id":"i","name":"И"},{"id":"j","name":"К"},{"id":"k","name":"Л"}],"selected":["a","b","c","d","e","f","g","h","i","j","k"],"top10":["a","b","c","d","e","f","g","h","i","j"],"top5":["a","b","c","d","e"]}'

LOG=$(mktemp)
trap 'cleanup' EXIT INT TERM

cleanup() {
  if [[ -n "${SRV_PID:-}" ]] && kill -0 "$SRV_PID" 2>/dev/null; then
    kill "$SRV_PID" 2>/dev/null || true
    wait "$SRV_PID" 2>/dev/null || true
  fi
  rm -f "$LOG"
}

PORT="$PORT" HOST="$HOST" node server.js > "$LOG" 2>&1 &
SRV_PID=$!

# Ждём, пока сервер ответит на GET /
for i in $(seq 1 50); do
  if curl -sf -o /dev/null "http://$HOST:$PORT/"; then
    break
  fi
  sleep 0.1
done

if ! curl -sf -o /dev/null "http://$HOST:$PORT/"; then
  echo "server не стартовал, лог:"
  cat "$LOG"
  exit 1
fi

echo "1) GET / возвращает HTML с id=\"app-state\""
curl -sf "http://$HOST:$PORT/" | grep -q 'id="app-state"' || { echo "FAIL"; exit 1; }
echo "  ok"

echo "2) POST /api/save возвращает {hash:...}"
RESP=$(curl -sf -X POST -H 'Content-Type: application/json' --data "$PAYLOAD" "http://$HOST:$PORT/api/save")
HASH=$(printf '%s' "$RESP" | node -e "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>process.stdout.write(JSON.parse(s).hash))")
[[ -n "$HASH" ]] || { echo "FAIL: пустой hash в ответе $RESP"; exit 1; }
echo "  ok ($HASH)"

echo "3) data/<hash>.json появился"
[[ -f "$DATA_DIR/$HASH.json" ]] || { echo "FAIL: нет файла $DATA_DIR/$HASH.json"; exit 1; }
echo "  ok"

echo "4) GET /<hash> возвращает HTML с встроенным state"
HTML=$(curl -sf "http://$HOST:$PORT/$HASH")
echo "$HTML" | grep -q 'id="app-state"' || { echo "FAIL: нет app-state"; exit 1; }
echo "$HTML" | grep -q '"top5":\["a","b","c","d","e"\]' || { echo "FAIL: state не встроен"; exit 1; }
echo "  ok"

echo "5) Повторный POST с тем же телом возвращает тот же hash (идемпотентность)"
RESP2=$(curl -sf -X POST -H 'Content-Type: application/json' --data "$PAYLOAD" "http://$HOST:$PORT/api/save")
HASH2=$(printf '%s' "$RESP2" | node -e "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>process.stdout.write(JSON.parse(s).hash))")
[[ "$HASH" == "$HASH2" ]] || { echo "FAIL: повторный hash $HASH2 != $HASH"; exit 1; }
echo "  ok"

echo "6) GET /несуществующий хеш — 404"
CODE=$(curl -s -o /dev/null -w '%{http_code}' "http://$HOST:$PORT/0000000000ZZ")
[[ "$CODE" == "404" ]] || { echo "FAIL: ожидали 404, получили $CODE"; exit 1; }
echo "  ok"

echo
echo "все шаги прошли"
