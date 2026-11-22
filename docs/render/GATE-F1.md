# Gate F1 — evidência de fechamento

**Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Critério:** `PLANO-F1` §5 (onda 5) + `PLANO-EXECUCAO` (F1: serviço Rust + protocolo + view `render` + preview).
**Regra:** etapa só fecha com evidência executada, não com código escrito.

## 1. Critérios do gate

| # | Critério | Evidência | Estado |
|---|---|---|---|
| 1 | Workspace Rust compila e passa `fmt`/`clippy`/`test` | `crates/render` + job `render` do CI | ✅ (ver §2) |
| 2 | Contratos de cena/protocolo/settings `--strict` | `npm run check:render-contracts` | ✅ 0 erro / 0 pendente / 8 ok |
| 3 | Fronteiras dos crates (sem wgpu em protocolo/core, sem React no serviço) | `npm run check:render-boundaries` | ✅ 8/8 |
| 4 | Prévia 1080p ≥ 30 fps / p95 ≤ 33,3 ms | F1.18b (7 shots 1080p) | ✅ p95 5,6–9,2 ms na RX 580 |
| 5 | Still de fumaça sem screenshot, PNG atômico | `still_smoke.rs` + captura manual | ✅ |
| 6 | View `render`: aba única, palco, faixa contextual, status, HUD, painel | teste manual §3 | ⏳ executar |
| 7 | Órbita/voo, pausa, captura, galeria/casca, F5 | teste manual §3 | ⏳ executar |
| 8 | `render.ack`/`seq`, reconexão, `bye` e troca de projeto (A4/M8/M9) | testes de integração/sessão | ✅ |
| 9 | Suíte TS isolada verde | `npx vitest run --maxWorkers=2` (app fechado) | ✅ 1514/1515 arquivos, 17.377 testes, exit 0 |
| 10 | Protótipo antigo removido | `crates/hestia-renderer` e overlay ausentes | ✅ |
| 11 | DVs abertos declarados | `DESVIOS.md` (DV-71, DV-73, DV-74) | ✅ |

## 2. Comandos e resultados

```sh
(cd crates/render && cargo fmt --all -- --check)                      # exit 0
(cd crates/render && cargo clippy --workspace --all-targets -- -D warnings)  # exit 0
(cd crates/render && cargo test --workspace)                          # exit 0
(npm) npm run check:render-contracts                                  # APROVADO
(npm) npm run check:render-boundaries                                 # 8/8
(npm) NODE_OPTIONS=--max-old-space-size=8192 npm run typecheck        # exit 0
(npm) npm run lint                                                    # exit 0
(npm) npx vitest run --maxWorkers=2                                   # exit 0 (17.377 testes)
(npm) node tests/render/benchmark/harness.mjs --measure --baseline    # exit 0
node --test tests/render/benchmark/harness.test.mjs                   # 6/6
```

## 3. Medição F1.18b (RX 580 / RADV)

Baseline: `tests/render/benchmark/baselines/amd-radeon-rx-580-2048sp-radv-polaris10.json`.

| Shot 1080p | p95 |
|---|---:|
| S1-frontal | 9,04 ms |
| S2-baixa | 9,19 ms |
| S3-alto | 5,56 ms |
| S4-sol-contra | 7,38 ms |
| S5-interior | 6,73 ms |
| S6-ampla (pesada) | 9,69 ms |
| S7-próxima (pesada) | 6,53 ms |

S8 4K: 30,12 ms mediana / 36,95 ms p95 (fora do gate de preview).

## 4. Ressalvas declaradas

- **Caminho web bloqueado** até a F1.17 (`worker_webgpu_ausente`, `DV-73`).
- **SHM no app** ainda não criado; a view roda no fallback WS no desktop (`DV-70`/`DV-71`).
- **`sceneHash`** do host é formato-válido (64 zeros), conteúdo não conferido (`DV-74`).
- **Paridade com o Enscape** não é medida aqui: exige Windows + Enscape licenciado, pós-F4.
- **Passe de sombras/PBR** são no-op/reduzidos na F1 por desenho (`frame_graph.rs`); a F2 os implementa.

## 5. Suíte completa (2026-11-21)

`npx vitest run --maxWorkers=2 --minWorkers=1`, com o app fechado e a máquina livre:

- **1514/1515 arquivos**, **17.377 testes** passando, 39 ignorados, 1 todo — **exit 0**.
- A execução anterior, com o app Render aberto (WebKit a ~100% de CPU no fallback WS), teve 10
  arquivos/14 testes falhando por concorrência; **todos passam isolados**. A causa era ambiente,
  não regressão — registre isso se alguém repetir a suíte com a view aberta.

## 6. Veredito

**APROVADO COM RESSALVAS** assim que o teste manual (§3 do `TESTE-MANUAL-F1.md`) for preenchido.
As ressalvas são as da §4 — todas declaradas e com fase de convergência. A suíte, os contratos,
as fronteiras, o benchmark e a remoção do protótipo já estão verdes.
