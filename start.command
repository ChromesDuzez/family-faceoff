#!/bin/bash
# Double-click this file in Finder to start the game.
# It serves the folder locally and opens the host console + display window.
cd "$(dirname "$0")" || exit 1
PORT=8765
URL="http://localhost:$PORT"

if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Server already running on $URL"
else
  echo "Starting local server on $URL  (close this window or press Ctrl+C to stop)"
  python3 -m http.server $PORT --bind 127.0.0.1 >/dev/null 2>&1 &
  SERVER_PID=$!
  trap 'kill $SERVER_PID 2>/dev/null' EXIT
  sleep 1
fi

open "$URL/host.html"

echo
echo "Host console is open. Click 'Open display window' there,"
echo "drag that window to the TV, then double-click it (or press F) for fullscreen."
echo
wait
