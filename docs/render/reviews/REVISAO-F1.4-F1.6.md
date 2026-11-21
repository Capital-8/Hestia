# Parecer independente — F1.4 (canal de cena) e F1.6 (sidecar nativo)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`.
- **Branch declarada:** `feat/render-enscape-like` (lida só de `.git/HEAD`; **não há `git` no `PATH`** deste
  ambiente — `git: comando não encontrado` —, então não foi possível provar a branch por comando, diffar contra a
  base nem garantir “specs intocadas” por `git status`).
- **Data do parecer:** 2026-11-21. Snapshot de leitura: **12:00–12:02** (mtime/md5 no §1.1). **F1.4 ainda editava
  `render-core/src/{delta,scene,validate}.rs` durante esta revisão** (mtimes 11:56–11:59): o parecer vale para o
  snapshot declarado; os arquivos de F1.4 não mudaram depois de 11:59:12.
- **Escopo:** cards **F1.4** e **F1.6** de `docs/render/PLANO-F1.md`; `PROTOCOLO §1.4/§1.5/§2/§3.1–§3.3/§6/§7.1/
  §8/§10`, `ARQUITETURA-RUST §3.2–§3.6/§3.8/§6.4/§9`, `CONTRATO-CENA §3.3/§4/§5/§7`. Código lido:
  `crates/render/render-protocol/src/{blob,limits,scene,envelope}.rs`,
  `crates/render/render-core/src/{cache,delta,scene,validate}.rs`,
  `crates/render/render-service/src/{scene_channel,state,buffer,host,security,auth,session,lifecycle,log,main,params}.rs`
  e `crates/render/render-service/tests/{common,snapshot_blob,delta_order,resync,sidecar}.rs`.
- **Limite de escopo:** não editei código, spec, schema nem fixture; **não fiz commit**. A única escrita é este
  arquivo. Os gates foram executados no workspace `crates/render`.
- **Regra de julgamento:** prevalece o documento dono do assunto (`PLANO-F1 §0`), nunca “o código que já existe”.
  Onde o card e o `PROTOCOLO` divergem, o `PROTOCOLO` vence.

## 1. Evidência executada

### 1.1 Snapshot e hashes

| Arquivo | mtime | md5 |
|---|---|---|
| `render-core/src/delta.rs` | 11:57:47 | `d45be912…b347` |
| `render-core/src/scene.rs` | 11:57:47 | `77d753b0…22c8` |
| `render-core/src/validate.rs` | 11:59:12 | `14c22a38…31d3` |
| `render-protocol/src/blob.rs` | 11:31 | `fc7d579f…e8f1` |
| `render-service/src/scene_channel.rs` | 11:36 | `ac18917a…e697` |
| `render-service/src/state.rs` | 11:45 | `2fc03fdc…2448` |
| `render-service/src/session.rs` | 11:45 | `5f234471…e8f3` |
| `render-service/src/host.rs` | 11:46 | `e0bc53d0…e36` |

> **Concorrência:** a F1.4 editou `delta.rs`/`scene.rs`/`validate.rs` entre 11:56 e 11:59, depois do início desta
> leitura. Tudo o que este parecer afirma sobre F1.4 foi reconferido nesse snapshot (12:00–12:02) e os gates abaixo
> rodaram nele. Não houve edição posterior até o fechamento.

### 1.2 Comandos (todos em `crates/render`, exit codes reais)

| Verificação | Resultado |
|---|---|
| `cargo fmt --all -- --check` | **exit 0** (sem diff) |
| `cargo clippy --workspace --all-targets -- -D warnings` | **exit 0**; workspace recompilado (37,01 s), sem warning |
| `cargo test --workspace` | **exit 0**: **178 testes verdes, 0 falhas, 1 ignorado** (`snapshot_de_1m_triangulos_em_ate_3s`); `render-core` unit 15 + `camera` 7 + `hash` 9 + `settings` 7 + `validate` 17; `render-protocol` unit 10 + `blob_header` 9 + `decode` 18 + `hello_blocks` 13 + `limits` 8; `render-service` unit 34 + `delta_order` 7 + `resync` 8 + `sidecar` 5 + `snapshot_blob` 7 (1 ignorado); `render-wasm` 1 |
| `cargo test --release -p render-service --test snapshot_blob -- --ignored --nocapture` | **exit 0**: `snapshot 1 M triângulos: 0.113 s (24036032 bytes de blob)` ≤ 3,0 s |
| `cargo check -p render-service --no-default-features --features web` | **exit 0** (feature `native` isola socket/token; `ARQUITETURA §9` #2) |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**, exit 0: 0 erros, 1 aviso isento (`LiveRenderOverlay.tsx`), 1 pendente (`apps/web/src/render`), 8 ok |

**Leitura crítica dos gates:** os quatro primeiros estão verdes, mas **nenhum deles exercita o binário
`hestia-renderer` recebendo um blob pelo WebSocket**. `snapshot_blob.rs`, `delta_order.rs` e `resync.rs` chamam
`SceneChannel`/`SceneState` **em processo**; `sidecar.rs` fala WebSocket, porém só manda um snapshot inline
**inválido pelo contrato** (sem `contract`, `sceneHash`, `camera`, `units`, `axes`) e verifica que ele foi
“aplicado” (ver B1). O verde, portanto, não cobre o caminho de F1.4 exposto ao host.

## 2. F1.4 — o que está correto (no módulo `SceneChannel`/`SceneState`)

Estes itens **passam** e foram provados por leitura + teste; o problema é que quase nada disso está no processo
que fala com o host (ver §3).

- **Manifesto antes de alocar.** `scene_channel.rs:166-169` valida **todos** os manifestos antes de criar
  `PendingScene`; `blob.rs:244-277` recusa `id=0`, `kind≠mesh`, `byteLength=0`, acima de `max_blob_bytes`,
  `chunks=0/>32`, `byteLength > chunks×16 MiB` e hash fora de `blake3:<64 hex minúsculo>`. Só então
  `BlobReassembler::new` reserva **exatamente** `byteLength` com `try_reserve_exact` (`blob.rs:302-315`), e o
  envelope já limitou a soma dos blobs a 512/192 MiB (`envelope.rs:516-518`, `limits.rs:253-271`). Não há
  alocação guiada por `payloadLen` do atacante antes da validação.
- **HSR1 antes do payload.** `BlobHeader::decode` checa `len ≥ 32` antes de qualquer leitura e valida magic,
  `version`, `kind`, `flags` reservados, `reserved=0`, `chunkCount∈1..=32`, `chunkIndex<chunkCount`,
  `payloadLen ≤ 16 MiB` e `payloadLen == frame.len()-32` (`blob.rs:123-220`). O payload é **empréstimo** do quadro,
  não cópia (`&frame[32..]`).
- **Ordem, hash e ack tardio.** `BlobReassembler::push` exige `chunkIndex == next_chunk` e
  `seq/blobId/chunkCount` iguais ao manifesto (`blob.rs:332-352`); soma parcial nunca passa de `byteLength`
  (`:357-360`); ao fechar, o tamanho tem de bater e o BLAKE3 do resultado tem de casar (`:367-379`). O ack só é
  emitido em `SceneResponse::applied`, chamado por `finish` **depois** de `apply_snapshot/apply_delta`
  (`scene_channel.rs:286-321`). Teste `snapshot_com_blob_so_da_ack_depois_do_hash`
  (`tests/snapshot_blob.rs:16-46`) verifica `ack == None` em todos os chunks intermediários.
- **Cena comutada atomicamente — prova.** O caminho é *preparar → validar → comutar*:
  `apply_snapshot` (`state.rs:227-241`) chama `prepare_snapshot` (`:310-325`), que decodifica blobs, confere
  `HSM1`+hash de malha (`validate.rs:1023-1029`), materializa arrays e roda `validate_snapshot` **sem tocar** em
  `mirror`, `meshes`, `camera`, `terrain`, `visibility` ou `overrides`; só `commit_snapshot` (`state.rs:409-433`)
  constrói um `MeshCache` novo e faz `load_snapshot`. Todos os passos falíveis ocorrem antes da primeira mutação, e
  `SceneState` é single-thread (o dono chama `on_json/on_binary` em sequência), então não há interleaving que
  observe meio estado. `tests/snapshot_blob.rs:50-83` corrompe o **último** chunk: o resultado é `bad_blob` +
  `resync`, `state.has_snapshot()==false`, `revision()==0`; o snapshot de recuperação aplica inteiro.
  `apply_delta_atomic` (`delta.rs:49-72`) faz o mesmo para delta: `plan_delta` (`:74-121`) simula adds/updates/
  removes sobre conjuntos de ids e só aplica se **todas** as ops passarem; teste
  `op_invalida_nao_aplica_nem_a_primeira` (`delta.rs:242-262`).
- **Delta só com `baseRevision` exata.** `delta.rs:53-62` compara `delta.base_revision != mirror.revision` antes
  de planejar; `validate.rs:504-519` exige `revision = baseRevision+1`. `tests/delta_order.rs:58-78` cobre base
  errada (não aplica, pede resync) e base exata (aplica na ordem).
- **Cabeçalho corrompido não dá panic — prova.** `read_u32` (`blob.rs:223-225`) só é chamado com `len ≥ 32` e
  offsets fixos ≤ 28; `payload = &frame[32..]` só depois da checagem. `tests/snapshot_blob.rs:85-135` alimenta 8
  quadros corrompidos (vazio, 31 B, magic errado, `chunkCount=0`, `chunkIndex=9`, `reserved≠0`, `payloadLen=u32::MAX`,
  `kind=2` com payload) sob `catch_unwind`: nenhum panic, nenhum aplica. O fuzz de `PROTOCOLO §10 #16` está coberto
  no caso dos 8 quadros; não é fuzz aleatório exaustivo (ver M6).
- **Buffer 8/64 MiB.** `buffer.rs:47-56` conta deltas e bytes e limpa no estouro; `state.rs:244-259` ack +
  bufferiza durante job; `:266-298` aplica em ordem no terminal. `tests/delta_order.rs:157-198` enche 8, o nono
  estoura, `buffered_deltas()==0` e o resync sai **depois** do job.
- **Timeout de 120 s.** `params.rs:17-18` = `120_000`; `scene_channel.rs:260-274` descarta o parcial e devolve
  `blob_timeout` não fatal; `tests/resync.rs:14-38` prova 120 999 ms sem ação e 121 000 ms com `BlobTimeout`.
- **Motivos de resync.** Os seis valores de `PROTOCOLO §3.3` existem com `snake_case` (`scene.rs:36-46`) e
  `resync_message` numera com `seq` e `id` (`scene_channel.rs:353-364`); `tests/resync.rs:79-116` cobre os seis.

<!-- sec-f14-findings -->
