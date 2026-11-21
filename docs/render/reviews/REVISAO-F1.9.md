# Revisão independente — F1.9 (canal de prévia desktop: spike `shm` × `ws`)

**Revisor:** independente (subagente) · **Data:** 2026-11-21
**Repo:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia` · branch `feat/render-enscape-like`
**Objeto:** `crates/render/render-service/src/preview/{mod,header,shm,ws}.rs`,
`examples/preview_spike.rs`, `tests/preview_channel.rs`, `apps/web/src/render/preview/{channel,channel.test}.ts`,
hook `aoBinario` em `apps/web/src/render/transport.ts` e o relatório `reviews/F1.9-RELATORIO-PREVIA.md`.
**Contra:** `PLANO-F1` card F1.9; `DECISOES-TECNICAS-F1 §3` (F1-S1…S8); `PROTOCOLO §2.1`; `ARQUITETURA-RUST
§3.8/§4.5` (§3.8 é o dono do canal; §4.5 é o orçamento web de F1.17, conferido só para garantir que o shm não
vaza para o worker); `BENCHMARK §5.3/§5.5`.

**Veredito original (pré-correções): COM RESSALVAS.** Nenhum defeito **bloqueante** (a decisão A×C não inverte
com as correções apontadas), mas o número que fecha F1-S2 estava agregado de forma errada (ALTO-1) e o fallback
anunciado não cobria nome ausente/inválido (ALTO-2). Estado atual na seção seguinte.

---

## Verificação final 2026-11-21 (pós-correções)

**Escopo:** releitura dos arquivos corrigidos no commit `87b57af5a698` (lido de `.git/HEAD`, sem `git` no
`PATH`), dos JSONs de 15:31 e do relatório `F1.9-RELATORIO-PREVIA.md`; reexecução dos gates. **Veredito final de
F1.9: COM RESSALVAS** — o **gate de transporte (F1-S2) está aprovado e o SHM é mantido sob a interpretação de CPU registrada**, mas restam ressalvas
de **registro/governança** e uma **precondição de ordem para F1.14**; nenhuma delas é defeito de código do canal.

| Item | Estado final | Prova |
|---|---|---|
| **ALTO-1** (agregação do WS) | **Fechado** | `src/preview_spike.rs:194/205` (shm) e `:281/326` (ws) só amostram em `run >= warmup`; `frames_medidos = runs × frames` (`:219/334`); `throughput_mb_s` = `(frames − runs) × bytes / wall` (`:248`). JSONs: `frames: 1200`, `framesMeasured: 1200`, `latencySamples: 1200/1200` nos JSONs (1198 no shm da reexecução), MB/s **496,3/497,6** ≤ teto **497,7**, p95 **5,31/17,39 ms** (razão **0,305**). A fórmula está correta: 119 intervalos de pacer por run; sem o efeito de borda de 1,5×. |
| **ALTO-2** (fallback anunciado) | **Fechado** | `plan` → `plan_com` (`mod.rs:133/140`); nome inválido/ausente em `Auto\|Shm` ⇒ `Ws` + `fallback = ("shm_invalid", "bad_name"\|"missing_name")` (`:188-205`); `Sink::init` grava em `stats.preview_fallback` (`:393-406`); `headless`/`HESTIA_PREVIEW=none` seguem `none` (`:141-160`). Testes `plan → Sink::init → publish`: `mod.rs:583-596` e `tests/preview_channel.rs:93-123`. |
| **MÉDIO-1** (dono do `unlink`) | **Fechado com ressalva** | Dono = escritor, coberto por `DV-37` (`shm.rs:324-365`); docs alinhados (`DECISOES §3.5 #4`, `ARQUITETURA §3.8`, `PROTOCOLO §2.1`); `attach` tardio falha por desenho (`shm.rs:818`). **Ressalva:** a precondição “o leitor anexa antes do 1º `publish`” não é imposta pelo sidecar; depende do supervisor/F1.14. As emendas normativas precisam de ratificação do dono (não há DV para a mudança de dono). |
| **MÉDIO-2** (Windows) | **Fechado no Windows; residual macOS** | `plan_com(..., shm_suportado=false)` ⇒ `Ws`, sem bloco `shm` (`mod.rs:140-186`; teste `:574`). Porém `plan` usa `cfg!(unix)` (`:134`): em macOS (unix, sem `/dev/shm`) o `hello` ainda anuncia `shm` e só cai em runtime. Correção de uma linha: `cfg!(target_os = "linux")` ou sondar `/dev/shm`. |
| **MÉDIO-3** (CPU) | **Método fechado; regra atendida na leitura de mecanismo** | JSON com `cpuCore`, `cpuPixelPathCore`, `cpuMechanismCore`, `cpuCopiesBaselineCore`, `cpuTransportUpperBoundCore`; ver decisão de CPU abaixo. |
| **MÉDIO-4** (seqlock) | **Fechado** | `begin_write_seq`/`end_write_seq` com `Release` antes do marcador par (`header.rs:329-350`) e `fence(Acquire)` no leitor (`shm.rs:520-650`); execução só x86-64 ⇒ `DV-63` (aarch64). **Defeito de registro:** há **dois `DV-63`** em `DESVIOS.md` (seqlock e cache de malha); renumerar o novo para `DV-67`. |
| **MÉDIO-5** (F1-S1) | **Parcial, como deve ser** | Soak curto desta revisão: **90,19 s**, 5.400/5.397, `tearing 0`, `torn_attempts 0`, `busy 5.974`, RSS 124.904 kB constante. VRAM/present continuam em F1.10/F1.14. |
| **MÉDIO-6** (§5.5) | **Fechado com nota** | JSON tem `medianFps`, `p95FrameMs`, `vramPeakMb` (0 = n/a), `slots:3`, `stride:7680`, `previewScale:1.0`, `gitRev{branch,commit,short,source}`. Nota: o template de `BENCHMARK §5.5` ainda tipa `gitRev` como string; o objeto do JSON é aditivo, mas convém alinhar (ou registrar a extensão). `medianFps=60` é o pacer declarado, não mediana medida. |
| **BAIXOS** | **Fechados, com um resíduo** | `0600` exato + `uid` + `O_NOFOLLOW` (Linux/Android) (`shm.rs:265/273`, `:472/479`); varredura de órfãos de pid morto no `Sink::init` (`shm.rs:379`, `mod.rs:398`; **só roda quando o sink for instanciado — F1.10**; o binário F1.9 ainda não a executa no boot); cabeçalho de 256 B documentado em `PROTOCOLO §2.1`/`ARQUITETURA §3.8`; F1-S5 cobre tamanho/magic/permissão via `Sink::open_in` (`preview_channel.rs:93-165`). Resíduo: o teste F1-S4 ainda roda só em `/tmp`, não inspeciona `/dev/shm`; `Stats::to_json` segue sem mensagem `stats` no fio e `preview_dropped` é 0 (declarados). |

### CPU — a regra `D-SHM-IPC` (§3.4) é atendida?

**Decisão: atendida na leitura de mecanismo/incremental; o SHM se mantém.** O **0,267** é o total do processo
(produtor + consumidor) e inclui as **duas cópias obrigatórias** de 8,29 MB (**0,232** core a 60 fps), que
`ARQUITETURA §6.3` atribui ao caminho de pixel e que A e C pagam igual; o orçamento de 1 core de `BENCHMARK §5.1`
já as cobre. O critério de §3.4/§3.7 é o **custo de CPU do canal** (1/4 do core), isto é, o overhead próprio do
mecanismo. Números: mecanismo **0,035**; **limite superior conservador** (total − piso de 2 cópias a quente)
**0,167 ≤ 0,250**. A reexecução sob carga confirmou: total 0,299, mecanismo 0,071, limite **0,156**. **Não é
necessário DV**; o que é obrigatório é o gate citar **0,167** (não 0,035) e registrar a leitura — o total 0,267
fica no JSON explicado. Só se o dono decidir ler o **total** é que 0,267 > 0,250 e o DV passa a ser obrigatório;
essa leitura conta as cópias duas vezes e escolheria o WS (1,154 core), o resultado que a própria regra quer
evitar.

### Gates reexecutados nesta verificação

| Comando | Exit | Resultado |
|---|---:|---|
| `cargo test -p render-service --lib` | **0** | **94 passed**; recorte `preview::*` = 31 |
| `cargo test -p render-service --test preview_channel` | **0** | 5 passed, 1 ignored |
| `HESTIA_SOAK_MS=90000 cargo test --release … -- --ignored` | **0** | 90,19 s; 5.400/5.397; `tearing 0`; `torn_attempts 0` |
| `rustfmt --check` (7 arquivos F1.9 + `host.rs`) | **0** | sem diff |
| `cargo clippy … --no-deps -- -D warnings -A clippy::clone_on_copy` | **0** | sem lint |
| `cargo check -p render-service --no-default-features --features web` | **0** | ok |
| `npx vitest run apps/web/src/render` | **0** | 15 arquivos, **176 testes** (o recorte `preview/channel` + `transport` = 29); o número cresceu por testes de outras frentes |
| `node scripts/check-render-contracts.mjs --strict` | **0** | 0 erro, 1 isento, 8 ok · **APROVADO** |
| `cargo run -p render-service --example preview_spike --release` (reexecução independente, saída em `/tmp`) | **0** | p95 9,49/14,80 ms (**razão 0,641 ≤ 0,750** sob carga), MB/s 496,2/497,6, mecanismo 0,071, limite superior 0,156; **MANTER SHM** |

A reexecução do spike com a máquina carregada mostra a variância do p95 (0,305 nos JSONs; 0,641 aqui) — passa, mas
com margem menor. O critério é de uma execução; o relatório já lista três execuções (0,168/0,381/0,305) e esta
quarta passa. Registrar as quatro, não só a melhor.

### Ressalvas finais (não bloqueiam o gate de transporte)

1. **Ratificar** as emendas a `DECISOES §3.5 #4`, `ARQUITETURA §3.8` e `PROTOCOLO §2.1` (dono do `unlink`), ou
   convertê-las em DV; e transformar “leitor anexa antes do 1º `publish`” em contrato explícito de F1.14
   (o app cria e mantém o fd, ou o sidecar só publica depois do attach).
2. **Renumerar** um dos `DV-63` (o do seqlock deve ser `DV-67`).
3. Trocar `cfg!(unix)` por `cfg!(target_os = "linux")` (ou sonda de `/dev/shm`) no `plan` para o macOS não
   anunciar `shm`.
4. **Registrar a leitura de CPU no gate** (mecanismo/incremental) e citar **0,167** como número conservador; se o
   dono decidir ler o total 0,267, abrir DV — essa leitura manda reverter para WS pela letra do §3.4.
5. Opcional: alinhar `gitRev` ao template §5.5 e inspecionar `/dev/shm` no F1-S4; ligar `Stats::to_json` quando
   F1.10 publicar.

---

## 0. Resumo do julgamento (pré-correções; estado atual na Verificação final)

| Pergunta da revisão | Resultado |
|---|---|
| p95 ≤ 0,75 × WS e CPU ≤ 0,25 core | **Passa no número** (0,117 e 0,158) — mas o p95 do WS inclui warm-ups e o MB/s do WS está inflado 1,5× (**ALTO-1**) |
| Ambiente §5.5 completo | **Não** — faltam `medianFps`, `p95FrameMs`, `vramPeakMb` e `slots/stride/previewScale`; `gitRev` indisponível (**MÉDIO-6**) |
| Frames sintéticos declarados | **Sim**, no relatório §0/§1.1 e nos JSONs (`notes`, `preset: sintético-1080p`) |
| SHM (ring 3, HSPV, stride 256, env, 0600, seqlock, latest-wins, unlink, validação, fallback/stats) | **Implementado**; ressalvas em unlink (MÉDIO-1), barreiras (MÉDIO-4) e órfão pré-1º-frame (BAIXO-2) |
| Segurança/limpeza (só `Sink::publish(Frame)`, sem `/dev/shm`, Windows, órfão) | **Só `Frame` entra** e sem `/dev/shm` cai para `ws`; Windows cai em runtime mas o `hello` ainda anuncia `shm` (**MÉDIO-2**) |
| Testes F1-S1…S8 | S2/S3/S4/S5/S7/S8 cobertos; S1 **parcial** (sem VRAM/present); S6 aberto (declarado) |
| `hello` anuncia `ws` sem bloco com `HESTIA_PREVIEW=ws` | **Sim** — teste do binário real passou |
| Sem pixel de cena/still no shm | **Sim** — única porta é `Sink::publish(&Frame)`; WS de fallback idem |

---

## 1. Evidência executada nesta revisão

Comandos rodados de `crates/render` (workspace Rust) e da raiz (TS). Saídas relevantes coladas abaixo.

| # | Comando | Exit | Resultado |
|---:|---|---:|---|
| 1 | `cargo test -p render-service --test preview_channel` | **0** | 5 passed, 1 ignored (`f1_s1_soak…`) em 0,03 s |
| 2 | `rustfmt --edition 2021 --check` nos 6 arquivos da F1.9 | **0** | sem diff |
| 3 | `cargo clippy -p render-service --lib --test preview_channel --example preview_spike --no-deps -- -D warnings -A clippy::clone_on_copy` | **0** | sem lint |
| 4 | `cargo check -p render-service --no-default-features --features web` | **0** | `preview` é `native`; worker web não muda |
| 5 | `npx vitest run apps/web/src/render` | **0** | 11 arquivos, **126 testes** (15 de `preview/channel` + 1 binário em `transport`) |
| 6 | `npx eslint apps/web/src/render/preview apps/web/src/render/transport.ts` | **0** | sem aviso |
| 7 | `node scripts/check-render-contracts.mjs --strict` | **0** | `Resumo: 0 erro(s), 1 (isento 1) aviso(s), 0 pendente(s), 8 ok` · `RESULTADO: APROVADO` |
| 8 | `cargo run -p render-service --example preview_spike --release` (`SPIKE_OUT=/tmp/opencode/spike-f19`) | **0** | reexecução completa: razão **0,159**, CPU do canal **0,161**, `ws` de novo com `frames: 1800` e 752,6 MB/s (§1.1) |
| 9 | `cargo test --release -p render-service --test preview_channel -- --ignored --nocapture` | **0** | soak real de **600,27 s**: 36.000 publicados / 35.835 recebidos, **`tearing 0`**, `busy 35.994`, RSS 122.760–124.572 kB (**1,48 %**), sem panic |
| 10 | `npx tsc -p apps/web/tsconfig.json --noEmit` | **2** | 10 erros, **nenhum** em `src/render/preview/**`; 9 são dívida antiga (`editor/*`, `main.tsx`, `plugins/*`) e 1 é `src/render/session/boot.test.ts:122` (outra frente, F1.8/F1.11). O recorte `src/render/**` do relatório não é reprodutível por tsconfig (não há tsconfig só da subpasta) |

> **Fora do escopo, registrado:** `tests/sidecar.rs` (3 falhas de `render.job.progress`, F1.11 em edição) e
> `tests/path_guard.rs` (não compila) **não** foram usados no julgamento; nenhum arquivo da F1.9 está nesses
> caminhos. `cargo fmt --check` do workspace e `clippy -D warnings` do pacote inteiro continuam reprovando por
> `frame_graph.rs`/`state.rs`, também de outra frente. O `tsc` acima confirma que a fatia `preview/*` e
> `transport.ts` estão limpos; o erro de `boot.test.ts` não é da F1.9 e não entra no veredito.

### 1.1 JSONs de benchmark — leitura crítica

`tests/render/out/benchmark/preview_shm.json` × `preview_ws.json`:

| Campo | shm | ws | Comentário |
|---|---:|---:|---|
| `frames` | 1200 | **1800** | 10 runs × 120 = 1200; 1800 = 15 runs ⇒ o WS inclui os 5 warm-ups |
| `runs` / `warmupRuns` | 10 / 5 | 10 / 5 | declarado, mas não honrado no WS |
| p50 / p95 / p99 (ms) | 3,73 / **4,69** / 5,56 | 12,64 / **40,07** / 50,54 | p95 WS sobre 1800 amostras |
| `cpuCore` | 0,247 | 1,239 | produtor+consumidor |
| `cpuTransportCore` | 0,158 | 1,150 | subtração de baseline comum aos dois (MÉDIO-3) |
| `throughputMBs` | 500,5 | **751,8** | teto físico a 60 fps = 8.294.400 B × 60 = **497,7 MB/s**; 751,8 = 1,51× |

Razão `p95(shm)/p95(ws)` = 4,687/40,071 = **0,117** (limite 0,750) e CPU do canal SHM **0,158** (limite 0,250):
a **regra de §3.4 passa**. O problema é a base amostral do WS e o MB/s — ALTO-1.

Reexecução independente (item 8, `target/release`, saída em `/tmp/opencode/spike-f19`), mesmos parâmetros:
shm `p95 5,455 ms` / CPU 0,269 / transporte 0,161 / 500,5 MB/s; ws `p95 34,225 ms` / CPU 1,149 / 752,6 MB/s;
razão **0,159**. Confirma a decisão (MANTER SHM) e **reproduz o mesmo defeito**: `frames` do ws = **1800** e
`throughputMBs` = 752,6, acima do teto físico. O p95 do ws caiu de 40,07 para 34,23 ms entre execuções (ruído),
sempre incluindo warm-ups.

---

## 2. Achados por severidade

### ALTO

**ALTO-1 — Benchmark WS agrega warm-ups e infla o MB/s (número do gate errado).**
`crates/render/render-service/examples/preview_spike.rs:288` empurra a latência para `latencias` em **todas** as
runs; só `wall` é protegido por `if run >= cfg.warmup` (`:301-303`). Em `:218` e `:315`, `mb_s` usa
`resumo.frames` (que inclui os warm-ups) dividido pelo `wall` de 10 runs. Efeitos medidos no JSON: `frames: 1800`
(15 runs) e `throughputMBs: 751,8`, impossível sob *pacing* de 60 fps (teto 497,7 MB/s). A conta denuncia a origem: 1800 frames ÷ 20 s de `wall` = 90 fps, acima do próprio *pacer*. A função `percentil` (`preview_spike.rs:88-95`) está correta (nearest-rank); o erro é a **amostra**. O relatório §1.1/§1.2
afirma “5 warm-ups descartados” e “752 MB/s efetivos” — **ambos falsos**. O SHM está correto (`1200`, 500,5 MB/s).
*Correção:* mover o `latencias.push` para dentro do `if run >= cfg.warmup`; no `mb_s`, usar a contagem de frames
efetivamente medidas (não `resumo.frames`); re-rodar com `SPIKE_OUT` e reescrever §1.2/§1.3. Não deve inverter a
decisão (excluir warm-ups tende a **baixar** o p95 do WS; a margem é 6,4×), mas o critério F1-S2 tem de citar o
número medido, não o agregado com warm-up.

**ALTO-2 — Nome de segmento ausente/inválido rebaixa para `preview: none`, não para `ws`.**
`crates/render/render-service/src/preview/mod.rs:168-181`: em `Mode::Auto | Mode::Shm`, `Some(nome inválido)` e
`None` devolvem `PreviewChannel::None`. Isso contradiz `DECISOES §3.5 #7` (“Segmento inválido = fallback WS +
`stats.preview_fallback = shm_invalid`”), `§3.5 #8` e `ARQUITETURA §3.8` (“se o shm não estiver disponível …
a prévia usa quadros binários no WebSocket”); F1-S5 exige explicitamente “cai para WS”. O fallback existe em
`Sink::open` (`mod.rs:320-352`), mas `plan` rebaixa **antes**; o host anuncia `none` e não há prévia nem aviso — é
justamente o “fallback silencioso” que o §3.5 #8 proíbe. O teste
`f1_s5_segmento_invalido_recusa_antes_do_mmap_e_cai_para_ws` (`tests/preview_channel.rs:93-116`) passa porque
chama `Sink::open` direto e **pula** `plan`; `host.rs:424` e `preview/mod.rs:501-505` fixam o comportamento errado em
teste (`nome_ruim_cai_para_none_com_motivo`). *Correção:* em `Auto|Shm`, nome ausente/ inválido ⇒
`PreviewChannel::Ws` + `refusal` (só `headless` ou `HESTIA_PREVIEW=none` continuam `none`); ajustar os testes e
adicionar um caso `plan → Sink::open → publish → ws` com nome inválido.

### MÉDIO

**MÉDIO-1 — `unlink` é feito pelo escritor no 1º frame, não pelo app (§3.5 #4), e cria corrida de attach.**
`crates/render/render-service/src/preview/shm.rs:323-327` remove o nome no primeiro `publish`; `:332-337` só cobre
o drop. `DECISOES §3.5 #4`/`ARQUITETURA §3.8` dizem que **o app** dá `unlink` após o primeiro frame (é ele que
criou e mantém o handle). No caminho DV-37 (sidecar cria quando o app não criou), o nome desaparece antes de
qualquer leitor abrir por nome — e o comando Tauri recebe uma “fonte registrada”, sem garantia de attach prévio.
Nenhum teste cobre “leitor abre depois do 1º frame”. *Correção:* app faz o `unlink` (dono do handle) ou o writer
só remove após attach/primeira leitura confirmada; teste de attach tardio.

**MÉDIO-2 — Windows: `hello` anuncia `shm`, runtime entrega `ws`.**
`preview/mod.rs:152-167` decide `shm` sem `#[cfg(unix)]`; `Sink::open` tem o ramo `#[cfg(not(unix))]` que cai em
`ws`/`unsupported` (`mod.rs:334-338`). O card exige “Windows → ws” e a UI deve ver o canal no `hello`; aqui o
`hello` mente e só o `welcome`/`stats` poderiam corrigir. *Correção:* `plan` anuncia `Ws` (ou `None` headless) em
`cfg(not(unix))`, ou só monta o bloco `shm` sob unix; teste de compilação/host em `cfg` de Windows.

**MÉDIO-3 — Decomposição de CPU do spike não compara o mesmo trabalho.**
`preview_spike.rs:369-371` grava `cpuTransportCore = cpuCore − copias` para os **dois** transportes com o mesmo
baseline (`0,089`). No shm, as duas cópias medidas custam `writeMs 1,82 + copyOutMs 1,76 = 3,58 ms/frame`
(≈0,215 core a 60 fps), não 0,089; no ws, `copyOutMs` é 0 (o consumidor só conta bytes) e o encode copia uma vez,
mas o baseline é subtraído igual. Ou seja, 0,158 (shm) e 1,150 (ws) não são o mesmo conjunto. Para o SHM a
subtração é **conservadora** (transporte real ≤ 0,158), então a decisão não muda; mas a tabela do relatório
induz a erro. *Correção:* medir o custo do canal por transporte (instrumentar/somar as cópias dentro de cada run,
sem baseline externo) e rotular o que cada número inclui.

**MÉDIO-4 — Seqlock: barreira de fechamento depois do store e leitura sem `Acquire`.**
`header.rs:327-333` faz `write_volatile(writeSeq, par)` e **depois** `fence(Release)`; o correto é a barreira
**antes** do marcador par (padrão Linux: `smp_wmb(); seq++`). Na abertura, `shm.rs:307-312` grava ímpar e então
`fence(Release)` — essa ordem está certa. O leitor (`shm.rs:492-536`) lê `writeSeq`/metadados/pixels com
`read_volatile` e **nenhum** `fence(Acquire)` depois do `seq2`. Em x86-64 (ambiente do spike) o TSO salva; em
aarch64 o marcador par pode ser observado antes dos pixels — rasgo real. O crate não restringe arquitetura.
*Correção:* `SeqCst`/`store(Release)` no marcador par precedido de `fence(Release)`, e `fence(Acquire)` no leitor
antes de usar os pixels; ou documentar “x86-64 only” e recusar outras arches.

**MÉDIO-5 — F1-S1 declarado “fechado” sem VRAM e com métrica de rasgo insensível.**
O soak desta revisão rodou de fato 600,27 s e passou (`tearing 0`, RSS 1,48 %), então a parte de canal/RSS é real.
Mas `tests/preview_channel.rs:146+` usa leitor a cada 2 ms e 8 frames em rotação; o `busy` de ~36 mil mostra
colisões, porém nenhuma virou frame perdido. Além disso, `read_into` só incrementa `tearing` após **duas** passagens
rasgadas (`shm.rs:469-489`); um rasgo recuperado no retry não aparece no contador — ou seja, `tearing == 0` não
prova ausência de leitura rasgada, só ausência de frame perdido. F1-S1 pede também VRAM ±5 % e “10 min orbitando” (present/canvas); o relatório
§3 marca **fechado** e §4.1 confirma só RSS. *Correção:* marcar F1-S1 **parcial** (VRAM/present ficam em F1.10/F1.14) e separar `tearing` (frame perdido) de
`torn_attempts` (passagem rasgada recuperada), expondo os dois; a contenção já é exercitada (`busy` ≈ 36 mil).

**MÉDIO-6 — Registro de ambiente §5.5 incompleto.**
`preview_{shm,ws}.json` não têm `medianFps`, `p95FrameMs`, `vramPeakMb`; `BENCHMARK §3.7` também pede
`slots`, `stride` e `previewScale`, ausentes. GPU/driver `n/a` e frames sintéticos estão declarados (bom). Falta
`gitRev` (ambiente sem `git` — aceitável, mas registre o commit por outro meio, ex. hash de `HEAD` lido do
`.git`). *Correção:* completar o bloco com `n/a`/valores e `slots:3`, `stride:7680`, `previewScale:1.0`, ou
declarar a isenção formalmente no relatório.

### BAIXO

- **BAIXO-1 —** `ShmWriter::attach_in`/`ShmReader::attach_in` (`shm.rs:233-270`, `:377-414`) abrem por caminho sem
  `O_NOFOLLOW` e não conferem o `uid` do arquivo (não há `libc`); a defesa é `0600` + nonce de 128 bits. O teste de modo é `mode & 0o077 != 0` (`shm.rs:243` e `:388`), então `0700` passa — exigir
  `0o600` exato fecha o contrato. `O_NOFOLLOW`/`fstat.uid` são baratos e fecham symlink/segmento alheio.
- **BAIXO-2 —** Órfão se `SIGKILL` **antes** do 1º frame no caminho DV-37: `unlink` não aconteceu e `Drop` não
  roda (`shm.rs:323-337`). F1-S4 cobre só crash depois do 1º frame, e o teste roda em `/tmp` (não inspeciona `/dev/shm`, ao contrário do
  texto do aceite). *Correção:* varredura de `hestia-render-preview-*` antigos no boot do app/sidecar e inspeção
  literal de `/dev/shm` no teste de gate.
- **BAIXO-3 —** `Stats.tearing` é fixo em 0 no serviço e `preview_dropped` não conta nada no shm
  (`mod.rs:440-462`), embora `ARQUITETURA §6.6` peça `preview_dropped` em `stats`. O contador real é o
  `ReaderStats` do leitor (Tauri). Além disso `Stats::to_json` ainda não tem chamador (não há mensagem `stats` no
  serviço); hoje `preview_fallback` é contrato de API, não campo no fio. Ligar quando F1.10 publicar.
- **BAIXO-4 —** Cabeçalho de **256 B** (`header.rs:19`) vs os campos (~40 B) descritos em `§3.8`; está travado
  nos dois lados e documentado como reserva. Sem defeito, mas convém uma nota em `PROTOCOLO §2.1`/`ARQUITETURA`
  dizendo que o slot usa 256 B.
- **BAIXO-5 —** F1-S5 não cobre o caminho `Sink::open` para tamanho/magic/permissão (só o `ShmReader` direto e o
  nome inválido). A correção de ALTO-2 deve incluir o teste ponta a ponta `plan → open → ws + shm_invalid`.
- **BAIXO-6 —** As outras três execuções citadas no relatório §1.2 (4,03/31,08; 5,94/33,96; 8,32/49,93) não têm JSON
  nem ambiente próprio, e a terceira rodou “com o soak em paralelo” — evidência contaminada. Só a última tem
  artefato. Guardar os JSONs das runs citadas (mesmo que em `out/`, fora do git) ou citar só a reproduzível.

---

## 3. O que está correto (checado linha a linha)

- **Ring/formato:** 3 slots (`header.rs:27`), `HSPV`/v1, `HEADER_BYTES=256`, `slot_offset` múltiplo de 256,
  `stride_for` = `ceil(w×4/256)×256` com 1920→7680, 1366→5632, 1000→4096 testados (`header.rs:158-160`, testes `:406-426`).
- **Nome/canal:** nome só por `HESTIA_PREVIEW_SHM` (`main.rs:65`), sem `argv`; `shm_name_valido` exige
  `hestia-render-preview-<pid>-<nonce 32 hex>`; o bloco `shm.preview {slots:3, strideAlign:256, maxWidth:1920,
  maxHeight:1080, header:"HSPV", version:1, unlinkAfterFirstFrame:true}` sai no `hello` (teste do binário e
  `host.rs:417-430`).
- **Segurança:** criação com `create_new` + `mode(0600)` + `set_permissions(0600)`; recusa `mode & 0o077 != 0`;
  valida nome → `fstat` → cabeçalho (magic/versão/format/colorSpace/geometria/stride) → tamanho → **só então**
  `mmap` (`shm.rs:176-229` criação, `:377-414` leitor); `mmap` com `PROT_READ` no leitor.
- **Leitura/entrega:** *latest-wins* por maior `frameId` (`peek_latest_slot`), cópia só com frame novo, seqlock
  antes/depois, retry uma vez e `preview_tearing` só para frame perdido (`shm.rs:423-535`); `ShmWriter::publish`
  aplica `stride` linha a linha e valida geometria/tamanho.
- **Fallback:** `WsSink` de profundidade 1, cabeçalho `HSR1`, `kind=2`, `chunkCount=1`, teto de 16 MiB, contador
  `bytes_sent` (`ws.rs:64-150`); `Sink::publish` troca para `ws` em erro de shm e grava
  `fallback=shm_invalid`+detalhe (`mod.rs:369-437`).
- **Sem pixel de cena/still no shm:** não existe API; o único produtor é `Sink::publish(&Frame)`, e `Frame` é
  prévia (geometria ≤1080p + pixels). `F1-S3` (`preview_channel.rs:39-64`) prova `ws_preview_bytes == 0` no shm.
- **TS:** `lerCabecalho`/`lerSlot` validam magic/versão/format/colorSpace/geometria/stride/tamanho;
  `writeSeq` ímpar = rasgado; `lerQuadroWs` valida `HSR1`/`kind`/`chunkIndex`/`chunkCount`/`payloadLen`; queda
  para `ws` nos três gatilhos (inválido, 2 s sem 1º frame, 3 rasgos/5 s); `transport.ts:160-167, 246-251` só
  encaminha binário cru (`binaryType="arraybuffer"`), sem tocar no caminho JSON.
- **Web/§4.5:** `cargo check -p render-service --no-default-features --features web` passa; `shm` é `cfg(unix)`, logo
  wasm32 não compila o canal e o worker não herda `Mutex`/`mmap`; `plan` só o anunciaria com env presente (inexistente
  no web). Nenhum caminho de pixel de prévia do worker depende deste módulo.
- **`hello` com `HESTIA_PREVIEW=ws`:** teste do binário real (`preview_channel.rs:252-315`) confirma
  `ready.preview == "ws"`, `hello.render.preview == "ws"` e ausência de `render.shm`.

---

## 4. F1-S — situação na revisão original (estado pós-correções na Verificação final)

| ID | Relatório | Revisão | Motivo |
|---|---|---|---|
| F1-S1 | fechado | **parcial** | soak de 600,27 s reproduzido (tearing 0, RSS 1,48 %); faltam VRAM/present e `torn_attempts` (MÉDIO-5) |
| F1-S2 | fechado | **com ressalva** | regra passa (0,117 / 0,158), mas p95 WS e MB/s errados (ALTO-1) e CPU não comparável (MÉDIO-3); re-rodar |
| F1-S3 | fechado | **fechado** | teste + inspeção do `Sink`; nenhum pixel no WS |
| F1-S4 | fechado | **fechado com nota** | crash pós-1º frame ok; órfão pré-frame fica BAIXO-2 |
| F1-S5 | fechado | **parcial** | recusa antes do `mmap` ok; fallback `ws` pelo `plan` não acontece (ALTO-2) |
| F1-S6 | aberto | **aberto** | correto declarar (F1.7/F1.10) |
| F1-S7 | fechado | **fechado** | pixels idênticos A×C no teste |
| F1-S8 | fechado | **fechado com ressalva** | 4,69 ms ≤ 8 ms declarado; mede produção→recebimento, não canvas (aceitável como spike, declarar no gate) |

Nota de escopo: o spike mede produção→recebimento de frames sintéticos, **não** `readback → presente no canvas`
como a regra de §3.4 pede. É a única medição possível antes de F1.10; declarar isso no gate e revalidar o p95 de
entrega quando houver raster/present. `T-V1-046` (transporte) e `T-V1-049` (memória do canal) ficam, como o relatório diz, dependentes de F1.10/F1.14
para fps/VRAM; o segmento fixo de 23,73 MiB + 3×256 B está correto (`header.rs:210-213`, teste em `:416-426`).

---

## 5. Ação mínima antes de aprovar F1.9

1. Corrigir ALTO-1 e re-rodar `preview_spike` (10 runs, 5 warm-ups **descartados**); anexar os JSONs.
2. Corrigir ALTO-2 (`plan` ⇒ `ws`), atualizar os testes de `plan`/host e adicionar o caso `plan → Sink::open`.
3. Decidir MÉDIO-1 (quem faz o `unlink`) antes de F1.14 registrar a fonte; teste de attach tardio.
4. Anunciar `ws` no `hello` em Windows (MÉDIO-2) ou registrar desvio explícito.
5. Completar o ambiente §5.5 e marcar F1-S1 como parcial (VRAM em F1.10).

Sem edição de código, specs ou commit nesta revisão; apenas este documento.
