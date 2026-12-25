#!/bin/bash
# Installs Switchboard on a Mac so that it starts by itself and stays running.
#
#   ./scripts/install-mac.sh
#
# It needs no administrator password. It will:
#   1. find Node.js, or download the official build into ~/.switchboard/node
#   2. install Switchboard's dependencies
#   3. register a background service that starts at login and restarts if it stops
#   4. print the address to open and, on first install, the password
#
# The service keeps running after you close the browser. A task started in
# Switchboard continues on this Mac. A bot lives on this same Mac: one job,
# its own rules and work log. Open Tasks or Bots here, or from your phone
# over the Tailscale address scripts/tunnel-mac.sh describes.
#
# Optional settings (put them before the command). Running this again keeps the
# ones you used last time, unless you give new ones:
#   PORT=4747               the port to listen on
#   HOST=127.0.0.1          127.0.0.1 = this Mac only (use a tunnel or Tailscale
#                           to reach it from elsewhere); 0.0.0.0 = your whole network
#   SWITCHBOARD_DATA=...    where chats, keys and logs are kept (default ~/.switchboard)
set -euo pipefail

LABEL="com.switchboard.app"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=saved-settings.sh
. "$APP_DIR/scripts/saved-settings.sh"
PLIST="$SERVICE_PLIST"
LOG="$DATA_DIR/logs/switchboard.log"
NODE_LINE="latest-v22.x"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
note() { printf '  %s\n' "$*"; }
die() { printf '\n\033[31mStopped: %s\033[0m\n' "$*" >&2; exit 1; }

node_ok() {
  # True when the given node exists and is version 20 or newer.
  [ -x "$1" ] && [ "$("$1" -p 'Number(process.versions.node.split(".")[0]) >= 20' 2>/dev/null)" = "true" ]
}

find_node() {
  local candidate
  for candidate in "$DATA_DIR/node/bin/node" "$(command -v node 2>/dev/null || true)" /opt/homebrew/bin/node /usr/local/bin/node; do
    if [ -n "$candidate" ] && node_ok "$candidate"; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  return 1
}

install_node() {
  local arch sums file sha tmp
  case "$(uname -m)" in
    arm64) arch="arm64" ;;
    x86_64) arch="x64" ;;
    *) die "This Mac's processor ($(uname -m)) is not one Node.js publishes a build for." ;;
  esac
  note "Node.js 20 or newer was not found, so the official build is being downloaded from nodejs.org."
  sums="$(curl -fsSL "https://nodejs.org/dist/$NODE_LINE/SHASUMS256.txt")" || die "Could not reach nodejs.org. Check the internet connection and run this again."
  # Pick the line whose file name ends with this Mac's build.
  file="$(printf '%s\n' "$sums" | awk -v suf="-darwin-$arch.tar.gz" 'substr($2, length($2) - length(suf) + 1) == suf { print $2 }')"
  sha="$(printf '%s\n' "$sums" | awk -v suf="-darwin-$arch.tar.gz" 'substr($2, length($2) - length(suf) + 1) == suf { print $1 }')"
  [ -n "$file" ] && [ -n "$sha" ] || die "Could not find a Node.js build for this Mac in nodejs.org's list."
  tmp="$(mktemp -d)"
  curl -fL --progress-bar -o "$tmp/$file" "https://nodejs.org/dist/$NODE_LINE/$file" || die "The Node.js download failed."
  # Refuse a download that does not match the checksum nodejs.org publishes.
  printf '%s  %s\n' "$sha" "$tmp/$file" | shasum -a 256 -c - >/dev/null || die "The Node.js download did not match its published checksum, so it was not installed."
  rm -rf "$DATA_DIR/node"
  mkdir -p "$DATA_DIR/node"
  tar -xzf "$tmp/$file" -C "$DATA_DIR/node" --strip-components=1
  rm -rf "$tmp"
  note "Installed ${file%.tar.gz} into $DATA_DIR/node"
}

write_plist() {
  # $1 = path to node. Paths are XML-escaped in case a folder name has an ampersand.
  local node="$1" esc
  esc() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
  cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(esc "$node")</string>
    <string>$(esc "$APP_DIR/server/index.js")</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$(esc "$APP_DIR")</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOST</key>
    <string>$(esc "$HOST")</string>
    <key>PORT</key>
    <string>$(esc "$PORT")</string>
    <key>SWITCHBOARD_DATA</key>
    <string>$(esc "$DATA_DIR")</string>
    <key>PATH</key>
    <string>$(esc "$(dirname "$node")"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>$(esc "$LOG")</string>
  <key>StandardErrorPath</key>
  <string>$(esc "$LOG")</string>
</dict>
</plist>
PLIST
}

# Lets the plist be checked on any system: scripts/install-mac.sh --print-plist /path/to/node
if [ "${1:-}" = "--print-plist" ]; then
  write_plist "${2:-/usr/local/bin/node}"
  exit 0
fi

[ "$(uname -s)" = "Darwin" ] || die "This installer is for macOS. On Linux or a cloud host, use the Dockerfile or run: npm ci --omit=dev && npm start"
[ "$(id -u)" != "0" ] || die "Run this as your normal user, without sudo, so Switchboard runs with your account and not as the system administrator."

say "Installing Switchboard from $APP_DIR"
mkdir -p "$DATA_DIR/logs" "$HOME/Library/LaunchAgents"
chmod 700 "$DATA_DIR"

NODE="$(find_node || true)"
if [ -z "$NODE" ]; then
  install_node
  NODE="$DATA_DIR/node/bin/node"
  node_ok "$NODE" || die "Node.js was downloaded but will not run on this Mac."
fi
note "Using Node.js $("$NODE" -v) at $NODE"

say "Installing dependencies"
(
  cd "$APP_DIR"
  PATH="$(dirname "$NODE"):$PATH" npm ci --omit=dev --no-audit --no-fund
) || die "Installing dependencies failed. The lines above say why."

say "Registering the background service"
write_plist "$NODE" > "$PLIST"
plutil -lint "$PLIST" >/dev/null || die "The service file did not pass macOS's own check."
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST" || die "macOS refused to register the service. Try logging out and back in, then run this again."
launchctl kickstart -k "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true

printf '  Waiting for it to start'
STARTED=""
for _ in $(seq 1 40); do
  if curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then STARTED="yes"; break; fi
  printf '.'
  sleep 0.5
done
printf '\n'
[ -n "$STARTED" ] || die "Switchboard did not start. Its log is at $LOG (see the last lines with: tail -n 40 \"$LOG\")."

say "Switchboard is running."
note "Open:      http://localhost:$PORT"
if [ -f "$DATA_DIR/initial-password.txt" ]; then
  note "Password:  $(cat "$DATA_DIR/initial-password.txt")"
  note "           Change it under Settings > Security; this starter password is then erased."
else
  note "Password:  the one you already set."
fi
note "Data:      $DATA_DIR"
note "Log:       $LOG"

cat <<'TIPS'

For a Mac that should serve this around the clock:
  - It starts when you log in. For it to come back by itself after a restart or
    power cut, turn on automatic login: System Settings > Users & Groups >
    "Automatically log in as".
  - Stop the Mac sleeping (asks for your Mac password):
        sudo pmset -a sleep 0 disksleep 0 autorestart 1
  - The first time a command reaches into Documents, Desktop or Downloads,
    macOS asks whether "node" may. Say yes for the folders you want reachable.

A task keeps running after you close the browser. This service is the host,
so the work stays on this Mac. Open the Tasks list at the address above.
From your phone, use the Tailscale address:
        ./scripts/tunnel-mac.sh        (walks you through the choices)

When a task finishes, its reply is in the project library.

The same service checks in each morning, and again every few hours. Claude
reads open tasks and any account you have connected, and messages you only
when something needs you. A send, a payment, or a delete waits until you
approve it. API calls stop for the day at the spend ceiling in Settings
(the default is $25). The gap between checks stays a few hours.

A bot is on this same Mac. Each one has one job, its own rules, and a dated
work log. Your name, timezone, and standing preferences are shared. A routine
is a scheduled task on that same clock. From your phone, open Bots at the
Tailscale address above. API keys stay in the key file on this Mac.

To remove it:
        ./scripts/uninstall-mac.sh
TIPS
