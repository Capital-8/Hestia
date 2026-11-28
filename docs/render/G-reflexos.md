# G-reflexos — Reflexos de piso e superfícies brilhantes estilo Enscape (`render/g-reflexos`)

## 1. Diagnóstico do estado anterior (`render/w9-integra`)

A inspeção da implementação W51 (`ssr.rs`, `ssr_cpu.rs`, `ssr.wgsl`, `ssr_composite.wgsl`, `alpha_ssr.wgsl`) e das imagens de referência (`~/hestia-tools/g-reflexos/antes-w51/`) revelou seis causas principais para ruído, buracos na borda da tela, serrilhado e vazamento:

1. **Início do traço Hi-Z em `level = 2` e ausência de verificação em resolução cheia**: saltos iniciais em células 4×4 perdiam contatos na base de móveis e atravessavam cantos finos; por outro lado, o acerto em `cc` lia apenas `cc * scale` sem verificar a profundidade real ao longo do segmento nem rejeitar acertos coplanares no próprio piso.
2. **Mips da pirâmide HDR curtos (`4` mips) e box-filter `2×2`**: gerava aliasing e faixas visíveis com o aumento da rugosidade e da distância (`ssr_cone_mip` baseado em `√roughness` não zerava no contato `dist = 0`).
3. **Desacordo entre `cs_ssr_trace`, `cs_ssr_resolve` e `ssr_composite.wgsl`**: o traço escolhia o subpixel menos rugoso do bloco (`pick_best_full_pixel`), mas `resolve` e `composite` liam apenas o canto `q * scale`, criando serrilhado em escada na junção piso/parede.
4. **Mistura pré-multiplicada no resolve/upsample e histórico `textureLoad`**: pixels sem acerto (`rgb = 0, a = 0`) entravam na média bilateral de `rgb`, criando halos escuros nas bordas de objetos refletidos; a reprojeção sem filtro bilinear e sem `variance clipping` contribuía para cintilação.
5. **Fade de borda 1D com vinco nos cantos e margem estreita (`0.08`)**: causava transição abrupta ao sair da tela ou atingir a distância máxima.
6. **Camada de `clearcoat` ignorada no SSR**: materiais envernizados com base mais fosca e `clearcoat` liso não recebiam substituição conservadora de energia no `ssr_composite.wgsl`.

## 2. O que mudou

- **Parâmetros e matemática pura em CPU** (`crates/render/render-raster/src/params.rs`, `ssr_cpu.rs`):
  - Pirâmide HDR ampliada para `SSR_COLOR_MIPS = 6` (mips `0..5`).
  - Passos Hi-Z ajustados para `SSR_MAX_STEPS_PREVIEW = 64`, `SSR_MAX_STEPS_CAPTURE = 128`, `SSR_GLASS_MAX_STEPS = 32`.
  - Espessura mais firme contra vazamento (`SSR_THICKNESS_BASE_M = 0.04`, `SSR_THICKNESS_PER_DEPTH = 0.012`), fade suave de penetração (`SSR_THICKNESS_FADE_START = 0.40`), distância (`SSR_DIST_FADE_START = 0.60`), rejeição coplanar (`SSR_COPLANAR_MIN_HEIGHT_M = 0.004`), borda separável 2D (`SSR_EDGE_FADE = 0.14`), rugosidade (`SSR_ROUGH_FADE_START = 0.38`, `SSR_MAX_ROUGHNESS = 0.59`, cobrindo integralmente superfícies com `roughness < 0,4` e transição macia até `0,59`) e histerese temporal estável (`SSR_TEMPORAL_ALPHA_STILL = 0.10`, `SSR_TEMPORAL_ALPHA_MOVING = 0.25`).
  - Novas funções puras com testes em CPU: `ssr_cone_mip` em `log2(1 + dist * (r²·14 + r·0.6))` (nítido no contato `d = 0`, desfoque crescente com distância e rugosidade), `ssr_edge_fade` 2D separável, `ssr_distance_fade`, `ssr_thickness_fade`, `ssr_combined_confidence` e `ssr_effective_roughness`.
- **Pirâmide, traço Hi-Z, resolve e composição** (`ssr.rs`, `shaders/ssr.wgsl`, `shaders/ssr_composite.wgsl`, `shaders/alpha_ssr.wgsl`, `tests/ssr_naga.rs`):
  - `cs_color_down` com filtro tent bilinear de 5 taps e peso Karis por luminância (`1 / (1 + luma)`) contra cintilação de luminárias/realces.
  - `trace_ssr_hiz`: recorte do raio no retângulo da tela, início no nível `0` para capturar contatos de 1–2 px, salto rápido de células de céu, verificação e refinamento linear em profundidade cheia (`verify_full_hit`), rejeição de backface e auto-acerto coplanar, e fade contínuo por espessura.
  - `cs_ssr_resolve` e `ssr_composite.wgsl`: seleção consistente de subpixel (`pick_best_*_pixel` com `effective_roughness`), filtragem bilateral desacoplada de pixels sem acerto (sem halo escuro), reprojeção temporal bilinear com `variance clipping` (AABB por média ± `γ·σ`) e decaimento suave para o IBL quando ocorre desoclusão.
  - Suporte completo a `clearcoat` (`gbuffer.ext`) no traço e na substituição conservadora de energia em `ssr_composite.wgsl`.
  - `alpha_ssr.wgsl`: mesmo recorte de tela, início no nível `0`, fade de borda 2D, fade de distância e cone mip por rugosidade/distância no vidro.

## 3. Medidas de tempo (`orcamento` @ 1280×720, AMD Radeon RX 580 2048SP)

| Métrica | Antes (`render/w9-integra`) | Depois (`render/g-reflexos`) | Meta |
|---|---:|---:|---:|
| Base padrão (`balanced`, mediana) | 8,61 ms | 6,98 ms | ≤ 16,7 ms |
| SSR isolado — SSR OFF (mediana / p95) | 13,91 ms / 14,44 ms | 13,79 ms / 14,36 ms | — |
| SSR isolado — SSR ON (mediana / p95) | 14,55 ms / 14,96 ms | 14,77 ms / 15,11 ms | — |
| **Custo da passada de reflexo (delta)** | **+0,64 ms** | **+0,98 ms** | **≤ 1,50 ms** |
| Estabilidade TAA em movimento (`diag_luzes --reflexos`, 15 quadros) | `max_step_lum = 0,57/255` | `max_step_lum = 0,61/255` | sem cintilação |

## 4. Caminhos das imagens (antes × depois)

- Cenas do banco (`cena_still`):
  - `v2-cena1` depois: `~/hestia-tools/banco/lum/v2-cena1/previa.png` (`lum=129.5/255`), `~/hestia-tools/banco/lum/v2-cena1/captura.png` (`lum=131.4/255`)
  - `v2-cena1` cópia antes/depois: `~/hestia-tools/g-reflexos/antes/v2-cena1-{previa,captura}.png`, `~/hestia-tools/g-reflexos/depois/v2-cena1-{previa,captura}.png`
  - `v2-cena2` depois: `~/hestia-tools/banco/lum/v2-cena2/previa.png` (`lum=129.4/255`), `~/hestia-tools/banco/lum/v2-cena2/captura.png` (`lum=129.7/255`)
  - `v2-cena2` cópia antes/depois: `~/hestia-tools/g-reflexos/antes/v2-cena2-{previa,captura}.png`, `~/hestia-tools/g-reflexos/depois/v2-cena2-{previa,captura}.png`
- Suíte de pisos brilhantes e vidro (`diag_luzes -- --reflexos`):
  - Antes: `~/hestia-tools/g-reflexos/antes-w51/{reflexo_piso,reflexo_piso_still,reflexo_rugoso,reflexo_espelho,vidro}.png`
  - Depois: `~/hestia-tools/g-reflexos/depois-w51/{reflexo_piso,reflexo_piso_still,reflexo_rugoso,reflexo_espelho,vidro}.png`

## 5. Validações executadas

- `cargo fmt --all -- --check`: aprovado.
- `cargo clippy --all-targets -- -D warnings`: aprovado (0 avisos).
- `cargo test -p render-raster --lib --test ssr_naga --test shader_validate`: 294/294 aprovados (268 `--lib` incluindo 6 testes de `ssr_cpu`, 2 de `ssr_naga` e 24 de `shader_validate`).
- `cargo test -p render-service --lib --test atmosphere_naga`: 235 aprovados, 2 ignorados (`gpu`).
- `node scripts/check-render-contracts.mjs --strict` e `node scripts/check-render-boundaries.mjs`: 8/8 aprovados, 0 erros.
- Nota sobre testes GPU pré-existentes da suíte completa (`cargo test -p render-raster -p render-service`): testes legados não relacionados a SSR (`gtao::canto_fechado_e_mais_escuro_que_o_meio_da_parede`, `ground::plane_e_deterministico_em_dois_frames_identicos`, `ground::project_sem_terreno_renderiza_igual_ao_plane_e_marca_aviso`, `shadow_frame::previa_com_sombra_e_deterministica_em_tres_frames`, `shadows_rt::sem_rt_a_imagem_e_bit_a_bit_a_de_referencia`, `sombra_alta_ruido` e `taa::borda_diagonal_fica_suavizada_e_estavel_com_taa`) já divergem na linha de base de integração por alterações anteriores de GTAO/nuvens/exposição/DDGI (todos fora do escopo de SSR).
