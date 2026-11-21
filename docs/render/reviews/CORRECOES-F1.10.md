# Correções da revisão F1.10

**Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like` · **Sem commit**
**Base revisada:** `87b57af5a698b43cc54de4d7b62cf75b7abda1cb` · `docs/render/reviews/REVISAO-F1.10.md`
**Escopo:** itens A1, M1, M3, M6 + baixos B1–B8/B12; A2/A3/M2/M4/M5 registrados em `DESVIOS.md` §2.1.
Nenhum arquivo de `render-service/src/{dispatch,session,preview}/**` nem `apps/web/**` foi editado.

## 1. Obrigatórios

| Item | Correção | Evidência/teste |
|---|---|---|
| **A1** | A chave do cache passou a incluir `material_signature()`: id, `color`, `gloss` (→ roughness), `opacity`, `metalness`, alpha, `double_sided`, `normal_scale`, `textures` (slot+id), `texture_mapping` e emissivos. Editar qualquer campo com o mesmo id gera upload novo; o albedo assado nunca é reutilizado. | `upload.rs::tests::assinatura_do_material_inclui_cor_gloss_e_texturas`; `render-raster/tests/material_cache.rs::mudar_cor_do_mesmo_material_gera_upload_novo` (GPU real; pula sem adaptador) |
| **M1** | `GBUFFER_COLOR_FORMAT` = `Rgba8UnormSrgb`. O fragmento escreve albedo linear, o hardware codifica sRGB 8-bit na escrita e `textureLoad` decodifica na leitura (`fs_direct`/`fs_ambient`), como `DV-11`/`SPEC-COLOR-MANAGEMENT §7.2`. `DV-11` foi reconciliado. | `gbuffer.rs::tests::gbuffer_de_cor_e_srgb_de_8_bits`; bench 1080p |
| **M3** | O segundo render pass `sky-irradiance` foi removido. `sky.irradiance` (1×1, `Rgba32Float`) é escrito por `queue.write_texture` dentro do próprio nó 3 — a GPU vê 5 passes de cena, sem passe extra. | `gbuffer.rs::tests::irradiancia_do_ceu_cabe_em_um_texel_de_16_bytes`; `frame_graph.rs`; bench |
| **M6** | `write_png_atomic`: `.part` com `create_new` → `write_all` → `sync_all` → `rename` → `fsync` do diretório; limpa `.part` em erro e **recusa sobrescrever** (`EncodeError::AlreadyExists`). O bench usa `write_png_atomic_overwriting` explicitamente; o still (F1.11) usa a variante que recusa. | `render-post/src/lib.rs::tests::escrita_atomica_recusa_sobrescrita_e_nao_deixa_part` |

## 2. Altos/médios que viraram desvio declarado

| Item | Desvio | Dono/fase |
|---|---|---|
| **A2** | `DV-60`: o número é do frame graph offscreen, não da view `render` em primeiro plano; `T-V1-046`/`F1-P1` seguem abertos | RENDER / F1.14 |
| **A3** | `DV-61`: readback síncrono trava no WebGPU (poll no-op) | RENDER / F1.17 |
| **M2** | `DV-58` (`double_sided` ignorado) e `DV-59` (texturas/mapeamento ignorados) | RENDER / F2 (upload F1.11) |
| **M4** | `DV-62`: 72 MiB é working set estimado, não pico de VRAM; `T-V1-049` aberto | RENDER / F1.14 |
| **M5** | `DV-63`: cache sem evicção (LRU/orçamento é F2/F4) | RENDER / F2/F4 |

## 3. Baixos corrigidos

- **B1:** o PNG agora é o **primeiro** frame renderizado (`frame`), não o 10º run.
- **B2:** mediana = média das posições 4 e 5; p95 = nearest-rank (máximo com 10 amostras).
- **B3:** o bench imprime o registro `BENCHMARK §5.5` completo (`os`, `medianFps`, `p95FrameMs`,
  `vramPeakMb: null` + `notes`) e grava `tests/render/out/benchmark/f1.10-frame-bench.json`.
- **B4:** dither Bayer 4×4 de ½ LSB no `encode`, determinístico e testado (±1 LSB, média ≤ ½ LSB).
- **B5:** exposição alinhada a `SPEC-POST §9.3`: `1/(1,2·2^EV)`.
- **B6:** `DV-53` corrigido para “hemisférico simples ≈0,175–0,35”.
- **B7:** comentários near/far de `culling.rs` corrigidos para reverse-Z (plano baixo = far).
- **B8:** `srgb_hex_to_linear` faz parse por bytes; multibyte nunca cai em fronteira UTF-8 (teste).
- **B12:** no wasm, `InstanceDescriptor.backends = BROWSER_WEBGPU`; desktop fica Vulkan/GLES.
- **B10:** `DV-64`: PNG de evidência em `tests/render/out/` é ignorado, mas regenerável; hash e comando no relatório.

## 4. Comandos e exit codes (ambiente RX 580 / radv)

| Comando | Exit |
|---|---:|
| `cargo fmt --all --check` | **0** |
| `cargo clippy --workspace --all-targets -- -D warnings` | **0** |
| `cargo test --workspace` | **0** |
| `cargo check -p render-wasm --target wasm32-unknown-unknown` | **0** |
| `node scripts/check-render-contracts.mjs --strict` | **0** (0 erro, 1 aviso isento, 8 ok) |
| `node scripts/check-render-boundaries.mjs` | **0** (8/8) |
| `cargo run --release -p render-service --example frame_bench -- REF-praca-v1.json /tmp/opencode/f110-corrigido.png` | **0** |

Bench corrigido (offscreen, DV-60): `medianFrameMs 10,48`, `p95FrameMs 14,79`, `medianFps 95,4`,
`firstFrameMs 19,25`, `drawCalls 5`, working set **72 MiB**. Duas execuções produziram o mesmo
SHA-256, confirmando determinismo.

## 5. Evidência do primeiro frame

- `tests/render/out/f1.10-primeiro-frame.png`: 1920×1080, RGBA 8-bit, **2 331 851 B**.
- SHA-256: `7f40413ae1023c2aea5236dfeaefed0225270b19c75320c283665b3e1ab67b06`.
- O hash mudou em relação à revisão (`59ff6da8…`) porque o dither e a exposição `1/(1,2·2^EV)`
  alteram os bytes; o conteúdo (piso, parede, cubo, cilindro, esfera, sem HUD) é o mesmo.

## 6. Arquivos tocados

`crates/render/render-raster/src/{upload,gbuffer,pipeline,gpu,lib}.rs`,
`crates/render/render-raster/src/shaders/{gbuffer,screen}.wgsl`,
`crates/render/render-raster/tests/material_cache.rs`,
`crates/render/render-post/src/{lib,params}.rs`,
`crates/render/render-service/src/frame_graph.rs`,
`crates/render/render-service/examples/frame_bench.rs`,
`docs/render/{DESVIOS.md,reviews/F1.10-RELATORIO.md,reviews/CORRECOES-F1.10.md}`,
`tests/render/out/f1.10-primeiro-frame.png` (gerado) e `tests/render/out/benchmark/` (gerado, ignorado).

Sem commit e sem `git` no `PATH` deste ambiente; nenhuma prova por diff foi possível.
