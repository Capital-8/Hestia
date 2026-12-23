#!/usr/bin/env bash
# Um comando para testar o Assistente local: sobe app + bridge, abre o navegador já com o token.
# Uso: bash scripts/ia/assistente.sh
# Opcional: scripts/ia/ponte-local.env (HESTIA_AGENT_TOKEN, HESTIA_AGENT_PORT, HESTIA_CHAT_*)
set -euo pipefail
cd "$(dirname "$0")/../.."

# Chave da IA fora da pasta do projeto (gravada por guardar-chave-ia.sh, permissão 600).
if [ -f "$HOME/.config/hestia-ia/ponte.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$HOME/.config/hestia-ia/ponte.env"
  set +a
fi

if [ -f scripts/ia/ponte-local.env ]; then
  set -a
  # shellcheck disable=SC1091
  . scripts/ia/ponte-local.env
  set +a
fi

PORTA_APP="${HESTIA_APP_PORT:-5173}"
PORTA_AGENTE="${HESTIA_AGENT_PORT:-8791}"
TOKEN="${HESTIA_AGENT_TOKEN:-dev-local-hestia-token}"

if ! command -v npx >/dev/null 2>&1; then
  echo "npx não encontrado; instale Node 20+." >&2
  exit 1
fi

limpar() {
  trap - INT TERM EXIT
  [ -n "${PID_APP:-}" ] && kill "$PID_APP" 2>/dev/null || true
  [ -n "${PID_PONTE:-}" ] && kill "$PID_PONTE" 2>/dev/null || true
  [ -n "${PID_SLEEP:-}" ] && kill "$PID_SLEEP" 2>/dev/null || true
  wait 2>/dev/null || true
}
trap limpar INT TERM EXIT

echo "[assistente] app  : http://127.0.0.1:${PORTA_APP}/?agent=1&port=${PORTA_AGENTE} (token não exibido)"
echo "[assistente] ponte: ws://127.0.0.1:${PORTA_AGENTE}/agent"

# Bridge (stdin aberto por um sleep; o bridge encerra quando o stdin fecha).
sleep infinity | \
  HESTIA_TRANSPORT=ws \
  HESTIA_AGENT_PORT="$PORTA_AGENTE" \
  HESTIA_AGENT_TOKEN="$TOKEN" \
  npx vite-node tools/hestia-mcp/src/main.ts &
PID_PONTE=$!

# App (Vite).
npm run dev -w @hestia/web -- --host 127.0.0.1 --port "$PORTA_APP" --strictPort &
PID_APP=$!

# Espera a porta do app responder (até ~30 s).
for _ in $(seq 1 60); do
  if timeout 1 bash -c "</dev/tcp/127.0.0.1/${PORTA_APP}" 2>/dev/null; then break; fi
  sleep 0.5
done

URL="http://127.0.0.1:${PORTA_APP}/?agent=1&token=${TOKEN}&port=${PORTA_AGENTE}"
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" >/dev/null 2>&1 || true
elif command -v open >/dev/null 2>&1; then
  open "$URL" >/dev/null 2>&1 || true
fi

echo
echo "[assistente] abra: http://127.0.0.1:${PORTA_APP}/?agent=1&port=${PORTA_AGENTE} (o token fica só no endereço aberto)"
echo "[assistente] no painel, clique em ‘Configurar’ para escolher o provedor e colar a chave (só no bridge)."
echo "[assistente] Ctrl+C encerra app e bridge."

wait
