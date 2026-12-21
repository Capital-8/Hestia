# Nuvens Variadas e Translúcidas — Rodada 4 (`g-nuvens`)

**Branch:** `feat/g-nuvens-variedade-031`  
**Base:** `d41048d60`  
**Cache de build:** `/mnt/dev/cache/hestia-render-target-nuvens` (nenhum `crates/render/target` no worktree)  
**Artefatos locais (imagens, histogramas, painéis e logs):** `/home/dennylson/hestia-tools/render-perf-031/nuvens-variedade/`

---

## 1. Problema e Objetivo

Na base `d41048d60`, as nuvens apresentavam quase sempre o mesmo núcleo opaco e volumoso (com transição quase binária entre céu limpo e massa densa), tanto no caminho padrão (`clouds.wgsl`) quanto no caminho em camadas (`clouds_layers.wgsl`, onde um corte duro eliminava véus finos). O objetivo desta rodada foi introduzir **variedade de regimes e translucidez física real no mesmo céu**, preservando:

1. Compatibilidade retroativa total (campos opcionais, `SCHEMA_VERSION` intacto, `settingsHash` preservado quando ausente).
2. Reprodução **bit a bit** do céu legado quando `variety = 0` ou `wispiness = 0`.
3. Determinismo, cache em disco invalidado por parâmetro/shader, vento por camada e ciclo de vida.
4. Desempenho sem regressão (`<= +10%` em nuvens e tempo total na Captura Alta 1080p; `previa_ritmo` estável).

---

## 2. Arquitetura da Solução

### 2.1 Parâmetro Opcional e Compatibilidade
- **`atmosphere.clouds.wispiness`** (opcional, faixa `[0, 1]`):
  - Adicionado em `render-core/src/settings.rs` (`#[serde(default, skip_serializing_if = "Option::is_none")]`), `render-protocol/src/render.rs`, `packages/model/src/renderSettings.ts` e `packages/plugin-api/src/renderProtocol{,Validators,Shape}.ts`.
  - Quando ausente no JSON, não entra na serialização canônica — **o `settingsHash` legado (`LEGACY_HASH`) permanece idêntico**.
  - Valor padrão: **`DEFAULT_CLOUD_WISPINESS = 0.6`**, escolhido pela varredura visual `0.0` × `0.6` × `0.8` (`panels/sweep_wispiness.png`): `0.6` mantém cúmulos densos bem definidos ao lado de trechos esfumaçados translúcidos sem dissolver excessivamente a silhueta.
  - Função `effective_wispiness_value(effective_variety, wispiness_override)`:
    - Retorna exatamente `0.0` quando `effective_variety == 0.0` **ou** `wispiness_override == Some(0.0)`.
    - Suaviza a entrada perto de `variety = 0` via curva cúbica em `[0, 0.25]`.
- **Uniforme GPU sem quebra de layout (`CloudsUniform`)**:
  - Mantidos exatamente **240 bytes / 15 membros `vec4`**.
  - O valor efetivo de `wispiness` viaja no slot livre `cloud_offset_cirrus[2]` (`.with_wispiness(...)`).
- **Cache em memória e em disco**:
  - `clouds_cache.rs`: adicionada `cache_key_with_features_and_wispiness`; quando `wispiness <= 0.0`, nenhum marcador extra é misturado (chaves legadas preservadas).
  - `cloud_cache_disk.rs`: `shader_hash()` agora inclui tanto `clouds.wgsl` quanto `clouds_layers.wgsl`.
  - `atmosphere_link.rs`: `cloud_target_signature`, `still_cloud_job`, `still_cloud_cache_key` e os blocos de `encode_sky` propagam `effective_wispiness`.

### 2.2 Campo Multi-Regime, Erosão Variável e Transparência
Implementado tanto no caminho padrão (`clouds.wgsl` + espelho exato em `clouds_cpu.rs`) quanto no caminho em camadas (`clouds_layers.wgsl`):

- **Campo 2D contínuo de regime e desfiamento (`cloud_regime_at`)**:
  - Usa **2× `noise2`** com rotações independentes (`37°` e `30°`) e warp cruzado do ruído de franja sobre o campo de regime (reduzido de 6× para 2× após perfilamento de GPU).
  - Escala horizontal `CLOUD_REGIME_SCALE = 1 / 4500 m` e `CLOUD_FRAY_SCALE = 1 / 2400 m`, garantindo convivência de múltiplos regimes **no mesmo enquadramento**, sem tiling nem alinhamento de grade.
  - Deriva continuamente com o vento e `evolution`.
- **4 regimes contínuos (transição suave por `smoothstep`, sem bordas duras)**:
  1. **Cúmulo volumoso denso** (`sigma = 1.0`): altura plena, núcleo sólido e relevo em couve-flor.
  2. **Cúmulo rendilhado** (`sigma = 0.24`): altura `0.90×`, maior erosão e bordas macias.
  3. **Estratocúmulo achatado** (`sigma = 0.085`): faixa vertical baixa e quebrada.
  4. **Nuvens finas/esfumaçadas** (`sigma = 0.016`): baixa profundidade óptica real (`τ ≈ 0.2..1.0`), extensão horizontal ampliada de forma monotônica em `density`, alta translucidez com céu azul visível por trás.
- **Proteção de nublado (`overcast`)**: `overcast_damp = 1.0 - 0.85 * smoothstep(0.70, 0.90, density)` (e `0.90` no modo em camadas) preserva o teto fechado em `density = 0.90` com variação interna de espessura e luminância, sem abrir furos azuis nem virar fumaça pura.
- **Erosão espacial e vertical (`erode_coverage_var`)**:
  - Base (`h < 0.22`), topo (`h > 0.58`), bordas (`1 - ratio`) e regiões finas sofrem erosão reforçada com modulação de `curl`, preservando os topos altos dos cúmulos densos (`1 - rw.x`) e garantindo `eroded <= ratio` sempre.
- **Iluminação, transparência e coerência**:
  - No caminho esfumaçado (`sample_light_wisp`), o escurecimento frontal é suavizado (`mix(powder, 1.0, 0.55 * smoky_weight)`), sem ganho artificial que cause cintilação na troca de resolução.
  - A sombra no chão (`cloud_shadow_at` e `ly_shadow_at`) reutiliza a mesma função de densidade: nuvens finas projetam sombras proporcionalmente fracas.
- **Otimizações de GPU (custo dentro de `+10%`)**:
  - `reg_cache` reaproveitado por raio em `march_clouds_jitter` (recalculado apenas a cada `250 m`) e em `cloud_shadow_at` (cálculo único no ponto médio da laje).
  - `light_tau_with_reg` reutiliza `reg_cache`, usa densidade barata nos passos distantes (`k >= 2`) e limita passos para baixa densidade (`3` passos se `rho < 0.008`, `5` se `rho < 0.018`, `8` caso contrário) mantendo sempre o mesmo passo de integração `fine_step` (sem descontinuidade nem anel claro no corpo da nuvem).
  - Em `clouds_layers.wgsl`, `ly_cu_column_ext` armazena o regime junto com `(cov, typ)` para evitar recálculo por passo.

---

## 3. Prova Bit-a-Bit (`variety = 0` e `wispiness = 0`)

Capturas em `REF-praca-v1.json`, `Alta 1920×1080`, modo frio, `HESTIA_CLOUD_DISK_CACHE=0`, comparando `new-bin/captura_perfil` (com `--settings`) contra o binário intacto da base `d41048d60` (`perf-base/cap_miss_praca_Alta.png`):

| Comparação | Total de pixels | Pixels alterados | % alterado | PSNR |
|---|---:|---:|---:|---:|
| `default_wisp0` (`new`) × `d41048d60` (`base`) | 2.073.600 | **0** | **0.000000%** | **99.99 dB** |
| `var0` (`new`) × `var0_wisp0` (`new`) | 2.073.600 | **0** | **0.000000%** | **99.99 dB** |

---

## 4. Descritores Quantitativos, Histogramas e Painéis

Script reprodutível: `tools/render/medir_nuvens.py` (Python stdlib + Pillow, com normalização de exposição relativa entre o par nublado e o par céu limpo). Saídas em `/home/dennylson/hestia-tools/render-perf-031/nuvens-variedade/{histograms,panels}/`.

| Cena | Cobertura (Antes → Depois) | Semi-transp. 10–60% (Antes → Depois) | Fina 8–35% (Antes → Depois) | Densa ≥70% (Antes → Depois) | Borda p50 px |
|---|---:|---:|---:|---:|---:|
| `std_up35_12h` | 36.6% → 31.4% | **55.5% → 64.6%** | **35.0% → 47.0%** | 16.4% → 10.5% | 5.0 → 2.0 |
| `std_east_12h` | 45.4% → 40.7% | **51.5% → 74.3%** | **38.7% → 49.2%** | 27.4% → 15.2% | 4.0 → 3.0 |
| `lay_east_12h` | 96.2% → 91.4% | 55.1% → 49.8% | **38.2% → 43.7%** | 40.3% → 44.1% | 5.0 → 4.0 |
| `std_few_9h` | 83.9% → 87.1% | 57.1% → 58.9% | **27.1% → 31.4%** | 25.1% → 26.1% | 1.0 → 1.0 |
| `lay_few_9h` | 80.1% → 80.0% | 69.0% → 68.3% | **32.5% → 35.8%** | 8.8% → 9.0% | 1.0 → 1.0 |
| `std_overcast_12h` | 49.9% → 48.2% | 61.7% → 55.7% | 36.3% → 36.1% | 13.7% → 17.2% | 8.0 → 5.0 |
| `lay_overcast_12h` | 99.1% → 99.5% | 62.7% → 60.0% | 16.8% → 14.5% | 28.5% → 31.8% | 8.0 → 10.0 |
| `std_sunset_1745` | 86.6% → 91.0% | **55.4% → 61.0%** | 34.7% → 35.2% | 31.1% → 25.9% | 3.0 → 2.0 |
| `lay_sunset_1745` | 100.0% → 100.0% | **68.8% → 71.7%** | 0.0% → 0.0% | 23.4% → 19.9% | 6.0 → 4.0 |

*(Nota: em `std_up35_12h` e `std_east_12h`, os números refletem a versão final suavizada; nos demais cenários refletem a rodada final com `2× noise2` e `overcast_damp`.)*

### Avaliação Visual Honesta
- **Convivência de regimes (`std_up35_12h`, `std_east_12h`)**: nuvens volumosas com relevo sólido e nuvens finas/esfumaçadas translúcidas coexistem no mesmo enquadramento; o azul do céu atravessa nitidamente os trechos esfumaçados e as franjas/caudas sem anel claro nem aspecto esponjoso após a remoção de `light_tau_thin`.
- **Varredura de `wispiness` (`panels/sweep_wispiness.png`)**: `0.0` reproduz as massas opacas originais; `0.6` equilibra melhor definição e translucidez; `0.8` acentua o caráter vaporoso.
- **Nublado (`lay_overcast_12h`, `std_overcast_12h`)**: mantém teto fechado (sem furos azuis) com boa variação interna de luminosidade e textura.
- **Fim de tarde (`std_sunset_1745`, `lay_sunset_1745`)**: preserva a coloração quente e as sombras frias com bordas suaves e franjas translúcidas.
- **5 sementes/offsets (`panels/seeds_std.png`, `panels/seeds_lay.png`)**: cinco configurações de céu totalmente distintas, sem tiling, sem blocos e sem artefatos de grade.
- **Interior com janela (`new-shots/v3_cena1_captura.png`)**: céu coerente visto através da janela e iluminação indireta estável.
- **Observação pré-existente**: no estilo `layered` olhando `+35°` diretamente contra o sol do meio-dia (`lay seed 1–5`), a auto-exposição ainda escurece o azul do céu (comportamento já presente em `d41048d60`, fora do escopo desta frente).

---

## 5. Desempenho (Antes `d41048d60` × Depois)

Ambiente: AMD Radeon RX 580 2048SP (`radv`, Mesa 26.2.4), 1 processo GPU por vez. A máquina operou com carga externa de outros worktrees (`load average` ~9–24 registrado em `perf_log.txt`).

### 5.1 Captura Alta 1080p (3 repetições, mediana)
| Cenário | `CLOUD_PREP` (Base → Novo) | `nuvens` mediana (Base → Novo) | Delta `nuvens` | `total` mediana (Base → Novo) | Delta `total` |
|---|---:|---:|---:|---:|---:|
| `praca` miss (`HESTIA_CLOUD_DISK_CACHE=0`, versão final suavizada) | 4744.8 → **4848.6 ms** (+2.2%) | 5110.3 → **5568.5 ms** (rep 2: 4999.9 ms) | +9.0% (rep 2: -2.2%) | 11507.4 → **10147.2 ms** | **-11.8%** |
| `praca` miss (rodada `perf-new`, `load 7.2`) | 4744.8 → 4934.1 ms (+4.0%) | 5110.3 → 5086.3 ms | **-0.5%** | 11507.4 → 9576.6 ms | **-16.8%** |
| `interior` miss (`perf-new`, `load 9.3`) | 134.9 → 155.4 ms | 629.7 → 356.9 ms | **-43.3%** | 25115.7 → 11656.7 ms | **-53.6%** |
| `praca` hit (versão final suavizada, rep 2/3, `load 13.2`) | disk hit (~166 ms) | 321.4 / 307.5 → **328.9 / 353.6 ms** | ~ruído | 4681.2 / 5009.1 → **4725.6 / 4853.9 ms** | ~ruído |
| `interior` hit (`perf-new`, rep 2/3 sob `load 23.8`) | disk hit | 424.3 / 452.0 → 627.9 / 450.3 ms | carga ext. | 9590.7 / 9780.9 → 9735.6 / 32352.0 ms | carga ext. |

### 5.2 Prévia, Edição e Vídeo 1080p
| Benchmark | Base `d41048d60` | Novo | Situação |
|---|---:|---:|---|
| `previa_ritmo` (3/3 `perf-new`) | 143.7 / 127.2 / 159.2 fps, salto **2.765–2.766/255** | 163.2 / 153.0 / 171.6 fps, salto **2.722–2.727/255** | **3/3 rc=0** (limite 3.000) |
| `previa_ritmo` (versão final suavizada, `load 13.0`) | 143.7 fps, p95 47.98 ms, salto 2.766/255 | **155.7 fps**, p95 48.23 ms, salto **2.933/255** | **rc=0** (limite 3.000) |
| `perf_interior` (`PREVIA parada p95`, 3 reps) | 70.16 / 70.30 / 71.23 ms | 72.73 / 69.80 / 72.88 ms | **OK** (`<= 100 ms`) |
| `perf_praca` (`PREVIA parada p95`) | 71.98 ms | 73.16 ms | **OK** (`+1.6%`) |
| `video1080_praca` (120 quadros) | 54.81 s (2.19 fps) | 55.56 s (2.16 fps) | **OK** (`+1.4%`) |
| `video1080_interior` (120 quadros) | 50.58 s (2.37 fps) | 50.75 s (2.36 fps) | **OK** (`+0.3%`) |
| `estresse_previa` (30 min simulados, 3 reps) | 0 reinícios; 3/3 picos isolados > 200 ms sob `load 11–13` | 0 reinícios; **2/3 APROVADO**, 1 pico isolado sob `load 17.8` | Igual ou melhor sob carga |

---

## 6. Testes Automatizados Adicionados (Nenhum Teste Existente Alterado)

- `render-core/src/settings.rs`: `wispiness_e_aditivo_valida_faixa_e_zera_com_variety_zero` (preserva `LEGACY_HASH` quando ausente, valida `[0, 1]`, zera com `variety = 0` e com `wispiness = Some(0.0)`).
- `render-protocol/src/render.rs`: `cloud_wispiness_optional_and_validated`.
- `render-atmosphere/src/clouds.rs`: `with_wispiness_ocupa_slot_livre_sem_mudar_240_bytes`.
- `render-atmosphere/src/clouds_cpu.rs`: `wispiness_zero_reproduz_legado_e_padrao_cria_cauda_semitransparente` (paridade bit a bit em CPU, diversidade de regimes, cauda fina, preservação de núcleo denso, monotonicidade em `density = 0`).
- `render-atmosphere/src/clouds_cache.rs`: `wispiness_muda_chave_e_zero_preserva_chave_legada`.
- `render-atmosphere/src/cloud_cache_disk.rs`: `shader_hash_inclui_clouds_layers_wgsl`.

### Suíte Executada (`CARGO_TARGET_DIR=/mnt/dev/cache/hestia-render-target-nuvens`)
- `render-core --lib`: **94 passed**, 0 failed
- `render-protocol --lib`: **23 passed**, 0 failed
- `render-atmosphere --lib`: **155 passed**, 0 failed
- `render-atmosphere --test clouds_naga`: **6 passed**, 0 failed
- `render-raster --lib`: **382 passed**, 0 failed
- `render-post --lib`: **177 passed**, 0 failed
- `render-service --lib`: **415 passed**, 0 failed, 2 ignored (pré-existentes)
- Total Rust CPU: **1.252 passed, 0 failed**.
- Testes TypeScript (`packages/model`, `packages/plugin-api`): não executados neste worktree por ausência de `node_modules` (as edições TS adicionam apenas o campo opcional `wispiness?: number` seguindo exatamente o padrão de `haze`/`skyBoost`).
