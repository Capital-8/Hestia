# Parecer independente — F1.7 (dispatch do serviço: cena, câmera, settings, overrides e heartbeat)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`, branch declarada
  `feat/render-enscape-like` (lida só de `.git/HEAD`; **não há `git` no `PATH`** deste ambiente, então não foi
  possível provar a branch, diffar contra a base nem garantir por `git status` que specs/fixtures estão intocadas).
- **Data do parecer:** 2026-11-21, entre 12:10 e 12:32. Snapshot final lido às 12:32.
- **Escopo:** card **F1.7** de `docs/render/PLANO-F1.md`; `docs/render/PROTOCOLO.md` §1.7, §3.1–§3.7, §3.13, §3.14,
  §6.1–§6.3, §7.1–§7.2, §10 #6/#8/#9; `docs/render/ARQUITETURA-RUST.md` §3.4, §3.7, §6.1–§6.2;
  `docs/render/CONTRATO-CENA.md` §3.10, §4.6/§4.7, §5.3/§5.4. Código:
  `crates/render/render-service/src/{dispatch,heartbeat,settings,overrides,session}.rs`; testes
  `crates/render/render-service/tests/{camera_rate,settings_invalid,heartbeat}.rs` (e `sidecar.rs` como prova de fio).
- **Limites desta revisão:** não editei código, spec, schema nem fixture; **não fiz commit**; a única escrita no
  repositório é este arquivo. Não criei subagentes. A sonda de comportamento (§1.3) é um binário descartável em
  `/tmp/opencode/probe`, fora do repositório.
- **Regra de julgamento:** o documento dono do assunto vence (PLANO-F1 §0). Onde card e `PROTOCOLO` divergem, o
  `PROTOCOLO` vence.
- **Re-revisão 2026-11-21 (12:49–12:57):** correções de B1/A1/M1/M2/M3 e dos baixos conferidas **no código e nos
  testes**. Naquele snapshot: `fmt` 0, `clippy -D warnings` 0, `cargo test --workspace` **247 verdes / 0 falhas /
  2 ignorados**; veredito **com ressalvas** por A1-RR — §7.
- **Verificação final 2026-11-21 (13:07–13:11):** resíduos de §7 (A1-RR, L6–L9) conferidos no código e no fio;
  alvos de F1.7 verdes (8 + 13 + 7 + 17, 1 ignorado). Veredito final desta revisão: **APROVADO (F1.7)** — §8; o
  §6/§7 ficam como histórico. Ressalva externa: `fmt`/`clippy`/`test --workspace` estão vermelhos por **F1.9**
  (`preview/*`, `host.rs`, `examples/preview_spike.rs`) no instante da leitura; reexecutar antes do gate de fase.
- **Concorrência:** outros cards editaram o workspace durante esta revisão. `state.rs` foi reescrito às 12:23–12:24
  (F1.4), `render-protocol` às 12:25–12:26 (F1.3) e `auth.rs`/`hello.rs` por volta das 12:27 (F1.6). Os arquivos de
  F1.7 mudaram **duas** vezes: `dispatch.rs`/`session.rs` à 12:13/12:16 (estado do snapshot A) e de novo à
  12:26:38/12:27:11 (id do `scene.resync`, avisos de cena e integração F1.4). As cinco funções de F1.7 foram
  relidas depois dessa segunda edição; os achados abaixo valem para o texto de 12:32. Onde a linha exata pode ter
  deslocado, cito também o nome da função. A **re-revisão (§7)** usa o snapshot de 12:44–12:47 e a
  **verificação final (§8)** o de 13:01–13:06, posteriores às correções (F1.7 mudou de novo às 13:05:36–13:05:54).

## 1. Evidência

### 1.1 Arquivos e hashes (12:32)

| Arquivo | mtime | md5 |
|---|---|---|
| `render-service/src/dispatch.rs` | 12:26:38 | `6672a865e66b34bd52599644963cbc80` |
| `render-service/src/session.rs` | 12:27:11 | `af6cf68c2415641cbe35a3bb6c96668b` |
| `render-service/src/settings.rs` | 11:58:58 | `008a9276a6556893e7b00132d8f846b0` |
| `render-service/src/heartbeat.rs` | 11:58:27 | `7eba7d4b03ea23c90d5c3fc9a6df9ab7` |
| `render-service/src/overrides.rs` | 12:13:17 | `a39b53441183b2bee50eeae16aa0dfc1` |
| `render-service/tests/camera_rate.rs` | 12:12:30 | `c7a894ff944a3022fc3b27137eef2c7a` |
| `render-service/tests/settings_invalid.rs` | 12:13:18 | `7238faa0548b275d2930cef86a839240` |
| `render-service/tests/heartbeat.rs` | 12:13:18 | `b953e43c9f80713bbc4fd4f3772ece34` |

### 1.2 Gates

Dois snapshots, porque o workspace se moveu:

| Verificação | Snapshot A (12:16–12:22) | Snapshot B (12:29–12:32, texto final) |
|---|---|---|
| `cargo fmt --all -- --check` | **exit 0** | **exit 1** — só `render-service/tests/sidecar.rs` (assinatura de `common::snapshot_message` mudou, F1.4); **nenhum** nos 5 arquivos de F1.7 |
| `cargo clippy --workspace --all-targets -- -D warnings` | **exit 0** | **exit 101** — `render-protocol/tests/blob_header.rs:220` (`assert!` constante, F1.3) e `render-service/src/state.rs:118` (`impl Default` derivável, F1.4); nada de F1.7 |
| `cargo test --workspace` | **exit 0**: **216 verdes, 0 falhas, 1 ignorado** | **exit 101** — o workspace não compila porque `sidecar.rs` passa `&Value` onde `snapshot_message` agora espera `&SceneSnapshot` (F1.4) |
| `cargo test -p render-service --test camera_rate --test settings_invalid --test heartbeat` | **exit 0**: 6 + 9 + 5, 0 falhas | **exit 0**: 6 + 5 + 9, 0 falhas (reexecutado às 12:29) |
| `cargo check --workspace --all-targets` | **exit 0** | **exit 101** só por `tests/sidecar.rs` (lib e binário compilam) |

Leitura correta: os gates verdes de A cobrem o código de F1.7 de 12:13/12:16; a edição de 12:26–12:27 em
`dispatch.rs`/`session.rs` é pequena (id do resync, `scene_warnings`) e foi lida — **não** tem `cargo test --workspace`
verde próprio, porque o vermelho atual é de F1.3/F1.4/F1.6 (`sidecar.rs`, `blob_header`, `state.rs`). Nenhuma falha
de gate aponta para os cinco arquivos deste card. Ainda assim, não assino "workspace verde" no texto final:
**o autor precisa reexecutar `fmt`/`clippy`/`test` depois que as edições concorrentes assentarem.**

### 1.3 Sonda independente — o relógio da câmera entre conexões

Programa descartável (`/tmp/opencode/probe`, `render-service` + `render-protocol` por path) que simula uma conexão
de 10 min, reconecta (`begin_connection(0)`) e oferece poses no relógio novo:

```
conn1 rev1 @600s = Applied { revision: 1 }
conn1 rev2 @600.016s = Coalesced { revision: 2 }
--- reconnect (relógio volta a 0) ---
t=0: offer rev10 -> Coalesced { revision: 10 }; last=Some(1)
t=16: offer rev11 -> Coalesced { revision: 11 }; last=Some(1)
t=1000: offer rev72 -> Coalesced { revision: 72 }; last=Some(1)
t=33000: offer rev2072 -> Coalesced { revision: 2072 }; last=Some(1)
t=300000: offer rev18760 -> Coalesced { revision: 18760 }; last=Some(1)
```

Nenhuma pose é aplicada depois da reconexão — nem aos 300 s do relógio novo (ver B1).

## 2. Achados

### 2.1 BLOQUEANTE

#### B1. Câmera congelada após reconectar: `next_apply_us` fica no relógio da conexão antiga

- **Onde:** `dispatch.rs:505-509` (`begin_connection`), `dispatch.rs:242-263` (`CameraGate::offer`),
  `dispatch.rs:276-289` (`CameraGate::apply`); `session.rs:116` (`begin_connection(0)`) e `session.rs:120`
  (`started: Instant::now()` — o relógio de cada `Peer` recomeça em zero).
- **O que acontece:** `begin_connection` recria `Sequencer` e `Heartbeat` (que são por conexão) e mantém o
  `CameraGate` para preservar a pose aplicada — correto —, mas só chama `camera.drop_pending()`. O campo
  `next_apply_us` **não é rebaseado**: ele guarda o instante da última aplicação no relógio da conexão anterior.
  `offer` compara `now_us` (relógio novo, começando em 0) com esse valor e cai sempre em `Coalesced`; `poll` só
  aplica quando `now_us >= next_apply_us`. Resultado: após uma sessão de N ms, a câmera fica parada por ~N ms na
  conexão nova (10 min de sessão ⇒ ~10 min de câmera congelada), sem erro, só `debug "coalescido"`.
- **Por que é bloqueante:** `hello.resume` + reconexão do supervisor (1/2/4/8/15 s, `ARQUITETURA §3.7`) é caminho
  normal, não exceção; qualquer queda de socket ou reabertura de view congela a navegação. O `End::Closed` mantém o
  processo vivo justamente para reconectar (`host.rs:389-401`), então o defeito é atingido no uso real.
- **Correção:** adicionar `CameraGate::rebase(now_ms)` reiniciando `next_apply_us = now_ms * 1_000` (mantendo
  `last`/`last_rev`, limpando `pending`) e chamá-lo em `begin_connection`; alternativa: guardar o instante de
  origem do gate e passar sempre o tempo relativo à conexão. Teste de regressão: `offer` em 600_000, `begin_connection(0)`,
  `offer(rev+1, 16)` ⇒ `Applied`; e um teste de fio (sidecar) que envia `camera.update` **depois** do reconnect.
- **Por que passou:** `camera_rate.rs` usa um único `Dispatch` e um único relógio, e `sidecar.rs` reconecta sem
  enviar câmera. O teste `sessenta_hz_…` ainda dá `poll(1_000)` no fim, o que mascara qualquer dependência de tempo.

### 2.2 ALTO

#### A1. O rate limit de settings (20/s, debounce 80 ms) não existe no caminho real — e a API induz reenvio

- **Onde:** `settings.rs:125-170` (`HostSettingsPacer`), usado só pelos testes; `apps/web/src/render/supervisor.ts`
  não tem caminho de settings (grep por `settings`/`debounce` não acha nada).
- **Problema duplo:** (a) o card diz "settings (20/s no host)" e nada no host aplica o teto; o backend aplica
  **todo** settings que chega (`dispatch.rs:584-592`), reaquecendo passes — exatamente o risco listado no card;
  (b) `may_send(changed_at, now)` não registra *qual* mudança foi enviada: com `changed_at` fixo ele devolve `true`
  a cada 50 ms (o próprio teste `pacer_do_host…` conta 20 envios para o mesmo `changed_at = 0`). Uma ligação
  ingênua em F1.8 reenvia o mesmo objeto 20×/s.
- **Correção:** ligar o pacer no supervisor (F1.8) com um `change_id`/dirty que é consumido no envio (ou
  `try_consume(change_id, now)`), e registrar em `DESVIOS` enquanto não houver host. Alternativa aceitável: mover a
  regra para o TS e manter só o teste de paridade no Rust.

### 2.3 MÉDIO

#### M1. O ciclo de job de F1.7 não está ligado ao laço de controle

- **Onde:** `dispatch.rs:562-587` (`begin_job`/`finish_job`) só é chamado por testes; `session.rs` não chama nenhum
  dos dois. `render.cancel` sempre responde `unknown_job` (`session.rs:477-489`) e `render.still.request` sempre
  responde `unsupported_feature` depois de conferir os pins (`session.rs:491-520`).
- **Consequência:** `busy`, `note_scene_buffered` e a aplicação dos deltas no terminal são inalcançáveis no serviço
  real; T-V1-002/T-V1-008 só são provados no nível de `Dispatch`/`SceneState`. Como jobs entram na F1.11, isso pode
  ser fronteira aceita — mas o card lista "pins de job" no escopo de F1.7, então precisa de entrada em `DESVIOS`
  com dono, ou de um gancho fino (`begin_job` antes do spawn, `finish_job` no terminal) já deixado pronto. Sem isso,
  F1.11 reimplementa a fiação e as regras de fase/buffer podem divergir.

#### M2. Dois donos para overrides: o `OverrideStore` nunca chega ao estado de cena

- **Onde:** `overrides.rs:31-37` (store) × `state.rs:139/163` (campo `SceneState.overrides`) e `state.rs:492`
  (`commit_snapshot` faz `self.overrides = snapshot.overrides`).
- **Consequência:** o invariante do card é cumprido (set/clear/state não mudam snapshot, `revision` nem `sceneHash`;
  `scene_manifest` não tem seção de overrides), mas `overrides.set` aplicado na sessão **não** é visível para quem
  lê `SceneState` (F1.10) e um snapshot novo sobrescreve o mapa do estado. São duas verdades para o mesmo dado.
- **Correção:** um único dono — `SceneState` lê o `OverrideStore` (ou o store deixa de existir e o mapa vive no
  estado) —, com teste de que o override entra na entrada do render sem tocar no hash.

#### M3. `cameraRev` pinado pode dar `stale_camera` falso positivo

- **Onde:** `dispatch.rs:640-660` (`check_pins`) compara só `self.camera.last()`; o portão pode ter a pose mais nova
  em `pending` (`dispatch.rs:248-262`). O backend não devolve a revisão aplicada (PROTOCOLO §3.4, "sem eco"), então o
  host não tem como saber se o `cameraRev` que ele pina já foi aplicado ou ainda está pendente.
- **Consequência:** um still pedido logo após uma pose pode receber `stale_camera` mesmo com a pose já aceita. É
  retryable e o `camera` do request é autoritativo, então o impacto é limitado — mas é um pin que "não fecha" por
  construção.
- **Correção:** considerar `pending` como revisão aplicável no pin (`max(last, pending)`), ou documentar que
  `cameraRev` deve ser a última pose **confirmada** e expor a revisão aplicada em `stats`/`welcome`.

### 2.4 BAIXO

- **L1. Settings valida antes de checar `settingsRev`** (`settings.rs:58` × `66-74`): um rev antigo com corpo
  inválido devolve `invalid_settings` em vez de "≤ último é ignorado". Não altera o estado; só gera erro espúrio.
  Mover a checagem de rev para antes da validação (validar só o que vai aplicar).
- **L2. `ack_timeout` de 20 s, não 5 s** (`dispatch.rs:686-701`, `heartbeat.interval_ms() * 4`):
  `PROTOCOLO §6.2`/`ARQUITETURA §6.2` dizem 5 s (120 s para cena com blobs). A justificativa está no comentário,
  mas não em `DESVIOS`. Alinhar ou registrar.
- **L3. Precedência e forma dos erros de still** (`session.rs:491-520`, `job_error_json` em `session.rs:811`):
  pins são conferidos **antes** de `validate_against_hello`; `settingsHash` informado sem settings aplicado devolve
  `bad_request` (`dispatch.rs:663-671`) em vez de `stale_settings`; e `"re": null` aparece quando o request não tem
  `id`. Nada disso quebra hoje; documentar a precedência para F1.11.
- **L4. Replies do 1.1 sem correlação/com ack indevido** (`overrides.rs:124-126` + `session.rs:587-611`):
  `overrides.state` devolve `{t, seq, overrides}` sem `re`; `camera.mode` e `event.connection` são tratados como
  numerados que exigem `ack` (`LegacyKind::requires_ack`, `dispatch.rs:434-436`). Inofensivo, mas é dívida de
  paridade com o 1.1.
- **L5. Lacunas de teste:** nenhum teste prova que um **delta bufferizado** não avança a fase; a reconexão de
  `sidecar.rs` não manda câmera; e o `id` novo do `scene.resync` (`session.rs:739`) não tem teste de
  cancelamento/par. B1 e M3 existem justamente nesses vãos.

## 3. Checklist do card

| # | Item | Veredito |
|---:|---|---|
| 1 | Câmera 30 Hz *latest-wins*, 60 Hz coalesce, `cameraRev` antigo ignorado; `follow-hestia` recusa `camera.set`/`origin:"plugin"` | **OK com B1**: o portão em si está correto (intervalo exato, sem rajada após salto de tempo, `Ignored` para `≤ last/pending`, `RejectedOrigin` + `bad_request` no `camera.set`), mas o relógio não sobrevive à reconexão |
| 2 | Settings: validação dupla sem clamp; inválido/`unsupported_feature` não alteram o último; rev antigo ignorado; hash canônico | **OK**, com L1 na ordem rev×validação. Hash vem de `render_core::settings_hash` (BLAKE3 do canônico), campo desconhecido é ignorado e `denoise` volta `unsupported_feature` |
| 3 | Overrides `set/clear/state` sem mudar snapshot, revisão ou `sceneHash` | **OK** no invariante; **M2** na integração (dois mapas) |
| 4 | Fase `preview` só com primeira cena **e** settings; cena em job não antecipa | **OK** (`refresh_phase`, `note_scene_applied`, `note_scene_buffered`); falta o teste do caso bufferizado (L5) |
| 5 | `begin_job`/`finish_job`, delta no terminal, `stale_*`/`busy`, `settingsHash`= `bad_request`, `resume_mismatch`, `poll_timeout` sem job | **Parcial**: pins, `settingsHash`, `resume_mismatch` e `poll_timeout` corretos e testados; o ciclo de job só existe no nível de `Dispatch` (**M1**); pin de câmera com ressalva (**M3**) |
| 6 | `cargo fmt --check`, `clippy -D warnings`, `test --workspace`, testes de `camera_rate`/`settings_invalid`/`heartbeat` | **Verde no snapshot A** (216/0/1; 6+9+5 nos alvos, reexecutados verdes às 12:29). Snapshot B vermelho **só** por `tests/sidecar.rs`, `tests/blob_header.rs` e `state.rs` (F1.3/F1.4/F1.6) |
| 7 | Corridas: pose antiga, settings fora de ordem, override no hash, job terminal sem `finish_job`, heartbeat bloqueado, `unwrap` externo | Pose antiga: **OK**; settings: thread única, sem corrida; override: **OK** no hash; `finish_job`: **M1**; heartbeat: **OK** (`tick` não olha job); `unwrap`/`expect` em entrada externa: **nenhum** nos 5 arquivos (só em `#[cfg(test)]`) |
| 8 | Severidade e veredito | **REPROVADO** (1 bloqueante, 1 alto) |

## 4. O que está correto e deve ser preservado

- **Portão de 30 Hz** (`CameraGate`): intervalo derivado de `CAMERA_MAX_HZ`, *latest-wins* de verdade (a pose
  aplicada descarta a pendente mais antiga), `Ignored` para revisão `≤` aplicada/pendente, e proteção contra rajada
  quando o relógio salta (`apply` força `now + intervalo`). O teste de 60 Hz fecha com 28–30 aplicações/s.
- **Settings** (`SettingsState`): validação no tipo de fio **e** no modelo do `render-core`, `invalid_settings` com
  o campo nomeado, sem clamp, estado anterior intacto; `unsupported_feature` para `denoise`; `settingsRev ≤`
  ignorado; hash canônico conferido contra o default do core.
- **Overrides** (`OverrideStore`): validação estrita (cor `#rrggbb`, 0..1, `params` escalares com limites,
  `textureMapping` conhecido), teto de 4096, `replace_state` atômico (estado inválido não aplica nada), `clear`
  idempotente e mapa separado do snapshot.
- **Fase**: máquina explícita `AwaitingScene → AwaitingSettings → Preview`, `first_scene` persistente entre
  conexões, e nenhum caminho de `delta` bufferizado mexe na fase.
- **Pins**: `busy` primeiro, `sceneRevision` exato, `settingsHash` divergente como `bad_request` (não
  `stale_settings`), `retryable` correto e `detail` com `applied/requested`.
- **Resume**: `welcome.resumed == false` com `hello.resume` pedido gera `scene.resync{resume_mismatch}` já com
  `id` (`session.rs:449-455`, `dispatch.rs:674-676`).
- **Heartbeat**: `tick` polla o heartbeat **antes** e sem consultar `self.job`; o `blob_timeout` de 120 s sai do
  mesmo tique, e o teste cobre job longo e parcial descartado.
- **Robustez**: nenhum `unwrap`/`expect` em entrada externa nos cinco arquivos; erros de settings/override não
  derrubam a conexão nem mudam o estado.

## 5. O que não foi possível verificar

- **Branch/diff:** sem `git`, não há como provar que specs/fixtures não foram tocadas nesta entrega.
- **Caminho de fio da câmera:** `sidecar.rs` testa settings/overrides/`camera.set`/pins/resume, mas **não** envia
  `camera.update` nem reconecta com câmera — o que teria pego B1.
- **Integração real com F1.8/F1.10/F1.11** (host, renderer, máquina de job): fora do escopo desta fatia.
- **Snapshot B:** o workspace estava sendo editado por F1.3/F1.4/F1.6 até 12:32 (`sidecar.rs`, `blob_header.rs`,
  `state.rs`); os gates vermelhos são desses cards, não de F1.7. Se `dispatch.rs`/`session.rs` mudarem de novo,
  reexecutar §1.2 antes de assinar.
- **Windows/macOS:** sem ambiente para testar.

## 6. Veredito da revisão original (12:32)

| Bloqueante | Alto | Médio | Baixo |
|---:|---:|---:|---:|
| **1** (B1) | **1** (A1) | **3** (M1–M3) | **5** (L1–L5) |

**REPROVADO.** (Superado pela re-revisão de 2026-11-21, §7.)

A F1.7 está bem construída no que é puro estado: o portão de câmera é *latest-wins* de verdade, settings têm
validação dupla sem clamp e hash canônico, overrides são read-only e isolados do snapshot/hash, a fase só vira
`preview` com cena **e** settings, os pins devolvem `stale_*`/`busy`/`bad_request` corretos e o heartbeat não olha
para o job. Os gates do snapshot A fecharam verdes (216 testes, incluindo os três alvos).

O que impede o aceite é **B1**: o `CameraGate` mantém `next_apply_us` no relógio da conexão antiga, então qualquer
reconexão congela a câmera pelo tempo da sessão anterior — comportamento reproduzido por sonda (§1.3), invisível
nos testes atuais e atingido no caminho normal de `hello.resume`. **A1** soma-se a isso: o teto de 20/s de settings
existe só como tipo não ligado e com semântica que convida a reenviar o mesmo objeto.

**Condições para re-revisão:** (1) B1 corrigido com `rebase` no `begin_connection` e teste de regressão (incluindo
fio/reconexão); (2) A1 ligado no host (ou registrado em `DESVIOS` como dependência de F1.8, com a semântica de
"consumir a mudança" corrigida); (3) `DESVIOS` para M1 enquanto a F1.11 não existir; (4) decisão registrada para
M2 (dono único dos overrides) e M3 (pin aceita `pending`); (5) gates de §1.2 reexecutados verdes no snapshot final,
depois que F1.3/F1.4/F1.6 assentarem.

## 7. Re-revisão 2026-11-21

### 7.1 Snapshot e gates (12:52–12:57)

| Arquivo | mtime | md5 |
|---|---|---|
| `render-service/src/dispatch.rs` | 12:44:38 | `2c1c03f2f32be143ccb3bab3894a3b63` |
| `render-service/src/session.rs` | 12:47:06 | `2a17e7d1788c94c123a85e35b2e8ac9e` |
| `render-service/src/settings.rs` | 12:41:00 | `48fb31e324d08f14ea1dc87ad33a8eed` |
| `render-service/src/overrides.rs` | 12:40:04 | `8724171883f50b8b45af6e43c03c305e` |
| `render-service/src/heartbeat.rs` | 11:58:27 | `7eba7d4b03ea23c90d5c3fc9a6df9ab7` |
| `render-service/src/state.rs` | 12:54:16 | `6276253e09173743ac27e19989977129` |
| `render-service/tests/camera_rate.rs` | 12:44:39 | `43a300c0945e0311130af8dac232e8f9` |
| `render-service/tests/settings_invalid.rs` | 12:44:39 | `a469b7bd843e87f2a52381b26021d3ee` |
| `render-service/tests/heartbeat.rs` | 12:43:38 | `b508d9b4309006ba62f7ea88e697679d` |
| `render-service/tests/sidecar.rs` | 12:54:36 | `109e5f635646773bb1c041e60a642ff8` |

| Verificação | Resultado (12:52–12:57) |
|---|---|
| `cargo fmt --all -- --check` | **exit 0** às 12:52 (texto de F1.7); **exit 1** às 12:55, só `tests/sidecar.rs:227` (F1.4) |
| `cargo clippy --workspace --all-targets --offline -- -D warnings` | **exit 0** às 12:52; **exit 101** às 12:55, só `state.rs:313` (F1.4) e `auth.rs:410/424` (F1.6) |
| `cargo test --workspace --offline` | **exit 0** às 12:52: **247 verdes, 0 falhas, 2 ignorados** (`T-V1-047`); **exit 101** às 12:55 (`auth.rs` de teste sem `Debug`, F1.6) |
| `--test camera_rate` | **8 verdes**, 0 falhas (12:55) |
| `--test settings_invalid` | **11 verdes**, 0 falhas (12:55) |
| `--test heartbeat` | **7 verdes**, 0 falhas (12:55) |
| `--test sidecar` | **14 verdes**, 1 ignorado (`T-V1-047`), 5,29 s (12:55) |

Os gates de 12:16–12:22 (§1.2) ficam como histórico. Os quatro alvos de F1.7 estão verdes no **texto final**
(12:55). O `cargo test --workspace` só deixou de fechar às 12:55 porque F1.4/F1.6 editaram `state.rs`,
`sidecar.rs` e `auth.rs` depois do run verde de 12:52; nenhuma falha de gate aponta para os cinco arquivos de F1.7
(sem alteração desde 12:47).

### 7.2 Item a item — o que foi verificado no código

| Item pedido | Código (produção) | Teste | Situação |
|---|---|---|---|
| **B1** `CameraGate::rebase` no `begin_connection` | `dispatch.rs:333-343` (`rebase`), `544-548` (`begin_connection` chama `camera.rebase`); `session.rs:118` segue com `begin_connection(0)` e `Peer.started` em `session.rs:122` | in-process: `camera_rate.rs:149-172` (600 s → `begin_connection(0)` → 16 ms ⇒ `Applied`, e o teto de 30 Hz continua); fio: `sidecar.rs:877-921` (sessão antiga de ~1,2 s, reconexão, `cameraRev 2` aplicado em < 700 ms) | **corrigido em produção**, com as duas provas pedidas. Sem o rebase, `next_apply_us` ficaria em ~1,23 s e o teste de 700 ms falharia |
| **A1** `HostSettingsPacer::try_send` consome a mudança | `settings.rs:160-175` (`last_sent_change`); 20/s + 80 ms mantidos | unitário `settings.rs:267-289` (mesmo `change_id` não reenvia nem em 1,6 s; 20 envios/s; 21ª espera) | **regra corrigida**, porém **sem remetente de produção** — o único caller é o teste. Registrado em `docs/RENDER-DESVIOS-F1.7.md:9` (`DV-F17-01`, dono F1.8/SUPERVISOR) |
| **M1** `begin_job`/`finish_job` no `session.rs` | `session.rs:534-604` (still: pins → capacidade → `begin_job` → `job.accepted`); `session.rs:483-533` (cancel: `finish_job`, aplica buffer, `resync` se preciso, `cancelled`) | fio: `sidecar.rs:948-1056` — `accepted`, segundo still `busy`, delta acked+bufferizado, `cancel` aplica `[8]`, still pinando 8 admitido depois | **corrigido em produção e no fio**. O terminal automático (`done`/`progress`) é `DV-F17-02` (F1.11); ver A1-RR desta re-revisão para a queda de conexão |
| **M2** `OverrideStore` dono único; override sobrevive a snapshot | `dispatch.rs:636-670` (`set`/`clear`/`replace` + `sync_overrides`), `state.rs:205-213` (`set_overrides`), `state.rs:513-517` (`commit_snapshot` **não** copia `snapshot.overrides`); `session.rs:862` reespelha após cena aplicada | `settings_invalid.rs:246-267` (override no `SceneState`, snapshot 2 não apaga); fio `sidecar.rs:532-544` (override sem reaplicar snapshot) | **corrigido em produção**; ressalva L7 abaixo |
| **M3** pin aceita `last` **ou** `pending` | `dispatch.rs:345-357` (`accepted_revision`/`accepts_revision`), `729-738` (`check_pins` usa `accepts_revision`) | `settings_invalid.rs:269-308` (rev 2 pendente ⇒ pin OK; rev 3 ⇒ `stale_camera` com `applied: 2`) | **corrigido em produção** |
| **L1** `settingsRev` antes da validação | `settings.rs:55-68` (checagem de rev antes de `validate`) | `settings.rs:247-264` (rev 5/4 inválido ⇒ `IgnoredOlder`, sem `invalid_settings`) | **corrigido** |
| **L2** `ack_timeout` 5 s | `params.rs:20` (`ACK_TIMEOUT_MS = 5_000`), `dispatch.rs:766-781` | `heartbeat.rs:98-112` (4,999 s não, 5,001 s sim, mesmo com heartbeat de 1 s) | **corrigido** |
| **L3** `job.error` sem `re` | `session.rs:908-926` (`re` só quando existe `id`) | **sem teste**: os job errors do `sidecar.rs` sempre têm `id` | **corrigido no código, não coberto** |
| **L4** `camera.mode`/`event.connection` sem ack; `overrides.state` com `re` | `dispatch.rs:459-475` (`requires_ack`), `session.rs:656-668` (consome `seq` sem ack), `session.rs:698-705` (`re` no estado) | `heartbeat.rs:114-124` testa só o predicado `requires_ack`; o consumo de `seq` sem ack e o `re` **não** têm teste | **corrigido no código, parcialmente não coberto** |
| **L5** lacunas de teste | — | `camera_rate.rs:174-212` cobre delta bufferizado × fase; `sidecar.rs:877-921` cobre câmera pós-reconnect | **fechado** (a lacuna que restou é a de A1 desta re-revisão) |

### 7.3 Achados da re-revisão

#### A1-RR (ALTO, novo) — job sobrevive à queda da conexão e prende a sessão

- **Onde:** `Retained` mantém `dispatch` + `scene` entre conexões (`session.rs:36-41`); `begin_connection`
  (`dispatch.rs:544-548`) reinicia sequencer/heartbeat/câmera, mas **não** encerra o job; o caminho de queda
  (`session.rs:205-214`) devolve `End::Closed` sem `finish_job`, e `host.rs:414-420` mantém o processo vivo.
- **Prova (sonda em `/tmp/opencode/probe`, fora do repo):** `begin_job("job_x")` → `begin_connection(0)` ⇒
  `job_active = true`, `scene.job_active = true`, `check_pins` de um still novo ⇒ `Err(Busy)`.
- **Impacto:** depois de qualquer queda de socket durante um job, (a) todo `render.still.request` responde `busy`
  para sempre; (b) todo delta é bufferizado e o `resync` de overflow fica “para o terminal” que nunca chega; (c) o
  snapshot do `hello.resume` é recusado por `ApplyError::JobActive` (`state.rs:259-262`), então até o resync da cena
  falha. Só reiniciar o processo resolve.
- **Correção:** tratar `End::Closed` (ou o início de `begin_connection` com job ativo) como terminal: `finish_job`
  (aplicando/descartando o buffer) e log; alternativa mínima é `abort_job` sem aplicar. Teste de fio: still
  aceito → derruba socket → reconecta → novo still **não** recebe `busy`.
- **Severidade:** **alto**; vira **bloqueante** na F1.11 se o job deixar de ser placeholder. `DV-F17-02` não cobre
  esse caso — hoje ele só descreve o terminal por `cancel`.

#### L6 (BAIXO) — `render.job.accepted` sem `re`/`id`

`session.rs:586-603` monta `JobAcceptedMsg` com `envelope: Default::default()`. O `PROTOCOLO §3.6` diz que, em
respostas (`accepted`/`done`/`error`), `re` ecoa o `id` do request, e o exemplo de `§3.9` mostra `id = jobId`. O
`sidecar.rs:985-986` só confere `jobId`. Correção: `envelope.re = request.envelope.id.clone()` (e `id = jobId`).

#### L7 (BAIXO/RESSALVA) — `snapshot.overrides` vira payload morto

`commit_snapshot` não copia mais `snapshot.overrides` (`state.rs:513-517`), por decisão registrada em
`DV-F17-03`. O invariante de M2 fica correto, mas abrir um projeto com overrides no snapshot só os mostra depois
que o host mandar `overrides.state`/`set`; o contrato do host (F1.8) precisa garantir esse envio no connect.

#### L8 (BAIXO) — erro de cena no terminal do job só é logado

`session.rs:519-521` registra `outcome.error` e segue; se um delta bufferizado for inválido no terminal, o host não
recebe erro nem resync na hora. O próximo delta do host gera `base_revision_mismatch` e o resync vem depois, mas o
caminho direto seria devolver `scene.resync`/mensagem de erro.

#### L9 (BAIXO) — correções L3/L4 sem teste

O `re` de `overrides.state`, a ausência de `re` em job errors sem `id` e o consumo de `seq` de `camera.mode`/
`event.connection` existem em produção, mas nenhum teste os afirma; `heartbeat.rs:114-124` cobre só o booleano.
São três asserções de fio que fecham o item.

### 7.4 O que só existe no teste

- **A1:** é o único item pedido que **não tem caminho de produção** — `HostSettingsPacer::try_send` só é chamado
  pelos testes; o remetente real é o supervisor TS (F1.8), e isso está registrado em `DV-F17-01`. A regra em si
  está corrigida e testada.
- **M1:** o job é real no laço (não é só teste), mas o **terminal** só existe via `render.cancel` — declarado em
  `DV-F17-02` e origem do A1-RR desta seção.
- **B1, M2, M3, L1, L2:** produção **e** teste.
- **L3, L4:** produção **sem** teste (o inverso do que se pediu para apontar).

### 7.5 Veredito final

| Bloqueante | Alto | Médio | Baixo |
|---:|---:|---:|---:|
| **0** | **1** (A1-RR) | **0** | **4** (L6–L9) |

**COM RESSALVAS (superado por §8).**

As cinco correções pedidas estão no código, não apenas no relatório: B1 tem `rebase` no `begin_connection` e duas
provas (in-process e fio com janela de 700 ms); M1 liga `begin_job`/`finish_job` ao laço e o teste de fio exercita
`accepted`/`busy`/buffer/`cancel`; M2 tem dono único e o override sobrevive a snapshot; M3 aceita `pending`; e os
baixos L1/L2 foram corrigidos com teste. Os gates fecharam verdes às 12:52 (247/0/2; `fmt` e
`clippy -D warnings` em 0) e os quatro alvos seguem verdes no texto final (12:55); o workspace só voltou a ficar
vermelho por `state.rs`/`sidecar.rs`/`auth.rs` de F1.4/F1.6 depois das 12:54.

O que impede o “aprovado” é o **A1-RR**: um job ativo sobrevive à queda do socket e prende a sessão em `busy`,
com o snapshot do resume recusado — reproduzido por sonda. Como o job é placeholder declarado (`DV-F17-02`) e a
F1.11 é a dona do ciclo de vida, isso não reabre o aceite da F1.7, mas precisa de correção (ou registro explícito
com esse caso) antes da F1.11. O A1 original (settings) fica aceito como regra + desvio para F1.8, e L6–L9 são
acabamento.

**Condições para o “aprovado”:** (1) encerrar/abortar o job em `End::Closed` (ou em `begin_connection` com job
ativo) e testar pelo fio; (2) `re` no `job.accepted`; (3) host envia `overrides.state`/`set` no connect (ou remover
`snapshot.overrides` do contrato); (4) três asserções para L3/L4; (5) reexecutar §7.1 quando F1.4/F1.6
assentarem, para o workspace voltar a 247/0/2.

## 8. Verificação final 2026-11-21

### 8.1 Snapshot e gates

| Arquivo | mtime | md5 |
|---|---|---|
| `render-service/src/dispatch.rs` | 13:05:54 | `39578958bfea7bda42d35ea96b129f8e` |
| `render-service/src/session.rs` | 13:05:36 | `567d140ea23d5aab560de8b6d7469074` |
| `render-service/src/settings.rs` | 12:41:00 | `48fb31e324d08f14ea1dc87ad33a8eed` |
| `render-service/src/overrides.rs` | 13:05:36 | `f4b99414305ec7f53fc34b9c6ddec885` |
| `render-service/src/heartbeat.rs` | 11:58:27 | `7eba7d4b03ea23c90d5c3fc9a6df9ab7` |
| `render-service/src/state.rs` | 13:05:51 | `42c8f34a0a7ac92a75cfc137f3d07baa` |
| `render-service/tests/camera_rate.rs` | 13:01:15 | `8e1a729f9cf29a2d391edd1c6bf090e4` |
| `render-service/tests/settings_invalid.rs` | 13:06:02 | `605ae686b8699d009a1c8d4e969ff0a1` |
| `render-service/tests/heartbeat.rs` | 12:43:38 | `b508d9b4309006ba62f7ea88e697679d` |
| `render-service/tests/sidecar.rs` | 13:04:05 | `0d21fcf59c0ba52708d4420d3c04023e` |

| Verificação | Resultado |
|---|---|
| `cargo test --test camera_rate --test settings_invalid --test heartbeat --test sidecar` | **exit 0** (13:09): 8 + 13 + 7 + 17 verdes; 1 ignorado (`T-V1-047`) no `sidecar` |
| `cargo fmt --all -- --check` | **exit 1** (13:08 e 13:11) — só `preview/{mod,shm,ws}.rs`, `host.rs` e `examples/preview_spike.rs` (F1.9, em edição) |
| `cargo clippy --workspace --all-targets -- -D warnings` | **exit 101** (13:08 e 13:11) — só `preview/shm.rs` (`len` morto, `&bytes`) e `examples/preview_spike.rs:124` (`0x5hm_u64`), F1.9 |
| `cargo test --workspace --offline` | **exit 101** (13:08 e 13:11) — não compila pelo `E0716`/example de `preview` (F1.9) |

Os três comandos de workspace estavam vermelhos **apenas** por F1.9 no instante da leitura; nenhum arquivo de F1.7
aparece em `fmt`/`clippy` e os quatro alvos do card passam. O gate de fase exige a reexecução desses três comandos
depois que F1.9 assentar (mesma ressalva que F1.4/F1.6 impuseram em §1.2/§7.1).

### 8.2 Item a item — resíduos de §7

| Item | Código | Teste | Situação |
|---|---|---|---|
| **A1-RR** — job não sobrevive à queda | `run_connection` chama `abort_job` em `End::Closed` (`session.rs:123-129`); `begin_connection(scene, now)` chama `abort_job` como cinto de segurança (`dispatch.rs:549-555`, `560-562`); `abort_job` = `finish_job` (aplica o buffer acked) | `sidecar.rs:1063-1143` (`job_ativo_nao_sobrevive_a_queda_do_socket`): job aceito → socket cai sem `cancel` → reconecta → log `job encerrado por queda da conexão` → **novo still `accepted`**, sem `busy` | **corrigido em produção e no fio**. O teste não lê `job_active` (não há API de fio para isso), mas prova o efeito: sem o abort, o still novo receberia `busy` / o snapshot do resume seria recusado |
| **L6** — `job.accepted` com `re`/`id` | `session.rs:629-637`: `id = jobId`, `re = request.id` (ausente, nunca `null`, quando o pedido não tem `id`) | `sidecar.rs:987` (M1) e `1128` (A1-RR) conferem `re` | **corrigido e testado** |
| **L7** — `snapshot.overrides` adotado sem sobrescrever o host | `state.rs:528` guarda o mapa do snapshot; `take_snapshot_overrides` (`state.rs:216-218`) consome uma vez; `Dispatch::adopt_snapshot_overrides` (`dispatch.rs:689-696`) semeia o store; `OverrideStore::adopt` (`overrides.rs:100-114`) **pula chave existente** (host vence) e respeita o teto de 4096 | `settings_invalid.rs:344-399` (`snapshot_semeia_overrides_sem_sobrescrever_o_host`): 2 entram, host sobrescreve `m_host`, snapshot 2 só adiciona `m_novo`, `m_host` continua `#abcdef`, mapa consumido não readota | **corrigido e testado**; o campo deixou de ser payload morto sem criar segunda verdade |
| **L3/L4** — `re`/`ack`/precedência | `job_error_json` sem `re` quando não há `id` (`session.rs:1000-1016`); `requires_ack` sem `camera.mode`/`event.connection` (`dispatch.rs:459-475`); `seq` consumido sem ack (`session.rs:705-716`); `re` em `overrides.state` (`session.rs:748-755`) | `settings_invalid.rs:231-298` (precedência busy → cena → câmera → settingsRev → hash) e `sidecar.rs:1149-1204` (erro sem `id` sem `re`; `camera.mode`/`event.connection` sem ack; `overrides.state` com `re` e ack) | **corrigido e testado** (unidade + fio) |
| **L8** — erro terminal com `resync` no `detail` | `job_terminal_error` (`session.rs:964-986`) mapeia `InvalidScene`/`Limit`/`NoSnapshot`/`BaseRevisionMismatch`/`MissingBlob`/`CacheLost` para código de §3.13 e põe `detail.resync`; o `cancel` usa isso no lugar de `cancelled` (`session.rs:556-570`) | `sidecar.rs:1209-1278` (`terminal_com_delta_invalido_propaga_erro_no_fio`): delta inválido no terminal ⇒ `scene.resync{base_revision_mismatch}` + `render.job.error{stale_scene, detail.resync}`, nunca `cancelled` | **corrigido e testado** |
| **A1 (pacer)** — segue `DV-F17-01` | `try_send` em `settings.rs:160-175`; **nenhum caller de produção** (grep por `try_send` só acha a definição e os testes) | teste unitário `settings.rs:267-289` | **mantido como regra + desvio** (`docs/RENDER-DESVIOS-F1.7.md:9`, dono F1.8); nenhum remetente inventado |

### 8.3 Observações residuais (não bloqueantes)

- **`scene_limit` fora de §3.13.** O braço `ApplyError::Limit` de `job_terminal_error` emite
  `{"code":"scene_limit"}`, que não está na tabela de `PROTOCOLO §3.13` (os demais — `invalid_scene`,
  `stale_scene`, `asset_missing`, `internal` — estão). O caminho exige um delta bufferizado que estoure limite no
  terminal e não tem teste. Correção: usar `invalid_scene`/`internal`, ou registrar `scene_limit` no §3.13.
- **Terminal na queda não tem peer para `resync`.** É o comportamento documentado em `DV-F17-02`: o buffer é
  aplicado e, se falhar, o próximo delta do host recebe `base_revision_mismatch`. Aceitável na F1.7; a F1.11 pode
  mandar o resync no reconnect.
- **Gate de workspace.** Reexecutar `fmt`/`clippy`/`test --workspace` quando F1.9 terminar; hoje o vermelho é
  integralmente de `preview/*`, `host.rs` e `examples/preview_spike.rs` (F1.9).
- **A1 (pacer)** continua dívida declarada de F1.8, não defeito de F1.7.

### 8.4 Veredito final de F1.7

| Bloqueante | Alto | Médio | Baixo | Desvio declarado |
|---:|---:|---:|---:|---|
| **0** | **0** | **0** | **1** (`scene_limit`) | **1** (`DV-F17-01`, F1.8) |

**APROVADO (F1.7).**

Todos os resíduos apontados em §7 foram fechados no código, não apenas no teste: A1-RR aborta o job na queda e na
reconexão, com prova de fio; `job.accepted` carrega `id`/`re`; `snapshot.overrides` é adotado sem sobrescrever o
host e sem readoção; L3/L4 têm prova de unidade e de fio; e o terminal com buffer inválido propaga `stale_scene`
com `resync` no `detail` em vez de `cancelled`. O pacer de settings segue como `DV-F17-01` para F1.8, sem remetente
inventado. Os quatro alvos do card estão verdes (8/13/7/17 + 1 ignorado).

A única ressalva é externa ao card: no instante desta leitura, `fmt`/`clippy`/`test --workspace` estão vermelhos por
`preview/shm.rs`/`host.rs` de **F1.9**, em edição; nenhum arquivo de F1.7 aparece nas falhas. A assinatura do gate
de fase deve reexecutar os três comandos quando F1.9 assentar. O resíduo `scene_limit` é baixo e não muda o aceite.
