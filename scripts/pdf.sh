#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

node scripts/build.js

PORT=8788
python3 -m http.server "$PORT" --directory out >/dev/null 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null || true' EXIT
sleep 1

for name in chapter01 chapter01-study; do
  "$CHROME" --headless=new --disable-gpu --no-pdf-header-footer \
    --print-to-pdf="out/$name.pdf" \
    "http://localhost:$PORT/$name.html" 2>/dev/null
  echo "已导出 out/$name.pdf"
done
