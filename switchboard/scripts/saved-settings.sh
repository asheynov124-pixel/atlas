# Read by the other scripts in this folder; it does nothing when run by itself.
#
# Sets PORT, HOST and DATA_DIR. A setting given with the command wins. Without
# one, the installed service keeps the value it already has, and a first
# install gets the default.
SERVICE_PLIST="$HOME/Library/LaunchAgents/com.switchboard.app.plist"

saved_setting() {
  # The installer writes each value on the line after its name.
  [ -f "$SERVICE_PLIST" ] || return 0
  sed -n "/<key>$1<\/key>/{n;s/^[[:space:]]*<string>\(.*\)<\/string>[[:space:]]*\$/\1/p;}" "$SERVICE_PLIST" |
    sed -e 's/&lt;/</g' -e 's/&gt;/>/g' -e 's/&amp;/\&/g'
}

PORT="${PORT:-$(saved_setting PORT)}"
PORT="${PORT:-4747}"
HOST="${HOST:-$(saved_setting HOST)}"
HOST="${HOST:-127.0.0.1}"
DATA_DIR="${SWITCHBOARD_DATA:-$(saved_setting SWITCHBOARD_DATA)}"
DATA_DIR="${DATA_DIR:-$HOME/.switchboard}"
