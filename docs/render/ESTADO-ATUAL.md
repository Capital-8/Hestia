# Estado atual — retomada após desligamento

**Data:** 2026-11-21  
**Branch:** `feat/render-enscape-like` (a partir de `02b773a8`, release 0.2.6)  
**Gate F0:** **não aprovado ainda**. F1 **não iniciada**.

## 1. Onde paramos

O mapeamento do Enscape está completo: a F0.24 (assets/texturas/streaming) foi entregue em
`enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md` e a F0.25 reextraiu os artefatos. A consolidação
normativa (F0.22) foi entregue e criou os documentos de governança; a propagação documental (F0.28)
aplicou as correções 1–8 e 10 da `REVISAO-FINAL-F0.md` em `BENCHMARK`, `FLUXO`, `UI` e `SCHEMAS`/`PROTOCOLO`.
Depois vieram a F0.29 (`SPEC-PROJETO-RENDER`), a F0.30 (`DECISOES-TECNICAS-F1`), a F0.31
(`AUDITORIA-F0.28`), a F0.32 (`AUDITORIA-SHADERS`), a F0.33 (`MATRIZ-TESTES-V1`) e a F0.34 (correções
R2/R3/R4/R6 da auditoria). A F0.23 está **entregue**: script, fixtures, `docs/render/CI.md` e a entrada npm
`check:render-contracts` existem; `node scripts/check-render-contracts.mjs --strict` → **APROVADO** (exit 0;
0 erro, 1 aviso isento, 6 pendentes, 7 ok), com a ressalva de `cargo fmt`/`clippy` em `CI.md §1.1`. Falta o gate F0 formal.

## 2. Entregas concluídas

| Task | Arquivo | Estado |
|---|---|---|
| F0.1 Inventário | `enscape-like/INVENTARIO.md` | ✅ |
| F0.2 Cena e captura | `enscape-like/SPEC-CENA-E-CAPTURA.md` | ✅ |
| F0.3 Atmosfera v1 | `enscape-like/SPEC-ATMOSFERA.md` | histórico |
| F0.4 Fluxo/UI | `FLUXO.md`, `UI.md` | ✅ |
| F0.5 Arquitetura/protocolo | `ARQUITETURA-RUST.md`, `CONTRATO-CENA.md`, `PROTOCOLO.md` | ✅ |
| F0.6 Benchmark/validação | `BENCHMARK.md`, `VALIDACAO.md` | ✅ |
| F0.9 Codec de shaders | `enscape-like/SHADER-CODEC.md` | ✅ |
| F0.10 Atmosfera v2 | `enscape-like/SPEC-ATMOSFERA-V2.md` | ✅ normativa |
| F0.11 Complemento | `enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md` | ✅ normativa |
| F0.12 Materiais PBR | `enscape-like/SPEC-MATERIAIS-PBR.md` | ✅ |
| F0.13 GI/RT/sombras | `enscape-like/SPEC-GI-RT-SOMBRAS.md` | ✅ |
| F0.14 Pós/AA/lente | `enscape-like/SPEC-POST-AA-LENTE.md` | ✅ |
| F0.15 Terreno/vegetação/água | `enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md` | ✅ |
| F0.16 Qualidade/presets | `enscape-like/SPEC-QUALIDADE-PRESETS.md` | ✅ normativa |
| F0.17 CPU mappings/defaults | `enscape-like/SPEC-CPU-MAPPINGS.md` | ✅ |
| F0.18 Color management | `enscape-like/SPEC-COLOR-MANAGEMENT.md` | ✅ normativa |
| F0.19 Revisão de consistência | `REVISAO-CONSISTENCIA.md` | ✅ |
| F0.20 Câmera/lente/projeção | `enscape-like/SPEC-CAMERA-LENTE.md` | ✅ |
| F0.21 Iluminação artificial | `enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md` | ✅ (parecer registrado: v1 sem luzes; v1.5/v2 — `DECISOES-F0 §3.1`) |
| F0.22 Consolidação normativa | `DECISOES-F0.md`, `SCHEMAS.md`, `TRACEABILITY.md`, `DESVIOS.md`, `CHECKLIST-IMPLEMENTACAO.md`, `schemas/`, `fixtures/` | ✅ |
| F0.23 CI de contratos | `scripts/check-render-contracts.mjs`, `render-frame-graph.json`, `tests/render/*`, `docs/render/CI.md`, `package.json` (`check:render-contracts`) | ✅ **entregue** (confirmado na F0.43: `--strict` APROVADO, exit 0) — ressalva: `cargo fmt`/`clippy` reprovam (`CI.md §1.1`) |
| F0.24 Assets/texturas/streaming | `enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md` | ✅ (F0.34 registrou a entrega) |
| F0.25 Reextração de artefatos | `/run/media/dennylson/HD_1TB/enscape-artifacts/` (`MANIFEST.md`, `shaders/`, `strings/`, `solid_full.bin`); `scripts/dev/extract-enscape.py` | ✅ |
| F0.28 Propagação documental | `BENCHMARK.md`, `FLUXO.md`, `UI.md`, `SCHEMAS.md`, `PROTOCOLO.md`, `CONTRATO-CENA.md`, `TRACEABILITY.md`, `CHECKLIST-IMPLEMENTACAO.md`, `DECISOES-F0.md`, `PLANO-EXECUCAO.md` | ✅ |
| F0.29 `Project.render` | `SPEC-PROJETO-RENDER.md` | ✅ proposta (conflitos da §2.4 reclassificados na F0.34) |
| F0.30 Decisões técnicas da F1 | `DECISOES-TECNICAS-F1.md` | ✅ |
| F0.31 Auditoria da F0.28 | `AUDITORIA-F0.28.md` | ✅ |
| F0.32 Auditoria de shaders | `enscape-like/AUDITORIA-SHADERS.md` | ✅ |
| F0.33 Matriz de testes v1 | `MATRIZ-TESTES-V1.md` | ✅ proposta operacional |
| F0.34 Correções da auditoria | `SCHEMAS.md`, `enscape-like/SPEC-QUALIDADE-PRESETS.md`, `SPEC-PROJETO-RENDER.md`, `FLUXO.md`, `PLANO-EXECUCAO.md`, `ESTADO-ATUAL.md` | ✅ (R2/R3/R4/R6; R1 reconciliado e R5 fechado pela F0.23 — confirmado na F0.43) |

## 3. Pendências para o gate F0

1. **F0.23 — check de CI de contratos** (**entregue**; confirmado na F0.43):
   - `scripts/check-render-contracts.mjs` (Node puro, sem dependências novas) — **existe**;
   - `docs/render/CI.md` — **existe**; entrada `npm run check:render-contracts` — **existe**.
   - `schemas/` e `fixtures/` (F0.22) são validados: 8/8 fixtures válidos contra os schemas; a isenção
     do overlay legado está decidida e documentada em `CI.md §3`.
   - `node scripts/check-render-contracts.mjs --strict` → **APROVADO** (exit 0; 0 erro, 1 aviso isento,
     6 pendentes de artefatos planejados para F1, 7 ok).
   - Resta para o gate decidir: a ressalva de `cargo fmt`/`clippy` (dívida pré-existente, `CI.md §1.1`).
2. **F0.24 — assets/texturas/streaming** (**entregue**):
   - `enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md` — entregue; status registrado na F0.34.
   - Dono/critério: `D-ASSETS-STREAMING` em `DECISOES-F0 §3/§3.1` (RENDER; F0 spec / F4 orçamento; não bloqueia F1).
   - Baseada na reextração da F0.25 (`/run/media/dennylson/HD_1TB/enscape-artifacts/`); reprodutível por `scripts/dev/extract-enscape.py`.
3. **Gate F0:** revisar `REVISAO-FINAL-F0.md` (C01–C26) — a conferência independente está em
   `AUDITORIA-F0.28.md` (F0.31) e as correções R2/R3/R4/R6 foram aplicadas na F0.34 —, aprovar
   `DECISOES-F0.md` (inclui `D-ESCOPO-TERRENO`) e manter `PLANO-EXECUCAO.md` sincronizado.
4. **F1** só começa depois do gate. Ordem sugerida: workspace/crates Rust,
   fronteiras, envelope/auth, ciclo do sidecar, shell da view `render`,
   scaffolding de benchmark.

## 4. Decisões que o dono precisa ratificar no gate

- `D-ESCOPO-TERRENO`: v1 = terreno; grama/água = v2/F6.
- `D-ASSETS-STREAMING` (F0.24): dono RENDER; spec em F0, orçamento na F4; não bloqueia a prévia.
- Hierarquia normativa: V2 + Complemento para atmosfera; F0.16 para presets;
  F0.18 para cor; `SCHEMAS.md` para forma de dados.
- Gate local (golden + orçamento) separado do gate de paridade Enscape/Windows.

## 5. Artefatos de extração (`/tmp` → cópia durável)

- `/tmp/opencode/enscape/` — instalador extraído (`solid_full.bin`, DLLs, strings).
- `/tmp/opencode/f09/all/` — 430 shaders decodificados (21 MB).
- **Cópia durável da F0.25:** `/run/media/dennylson/HD_1TB/enscape-artifacts/` (`MANIFEST.md`, `shaders/`,
  `strings/`, `solid_full.bin`) — é a fonte usada pela F0.32.
- Se os temporários forem perdidos: reextrair do instalador original com o codec
  `payload = b"CR" + (byte − 0x0A)` documentado em `enscape-like/SHADER-CODEC.md` e o script
  `scripts/dev/extract-enscape.py`.

## 6. Protótipo antigo (não é a view final)

Há mudanças não commitadas de um protótipo (`LiveRenderOverlay`, `renderLive`,
ação na ribbon). Elas foram salvas em commit WIP separado e devem ser
**substituídas** pela view `render` da F1, não evoluídas.
