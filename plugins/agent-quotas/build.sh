#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npm run --silent build
dest="${ALAS_APP_SUPPORT_DIR:-$HOME/Library/Application Support/Alas}/Plugins/dev.agent-quotas.alas"
mkdir -p "$dest"
cp plugin.json dist/plugin.js "$dest/"
echo "Installed to $dest"
