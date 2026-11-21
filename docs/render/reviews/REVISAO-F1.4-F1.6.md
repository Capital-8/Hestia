# Parecer independente — F1.4 (canal de cena) e F1.6 (sidecar nativo)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`.
- **Branch declarada:** `feat/render-enscape-like` (lida só de `.git/HEAD`; **não há `git` no `PATH`** deste
  ambiente — `git: comando não encontrado` —, então não foi possível provar a branch por comando, diffar contra a
  base nem garantir “specs intocadas” por `git status`).
- **Data do parecer:** 2026-11-21 (fechamento 12:16; hashes do §1.1 em 12:15).
- **Dois snapshots, porque o workspace se moveu durante a revisão:**
  1. **12:00–12:02 — F1.4/F1.6 “core”.** `delta/scene/validate` congelados desde 11:59; `scene_channel`, `state` e
     `buffer` congelados; `auth/host/lifecycle/log/main` congelados; gates **verdes**.
  2. **12:04–12:14 — integração F1.7.** `dispatch.rs` (novo), `session.rs` e `host.rs` foram reescritos entre
     12:04 e 12:13 para ligar `SceneChannel`/`SceneState` ao serviço. É esse estado que fecha o parecer — e é ele que
     **reprova os gates** (§1.2). O F1.4 “core” não mudou depois de 11:59:12; o que mudou foi quem o chama.
- **Escopo:** cards **F1.4** e **F1.6** de `docs/render/PLANO-F1.md`; `PROTOCOLO §1.4/§1.5/§2/§3.1–§3.3/§6/§7.1/
  §8/§10`, `ARQUITETURA-RUST §3.2–§3.6/§3.8/§6.4/§9`, `CONTRATO-CENA §3.3/§4/§5/§7`. Lido:
  `crates/render/render-protocol/src/{blob,limits,scene,envelope}.rs`,
  `crates/render/render-core/src/{cache,delta,scene,validate}.rs`,
  `crates/render/render-service/src/{scene_channel,state,buffer,dispatch,session,host,security,auth,lifecycle,log,main,params}.rs`
  e `crates/render/render-service/tests/{common,snapshot_blob,delta_order,resync,sidecar}.rs`.
- **Limite de escopo:** não editei código, spec, schema nem fixture; **não fiz commit**. A única escrita é este
  arquivo.
- **Regra de julgamento:** prevalece o documento dono do assunto (`PLANO-F1 §0`), nunca “o código que já existe”.
  Onde card e `PROTOCOLO` divergem, o `PROTOCOLO` vence.
- **Re-revisão 2026-11-21:** ver **§9**. O veredito daquele snapshot (F1.4 com ressalvas, F1.6 aprovado) foi
  substituído pela **Verificação final** do **§10**: F1.4 **aprovado** nos resíduos, com a ressalva de gate do §10.1.

## 1. Evidência

### 1.1 Snapshot e hashes

| Arquivo | mtime/md5 lidos (12:15) | md5 |
|---|---|---|
| `render-core/src/delta.rs` (core F1.4) | 11:57:47 | `d45be912…b347` |
| `render-core/src/scene.rs` | 11:57:47 | `77d753b0…22c8` |
| `render-core/src/validate.rs` | 11:59:12 | `14c22a38…31d3` |
| `render-protocol/src/blob.rs` | 11:31 | `fc7d579f…e8f1` |
| `render-service/src/scene_channel.rs` | 11:36:58 | `ac18917a…e697` |
| `render-service/src/state.rs` | 11:45:51 | `2fc03fdc…2448` |
| `render-service/src/host.rs` (integração) | 12:15:16 | `55a55d27…c373` |
| `render-service/src/session.rs` (integração) | 12:13:31 | `df4c5914…bb06` |
| `render-service/src/dispatch.rs` (novo, integração) | 12:13:17 | `2e766cd7…3ebc8` |
| `render-service/tests/sidecar.rs` | 12:13:18 | `c867c7bc…06e1a` |

> **Concorrência:** a F1.4 editou `render-core` até 11:59; a integração F1.7 editou `dispatch.rs`, `session.rs`,
> `host.rs` e `sidecar.rs` até 12:07:55, **depois** do início desta leitura. Tudo abaixo foi reconferido no estado de
> 12:16 (o autor corrigiu `fmt`/`clippy` às 12:15 e anunciou `mesh.blob` no `hello` — já refletido aqui). `session.rs`
> e `sidecar.rs` mudaram de novo às 12:16; para esses dois, as **funções nomeadas** são a referência estável e as
> linhas citadas podem deslocar ±15. Os arquivos de F1.4 “core” (`render-core`, `blob`, `scene_channel`, `state`,
> `buffer`) e os de F1.6 “core” (`auth`, `security`, `lifecycle`, `log`, `main`) estão congelados desde 11:59. Se o
> autor continuar editando, o parecer precisa ser reexecutado; ele não vale para um workspace posterior sem nova
> verificação.

### 1.2 Comandos

**No snapshot 1 (12:00–12:02), com F1.4/F1.6 ainda não “ligados” ao dispatch:**

| Verificação | Resultado |
|---|---|
| `cargo fmt --all -- --check` | **exit 0** |
| `cargo clippy --workspace --all-targets -- -D warnings` | **exit 0** (37,01 s, sem warning) |
| `cargo test --workspace` | **exit 0**: 178 verdes, 0 falhas, 1 ignorado |
| `cargo test --release -p render-service --test snapshot_blob -- --ignored --nocapture` | **exit 0**: `snapshot 1 M triângulos: 0.113 s (24036032 bytes de blob)` ≤ 3,0 s |
| `cargo check -p render-service --no-default-features --features web` | **exit 0** (`ARQUITETURA §9` #2) |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**, exit 0: 0 erros, 1 isento, 1 pendente, 8 ok |

**No fechamento (12:15–12:16), com a integração F1.7 já compilando:**

| Verificação | Resultado |
|---|---|
| `cargo fmt --all -- --check` | **exit 0** (o diff de 12:10 foi corrigido às 12:15) |
| `cargo clippy --workspace --all-targets -- -D warnings` | **exit 0**; os 4 × `result_large_err` de `session.rs:64/69/79/90` foram tratados às 12:15 |
| `cargo test --workspace` | **exit 0** às 12:16: **216 verdes, 0 falhas, 1 ignorado** (inclui os testes novos de F1.7: `heartbeat`, `settings_invalid`, `sidecar` com settings/overrides/resume) |
| `cargo test --release -p render-service --test snapshot_blob -- --ignored` | **exit 0** em 12:01 (0,113 s); o “core” de F1.4 não mudou desde então |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**, exit 0 (não depende desses arquivos) |

**Leitura crítica:** os gates verdes de 12:00 não cobriam o caminho de F1.4 no binário (o `session` antigo dava ack
antes do hash — ver D1/D2 no §2.3); às 12:15 o workspace voltou a ficar verde **com** o canal ligado. Ainda assim,
nenhum teste, em nenhum dos snapshots, exercita um blob HSR1 pelo WebSocket: `snapshot_blob.rs`, `delta_order.rs` e
`resync.rs` chamam `SceneChannel` em processo, e `sidecar.rs` só manda snapshot **inline**. O verde de testes,
portanto, não cobre a parte mais arriscada do card.

## 2. F1.4 — o que está correto

### 2.1 No módulo (`SceneChannel`/`SceneState`)

- **Manifesto antes de alocar.** `scene_channel.rs:166-169` valida **todos** os manifestos antes de criar
  `PendingScene`; `blob.rs:244-277` recusa `id=0`, `kind≠mesh`, `byteLength=0`, acima de `max_blob_bytes`,
  `chunks=0/>32`, `byteLength > chunks×16 MiB` e hash fora de `blake3:<64 hex minúsculo>`. Só então
  `BlobReassembler::new` reserva **exatamente** `byteLength` com `try_reserve_exact` (`blob.rs:302-315`); o envelope
  já limitou a soma dos blobs a 512/192 MiB (`envelope.rs:516-518`, `limits.rs:253-271`). Não há alocação guiada por
  `payloadLen` do atacante antes da validação.
- **HSR1 antes do payload.** `BlobHeader::decode` checa `len ≥ 32` antes de qualquer leitura e valida magic,
  `version`, `kind`, `flags` reservados, `reserved=0`, `chunkCount∈1..=32`, `chunkIndex<chunkCount`,
  `payloadLen ≤ 16 MiB` e `payloadLen == frame.len()-32` (`blob.rs:123-220`). O payload é **empréstimo** do quadro
  (`&frame[32..]`), não cópia.
- **Ordem, hash e ack tardio.** `BlobReassembler::push` exige `chunkIndex == next_chunk` e
  `seq/blobId/chunkCount` iguais ao manifesto (`blob.rs:332-352`); a soma parcial nunca passa de `byteLength`
  (`:357-360`); ao fechar, o tamanho tem de bater e o BLAKE3 do resultado tem de casar (`:367-379`). O `ack` é um
  campo de `SceneResponse`, preenchido por `finish` **depois** de `apply_snapshot/apply_delta`
  (`scene_channel.rs:286-321`), e o `session` só o envia em `emit_scene_response` (`session.rs:667-676`). Teste
  `snapshot_com_blob_so_da_ack_depois_do_hash` (`tests/snapshot_blob.rs:16-46`).
- **Cena comutada atomicamente — prova.** `apply_snapshot` (`state.rs:227-241`) chama `prepare_snapshot`
  (`:310-325`), que decodifica blobs, confere `HSM1`+hash de malha (`validate.rs:1033-1039`), materializa arrays e
  roda `validate_snapshot` **sem tocar** em `mirror`, `meshes`, `camera`, `terrain`, `visibility` ou `overrides`;
  só `commit_snapshot` (`state.rs:409-433`) constrói um `MeshCache` novo e faz `load_snapshot`. Todos os passos
  falíveis ocorrem antes da primeira mutação, e o estado é single-thread (o `session` chama `on_json/on_binary` em
  sequência), então não há interleaving que observe meio estado. `tests/snapshot_blob.rs:50-83` corrompe o
  **último** chunk: `bad_blob` + `resync`, `has_snapshot()==false`, `revision()==0`; o snapshot de recuperação
  aplica inteiro. `apply_delta_atomic` (`delta.rs:49-72`) faz o mesmo para delta: `plan_delta` (`:74-121`) simula
  adds/updates/removes sobre ids e só aplica se **todas** as ops passarem; teste
  `op_invalida_nao_aplica_nem_a_primeira` (`delta.rs:242-261`).
- **Delta só com `baseRevision` exata.** `delta.rs:53-62` compara `delta.base_revision != mirror.revision` antes
  de planejar; `validate.rs:484-501` exige `revision = baseRevision+1`. `tests/delta_order.rs:58-78` cobre base
  errada (não aplica, pede resync) e base exata (aplica na ordem).
- **Cabeçalho corrompido não dá panic — prova.** `read_u32` (`blob.rs:223-225`) só é chamado com `len ≥ 32` e
  offsets fixos ≤ 28; `payload = &frame[32..]` vem depois da checagem. `tests/snapshot_blob.rs:85-135` alimenta 8
  quadros corrompidos (vazio, 31 B, magic errado, `chunkCount=0`, `chunkIndex=9`, `reserved≠0`,
  `payloadLen=u32::MAX`, `kind=2` com payload) sob `catch_unwind`: nenhum panic, nenhum aplica.
- **Buffer 8/64 MiB.** `buffer.rs:47-56` conta deltas e bytes e limpa no estouro; `state.rs:244-259` ack +
  bufferiza durante job; `:266-298` aplica em ordem no terminal. `tests/delta_order.rs:157-198` enche 8, o nono
  estoura, `buffered_deltas()==0` e o resync sai **depois** do job.
- **Timeout de 120 s.** `params.rs:17-18` = `120_000`; `scene_channel.rs:260-274` descarta o parcial e devolve
  `blob_timeout` não fatal; `tests/resync.rs:14-38` prova 120 999 ms sem ação e 121 000 ms com `BlobTimeout`.
  Agora o `dispatch` realmente chama `poll_timeout` a cada tique (`dispatch.rs:671-684`), e o `session` usa esse
  `Tick` (`session.rs:198-226`).
- **Motivos de resync.** Os seis valores de `PROTOCOLO §3.3` existem com `snake_case`
  (`render-protocol/src/scene.rs:36-46`); `resync_message` numera com `seq` e `id` (`scene_channel.rs:355-364`);
  `tests/resync.rs:79-116` cobre os seis.

### 2.2 A integração que chegou às 12:05 (e que a versão de 12:00 não tinha)

No snapshot 1 o binário **não** usava o canal (defeitos D1/D2 desta revisão, reproduzidos abaixo); na versão de
12:07 ele usa: `session.rs:114` cria `SceneChannel` por conexão; `:179-186` manda binário para `on_binary`;
`:335-339` manda `scene.snapshot/delta` para `on_scene` e **não** dá o ack genérico; `on_scene` (`:598-625`) usa
`channel.on_json`; `emit_scene_response` (`:667-698`) só emite `ack` quando o canal manda; `dispatch.tick`
(`dispatch.rs:671-684`) chama `poll_timeout`; `channel.discard_pending()` no fechamento (`session.rs:184-192`).
Isso corrige, em código, o `ack` antes do hash e a ausência de `baseRevision` — mas **sem teste e2e de blob** e
com os gates vermelhos (§1.2), então não é “aprovado” por presença de código.

### 2.3 Correções observadas (e o que era o defeito)

- **D1/D2 do snapshot 1 — ack antes do hash e delta sem base.** Em 12:02, `session.rs` antigo fazia
  `HostState::record_snapshot` (`host.rs:233-240`) + `ack` incondicional e `record_delta` (`host.rs:243-248`)
  sobrescrevia `revision`; binário era ignorado (`bad_binary`). O teste de processo aceitava um snapshot **sem**
  `contract`, `sceneHash`, `camera`, `units` e `axes`. Não vale mais para o código atual; fica registrado porque
  foi o defeito que motivou a reescrita e porque a mesma classe pode voltar se o `session` for refeito.
- **Residual R1 — `scene.resync` sem `id`.** `resync_json` (`session.rs:703-705`) emite `{t,reason}` e o
  `send_numbered` põe `seq`, mas **não** o `id` de `PROTOCOLO §3.3` (“`id` permite cancelar um resync pendente”).
  `resync_message` já faz certo; o `session` não o usa. **Médio.**

## 3. F1.4 — achados

### BLOQUEANTE

**B1. Snapshot durante job é adiado, mas `PROTOCOLO §6.3` manda recusar com `bad_request` — e deltas já acked são
descartados em silêncio.** `state.rs:229-240` guarda o snapshot em `deferred_snapshot` e devolve `Buffered` (o
`session` então dá `ack`); `state.rs:266-277` no terminal comita o snapshot adiado e faz `buffered.clear()`. O
teste `tests/snapshot_blob.rs:235-255` **fixa** esse comportamento (“snapshot durante job fica adiado”), que
contradiz o `PROTOCOLO §6.3` (“`scene.snapshot` durante um job é recusado com `bad_request`”) e o `§6.1` (“nunca
descarta delta”): os deltas bufferizados foram acked e somem; o host acredita em `revision = R+n` e o backend está
em `R2`. Não há entrada em `DESVIOS.md`. **Correção:** recusar o snapshot no job com `bad_request` (§6.3) e deixar
o host esperar o terminal; se a deferência for desejada, registrar `DV-NN` e **não** acked os deltas que serão
descartados.

### ALTO

**A1. Blob repetido em várias entidades expande a memória sem teto.** `state.rs:310-325` resolve as malhas
**antes** de `validate_snapshot`; `state.rs:367-381` copia `positions/normals/uvs/indices` para **cada** entidade
que referencia o blob. O envelope limita os blobs declarados a 512 MiB (`limits.rs:253-271`), mas não o array
expandido: um blob de 1 M triângulos (~24 MiB) repetido em 1.000 entidades materializa ~24 GiB antes de
`validate_snapshot` contar triângulos/entidades. `validate_snapshot_bytes` (`validate.rs:470-480`) existe e **não é
chamado** pelo serviço. `CONTRATO-CENA §3.3` manda a segunda entidade usar `shared: true`, mas nada no código
impede o mesmo `blobId` repetido; um host que use `binary` em vez de `shared` (ou um host com bug) derruba o
sidecar por OOM — `ARQUITETURA §7.1` lista DoS como ameaça e o limite de 16 M vértices/50 M índices é **por
malha**, não limita a soma expandida. **Correção:** decodificar cada `blobId` uma vez e compartilhar
`Arc<MeshArrays>` (não clonar para `mesh.positions`), e/ou contar os bytes expandidos (`vertexCount`/`indexCount`
por entidade) contra `max_snapshot_bytes` **antes** de materializar; teste com N entidades no mesmo blob e teto
baixo.

**A2. O cache por `mesh.hash` nunca libera malha que perdeu referência (delta).** `state.rs:300-307` insere no
`MeshCache` e nunca remove; `recount_refs` (`:435-449`) recalcula refcounts mas não chama `remove_if_unused`
(`cache.rs:149-155`) nem `evict_lru`; o cache nasce com `usize::MAX` (`state.rs:142` e `:418`), então a evicção por
pressão nunca roda. `CONTRATO-CENA §4.3` define a invalidação como “quando nenhuma entidade usa mais”, e `§3.3` é
explícito: “Remover a última entidade que usa um hash **libera o buffer** (LRU sob pressão)”. Numa sessão longa de
edição (add/remove de entidades com malhas distintas) o RSS cresce monotonicamente e não há `cache_lost` porque o
cache nunca perde nada — o oposto do previsto. **Correção:** no fim de `apply_prepared_delta`, remover hashes com
`refs == 0` (ou `retain(refs>0)`), e dar ao cache um teto real com `evict_lru` se o card quiser pressão de VRAM;
teste “remover a última entidade libera hash e bytes”.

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
rotular o número como “in-process” no relatório e deixar o número de fio para o bench do F1.7 (ou teste de
integração com WS). O valor está folgado o suficiente para não ser o problema agora.

**M5. `scene.resync` sai sem `id`.** `session.rs:703-705` (ver R1 em §2.3). **Correção:** usar
`resync_message(reason, seq, format!("rs_{n}"))` e um contador no `Dispatch`; teste de forma no fio.

**M6. Nenhum teste ponta a ponta exercita blobs pelo WebSocket.** `snapshot_blob.rs`, `delta_order.rs` e
`resync.rs` são em processo; `sidecar.rs` agora manda um snapshot **válido** (bom), mas sem `blobs` e sem
`Message::Binary` (`tests/sidecar.rs:198-208` ainda faz `panic!("binário inesperado")`). Não há asserção de `ack`
adiado no fio, `resync` por hash errado, descarte de parcial na queda, nem ≥2 chunks reais. **Correção:** teste de
integração WS com manifesto + 2 chunks (>16 MiB), hash errado no último, chunk fora de ordem e queda no meio;
asserções de `ack`/`resync`/estado. (É a lacuna que deixou D1/D2 passarem por `cargo test`.)

**M7. `hello.render.features` ainda é menor que o backend aceita.** `host.rs:190` agora anuncia
`mesh.inline` **e** `mesh.blob` (corrigido às 12:15 — era o bloqueio de A3), mas continua sem `mesh.normals`,
`mesh.uvs`, `material.metalness`, `material.alpha` e `terrain.plane` que `SceneState`/`validate` aceitam. `PROTOCOLO
§2.1` diz que `features` é a lista **efetiva** e que o host **não envia** o que não está nela: um host conforme
omitirá normais/UVs/metalness, e a prévia fica sem eles. **Correção:** derivar as flags da mesma constante que
governa `SceneState` e testar a lista no `hello` de processo (o de 12:15 não tem teste da lista).

### BAIXO

- **L1. `MAX_CHUNKS=32` rígido.** `blob.rs:57`; com `--max-frame-mb 8`, um blob legal de 512 MiB exigiria 64
  chunks e vira `bad_frame`, embora o `hello` continue anunciando 512 MiB. Derivar de
  `min(16 MiB, max_binary_frame_bytes)` ou documentar que o flag é só de teste.
- **L2. `validate_snapshot_bytes`/`validate_delta_bytes` são API morta no fluxo** (só testes). O total declarado é
  coberto por `check_scene_total`, mas não há equivalente para o expandido (A1); ligar ou remover para não dar a
  ilusão de limite aplicado.
- **L3. `attach_seq` usa `seq.unwrap_or_default()`** (`scene_channel.rs:340-351`) depois de já ter exigido `seq`;
  inofensivo, mas um `0` silencioso mascara um manifesto sem envelope se o chamador mudar.
- **L4. Fuzz de cabeçalho é dirigido, não aleatório.** Os 8 casos de `snapshot_blob.rs:85-135` cobrem os campos,
  mas `PROTOCOLO §10 #16` pede fuzz; um `cargo-fuzz`/proptest de 32 B aleatórios fecharia a lacuna.
- **L5. `snapshot_durante_job_fica_adiado` e o comentário de `state.rs:8-10`** documentam a deferência como se
  fosse o contrato; qualquer leitor futuro a toma por norma. Corrigir junto com B1.
- **L6. Stub morto de cena em `host.rs`.** `HostState::record_snapshot/record_delta` (`host.rs:233-248`) não são
  mais chamados pelo `session`, mas continuam públicos e testados (`host.rs:489-500`), com o log “aplicado” sem
  validação. Remover para não reabrir a porta que gerou D1.

## 4. F1.6 — o que está correto

- **Bind só em `127.0.0.1`.** `security.rs:27-29` fixa `Ipv4Addr::LOCALHOST` e `host.rs:291-295` só usa
  `bind_addr`; não existe flag de host. `security.rs:117-124` cobre `0.0.0.0`/LAN como não-loopback. `--port 0` é
  o padrão (`lifecycle.rs:48-49`), e a porta real vai no `ready`.
- **`Origin`/`Host` antes do `hello`.** A checagem roda no callback do handshake (`host.rs:338-371`) e devolve
  `403` sem abrir o WebSocket; `tests/sidecar.rs:343-365` manda um GET cru com `Origin: https://evil.example` e
  assere `403` **e** ausência de `hello` na resposta. `Policy::check` (`security.rs:82-106`) exige `Host` exatamente
  `127.0.0.1:<porta>`/`localhost:<porta>`/`[::1]:<porta>` e `Origin` por igualdade na allowlist; sem `Origin` só
  entra com `--allow-no-origin`.
- **HMAC, nonces e lockout.** `auth.rs:51-70` calcula HMAC-SHA256 sobre `"hestia-host|nonce_plugin|nonce_host"` e
  verifica em tempo constante (`verify_slice`); `auth.rs:242-249` pina o vetor RFC 4231. `Lockout`
  (`auth.rs:85-113`) bloqueia após 3 falhas por `LOCK_SECONDS` e zera no sucesso; `host.rs:318-323` recusa antes do
  handshake enquanto bloqueado. `tests/sidecar.rs:367-392` prova 3 falhas → recusa → expiração → sucesso.
- **Token.** `TOKEN_BYTES=32`/`TOKEN_HEX_CHARS=64` (`params.rs:23-28`), gerado no primeiro boot (`auth.rs:156-191`),
  cria com `mode(0o600)` (`:186-191`) e reaplica `0600` no boot seguinte. O valor não tem `Debug`
  (`auth.rs:122-126`, teste `:298-305`), não há flag de token (só `--token-file`), e o stdout recebe apenas
  `token_created` com o **caminho** (`main.rs:161-163`). `ready_handshake_snapshot_bye_sem_vazar_token`
  (`tests/sidecar.rs:289`) assere 64 hex, `0600` e ausência do valor em stdout/stderr/log.
- **Flags e `ready`.** `lifecycle.rs:109-155` aceita
  `--port/--parent-pid/--log-file/--log-level/--headless/--bench/--scene-file/--max-frame-mb` além das do 1.1;
  `usage()` e os testes de `lifecycle.rs:304-314` provam que `--preview-shm` **não** existe (nome do shm vem de
  `HESTIA_PREVIEW_SHM`, `host.rs:31-34/59-110`). `ready` é uma linha JSON com `t`, `port`, `pid`, `version`,
  `protocol`, `contract`, `preview`, `headless` (`main.rs:92-103`); `tests/sidecar.rs:289-297` confere porta > 0,
  pid do filho e versão.
- **Rotação de log.** `log.rs:247-273` mantém atual + `.1..4` com 10 MiB cada (`params.rs:33-36`); teste
  `log.rs:351-365` força rotação e verifica que `.3` não existe com `keep=3`. Falha de escrita não derruba o
  processo (`log.rs:236-244`).
- **`--parent-pid` e `bye`.** `lifecycle.rs:198-228` sonda o pai a cada 500 ms e chama `shutdown`;
  `session.rs:153-157` manda `bye` e sai. `tests/sidecar.rs:417-426` mata o pai e exige exit 0; o mesmo teste de
  `ready_handshake` (`:289`) prova que `bye` encerra com código 0 e sem órfão (o `Drop` do teste só mata se ainda estiver vivo).
- **`hello` com `render.limits` e blocos.** `host.rs:154-198` publica `limits` do backend, `texture` RGBA8 e
  `shm.preview` quando o env é válido; `web` fica `None` (F1.17). `tests/sidecar.rs:225-237` e `:394-415` conferem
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
`session.rs:262-277` permite `ack|ping|pong|bye|error` antes da prova; `:148-215` renova `last_seen`/heartbeat a
cada quadro e não há prazo de autenticação (o heartbeat só fecha por silêncio). Qualquer cliente que passe `Origin`
(inclusive uma página do dev server/Tauri) ocupa o slot único indefinidamente sem token, e o app legítimo não
reconecta; `bye` antes do `auth` retorna `End::Quit` (`session.rs:475-478`). **Correção:** deadline de pré-auth
(5 s, como o handshake), não estender a janela com `ping` antes de `authed`, e tratar `bye` pré-auth como
fechamento de conexão, não do processo; teste de conexão muda + tentativa legítima.

**M3-F16. Capacidades concedidas não são conferidas.** O `dispatch` aceita `render.settings.set`,
`camera.update` etc. sem olhar `welcome.granted`; `Message::check_capability` existe (`envelope.rs:317-319`) e não
é chamado; o `session` guarda `session_id` mas não a lista (`:375-390`). `PROTOCOLO §2.3/§8` (“cada mensagem
confere a concessão; `permission_denied` sem vazar detalhe”) fica sem enforcement no lado Rust. Só
`render.still.request` passa por `validate_against_hello` (`session.rs:446`); settings com `layers`/`denoise` não.
**Correção:** guardar `granted` no `Peer` e checar antes do dispatch; teste de mensagem negada.

### BAIXO

- **L7. Segunda conexão fica na fila, não é recusada.** `host.rs:306-327` atende uma por vez, mas o backlog do
  `TcpListener` guarda a segunda e a serve quando a primeira fecha; `PROTOCOLO §1.7/§8` diz “segunda recusada”.
  Aceitar-e-fechar (ou `503`) quando `serve` está ativo.
- **L8. `--bench` e `--scene-file` são stubs.** `lifecycle.rs:138-148` só liga `headless`; `main.rs:38-50` apenas
  faz `stat` do arquivo. `PROTOCOLO §7.3` espera `case.json` do `--bench` (BENCHMARK §3). Declarar dívida do F1.18
  ou implementar.
- **L9. Log nasce com a permissão do umask.** `log.rs:286-288` abre sem `0600`; as linhas incluem caminhos
  (`main.rs:43`) e `token_created` loga o caminho do token (`:163`). `ARQUITETURA §3.6` proíbe caminho absoluto de
  projeto em **telemetria**, não no log local, mas `0600` é barato e coerente com o token.
- **L10. `preview: "none"` no desktop sem shm.** `host.rs:75-110` devolve `None` quando `HESTIA_PREVIEW_SHM` falta;
  o fallback do desktop é `ws` (`PROTOCOLO §2.1/§3.8`), que é da F1.9 — mas o `hello` já fecha a decisão. Anotar
  que o `welcome.render.preview` terá de corrigir, ou anunciar `ws`. **Registro exigido pelo card:** `ARQUITETURA
  §3.3` ainda lista `--preview-shm`, enquanto `§3.8` manda o nome por `HESTIA_PREVIEW_SHM`; o binário escolheu o env
  (lado mais restritivo, como o card autoriza), mas a divergência das duas seções não está em `DESVIOS.md`.
- **L11. `ready` sem `stats`** (`PROTOCOLO §7.3`); `--port` não é restrito a 1024–65535; `--allow-origin` aceita
  qualquer valor sem o aviso que `--allow-no-origin` recebe (`lifecycle.rs:122` vs `main.rs:60-63`); no não-Linux
  `parent_alive` devolve `true` (`lifecycle.rs:200-210`, limitação declarada no card).
- **L12. Corrida de criação do token.** Dois sidecars no mesmo `--token-file`: `create_new` faz o segundo falhar
  com “não foi possível gravar”; o supervisor (F1.8) não tem retry específico para isso. Vale mensagem acionável.

## 6. Atalhos procurados (checklist do pedido)

| Atalho | Resultado | Onde |
|---|---|---|
| Teste sem asserção real | **Não** (mas falta e2e de blob) | Testes de módulo têm asserções reais; `sidecar.rs` agora valida snapshot completo (`:289`); nenhum blob por WS (M6) |
| Token em log/stdout/argv/protocolo | **Não** | Busca em `log.rs`/`main.rs`/`session.rs`: só o **caminho** em `token_created`; `AuthMode` redige; sem flag de token; teste `sidecar.rs:278` |
| Permissão não reaplicada | **Sim** | `auth.rs:169-171` engole falha do `chmod` (A1-F16) |
| Origem aceita por engano | **Não** | `security.rs:82-106` compara por igualdade; `null`/desconhecida = `403` antes do `hello` (`sidecar.rs:332-354`) |
| Ack antes do hash | **Não no snapshot final** | Corrigido às 12:05 (`session.rs:667-676`); existia em 12:02 (D1, §2.3) e continua **sem teste e2e** |
| Delta aplicado parcialmente | **Não** | `delta.rs:49-72` planeja tudo antes; `channel.on_json` checa `baseRevision`; o defeito antigo (`host.rs:243-248`) saiu do caminho (`session.rs:335-339`) |
| Buffer sem limite | **Não** | `buffer.rs:47-56` com 8/64 MiB; teste `delta_order.rs:157-198`; mas B1 descarta o buffer no snapshot adiado |
| `unwrap` em entrada externa | **Não** | `blob.rs` indexa só após `len ≥ 32`; `expect` em `auth.rs:35/52` é RNG/HMAC (HMAC é infalível); `unreachable!` em `validate.rs:539` é guardado pelo `if let` anterior |

**Nota sobre o `unwrap`:** `getrandom::getrandom(...).expect(...)` (`auth.rs:35`) é o único ponto que aborta o
processo por falha de sistema (RNG indisponível); não é entrada do host, mas derruba o sidecar em vez de responder
erro. Baixo, vale `?`/erro de sessão.

## 7. O que não foi possível verificar

- **Branch/diff:** sem `git`, não há como provar que specs/fixtures não foram tocadas nesta entrega nem comparar
  com a base. A revisão é por leitura + gates no snapshot do §1.1.
- **Blob ponta a ponta:** não existe teste WS com chunks (M6).
- **GPU/prévia real, `device.lost`, readback, shm mapeado:** fora do escopo desta fatia (F1.9/F1.10) e sem
  dispositivo neste ambiente.
- **Fuzz aleatório do cabeçalho:** só os 8 casos dirigidos.
- **`--bench`/BENCHMARK §3:** o flag não executa benchmark; nada a medir.
- **Windows/macOS:** `parent_alive` assume vivo; ACL do token não testada (risco já declarado no card).
- **Fechamento verde:** os gates ficaram verdes em 12:15–12:16 (216 testes), mas `session.rs`/`sidecar.rs` mudaram às 12:16; se mudarem de novo, reexecutar `fmt`/`clippy`/`test` antes de assinar.

## 8. Veredito da 1ª revisão (12:16 — superado pelo §9)

| Card | Bloqueante | Alto | Médio | Baixo | Veredito |
|---|---:|---:|---:|---:|---|
| **F1.4** | 1 (B1) | 2 (A1–A2) | 7 (M1–M7) | 6 (L1–L6) | **REPROVADO** |
| **F1.6** | 0 | 1 (A1-F16) | 3 (M1–M3) | 6 (L7–L12) | **COM RESSALVAS** |

**Conjunto: REPROVADO.** A F1.4 tem um canal de cena tecnicamente sólido — manifesto antes de alocar, HSR1 antes
do payload, ordem, BLAKE3, ack tardio, comutação atômica, base exata, buffer 8/64 MiB e timeout de 120 s — e, desde
12:05, ele está **ligado** ao `session` (o defeito de ack-antes-do-hash e de delta sem base que existia às 12:02 foi
corrigido). O que impede o aceite agora é (a) o snapshot durante job ser adiado em vez de recusado, com deltas
acked descartados (B1); (b) a expansão de blob por entidade sem teto de memória (A1); e (c) o cache que nunca
libera hash sem referência (A2). `mesh.blob` entrou no `hello` às 12:15 e os gates voltaram a ficar **verdes**
(`fmt` 0, `clippy -D warnings` 0, 216 testes), então o que resta é substância, não forma: B1/A1/A2 são defeitos de
contrato/robustez que precisam de teste de regressão.

A F1.6 está bem mais perto: bind, `Origin`/`Host` antes do `hello`, HMAC/nonces/lockout, token `0600` sem
vazamento, flags, `ready`, rotação, `--parent-pid` e `bye` estão implementados e testados de verdade. O que impede
o “aprovado” é a falha de `chmod` engolida (A1-F16, controle obrigatório que pode ficar sem efeito) e o slot único
segurável por `ping` pré-auth (M2-F16); o resto é robustez/contrato (capacidades, 128 bits, log, `--bench`).

**Condições para a re-revisão:** (1) B1 com `bad_request` no job (ou `DV` registrado e sem descartar deltas
acked); (2) A1/A2 com teto de memória e liberação de cache provados por teste; (3) M6 com teste WS de
manifesto+chunks+hash errado (é o que separa “passa nos testes” de “passa no fio”); (4) M7 completando as flags do
`hello` e testando a lista; (5) F1.6 A1 fail-closed e M1/M2 corrigidos; (6) reexecutar os gates de §1.2 no
snapshot final, porque `host.rs`/`session.rs` mudaram às 12:13–12:15.

---

## 9. Re-revisão 2026-11-21

**Escopo:** verificar **no código** (não no relatório) as correções pedidas ao §8, no snapshot de
**12:36–12:48**. O workspace voltou a ser editado durante a re-revisão (12:40–12:47: `state.rs`, `session.rs`,
`dispatch.rs`, testes); os gates abaixo são do **último estado estável**, às 12:47–12:48. Não editei código; sem
commit.

| Arquivo | mtime | md5 |
|---|---|---|
| `render-service/src/state.rs` | 12:40:28 | `b5dcc291…29b2` |
| `render-service/src/scene_channel.rs` | 12:25:20 | `1379d49c…6a5e` |
| `render-service/src/auth.rs` | 12:29:42 | `d5758e54…2ab6` |
| `render-service/src/session.rs` | 12:47:06 | `2a17e7d1…ac9e` |
| `render-service/src/host.rs` | 12:26:51 | `cb2ed26c…0bde` |
| `render-service/src/dispatch.rs` | 12:44:38 | `2c1c03f2…3b63` |
| `render-service/tests/sidecar.rs` | 12:45:38 | `a4679967…eb13` |
| `render-service/tests/snapshot_blob.rs` | 12:28:03 | `a92dd7df…0cae` |
| `render-service/tests/delta_order.rs` | 12:35:10 | `3adbea18…08cf` |

### 9.1 Gates (última execução, 12:47–12:48)

| Verificação | Resultado |
|---|---|
| `cargo fmt --all -- --check` | **exit 0** |
| `cargo clippy --workspace --all-targets -- -D warnings` | **exit 0** |
| `cargo test --workspace` | **exit 0**: **247 verdes, 0 falhas, 2 ignorados** (os dois gates de perf) |
| `cargo test --release -p render-service -- --ignored --nocapture` | **exit 0**: **1 M triângulos pelo WS: 0,262 s**; in-process: **0,113 s** (ambos ≤ 3,0 s) |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**, exit 0: 0 erros, 1 aviso isento, **0 pendentes**, 8 ok |

> Durante a re-revisão houve um **vermelho transitório**: às 12:44 o teste `ping_pre_auth_nao_segura_o_slot_unico`
> falhou (o deadline fechava em 5 s, mas o cliente tungstenite não via o `error`/`not_handshaken` antes do
> fechamento). O autor mexeu em `session.rs`/`sidecar.rs` e o teste passou às 12:46; a execução de 12:47 está verde.
> Isso mostra que a correção de M2-F16 é **sensível ao fechamento**; vale um teste com `close` explícito e flush.

### 9.2 Item por item

| Item pedido | Estado | Evidência no código/teste | Residual |
|---|---|---|---|
| **F1.4 B1** — snapshot no job → `bad_request`; delta acked preservado | **fechado no inline; parcial no blob** | `state.rs:253-257` (`JobActive` antes de preparar); `scene_channel.rs:335-348` → `bad_request`; `delta_order.rs:229` e `snapshot_blob.rs:239` provam buffer preservado e aplicação no terminal | `scene_channel.on_json` (`:142-188`) **não** olha `state.job_active()`: um snapshot **com blobs** durante job vira `PendingScene`, recebe até 512 MiB de chunks e só em `finish` (`:293-310`) recebe `bad_request`. Sem teste com blob no job |
| **A1** — dedup por `mesh.hash` + teto antes de validar | **fechado** | dedup `state.rs:386-419` (`compartilhar`); cap `state.rs:332-340` com `expanded_snapshot_bytes` (`:539-558`); testes `snapshot_blob.rs:279` (50 entidades/1 hash, cache ≤ 1 KB) e `:313` (`scene_too_large` antes de materializar) | O teste de “24 GiB” é **proporcional** (50 cópias de ~152 B com teto de 1 KB), não a cena literal; a invariante é a mesma, mas não há escala de 1 M tri |
| **A2** — liberar hash sem referência / eviction | **fechado** | `release_unused` `state.rs:506-511` + `evict_lru` `:326-327`; `cache_capacity` = `max_snapshot_bytes` (`:523-527`); teste `snapshot_blob.rs:354` (remove a última entidade → cache 0) | Eviction **sob pressão** com hash em uso não tem teste próprio; `evict_lru` só remove `refs==0`, correto |
| **M1** — motivos de resync | **fechado** | `fail_blob` `scene_channel.rs:314-324` (ordem/manifesto = `bad_request` **fatal**, só hash = `blob_hash`); `scene_too_large` `:302-307`; `finish_job` não inventa `limit` (`state.rs:288-317`); testes `resync.rs:63` e `delta_order.rs:275` | Nenhum |
| **M2** — avisos propagados | **fechado** | `PreparedSnapshot.warnings`/`SceneState.warnings` (`state.rs:235-243`, `:332-353`); `SceneResponse.warnings` (`scene_channel.rs:327-332`); log/contador na sessão (`session.rs:840-860`); teste `delta_order.rs:308` | Nenhum |
| **M3** — hash inline conferido | **fechado** | `state.rs:433-449` (`verify_mesh_hash` antes do cache); teste `snapshot_blob.rs:374` | Nenhum |
| **M4** — perf pelo fio | **fechado** | `sidecar.rs:712` (ignored), 0,262 s; in-process 0,113 s | Teste é `#[ignore]` por desenho (gate de fase), não CI |
| **M5** — `scene.resync` com `id` | **fechado** | `resync_json(reason, id)` `session.rs:874-876`; `Dispatch::next_resync_id` `dispatch.rs:761-764`; teste de fio `sidecar.rs:667` | Nenhum |
| **M6** — WS real manifesto+chunks+hash errado | **fechado com ressalva** | `sidecar.rs:638` (2 chunks, ack final) e `:667` (hash errado → `blob_hash` + `id`) | O primeiro teste **não prova** que o ack foi retido: ele lê o ack **depois** de mandar os chunks; um ack precoce com o mesmo `seq` passaria. Só o `wait_log("aguardando N chunks")` indica o estado. Falta um `read` com timeout curto **antes** dos chunks (ou `assert` de ausência de ack na janela). Também não há WS para delta com blob nem chunk fora de ordem |
| **M7** — `hello.features` completo | **fechado** | `host.rs:174-184` (7 flags) usado em `build_hello` (`:209`); teste `sidecar.rs:233-244` assere as 7 | Lista é estática; um recurso novo em `SceneState` pode divergir sem teste de derivação |
| **F1.6 A1** — chmod fail-closed, symlink/hardlink, 256 bits | **fechado** | token exato `auth.rs:271` (`token_valido`); chmod falho → erro + remoção (`:176-186`); `symlink_metadata` + `nlink` (`:203-215`); rechecagem de modo (`:223-235`); testes `:358` e `:373` | O `read_to_string` (`:166`) acontece **antes** de `conferir_arquivo` (`:175`): um symlink/FIFO é lido (e pode bloquear) antes de ser recusado. Não há checagem de `uid`/`euid` (o fail-closed do `chmod` cobre o caso de outro dono) |
| **F1.6 M1** — token exatamente 256 bits | **fechado** | `auth.rs:170-172` exige `TOKEN_HEX_CHARS`; teste `:335` recusa 32 hex | Nenhum |
| **F1.6 M2** — deadline pré-auth, `bye` só conexão | **fechado** | deadline absoluto `session.rs:166` (não renovado por `ping`; `note_seen` só após `authed`, `:178/:199`); `bye` pré-auth → `End::Closed` (`:288-293`); testes `sidecar.rs:742` e `:782` | O teste falhou por alguns minutos (12:44–12:45) e passou após o ajuste; o fechamento deve ser explícito (`close` + flush) para não depender de timing |
| **F1.6 M3** — `permission_denied` por `welcome.granted` | **fechado** | `session.rs:387-396` + `hello::required_capabilities` (`hello.rs:586-611`); teste `sidecar.rs:807` (settings sem `render.control` → ack + `permission_denied` não fatal) | Antes do `welcome`, `granted=None` e nada é checado; é o esperado, mas um host que nunca manda `welcome` não é barrado por capacidade |

### 9.3 Correções que só existem no teste ou não fecham o comportamento

1. **B1 no blob.** O `bad_request` só sai **depois** de todos os chunks; o JSON de um snapshot com blobs é aceito
   como pendente durante o job (`scene_channel.rs:142-188`). Não há teste de snapshot **com blobs** durante job.
   Para fechar: `if state.job_active()` no `on_json` (antes de `PendingScene`) ou um `reject` explícito no
   `session`; teste com manifesto+1 chunk e asserção de que o chunk não é consumido.
2. **Deltas acked após um delta inválido no terminal.** `finish_job` drena o buffer e, no primeiro erro, faz
   `break` (`state.rs:300-317`): os deltas **posteriores, já acked**, são descartados e não há `scene.resync`; o
   `JobOutcome.error` ainda não tem chamador (`Dispatch::finish_job` sem uso até F1.11). Teste atual tem só um
   delta inválido. Para fechar: no erro terminal, descartar o resto e pedir `scene.resync` (ou validar
   estruturalmente no `apply_delta` antes de bufferizar).
3. **Ack tardio no teste de WS.** `sidecar.rs:638` não distingue ack tardio de ack imediato; reforçar com leitura
   curta antes dos chunks.
4. **Symlink/hardlink lidos antes da recusa** (`auth.rs:166` × `:175`): mover `conferir_arquivo` para antes de
   `read_to_string` (ou abrir com `O_NOFOLLOW`).
5. **Perf “24 GiB”** é proxy de 1 KB; se o gate quiser a escala real, medir com 1 M tri × N entidades e RSS
   (o teste atual prova a dedup, não o pico).

### 9.4 Veredito final

| Card | Situação | Veredito |
|---|---|---|
| **F1.4** | B1/A1/A2/M1–M7 implementados e testados; gates verdes; restam o blob no job (parcial), o descarte de deltas acked após erro terminal e a fragilidade do teste de ack no WS | **COM RESSALVAS** |
| **F1.6** | A1, M1, M2 e M3 implementados com testes reais; gates verdes; restam observações de ordem do check de link e do fechamento pré-auth | **APROVADO** |

**F1.4 com ressalvas** porque as correções pedidas fecham o caminho normal (e destruíram a classe de bug do
snapshot meio aplicado/ack antes do hash), mas dois comportamentos ainda não fecham: a recusa de snapshot **com
blobs** durante job só ocorre após o recebimento, e um erro terminal em delta bufferizado pode descartar deltas
já acked sem resync. Nenhum dos dois corrompe a cena aplicada; ambos precisam de teste de regressão e de uma
decisão explícita (recusar no JSON e resync no terminal).

**F1.6 aprovado** porque os três controles de segurança pedidos (0600 fail-closed, recusa de symlink/hardlink,
token de 256 bits) e os três de sessão (deadline pré-auth, `bye` pré-auth, `permission_denied`) estão no código e
cobertos por testes de processo; as observações restantes são de robustez/ordem, não de contrato.

**Ressalvas para o gate da F1 (não bloqueiam F1.6):** (1) recusar cena com blob no `on_json` quando
`job_active`; (2) no erro terminal do buffer, pedir `scene.resync` e não descartar acked em silêncio; (3) teste WS
com leitura curta antes dos chunks; (4) mover `conferir_arquivo` para antes do `read_to_string`. Reexecutar os
gates se `session.rs`/`dispatch.rs` mudarem depois de 12:47.

---

## 10. Verificação final 2026-11-21

**Escopo:** os cinco resíduos de F1.4 do §9, verificados **no código** no snapshot de 12:54–13:12. O F1.9
(`preview/`) estava sendo escrito em paralelo (12:54–13:09) e é o único motivo de `fmt`/`clippy` vermelhos no
fechamento; `cargo test` compila e passa. Não editei código; sem commit.

| Arquivo | mtime | md5 |
|---|---|---|
| `render-service/src/scene_channel.rs` | 12:54:22 | `8cd66cee…aad49` |
| `render-service/src/auth.rs` | 12:55:47 | `cb1d10eb…be60c` |
| `render-service/src/state.rs` | 13:05:51 | `42c8f34a…07baa` |
| `render-service/src/session.rs` | 13:05:36 | `567d140e…69074` |
| `render-service/tests/snapshot_blob.rs` | 12:57:24 | `6d6ff6c7…16629` |
| `render-service/tests/delta_order.rs` | 12:55:20 | `e57790be…36e58` |
| `render-service/tests/sidecar.rs` | 13:04:05 | `0d21fcf5…4023e` |

### 10.1 Gates (13:10–13:12)

| Verificação | Resultado |
|---|---|
| `cargo fmt --all -- --check` | **exit 1**: F1.9 em `preview/{mod,shm,ws}.rs` e `examples/preview_spike.rs`, **mais um diff de formatação em `host.rs:14`** (F1.6, só quebra de import). `rustfmt --check` nos arquivos de F1.4 e nos demais de F1.6 (`state`, `scene_channel`, `auth`, `session`, `snapshot_blob`, `delta_order`, `resync`, `sidecar`) → **limpo** |
| `cargo clippy --workspace --all-targets -- -D warnings` | **exit 101**: 2 × `clippy::needless_borrow` em `preview/shm.rs:650/657` (F1.9). Nenhum diagnóstico em F1.4/F1.6; `cargo test` compila |
| `cargo test --workspace` | **exit 0**: **284 verdes, 0 falhas, 2 ignorados** (os dois gates de perf) |
| `cargo test --release -p render-service -- --ignored --nocapture` | **exit 0**: **1 M triângulos pelo WS: 0,352 s**; in-process: **0,146 s** (≤ 3,0 s) |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**, exit 0: 0 erros, 1 isento, 0 pendentes, 8 ok |

> O gate **global** não está verde por causa do F1.9 em edição; não é regressão de F1.4. A assinatura da fase
> continua condicionada a reexecutar `fmt`/`clippy` (e testes) quando `preview/` fechar. O que este parecer
> aprova é o **F1.4** no snapshot acima, com os arquivos de F1.4 limpos e a suíte completa verde.

### 10.2 Resíduos do §9

| # | Item | Estado | Evidência no código/teste |
|---|---|---|---|
| 1 | `on_json` recusa snapshot no job antes de manifesto/`PendingScene` | **fechado** | `scene_channel.rs:152-157` checa `job_active && SceneSnapshot` **antes** do `match`/`attach_seq`/validação; o teste `snapshot_blob.rs:280` prova `pending_seq()==None`, chunk órfão = `BadRequest`, delta acked ainda no buffer e aplicado no terminal. O caso inline continua coberto em `snapshot_blob.rs:239` |
| 2 | `finish_job` preserva posteriores e emite resync coerente; snapshot limpa a cadeia | **fechado** | `state.rs:312-359`: no erro, `break` e os itens restantes são **reempilhados** em `buffered`; se sobra delta acked, `resync = BaseRevisionMismatch` (e `error` como diagnóstico); teste `delta_order.rs:276` (2 deltas, 1 inválido, 1 preservado, resync). `commit_snapshot` limpa `buffered` (`state.rs:512-514`) e o mesmo teste prova `buffered_deltas()==0` após o snapshot novo |
| 3 | Janela curta antes dos chunks prova ausência de ack precoce | **fechado** | helper `recv_json_during` (`sidecar.rs:219-241`) com timeout de 50 ms e janela de 400 ms; usado em `sidecar.rs:685-695` antes dos chunks; assere que nenhum `ack` de seq 2 nem `error` chega. Só depois envia os chunks e lê o ack |
| 4 | Metadados antes da leitura; não-regular recusado | **fechado** | `auth.rs:164-175`: `symlink_metadata` + `conferir_arquivo` **antes** de `read_to_string`; `conferir_arquivo` (`:209-222`) recusa symlink, não-regular e `nlink>1`; testes `auth.rs:401` (symlink para diretório prova a ordem) e `:418` (diretório recusado sem leitura) |
| 5 | Opcionais: evicção sob pressão; `close`+flush pré-auth | **fechado** | `snapshot_blob.rs:420` prova que o LRU não remove hash em uso mesmo acima de `cache_capacity`; `Peer::fechar` (`session.rs:103-107`) envia `Close` + `flush`, chamado no deadline pré-auth (`session.rs:201-207`); teste `sidecar.rs:786` verde |

### 10.3 Veredito final de F1.4

**F1.4: APROVADO** nos resíduos. Os cinco itens estão implementados no código e cobertos por teste; a suíte
completa está **284/0** (2 ignorados de perf), o perf de 1 M triângulos está **0,352 s pelo WS** e **0,146 s
in-process**, e o `--strict` está **APROVADO**. O `fmt`/`clippy` do workspace estão vermelhos por F1.9 (`preview/*`, `examples/preview_spike.rs`) e por **um diff de
formatação em `host.rs:14`** (F1.6; só import); os arquivos de F1.4 estão limpos; a assinatura do gate da fase deve
reexecutar os três quando `preview/` fechar, mas isso não reabre nenhum resíduo de F1.4.

**F1.6:** permanece **aprovado** como no §9; nenhuma das mudanças desta verificação tocou `auth.rs`/`session.rs` de
forma a reabrir A1/M1–M3 (o fechamento pré-auth agora é explícito com `close`+flush).

