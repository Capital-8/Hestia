#!/usr/bin/env bash
# Atalho para o script multiplataforma da ponte MCP (Linux/macOS).
# Uso: ./scripts/dev/build-mcp-sidecar.sh [--check]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
exec node "$ROOT/scripts/dev/build-mcp-sidecar.mjs" "$@"
