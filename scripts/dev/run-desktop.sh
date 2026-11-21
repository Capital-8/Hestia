#!/usr/bin/env bash
# Sobe o Hestia desktop para teste manual do render.
# Uso: scripts/dev/run-desktop.sh
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export PATH="/home/dennylson/.local/opt/node/node-v26.13.1-linux-x64/bin:$PATH"
TRIPLE="$(rustc -vV | sed -n 's/^host: //p')"
SIDECAR="$ROOT/desktop/src-tauri/binaries/hestia-renderer-$TRIPLE"

cd "$ROOT"

if [ ! -x "$SIDECAR" ]; then
  echo "[run-desktop] sidecar ausente; compilando..."
  bash scripts/dev/build-render-sidecar.sh
fi

echo "[run-desktop] gerando front (apps/web/dist)..."
npm run build

echo "[run-desktop] subindo Tauri (a janela do Hestia deve abrir)..."
cd desktop
# Alguns drivers AMD/WebKit precisam disto para não abrir o webview em branco.
export WEBKIT_DISABLE_DMABUF_RENDERER="${WEBKIT_DISABLE_DMABUF_RENDERER:-1}"
exec npx tauri dev
