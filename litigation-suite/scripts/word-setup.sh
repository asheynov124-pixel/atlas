#!/bin/zsh
# Loads the task pane into Word on a Mac, against the fictional sample matter. Run from the litigation-suite folder.
# It installs the project's packages, creates a certificate for https://localhost that this Mac trusts (Microsoft's own
# developer tool; macOS will ask for your password once), registers the pane with Word, and starts the local service.
set -e
npm install
npm run sample
npm run build:addin
npx --yes office-addin-dev-certs install
mkdir -p "$HOME/Library/Containers/com.microsoft.Word/Data/Documents/wef"
cp addin/manifest.xml "$HOME/Library/Containers/com.microsoft.Word/Data/Documents/wef/litigation-suite.xml"
echo "\nRegistered. Quit and reopen Word, open 'sample-matter/Plaintiff SUMF.docx', then Insert > Add-ins > My Add-ins > Developer Add-ins > Litigation Suite.\nLeave this window open; press Control-C to stop.\n"
MATTER_DIR=sample-matter PORT=3443 TLS_CERT="$HOME/.office-addin-dev-certs/localhost.crt" TLS_KEY="$HOME/.office-addin-dev-certs/localhost.key" npm run serve
