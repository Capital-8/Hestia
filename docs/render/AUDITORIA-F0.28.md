# Auditoria independente da F0.28 (F0.31)

**Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like` · **Repo:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`
**Escopo:** conferir, por leitura do arquivo, o diff documental da F0.28 nos 12 documentos que ela declara ter
alterado, dar estado real a C01–C26 e dizer se o gate F0 pode ser reapresentado hoje.
**Natureza:** auditoria independente. Nenhum documento revisado foi alterado; este é o único arquivo criado.
**Não confia no relatório da F0.28:** toda afirmação abaixo cita documento + seção/linha e foi conferida no arquivo.

> **Limitação de método (declarada).** O binário `git` **não está no PATH** deste ambiente (`which git` → não
> encontrado; `/usr/bin/git` e `/usr/local/bin/git` ausentes). O diff foi reconstruído por **conteúdo + mtime**:
> os documentos da F0.28 têm mtime `09:15–09:19`, a revisão que a originou é `09:08` e os artefatos paralelos são
> `09:16` (F0.24/SPEC-ASSETS) e `09:23` (F0.29/SPEC-PROJETO-RENDER e F0.30/DECISOES-TECNICAS-F1). Não há
> `git diff` para provar autoria; há prova de que o **conteúdo atual** é o que a F0.28 diz ter aplicado.

---

## 1. Verificação mecânica

Comandos executados na raiz do repositório. “Normativo” = fora de `REVISAO-*.md` e de notas históricas/migração.

| # | Comando | Resultado | Situação |
|---:|---|---|---|
| 1 | `grep -rn "output\.path" docs/render` | 8 ocorrências: `SPEC-CENA-E-CAPTURA.md:585` (**nota negativa**: “Não há `output.path`/`format` singular no still”), 7 em `REVISAO-CONSISTENCIA.md`/`REVISAO-FINAL-F0.md` | **0 em uso normativo** ✅ |
| 2 | `grep -rn "ref-praca\.hip" docs/render` | 6: `DESVIOS.md:61` (`DV-43`, migração histórica), `SCHEMAS.md:464` (“**nunca** `ref-praca.hip`”), 4 nas revisões | **0 em uso normativo** ✅ |
| 3 | `grep -rn "3 cascatas\|três cascatas" docs/render` | 3: `SPEC-QUALIDADE-PRESETS.md:452` (“A versão anterior desta tabela (3 cascatas…) está **substituída**”), 2 nas revisões | **0 em uso normativo** ✅ |
| 4 | `grep -rn "SPEC-ATMOSFERA" UI FLUXO BENCHMARK PROTOCOLO` | UI:6, FLUXO:16–17, BENCHMARK:7–9/73/83/291/472, PROTOCOLO:375. Toda menção à v1 vem com “**histórica**”/“não é fonte”; as demais são à V2/Complemento | ✅ |
| 5 | `grep -rn "F0\.16\|SPEC-QUALIDADE-PRESETS"` nos 4 docs | UI:6,625; FLUXO:18,434,583; PROTOCOLO:380; BENCHMARK:7 | **citada nos quatro** ✅ (C23) |
| 6 | `settings.preview` / bloco `preview{scale,maxWidth,maxHeight}` | `PROTOCOLO.md:377–379`: “`quality.preview` é sessão… **Não há bloco `preview{scale,maxWidth,maxHeight}`** no settings”. Nenhum exemplo de settings tem o bloco; `quality.preview` (enum) existe em `SCHEMAS §1.1` e no schema | **ausente e declarado como sessão** ✅ (N06) |
| 7 | `output` no pedido × `outputs[]` no done | `BENCHMARK §3.1:232` (`output`), `FLUXO §6.1:559–560` (“`output` — nunca `outputs`”), `SCHEMAS §0:32` e `§2.1:408`, `PROTOCOLO §3.6:408` e `:457`; `done` com `outputs[]`: `SCHEMAS §2.2:307`, `PROTOCOLO §3.11:691`, `SPEC-CENA §5.2:581` | ✅ |

**Itens extras de verificação**

| Verificação | Resultado |
|---|---|
| Links Markdown em `docs/render/**` | **0 quebrados**. O verificador acusa 4 falsos positivos dentro de code span (`[vtable+0xb0](…)`, `[texto](comando, false, true)`), os mesmos da revisão anterior |
| `node scripts/check-render-contracts.mjs` | **APROVADO** — 0 erros, 1 aviso, 6 pendentes, 6 ok (exit 0) |
| `node scripts/check-render-contracts.mjs --strict` | **REPROVADO** — exit 1; o aviso `LiveRenderOverlay.tsx:293` conta como reprovação |
| `docs/render/fixtures/*` × `docs/render/schemas/*` (validação JSON Schema, `jsonschema` 4.19) | `settings.default.json`, `still.done.json`, `case.example.json`, `budgets.json`: **válidos**. `still.request.json`: **válido** (requisição sem `settings`: 0 erros; `settings` contra `render-settings.schema.json`: 0 erros) |
| `x-status` provisório | **persiste**: `tests/render/benchmark/request.schema.json:6` — `"x-status": "provisorio-ate-F0.22"` |
| Cabeçalhos/seções | Numeração de `##`/`###` íntegra nos 11 documentos conferidos; sem seção duplicada ou tabela truncada |

---
