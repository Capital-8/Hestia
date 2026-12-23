#!/usr/bin/env bash
# Ponte local do Hestia para teste em localhost (docs/ia/TESTE-LOCAL.md).
# Sobe o bridge MCP (stdio) + servidor WS do agente na mesma máquina.
# Uso: bash scripts/ia/ponte-local.sh
# Variáveis (opcionais): HESTIA_AGENT_PORT, HESTIA_AGENT_TOKEN, HESTIA_CHAT_*.
set -euo pipefail
cd "$(dirname "$0")/../.."

# Chave da IA fora da pasta do projeto (gravada por guardar-chave-ia.sh, permissão 600).
if [ -f "$HOME/.config/hestia-ia/ponte.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$HOME/.config/hestia-ia/ponte.env"
  set +a
fi

# Configuração local opcional (fora do git). Arquivo vence o ambiente.
if [ -f scripts/ia/ponte-local.env ]; then
  set -a
  # shellcheck disable=SC1091
  . scripts/ia/ponte-local.env
  set +a
fi

export HESTIA_TRANSPORT="${HESTIA_TRANSPORT:-ws}"
export HESTIA_AGENT_PORT="${HESTIA_AGENT_PORT:-8791}"
export HESTIA_AGENT_TOKEN="${HESTIA_AGENT_TOKEN:-dev-local-hestia-token}"

echo "[ponte] WS em ws://127.0.0.1:${HESTIA_AGENT_PORT}/agent" >&2
echo "[ponte] token: configurado (não exibido)" >&2
echo "[ponte] chat configurado: $([ -n "${HESTIA_CHAT_MODEL:-}" ] && [ -n "${HESTIA_CHAT_API_KEY:-}" ] && echo sim || echo nao)" >&2

exec npx vite-node tools/hestia-mcp/src/main.ts
