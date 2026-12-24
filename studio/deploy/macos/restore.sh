#!/usr/bin/env bash
# Put a backup back. Nothing is deleted: the data it replaces is moved to a "before-restore" folder.
#
#   ./deploy/macos/restore.sh ~/AtlasBackups/atlas-YYYYmmdd-HHMMSS.tar.gz
set -euo pipefail
[[ -f "${1:-}" ]] || { echo "Usage: $0 <backup file>"; exit 1; }
FILE="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
cd "$(dirname "$0")/../.."
LABEL="com.atlas.studio"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"
PORT="${ATLAS_PORT:-7777}"

start() { if [[ -f "$PLIST" ]]; then launchctl bootstrap "$DOMAIN" "$PLIST"; fi; }

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
trap start EXIT
# Never swap the files underneath a running server.
for _ in {1..20}; do
  curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/api/health" 2>/dev/null || STOPPED=1
  [[ -n "${STOPPED:-}" ]] && break
  sleep 1
done
[[ -n "${STOPPED:-}" ]] || { echo "Atlas Studio is still running, so nothing was restored."; exit 1; }
node --disable-warning=ExperimentalWarning --import tsx src/server/backup-cli.ts restore "$FILE"
