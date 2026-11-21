# Parecer independente — F1.11 (job de still, encode PNG e escrita atômica)

**Revisor:** subagente independente (não autor do card) · **Data:** 2026-11-21 · **Re-revisão:** 2026-11-21
**Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`
**Branch/revisão:** `feat/render-enscape-like` / `87b57af5a698b43cc54de4d7b62cf75b7abda1cb` (lido de
`.git/HEAD` e `.git/refs/heads/feat/render-enscape-like`). **Não há `git` no `PATH`** deste ambiente: não foi
possível rodar `git status`, diffar contra a base ou provar por diff que arquivos de outros donos estão
intactos. A árvore está **em edição concorrente** (ver §1.3).
**Escopo:** card F1.11 de `docs/render/PLANO-F1.md` (linhas 489–513); `PROTOCOLO.md` §3.6–§3.13, §5 e §10
#10–#14; `SCHEMAS.md` §2; `CONTRATO-CENA.md` §4.6/§4.7/§5.4; código
`crates/render/render-service/src/job/**`, `session.rs`, `state.rs`, `lib.rs` e
`crates/render/render-post/src/encode_png.rs`.
**Limites:** nenhum código/spec/fixture foi editado; nenhum commit; a única escrita no repositório é este
arquivo. Sem subagentes; nenhum modelo fora de `opencode-go`; `deepseek-v4-pro` não foi usado.

---

## 0. Re-revisão 2026-11-21 — veredito vigente

**Veredito F1.11: APROVADO COM RESSALVAS.** As correções de **B1/A1/A2/M1/M2/M3/M4/M6** estão no
código, têm teste (unitário e/ou de fio) e o `cargo test --workspace` fecha **verde**. As ressalvas que
restam são baixas: o teste de fio da corrida **exata** de B1, o `ROADMAP` ainda com o hash pré-M2, o M5
declarado como `DV-66`, o rótulo `icc` e os baixos herdados da 1ª passada (§3). Nenhum bloqueante ou alto.

### 0.1 Correções verificadas

| Item | Onde está a correção | Evidência nesta re-revisão |
|---|---|---|
| **B1** done vence o cancel tardio | `session.rs:700-711` (não aplica `terminal_error` se `outcome.is_done()`), `cancel_terminal_json` em `session.rs:1173-1190` devolve `outcome.to_value()`; nada apaga o PNG | Unitário `done_vence_cancel_tardio_e_erro_de_buffer` (`session.rs:1329-1337`) confere `t`, `jobId` e `path`. Sonda pelo fio contra o sidecar real, cancel enviado na fase `writing`: terminal **`render.job.done`** com `path`, `bytes: 213289`, `hash: blake3:c9ff…` e PNG presente. O teste de fio `cancel_depois_do_done_preserva_o_png_e_e_idempotente` (`sidecar.rs:1400-1478`) prova que cancel após o done não emite `error` e preserva o hash do arquivo. |
| **A1** `known_jobs` | `session.rs:70-72` (campo), `:613-621` (job terminal sem thread), `:652-659` (cancel de outro `jobId`), `:786` (insere na admissão) | Sonda: cancel após done → **só `[{"ack":6}]`**; 2º cancel do mesmo job → **só `[{"ack":9}]`**. Teste de fio `sidecar.rs:1450-1460` (2º cancel sem `unknown_job`) e `:1462-1470` (id `job_ghost` nunca visto → `unknown_job`). O `ack` é emitido pelo laço depois do dispatch, inclusive nos `return None` cedo (`session.rs:530-532`). |
| **A2** done + resync | `session.rs:351-360`: só aplica `job_terminal_error` quando `!outcome.is_done()`; o `scene.resync` continua em `:342-346` | Teste de fio `done_vence_delta_bufferizado_invalido_no_terminal` (`sidecar.rs:1484-1567`): recebe `done`, `scene.resync{base_revision_mismatch}`, nenhum `render.job.error`, bytes/hash conferem. |
| **M1** samples efetivo | `job/still.rs:201-204` (`samples: Some(1)`, comentário do 1 spp); `DESVIOS.md:66` (`DV-65`) | `still_smoke.rs:104-106` exige `Some(1)`; `DV-65` declara a decisão e a fase F2/F4. |
| **M2** chunk `sRGB` | `render-post/src/encode_png.rs:115-117` (`set_source_srgb(Perceptual)`) | `still_smoke.rs:118-127` lê os chunks e exige `sRGB`; o PNG novo tem `sRGB` com intenção `0` (ver §0.3). |
| **M3** sem fallback `/tmp` | `session.rs:781-783` usa `OutputPolicy::new(peer.output_roots)`; `job/output.rs:37-51` mantém `defaults()` só para teste; `resolve` recusa raiz vazia | `path_guard.rs:148-169` (`allowlist_vazia_recusa_dir_sem_fallback_tmp`) e teste de fio `sidecar.rs:1569+` (`welcome` sem `outputRoots` → `bad_output`, sem arquivo). |
| **M4** fases do progresso | `job/still.rs:234-236` não emite progresso depois de `finish_cancelled`/`finish_error`; `done` continua sendo a única fase terminal permitida | `still_smoke.rs:141-147` (só `preparing|rendering|encoding|writing|done`); `cancel.rs:108-113` (cancel no meio: última fase `rendering`, sem `cancelled`). |
| **M6** OOM | `job/mod.rs:43-60` (`StillError::from_gpu`), `:71-74` (`OutOfMemory → JobErrorCode::OutOfMemory`); `job/still.rs:54-57` usa `from_gpu` | Teste unitário `job/mod.rs:235-249`: "Out of memory"/"OutOfMemory"/"vram" → `out_of_memory`; "Device lost"/"sem adaptador" → `gpu_lost`. |

### 0.2 Gates desta re-revisão

| Verificação | Resultado |
|---|---|
| `cargo fmt --all --check` | **exit 0** |
| `cargo clippy --workspace --all-targets -- -D warnings` | **exit 0** |
| `cargo test --workspace` | **exit 0** — **336 passed / 0 failed / 3 ignored**, 37 suítes/binários |
| F1.11 direto | `cancel` **3/3**, `path_guard` **5/5**, `still_smoke` **1/1**; `sidecar` **21 passed / 1 ignored** (o `T-V1-047` de 1 M tri) |
| `node scripts/check-render-contracts.mjs --strict` | **exit 0**, 0 erro, 1 aviso isento, 0 pendente, **8 ok** — `RESULTADO: APROVADO` |
| `cargo check -p render-service --no-default-features --features web --target wasm32-unknown-unknown` | **exit 0** |

### 0.3 PNG de fumaça pós-M2 (hash novo)

O chunk `sRGB` acrescenta 13 B ao arquivo; o PNG de fumaça **mudou** em relação à 1ª passada (e ao
`ROADMAP-V1.md:216`):

| Propriedade | Valor pós-M2 |
|---|---|
| Tamanho | **1 895 405 B** (3 execuções, idênticas) |
| BLAKE3 | **`blake3:edf80caaac7479aaa320fbd7915a6425842a0e2d21e58af7f87dc122a7b0279d`** |
| SHA-256 | `a37122a61f94422f705d345b26943a86f22965b710f15f9fe75b009a685857bd` |
| Chunks | `IHDR`, **`sRGB` (intenção 0/Perceptual)**, `IDAT`, `IEND` |
| Formato | 1920×1080, 8-bit, RGB — inalterado |
| Anterior | 1 895 392 B / blake3 `8dc59b…` — **pré-M2**, sem `sRGB`; número e hash do roadmap estão obsoletos |

### 0.4 Ressalvas que restam (todas baixas, sem veto)

1. **B1 — teste de fio da corrida exata.** O teste de fio commitado cobre cancel **depois** do `done`
   (`sidecar.rs:1400`); a corrida `active.cancel() → StillOutcome::Done` tem unitário
   (`session.rs:1329`) e foi provada nesta revisão por sonda externa (terminal `done` com
   `path/bytes/hash`), não por teste determinístico no repositório. Sugestão: um teste com um
   `StillRenderer` falso que conclui e um cancel enviado antes do `poll_job`, exigindo `done` e nenhum
   `error`.
2. **Roadmap desatualizado.** `ROADMAP-V1.md:216` ainda diz `samples 32`, 1 895 392 B e `8dc59b…`;
   após M1/M2 o correto é `samples 1` e 1 895 405 B/`edf80caa…` (ou remeter a este parecer).
3. **M5 é desvio declarado, não corrigido.** `DV-66` (`DESVIOS.md:67`) mantém o `join` na thread
   `control` e o cancel sem interrupção por tile/passe; aceitável para a F1, mas o `cancelled` pode
   passar de 500 ms em frame 4K.
4. **`icc` × `sRGB`.** O arquivo agora declara `sRGB` (chunk), não um perfil ICC `iCCP`; o campo
   `done.icc = "sRGB2014"` continua sendo um rótulo, não o perfil embutido. Baixa, se o consumidor
   tratar o campo como “ICC presente”.
5. **Baixos herdados da 1ª passada** seguem em §3: TOCTOU do `exists`×`rename` (b1), erro de `fsync`
   do diretório depois do rename (b2), `.part` em panic (b3), `retryable` de `cancelled` divergente
   (b4), `basename` com extensão (b5), backend desconhecido → `vulkan` (b6), deadline não checado
   após encode/escrita (b7), dois escritores atômicos (b8), ausência de relatório/artefato (b9),
   `sceneRevision` não autoconferido no job (b10), C10/exposição não validado (b11).
6. **`known_jobs` cresce por conexão.** Um `BTreeSet` de ids admitidos não é podado até a conexão
   cair; em sessões muito longas com muitos stills, o conjunto cresce (strings ≤64). Baixa; um teto
   ou remoção dos terminais mais antigos resolve se virar problema.

---

## 0.5 Parecer da 1ª passada (histórico — REPROVADO)

**REPROVADO** — 1 bloqueante e 2 altos. O caminho feliz fecha e o PNG de fumaça reproduz **byte a byte**
(1 895 392 B, blake3 `8dc59b…`), mas a corrida `done × cancel` perde o `done` de um arquivo já gravado
(**B1**) e o `render.cancel` não é idempotente no fio (**A1**), ambos contra regra explícita do
`PROTOCOLO §3.12/§5.2` e do próprio aceite do card. As correções são pequenas e localizadas; não há erro de
imagem, de resolução, de path guard ou de escrita atômica.

---

## 1. Evidência da 1ª passada (histórico)

> A evidência vigente é a de §0.2/§0.3. As tabelas abaixo registram o que foi executado em 2026-11-21
> **antes** das correções (incluindo o workspace vermelho por F1.9 em voo e o PNG de 1 895 392 B).

### 1.1 Gates

| Verificação | Resultado |
|---|---|
| `cargo fmt --all --check` (`crates/render`) | **exit 0** na 1ª passada (14:5x); após a edição concorrente da F1.9 (15:09), **exit 1** com 3 diffs **só** em `render-service/src/preview/{mod.rs,shm.rs}` — nenhum arquivo da F1.11 (§1.3) |
| `cargo clippy --workspace --all-targets -- -D warnings` | **exit 0**, sem warning (repetido depois da edição da F1.9) |
| `cargo test -p render-service --test still_smoke --test cancel --test path_guard` | **exit 0** — **8/8** (1 + 3 + 4); os dois testes de job em `tests/sidecar.rs` também passam |
| `cargo test --workspace` | **306 ok / 5 falhas**, todas em `render-service --test sidecar` por **edição concorrente da F1.9** (§1.3). Na primeira execução houve ainda 4 falhas de um binário de teste **obsoleto** (nomes de teste que não existem mais no fonte); a recompilação seguinte passou a lib inteira (89/89). |
| `node scripts/check-render-contracts.mjs --strict` | **exit 0**, 0 erro, 1 aviso isento, 0 pendente, **8 ok** — `RESULTADO: APROVADO` |
| `cargo check -p render-service --no-default-features --features web --target wasm32-unknown-unknown` | **exit 0** (o módulo `job` é `native`; o still web é F1.17) |

### 1.2 PNG de fumaça — regenerado e conferido

O teste `render-service/tests/still_smoke.rs` apaga o diretório no fim. Copiei o arquivo durante a execução
(watcher em `/tmp/opencode/snap{1..4}`) e rodei o teste 4 vezes:

| Propriedade | Valor |
|---|---|
| Tamanho | **1 895 392 B** em todas as 4 execuções |
| BLAKE3 (`render_core::blake3_tagged`) | **`blake3:8dc59b62586dbae1a6310ffca4015f44232634ca7f18e1af6ad175348ce7414d`** — confere com `ROADMAP-V1.md:216` |
| SHA-256 (4 execuções) | `4ccf0bdb1cb79a6c46652b68845e81153275b77874ea32879a23b99675d96f60` — **byte-idêntico** |
| Formato | PNG 1920×1080, 8-bit, **RGB** (color type 2, `alpha:false`), entrelace 0 |
| Chunks | **somente `IHDR`, `IDAT`, `IEND`** — sem `sRGB`, `gAMA` ou `iCCP` |
| Conteúdo | 1 438 cores distintas; min/max/média 89/231/179,25; cantos claros e centro escuro — imagem real, sem HUD |
| Origem | `GpuStillRenderer` cria `FrameGraph::new(1920,1080)`; não lê o canvas da prévia |

O tamanho é o mesmo do relatório; o PNG não está versionado em `tests/render/out/` (só o de F1.10), mas é
**reproduzível** pelo teste acima. O filtro `Sub` em todas as linhas explica os 1,9 MB (o PNG de F1.10 tem
2,33 MB por causa do dither).

### 1.3 Nota de ambiente — workspace vermelho por F1.9 em voo

`cargo test --workspace` falha em 5 testes de `tests/sidecar.rs` no helper `auth_handshake` (linha 285):
ele exige `hello.render.preview == "none"` quando não há `HESTIA_PREVIEW_SHM`, mas o serviço atual anuncia o
**fallback `"ws"`** (ALTO-2 da F1.9). `render-service/src/preview/mod.rs` tem mtime **15:09**, posterior ao
`sidecar.rs` (**14:45**); `host.rs` já foi atualizado (15:03). A mesma edição deixou o `cargo fmt` vermelho
(3 diffs em `preview/{mod.rs,shm.rs}`). Não é regressão da F1.11 — os testes de job passam —, mas o gate
`cargo test --workspace` e o `fmt` só ficam verdes quando o dono da F1.9 fechar o helper e formatar os
arquivos. O primeiro `cargo test` desta revisão também rodou um binário de teste obsoleto (4 falhas em
`host`/`preview` com nomes de teste que não existem mais); ele foi substituído na recompilação seguinte.

### 1.4 Sonda de cancelamento pelo fio (sidecar real)

Escrevi uma sonda descartável em `/tmp/opencode/cancel_probe.rs` (não entra no repositório) contra
`target/debug/hestia-renderer`, com a cena `REF-praca-v1` e o settings default, job 640×360/32:

```
done path=.../job_done_then_cancel.png bytes=213276
CANCEL-AFTER-DONE: [{"code":"unknown_job",...},{"ack":6,...}]
CANCEL-1 (job ativo): [{"code":"cancelled",...},{"ack":8,...}]
CANCEL-2 (mesmo jobId): [{"code":"unknown_job",...},{"ack":9,...}]
```

E, no segundo job, o cancelamento chegou durante `encoding` (progresso 0,92):

```
job_double_cancel.png  213276 B   (arquivo final existe)
terminal recebido: render.job.error{code:"cancelled"}
```

Ou seja: **o `done` de um still concluído foi trocado por `cancelled` e o PNG ficou órfão**, sem `.part`.
Isso reproduz o **B1** de forma independente do teste unitário.

---

## 2. O que estava correto na 1ª passada (histórico)

1. **Re-render, não framebuffer da prévia.** `GpuStillRenderer::render` cria um `FrameGraph` novo em
   `width×height` do request (`job/still.rs:48-62`); `still.rs:134` valida `frame.width/height` contra o
   pedido; o teste de fumaça e a sonda gravam 1920×1080 e 640×360, nunca o canvas. Nenhuma referência a
   `preview`/canvas existe em `job/**`.
2. **Pins.** `dispatch.check_pins` exige `sceneRevision == state.revision`, confere `cameraRev`/`settingsRev`
   e o `settingsHash` canônico antes de reservar o job (`dispatch.rs:747-780`); a câmera/settings inline são
   autoritativas e não alteram a sessão; o job recebe um **clone** de `scene.render_snapshot()`
   (`session.rs:739-756`). Deltas durante o job são bufferizados (`state.rs:310-346`).
3. **Sem mutação de cena/câmera/`Project.render`.** `run_still` só lê `&SceneSnapshot`, `&CoreCamera`,
   `&CoreSettings`; o teste `still_smoke` compara revisão e câmera antes/depois.
4. **Escrita atômica.** `.part` com `create_new` → `write_all` → `sync_all` → `rename` → `fsync` do
   diretório, recusa de overwrite e remoção do `.part` em erro/cancel (`job/output.rs:136-171`); o teste
   `cancel.rs` deixa um `.part` órfão e prova que ele some.
5. **Guardas.** `layers`/`objectIdMap` e EXR → `unsupported_feature` antes da GPU (`output.rs:65-78`,
   `path_guard.rs`); `dir` absoluto, canonicalizado, sob `welcome.render.outputRoots`, `basename` sem
   separador/`..` → `bad_output` (`output.rs:80-104`); traversal e relativo testados.
6. **Campos do `done`.** `path`, `bytes`, `hash` (BLAKE3 do arquivo final), `seed`, `frameIndex: 0`,
   `settingsHash`, `exposureEv`, `stats`; `re` ecoa o `id` do request; nenhum pixel/base64 (teste
   `still_smoke` e sonda).
7. **Progresso monotônico no caminho normal.** `JobState::enter` não regride e a fase não volta
   (`job/state.rs:97-126`); a sonda viu 0,0 → 0,20 → 0,86 → 0,92. O defeito é só nas fases terminais (§3).
8. **Cena durante job.** Snapshot é recusado (`JobActive`), delta é acked e bufferizado, aplicado no terminal
   (`state.rs:318-346`, `sidecar.rs:950-1060`); o job não “espera” a cena mudar.

---

## 3. Achados da 1ª passada (histórico)

> B1, A1, A2, M1, M2, M3, M4 e M6 foram **corrigidos**; ver §0.1. Os itens abaixo ficam como registro do
> parecer original; os baixos que seguem valendo estão resumidos em §0.4.5.

### Bloqueante

#### B1 — A corrida `done × cancel` perde um `done` já concluído e deixa o PNG órfão

**Onde:** `crates/render/render-service/src/session.rs:676-685` (ramo `StillOutcome::Done(_)` do
`render.cancel`).

**O que acontece:** o `render.cancel` faz `active.cancel()` e depois trata **qualquer** `Done` como
`cancelled`:

```rust
StillOutcome::Done(_) | StillOutcome::Failed(_) => job_error_json(..., JobErrorCode::Cancelled, ...)
```

Se o job terminou (arquivo renomeado, hash calculado) e o cancel chega antes de `poll_job` drenar o
terminal, o `done` é **descartado** e o host recebe `render.job.error{cancelled}`. O PNG final fica no
disco, sem `done`, sem entrada na galeria e sem `path/hash` — o pior dos dois mundos. A sonda provou:
`job_double_cancel.png` (213 276 B) existe e o terminal foi `cancelled`.

**Contra:** `PROTOCOLO §3.12` (“a corrida `done` × `cancel` é ganha por quem chegou primeiro”), §5.2 #4,
§10 #12 (“done vence, sem erro espúrio”) e o aceite do card (“cancelar no meio não deixa `.part`” — aqui
não há `.part`, há um arquivo completo não anunciado).

**Correção:** se `active.cancel()` devolver `StillOutcome::Done`, **envie o `done`** (o cancel é tarde
demais; registre no log) e trate o job como terminal concluído. Só sintetize `cancelled` quando o outcome
for `Failed(Cancelled)`/timeout ou quando não houver terminal. Nunca apague o arquivo já renomeado.
Teste: injetar um `StillOutcome::Done` (renderer falso que conclui) e enviar `render.cancel` antes do
`poll_job`; exigir `done` e nenhum `error`.

### Alto

#### A1 — `render.cancel` não é idempotente no fio; job terminal responde `unknown_job`

**Onde:** `session.rs:596-611` (ramo sem `peer.job`) e `:630-644` (jobId diferente).

**O que acontece:** depois do primeiro cancel (ou de um `done` natural), `peer.job` e `dispatch.job_id()`
são `None`. Um **segundo** `render.cancel` com o mesmo `jobId` cai em `!requested_active` e emite
`render.job.error{code:"unknown_job", retryable:false}`. A sonda confirmou tanto o cancel **depois do
`done`** quanto o **cancel repetido**. O `PROTOCOLO §3.12` diz “Idempotente: repetir não é erro” e “Job já
terminal → só `ack`; não emite `error`”. O `ack` sai, mas o `error` espúrio também.

**Correção:** guardar por conexão o último `jobId` terminal (e o status done/error/cancelled). Se o
`jobId` do cancel casar com esse registro, responda **somente** o `ack` (sem `render.job.error`); só
`unknown_job` para um id que nunca existiu nesta conexão. Teste: cancelar duas vezes o mesmo job e
cancelar depois de `done`, exigindo `ack` e nenhum `error`.

#### A2 — Falha ao aplicar delta bufferizado substitui um `done` válido

**Onde:** `session.rs:332-352` (`poll_job`): `terminal_error = job_terminal_error(buffered, ...)` e
`let message = terminal_error.unwrap_or_else(|| outcome.to_value());`.

**O que acontece:** se o job terminou bem (PNG válido e `done` pronto) mas um delta bufferizado não aplica
no terminal (base errada, blob perdido), o `done` é trocado por `stale_scene`/`asset_missing`. O arquivo
existe e não é anunciado. A regra de `PROTOCOLO §6.3`/`CONTRATO-CENA §4.6` é: o job termina, os deltas
são aplicados **depois**, e a falha gera `scene.resync` — não um terminal de job diferente. O caso
`cancel` já tem teste (`L8`), o caso `done` não.

**Correção:** se `outcome.is_done()`, envie sempre o `done` e trate a falha do buffer como
`scene.resync`/aviso (o `resync` já é enviado nas linhas 336-340); reserve `terminal_error` para quando o
próprio job falhou.

### Médio

#### M1 — `stats.samples` ecoa o pedido; o still renderiza **uma** amostra

**Onde:** `job/still.rs:199` (`samples: Some(request.output.samples)`); `frame_graph.rs:217-500` não tem
laço de amostras, jitter nem acumulação. O job de fumaça pede 32 e o `done` anuncia 32, mas o frame é um
único raster. `still_smoke.rs:102` só compara o eco.

**Correção:** implementar N amostras (ou declarar no `DESVIOS.md` e reportar `samples: 1` / o valor
efetivo), para o gate “samples 32” não ser narrativa. A F1 pode manter 1 spp, mas o campo não pode mentir.

#### M2 — PNG sem metadado sRGB/iCCP, mas `done.icc = "sRGB2014"`

**Onde:** `job/still.rs:189-190`; `render-post/src/encode_png.rs:110-117` (só `IHDR`/`IDAT`/`IEND`).

O encode aplica o OETF sRGB uma vez e o `colorSpace:"srgb"` é correto, mas o arquivo **não tem**
`sRGB`, `gAMA` nem `iCCP` (conferido no PNG de fumaça). Anunciar `icc:"sRGB2014"` é afirmar um metadado
que o arquivo não tem. **Correção:** embutir `iCCP`/`sRGB` no encoder ou omitir `icc` (e manter
`colorSpace`); o protocolo diz “ICC quando disponível”.

#### M3 — Allowlist cai para `/tmp` quando `outputRoots` está vazio ou não resolve

**Onde:** `job/output.rs:37-57` (`defaults`/`from_roots_or_default`) e `session.rs:755`.

`welcome.render.outputRoots` vazio (ou com raízes que não canonicalizam) vira a política de fumaça
`temp_dir + /tmp`. O `PROTOCOLO §3.6` exige `dir` sob uma raiz anunciada; um host que anuncie zero raízes
ganha escrita em qualquer lugar de `/tmp`. **Correção:** no perfil nativo, raiz vazia = `bad_output`;
deixe o fallback só em construtor de teste/headless explícito.

#### M4 — Progresso terminal com fase `error`/`cancelled`, fora do enum de §3.10

**Onde:** `job/state.rs:22-31` (`Cancelled`/`Error` em `as_str`), `job/still.rs:221-229` (`progress(&state)`
depois de `finish_cancelled`/`finish_error`).

`PROTOCOLO §3.10` só admite `queued|preparing|building_bvh|rendering|denoising|encoding|writing|done` em
`render.job.progress`, e “depois de done/error, nenhum progresso”. O `done` sai como progresso 1,0 e as
falhas emitem `phase:"error"`/`"cancelled"` antes do `render.job.error`. **Correção:** pare o progresso em
`writing`; não chame `progress` depois de `finish_*` (o terminal já é o `error`).

#### M5 — `render.cancel` bloqueia a thread `control` e não interrompe o frame

**Onde:** `session.rs:649` (`active.cancel()` faz `join`); `job/still.rs:48-61` só confere o token
antes/depois de `run_frame`.

Um frame 4K/64 MP ou um encode lento impede o cancel de responder em ≤500 ms e trava `ack`/heartbeat
durante o `join`, contra `PROTOCOLO §3.12`. **Correção:** tornar o renderer cancelável por passe/tile
(ou por amostra), ou emitir `cancelled` logo após marcar o token e concluir limpeza/`join` em segundo
plano, desde que o `.part` seja removido antes do terminal.

#### M6 — Todo erro de GPU vira `gpu_lost` (inclusive OOM de alocação)

**Onde:** `job/mod.rs:51` (`StillError::Gpu(_) => GpuLost`), `job/still.rs:56-58`.

`FrameGraph::new`/`run_frame` devolvem `Gpu(...)` tanto para device perdido quanto para falha de alocação
(um job 8192×8192 chega a 64 MP). O protocolo distingue `out_of_memory` (retryable com resolução menor) de
`gpu_lost` (uma tentativa). **Correção:** mapear `wgpu::OutOfMemory`/`MemoryAllocation` para
`out_of_memory` e reservar `gpu_lost` para device perdido; `internal` para o resto.

### Baixo

| # | Achado | Onde | Correção |
|---|---|---|---|
| b1 | Janela TOCTOU entre `path.exists()` e `rename`: um arquivo criado nesse intervalo é sobrescrito silenciosamente. Herdado do M6/F1.10. | `job/output.rs:143-162` | `renameat2(RENAME_NOREPLACE)`/`link` ou revalidar + tratar `AlreadyExists`. |
| b2 | Falha do `fsync` do diretório retorna `io` **depois** do `rename`: o job “falha” mas o PNG final fica no disco. | `job/output.rs:166-170` | Tratar como aviso/sucesso (arquivo já durável) ou remover o final no erro. |
| b3 | Panic na thread do job (encode/hash) não passa pelo `match Err` do `run_still`; o `.part` pode ficar. | `job/still.rs:209-230`; `mod.rs:150-177` | `catch_unwind` no worker com limpeza do alvo, ou limpar no `Drop` do `ActiveJob` guardando o target. |
| b4 | `retryable` de `cancelled` é `false` no caminho natural e `true` no caminho do `render.cancel` (o protocolo tem tabelas divergentes: §3.13 “sim (novo pedido)”, §7.2 “não”). | `job/still.rs:250-256`; `session.rs:678-684`; `PROTOCOLO.md:879/1180` | Escolher um valor e usar nos dois caminhos; documentar a interpretação. |
| b5 | `basename` com extensão é aceito (`casa.png` → `casa.png.png`), embora `PROTOCOLO §3.6` diga “sem extensão”. | `job/output.rs:102,108-121` | Rejeitar sufixo `.png`/extensão conhecida ou documentar como permitido. |
| b6 | Backend desconhecido é anunciado como `vulkan`. | `job/still.rs:295-302` | Anunciar o valor real ou `internal`/`other`; `stats` não é contrato, mas não deve mentir. |
| b7 | `deadlineMs` só é checado antes de renderizar/gravar; encode lento e escrita podem ultrapassar e ainda anunciar `done`. | `job/still.rs:127,142,157` | Checar após encode e após o write; se estourou, `timeout` + limpeza. |
| b8 | Dois escritores atômicos (job e `render-post`) com regras que podem divergir. | `job/output.rs:136-171` × `render-post/src/encode_png.rs:126-181` | Extrair um `write_png_atomic_cancellable` único em `render-post` e reutilizar no job. |
| b9 | Não há `F1.11-RELATORIO.md` nem artefato versionado do PNG de fumaça; a evidência está só na linha do `ROADMAP`. | `docs/render/reviews/` | Publicar o relatório com comando/exit code, hash e o caminho do artefato (ou o `still_smoke` como gerador oficial). |
| b10 | `run_still` não confere `scene.revision == request.scene_revision`; depende de `dispatch.check_pins`. Chamadas diretas (teste, futuro worker) podem pinar revisão falsa. | `job/still.rs:118-134` | Rejeitar `stale_scene` no próprio job (defesa em profundidade). |
| b11 | C10 (still determinístico) não é validado: `deterministic:true` com `exposure.auto=true` é aceito e `exposureEv` só ecoa o EV (a fixture de fumaça tem `auto:true`). Na prática a F1 não tem auto-exposure, então o EV é fixo. | `job/still.rs:166-178`; `render-core/src/settings.rs:79-85` | Usar `exposure_is_fixed()` e recusar `invalid_settings`, ou congelar/registrar o EV convergido; declarar em `DESVIOS` se ficar para F2. |

---

## 4. Conformidade da 1ª passada (histórico)

| Item pedido | Situação |
|---|---|
| 1. Re-render no tamanho do request, pins, sem mutar cena/câmera/`Project.render` | **OK** — §2.1–§2.3 |
| 2. PNG 8-bit sRGB, `.part`→`fsync`→`rename`, sem overwrite, sem `.part` residual | **OK com ressalvas** — M2 (metadado), b1 (TOCTOU), b2 (fsync do diretório) |
| 3. Cancelamento idempotente, `error{cancelled}`, remove `.part`, corrida `done × cancel` | **REPROVADO** — B1 (done perdido) e A1 (idempotência) |
| 4. Guardas `layers`/`objectIdMap`/EXR/path | **OK** — `unsupported_feature`/`bad_output` antes da GPU; M3 é a única frouxidão (fallback `/tmp`) |
| 5. Campos `path/bytes/hash`, `seed`, `frameIndex=0`, `settingsHash` | **OK** — conferidos no teste e na sonda; hash do arquivo final |
| 6. Gates | clippy/strict/wasm **0**; `fmt` **0** na 1ª passada e **1** depois da edição da F1.9 (3 diffs em `preview/**`, nenhum na F1.11); `cargo test --workspace` vermelho por F1.9 em voo (§1.3); PNG de fumaça **byte-idêntico** |
| 7. Riscos procurados | Sem leitura de viewport; progresso monotônico no caminho normal (M4 nas fases terminais); sem overwrite acidental no caminho normal (b1); `.part` limpo (b3 em panic); traversal recusado; sem pixel no `done`; cancel libera o job |

---

## 5. Recomendação da 1ª passada (histórico)

Corrigir **B1** e **A1** (curto e localizado em `session.rs`), **A2** (mesma família de terminal) e, no
mínimo, **M1/M2** antes de reabrir a revisão. Os demais médios podem virar `DESVIOS` com dono/fase se o
coordenador preferir não ampliar a F1. Re-revisão deve repetir a sonda de cancelamento (cancelar depois do
`done` e duas vezes o mesmo job) e o `cargo test --workspace` **depois** de a F1.9 fechar o helper
`auth_handshake` e o `fmt` dos arquivos `preview/**`.

**Veredito: REPROVADO** (B1 + A1/A2). O still de fumaça em si — resolução, conteúdo, hash, ausência de
pixels e escrita atômica — está correto e reproduzível.

> **Veredito vigente após a re-revisão de 2026-11-21: APROVADO COM RESSALVAS** — ver §0.
