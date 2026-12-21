#!/bin/sh
# Generates Sanctum.xcodeproj from project.yml. Needs XcodeGen (brew install xcodegen).
set -e
cd "$(dirname "$0")/.."
export SANCTUM_BUNDLE_ID="${SANCTUM_BUNDLE_ID:-app.sanctum.vault}"
export SANCTUM_TEAM_ID="${SANCTUM_TEAM_ID:-}"
xcodegen generate --spec project.yml
