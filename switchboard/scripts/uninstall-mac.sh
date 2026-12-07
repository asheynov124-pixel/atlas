#!/bin/bash
# Stops Switchboard and removes its background services from this Mac.
# Your chats, saved keys and logs are left alone unless you pass --delete-data.
set -euo pipefail

DATA_DIR="${SWITCHBOARD_DATA:-$HOME/.switchboard}"

[ "$(uname -s)" = "Darwin" ] || { echo "This script is for macOS."; exit 1; }

for label in com.switchboard.app com.switchboard.tunnel; do
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null && echo "Stopped $label" || true
  rm -f "$HOME/Library/LaunchAgents/$label.plist"
done
echo "Switchboard no longer starts on this Mac."

if [ "${1:-}" = "--delete-data" ]; then
  printf 'Delete every chat, saved API key and log in %s? Type "delete" to confirm: ' "$DATA_DIR"
  read -r answer
  if [ "$answer" = "delete" ]; then
    rm -rf "$DATA_DIR"
    echo "Deleted $DATA_DIR"
  else
    echo "Left $DATA_DIR in place."
  fi
else
  echo "Your data is still in $DATA_DIR. To erase it too, run: $0 --delete-data"
fi
