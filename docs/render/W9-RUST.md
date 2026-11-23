# W9 — lado Rust e contrato (auditoria e fechamento)

Escopo: paridade TS×Rust, testes de CPU dos pontos da ficha W9 e leitura do WGSL. Sem execução de GPU.

## Paridade de contrato

- `shared`, `uvSource` e `uvs` conferem entre `packages/plugin-api/src/scene.ts` e `crates/render/render-core/src/scene.rs`
  (`uvSource` em `lowercase`: `world` | `mesh`; `shared` com default `false`; `uvs` opcional).
- `CONTRATO-CENA.md` §3.2/§3.3/§3.4 descreve os três campos. Não há JSON schema de cena em `docs/render/schemas/`, então nada a sincronizar ali.
- `node scripts/check-render-contracts.mjs --strict`: APROVADO (8 ok, 0 erro).
- `node scripts/check-render-boundaries.mjs`: 8/8 regras ok.

## Correções desta rodada

1. **Limite de arquivo de textura: 512 MiB → 32 MiB** (`render-service/src/params.rs`, `TEXTURE_FILE_MAX_BYTES`).
   Igual ao `render_gravar_textura` do app. Acima disso: aviso `texture_fallback`, o slot cai no fator de cor.
   Linha correspondente adicionada à tabela de limites de `CONTRATO-CENA.md` §7.1.
2. **Shader `gbuffer.wgsl`: UV da malha nunca é grampeada.** Antes, `repeat = false` grampeava a UV da malha em [0,1],
   cortando repetições 2×. Agora o grampo só vale para o planar em metros (`uvSource = world`).
   Hoje os blocos enviam `repeat: true`, então o caso não ocorria; era um buraco de contrato.

## Testes novos (CPU)

- `crates/render/render-core/tests/w9_contrato.rs` (8 testes): malha `shared` só com hash passa a validação estrutural;
  hash `shared` mal formado é recusado; UV com repetição 2× é válida; UV NaN/inf recusado; UV com tamanho excedente
  recusado; índice ≥ `vertexCount` recusado; `uvs` entram no hash de malha; `verify_mesh_hash` confere com UVs e recusa divergência.
- `crates/render/render-service/src/textures.rs`: `arquivo_acima_de_32_mib_e_recusado_antes_de_ler` (arquivo esparso de 32 MiB + 1 → `FileTooLarge` → aviso e fator).

Malha `shared` sem dono **não** é rejeitada em `validate.rs`: o cache da sessão pode resolver a malha. A regra fica em
`render-service/src/state.rs` (`CacheLost` → resync), coberta por `tests/resync.rs::mesh_shared_desconhecida_pede_cache_lost`.

## Resultados CPU

- `cargo test -p render-core` (VK_ICD_FILENAMES=/nonexistent): todos os binários passam; `w9_contrato`: `test result: ok. 8 passed; 0 failed`.
- `cargo test -p render-service --lib textures`: `test result: ok. 17 passed; 0 failed`.
- `cargo test -p render-service --test resync`: `test result: ok. 8 passed; 0 failed`.
- `cargo fmt --all -- --check`: sem diferenças.
- `cargo clippy -p render-core -p render-service -p render-raster --all-targets -- -D warnings`: `Finished`, sem avisos.

## Achado: testes de GPU não pulam sem adaptador

Com `VK_ICD_FILENAMES=/nonexistent`, `render-service/tests/texturas.rs::sem_textura_a_cor_e_a_do_fator` **entra em pânico**
dentro do `wgpu_core` (wgpu-30.0.2, `wgpu_core.rs:1414`), em vez de retornar cedo como o `graph()` da ficha supõe.
Por isso nenhum teste de GPU foi executado nesta rodada. Os testes `render-raster` que usam `GpuContext::new_blocking()` só
pulam quando esse construtor devolve `Err(NoAdapter)`; o caminho sem ICD não chega a isso.

## Pendente de GPU (não executado)

- `render-raster/tests/materials.rs`: `checker_*`, `textura_ausente_cai_para_a_cor_do_material`, `w9_uv_da_malha_pinta_cada_casa_do_checker_2x2`,
  `w9_uv_com_repeticao_2x_repete_o_padrao`, `w9_cor_do_material_multiplica_a_textura_embutida`,
  `w9_material_de_malha_sem_uvs_cai_no_fator_de_cor`, `w9_instancia_espelhada_aparece_de_fora_para_dentro`.
- `render-raster/tests/material_cache.rs`: `mudar_cor_do_mesmo_material_gera_upload_novo`.
- `render-service/tests/texturas.rs`: as 9 funções `#[test]` (checker PNG e JPEG, troca de hash, bit na textura, textura ausente, sem textura, três renders, orçamento de GPU, textura em alta).
- Falta um teste para `repeat = false` com `uvSource = mesh` (cobre a correção do shader); escrever na etapa de GPU.
- A sintaxe do `gbuffer.wgsl` alterado só é validada na compilação do pipeline (não há validação naga em CPU).

## Leitura de código (sem GPU)

- UV da malha em `uvSource = mesh`: `gbuffer.wgsl` usa `in.uv` quando `mapping.w = 1` (`material.rs` define a flag). OK.
- Planar em metros: só com `uvSource = world`; `textureMapping` ausente cai no default (1 m, `repeat = true`). OK.
- Espelho: `upload.rs` inverte o winding quando `model.determinant() < 0`; o cache é por `hash + transform`, então instância
  espelhada e não espelhada não dividem buffer. `pipeline.rs` usa `FrontFace::Ccw`. OK.
- Mips e anisotropia: cadeia de mips em `material.rs` (`mip_level_count`), sampler linear com `anisotropy_clamp`. OK.

## Observações (sem mudança)

- `QualityPlan` (`render-core/src/quality.rs`) tem só `texture_max_side`; o orçamento de memória de texturas está em
  `render-raster` (`ByteLru` com `TEXTURE_CPU_BUDGET_BYTES` / `TEXTURE_GPU_BUDGET_BYTES`). Se a ficha quiser o orçamento dentro do
  `QualityPlan`, é mudança de estrutura, não feita aqui.
- `SceneState::render_snapshot` reidrata cada entidade `shared` clonando os arrays do cache. A correção é funcional, mas o custo de
  memória por frame é de uma cópia por instância; avaliar com benchmark.
