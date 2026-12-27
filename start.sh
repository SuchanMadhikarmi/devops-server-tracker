#!/bin/sh
cd "$(dirname "$0")"
[ -d node_modules ] || npm install
echo
echo "Starting DevOps Server Tracker. Open the address printed below (the port is set in config.json)."
echo "The first time, copy the one-time admin password printed below."
echo
node server.js
