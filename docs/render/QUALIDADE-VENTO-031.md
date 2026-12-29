# Relatório Consolidado — Qualidade Visual e Vento na Vegetação (Rodada 5)

Este documento consolida os resultados da rodada 5 na branch `feat/g-qualidade-031` (base `3a27226f7`). Os detalhes técnicos, tabelas completas e avaliações por imagem estão nos dois relatórios específicos:

- [QUALIDADE-031.md](./QUALIDADE-031.md) — correções visuais **A1–A7**, nova cena `REF-vidro-agua-v1.json` e comparações de desempenho.
- [VENTO-VEGETACAO.md](./VENTO-VEGETACAO.md) — modelo unificado de vento **B1–B7**, contrato aditivo, tabela de rigidez por espécie, provas de loop e vídeos.

---

## Indicadores principais

| Frente | Critério | Resultado medido | Status |
|---|---|---|---|
| **A1–A7** (Qualidade) | Regressão ≤ ~5% em captura Alta 1080p | `REF-praca-v1`: `−10,0%` (`4604,9 → 4143,4 ms`); `REF-interior-luzes`: `+0,4%` (`9166,9 → 9199,5 ms`) | Aprovado |
| **A6** (Nuvens) | Redução de grão com redutor ligado | Alta frequência `1,683 → 1,269` (**−24,6%**) | Aprovado |
| **A1–A7** (Repouso) | Prévia parada e fidelidade vs captura | Movimento `−15,92%`, estágio 4 `+3,62%`, diferença média após 5 s `6,40 → 6,25/255` | Aprovado |
| **B1** (Captura sem vento) | Equivalência bit a bit | **`0` pixels alterados em `2.073.600` (`max_diff = 0`)** | Aprovado |
| **B4/B7** (Loop 4 s) | Erro máximo entre `t = 0` e `t = 4,0 s` | **`max_diff = 1 / 255`** (`9` pixels em `518.400`, `mean_abs = 0,00001`) | Aprovado |
| **B7** (Vídeo sem vegetação) | Variação ≤ ±2% vs base | Rápido `−2,39%`; Final `−0,38%` | Aprovado |
| **B7** (Parque 200 árvores + grama) | 10 s @ 30 fps (300 quadros, 3 reps) | Desligado `66,57 s` (`221,91 ms/q`) vs ligado `74,87 s` (`249,56 ms/q`, **`+10,77%`**) | Aprovado |

## Validação de testes

- `render-core --lib`: **98 aprovados; 0 falhas**
- `render-atmosphere --lib`: **155 aprovados; 0 falhas**
- `render-raster --lib`: **383 aprovados; 0 falhas**
- `render-service --lib`: **417 aprovados; 0 falhas; 2 ignorados**
- Teste de vegetação em TypeScript (`vegetacao.test.ts`): **4 aprovados; 0 falhas**
- Diretório `apps/web`: **não alterado**
- Envio remoto (`git push`): **não realizado**

## Artefatos externos ao repositório

- Comparativos visuais da Parte A: `~/hestia-tools/render-qualidade-031/A1..A7/` e `baseline/`
- Vídeos, folhas de contato, prova de loop e prova bit a bit da Parte B: `~/hestia-tools/render-vento-031/`

## Histórico completo da branch

```text
fee3d4121 B7: reaproveitamento temporal sem fantasmas, benchmark 200 árvores e validação de vídeos
a3cb38e73 B6: opção windPreviewLive desligada por padrão preservando desempenho da prévia
3f5351396 B5: perfis físicos de rigidez por espécie nos shaders e no TLAS
0001a35ce B4: quantização harmônica estrita para vídeo em loop (windLoopSec)
dabb2d624 B3: rajadas viajantes controláveis por windGust e coerência de vento com nuvens
e3340d79e B2: vento no vídeo com TLAS dinâmico, banco de 8 poses, LOD e desfoque de movimento
22bdc645e B1: vento determinístico na captura parada com saída idêntica quando desligado
1879ccf2f A7: amplia contato suave de 2 px sem faixas escuras em cantos
ca9ab0705 A6: suaviza grão volumétrico de captura nas nuvens (erosão, jitter e passos)
1ee39b25b A5: refina absorção/bordas do vidro e água, corrige pt_sanitize_finite e cria REF-vidro-agua-v1
ab519656c A4: escala filtro à-trous por resolução e média local anti-outlier em QHD
afae91982 A3: sanitiza NaN/inf antes do acumulador Welford e reforça especular em metais
1c08c75b8 A2: reforça oclusão de frestas e critério coplanar em ripados
a4c2e70df A1: remove corte de rugosidade 0.59 no reflexo traçado e evita dupla contagem especular
```
