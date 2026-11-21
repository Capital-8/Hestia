# Correções da revisão F1.11

**Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like` · **Sem commit**
**Base revisada:** `87b57af5a698b43cc54de4d7b62cf75b7abda1cb` · `docs/render/reviews/REVISAO-F1.11.md`
**Escopo:** B1/A1/A2/M1/M2/M3/M4/M6 corrigidos; M5 declarado em `DESVIOS.md` (`DV-65`/`DV-66`).
Teste novo por item, incluindo três testes de fio no sidecar real.

## 1. Bloqueante e altos

| Item | Correção | Evidência/teste |
|---|---|---|
| **B1** | `render.cancel` que chega depois do `done` **não** troca o terminal: o ramo de cancel usa `cancel_terminal_json`, que devolve o `done` (com `path`/`bytes`/`hash`) quando o outcome é `Done`; só sintetiza `cancelled` quando o job não concluiu. O arquivo final nunca é removido. | `session.rs::tests::done_vence_cancel_tardio_e_erro_de_buffer` (unidade) + `sidecar.rs::cancel_depois_do_done_preserva_o_png_e_e_idempotente` (fio): `done` recebido, cancel depois do done só `ack`, PNG e hash intactos |
| **A1** | `Peer.known_jobs` guarda os `jobId` admitidos na conexão. Cancel de id já terminal (ou repetido) responde **somente o `ack`**, sem `render.job.error`; `unknown_job` fica só para id que nunca existiu nesta conexão, inclusive quando outro job está ativo. | `sidecar.rs::still_job_busy_delta_bufferizado_e_cancel_pelo_fio` (2º cancel do mesmo job = `ack` sem `error`) e `cancel_depois_do_done...` (cancel após done + `job_ghost` = `unknown_job`) |
| **A2** | `poll_job` aplica `terminal_error` do buffer **apenas** se o job não terminou em `done`; com `done`, o terminal é o próprio `done` e o `scene.resync` continua sendo enviado. | `sidecar.rs::done_vence_delta_bufferizado_invalido_no_terminal`: delta com base errada bufferizado, job conclui, fio recebe `done` + `scene.resync{base_revision_mismatch}` e **nenhum** `render.job.error` |

## 2. Médios

| Item | Correção | Evidência/teste |
|---|---|---|
| **M1** | `done.stats.samples` passou a reportar o valor efetivo **1** (o grafo da F1 não acumula amostras), em vez de ecoar `output.samples`; `DV-65` registra o 1 spp e a fase que fecha. | `still_smoke.rs` (`samples == Some(1)`) |
| **M2** | `encode_png_with_alpha` declara `sRGB` com intenção perceptual no PNG (`Encoder::set_source_srgb`); o `done.icc:"sRGB2014"` deixa de prometer metadado ausente. | `render-post/src/encode_png.rs::tests::png_declara_srgb_no_chunk`; `still_smoke.rs` confere o chunk no PNG 1920×1080 |
| **M3** | Removido `OutputPolicy::from_roots_or_default`; o laço do sidecar usa `OutputPolicy::new(peer.output_roots)`. `welcome.render.outputRoots` vazio recusa **todo** `dir` com `bad_output`. `defaults()` fica só como construtor explícito de teste/headless. | `path_guard.rs::allowlist_vazia_recusa_dir_sem_fallback_tmp`; `sidecar.rs::still_sem_output_roots_e_bad_output` (welcome sem bloco `render` → `bad_output`, nenhum PNG/`.part`) |
| **M4** | `run_still` não emite mais `render.job.progress` depois de `finish_cancelled`/`finish_error`; `phase:"cancelled"/"error"` não vaza no progresso (`PROTOCOLO §3.10`). | `cancel.rs` (fases só `preparing/rendering/encoding/writing/done`); `still_smoke.rs` valida o conjunto de fases |
| **M6** | `StillError::from_gpu` classifica alocação recusada (`out of memory`/`vram`) como `out_of_memory` (retry com resolução menor); device/adapter indisponível continua `gpu_lost`. | `job/mod.rs::tests::falha_de_alocacao_vira_out_of_memory` |
| **M5** | **Desvio declarado** (`DV-66`): `cancel` ainda faz `join` na thread `control` e o frame em curso não é interrompido por tile/passe; o `.part` é removido antes do terminal. Correção real fica para F2. | `DESVIOS.md` §2.1 |

## 3. Gates executados (crates/render)

| Verificação | Resultado |
|---|---|
| `cargo test --workspace` | **exit 101** — 5 falhas **alheias** em `sidecar.rs:298` (F1.9: `hello.render.preview == "none"` × fallback `"ws"`); **16/16** testes de job do sidecar passam, incluindo os 3 novos |
| `cargo test -p render-service --lib` | exit 0 (94/94) |
| `cargo test -p render-service --test {still_smoke,cancel,path_guard}` | exit 0 (1+3+5) |
| `cargo fmt --all --check` | exit 0 |
| `cargo clippy --workspace --all-targets -- -D warnings` | exit 0 |
| `node scripts/check-render-contracts.mjs --strict` | exit 0 — `RESULTADO: APROVADO` |
| `cargo check -p render-service --no-default-features --features web --target wasm32-unknown-unknown` | exit 0 |

## 4. Nota de transparência

- `cargo fmt --all` (exigido pelo gate) normalizou whitespace que já estava pendente em
  `render-service/src/preview/{mod.rs,shm.rs}` (F1.9). Não houve mudança semântica nesses arquivos e
  nenhum outro arquivo de `preview/**`, `apps/web/**` ou `packages/**` foi tocado.
- `welcome()` e `still_request()` em `tests/sidecar.rs` agora anunciam `render.outputRoots` e usam o
  diretório temporário do processo, refletindo o contrato (M3). Os testes de F1.6/F1.7 não mudam de
  comportamento; as 5 falhas restantes são o helper `auth_handshake` da F1.9.
