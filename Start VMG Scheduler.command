#!/bin/bash
# Double-click this file to start VMG Scheduler on a Mac.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "Node.js is not installed yet."
  echo "Install the LTS version from https://nodejs.org, then double-click this file again."
  open "https://nodejs.org"
  read -n 1 -s -r -p "Press any key to close."
  exit 1
fi
( sleep 2; open "http://localhost:8080" ) &
# The supervisor restarts the app by itself after an update from the Update button.
node kit/core/supervise.js server.js
