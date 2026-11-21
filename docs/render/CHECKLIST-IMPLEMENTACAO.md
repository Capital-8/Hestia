# Checklist de implementação — do gate F0 à F1 (F0.22)

**Task:** F0.22 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Papel:** lista curta e verificável do que precisa estar pronto **antes** de codar cada fase, com o documento
normativo de cada item. Não substitui os critérios de aceite das specs; é o índice operacional do gate.
**F0.38 (amarração à matriz):** cada item verificável cita o `T-V1-*` de `MATRIZ-TESTES-V1.md` (e o `G-*` quando o
caso é golden) ou diz **“sem teste”** com a justificativa. Regra mantida: **sem teste não fecha**.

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
| 13 | `budgets.json` como fonte única | `schemas/budgets.json` | BENCHMARK §5.1/§5.4 com os mesmos números | T-V1-048 (consumo); reconciliação — | ✅ F0.23 (R1 reconciliado: `uiCompositionSubmit` = 0,7 em `budgets.json`, `tests/render` e `BENCHMARK §5.4`; soma 16,7 fecha) |
| 14 | Schemas de `case.json` + fixtures | `schemas/case.schema.json`; `fixtures/` | exemplo válido | T-V1-006 · G-03 | ✅ F0.22 |
| 15 | Script de CI de contratos | `CHECKLIST §4`; `CI.md` | roda schemas + fixtures | — (L-11; F0.23) | ✅ **F0.23 (entregue; confirmado na F0.43): `CI.md` + entrada npm `check:render-contracts` existem; `node scripts/check-render-contracts.mjs --strict` → APROVADO (exit 0, 0 erro, 1 aviso isento, 6 pendentes, 7 ok, 8/8 fixtures válidos); ressalva: `cargo fmt`/`clippy` reprovam — dívida pré-existente, `CI.md §1.1`** |
| 16 | Aprovação formal do dono | `DECISOES-F0 §5` | registro no gate | — (registro no gate) | ⏳ gate F0 |

> O gate F0 **não fecha** sem os itens 7 e 16, que são do dono. O item 15 foi entregue pela F0.23
> (`CI.md` + entrada npm; `--strict` APROVADO, exit 0) — confirmado na F0.43; resta a ressalva de
> `cargo fmt`/`clippy` registrada em `CI.md §1.1` para o dono ratificar no gate.

---

## 2. F1 — serviço, protocolo e view

> **Estado em 2026-11-21:** os itens desta seção foram entregues na F1 (evidência por card em
> `ROADMAP-V1.md` e `docs/render/reviews/`). Continuam **abertos**: F1.17 (worker web), F1.18b
> (medição) e F1.19 (gate/CI). As caixas abaixo ficam como registro do plano original; não marcar
> um item sem o teste/evidência correspondente.

### 2.1 Contratos antes do código

- [ ] Fixtures de `docs/render/fixtures/` copiadas para `tests/render/contract/fixtures/`. — **Teste:** T-V1-006, T-V1-007 (validam a cópia); a cópia é pré-requisito, não teste.
- [ ] `render-protocol` (Rust) e `packages/plugin-api` (TS) decodificam o **mesmo** request. — **Teste:** T-V1-007.
- [ ] `settingsHash` BLAKE3 idêntico nos dois lados para `settings.default.json`. — **Teste:** T-V1-007, T-V1-057 (`G-02`).
- [ ] `hello`/`welcome` com `events.subscribe` e `render.preview` (C12). — **Teste:** T-V1-050 (`G-12`).
- [ ] Erros novos (`invalid_settings`, `stale_*`, `unsupported_feature`) mapeados nos dois lados. — **Teste:** T-V1-008 (`stale_*`), T-V1-009 (`invalid_settings`/`unsupported_feature`), T-V1-051 (feature não anunciada).

### 2.2 Serviço e view

- [ ] Workspace `crates/render` compila (ARQUITETURA §2). — **Teste:** — (build; não é teste de comportamento).
- [ ] `scripts/check-render-boundaries.mjs` passa. — **Teste:** — (script da F0.23; L-11).
- [ ] Sidecar sobe, handshake com token, `ready`, crash/restart. — **Teste:** T-V1-050 (handshake); crash/restart = **sem teste** (nenhum ID na matriz).
- [ ] `OpenView{kind:'render'}` + ribbon + status + `RenderSession`. — **Teste:** T-V1-037 (view/orbit); ribbon/status = **sem teste**.
- [ ] Preview 1080p ≥ 30 fps, TTF ≤ 2 s, sem UI na imagem. — **Teste:** T-V1-046 (fps), T-V1-047 (TTF), T-V1-040 (sem UI).
- [ ] Snapshot 1 M triângulos ≤ 3 s; delta aplicado em ordem. — **Teste:** T-V1-047 (snapshot), T-V1-002 (delta em ordem).
- [ ] `budgets.json` lido pelo harness (não hardcode). — **Teste:** T-V1-048.

### 2.3 Não começar na F1

- [ ] Atmosfera WGSL antes de C01/C13 fechados (agora fechados; pode começar).
- [ ] Still/encode antes de C03/C04/C10 (agora fechados; pode começar).
- [ ] Painel de settings antes de C22/C05 (agora fechados; pode começar).
- [ ] Web still sem orçamento web (A5/R04 ainda aberto).

> Nenhum item desta subseção é teste: são pré-condições de escopo. O teste de cada critério está na §2.1/§2.2 e o
> gate, na §3.

---

## 3. F2–F4 — gates locais

| Fase | Gate local (Linux) | Teste (F0.38) | Paridade (Windows) |
|---|---|---|---|
| F2 | Golden interno SSIM ≥ 0,98; determinismo 3×; orçamento; revisão do dono | T-V1-027 (SSIM ≥ 0,98), T-V1-011 (3×), T-V1-046…049 (orçamento); revisão = **sem teste** | SSIM/ΔE vs Enscape **[P]** |
| F3 | Golden ≥ 0,97; perfil/histograma vs golden; atmosfera ≤ 6 ms em `high`; revisão | T-V1-018, T-V1-019 (golden), T-V1-048 (≤ 6 ms); revisão = **sem teste** | SSIM/ΔE/EV vs Enscape **[P]** |
| F4 | Still 4K `capture` ≤ 60 s; 3× 1 hash; PNG+EXR; galeria; sem UI | T-V1-041 (≤ 60 s), T-V1-011 (3×), T-V1-031 (EXR), T-V1-040, T-V1-042 (resolução/limites), T-V1-044 (galeria) | SSIM/ΔE 4K vs Enscape **[P]** |
| F5 | Panorama/vídeo: costura, progresso, cancelamento | — (fora da v1; nasce com o contrato de F5) | Paridade de vídeo **[P]** |

- [ ] Nenhum gate local depende de arquivo do Enscape. — **Teste:** — (regra de revisão; T-V1-058…060 são [P], não gate local).
- [ ] Toda imagem de referência do Enscape está fora do git e tem SHA-256. — **Teste:** — (processo; conferido no `case.json`/script da F0.23).
- [ ] Nenhum golden é atualizado sem `CHANGELOG`. — **Teste:** — (processo; `BENCHMARK §1.5`).

---

## 4. F0.23 — check de CI (escopo; entregue na F0.23 — ver `CI.md §2`)

O contrato do script, entregue na F0.23 como `scripts/check-render-contracts.mjs` + `docs/render/CI.md` +
entrada npm `check:render-contracts` (confirmado na F0.43, `--strict` APROVADO), é:

> **Teste (F0.38):** nenhum item desta seção tem ID `T-V1-*` — é infraestrutura (L-11/F0.23). O conteúdo que ele
> valida já tem teste: T-V1-006, T-V1-007, T-V1-009 (fixtures e schemas), T-V1-048 (orçamento), T-V1-050 (flags) e
> T-V1-057 (canônico/hash). A checagem de links (item 5) é a única sem teste de comportamento.

1. Validar `docs/render/fixtures/settings.default.json`, `still.request.json`, `still.done.json`,
   `case.example.json` contra `docs/render/schemas/*.schema.json`.
2. Validar `budgets.json` contra `budgets.schema.json`.
3. Comparar os fixtures TS×Rust (decodificação e re-serialização) e falhar em divergência.
4. Verificar que `SCHEMAS §3` e `budgets.atmosphereMs1080p` não divergem de BENCHMARK §5.1.
5. Verificar links relativos de `docs/render/*.md` e paths citados.
6. Rodar no gate F0, antes da F1, e em todo PR que toque `docs/render/` ou `crates/render/`.

> **F0.43:** o que o script cobre hoje está em `CI.md §2` (7 checks, `--strict` APROVADO). A checagem de
> links (item 5) ainda não está no script, e nenhum workflow de `.github/workflows/` referencia
> `check:render-contracts` — os itens 5 e 6 seguem abertos.

---

## 5. Definição de pronto da F0.22

- [x] 10 itens do Top 10 tratados (5 com ratificação do dono).
- [x] C01–C26 rastreados em `TRACEABILITY.md`.
- [x] Nenhum link quebrado nos documentos alterados.
- [x] Nenhum código de produção alterado; nenhum commit.
- [x] `REVISAO-CONSISTENCIA.md` e docs F0.17/18/20/21 intocados.
- [x] F0.38: itens verificáveis citam `T-V1-*`/`G-*` ou “sem teste” com justificativa; nenhum ID inventado.
- [x] F0.38: contagens 60 testes / 12 goldens / 14 lacunas conferidas; órfãos nas §5–§6 da `TRACEABILITY`.
- [ ] Gate F0 aprovado pelo dono.
