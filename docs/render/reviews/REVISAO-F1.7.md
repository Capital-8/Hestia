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
- **Re-revisão 2026-11-21 (12:49–12:56):** correções de B1/A1/M1/M2/M3 e dos baixos conferidas **no código e nos
  testes** (não no relatório do autor). Gates finais: `fmt` 0, `clippy -D warnings` 0, `cargo test --workspace`
  **247 verdes / 0 falhas / 2 ignorados**. Veredito final: **COM RESSALVAS** — §7 (o §6 fica como registro da
  revisão original).
- **Concorrência:** outros cards editaram o workspace durante esta revisão. `state.rs` foi reescrito às 12:23–12:24
  (F1.4), `render-protocol` às 12:25–12:26 (F1.3) e `auth.rs`/`hello.rs` por volta das 12:27 (F1.6). Os arquivos de
  F1.7 mudaram **duas** vezes: `dispatch.rs`/`session.rs` à 12:13/12:16 (estado do snapshot A) e de novo à
  12:26:38/12:27:11 (id do `scene.resync`, avisos de cena e integração F1.4). As cinco funções de F1.7 foram
  relidas depois dessa segunda edição; os achados abaixo valem para o texto de 12:32. Onde a linha exata pode ter
  deslocado, cito também o nome da função.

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
