#!/usr/bin/env bash
# Make a backup now: database, encryption key, projects, skills and plugins.
# Atlas Studio also does this by itself every night (Settings → Backups).
#
#   ./deploy/macos/backup.sh            → ~/AtlasBackups/atlas-YYYYmmdd-HHMMSS.tar.gz
#
# Older backups are deleted only if a number to keep is chosen in Settings → Backups.
set -euo pipefail
cd "$(dirname "$0")/../.."
exec node --disable-warning=ExperimentalWarning --import tsx src/server/backup-cli.ts backup
