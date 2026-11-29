# G-cena-binaria — Envio Binário e Incremental da Cena ao Render

**Branch:** `render/g-cena-binaria` (empilhada sobre `render/g-materiais-vivo`)

## 1. Resposta sobre `salto_luma_max ≈ 42/255` no `video_bench`

Inspeção de `crates/render/render-service/examples/video_bench.rs` e `crates/render/render-service/src/job/video.rs`:

- **Não é corte entre cenas:** todas as 3 chaves (`p0`, `p1`, `p2`) em `video_bench.rs:82,94,106` usam `VideoTransition::Smooth` e `animate_hour: Some(false)`.
- **Não é oscilação de auto-exposição:** em `job/video.rs:458-460`, o `locked_ev` é travado a partir de `state.frozen_ev()` (`frame_graph.rs:2107-2111`) no quadro 0 e mantido constante em todos os quadros `0..89`.
- **Causa real (trajetória sintética Y-up em cena Z-up):** em `video_bench.rs:55-64`, o teste subtrai `1.5` e `2.5` do eixo **`z`** (`p1.z = p0.z - 1.5`, `p2.z = p0.z - 2.5`) assumindo `z` horizontal. A cena `v3-cena1` é **Z-up** (`camera.json`: `up: {x:0, y:0, z:1}`, `position.z ≈ 1.25`). Isso afunda a câmera para `z ≈ -0.25` e `-1.25` (embaixo do piso e atravessando paredes para o exterior claro), gerando o salto de luminância entre quadros consecutivos da mesma transição.

---

## 2. Arquitetura Implementada

### 2.1 Protocolo e Empacotamento Binário (`HSR1` + `mesh.shared`)

- Negociação estritamente **aditiva** via `hello.render.features` (`crates/render/render-service/src/host.rs`):
  - `"mesh.blob"`, `"mesh.binary"`, `"mesh.shared"`, `"scene.binary"`, `"scene.delta.incremental"`.
  - Sem essas flags (ou sem `enviarBinario` no backend), o cliente mantém automaticamente o envio JSON inline atual (`PROTOCOLO §1.4`).
- Codec TS (`packages/plugin-api/src/renderSceneBinary.ts`):
  - Empacota malhas únicas (`positions`/`normals`/`uvs`/`indices`) em um blob único contínuo alinhado a 16 bytes, calcula offsets (`SceneMeshBinary`), fragmenta em quadros `HSR1` de 32 B (`encodeBlobHeader` / `chunkBinaryBlob`), patcheia o `seq` real pós-projeção (`patchBlobHeaderSeq`) e marca réplicas ou malhas já enviadas na sessão como `shared: true` com arrays vazios.
  - Contrato estrito (`packages/plugin-api/src/scene.ts`, `renderProtocolMessages.ts`): cabeçalho `HSR1` validado pelo lado Rust (`render-protocol/blob.rs` + `render-service/scene_channel.rs`) com verificação BLAKE3 do blob completo e hash canônico `HSM1` por malha.

### 2.2 Diff Incremental e Canal de Cena TS

- Diff (`packages/plugin-api/src/sceneSync.ts` — `diffSceneIncremental` + op `texture.update`):
  - Emite operações na ordem exigida por `render-core::delta::plan_delta`:
    `texture.add|update` → `material.add|update` → `entity.remove` → `entity.add|update` → `light.*` → `material.remove` → `texture.remove`.
- Seleção e backpressure (`apps/web/src/render/session/envioCenaBinario.ts`, `canalCena.ts`, `storeBase.ts`, `boot.ts`, `transporteSessao.ts`):
  - Nada alterado (`ops.length === 0`) → `noop` (não envia nada no fio).
  - Até `max(32, 60% do total)` entidades alteradas com `revision === baseRevision + 1` → `scene.delta` (com `mesh.shared` ou blobs só das malhas novas).
  - Troca massiva → `scene.snapshot` binário reutilizando `hashesNoBackend`.
  - **Coalescimento de blobs em voo (`PROTOCOLO §1.5`):** enquanto um envio com `blobs` aguarda `ack`, novas edições coalescem em `cenaAguardandoAck` e são despachadas ao chegar o `ack`, evitando erro `another scene message is pending`.
  - **Reserva automática (fallback JSON):** erro de codificação, falha no envio `enviarBinario`, `scene.resync` (`blob_hash` / `blob_timeout`) ou `bad_blob` / `blob_timeout` desabilitam o canal binário nesta sessão e reenviam `scene.snapshot` JSON inline completo, garantindo que o renderizador nunca fique sem cena.

### 2.3 Cache de Extração TS e Reuso de `ModelScene`

- `apps/web/src/plugins/cacheExtracaoCena.ts` (`CacheExtracaoCena`) + `apps/web/src/plugins/sceneExport.ts`:
  - `extractElementMeshes` coleta descritores por entidade, gera assinatura leve (`geometry.uuid`, `BufferAttribute.version`, matriz 4×4 e material resolvido) e reutiliza `SceneMesh` (incluindo o hash `HSM1` BLAKE3) das entidades inalteradas, podando entidades removidas.
- `apps/web/src/render/integracao/cenaHost.ts`:
  - Em vez de instanciar `new ModelScene()` a cada edição do projeto, reutiliza `headless.cena.update(...)` para o mesmo `projectId` (preservando o `CacheMalhas` por nível do 3D) junto do `CacheExtracaoCena`.

### 2.4 Cache GPU, Triângulos Opacos em Mundo e BVH Não Bloqueante (Rust)

- `crates/render/render-service/src/state.rs`:
  - Correção em `render_snapshot()` para ler luzes de `self.mirror.lights` (mantendo consistência após `scene.delta` de `light.*`).
- `crates/render/render-raster/src/upload.rs`:
  - `MeshUploader` consulta `self.cache.get(&key)` antes da checagem de arrays vazios, contabiliza `cache_hits` vs `uploaded_meshes` em `SceneUpload` e poda chaves não presentes na cena atual (`prune_unused_meshes`).
- `crates/render/render-raster/src/rt/world.rs`:
  - `WorldTriCache` mantém cache por entidade de posições/índices/superfícies opacas em coordenadas de mundo, com saída bit a bit idêntica a `scene_opaque_triangles` / `scene_opaque_tri_surfaces`.
- `crates/render/render-service/src/rt_bvh_async.rs` + `frame_graph.rs`:
  - Na prévia ao vivo (`!still && Readback::Async`), mudanças de geometria disparam `AsyncBvhBuilder` (thread única em segundo plano, política *latest-wins*), mantendo a prévia interativa em ~60 fps e sinalizando `settling = true` até o upload do `GpuBvh`. Capturas (`still`) e `Readback::Sync` mantêm construção síncrona determinística.

---

## 3. Medições (Antes vs Depois)

Medições executadas com `cargo run --release -p render-service --example cena_binaria_bench -- --scene <cena> --gpu` nas cenas `v3-cena1` (37 entidades) e `v3-cena2` (37 entidades):

| Cenário | Antes (JSON completo) | Depois (Binário + Incremental) | Observações |
|---|---:|---:|---|
| Snapshot inicial `v3-cena1` (37 ent.) | 2.181.217 B (`ser` 16,36 ms \| `apply` 27,35 ms) | 638.097 B (`42.721` JSON + `595.376` blob; `pack` 1,52 ms \| `apply` 3,91 ms) | −70,7% bytes / ~7,0× mais rápido no `recv+apply` |
| Snapshot inicial `v3-cena2` (37 ent.) | 2.181.217 B (`ser` 10,88 ms \| `apply` 18,33 ms) | 638.097 B (`pack` 1,33 ms \| `apply` 3,61 ms) | ~5,1× mais rápido no `recv+apply` |
| Edição de 1 entidade (`scene.delta` + `shared`) | envio completo (2,18 MB) | 554 B (`recv+apply` 0,103 ms `v3-cena1` / 0,078 ms `v3-cena2`) | `WorldTriCache` (`hits=36, misses=1`): 2,22→1,77 ms / 1,89→1,61 ms |
| Upload GPU na edição (`upload.rs`) | frio 2,69 ms (`up=37`) / 2,40 ms (`up=37`) | 0,26 ms `v3-cena1` / 0,22 ms `v3-cena2` (`up=1, hit=36`) | ~10× menor upload GPU na edição |
| BVH e quadro `FrameGraph` na prévia | `Bvh::build` síncrono 10,10 ms (`v3-cena1`) / 9,18 ms (`v3-cena2`); 1º quadro 216,41 ms / 109,11 ms | `AsyncBvhBuilder::submit` no fio 0,102 ms / 0,089 ms; 1-edit 33,44 ms / 9,23 ms | Zero bloqueio de BVH no fio principal |

---

## 4. Arquivos Principais Criados / Modificados

- TS Contrato/Protocolo: `packages/plugin-api/src/{scene.ts, renderSceneBinary.ts, sceneSync.ts, index.ts, renderSceneBinary.test.ts}`
- TS Sessão/Host/Plugins: `apps/web/src/render/{transport.ts, supervisor.ts}`, `apps/web/src/render/session/{boot.ts, transporteSessao.ts, envioCenaBinario.ts, canalCena.ts, storeBase.ts, canalCena.incremental.test.ts, cenaBinariaBench.ts}`, `apps/web/src/plugins/{cacheExtracaoCena.ts, cacheExtracaoCena.test.ts, sceneExport.ts}`, `apps/web/src/render/integracao/cenaHost.ts`
- Rust (`crates/render`): `render-service/src/{host.rs, state.rs, rt_bvh_async.rs, lib.rs, frame_graph.rs}`, `render-raster/src/{upload.rs, rt/world.rs, rt/mod.rs}`, `render-service/examples/cena_binaria_bench.rs`
