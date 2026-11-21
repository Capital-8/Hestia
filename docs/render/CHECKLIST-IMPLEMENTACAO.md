# Checklist de implementação — do gate F0 à F1 (F0.22)

**Task:** F0.22 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Papel:** lista curta e verificável do que precisa estar pronto **antes** de codar cada fase, com o documento
normativo de cada item. Não substitui os critérios de aceite das specs; é o índice operacional do gate.

Legenda: **[F0]** gate F0 · **[F1]** … · **[P]** paridade (Windows, pós-F4).

---

## 1. Gate F0 — bloqueadores

| # | Item | Fonte normativa | Verificação | Teste (F0.38) | Estado |
|---:|---|---|---|---|---|
| 1 | Hierarquia de specs declarada (atmosfera/presets/cor/codec) | `SCHEMAS §0`; notas de topo | grep “NORMATIVO/HISTÓRICO” nas specs | — (grep/revisão; C01/C23) | ✅ F0.22 |
| 2 | Request/response de job congelados | `SCHEMAS §2`; `schemas/job-*.json` | fixtures decodificam em TS e Rust | T-V1-006, T-V1-007 · G-02, G-03 | ✅ F0.22 (teste na F1) |
| 3 | `RenderSettings` canônico | `SCHEMAS §1`; `fixtures/settings.default.json` | schema válido; `settingsHash` estável | T-V1-007, T-V1-009 · G-02 | ✅ F0.22 |
| 4 | Taxonomia de qualidade (5 valores) | `SCHEMAS §3` | UI/PROTOCOLO/FLUXO/BENCHMARK usam os mesmos nomes | T-V1-006, T-V1-026, T-V1-050 · G-12 | ⏳ F0.28 (diff aplicado; conferir no gate) |
| 5 | Presets reconciliados (4 cascatas, PCSS, GI off, FXAA v2) | `SCHEMAS §3.2`; F0.16 §7 | tabela única | T-V1-026 | ✅ F0.22 |
| 6 | Gate local × paridade | `BENCHMARK §4.3.1/§4.3.2`; `VALIDACAO` | [O]/[P] separados | — (revisão); T-V1-058…060 [P] | ⏳ F0.28 (diff aplicado; conferir no gate) |
| 7 | Escopo terreno/vegetação/água | `DECISOES-F0 D-ESCOPO-TERRENO` | PLANO/CONTRATO/VALIDACAO iguais | T-V1-038, T-V1-039 · G-10 | ⏳ ratificação do dono |
| 8 | Protocolo de benchmark válido | `BENCHMARK §3.1`; `SCHEMAS §6` | validador 1.2 aceita o exemplo | T-V1-006 · G-03 | ✅ F0.28 |
| 9 | Cor/GBuffer decididos | `SPEC-COLOR-MANAGEMENT §7`; `CONTRATO §2.4` | um caminho só | T-V1-024, T-V1-029, T-V1-031, T-V1-032 · G-06, G-07 | ✅ F0.22 |
| 10 | Determinismo do still | `SCHEMAS §4` | 3× → 1 hash | T-V1-011, T-V1-012, T-V1-013 | ✅ F0.22 (teste na F4) |
| 11 | Backlog de decisões consolidado | `DECISOES-F0.md` | nenhuma decisão de gate sem dono | — (revisão do backlog) | ✅ F0.22 |
| 12 | Governança criada | `TRACEABILITY/DESVIOS/CHECKLIST` | links válidos | — (links/IDs; L-11) | ✅ F0.22 |
| 13 | `budgets.json` como fonte única | `schemas/budgets.json` | BENCHMARK §5.1/§5.4 com os mesmos números | T-V1-048 (consumo); reconciliação — | ⏳ F0.28/F0.23 (reconciliar `uiCompositionSubmit`) |
| 14 | Schemas de `case.json` + fixtures | `schemas/case.schema.json`; `fixtures/` | exemplo válido | T-V1-006 · G-03 | ✅ F0.22 |
| 15 | Script de CI de contratos | `CHECKLIST §4`; `CI.md` | roda schemas + fixtures | — (L-11; F0.23) | ⏳ **F0.23 (entregue parcial: script + fixtures; falta `CI.md`/npm)** |
| 16 | Aprovação formal do dono | `DECISOES-F0 §5` | registro no gate | — (registro no gate) | ⏳ gate F0 |

> O gate F0 **não fecha** com os itens 7, 15 e 16 pendentes. O item 15 é a F0.23; o 7 e o 16 são do dono.

---

## 2. F1 — serviço, protocolo e view

### 2.1 Contratos antes do código

- [ ] Fixtures de `docs/render/fixtures/` copiadas para `tests/render/contract/fixtures/`.
- [ ] `render-protocol` (Rust) e `packages/plugin-api` (TS) decodificam o **mesmo** request.
- [ ] `settingsHash` BLAKE3 idêntico nos dois lados para `settings.default.json`.
- [ ] `hello`/`welcome` com `events.subscribe` e `render.preview` (C12).
- [ ] Erros novos (`invalid_settings`, `stale_*`, `unsupported_feature`) mapeados nos dois lados.

### 2.2 Serviço e view

- [ ] Workspace `crates/render` compila (ARQUITETURA §2).
- [ ] `scripts/check-render-boundaries.mjs` passa.
- [ ] Sidecar sobe, handshake com token, `ready`, crash/restart.
- [ ] `OpenView{kind:'render'}` + ribbon + status + `RenderSession`.
- [ ] Preview 1080p ≥ 30 fps, TTF ≤ 2 s, sem UI na imagem.
- [ ] Snapshot 1 M triângulos ≤ 3 s; delta aplicado em ordem.
- [ ] `budgets.json` lido pelo harness (não hardcode).

### 2.3 Não começar na F1

- [ ] Atmosfera WGSL antes de C01/C13 fechados (agora fechados; pode começar).
- [ ] Still/encode antes de C03/C04/C10 (agora fechados; pode começar).
- [ ] Painel de settings antes de C22/C05 (agora fechados; pode começar).
- [ ] Web still sem orçamento web (A5/R04 ainda aberto).

---

## 3. F2–F4 — gates locais

| Fase | Gate local (Linux) | Paridade (Windows) |
|---|---|---|
| F2 | Golden interno SSIM ≥ 0,98; determinismo 3×; orçamento; revisão do dono | SSIM/ΔE vs Enscape **[P]** |
| F3 | Golden ≥ 0,97; perfil/histograma vs golden; atmosfera ≤ 6 ms em `high`; revisão | SSIM/ΔE/EV vs Enscape **[P]** |
| F4 | Still 4K `capture` ≤ 60 s; 3× 1 hash; PNG+EXR; galeria; sem UI | SSIM/ΔE 4K vs Enscape **[P]** |
| F5 | Panorama/vídeo: costura, progresso, cancelamento | Paridade de vídeo **[P]** |

- [ ] Nenhum gate local depende de arquivo do Enscape.
- [ ] Toda imagem de referência do Enscape está fora do git e tem SHA-256.
- [ ] Nenhum golden é atualizado sem `CHANGELOG`.

---

## 4. F0.23 — check de CI (escopo, não implementado aqui)

O script fica para a F0.23, mas o contrato dele é:

1. Validar `docs/render/fixtures/settings.default.json`, `still.request.json`, `still.done.json`,
   `case.example.json` contra `docs/render/schemas/*.schema.json`.
2. Validar `budgets.json` contra `budgets.schema.json`.
3. Comparar os fixtures TS×Rust (decodificação e re-serialização) e falhar em divergência.
4. Verificar que `SCHEMAS §3` e `budgets.atmosphereMs1080p` não divergem de BENCHMARK §5.1.
5. Verificar links relativos de `docs/render/*.md` e paths citados.
6. Rodar no gate F0, antes da F1, e em todo PR que toque `docs/render/` ou `crates/render/`.

---

## 5. Definição de pronto da F0.22

- [x] 10 itens do Top 10 tratados (5 com ratificação do dono).
- [x] C01–C26 rastreados em `TRACEABILITY.md`.
- [x] Nenhum link quebrado nos documentos alterados.
- [x] Nenhum código de produção alterado; nenhum commit.
- [x] `REVISAO-CONSISTENCIA.md` e docs F0.17/18/20/21 intocados.
- [ ] Gate F0 aprovado pelo dono.
