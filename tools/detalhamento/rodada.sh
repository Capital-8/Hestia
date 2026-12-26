#!/bin/bash
# Gera uma rodada completa: desenhos de todas as vigas de teste + pares com as referências.
#   tools/detalhamento/rodada.sh <pasta-da-rodada> [--cor]
set -e
R="$1"; shift
REF=/home/dennylson/hestia-tools/referencias-detalhamento-030/imagens
cd "$(dirname "$0")/../.."
npx vite-node tools/detalhamento/render.mts -- "$R" "$@" > /dev/null
node scripts/par-detalhamento.mjs "$R/V2-ficha.png" $REF/viga-elevacao-armadura/foto-01.png "$R/par-elevacao-cortes.png"
node scripts/par-detalhamento.mjs "$R/V2-ficha.png" $REF/viga-elevacao-armadura/foto-02.png "$R/par-elevacao-cortes-2.png"
node scripts/par-detalhamento.mjs "$R/V3-corte-A.png" $REF/viga-cortes-transversais/foto-02.png "$R/par-corte-T.png"
node scripts/par-detalhamento.mjs "$R/V1-ganchos.png" $REF/formas-dobras-ganchos/foto-02.png "$R/par-ganchos.png"
node scripts/par-detalhamento.mjs "$R/V1-simbologia.png" $REF/formas-dobras-ganchos/foto-01.png "$R/par-simbologia.png"
