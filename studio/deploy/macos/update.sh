#!/usr/bin/env bash
# Pull the latest code, rebuild, back up, and restart the service.
set -euo pipefail
cd "$(dirname "$0")/../.."
./deploy/macos/backup.sh >/dev/null || echo "(backup skipped)"
git pull --ff-only
npm ci --no-audit --no-fund || npm install --no-audit --no-fund
npm run build
launchctl kickstart -k "gui/$(id -u)/com.atlas.studio"
echo "Updated and restarted. Logs: tail -f ~/Library/Logs/AtlasStudio/atlas.log"
