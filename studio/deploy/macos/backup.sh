#!/usr/bin/env bash
# Consistent backup of the database, encryption key, projects and skills.
# Keep the encryption key with the database: without it, stored API keys can't be decrypted.
#
#   ./deploy/macos/backup.sh            → ~/AtlasBackups/atlas-YYYYmmdd-HHMMSS.tar.gz
#   Schedule daily:  crontab -e  →  15 3 * * * /path/to/studio/deploy/macos/backup.sh
set -euo pipefail
DATA_DIR="${ATLAS_DATA_DIR:-$HOME/.atlas-studio}"
OUT_DIR="${ATLAS_BACKUP_DIR:-$HOME/AtlasBackups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
TMP="$(mktemp -d)"
mkdir -p "$OUT_DIR"
# SQLite online backup (safe while the server is running).
sqlite3 "$DATA_DIR/atlas.db" ".backup '$TMP/atlas.db'"
cp "$DATA_DIR/master.key" "$TMP/" 2>/dev/null || true
tar -czf "$OUT_DIR/atlas-$STAMP.tar.gz" -C "$TMP" . -C "$DATA_DIR" workspaces skills
rm -rf "$TMP"
# Keep the 14 most recent backups.
ls -1t "$OUT_DIR"/atlas-*.tar.gz | tail -n +15 | xargs rm -f
echo "$OUT_DIR/atlas-$STAMP.tar.gz"
