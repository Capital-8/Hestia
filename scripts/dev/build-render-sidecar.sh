#!/usr/bin/env bash
# Compila o sidecar do renderizador e o copia para os binarios do Tauri.
#
# Uso:
#   ./scripts/dev/build-render-sidecar.sh            # build + copia (idempotente)
#   ./scripts/dev/build-render-sidecar.sh --check    # so verifica (nao compila nem copia)
#   TARGET_TRIPLE=x86_64-unknown-linux-gnu ./scripts/dev/build-render-sidecar.sh
#
# Idempotente: se o binario ja esta no alvo e identico ao recem-compilado, nao reescreve
# (avisa "ja atualizado"). Sempre sai com 0 (pronto) ou 1 (algo faltou/quebrou).
# Nao usa sudo, nao commita, nao instala nada.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PAQUETE="render-service"
BIN="hestia-renderer"
CRATES="$ROOT/crates/render"
# Regra 5 do contrato: nada de `crates/*/target` dentro do repo. O alvo vai para o cache do usuário
# (ou para HESTIA_RENDER_TARGET_DIR, quando o CI/dev quiser fixar).
export CARGO_TARGET_DIR="${HESTIA_RENDER_TARGET_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/hestia-render-target}"
SAIDA="$CARGO_TARGET_DIR/release/$BIN"
BINARIES="$ROOT/desktop/src-tauri/binaries"
CONF="$ROOT/desktop/src-tauri/tauri.conf.json"
CHECK=0
if [ "${1:-}" = "--check" ]; then
  CHECK=1
fi

erro() { printf '\033[31m[ERRO]\033[0m %s\n' "$*" >&2; }
aviso() { printf '\033[33m[AVISO]\033[0m %s\n' "$*"; }
ok() { printf '\033[32m[OK]\033[0m %s\n' "$*"; }
info() { printf '[..] %s\n' "$*"; }

# 1. Ferramentas ---------------------------------------------------------------
for cmd in cargo rustc; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    erro "$cmd fora do PATH (instale via rustup: https://rustup.rs)."
    exit 1
  fi
done
if [ ! -d "$CRATES" ]; then
  erro "workspace Rust nao encontrado em $CRATES"
  exit 1
fi

# 2. Triple alvo ---------------------------------------------------------------
TRIPLE="${TARGET_TRIPLE:-$(rustc -vV | sed -n 's/^host: //p')}"
if [ -z "$TRIPLE" ]; then
  erro "nao consegui ler o triple host de \`rustc -vV\`"
  exit 1
fi
ALVO="$BINARIES/$BIN-$TRIPLE"
info "triple: $TRIPLE"
info "alvo:   $ALVO"
info "target: $CARGO_TARGET_DIR"

# 3. externalBin no tauri.conf.json -------------------------------------------
if [ -f "$CONF" ]; then
  if grep -q "\"binaries/$BIN\"" "$CONF"; then
    ok "tauri.conf.json declara bundle.externalBin = binaries/$BIN"
  else
    erro "tauri.conf.json nao declara \"binaries/$BIN\" em bundle.externalBin"
    exit 1
  fi
else
  aviso "$CONF nao existe - pulando a checagem de externalBin"
fi

mkdir -p "$BINARIES"

# 4. Checagem pura -------------------------------------------------------------
if [ "$CHECK" -eq 1 ]; then
  if [ -x "$ALVO" ]; then
    ok "sidecar presente e executavel: $ALVO ($(du -h "$ALVO" | cut -f1))"
    exit 0
  fi
  erro "sidecar ausente: $ALVO - rode ./scripts/dev/build-render-sidecar.sh"
  exit 1
fi

# 5. Build (idempotente: cargo nao recompila se estiver fresco) ----------------
info "cargo build --release -p $PAQUETE --bin $BIN"
if ! (cd "$CRATES" && cargo build --release -p "$PAQUETE" --bin "$BIN"); then
  erro "cargo build falhou - veja os erros acima (deps de build? \`sudo apt install build-essential pkg-config\`)"
  exit 1
fi
if [ ! -x "$SAIDA" ]; then
  erro "binario esperado nao existe: $SAIDA"
  exit 1
fi
ok "compilado: $SAIDA ($(du -h "$SAIDA" | cut -f1))"

# 6. Copia so quando muda ------------------------------------------------------
if [ -f "$ALVO" ] && cmp -s "$SAIDA" "$ALVO"; then
  ok "ja atualizado: $ALVO (nada a copiar)"
else
  cp -f "$SAIDA" "$ALVO"
  chmod +x "$ALVO"
  ok "copiado para $ALVO"
fi

# 7. Aviso sobre outros triples (evita confusao em maquinas diferentes) --------
OUTROS=$(find "$BINARIES" -maxdepth 1 -type f -name "$BIN-*" ! -name "$BIN-$TRIPLE" -printf '%f ' 2>/dev/null || true)
if [ -n "${OUTROS// }" ]; then
  aviso "outros binarios em binaries/ (nao usados por este host): $OUTROS"
fi

ok "sidecar pronto para \`npx tauri dev\` / \`npx tauri build\`"
exit 0
