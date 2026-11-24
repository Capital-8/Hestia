# Bancada de comparação com o Blender (W23a)

Régua externa de qualidade e tempo: monta a nossa cena no Blender 4.5 (Cycles em CPU e EEVEE), mede o tempo de parede, iguala a exposição e compara a imagem com a do Hestia por
`scripts/render-compare/` (SSIM, ΔE00, histograma). O Blender não é redistribuído nem versionado:
o binário é externo e passado por `--blender` (nenhum caminho fixo no repositório).

## Uso

```sh
# modo seco: só gera os arquivos (sem --blender)
node scripts/render-benchmark/blender/rodar.mjs \
  --cena tests/render/reference/scenes/REF-praca-v1.json --shot S1-frontal \
  --settings caso.json --out /tmp/bench/S1

# renderiza, mede e compara (binário fora do repositório)
node scripts/render-benchmark/blender/rodar.mjs ... --out /tmp/bench/S1 \
  --blender <binario-do-blender> --nossa /tmp/nossas/S1.png
```

`--settings` aceita o RenderSettings (`{atmosphere}`) ou o `case.json`; ausente, usa 21/mar 15:00,
São Paulo, UTC−3. Também: `--amostras` (Cycles, 64), `--sem-denoise` (padrão OIDN ligado),
`--eevee-amostras` (64), `--exposicao-ev` (EV do Cycles, −4), `--repeticoes` (3 medidas + 1
descartada), `--threads`, `--tempo-limite` (s por execução), `--sem-curva`, `--shots` e `--nossa`.
Códigos: 0 ok; 1 uso/IO; 2 o Blender falhou ou não gravou o PNG.

## Saídas

`preparado/montar_cena.py` + `preparado/preparo.json`; `blender/<shot>-<motor>-rN.png` e a oficial `<shot>-<motor>.png` (última medida); `comparacao/cycles-exposicao.png` + `metrics.json`/`report.html` do
`render-compare`; `curva/<shot>-ciclos-*.png`; `relatorio.json` e `relatorio.md`. O relatório traz
versão do Blender, amostras, resolução, tempos (mediana de 3, primeira descartada), métricas, o
fator global de exposição e a curva ΔE00 × tempo (8, 16, 32, 64 e 128 contra 512 amostras).

## Convenções e limites

- Cena em metros, Z para cima; `positions`/`indices`/`normals` do snapshot (normais viram custom
  split normals); `roughness = max(1 − gloss, 2e-4)` e metalness direto, como o render.
- Textura de cor só quando o arquivo existe; senão fica a cor. `uvSource: mesh` usa os UVs (V
  invertido para a convenção de topo-esquerda); `world` é aproximado por coordenadas de objeto.
- Sol do painel (`sunPosition.ts`, NOAA simplificado): `azimuteProjeto = azimuteSolar +
  trueNorthOffset` e `sun_rotation = −azimuteProjeto` no céu Nishita (conferido no código do Cycles:
  `sun_dir = (−cos(elev)·sin(rot), cos(elev)·cos(rot), sin(elev))`), com disco solar.
- Cycles: CPU, semente 42, amostragem adaptativa desligada, `view_transform = Standard`; a imagem
  leva UM fator global de exposição (mínimos quadrados na luminância linear, pixels não recortados)
  antes do SSIM/ΔE. EEVEE entra só no tempo e depende de EGL headless; sem ele, a falha fica no relatório.
- Limitações: céu físico diferente por construção, tone map (ACES × Standard), materiais sem
  emissivo/mapas/overrides/luzes artificiais/sem terreno de fallback, sem pós (DOF, bloom, vinheta, TAA) e o sol do céu em GPU do Hestia
  ainda derivado do arco de F1 — confira as sombras antes de dar nota. A lista completa vai no
  `relatorio.md`.

## Testes (só CPU)

```sh
node --test scripts/render-benchmark/blender/*.test.mjs
~/hestia-tools/pesado.sh npx eslint scripts/render-benchmark/blender
```

Valores literais: cubo de 1 m (8 `v`, 12 faces, `[1, 0, 0]`, roughness 0,5) no texto gerado; sol do
equinócio no Equador ao meio-dia ≈ 90° (±1,5°); exposição 137→188; relatório escrito e relido. O
Blender NÃO é executado nos testes.
