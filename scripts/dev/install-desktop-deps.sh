#!/usr/bin/env bash
# Dependências de sistema para rodar o Hestia desktop (Tauri + WebKitGTK + sidecar).
# Rodar uma vez:  sudo bash scripts/dev/install-desktop-deps.sh
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Este script precisa de root: sudo bash $0" >&2
  exit 1
fi

apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y \
  build-essential curl wget file pkg-config patchelf \
  libdbus-1-dev libssl-dev \
  libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libsoup-3.0-dev \
  libayatana-appindicator3-dev \
  libxdo-dev \
  vulkan-tools pciutils

echo
echo "OK — dependências instaladas."
echo "Agora, como usuário normal:"
echo "  cd desktop && npm ci"
echo "  node scripts/dev/check-render-env.mjs --desktop"
