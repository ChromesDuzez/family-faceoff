#!/bin/bash
# Double-click this file in Finder to start the game.
# It runs the game server and opens the host console.
cd "$(dirname "$0")" || exit 1
PORT=8765

if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Something is already using port $PORT (probably an older copy of the game)."
  echo "Close that Terminal window, or run:  lsof -ti tcp:$PORT | xargs kill"
  echo "then double-click start.command again."
  exit 1
fi

python3 server.py $PORT &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null' EXIT
sleep 1
# Chrome reads generic USB arcade encoders most reliably; fall back to the default browser.
open -a "Google Chrome" "http://localhost:$PORT/host.html" 2>/dev/null || open "http://localhost:$PORT/host.html"
wait $SERVER_PID
trap - EXIT
echo
echo "You can close this window now."
