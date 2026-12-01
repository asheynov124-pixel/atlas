#!/usr/bin/env bash
# Expose Atlas Studio securely at https://<hostname> with a Cloudflare Tunnel.
# No ports are opened on your router; Cloudflare terminates HTTPS.
#
#   ./deploy/macos/tunnel.sh atlas.yourdomain.com
#
# Requires a domain on Cloudflare (free plan is fine).
set -euo pipefail
HOST="${1:-}"
PORT="${ATLAS_PORT:-7777}"
NAME="atlas-studio"
if [[ -z "$HOST" ]]; then
  echo "Usage: $0 atlas.yourdomain.com"
  exit 1
fi

command -v cloudflared >/dev/null 2>&1 || brew install cloudflared

if [[ ! -f "$HOME/.cloudflared/cert.pem" ]]; then
  echo "A browser window will open — pick the domain to authorise."
  cloudflared tunnel login
fi

cloudflared tunnel list | grep -q " $NAME " || cloudflared tunnel create "$NAME"
TUNNEL_ID="$(cloudflared tunnel list | awk -v n="$NAME" '$2==n {print $1}')"
cloudflared tunnel route dns "$NAME" "$HOST" || true

mkdir -p "$HOME/.cloudflared"
cat > "$HOME/.cloudflared/config.yml" <<EOF
tunnel: $TUNNEL_ID
credentials-file: $HOME/.cloudflared/$TUNNEL_ID.json
ingress:
  - hostname: $HOST
    service: http://127.0.0.1:$PORT
    originRequest:
      # Long research and build runs stream over SSE; don't cut them off.
      connectTimeout: 30s
      keepAliveTimeout: 10m
  - service: http_status:404
EOF

# Run the tunnel as a background service that survives reboots.
sudo cloudflared service install || true
sudo launchctl kickstart -k system/com.cloudflare.cloudflared 2>/dev/null || true

cat <<EOF

Tunnel ready: https://$HOST

Next:
  1. Re-run the installer with your public URL so links and deployed apps use it:
       ATLAS_PUBLIC_URL=https://$HOST ./deploy/macos/install.sh
  2. (Recommended) Add Cloudflare Access in front of the dashboard for a second lock:
     Zero Trust → Access → Applications → Self-hosted → $HOST
       • Policy "Owner": Allow → your email (one-time PIN)
       • Bypass these paths so published apps and agent APIs stay public:
           $HOST/apps/*      $HOST/api/app-runtime/*      $HOST/api/public/*
EOF
