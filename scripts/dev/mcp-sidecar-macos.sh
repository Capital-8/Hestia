#!/usr/bin/env bash
# Gera a ponte MCP nos três arquivos que o pacote universal do macOS exige (arm64, x86_64 e universal)
# e confere que o universal responde nas duas arquiteturas. Só roda no macOS com Apple Silicon.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

versao="$(node -p process.version)"
nome="node-${versao}-darwin-x64"
pasta="$(mktemp -d)"
trap 'rm -rf "$pasta"' EXIT
curl -fsSL --retry 3 -o "$pasta/$nome.tar.gz" "https://nodejs.org/dist/${versao}/${nome}.tar.gz"
curl -fsSL --retry 3 -o "$pasta/SHASUMS256.txt" "https://nodejs.org/dist/${versao}/SHASUMS256.txt"
(cd "$pasta" && grep "  ${nome}.tar.gz\$" SHASUMS256.txt | shasum -a 256 -c -)
tar -xzf "$pasta/$nome.tar.gz" -C "$pasta"
export HESTIA_MCP_NODE_X64="$pasta/$nome/bin/node"

for triple in aarch64-apple-darwin x86_64-apple-darwin universal-apple-darwin; do
  TARGET_TRIPLE="$triple" node scripts/dev/build-mcp-sidecar.mjs
done

bin=desktop/src-tauri/binaries/hestia-mcp
lipo "$bin-aarch64-apple-darwin" -verify_arch arm64
lipo "$bin-x86_64-apple-darwin" -verify_arch x86_64
lipo "$bin-universal-apple-darwin" -verify_arch arm64 x86_64
pedido='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"ci","version":"1"}}}'
for arq in arm64 x86_64; do
  codesign --verify --strict --architecture "$arq" "$bin-universal-apple-darwin"
  resposta="$(printf '%s\n' "$pedido" | arch "-$arq" "$bin-universal-apple-darwin")"
  [[ "$resposta" == *'"name":"hestia-mcp"'* ]] || { echo "::error::a ponte MCP não respondeu em $arq: $resposta"; exit 1; }
  echo "[OK] ponte MCP responde em $arq"
done
