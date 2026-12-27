#!/usr/bin/env bash
# Atlas Studio — install as an always-on service on a Mac (e.g. a Mac mini).
#
#   cd studio && ./deploy/macos/install.sh
#
# What it does:
#   1. Checks for Node.js 22.13+ (installs it with Homebrew if you let it).
#   2. Installs dependencies and builds the web app.
#   3. Registers a LaunchAgent so Atlas starts at login, restarts if it crashes,
#      and keeps running when you close the terminal.
#   4. Prints the next steps for a Cloudflare Tunnel (secure access from anywhere).
set -euo pipefail

cd "$(dirname "$0")/../.."
APP_DIR="$(pwd)"
LABEL="com.atlas.studio"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs/AtlasStudio"
PORT="${ATLAS_PORT:-7777}"
DATA_DIR="${ATLAS_DATA_DIR:-$HOME/.atlas-studio}"

bold() { printf "\033[1m%s\033[0m\n" "$1"; }
ok() { printf "  \033[32m✓\033[0m %s\n" "$1"; }

bold "Atlas Studio installer"

# 1. Node.js
need_node() {
  command -v node >/dev/null 2>&1 || return 0
  node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?1:0)' && return 0 || return 1
}
if need_node; then
  if command -v brew >/dev/null 2>&1; then
    read -r -p "Node.js 22.13+ is required. Install it with Homebrew now? [Y/n] " yn
    if [[ "${yn:-Y}" =~ ^[Yy]$ ]]; then brew install node; else echo "Install Node.js 22.13+ from https://nodejs.org and re-run."; exit 1; fi
  else
    echo "Node.js 22.13+ is required. Install it from https://nodejs.org (or install Homebrew) and re-run."
    exit 1
  fi
fi
NODE_BIN="$(command -v node)"
ok "Node $(node -v) at $NODE_BIN"

# 2. Dependencies + build
npm ci --no-audit --no-fund || npm install --no-audit --no-fund
npm run install-browser || echo "The app tester's browser couldn't be installed. Everything else works; try again later with: npm run install-browser"
npm run build
ok "Built the web app"

# 3. LaunchAgent
mkdir -p "$LOG_DIR" "$HOME/Library/LaunchAgents" "$DATA_DIR"
sed -e "s#__APP_DIR__#$APP_DIR#g" \
    -e "s#__NODE__#$NODE_BIN#g" \
    -e "s#__PATH__#$(dirname "$NODE_BIN"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin#g" \
    -e "s#__LOG_DIR__#$LOG_DIR#g" \
    -e "s#__PORT__#$PORT#g" \
    -e "s#__DATA_DIR__#$DATA_DIR#g" \
    -e "s#__PUBLIC_URL__#${ATLAS_PUBLIC_URL:-}#g" \
    deploy/macos/com.atlas.studio.plist.template > "$PLIST"
chmod 600 "$PLIST"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
launchctl enable "gui/$(id -u)/$LABEL"
ok "Installed LaunchAgent $LABEL (auto-start, auto-restart)"

sleep 3
if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null; then
  ok "Atlas Studio is running → http://localhost:$PORT"
else
  echo "  Atlas didn't answer yet. Check the log: tail -f $LOG_DIR/atlas.log"
fi

cat <<EOF

$(bold "Keep the Mac awake and recovering on its own")
  System Settings → Energy → turn on “Prevent automatic sleeping when the display is off”
  and “Start up automatically after a power failure”. Or from Terminal:
    sudo pmset -a sleep 0 disksleep 0 autorestart 1 womp 1

$(bold "Reach it from anywhere (recommended: Cloudflare Tunnel — no open ports)")
    ./deploy/macos/tunnel.sh atlas.yourdomain.com
  Then set ATLAS_PUBLIC_URL=https://atlas.yourdomain.com and re-run this installer.

$(bold "Run Hermes locally for free (optional)")
    brew install ollama && brew services start ollama && ollama pull hermes3

$(bold "Useful commands")
  Logs:     tail -f $LOG_DIR/atlas.log
  Restart:  launchctl kickstart -k gui/\$(id -u)/$LABEL
  Stop:     launchctl bootout gui/\$(id -u)/$LABEL
  Update:   ./deploy/macos/update.sh
  Backup:   ./deploy/macos/backup.sh   (also runs by itself every night)
  Restore:  ./deploy/macos/restore.sh <backup file>
EOF
