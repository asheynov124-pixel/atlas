#!/bin/zsh
# Double-click to start the Litigation Suite on this Mac. The first run sets everything up (a few minutes, and macOS
# asks for your password once); later runs start in seconds. Close this window, or press Control-C, to stop it.
cd "$(dirname "$0")" || exit 1
say_step() { print -P "\n%B$1%b"; }
fail() { print -P "\n%F{red}$1%f\n"; read -k1 "?Press any key to close."; exit 1; }
command -v node >/dev/null || fail "Node.js is not installed. Install it from https://nodejs.org (the LTS button), then double-click this file again."

MATTER="${1:-$PWD/sample-matter}"
CERTS="$HOME/.office-addin-dev-certs"
WEF="$HOME/Library/Containers/com.microsoft.Word/Data/Documents/wef"

if [ ! -d node_modules ]; then say_step "First run: installing (about two minutes)…"; npm install --no-audit --no-fund || fail "Install failed. Check your internet connection and try again."; fi
if [ ! -d sample-matter ]; then say_step "Building the practice matter (Rivera v. Township of Eastfield)…"; npm run -s sample || fail "Could not build the practice matter."; fi
if [ ! -f addin/dist/taskpane.js ] || [ addin/taskpane.ts -nt addin/dist/taskpane.js ]; then npm run -s build:addin || fail "Could not build the Word panel."; fi
if [ ! -f "$CERTS/localhost.crt" ]; then
  say_step "Creating a certificate so Word trusts this computer's own address. macOS will ask for your password."
  npx --yes office-addin-dev-certs install || fail "The certificate was not installed. Word needs it; run this file again to retry."
fi
if [ -d "$(dirname "$WEF")" ] && ! cmp -s addin/manifest.xml "$WEF/litigation-suite.xml"; then
  mkdir -p "$WEF" && cp addin/manifest.xml "$WEF/litigation-suite.xml" && WORD_NEW=1
fi

# The AI key lives in the macOS Keychain, never in a file. Leave it blank to run without AI.
KEY="$(security find-generic-password -a "$USER" -s litigation-suite-claude-key -w 2>/dev/null)"
if [ -z "$KEY" ] && [ ! -f .no-ai ]; then
  say_step "AI features (optional)"
  print "Paste your Claude API key from console.anthropic.com and press Return.\nIt is stored in your Mac's Keychain. Press Return with nothing typed to run without AI."
  read -s "KEY?Key: "; print
  if [ -n "$KEY" ]; then security add-generic-password -U -a "$USER" -s litigation-suite-claude-key -w "$KEY" || fail "Could not save the key to the Keychain."; else touch .no-ai; fi
fi
if [ -n "$KEY" ]; then export LS_MODEL_PROVIDER=anthropic ANTHROPIC_API_KEY="$KEY"; fi
CL="$(security find-generic-password -a "$USER" -s litigation-suite-courtlistener -w 2>/dev/null)"
if [ -z "$CL" ] && [ ! -f .no-citator ]; then
  say_step "Citator and research (optional)"
  print "Paste your free CourtListener API token (courtlistener.com > Profile > API) and press Return.\nPress Return with nothing typed to skip."
  read -s "CL?Token: "; print
  if [ -n "$CL" ]; then security add-generic-password -U -a "$USER" -s litigation-suite-courtlistener -w "$CL" || fail "Could not save the token to the Keychain."; else touch .no-citator; fi
fi
[ -n "$CL" ] && export COURTLISTENER_TOKEN="$CL"

say_step "Litigation Suite is starting."
print "Matter folder: $MATTER"
print "PDF workspace: opens in your browser in a moment (https://localhost:3443/workspace.html)"
print "Word: Insert > Add-ins > My Add-ins > Developer Add-ins > Litigation Suite${WORD_NEW:+  (quit and reopen Word first; it was just registered)}"
[ -n "$KEY" ] && print -P "%F{yellow}AI is on with your personal Claude key. Use it on the practice matter and public filings only, not client documents.%f"
(sleep 3; open "https://localhost:3443/workspace.html") &
MATTER_DIR="$MATTER" PORT=3443 TLS_CERT="$CERTS/localhost.crt" TLS_KEY="$CERTS/localhost.key" npm run -s serve || fail "The service stopped. If it says the address is in use, the suite is already running in another window."
