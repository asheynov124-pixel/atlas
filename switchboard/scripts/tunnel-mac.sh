#!/bin/bash
# Makes Switchboard on this Mac reachable from your other devices.
#
#   ./scripts/tunnel-mac.sh             explain the choices
#   ./scripts/tunnel-mac.sh quick       a temporary public link, for testing (no account)
#   ./scripts/tunnel-mac.sh permanent chat.example.com
#                                       a permanent address on a domain you have at Cloudflare
#   ./scripts/tunnel-mac.sh stop        turn the permanent tunnel off
#
# Switchboard itself keeps listening only on this Mac (127.0.0.1); the tunnel
# is the one door in, and everything through it is encrypted (HTTPS).
set -euo pipefail

# shellcheck source=saved-settings.sh
. "$(dirname "${BASH_SOURCE[0]}")/saved-settings.sh"
LABEL="com.switchboard.tunnel"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
TUNNEL_NAME="switchboard"
BIN_DIR="$DATA_DIR/bin"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
note() { printf '  %s\n' "$*"; }
die() { printf '\n\033[31mStopped: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || die "This script is for macOS."

find_cloudflared() {
  local candidate
  for candidate in "$(command -v cloudflared 2>/dev/null || true)" "$BIN_DIR/cloudflared" /opt/homebrew/bin/cloudflared /usr/local/bin/cloudflared; do
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then printf '%s' "$candidate"; return 0; fi
  done
  return 1
}

get_cloudflared() {
  local arch tmp
  if command -v brew >/dev/null 2>&1; then
    note "Installing cloudflared with Homebrew."
    brew install cloudflared >/dev/null
    return
  fi
  case "$(uname -m)" in
    arm64) arch="arm64" ;;
    x86_64) arch="amd64" ;;
    *) die "No cloudflared build exists for this Mac's processor." ;;
  esac
  note "Downloading cloudflared (Cloudflare's tunnel program) from its official GitHub releases."
  tmp="$(mktemp -d)"
  curl -fL --progress-bar -o "$tmp/cloudflared.tgz" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-$arch.tgz" || die "The download failed."
  mkdir -p "$BIN_DIR"
  tar -xzf "$tmp/cloudflared.tgz" -C "$BIN_DIR"
  chmod +x "$BIN_DIR/cloudflared"
  rm -rf "$tmp"
}

# Points the address at the tunnel. An address that is already in use is only
# taken over when the owner types its name.
route_address() {
  local host="$1" result answer=""
  if result="$("$CF" tunnel route dns "$TUNNEL_NAME" "$host" 2>&1)"; then
    printf '%s\n' "$result"
    return 0
  fi
  printf '%s\n' "$result" >&2
  printf '%s' "$result" | grep -qi "already exists" || die "Cloudflare did not accept the address. The lines above say why."
  say "$host is already in use"
  note "It has a DNS record at Cloudflare. A website or service may be using it, and"
  note "that stops working if the address moves to Switchboard. The old record is not"
  note "saved here, so copy it from Cloudflare's dashboard first (DNS > Records)."
  printf '  Type %s to replace it, or press Return to stop: ' "$host"
  read -r answer || true
  [ "$answer" = "$host" ] || die "Nothing was changed for $host. Choose another address, for example chat.example.com."
  "$CF" tunnel route dns --overwrite-dns "$TUNNEL_NAME" "$host"
}

require_running() {
  curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 || die "Switchboard is not answering on port $PORT. Run ./scripts/install-mac.sh first."
}

case "${1:-help}" in
  quick)
    require_running
    CF="$(find_cloudflared || true)"
    if [ -z "$CF" ]; then get_cloudflared; CF="$(find_cloudflared)" || die "cloudflared was not installed."; fi
    say "Opening a temporary public link"
    note "Look for the https://....trycloudflare.com address below. It works until you"
    note "press Control-C or close this window, and it changes every time. Anyone with"
    note "the link reaches the sign-in page, so use a strong Switchboard password."
    echo
    exec "$CF" tunnel --no-autoupdate --url "http://127.0.0.1:$PORT"
    ;;

  permanent)
    HOSTNAME_WANTED="${2:-}"
    [ -n "$HOSTNAME_WANTED" ] || die "Say which address to use, for example: $0 permanent chat.example.com (the domain must be on your Cloudflare account)."
    case "$HOSTNAME_WANTED" in *[!A-Za-z0-9.-]*|*..*|.*|*.) die "\"$HOSTNAME_WANTED\" is not a valid host name." ;; esac
    require_running
    CF="$(find_cloudflared || true)"
    if [ -z "$CF" ]; then get_cloudflared; CF="$(find_cloudflared)" || die "cloudflared was not installed."; fi

    if [ ! -f "$HOME/.cloudflared/cert.pem" ]; then
      say "Sign in to Cloudflare"
      note "A browser window opens. Sign in and choose the domain to use. This is a one-time step."
      "$CF" tunnel login
    fi

    say "Creating the tunnel"
    if ! "$CF" tunnel list 2>/dev/null | awk '{print $2}' | grep -qx "$TUNNEL_NAME"; then
      "$CF" tunnel create "$TUNNEL_NAME"
    else
      note "A tunnel named \"$TUNNEL_NAME\" already exists; reusing it."
    fi
    TUNNEL_ID="$("$CF" tunnel list 2>/dev/null | awk -v n="$TUNNEL_NAME" '$2 == n { print $1 }')"
    [ -n "$TUNNEL_ID" ] || die "Could not read the tunnel's id from cloudflared."
    route_address "$HOSTNAME_WANTED"

    mkdir -p "$DATA_DIR/logs"
    cat > "$DATA_DIR/tunnel.yml" <<YAML
tunnel: $TUNNEL_ID
credentials-file: $HOME/.cloudflared/$TUNNEL_ID.json
ingress:
  - hostname: $HOSTNAME_WANTED
    service: http://127.0.0.1:$PORT
  - service: http_status:404
YAML

    cat > "$PLIST" <<PLISTXML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$CF</string>
    <string>tunnel</string>
    <string>--no-autoupdate</string>
    <string>--config</string>
    <string>$DATA_DIR/tunnel.yml</string>
    <string>run</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>$DATA_DIR/logs/tunnel.log</string>
  <key>StandardErrorPath</key>
  <string>$DATA_DIR/logs/tunnel.log</string>
</dict>
</plist>
PLISTXML
    plutil -lint "$PLIST" >/dev/null || die "The tunnel's service file did not pass macOS's own check."
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$PLIST"

    say "Done."
    note "Switchboard is at:  https://$HOSTNAME_WANTED"
    note "Give it a minute the first time while the address spreads across the internet."
    note "The tunnel starts with this Mac and reconnects by itself. Its log: $DATA_DIR/logs/tunnel.log"
    note "Tip: in Cloudflare's dashboard, Zero Trust > Access can put a second lock"
    note "(a one-time code to your email) in front of this address, at no cost."
    ;;

  stop)
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    rm -f "$PLIST"
    echo "The permanent tunnel is off. Switchboard is reachable only on this Mac again."
    ;;

  *)
    cat <<HELP

Three ways to reach Switchboard from somewhere other than this Mac:

  1. PRIVATE, AND THE SAFEST: Tailscale (free for personal use)
     Install Tailscale on this Mac and on your phone or laptop, sign both into
     the same account, then run on this Mac:
         tailscale serve --bg $PORT
     It prints an https address that only your own devices can open. Nothing
     is exposed to the public internet. This is the one to pick if you are
     the only person who will ever use it.
     A task keeps running on this Mac after you close the browser. From your
     phone, open the Tasks list at that address. A finished reply is in the
     project library. The same Mac also runs the morning check, and the
     checks every few hours after it. A message appears only when something
     needs you. A bot is on this same Mac, and you open it at that same
     address. Each bot has one job, its own rules, and a dated work log.

  2. A TEMPORARY PUBLIC LINK, for trying things out (no account needed):
         $0 quick

  3. A PERMANENT PUBLIC ADDRESS on your own domain (free; the domain must be
     on a Cloudflare account):
         $0 permanent chat.example.com
     Use an address nothing else is on. If it is already in use, you are asked
     before its DNS record is replaced.

Whichever you choose, the Switchboard password is what guards your chats, your
saved API keys and the terminal. Make it a long one (Settings > Security).

HELP
    ;;
esac
