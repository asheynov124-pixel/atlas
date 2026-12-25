#!/bin/bash
# Stops Switchboard and removes its background services from this Mac.
# Your chats, saved keys and logs are left alone unless you pass --delete-data.
set -euo pipefail

# The data folder is read from the service file, so before that is removed.
# shellcheck source=saved-settings.sh
. "$(dirname "${BASH_SOURCE[0]}")/saved-settings.sh"

[ "$(uname -s)" = "Darwin" ] || { echo "This script is for macOS."; exit 1; }

for label in com.switchboard.app com.switchboard.tunnel; do
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null && echo "Stopped $label" || true
  rm -f "$HOME/Library/LaunchAgents/$label.plist"
done
echo "Switchboard no longer starts on this Mac."

if [ "${1:-}" = "--delete-data" ]; then
  [ -d "$DATA_DIR" ] || { echo "There is no data folder at $DATA_DIR, so nothing was deleted."; exit 1; }
  printf 'Delete the folder %s and everything in it, with every chat, saved API key and log? Type "delete" to confirm: ' "$DATA_DIR"
  read -r answer || answer=""
  if [ "$answer" = "delete" ]; then
    rm -rf "$DATA_DIR"
    echo "Deleted $DATA_DIR"
  else
    echo "Left $DATA_DIR in place."
  fi
else
  # The service file is gone now, so a folder of your own has to be named again.
  FOLDER=""
  [ "$DATA_DIR" = "$HOME/.switchboard" ] || FOLDER="SWITCHBOARD_DATA=$(printf '%q' "$DATA_DIR") "
  echo "Your data is still in $DATA_DIR. To erase it too, run: $FOLDER$0 --delete-data"
fi
