# Desvios conscientes — Hestia × Enscape × plano (F0.22)

**Task:** F0.22 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Papel:** registrar, em um só lugar, o que o Hestia faz **diferente de propósito** do Enscape ou do plano original,
com motivo, dono e fase. Um desvio sem entrada aqui é dívida não declarada.

**Regra:** nada de código, shader, LUT, textura ou binário do Enscape. Desvio é decisão de produto/arquitetura,
não cópia parcial.

---

## 1. Desvios de escopo (produto)

| ID | Desvio | Por que | Fase | Dono |
|---|---|---|---|---|
| `DV-01` | **Sem grama/água na v1** (só terreno) | sem campos no contrato, sem gate e fora da cena de benchmark; C17 | v2/F6 | DONO |
| `DV-02` | ~~Sem GI/ReSTIR/path tracing na v1~~ **REVOGADO em 2026-11-21**: o GI híbrido (traço em tela + BVH em compute + denoise) entra na V1 (E8); path tracing fica só como oráculo de teste (E7) | o objetivo é interior com a qualidade do exterior; fluxo do Enscape (`ROADMAP-V1`, `D-REV-5`) | E8 (F5) | RENDER |
| `DV-03` | **Sem FXAA na v1** | TAA cobre a prévia; FXAA é fallback de v2 | v2 | RENDER |
| `DV-04` | **Sem camadas EXR/IDs na v1** | contrato aceito, implementação v2; v1 recusa | v2 | ARQ |
| `DV-05` | **Panorama/vídeo fora da v1** | contrato 1.2 completo, produto F5 | F5 | RENDER |
| `DV-06` | **Walk/colisão, material editável, presets de usuário** | decisões de produto já congeladas | v2 | DONO |
| `DV-07` | ~~Sem luz artificial na v1~~ **REVOGADO em 2026-11-21**: luzes pontual/spot/área, IES e emissivo entram na V1 (E9). Depende do elemento "Luminária" no app (`D-REV-9`, pendente do dono) | interior fiel exige luz artificial; `ROADMAP-V1` `D-REV-5` | E9 (F6) | DONO/RENDER |

## 2. Desvios técnicos (imagem e dados)

| ID | Desvio | Enscape | Hestia | Motivo | Fase |
|---|---|---|---|---|---|
| `DV-10` | **Working space e escala HDR** | linear em `radiance/30,6` | **linear-sRGB, 1.0 = 1 cd/m²** | evitar calibração arbitrária; simplifica exposição | v1 |
| `DV-11` | **GBuffer** | albedo sRGB em word0, decode `pow(2.2)` | **GBuffer v2 (F2.1, 24 B de cor/amostra)**: `gbuffer.albedo` `Rgba8UnormSrgb` (encode na escrita, decode **EOTF do hardware** na leitura, tint em linear — M1); `gbuffer.normalRough` `Rgba16Float` (normal de mundo `xyz` sem `*0,5+0,5`, rugosidade em `w`); `gbuffer.material` `Rgba8Unorm` (metalness, specular 0,5, shading model 0, flags 0); `gbuffer.geomNormal` `Rg16Float` (octaédrica; `(0,0,−1)→(1,1)`); `gbuffer.velocity` `Rg16Float` (`(ndc_atual − ndc_anterior)*0,5`, y invertido; câmera para +X ⇒ `velocity.x < 0`); `gbuffer.depth` `Depth32Float` reverse-Z | correta e uma vez; C09; `SPEC-COLOR-MANAGEMENT §7.2`; `PLANO-F2 §2.1` | v1 |
| `DV-12` | **CSM** | 4 cascatas + mapa global | **4 cascatas**, sem mapa global na v1 | orçamento e simplicidade | v1 |
| `DV-13` | **PCSS** | 4/8 taps por `QUALITY_MODE` | **4+4 a 8+8** por preset, 1024²–4096² | qualidade por preset; C06 | v1 |
| `DV-14` | **Nuvens e céu** | passos por modo (80/120/220) | passos por preset (24–160) | orçamento interativo vs still | v1 |
| `DV-15` | **Tonemap** | ACES Hill com tweaks e `/30,6` | **ACES Hill**, mesma curva, sem `/30,6` | manter look, remover escala opaca | v1 |
| `DV-16` | **Exposição** | histograma + `1/(1,2·2^EV)` | mesma família; no still **auto off ou EV congelado** | determinismo; C10 | v1 |
| `DV-17` | **IBL** | cubemap 7 mips + GGX | cubemap pré-filtrado equivalente, **sem SH** | comportamento, não implementação | v1 |
| `DV-18` | **Ordem de pós** | bloom → sharpen → tonemap | **bloom → sharpen → tonemap** em v1 e v2 | consistência; C14 | v1 |
| `DV-19` | **Cor do horizonte/placa** | 8 assets + placa | **8 assets + `off`**, sem placa panorâmica na v1 | escopo; C19 | v1 |
| `DV-20` | **Terreno** | TIN + grama + água | TIN + material composto (v1); grama/água v2 | DV-01 | v1/v2 |
| `DV-21` | **Texturas** | array/streaming proprietário | PNG/JPEG + cache por hash; KTX2 v2 | simplicidade e licença | v1 |
| `DV-22` | **Denoise** | NRD | denoiser próprio (SVGF/à-trous) na v2 | não linkar NRD | v2/F6 |

## 2.1 Placeholders declarados da F1 (F1.10)

A F1 entrega o raster mínimo com os nós na **ordem canônica** e implementação reduzida. Cada linha
abaixo é o que a F1.10 realmente faz; a coluna "fecha em" é a fase que substitui o placeholder. A
fonte de produto é `PLANO-F1 §5.3`; nenhum nó foi removido ou reordenado (check 3).

| ID | Nó/área | Implementação F1 | Fecha em | Dono | Evidência |
|---|---|---|---|---|---|
| `DV-50` | `shadows-csm` | **no-op**: não escreve `shadow.csm`, não há mapa de sombra projetada | F2 | RENDER | `render-service/src/frame_graph.rs` registra `PassStatus::NoOp`; `SCHEMAS §3.2` |
| `DV-51` | `sky-atmosphere` | gradiente analítico + disco solar; **sem LUT, nuvem, transmittance/inscatter ou névoa física**; irradiância média 1×1 | F3 | RENDER | `render-raster/src/shaders/screen.wgsl` (`fs_sky`); `render-atmosphere/src/lib.rs` (stub) |
| `DV-52` | `direct-lighting-materials` | **um** directional Lambert; sem GGX/Smith/Schlick, sem normal map, sem alpha blend | F2 | RENDER | `fs_direct`; `SPEC-MATERIAIS-PBR` |
| `DV-53` | `ambient-ibl-ssao` | ambiente **hemisférico simples**: `0,35·(0,5+0,5·hemi)` (≈0,175–0,35 conforme a normal); sem IBL/GTAO/bent normal. Não é constante pura — o texto antigo dizia “0,35” (B6) | F2/F3 | RENDER | `fs_ambient`; `SPEC-GI-RT-SOMBRAS` |
| `DV-54` | `dof`/`bloom-down`/`bloom-up`/`sharpen` | **no-op por alias de alvo**; nenhum passe de pós além do tonemap | F3/F4 | RENDER | `PASS_ORDER` mantém os 4 IDs; `PassStatus::NoOp` por frame |
| `DV-55` | `gbuffer.*` (5 alvos de cor + profundidade, F2.1; o frame guarda `prev_view_proj` e usa a atual no primeiro frame) e `hdr.direct`/`hdr.ambient`/`hdr.dof`/`hdr.bloom`/`hdr.sharp` | **aliasing declarado**: `direct` limpa, `ambient` soma aditivo na mesma alocação; `dof`/`sharpen` são alias, `bloom` não é alocado | F2/F3 | RENDER | `render-raster/src/gbuffer.rs` (doc do `FrameTargets`) |
| `DV-56` | Upload de malha | geometria **assada em mundo** no upload (chave = hash + **assinatura do material efetivo** + transform; cor/gloss/opacidade/texturas invalidam — A1); um material por malha (primeiro grupo); escala não-uniforme não corrigida | F2 | RENDER | `render-raster/src/upload.rs` |
| `DV-57` | `tonemap`/`encode` | ACES (Narkowicz) + exposição manual `1/(1,2·2^EV)` + saturação/vinheta; auto-exposição/bloom/grade em módulos próprios; `ldr.linear` é RGBA8 com **sRGB codificado + dither de ½ LSB no próprio tonemap (W36)**; o `encode` do PNG só empacota (as APIs lineares ficam para pixels construídos fora do grafo) | F2/F4 | RENDER | `render-post/src/{tonemap.rs,encode_png.rs}`; `SPEC-POST-AA-LENTE §9.3`; `W36-faixas-srgb.md` |
| `DV-58` | `gbuffer-culling` | `double_sided` é aceito no contrato e **ignorado**: o pipeline culla sempre `Face::Back`, então material de face dupla visto por trás desaparece (M2) | F2 | RENDER | `render-raster/src/pipeline.rs` (`cull_mode`); `upload.rs` não lê o flag |
| `DV-59` | `direct-lighting-materials` | `textures`/`texture_mapping` são aceitos e **ignorados** no shading; o material texturizado vira a cor chapada de `color` (M2). O upload de textura é F1.11 e a amostragem é F2 | F2 (amostragem) / F1.11 (upload) | RENDER | `Vertex` só leva `albedo`/`roughness`; `fs_direct` não amostra textura |
| `DV-60` | `T-V1-046`/`F1-P1` | O número da F1.10 é o frame graph **offscreen** 1920×1080 + readback, não a view `render` em primeiro plano com canvas real (método de `T-V1-046/F1-P1`). `F1-P1`/`T-V1-046` seguem **abertos** até a medição da view | F1.14 | RENDER | `render-service/examples/frame_bench.rs`; `F1.10-RELATORIO §4` |
| `DV-61` | `read_ldr` no wasm | readback **síncrono** (`map_async` + `poll(wait_indefinitely)` + `recv`) trava no backend WebGPU (poll é no-op); `cargo check` wasm passa, runtime não foi provado (A3/`T-V1-050` web) | F1.17 | RENDER | `render-service/src/frame_graph.rs::read_ldr` |
| `DV-62` | `T-V1-049` | 72 MiB é **working set próprio estimado** (texturas+buffers do renderer), não pico de VRAM do driver; `T-V1-049` só fecha com `scripts/medir-gpu-memoria.mjs`/`perf.memoria.json` (M4) | F1.14 | RENDER | `GpuContext::working_set_mib`; `frame_bench` |
| `DV-63` | Seqlock do canal de prévia | Barreiras `Release`/`Acquire` explícitas no escritor e no leitor (`begin_write_seq`/`end_write_seq` + `fence(Acquire)`) | Código corrigido por construção; **execução provada só em x86-64** (TSO). Aarch64 não foi executado nesta máquina, embora o crate não restrinja arquitetura | Validação em arm64 (CI/hardware) até F1.14 | RENDER | `preview/header.rs`; `preview/shm.rs`; revisão F1.9 MÉDIO-4 |
| `DV-67` | cache de malha | **sem evicção**: cada `(mesh, assinatura de material, transform)` distinto fica residente até o processo terminar; trocar de cena no mesmo grafo cresce sem limite (M5). LRU com orçamento de `ARQUITETURA-RUST §8.1` é F2/F4 | F2/F4 | RENDER | `render-raster/src/upload.rs` (`MeshUploader::cache`) |
| `DV-64` | evidência do gate | O PNG de F1.10 vive em `tests/render/out/` (ignorado pelo git); o artefato é **regenerável** e o comando/hash ficam no relatório (B10) | permanente (v1) | RENDER | `.gitignore:17`; `F1.10-RELATORIO §3` |
| `DV-65` | still: amostragem | O still da F1 renderiza **1 raster por job** (sem laço de amostras, jitter ou acumulação). O `output.samples` do pedido é aceito, mas `done.stats.samples` reporta **1** (valor efetivo), não o eco de 32 (M1 da revisão F1.11) | F2/F4 (acumulação) | RENDER | `job/still.rs` (`samples: Some(1)`); `still_smoke.rs` |
| `DV-66` | still: latência do cancel | `render.cancel` marca o token e faz `join` da thread do job na thread `control`; o frame em curso não é interrompido por tile/passe, então a resposta de `cancelled` pode passar de 500 ms num frame 4K/encode lento (M5 da revisão F1.11). O `.part` é removido antes do terminal | F2 (cancel por tile/passe) | RENDER | `job/mod.rs::ActiveJob::cancel`; `job/still.rs` (pontos seguros antes/depois do render) |
| `DV-68` | **leitura de CPU do SHM** | Regra ratificada em **2026-11-21** com **dois orçamentos**: (a) **mecanismo do transporte ≤0,25 core** — medido 0,035, limite conservador 0,167; (b) **pipeline total de prévia ≤1,0 core** — medido 0,267, incluindo as cópias obrigatórias de 0,232 comuns a SHM e WS. SHM **mantido**; WS (1,154 core) fica como fallback. Zero-copy (superfície nativa/GPU interop) é o alvo de desempenho futuro, após o gate F1 | ratificada; revisar no gate F1 | ARQ/RENDER | `F1.9-CORRECOES-REVISAO.md`; `REVISAO-F1.9.md §“Verificação final”`; `tests/render/out/benchmark/preview_{shm,ws}.json` |
| `DV-69` | **macOS no planejamento do SHM** | `plan` usa `cfg!(unix)` e anuncia SHM em macOS, mas `/dev/shm` não existe lá; o fallback real é `ws`. Windows já é resolvido por `plan_com(..., shm_suportado=false)`; macOS precisa da mesma checagem de plataforma | até F1.14 | RENDER | `preview/mod.rs::plan`; revisão F1.9 MÉDIO-2 |
| `DV-70` | **precondição de attach do SHM** | O sidecar cria o segmento se o nome não existir (`DV-37`), mas a precondição “leitor anexa antes do 1º `publish`” não é imposta por ele; o criador/registro no app é F1.14. Sem isso, o anexo tardio é recusado por desenho | F1.14 | ARQ/APP | `preview/shm.rs`; `DV-37` |
| `DV-71` | **ponte Tauri para criar/registrar o segmento SHM** | O app criaria `hestia-render-preview-<pid>-<nonce>` e o registro da fonte antes do spawn (`§3.5` #1, `DV-70`) | `render.rs` tem `registrar_fonte_previa`/`configurar_ambiente_previa` como `#[allow(dead_code)]` e **nenhum comando** no `invoke_handler`; o webview não consegue criar o segmento. A view anuncia `ws` (nunca `none` silencioso) via `render/integracao/planoPrevia.ts` | F1.14 (correção) | ARQ/APP | `desktop/src-tauri/src/render.rs`; `apps/web/src/render/integracao/planoPrevia.ts`; revisão F1.14 M2 |
| `DV-72` | **cena sem malha na abertura fria** | O snapshot deveria levar sempre a geometria da cena viva (`extractElementMeshes`) | **Resolvido em 2026-11-21**: quando a vista 3D não está montada, `cenaHost` constrói uma `ModelScene` headless a partir do projeto (`editor.resolved` por nível) e extrai as malhas; a cena viva continua sendo preferida quando existe. A headless fica cacheada por identidade de projeto | — | APP/RENDER | `apps/web/src/render/integracao/cenaHost.ts` |
| `DV-73` | **worker WASM/WebGPU do render no navegador** | A F1.17 deveria entregar quadros por `OffscreenCanvas`/`apresentarQuadro`; sem esse worker, a apresentação web (`canal: 'none'`) nunca produz o primeiro frame | Até a F1.17 existir, a integração recusa a sessão no perfil web **sem** worker com `worker_webgpu_ausente` (estado `error`), em vez de ficar 60 s em `preparing` e terminar em timeout com canvas escuro. No desktop nada muda | F1.17 | APP/RENDER | `apps/web/src/render/integracao/sessaoView.ts`; `present/web.ts`; revisão da integração M6 |
| `DV-74` | Hash de cena no host | A cena viva do Hestia envia `sceneHash` com formato válido (`sha256` + 64 hex), mas o canonicalizador TS da cena ainda não existe; o valor não é conferido contra o conteúdo. O Rust valida apenas o formato (`render-core/src/validate.rs`). Implementar o hash canônico TS×Rust em F1.5/F2 | F2 | ARQ/RENDER | `apps/web/src/render/integracao/cenaHost.ts`; `packages/plugin-api/src/scene.ts` |
| `DV-75` | **Malha do fio: `vertexCount`/`indexCount` e hash HSM1** | `SceneMesh` do contrato exige contagens e hash `blake3:<64hex>`; o export antigo mandava hash FNV (`"72939735:2376"`) e omitia as contagens | **Corrigido em 2026-11-21**: `packages/model/src/meshHash.ts` implementa o fluxo `HSM1` (paridade com `render-core/tests/hash.rs`) e `sceneExport` preenche `vertexCount`, `indexCount`, grupo com o material principal e hash real. Sem isso o Rust recusava todo snapshot com geometria (`invalid scene`) e a prévia ficava em `preparing` | — | RENDER | `packages/model/src/meshHash.ts`; `apps/web/src/plugins/sceneExport.ts`; `packages/plugin-api/src/scene.ts` |
| `DV-76` | **Web congelado** (`D-REV-3`, 2026-11-21) | A aba Render fica só no desktop; F1.17 e `DV-61`/`DV-73` seguem como estão, sem trabalho novo. O navegador continua recusando a sessão com `worker_webgpu_ausente` | Desktop é o alvo de qualidade (`D-QUALIDADE-ALVO`); os limites do navegador (textura 4096, sem threads) não podem rebaixar o desktop | retomável (E12) | DONO/ARQ | `ROADMAP-V1`; `sessaoView.ts` |
| `DV-77` | **Frame graph canônico ampliado** | `render-frame-graph.json` passa de 11 para ~19 passes (`shadows-rt`, `gi-trace`, `gi-denoise`, `alpha-pass`, `motion-blur`, `taa`, `exposure`…) e `taa` sobe da F4 antiga para a E7 | O GI denoisado depende de velocidade e TAA; o Enscape tem esses passes (`ROADMAP-V1`, `PLANO-F2 §F2.0`) | F2.0 | RENDER | `docs/render/render-frame-graph.json` (atualizar JSON + checks + docs no mesmo commit) |
| `DV-78` | **Chão do mundo em passe próprio, mascarado por profundidade** | `PLANO-F2 §2.8` diz que o terreno/plano entra no GBuffer "como entidade comum" (só o rebaixamento de 1 cm contra z-fighting). O plano sintético (`hestia.ground`) passou a ser desenhado num **segundo passe do nó `gbuffer-culling`**, depois do projeto (`fs_ground`): lê uma cópia da profundidade do projeto e se descarta onde a geometria do projeto está a menos de 2 cm (vertical) do chão (`GROUND_MASK_TOLERANCE_M`, escalada por `GROUND_MASK_DEPTH_STEPS` com a distância). Só a visão primária muda: CSM, BVH do RT, AO e GI continuam vendo o chão. O rebaixamento de 1 cm fica como 2ª proteção. Custo: uma cópia de profundidade (4 B/px) e um passe de cor com `LoadOp::Load` quando há chão. Decisão do dono (sem recorte de geometria nem polígonos de planta) | permanente | RENDER | `docs/render/PISO-MASCARA.md`, `render-raster/tests/shader_validate.rs`, `render-service/tests/piso_sobre_chao.rs` |
| `DV-79` | **LDR em sRGB e still acumulado em sRGB** | O nó `tonemap` escreve sRGB + dither e o alvo continua `Rgba8Unorm`; o ID canônico `ldr.linear` e a ordem do grafo ficam **inalterados** (renomear seria mudança estrutural de F2.0). A captura soma/mede os bytes sRGB (não a luz linear): é o que o shader entrega e o dither cancela na média (4 amostras já cobrem o ciclo); resíduo da não linearidade ≤ ½ LSB e alvos que não são múltiplos de 4 podem desviar < ½ LSB do dither | permanente (v1) | RENDER | `render-post/src/{tonemap.wgsl,encode_png.rs}`; `render-service/src/job/still.rs`; `docs/render/W36-faixas-srgb.md` |
| `DV-80` | **Câmera aplicada e prévia a 60 Hz** | `CAMERA_MAX_HZ` (render-protocol) e `PREVIEW_INTERVAL_MS` passam de 30 Hz para 60 Hz: o app já enviava `camera.update` a 60 Hz e o sidecar colapsava em 30, então a prévia nunca passava de 30 fps (banco de prova W38, 2026-11-26). O fio não muda (mesmas mensagens); `render.settings.set` segue 20/s | permanente (v1) | RENDER | `render-protocol/src/limits.rs`; `render-service/src/preview_render.rs`; `render-service/tests/camera_rate.rs` |

> `T-V1-030` (imagem final) **não** é fechado aqui: é F4. Os IDs `T-V1-033/034/036` fecham na parte de
> câmera/GPU desta card; a paridade de imagem continua F4.
> `T-V1-046` e `T-V1-049` também **não** fecham nesta card (DV-60/DV-62).

## 3. Desvios de protocolo/forma

| ID | Desvio | Antes (rascunho) | Agora | Motivo | Fase |
|---|---|---|---|---|---|
| `DV-30` | **`output` singular / `outputs[]` plural** | quatro formas concorrentes | pedido `output`, resposta `outputs[]` | C03/C04 | v1 |
| `DV-31` | **Settings camelCase no fio** | mistura camelCase/snake_case | camelCase no fio, snake_case interno | paridade TS/Rust; C22 | v1 |
| `DV-32` | **Cinco presets** | 3/4/5 valores por documento | `draft/medium/high/ultra/capture` | C05 | v1 |
| `DV-33` | **`queued` transitório** | fase só v2 | admissão na v1, sem fila | máquina de estados estável | v1 |
| `DV-34` | **`accepted` opcional** | mensagem própria | opcional; progresso implica aceite | compatibilidade | v1 |
| `DV-35` | **Settings completo (replace)** | patch | replace na v1; patch v2 | evita merge ambíguo | v1 |
| `DV-36` | **`layers` vazio na v1** | “contrato 1.2, UI desabilita” | backend **recusa** não vazio | C16 | v1 |
| `DV-37` | **Criador do segmento de prévia** | app cria antes do spawn (`§3.5` #1) | sidecar **anexa** e, se o nome não existir, cria com `0600` validado | ponte até o criador Tauri entrar (F1.14); nome/nonce/permissão continuam os do contrato | v1 |

## 4. Desvios de governança

| ID | Desvio | Antes | Agora | Fase |
|---|---|---|---|---|
| `DV-40` | **Benchmark protocol** | request com `scenePath/atmosphere/quality` | pins + `settings` + `output` 1.2 | v1 |
| `DV-41` | **Gate de imagem** | SSIM vs Enscape **[O]** em F2/F3 | gate local **[O]**; paridade **[P]** | v1 |
| `DV-42` | **`r_captureOriginalRes`** | 0 e 1 em documentos diferentes | **0** sempre | v1 |
| `DV-43` | **Cena de referência** | `ref-praca.hip` | `REF-praca-v1.json` | v1 |
| `DV-44` | **Orçamento de atmosfera** | 6 ou 7 ms | por preset; gate F3 em `high` = 6 ms | v1 |
| `DV-45` | **F0.16 órfã** | não citada | normativa e citada por UI/FLUXO/PROTOCOLO/BENCHMARK/PLANO | F0 |

---

## 5. Como registrar um novo desvio

1. Abrir linha com ID `DV-NN` (não reutilizar).
2. Preencher **Hestia × referência × motivo × fase × dono**.
3. Se o desvio muda forma de dados, atualizar `SCHEMAS.md` e as fixtures **antes** do código.
4. Se o desvio é temporário, indicar a fase de convergência; se é permanente, dizer “permanente”.
5. Citar o `Cxx`/decisão que o autoriza, quando houver.

> Desvio não é licença para “quase implementar”: ou está aqui com dono/fase, ou é bug.
