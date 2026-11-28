# G-pathtrace — Traceador de Caminhos Progressivo em Compute GPU

Relatório técnico da frente **G-pathtrace** na branch `render/g-pathtrace` (empilhada sobre `render/g-denoise`).

## 1. Arquitetura Implementada

1. **Núcleo do Path Tracer (`crates/render/render-raster/src/pathtrace.rs`, `pathtrace_cpu.rs`, `shaders/pathtrace.wgsl`)**:
   - **Compute BVH multi-bounce (`1 spp/quadro` na prévia estacionária; `4 spp/amostra` na captura still)**: reutiliza `GpuBvh` (`rt_core.wgsl`), `GpuTriSurface` (`normal_pad.w` estendido para carregar rugosidade perceptual por triângulo sem quebrar DDGI nem os `48 B` do struct), luzes pontuais/spot (`lights.wgsl`), luzes de área (`area_lights.wgsl`) e perfis fotométricos IES (`ies.wgsl`).
   - **Hit primário no GBuffer texturizado**: lê `gbuffer_albedo`, `gbuffer_normal_rough`, `gbuffer_material`, `gbuffer_ext`, `gbuffer_bent_normal` (arestas arredondadas W69), `gbuffer_geom_normal` e `gbuffer_depth` com jitter sub-pixel Halton por amostra, preservando PBR completo com texturas/normal maps/anti-tiling no bounce 0 e enviando apenas rebotes secundários e raios de sombra ao BVH (`PATHTRACE_MAX_BOUNCES = 3`).
   - **NEE estocástica com Weighted Reservoir Sampling (WRS)**: avalia analiticamente até `32` pontuais/spot e `8` áreas (com perfil IES), acumula diretamente emissores sem sombra e sorteia no máximo `1` raio de sombra ponderado pela luminância por vértice, além de disco solar (`0,53°`) e chão infinito sintético.
   - **Amostragem quase-aleatória R2 + GGX + Russian Roulette**: direções guiadas por sequência Kronecker R2 com deslocamento Cranley–Patterson (`pt_lds2`), importância GGX microfacet para superfícies brilhantes/metálicas, cosseno de hemisfério para difusas e clamp suave de radiância indireta (`PATHTRACE_INDIRECT_CLAMP = 4.0`, clamp final `24.0`) preservando matiz.
   - **Acumulação linear 32-bit em HDR (`array<vec4<f32>>`)**: escreve a média progressiva diretamente em `targets.hdr` (`STORAGE_BINDING` habilitado em `gbuffer.rs`), seguida por `SvgfPass` de força decrescente (`pathtrace_denoise_strength`) e pela cadeia padrão de exposição/bloom/grade/tonemap.
   - **Espelho CPU + testes unitários**: `pathtrace_cpu.rs` (`8` testes incluindo validação Naga WGSL e layout de `208 B` do `PathTraceUniform`).

2. **Estágio 5 de Repouso e Captura Still (`repouso.rs`, `frame_graph.rs`, `job/still.rs`, `preview_render.rs`)**:
   - `EstagioRepouso::PathTracing` (`nivel = 5`, entra em `3,25 s` quando `idleRefinement.maxLevel = "pathtrace"`). Mantém os atlas do volume DDGI alocados na GPU durante o estágio 5 para que retomar o movimento de câmera/edição derrube imediatamente para `Movendo` no mesmo quadro (`~38–40 ms`).
   - Captura still com `maxLevel = "pathtrace"` pula o aquecimento bloqueante de DDGI e acumula em linear HDR antes do tonemap (`AccumulateOptions { progressive_latest: true }`).

3. **Contrato Aditivo, UI e i18n (7 idiomas)**:
   - Schema JSON (`render-settings.schema.json`), protocolo TS (`IdleRefinementMaxLevel = 'preview' | 'high' | 'capture' | 'pathtrace'`), modelo TS (`renderSettings.ts`), `render-core` (`IdleRefinementLevel::Pathtrace`), mantendo o padrão em `'capture'` (ausente do fio) para preservar integralmente o `LEGACY_HASH`.
   - Opção `"Traçado (path tracing)"` no seletor de nível máximo em repouso (`QualitySection.tsx`) traduzida nos `7` idiomas (`pt`, `en`, `es`, `de`, `fr`, `it`, `pl`).

## 2. Validação e Benchmarks (AMD Radeon RX 580 2048SP, `1280×720`)

Executado com o app fechado via `examples/pathtrace_bench.rs` (`2 s`, `5 s` e `15 s`) e `examples/orcamento.rs`:

| Cena | Amostras (`2s` / `5s` / `15s`) | Ruído Laplaciano (`2s` / `5s` / `15s`) | Mediana / p95 (`ms/spp`) | Retorno ao movimento |
|---|---|---|---|---|
| `v3-cena2` (noite, luminárias IES) | `12` / `26` / `92 spp` | `1.721` → `1.396` → **`1.319`** | `169.82` / `191.21 ms` | **`38.26 ms`** |
| `v3-cena1` (dia, interior janela lateral) | `6` / `14` / `45 spp` | `7.327` → `7.991` → **`6.030`** | `317.77` / `365.35 ms` | **`40.12 ms`** |

Nota técnica: em interiores diurnos iluminados quase exclusivamente por rebote indireto através de janela lateral pequena (`v3-cena1`), o custo de `~318 ms/spp` em BVH puramente de compute sem hardware RT limita a taxa a `~45 spp` em `15 s`, deixando variação residual visível entre manchas indiretas na comparação visual. Em cenas noturnas ou com iluminação interna direta/IES (`v3-cena2`), o traceador atinge `~92 spp` em `15 s` com queda contínua de ruído desde os primeiros `2 s`.

Orçamento raster padrão (`orcamento` @ `1280×720`): `base (padrão) = 9.21 ms` de mediana (`p95 = 10.07 ms`, alvo `16.7 ms`, **dentro do alvo**); `SSR = +1.47 ms`.

Verificações: `cargo fmt --all`, `cargo clippy --all-targets -- -D warnings` (0 avisos), testes unitários (`71` `render-core`, `136` `render-post`, `317` `render-raster`, `253` `render-service`), `npm run -s typecheck`, `eslint`, `vitest` (`54` testes) e `node scripts/check-render-contracts.mjs --strict` (`8/8 ok`). PNGs em `~/hestia-tools/gemini/g-pathtrace/{v3-cena1,v3-cena2}/{antes,depois}/`.
