# Relatório de Qualidade Visual — Rodada 5 (Parte A)

**Branch:** `feat/g-qualidade-031` (base `3a27226f7`)  
**Artefatos visuais:** `~/hestia-tools/render-qualidade-031/` (`baseline/`, `A1/`..`A7/`)  
**Protocolo de medição:** 1 processo gráfico por vez, 3 repetições em modo liberação, mediana registrada.

---

## 1. Resumo das correções (A1–A7)

| Item | Commit | Causa identificada | Correção aplicada | Evidência visual e numérica | Nota honesta (0–10) |
|---|---|---|---|---|---|
| **A1** — Corte de rugosidade > 0,59 | `a4c2e70df` | Os shaders de reflexo traçado em repouso e de composição limitavam o reflexo especular a rugosidade `0,59` (início do esmaecimento em `0,38`) e o passe de indireta somava especular novamente. | Limite ampliado de `0,59` para `0,92` (esmaecimento a partir de `0,74`) em `idle_rt.wgsl` e `ssr_composite.wgsl`; eliminação de dupla contagem especular em `ddgi_composite.wgsl` (`*(1.0 - idle.traced_specular)`); espera limpa de compilação em `ceu_demo.rs`. | Portão da garagem (rugosidade `0,72`): prévia `[53.5, 62.8, 73.1]` → `[58.2, 68.3, 79.8]` (captura `[61.9, 71.7, 81.7]`). Pasta `~/hestia-tools/render-qualidade-031/A1/`. | **8,0 / 10** — aproxima bem o brilho difuso da prévia com a captura sem criar ruído extra. |
| **A2** — Ripados e frestas com suavização temporal | `1c08c75b8` | O portão coplanar largo permitia mistura através de quinas em ripados finos e desligava o preenchimento acima do antigo limite de rugosidade. | Portão de normal endurecido (`dot >= 0,72`, expoente `24`) e liberação de preenchimento em `idle_rt.wgsl`; oclusão de microfrestas e visibilidade de céu em `ssr_composite.wgsl`. | Pasta `~/hestia-tools/render-qualidade-031/A2/` (`ripado_antes_depois.png`, `ripado_prev_vs_capt.png`); tempo de repouso sem variação (`32,0 s` vs `32,0 s` em A1). | **7,5 / 10** — frestas ficaram mais definidas e próximas da captura, ainda com leve suavização em ângulos rasantes. |
| **A3** — Pontos queimados, valores inválidos e reflexos granulados | `afae91982` (refinado em `1ee39b25b`) | Valores não finitos podiam contaminar o acumulador incremental de média/variância; piso baixo de amostragem especular em metais e verniz deixava granulação nos reflexos. | Sanitização finita (`pt_sanitize_finite` / `pt_sanitize_rgb` / `pt_safe_normalize`) antes do acumulador em `pathtrace.wgsl` e na saída de `idle_rt.wgsl`; piso especular elevado para `0,55` apenas em metais e verniz (`metal > 0,5 \|\| coat > 0,35`). | Pixels pretos na prévia diurna `100 → 46` (**−54%**); captura noturna `vitrine_b` `36,9 s → 35,8 s` (**−3,0%**); `vitrine_d` pixels pretos `72631 → 65742` (captura) e `177815 → 148807` (prévia). Pasta `~/hestia-tools/render-qualidade-031/A3/`. | **8,0 / 10** — removeu pontos pretos e granulação metálica sem penalizar cenas noturnas. |
| **A4** — Manchas em alta resolução (2560×1440) | `ab519656c` | Passos largos fixos do filtro espacial em níveis cobriam área física menor em 2560×1440, formando manchas onduladas; proteção de pico usava apenas o pixel central. | Escala dos passos largos (`stride >= 4`) por `clamp(w / 1280, 1, 2)` e média axial de 4 vizinhos com sanitização no nível base (`stride == 1`) em `idle_rt.wgsl`. | Pasta `~/hestia-tools/render-qualidade-031/A4/` (`qhd_antes_depois.png`, `qhd_prev_vs_capt.png`); pixels pretos em 2560×1440 `293 → 240`; repouso `62,1 s → 65,9 s`. | **8,0 / 10** — fachada e garagem ficaram uniformes sem manchas de nuvem em alta resolução. |
| **A5** — Vidro, água e nova cena de referência | `1ee39b25b` | Falta de escurecimento angular de absorção nas bordas do vidro e limite angular frouxo na refração da água. | Absorção angular do vidro (`pt_glass_tint_view` em `pathtrace.wgsl` e lei correspondente em `alpha_ssr.wgsl`); índice `1,333` e piso de cosseno `0,45` em `alpha.wgsl`; criação de cena procedural dedicada. | Cena `tests/render/reference/scenes/REF-vidro-agua-v1.json` (38 entidades, 1308 triângulos) e captura em `~/hestia-tools/render-qualidade-031/A5/ref_vidro_agua_captura.png` além de `vitrine_a` e `vitrine_d`. | **8,2 / 10** — vidro reflete e transmite com borda natural; piscina exibe ondulação e degraus submersos com nitidez. |
| **A6** — Grão nas nuvens com redutor de ruído ligado | `ca9ab0705` | Comparação com redutor ligado vs desligado comprovou que o grão nascia no próprio shader volumétrico de nuvens (erosão de alta frequência, variação de passo e poucos passos de luz em baixa densidade). | Suavização da erosão de alta frequência, do desvio inicial de marcha e dos passos de luz em baixa densidade em `clouds.wgsl`. | Métrica de alta frequência nas nuvens: `1,683 → 1,269` (**−24,6% de grão**). Pasta `~/hestia-tools/render-qualidade-031/A6/` (`nuvens_on_vs_off.png`, `nuvens_antes_depois.png`). | **8,0 / 10** — nuvens ficaram mais macias e contínuas mantendo o recorte natural da silhueta. |
| **A7** — Sombras suaves e oclusão de contato | `1879ccf2f` | O contato fino de 1 pixel gerava marca escura em quinas ou era discreto demais em encontros de parede e piso. | Raio suave de 2 pixels (`0,002..0,09 m`, piso `0,52`) em `pathtrace.wgsl` e ajuste do peso da oclusão ambiental (`0,45 → 0,55`) em `ddgi_composite.wgsl`. | Pasta `~/hestia-tools/render-qualidade-031/A7/` (`interior_contato_crop.png`, `ref_interior_alta_1080p_antes_depois.png`, `ref_praca_alta_1080p_antes_depois.png`). | **8,0 / 10** — cantos e encontros ganharam profundidade suave sem faixas pretas artificiais. |

---

## 2. Desempenho comparativo (3 repetições, mediana)

### 2.1 Captura Alta 1920×1080 (`captura_perfil`, modo frio)

| Cena | Etapa | Base (ms) | A7 (ms) | Delta |
|---|---|---:|---:|---:|
| `REF-praca-v1.json` | **Total geral** | 4604,9 | 4143,4 | **−10,0%** |
| `REF-praca-v1.json` | traçado | 2513,6 | 2309,8 | −8,1% |
| `REF-praca-v1.json` | nuvens | 394,9 | 343,6 | −13,0% |
| `REF-praca-v1.json` | redução de ruído | 542,6 | 494,2 | −8,9% |
| `REF-praca-v1.json` | pós-processamento | 36,4 | 33,4 | −8,2% |
| `REF-interior-luzes.json` | **Total geral** | 9166,9 | 9199,5 | **+0,4%** |
| `REF-interior-luzes.json` | traçado | 7021,4 | 7053,7 | +0,5% |
| `REF-interior-luzes.json` | nuvens | 421,9 | 445,0 | +5,5% |
| `REF-interior-luzes.json` | redução de ruído | 520,9 | 532,6 | +2,2% |
| `REF-interior-luzes.json` | pós-processamento | 34,6 | 32,3 | −6,6% |

> Nota: na primeira repetição de `REF-praca-v1` após recompilação fria dos shaders houve pico único na etapa `prévia granulada` (21342,8 ms), sem reflexo na mediana nem nas repetições 2 e 3 (`4143,4 ms` e `4078,2 ms`).

### 2.2 Vídeo sem vegetação (`REF-praca-v1.json`, 1280×720 @ 30 fps, 90 quadros)

| Modo | Base (s) | Atual (s) | ms/quadro (Atual) | Delta |
|---|---:|---:|---:|---:|
| Rápido (2 amostras) | 22,550 | 22,010 | 244,6 | **−2,39%** |
| Final (16 amostras) | 262,270 | 261,270 | 2903,0 | **−0,38%** |

### 2.3 Prévia interativa e repouso (`vitrine_c_rua_dia`, 1280×720)

| Métrica | Base | Atual | Delta |
|---|---:|---:|---:|
| Movimento (120 q @ 640×360) | 15,08 ms (66,30 q/s) | 12,68 ms (78,90 q/s) | **−15,92%** |
| Estágio 4 (repouso) | 57,19 ms | 59,26 ms | **+3,62%** |
| Captura fria inicial (720p) | 12071,40 ms | 12225,00 ms | +1,27% |
| Captura no clique (nuvens quentes) | 10438,50 ms | 10420,70 ms | **−0,17%** |
| Captura quente 720p (64 amostras) | 6830,70 ms | 6838,90 ms | +0,12% |
| Diferença média vs captura após 5 s | 6,40 / 255 | 6,25 / 255 | **−2,34%** |

Todos os deltas permanecem dentro do limite de **~5%**, com ganho líquido em `REF-praca-v1`, movimento interativo e fidelidade de repouso.

---

## 3. Cenas e testes criados / verificados

- Cena procedural de vidro e água: `tests/render/reference/scenes/REF-vidro-agua-v1.json`
- Gerador procedural: `tests/render/reference/generate-vidro-agua.mjs`
- Suíte de testes unitários dos crates tocados:
  - `render-core --lib`: **98 aprovados; 0 falhas**
  - `render-atmosphere --lib`: **155 aprovados; 0 falhas**
  - `render-raster --lib`: **383 aprovados; 0 falhas**
  - `render-service --lib`: **417 aprovados; 0 falhas; 2 ignorados**
- Falha pré-existente conhecida (fora do escopo da rodada 5): `idle_superficie_naga::guia_e_memoria_esparsa_do_traco_cabem_em_qhd` (já presente na base `3a27226f7`).

---

## 4. Histórico de commits (Parte A)

```text
1879ccf2f A7: amplia contato suave de 2 px sem faixas escuras em cantos
ca9ab0705 A6: suaviza grão volumétrico de captura nas nuvens (erosão, jitter e passos)
1ee39b25b A5: refina absorção/bordas do vidro e água, corrige pt_sanitize_finite e cria REF-vidro-agua-v1
ab519656c A4: escala filtro à-trous por resolução e média local anti-outlier em QHD
afae91982 A3: sanitiza NaN/inf antes do acumulador Welford e reforça especular em metais
1c08c75b8 A2: reforça oclusão de frestas e critério coplanar em ripados
a4c2e70df A1: remove corte de rugosidade 0.59 no reflexo traçado e evita dupla contagem especular
```
