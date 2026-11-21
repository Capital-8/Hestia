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

<!-- sec-f14-ok -->
