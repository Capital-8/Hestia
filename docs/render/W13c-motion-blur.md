# W13c — motion blur (pós-processamento)

**Data:** 2026-11-24 · **Fonte:** `SPEC-POST-AA-LENTE §4` (McGuire-lite) · **Estado:** módulo isolado, **não ligado** ao frame graph.

## Arquivos

- `crates/render/render-post/src/motion_blur.rs` — passe de GPU (`MotionBlurPass::new` + `encode`), uniform, constantes e formatos.
- `crates/render/render-post/src/motion_blur_cpu.rs` — referência em CPU com a mesma matemática (oráculo dos testes).
- `crates/render/render-post/src/shaders/motion_blur.wgsl` — três computes 8×8 (`cs_classify`, `cs_dilate`, `cs_filter`).
- `tests/motion_blur_gpu.rs` (GPU, `#[ignore]`) e `tests/motion-blur_naga.rs` (naga, uniform de 64 B, literais e bindings).

## Entradas e saídas

| Papel | Formato | Uso | Conteúdo |
|---|---|---|---|
| `color` (entrada) | `Rgba16Float` | `TEXTURE_BINDING` | HDR linear que o DOF deixa (`hdr.dof`). |
| `velocity` (entrada) | `Rg16Float` | `TEXTURE_BINDING` | `gbuffer.velocity`, UV/frame (`v = uv_atual − uv_anterior`). |
| `depth` (entrada) | `Depth32Float` | `TEXTURE_BINDING` | `gbuffer.depth` reverse-Z (`0` = céu); só no caminho de cone. |
| `color` (saída) | `Rgba16Float` | `STORAGE_BINDING \| TEXTURE_BINDING` | `hdr.mb`, lido pelo TAA. |

## Algoritmo

1. **Classify** (§4.1): tile 20×20, 20 amostras determinísticas R2 (sem textura de ruído). Guarda a
   direção da maior velocidade com o sinal dobrado (`enc = (0,5·dx+0,5, |dy|)`; recuperação
   `(2·enc.x−1, enc.y)`), a magnitude máxima e a mínima do tile. Velocidade em px/frame é
   `−v_uv·(largura, altura)·obturador`, com teto `max_blur_px = screen_fraction·largura`.
2. **Dilate** (§4.2): 3×3 que propaga a direção da maior magnitude e o menor mínimo, para não
   cortar a esteira na silhueta.
3. **Filter** (§4.3): lê o tile com jitter determinístico de ±4 px (hash de Wang do pixel, sem
   relógio). Early-out em 0,8 px. Caminho barato (7 taps com ξ ∈ [0,1)) quando o tile se move em
   bloco (`len − min_len < 1`); caminho caro com cone linear de 7 taps, visibilidade por
   profundidade (`±10 %`) e similaridade de velocidade, mais `MIRROR_FILTER` para pesos espelhados
   com a mesma profundidade. Normalização pela soma dos pesos (mais estável que `/7`).

## Decisões e desvios registrados

- Sem reprojeção/temporal: é blur de 1 quadro (§4.4); o TAA continua depois.
- O cone usa queda linear discreta (`(raio+1−|k|)/(raio+1)`), não a fórmula literal do Enscape;
  a energia é normalizada pela soma, o que preserva cor uniforme bit a bit (fora do arredondamento).
- Tiles internos em `Rgba16Float`; `MOTION_BLUR_*` vivem em `motion_blur.rs` (não em `params.rs`), cada um com `// spec:`.

## Testes (CPU, `cargo test -p render-post --lib`)

- Desligado e blur zero: cópia **bit a bit** (inclui `−0,0` e NaN na entrada).
- Direção: `[3,4] → enc (0,8;0,8)`; `[3,−4] → enc (0,2;0,8)`; vetor nulo/NaN → `(0,5;0)`.
- Tile: `[3,4],[0,0],[1,0]` → `(0,8;0,8;5;0)`; dilate 3×3 → `(0,8;0,8;5;0,5)`.
- Cor uniforme `(0,25;0,5;0,75;1)` preservada; impulso sem ringing.
- Determinismo: 3 execuções do mesmo frame ⇒ mesmo hash FNV-1a.
- Borda: NaN/infinito/1e30 em velocidade ⇒ saída finita e cópia no pixel NaN; `depth_visibility` literal (`0,25/0,25 → 1`; `0,25/0,5 → 0`).

## Integração e janela de GPU

- O grafo já declara `motion-blur` lendo `hdr.dof` + `gbuffer.velocity` e escrevendo `hdr.mb`; a
  ligação (e o acréscimo de `gbuffer.depth` em `reads`) fica com o coordenador — este módulo não
  toca `frame_graph.rs`, `pipeline.rs` nem `params.rs`.
- Rodar `tests/motion_blur_gpu.rs` numa janela de GPU (um teste por vez, `pesado.sh`). A
  profundidade de entrada é a do frame graph (`gbuffer.depth`, `Depth32Float`); como
  `Queue::write_texture` é proibido nesse formato, o teste preenche a textura por um passe de
  renderização (`readback::fill_depth_texture`, `frag_depth`), nunca por upload.
- Risco: se o GBuffer passar a entregar velocidade em px (não UV), o fator `screen` do uniform
  precisa sair; hoje segue a convenção do TAA (`gbuffer.velocity`, `Rg16Float`, UV/frame).
