# Estado atual — retomada após desligamento

**Data:** 2026-11-21  
**Branch:** `feat/render-enscape-like` (a partir de `02b773a8`, release 0.2.6)  
**Gate F0:** **não aprovado ainda**. F1 **não iniciada**.

## 1. Onde paramos

O mapeamento do Enscape está completo, exceto a F0.24 (assets/texturas/streaming),
que caiu antes de entregar. A consolidação normativa (F0.22) foi entregue e criou
os documentos de governança. Falta o check de CI da F0.23 e o gate F0 formal.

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
| F0.21 Iluminação artificial | `enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md` | ✅ (parecer pendente) |
| F0.22 Consolidação normativa | `DECISOES-F0.md`, `SCHEMAS.md`, `TRACEABILITY.md`, `DESVIOS.md`, `CHECKLIST-IMPLEMENTACAO.md`, `schemas/`, `fixtures/` | ✅ |

## 3. Pendências para o gate F0

1. **F0.23 — check de CI de contratos** (não entregue):
   - `scripts/check-render-contracts.mjs` (Node puro, sem dependências novas);
   - `docs/render/CI.md`.
   - `schemas/` e `fixtures/` já existem em `docs/render/` (criados pela F0.22);
     o script deve validá-los e checar invariantes (still só de cena, protocolo
     sem pixels, ordem de passes, constantes com `fonte:`, flags de feature).
2. **F0.24 — assets/texturas/streaming** (não entregue):
   - `enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md`.
   - Pode ser reexecutada a partir das strings/shaders já extraídos.
3. **Gate F0:** revisar `REVISAO-CONSISTENCIA.md` (C01–C26), confirmar que a
   F0.22 resolveu os bloqueantes, aprovar `DECISOES-F0.md` (inclui
   `D-ESCOPO-TERRENO`), e atualizar `PLANO-EXECUCAO.md`.
4. **F1** só começa depois do gate. Ordem sugerida: workspace/crates Rust,
   fronteiras, envelope/auth, ciclo do sidecar, shell da view `render`,
   scaffolding de benchmark.

## 4. Decisões que o dono precisa ratificar no gate

- `D-ESCOPO-TERRENO`: v1 = terreno; grama/água = v2/F6.
- Hierarquia normativa: V2 + Complemento para atmosfera; F0.16 para presets;
  F0.18 para cor; `SCHEMAS.md` para forma de dados.
- Gate local (golden + orçamento) separado do gate de paridade Enscape/Windows.

## 5. Artefatos efêmeros em `/tmp` (podem ter sido perdidos)

- `/tmp/opencode/enscape/` — instalador extraído (`solid_full.bin`, DLLs, strings).
- `/tmp/opencode/f09/all/` — 430 shaders decodificados (21 MB).
- Se perdidos: reextrair do instalador original com o codec
  `payload = b"CR" + (byte − 0x0A)` documentado em `enscape-like/SHADER-CODEC.md`.

## 6. Protótipo antigo (não é a view final)

Há mudanças não commitadas de um protótipo (`LiveRenderOverlay`, `renderLive`,
ação na ribbon). Elas foram salvas em commit WIP separado e devem ser
**substituídas** pela view `render` da F1, não evoluídas.
