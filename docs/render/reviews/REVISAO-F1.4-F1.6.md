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

**Leitura crítica dos gates:** os gates estão verdes, mas **nenhum deles exercita o binário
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
  `HSM1`+hash de malha (`validate.rs:1033-1039`), materializa arrays e roda `validate_snapshot` **sem tocar** em
  `mirror`, `meshes`, `camera`, `terrain`, `visibility` ou `overrides`; só `commit_snapshot` (`state.rs:409-433`)
  constrói um `MeshCache` novo e faz `load_snapshot`. Todos os passos falíveis ocorrem antes da primeira mutação, e
  `SceneState` é single-thread (o dono chama `on_json/on_binary` em sequência), então não há interleaving que
  observe meio estado. `tests/snapshot_blob.rs:50-83` corrompe o **último** chunk: o resultado é `bad_blob` +
  `resync`, `state.has_snapshot()==false`, `revision()==0`; o snapshot de recuperação aplica inteiro.
  `apply_delta_atomic` (`delta.rs:49-72`) faz o mesmo para delta: `plan_delta` (`:74-121`) simula adds/updates/
  removes sobre conjuntos de ids e só aplica se **todas** as ops passarem; teste
  `op_invalida_nao_aplica_nem_a_primeira` (`delta.rs:242-261`).
- **Delta só com `baseRevision` exata.** `delta.rs:53-62` compara `delta.base_revision != mirror.revision` antes
  de planejar; `validate.rs:484-501` exige `revision = baseRevision+1`. `tests/delta_order.rs:58-78` cobre base
  errada (não aplica, pede resync) e base exata (aplica na ordem).
- **Cabeçalho corrompido não dá panic — prova.** `read_u32` (`blob.rs:223-225`) só é chamado com `len ≥ 32` e
  offsets fixos ≤ 28; `payload = &frame[32..]` só depois da checagem. `tests/snapshot_blob.rs:85-135` alimenta 8
  quadros corrompidos (vazio, 31 B, magic errado, `chunkCount=0`, `chunkIndex=9`, `reserved≠0`, `payloadLen=u32::MAX`,
  `kind=2` com payload) sob `catch_unwind`: nenhum panic, nenhum aplica. O fuzz de `PROTOCOLO §10 #16` está coberto
  no caso dos 8 quadros; não é fuzz aleatório exaustivo (ver L4).
- **Buffer 8/64 MiB.** `buffer.rs:47-56` conta deltas e bytes e limpa no estouro; `state.rs:244-259` ack +
  bufferiza durante job; `:266-298` aplica em ordem no terminal. `tests/delta_order.rs:157-198` enche 8, o nono
  estoura, `buffered_deltas()==0` e o resync sai **depois** do job.
- **Timeout de 120 s.** `params.rs:17-18` = `120_000`; `scene_channel.rs:260-274` descarta o parcial e devolve
  `blob_timeout` não fatal; `tests/resync.rs:14-38` prova 120 999 ms sem ação e 121 000 ms com `BlobTimeout`.
- **Motivos de resync.** Os seis valores de `PROTOCOLO §3.3` existem com `snake_case` (`render-protocol/src/scene.rs:36-46`) e
  `resync_message` numera com `seq` e `id` (`scene_channel.rs:355-364`); `tests/resync.rs:79-116` cobre os seis.

## 3. F1.4 — achados

### BLOQUEANTE

**B1. O canal de cena não está ligado ao sidecar; o caminho que roda de verdade dá `ack` antes do hash e descarta
os chunks.** `session.rs:141-147` recebe `WsMessage::Binary`, incrementa `bad_binary` e **ignora** (“remontagem de
blobs é da F1.4”); `session.rs:288-301` trata `scene.snapshot` com `HostState::record_snapshot`
(`host.rs:233-240`), que só lê `snapshot["revision"]` e conta `entities`, registra no log “scene.snapshot
**aplicado**” e devolve `None`; `on_text` então emite `ack` incondicional (`session.rs:253-256`). O manifesto com
`blobs` é apenas logado (`session.rs:298-300`). `SceneChannel`/`SceneState` só aparecem em `lib.rs` e nos testes
(`grep` em `render-service/src` não encontra chamada em `session/host/main`). Consequência: um host que siga
`PROTOCOLO §1.5` recebe `ack` do JSON **antes** de mandar qualquer chunk, os chunks são descartados e o
renderizador nunca tem cena — exatamente o atalho que o card proíbe. `PROTOCOLO §3.1/§10 #4/#5/#7` e
`ARQUITETURA §9 #4` não são atendidos pelo binário. O teste `tests/sidecar.rs:285-297` não cobre o critério:
ele aceita um snapshot sem `contract`, `sceneHash`, `camera`, `units` ou `axes` — inválido por `CONTRATO-CENA
§3.1/§7.2` — e só verifica a linha de log.
**Correção:** ligar `SceneChannel`+`SceneState` ao `session` **agora** (o `ack` só pode sair quando
`SceneResponse.ack` existir; binário vai para `on_binary`; o `poll_timeout` precisa de um tick de 1 s no laço), ou,
até o F1.7, **recusar** `scene.snapshot`/`scene.delta` com `unsupported_feature` e **não dar ack**, removendo o log
“aplicado”. Em qualquer caso, teste ponta a ponta por WebSocket (A5).

**B2. `scene.delta` sem `baseRevision` no processo.** `host.rs:243-248` pega `delta["revision"]` e **sobrescreve**
`scene_revision`; `session.rs:302-308` dá `ack` e, se faltar `revision`, manda um `scene.resync` sem `id`. Não há
comparação com a revisão aplicada, não há `revision = base+1`, não há `scene.resync` para delta fora de ordem.
`CONTRATO-CENA §4.2` (“só vale se `baseRevision` for exatamente a revisão aplicada”), `§4.4` (“deltas
serializados”) e `PROTOCOLO §10 #6` ficam não atendidos no binário. O módulo `delta.rs:53-62` faz certo, mas ninguém
o chama. Um delta atrasado é acked e faz a revisão andar para trás/frente sem o estado correspondente; o próximo
delta “casa” com a revisão do host e diverge do backend sem resync.
**Correção:** mesma integração de B1; `ack` só depois de `apply_delta` retornar `Applied/Buffered`, e
`BaseRevisionMismatch` vira `scene.resync` numerado com `id`.

### ALTO

**A1. Snapshot durante job é adiado, mas `PROTOCOLO §6.3` manda recusar com `bad_request` — e deltas já acked são
descartados em silêncio.** `state.rs:229-240` guarda o snapshot em `deferred_snapshot` e devolve `Buffered` (ack);
`state.rs:266-277` no terminal comita o snapshot adiado e faz `buffered.clear()`. O teste
`tests/snapshot_blob.rs:235-255` **fixa** esse comportamento (“snapshot durante job fica adiado”), que contradiz o
`PROTOCOLO §6.3` (“`scene.snapshot` durante um job é recusado com `bad_request`”) e o `§6.1` (“nunca descarta
delta”): os deltas bufferizados foram acked e somem; o host acredita em `revision = R+n` e o backend está em `R2`.
Não há entrada em `DESVIOS.md`. **Correção:** recusar o snapshot no job com `bad_request` (§6.3) e deixar o host
esperar o terminal; se a deferência for desejada, registrar `DV-NN` e **não** acked os deltas que serão descartados.

**A2. Blob repetido em várias entidades expande a memória sem teto.** `state.rs:310-325` resolve as malhas
**antes** de `validate_snapshot`; `state.rs:367-381` copia `positions/normals/uvs/indices` para **cada** entidade
que referencia o blob. O envelope limita os blobs declarados a 512 MiB (`limits.rs:253-271`), mas não o array
expandido: um blob de 1 M triângulos (~24 MiB) repetido em 1.000 entidades materializa ~24 GiB antes de
`validate_snapshot` contar triângulos/entidades. `validate_snapshot_bytes` (`validate.rs:470-480`) existe e **não é
chamado** pelo serviço. `CONTRATO-CENA §3.3` manda a segunda entidade usar `shared: true`, mas nada no código impede
o mesmo `blobId` repetido; um host que use `binary` em vez de `shared` (ou um host com bug) derruba o sidecar por
OOM — `ARQUITETURA §7.1` lista DoS como ameaça e o limite de 16 M vértices/50 M índices é **por malha**, não
limita a soma expandida. **Correção:** decodificar cada `blobId` uma vez e compartilhar
`Arc<MeshArrays>` (não clonar para `mesh.positions`), e/ou contar os bytes expandidos (`vertexCount`/`indexCount`
por entidade) contra `max_snapshot_bytes` **antes** de materializar; teste com N entidades no mesmo blob e teto
baixo.

**A3. O cache por `mesh.hash` nunca libera malha que perdeu referência (delta).** `state.rs:300-307` insere no
`MeshCache` e nunca remove; `recount_refs` (`:435-449`) recalcula refcounts mas não chama `remove_if_unused`
(`cache.rs:149-155`) nem `evict_lru`; o cache nasce com `usize::MAX` (`state.rs:142` e `:418`), então a evicção por
pressão nunca roda. `CONTRATO-CENA §4.3` define a invalidação como “quando nenhuma entidade usa mais”, e `§3.3` é
explícito: “Remover a última entidade que usa um hash **libera o buffer** (LRU sob pressão)”. Numa sessão longa de
edição (add/remove de entidades com malhas distintas) o RSS cresce monotonicamente e
não há `cache_lost` porque o cache nunca perde nada — o oposto do previsto. **Correção:** no fim de
`apply_prepared_delta`, remover hashes com `refs == 0` (ou `retain(refs>0)`), e dar ao cache um teto real com
`evict_lru` se o card quiser pressão de VRAM; teste “remover a última entidade libera hash e bytes”.

**A4. `hello.render.features` anuncia só `mesh.inline`.** `host.rs:189`; o manifesto declara ainda
`capabilities` sem `render.control` (`host.rs:150`), embora o `session` aceite `render.settings.set`. `PROTOCOLO
§2.1` diz que `features` é a lista **efetiva** e que o host **não envia** o que não está nela: mesmo depois de B1
ser corrigido, um host conforme nunca mandará `mesh.blob`, `mesh.normals`, `mesh.uvs` ou
`material.metalness`. O comentário “blobs entram quando F1.4/F1.7 estiverem ligados” transforma a entrega de F1.4
em código inalcançável. **Correção:** anunciar as flags que o backend aceita (`mesh.blob`, `mesh.normals`,
`mesh.uvs`, materiais) na mesma constante que governa `SceneState`, e `render.control` no manifesto; teste de
`hello` asserindo a lista.

**A5. Nenhum teste exercita blobs pelo WebSocket — o verde certifica o stub.** `snapshot_blob.rs`,
`delta_order.rs` e `resync.rs` chamam `SceneChannel` em processo; o único teste de processo (`sidecar.rs`) manda
um snapshot inline incompleto e verifica “aplicado” (`:285-297`). Não há asserção de `ack` adiado no fio, de
`scene.resync` por hash errado, de descarte de parcial na desconexão, nem de ≥2 chunks reais. Sem isso, B1/B2
passam despercebidos por `cargo test`. **Correção:** teste de integração WS com manifesto + 2 chunks (>16 MiB),
hash errado no último, chunk fora de ordem e queda no meio; asserções de `ack`/`resync`/estado.

### MÉDIO

**M1. Motivos de `scene.resync` trocados.** `scene_channel.rs:305-313` mapeia `BadRequest`/`OutOfOrder` (chunk fora
de ordem, `seq`/`blobId`/`chunkCount` divergentes) para `ResyncReason::BlobHash`, e `tests/resync.rs:62-75` fixa
isso; `BlobHash` é o motivo de hash divergente (`PROTOCOLO §3.3`). `state.rs:292` transforma `InvalidScene` no
`finish_job` em `ResyncReason::Limit`. `scene_channel.rs:324-336` rebaixa `SceneTooLarge` para resync não fatal,
quando `PROTOCOLO §3.1` diz que `scene_too_large` é fatal (hoje quase inalcançável porque o envelope barra antes,
mas a classe está invertida). **Correção:** tabela explícita `erro → motivo/fatal` (ordem/manifesto =
`bad_request` fatal; hash = `blob_hash`; timeout = `blob_timeout`; cache = `cache_lost`; limite **após delta** =
`limit`; snapshot acima do limite = fatal) e teste por linha.

**M2. Avisos de op ignorada são descartados.** `delta.rs:49-72` só devolve `Vec<SceneWarning>` em
`apply_delta_atomic_with_warnings`; `state.rs:301` usa `apply_delta_atomic` e joga os avisos fora. `CONTRATO-CENA
§4.1` manda ignorar **com aviso**; um typo (`entity.updte`) ou uma op futura é acked, a revisão avança e não fica
registro. **Correção:** usar a variante com avisos, logar em `warn` (sem conteúdo de cena) e expor a contagem em
`stats`.

**M3. Hash de malha inline não é conferido antes de entrar no cache.** `state.rs:397-405` insere a malha inline
pelo `mesh.hash` declarado se o formato for válido; só blob passa por `verify_mesh_hash` (`validate.rs:1033-1039`).
Um hash inline errado envenena o cache e um `shared` posterior resolve geometria errada, contra `CONTRATO-CENA
§5.1` (“igual = bytes idênticos”). **Correção:** `verify_mesh_hash` também no inline (um BLAKE3 por malha inline;
o host já o calcula para deduplicar) e recusa `invalid_scene` sem aplicar.

**M4. O teste de perf mede memória, não o fio.** `tests/snapshot_blob.rs:148-186` entrega quadros `Vec<u8>` já
montados ao canal: não há framing WS, `Value` do snapshot nem `check_scene_total` em jogo. 0,113 s prova
decode+validação de 1 M triângulos em processo; `T-V1-047` fala do **sync** de 1 M triângulos. **Correção:**
rotular o número como “in-process” no relatório e deixar o número de fio para o bench do F1.7 (ou um teste de
integração com WS). O valor está folgado o suficiente para não ser o problema agora.

### BAIXO

- **L1. `MAX_CHUNKS=32` rígido.** `blob.rs:57`; com `--max-frame-mb 8`, um blob legal de 512 MiB exigiria 64
  chunks e vira `bad_frame`, embora o `hello` continue anunciando 512 MiB. Derivar de
  `min(16 MiB, max_binary_frame_bytes)` ou documentar que o flag é só de teste.
- **L2. `validate_snapshot_bytes`/`validate_delta_bytes` são API morta no fluxo** (só testes). O total
  declarado é coberto por `check_scene_total`, mas não há equivalente para o expandido (A2); ligar ou remover para
  não dar a ilusão de limite aplicado.
- **L3. `attach_seq` usa `seq.unwrap_or_default()`** (`scene_channel.rs:340-351`) depois de já ter exigido
  `seq`; é inofensivo, mas um `0` silencioso mascara um manifesto sem envelope se o chamador mudar.
- **L4. Fuzz de cabeçalho é dirigido, não aleatório.** Os 8 casos de `snapshot_blob.rs:85-135` cobrem os
  campos, mas `PROTOCOLO §10 #16` pede fuzz; um `cargo-fuzz`/proptest de 32 B aleatórios fecharia a lacuna.
- **L5. `snapshot_durante_job_fica_adiado` e o comentário de `state.rs:8-10`** documentam a deferência como
  se fosse o contrato; qualquer leitor futuro a toma por norma. Corrigir junto com A1.

## 4. F1.6 — o que está correto

- **Bind só em `127.0.0.1`.** `security.rs:27-29` fixa `Ipv4Addr::LOCALHOST` e `host.rs:290-294` só usa
  `bind_addr`; não existe flag de host. `security.rs:117-124` cobre `0.0.0.0`/LAN como não-loopback. `--port 0` é
  o padrão (`lifecycle.rs:48-49`), e a porta real vai no `ready`.
- **`Origin`/`Host` antes do `hello`.** A checagem roda no callback do handshake
  (`host.rs:337-370`) e devolve `403` sem abrir o WebSocket; `tests/sidecar.rs:314-336` manda um GET cru com
  `Origin: https://evil.example` e assere `403` **e** ausência de `hello` na resposta. `Policy::check`
  (`security.rs:82-106`) exige `Host` exatamente `127.0.0.1:<porta>`/`localhost:<porta>`/`[::1]:<porta>` e `Origin`
  por igualdade na allowlist; sem `Origin` só entra com `--allow-no-origin`.
- **HMAC, nonces e lockout.** `auth.rs:51-70` calcula HMAC-SHA256 sobre `"hestia-host|nonce_plugin|nonce_host"` e
  verifica em tempo constante (`verify_slice`); `auth.rs:242-249` pina o vetor RFC 4231. `Lockout`
  (`auth.rs:85-113`) bloqueia após 3 falhas por `LOCK_SECONDS` e zera no sucesso; `host.rs:317-322` recusa antes do
  handshake enquanto bloqueado. `tests/sidecar.rs:338-363` prova 3 falhas → recusa → expiração → sucesso.
- **Token.** `TOKEN_BYTES=32`/`TOKEN_HEX_CHARS=64` (`params.rs:23-28`), gerado no primeiro boot
  (`auth.rs:156-191`), cria com `mode(0o600)` (`:186-191`) e reaplica `0600` no boot seguinte. O valor não tem
  `Debug` (`auth.rs:122-126`, teste `:298-305`), não há flag de token (só `--token-file`), e o stdout recebe apenas
  `token_created` com o **caminho** (`main.rs:161-163`). `tests/sidecar.rs:262-310` assere 64 hex, `0600` e
  ausência do valor em stdout/stderr/log.
- **Flags e `ready`.** `lifecycle.rs:109-155` aceita `--port/--parent-pid/--log-file/--log-level/--headless/--bench/
  --scene-file/--max-frame-mb` além das do 1.1; `usage()` e `lifecycle.rs:304-314` provam que
  `--preview-shm` **não** existe (nome do shm vem de `HESTIA_PREVIEW_SHM`, `host.rs:31-34/59-110`). `ready` é uma
  linha JSON com `t`, `port`, `pid`, `version`, `protocol`, `contract`, `preview`, `headless`
  (`main.rs:92-103`); `tests/sidecar.rs:253-260` confere porta > 0, pid do filho e versão.
- **Rotação de log.** `log.rs:247-273` mantém atual + `.1..4` com 10 MiB cada (`params.rs:33-36`); teste
  `log.rs:351-365` força rotação com limites pequenos e verifica que `.3` não existe com `keep=3`. Falha de escrita
  não derruba o processo (`log.rs:236-244`).
- **`--parent-pid` e `bye`.** `lifecycle.rs:198-228` sonda o pai a cada 500 ms e chama `shutdown`; `run_connection`
  manda `bye` e sai (`session.rs:127-131`). `tests/sidecar.rs:388-397` mata o pai e exige exit 0; `:299-302` prova
  que `bye` encerra com código 0 e sem órfão (o `Drop` do teste só mata se ainda estiver vivo).
- **`hello` com `render.limits` e blocos.** `host.rs:154-198` publica `limits` do backend, `texture` RGBA8 e
  `shm.preview` quando o env é válido; `web` fica `None` (F1.17). `tests/sidecar.rs:214-224` e `:366-386` conferem
  `limits.maxEntities`, `preview`/`shm` (3 slots, stride 256, HSPV v1, unlink) e ausência de `web`.

## 5. F1.6 — achados

### ALTO

**A1-F16. Falha ao reaplicar `0600` é engolida; o serviço segue com token possivelmente legível por outros.**
`auth.rs:169-171` faz `let _ = restringe(path);` e devolve `Ok` mesmo se o `chmod` falhar; `restringe`
(`:201-205`) só é chamado no caminho de arquivo existente. `ARQUITETURA §3.5/§7.2 #4` exige `0600`. Com o caminho
padrão (dentro do home do usuário) o `chmod` normalmente funciona; o risco vira real com `--token-file` apontando
para diretório compartilhado ou arquivo pré-existente de outro dono — a leitura pode funcionar e o `chmod` não, e o
sidecar autentica com um token que o atacante conhece. **Correção:** tratar falha de `chmod` como erro de start
(fail closed), conferir dono (`metadata.uid() == euid`) e recusar symlink/hardlink; logar `error` sem o valor.

### MÉDIO

**M1-F16. O arquivo existente aceita token de 128 bits.** `auth.rs:163` aceita qualquer hexadecimal com **≥32**
caracteres, embora o contrato peça 256 bits (`ARQUITETURA §3.5`) e o próprio `token_valido` (`:213-216`) exija 64 —
e nunca é usado no carregamento. Um arquivo editado à mão (ou criado por versão antiga) enfraquece o pareamento sem
aviso. **Correção:** exigir exatamente `TOKEN_HEX_CHARS` (ou `token_valido`) e mensagem que mande apagar o arquivo.

**M2-F16. `ping` pré-auth mantém a única conexão viva para sempre; `bye` pré-auth mata o processo.**
`session.rs:197-210` permite `ack|ping|pong|bye|error` antes da prova; `:133-171` renova `last_seen` a cada quadro
e não há prazo de autenticação (heartbeat só fecha por silêncio). Qualquer cliente que passe `Origin` (inclusive uma
página do dev server/Tauri) ocupa o slot único indefinidamente sem token, e o app legítimo não reconecta; `bye`
antes do `auth` retorna `End::Quit` (`:334-338`). **Correção:** deadline de pré-auth (5 s, como o handshake), não
estender `last_seen` com `ping` antes de `authed`, e tratar `bye` pré-auth como fechamento de conexão, não do
processo; teste de conexão muda + tentativa legítima.

**M3-F16. Capacidades concedidas não são conferidas.** O `dispatch` aceita `render.settings.set`,
`camera.update` etc. sem olhar `welcome.granted`; `Message::check_capability` existe (`envelope.rs:317-319`) e não
é chamado; o `session` guarda `session_id` mas não a lista (`:273-287`). `PROTOCOLO §2.3/§8` (“cada mensagem
confere a concessão; `permission_denied` sem vazar detalhe”) fica sem enforcement no lado Rust. Também não chama
`validate_against_hello` para settings (`layers`, `denoise`). **Correção:** guardar `granted` no `Peer` e checar
antes do dispatch; teste de mensagem negada.

### BAIXO

- **L6. Segunda conexão fica na fila, não é recusada.** `host.rs:305-326` atende uma por vez, mas o backlog do
  `TcpListener` guarda a segunda e a serve quando a primeira fecha; `PROTOCOLO §1.7/§8` diz “segunda recusada”.
  Aceitar-e-fechar (ou `503`) quando `serve` está ativo.
- **L7. `--bench` e `--scene-file` são stubs.** `lifecycle.rs:138-148` só liga `headless`; `main.rs:38-50` apenas
  faz `stat` do arquivo. `PROTOCOLO §7.3` espera `case.json` do `--bench` (BENCHMARK §3). Declarar dívida do F1.18
  ou implementar.
- **L8. Log nasce com a permissão do umask.** `log.rs:286-288` abre sem `0600`; as linhas incluem caminhos
  (`main.rs:43`) e `token_created` loga o caminho do token (`:163`). `ARQUITETURA §3.6` proíbe caminho absoluto de
  projeto em **telemetria**, não no log local, mas `0600` é barato e coerente com o token.
- **L9. `preview: "none"` no desktop sem shm.** `host.rs:75-110` devolve `None` quando `HESTIA_PREVIEW_SHM` falta;
  o fallback do desktop é `ws` (`PROTOCOLO §2.1/§3.8`), que é da F1.9 — mas o `hello` já fecha a decisão. Anotar
  que o `welcome.render.preview` terá de corrigir, ou anunciar `ws`. **Registro exigido pelo card:** `ARQUITETURA
  §3.3` ainda lista `--preview-shm`, enquanto `§3.8` manda o nome por `HESTIA_PREVIEW_SHM`; o binário escolheu o env
  (lado mais restritivo, como o card autoriza), mas a divergência das duas seções não está em `DESVIOS.md`.
- **L10. `ready` sem `stats`** (`PROTOCOLO §7.3`); `--port` não é restrito a 1024–65535; `--allow-origin` aceita
  qualquer valor sem o aviso que `--allow-no-origin` recebe (`lifecycle.rs:122` vs `main.rs:60-63`); no não-Linux
  `parent_alive` devolve `true` (`lifecycle.rs:200-210`, limitação declarada no card).
- **L11. Corrida de criação do token.** Dois sidecars no mesmo `--token-file`: `create_new` faz o segundo falhar
  com “não foi possível gravar”; o supervisor (F1.8) não tem retry específico para isso. Baixo, mas vale mensagem
  acionável.

## 6. Atalhos procurados (checklist do pedido)

| Atalho | Resultado | Onde |
|---|---|---|
| Teste sem asserção real | **Sim** | `sidecar.rs:285-297` aceita snapshot inválido e só olha a linha “aplicado”; nenhum teste de blob por WS (A5) |
| Token em log/stdout/argv/protocolo | **Não** | Busca em `log.rs`/`main.rs`/`session.rs`: só o **caminho** em `token_created`; `AuthMode` redige; sem flag de token; teste `sidecar.rs:304-310` |
| Permissão não reaplicada | **Sim** | `auth.rs:169-171` engole falha do `chmod` (A1-F16) |
| Origem aceita por engano | **Não** | `security.rs:82-106` compara por igualdade; `null`/desconhecida = `403` antes do `hello` (`sidecar.rs:314-336`) |
| Ack antes do hash | **Sim** | `session.rs:288-301` + ack em `:253-256` (B1); no módulo o ack é tardio (`scene_channel.rs:286-321`) |
| Delta aplicado parcialmente | **Não no módulo / sim no binário** | `delta.rs:49-72` planeja tudo antes; `host.rs:243-248` aceita qualquer base (B2) |
| Buffer sem limite | **Não** | `buffer.rs:47-56` com 8/64 MiB; teste `delta_order.rs:157-198` |
| `unwrap` em entrada externa | **Não** | `blob.rs` indexa só após `len ≥ 32`; `expect` em `auth.rs:35/52` é RNG/HMAC (HMAC é infalível); `unreachable!` em `validate.rs:539` é guardado pelo `if let` anterior |

**Nota sobre o `unwrap`:** `getrandom::getrandom(...).expect(...)` (`auth.rs:35`) é o único ponto que pode abortar o
processo por falha de sistema (RNG indisponível); não é entrada do host, mas derruba o sidecar em vez de responder
erro. Baixo, vale `?`/erro de sessão.

## 7. O que não foi possível verificar

- **Branch/diff:** sem `git`, não há como provar que specs/fixtures não foram tocadas nesta entrega nem comparar
  com a base. A revisão é por leitura + gates no snapshot do §1.1.
- **Blob ponta a ponta:** não existe teste WS com chunks; B1/A5 são por leitura e pelo teste de processo.
- **GPU/prévia real, `device.lost`, readback, shm mapeado:** fora do escopo desta fatia (F1.9/F1.10) e sem
  dispositivo neste ambiente.
- **Fuzz aleatório do cabeçalho:** só os 8 casos dirigidos.
- **`--bench`/BENCHMARK §3:** o flag não executa benchmark; nada a medir.
- **Windows/macOS:** `parent_alive` assume vivo; ACL do token não testada (risco já declarado no card).

## 8. Veredito

| Card | Bloqueante | Alto | Médio | Baixo | Veredito |
|---|---:|---:|---:|---:|---|
| **F1.4** | 2 (B1, B2) | 5 (A1–A5) | 4 (M1–M4) | 5 (L1–L5) | **REPROVADO** |
| **F1.6** | 0 | 1 (A1-F16) | 3 (M1–M3) | 6 (L6–L11) | **COM RESSALVAS** |

**Conjunto: REPROVADO.** A F1.4 entrega um canal de cena tecnicamente correto e bem testado **no módulo**, mas o
binário `hestia-renderer` não o usa: o caminho vivo dá `ack` antes do hash, ignora os chunks e aceita delta sem
`baseRevision` (B1/B2). Enquanto isso não for corrigido — ligando o canal ou **recusando** cena até o F1.7 — o card
não pode fechar, porque o critério de aceite (“snapshot meio aplicado é impossível”, “delta só com base exata”) só
vale para código que o host não alcança. Os altos A2/A3 (memória expandida e cache sem liberação) têm de entrar
antes de qualquer cena real de 1 M triângulos; A4 (features) decide se o caminho de blob é anunciável; A5 é a
evidência que faltou para o verde significar algo.

A F1.6 está bem mais perto: bind, `Origin`/`Host` antes do `hello`, HMAC/nonces/lockout, token `0600` sem vazamento,
flags, `ready`, rotação, `--parent-pid` e `bye` estão implementados e testados de verdade. O que impede o “aprovado”
é a falha de `chmod` engolida (A1-F16, controle obrigatório que pode ficar sem efeito) e o slot único segurável por
`ping` pré-auth (M2-F16); o resto é robustez/contrato (capacidades, 128 bits, log, `--bench`).

**Condições para a re-revisão:** (1) B1/B2 corrigidos **com teste WS** de manifesto+chunks+hash errado; (2) A1 com
decisão registrada (`bad_request` no job, preferencialmente); (3) A2/A3 com teto de memória e liberação de cache
provados por teste; (4) A4/A5 fechados; (5) F1.6 A1 fail-closed e M1/M2 corrigidos; (6) reexecutar os gates
do §1.2 no novo snapshot.


