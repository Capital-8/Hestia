# Auditoria do gate F1.19 — CI, contratos, fronteiras, remoção do protótipo

**Task:** auditoria (leitura) · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Baseline:** `8113d2a0` / `03b67102` / `e066aa0d` / `ca55cdf8` (HEAD)
**Escopo:** só leitura/grep + 2 scripts de verificação leves (`check-render-contracts`, `check-units`).
Nenhum build, teste pesado, benchmark ou edição de código.

---

## Veredito

**F1.19 NÃO PRONTA.** O card está **parcialmente entregue**: contratos `--strict` verdes (0 erro / 1 isento /
0 pendente / 8 ok) e fronteiras conformes no código, mas **o wiring de CI não existe**, `npm run lint` está
**vermelho**, o protótipo **não pode ser removido** (a integração Rust ainda aponta para ele) e a isenção
`LiveRenderOverlay` continua no script. A F1.18b (medição/baselines) e a fumaça manual seguem abertas e
bloqueiam o **gate F1 (E4)**, não só este card.

---

## Tabela de verificação

| Item | Estado | Evidência (`arquivo:linha`) | Ação necessária |
|---|---|---|---|
| **1. Protótipo no caminho de produção** | **fora do caminho** (código morto); ainda no repo | `apps/web/src/ui/render/LiveRenderOverlay.tsx:11,47,52` · `apps/web/src/editor/renderLive.ts` (importado só por `LiveRenderOverlay.tsx:11`) · nenhum import do overlay em `apps/web/src` (grep) · ribbon usa só o **id** `renderLive` → `activateView({kind:'render'})`: `ui/ribbon/model.ts:22`, `actions.ts:425`, `tabsMain.ts:92` | Remover os 2 arquivos + limpar o id se virar órfão (PLANO-F1:216, R12 `PLANO-F1:1021`) |
| **1b. Entra no gate** | **sim, 2 vezes** | isenção `SCENE_SOURCE_ALLOW`: `scripts/check-render-contracts.mjs:106-112` (usa `:138`) · reprova `npm run lint` (executado: `check-units` → **exit 1**, `LiveRenderOverlay.tsx: 1 ocorrência base 0`) · `CI.md:59,124` | Remover isenção junto com o arquivo (R12) |
| **2a. `render-protocol` sem wgpu/UI** | **conforme** | `crates/render/render-protocol/Cargo.toml:9-12` (só `render-core`+serde) · `render-protocol/src/lib.rs:4` (só citação em doc) | — |
| **2b. `render-core` sem wgpu** | **conforme** | `crates/render/render-core/Cargo.toml:9-16` (blake3/sha2/serde) · `render-core/src/camera.rs:192` só em doc | — |
| **2c. `render-service` sem React/IndexedDB** | **conforme** | grep `react|React|indexedDB` em `crates/render/**` → vazio; idem em `apps/web/src/render/**` · `render-service/Cargo.toml:33-47` (rede só em feature `native`) | — |
| **2d. Regras verificadas por script** | **script existe, roda 8/8**, mas **fora do CI/npm** | `scripts/check-render-boundaries.mjs:1-20` · sem entrada em `package.json` (grep) · sem menção em `.github/workflows/ci.yml` (grep → vazio) · dono: `PLANO-F1:230` "F1.19 (só wiring)" | Adicionar script npm + step no workflow |
| **3. `--strict` documentado como gate?** | **sim** | `CI.md:25` (passo 8), `CI.md:146-148`, `package.json:20`, `PLANO-F1:684` | Manter |
| **3b. Cobertura hoje (7 checks)** | **7 checks; execução atual APROVADO** | `CI.md:87-95` (fonte-da-cena, protocolo-sem-pixels, ordem-de-passes, constantes, features, fixtures-e-budgets, schemas) · **executado**: `Resumo: 0 erro(s), 1 (isento 1) aviso(s), 0 pendente(s), 8 ok / APROVADO` | — |
| **3c. Lacunas dos contratos** | **abertas** | não cobre `reference/scenes/`+`shots.json` (`REVISAO-F1.18a.md:42,201`) · itens 3/4/5 do `CHECKLIST §4` não implementados (`CI.md:186-195`, `CHECKLIST-IMPLEMENTACAO.md:104-106`) · **nenhum workflow** referencia o check (`CHECKLIST:105-106`) | Estender o script (F1.19) |
| **3d. Divergência `src/render` × `src/ui/render`** | **parcialmente resolvida** | ambos já varridos: `check-render-contracts.mjs:98-99`; decisão do coordenador ainda não registrada (`PLANO-F1:1093`) | Registrar decisão |
| **4. F1.18b — cena pesada** | **ok** | `tests/render/reference/scenes/REF-praca-heavy.json` (23.804 tri) · S1–S8 em `reference/shots.json` | — |
| **4b. F1.18b — medição real** | **falta** | `harness.mjs:379` (`dryRun:true`), `:383-389` gpu/driver/rustc **null**, `:419-420` mediana/p95 **null**, `:423` "PENDENTE (dry-run)" · `REVISAO-F1.18a.md:45` `--measure` → **exit 2** | Rodar medição 5 warm-up + 10 runs |
| **4c. F1.18b — baselines** | **falta** | `tests/render/benchmark/baselines/` **não existe** (find vazio); `cases-perf.json` **não existe** · pendência declarada `harness.mjs:430` | Criar `baselines/<gpu>/` |
| **4d. F1.18b — harness no navegador** | **falta** | `tests/e2e/perf-browser.mjs:27` só aceita `--save` (sem `--view/--case/--out`) · pendência `harness.mjs:431` · `package.json:37` sem args · PLANO-F1:671-673 "script npm é F1.19" | Estender + criar script |
| **4e. Onde gravar** | **§5.5 do BENCHMARK** | `docs/render/BENCHMARK.md:417-429` (registro obrigatório: gpu/driver/os/rustc/gitRev/preset/resolution/runs/warmup/medianFps/p95FrameMs/vramPeakMb) + anexos `PLANO-F1:946-948` em `tests/render/out/benchmark/` + gate `BENCHMARK.md:560-564` (§9 F1) e `§5.1` (`:351-366`). **Não existe § de "resultados"** — §5.5 é o formato | Colar §5.5 + JSONs; atualizar status da §5.1 |
| **5. F1.17 (web)** | **não entregue; não bloqueia desktop** | `apps/web/src/render/worker/` e `webgpu/` **não existem** (`ls` erro) · sem feature flag: presença de worker = `temWorkerWeb` `sessaoView.ts:92,118,159-162` → `worker_webgpu_ausente` · `DESVIOS.md:73` (DV-73) · `ROADMAP-V1.md:99` "não bloqueia desktop" · `PLANO-F1:744` | Declarar como pendência de F2/web; mantém DV-61/DV-73 |
| **6. Desvios que bloqueiam o gate** | **5 abertos** | `DV-68` "revisar no gate F1" (`DESVIOS.md:68`) · `DV-69` até F1.14 (`:69`) · `DV-70`/`DV-71` F1.14 → SHM ainda em fallback `ws` (`:70-71`; `TESTE-MANUAL-F1.md:174`) · `DV-60`/`DV-62` F1.14 (`:60,62`) · `DV-61`/`DV-73` F1.17 (`:61,73`) | Ratificar/revisar no gate; F1.17 sai do caminho desktop |
| **6b. Desvios que NÃO bloqueiam** | — | `DV-01…07`, `DV-10…22`, `DV-30…45`, `DV-50…59`, `DV-65…67`, `DV-74/75` — fase v1/v2/F2–F6 declarada | — |
| **6c. Forma do `DESVIOS.md`** | **defeito** | linhas `DV-74`/`DV-75` (`DESVIOS.md:114-115`) estão **fora da tabela**, após o parágrafo `§5` (`:113`) | Recolocar na tabela §2.1 |
| **7. `ESTADO-ATUAL.md`** | **defasado** | `:5` "Gate F0 não aprovado · **F1 não iniciada**" (falso) · `:95-97` "mudanças **não commitadas** do protótipo" (está commitado) · não menciona prévia desktop funcionando (`ca55cdf8`) | Reescrever §1/§3/§6 |
| **7b. `ROADMAP-V1.md`** | **defasado** | tabela `:14-16` E1 🔄 / E2 ⏳ / E3 ⏳ (entregues) · `:185` "F1.18a concluída" antes do parecer (`REVISAO-F1.18a.md:197-199`) · E4 `:16` ⏳ (correto) | Atualizar E1–E3 ✅, E4 🔄 |
| **7c. `TESTE-MANUAL-F1.md`** | **coerente, sem relato** | `:33-40` Caminho A bloqueado · `:168,174` web bloqueado / backend `ws` · grep "Teste manual view Render" → **só o próprio roteiro** (nenhum relato preenchido em `reviews/`) | Preencher §7 após fumaça desktop |
| **7d. `CI.md`** | **defasado (F1.19 deve atualizar)** | `:18-20,148-150` comandos apontam só `crates/hestia-renderer` · `:32-33` "quando existir `crates/render` (F1)" — **já existe** · `:35` passos 1–3 e 8 fora do workflow (ainda verdade) · `:59` lista 1 arquivo reprovando lint — hoje são **3** | §1.1/§2 com o estado real, pós-F0.23 |
| **7e. `CHECKLIST-IMPLEMENTACAO.md`** | **defasado** | `:44-58` todos os itens F1 ainda `[ ]` · `:62-65` "pode começar" · `:119` gate F0 pendente | Marcar estado real |
| **8. Comandos do gate** | **definidos em 13 itens** | `PLANO-F1:930-941` (ordem `10 → 1–9 → 11–13`, falha curta) + `PLANO-EXECUCAO.md:95` | — |
| **8b. Status executável** | **parcial** | ✅ 10 `--strict` (executado, exit 0) · ✅ 5 fronteiras (roda manual) · ❌ 7 `lint` (**exit 1**: `LiveRenderOverlay.tsx`, `ui/render/RenderHud.tsx`, `ui/render/panel/limits.ts`, base 0) · ⚠ 6/8/9 `typecheck/vitest/build` não rodados aqui (memória; `CI.md:45-47` exige `NODE_OPTIONS`) · ❌ 11 `perf:browser --view render` **não existe** · ❌ 12 `test:perf` sem caso `render-preview` (`vitest.perf.config.ts:7` só `packages|apps`) · ❌ 13 `tests/e2e/orbit-fly.mjs` **não existe** · ❌ 1–4 `cargo fmt/clippy/test` + `wasm32 check` não no CI (`PLANO-F1:934-938`) | Ver lista abaixo |
| **8c. Remoção do protótipo** | **bloqueada** | `tests/integration/rustRenderer.integ.ts:26-27` → binário em **`crates/hestia-renderer/target/debug`** (nem existe) · `vitest.integration.config.ts:10` · exigência: `ARQUITETURA-RUST.md:176` (#5) e `PLANO-F1:686-687` "só depois que os mesmos testes de integração passarem no serviço novo" | Migrar a integração para `crates/render` antes de apagar |
| **8d. Relatório de conformidade** | **falta** | aceite do card `PLANO-F1:690-691` | Anexar ao gate |

---

## Priorização — o que executar

### Bloqueia o gate F1.19 (o card)

1. **Deixar `npm run lint` verde** — 3 ocorrências de formatação solta: `apps/web/src/ui/render/LiveRenderOverlay.tsx`,
   `apps/web/src/ui/render/RenderHud.tsx`, `apps/web/src/ui/render/panel/limits.ts` (executado: `check-units` exit 1).
2. **Migrar `tests/integration/rustRenderer.integ.ts:26-27`** para o binário de `crates/render` e provar
   `npm run test:rust-processo` verde → **só então** remover `crates/hestia-renderer/**` (é a pré-condição do aceite).
3. **Wiring de CI**: job em `.github/workflows/ci.yml` com `cargo fmt/clippy/test --manifest-path crates/render/Cargo.toml`,
   o `wasm32 check` (`PLANO-F1:938`), `node scripts/check-render-boundaries.mjs` (adicionar em `package.json`),
   `npm run check:render-contracts` + `typecheck/lint/test/build`.
4. **Estender `check-render-contracts`**: varrer `tests/render/reference/{scenes,shots.json}` (`REVISAO-F1.18a.md:201`)
   e **remover** a isenção `SCENE_SOURCE_ALLOW` (`check-render-contracts.mjs:106-112`) junto com o overlay (R12).
5. **Atualizar `docs/render/CI.md` §1.1/§2** com os comandos do `crates/render` e o estado real do lint (3 arquivos).
6. **Relatório de conformidade da F1** anexado ao gate (`PLANO-F1:691`).

### Bloqueia o gate F1 / E4 (não só este card)

7. **F1.18b**: medição real (`harness.mjs --measure`, hoje exit 2), registro `BENCHMARK §5.5` completo
   (gpu/driver/rustc/gitRev/mediana/p95), JSONs em `tests/render/out/benchmark/`, `tests/render/benchmark/baselines/<gpu>/`
   e `cases-perf.json`, extensão de `tests/e2e/perf-browser.mjs` (`--view/--case/--out`) + script npm.
8. **Fumaça manual desktop** preenchida em `TESTE-MANUAL-F1.md §7` + demo de 12 passos (`PLANO-F1:925-928`);
   nenhum relato existe hoje em `docs/render/reviews/`.
9. **Comandos 11–13 da suíte** (F1 §6.2): `perf-browser --view render`, caso `render-preview` em `test:perf`,
   `tests/e2e/orbit-fly.mjs` — os três **não existem**.
10. **Documentação**: `ESTADO-ATUAL.md:5,95`, `ROADMAP-V1.md:14-16`, `CHECKLIST-IMPLEMENTACAO.md:44-58`,
    `DESVIOS.md:114-115` (DV-74/75 fora da tabela), `DV-68` revisado no gate.

### Pode ir para F2 (não bloqueia)

11. **F1.17** worker WASM/WebGPU (web); mantém `DV-61`/`DV-73` declarados — não bloqueia o desktop.
12. **SHM**: ponte Tauri (`DV-70`/`DV-71`) e macOS (`DV-69`); zero-copy pós-gate (`DV-68`).
13. **Ressalvas baixas R1–R5 da F1.18a** (`REVISAO-F1.18a.md:264-286`).
14. **Itens 3/4/5 do `CHECKLIST §4`** (TS×Rust por decodificação, tabelas markdown, links) — dependem de F2/decisão.

---

## Riscos e incertezas

- **Não executei** `cargo fmt/clippy/test`, `typecheck`, `vitest` nem `build` (memória/concorrencia). `CI.md §1.1`
  registra fmt/clippy reprovando no **protótipo antigo**; `PLANO-EXECUCAO.md:22` manda corrigir os dois **antes**
  do primeiro commit da F1 — status do `crates/render` desconhecido aqui.
- `check-render-boundaries.mjs` **não foi executado** (usa `cargo metadata`); última evidência é
  `REVISAO-F1.13`/`CORRECOES-F1.10:48` → 8/8. Pode estar desatualizado.
- O `--strict` está verde **hoje**; ao remover a isenção do overlay, o check 1 volta a cobrar `toBlob` — se sobrar
  qualquer outro `toDataURL/toBlob/drawImage` em `crates/render` ou `apps/web/src/render`, o gate reprova.
- Divergência `apps/web/src/render` × `apps/web/src/ui/render` está **varrida nos dois caminhos**, mas a decisão
  normativa do coordenador (`PLANO-F1:1093`) não foi registrada — pode reabrir o check.
- "Pipeline verde em runner limpo" (aceite) **não foi provado**: `.github/workflows/ci.yml` não tem nenhum passo
  do renderizador (grep `render` → vazio).
