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
| 3 | `grep -rn "3 cascatas"` e `grep -rn "três cascatas"` | 3: `SPEC-QUALIDADE-PRESETS.md:452` (“A versão anterior desta tabela (3 cascatas…) está **substituída**”), 2 nas revisões | **0 em uso normativo** ✅ |
| 4 | `grep -rn "SPEC-ATMOSFERA" UI FLUXO BENCHMARK PROTOCOLO` | UI:6, FLUXO:16–17, BENCHMARK:7–9/73/83/291/472, PROTOCOLO:375. Toda menção à v1 vem com “**histórica**”/“não é fonte”; as demais são à V2/Complemento | ✅ |
| 5 | `grep -rn "F0.16"` e `"SPEC-QUALIDADE-PRESETS"` nos 4 docs | UI:6,625; FLUXO:18,434,583; PROTOCOLO:380; BENCHMARK:7 | **citada nos quatro** ✅ (C23) |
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

## 2. C01–C26 — estado real, com evidência no arquivo

Legenda: **FECHADO** = a forma antiga não existe mais em documento normativo · **FECHADO (ratificar)** = só falta
assinatura do dono · **PARCIAL** = o núcleo foi corrigido, mas há resíduo normativo · **ABERTO** = não chegou ao
documento que executa.

| ID | Estado | Evidência (documento + seção/linha + citação curta) | Resíduo |
|---|---|---|---|
| **C01** | **FECHADO** | `FLUXO.md:17` “a `SPEC-ATMOSFERA` v1 é **histórica**; não é fonte deste fluxo”; `UI.md:6` idem; `BENCHMARK.md:8–9` idem; `PROTOCOLO.md:375` “a v1 é histórica — C01”; `SCHEMAS §0:19–20` | nenhum (`grep` do item 1.4) |
| **C02** | **FECHADO** | `SHADER-CODEC.md:3` “**STATUS: RESOLVIDO (C02)**… lacuna bloqueante nº 4… **fechada**”; `INVENTARIO §2.1` nota F0.3 | — |
| **C03** | **FECHADO** | `BENCHMARK §3.1:216–218` “request **na forma canônica de `SCHEMAS §6`**… `output{dir,basename,width,height,formats[]…}`”; `FLUXO §6.1:559–560` “`output` — nunca `outputs`”; `SCHEMAS §0:32` | — |
| **C04** | **FECHADO** | `BENCHMARK §3.1:220–250` bloco JSON com pins + `settings` inline + `output`; `:248` “**Não há** `scenePath`, `atmosphere`, `quality` nem `caseId` no topo” | — |
| **C05** | **FECHADO** | `SCHEMAS §0:36–38` “cinco valores canônicos… `capture` **não é** alias de `ultra`”; `UI §7.11:610` “Rascunho · Alta · Ultra · **Captura** (default **Captura**)”; `BENCHMARK §3.1:209` e `§5.1:359` com `capture` | nenhum em C05; o mapeamento de `preview` em §3.1 é outro defeito (R2) |
| **C06** | **FECHADO** | `SCHEMAS §3.2` “Cascatas CSM **4**” em todos os presets; `BENCHMARK §5.4:405` “Sombras (CSM **4** cascatas)”; `SPEC-GI §6.1:616` “CSM 4 cascatas” e `:621` “**sem AA na v1** (FXAA é v2)”; `SPEC-QUALIDADE §7:452` nota de substituição | — |
| **C07** | **FECHADO** | `BENCHMARK §4.3:303–308` “Há **dois portões independentes** (C07)… Paridade [P]… **pós-F4**. Não bloqueia fase nenhuma”; tabela `§4.3.1` só com golden local **[O]**; `§4.3.2` toda vs Enscape **[P]/[R]**; `§7:489–508` e `§9:560–565` idem | — |
| **C08** | **FECHADO** | `BENCHMARK §2.1:128` “`r_captureOriginalRes 0`”; `SCHEMAS §6`; `SPEC-ATMOSFERA §5.3` (histórica) | — |
| **C09** | **FECHADO** | `SCHEMAS §0:22` “Para **cor/GBuffer**: `SPEC-COLOR-MANAGEMENT.md` (F0.18) §7.2/§7.3”; `CONTRATO §2.4`; `SPEC-MATERIAIS §8.1` | — |
| **C10** | **FECHADO** | `UI §7.9:581–584` “a exposição do still é **fixada para captura**… a UI mostra ‘exposição fixada para captura’ e o EV efetivo”; `SCHEMAS §1.1:171–173`; `PROTOCOLO §3.6:448` | — |
| **C11** | **FECHADO** | `CONTRATO §9.1:844–847` “`byteLength`: 60… índices `offset: 48`”; `§3.3` | — |
| **C12** | **FECHADO** | `PROTOCOLO §2.2:206` `granted` inclui `events.subscribe`; `:227` “por isso aparece em `granted` (C12)” | — |
| **C13** | **FECHADO** | `BENCHMARK §5.1:366` “≤ 3 / 5 / 6 / 6 ms (`draft`/`medium`/`high`/`ultra`)… ≤ 7 ms (`capture`)”; `§5.4:408` e `§7:507`; `SCHEMAS §3.2`; `budgets.json` `atmosphereMs1080p` | aritmética de passes (R1, não é C13) |
| **C14** | **FECHADO** | `SPEC-POST §9.2:516` “… → bloom → sharpen → tonemap → fxaa → encode”; `:513` “bloom continua antes do sharpen (C14)” | — |
| **C15** | **FECHADO** | `FLUXO §8:700–701` “**Pseudocódigo**… o normativo é `PROTOCOLO §3.7/§3.8`”; `§8.1:706` e `§8.2:717` usam `output`; `PROTOCOLO §3.7/§3.8` | — |
| **C16** | **FECHADO** | `SCHEMAS §2.3` “`layers`… **v1 exige `[]`** (C16)”; `PROTOCOLO §3.6:441`; `CONTRATO §8`; `UI §7.11:615` camadas desabilitadas | — |
| **C17** | **FECHADO (ratificar)** | `DECISOES-F0 §1.1:46` “v1 = terreno apenas… **ratificação do dono no gate F0**”; `PLANO` decisão 13; `CONTRATO §8:723` “**v1 não anuncia** `water`, `vegetation`…” | falta assinatura do dono |
| **C18** | **FECHADO** | `BENCHMARK §3.1:206` “`REF-praca-v1.json` (formato Hestia; **nunca** `.hip`)”; `SCHEMAS §5:464` “nunca `ref-praca.hip`” | — |
| **C19** | **FECHADO** | `UI §7.4:454` “Desligada / branca / deserto / floresta / montanhas / obra (`site`) / cidade (`town`) / urbano (`urban`) / chão branco (`whiteGround`)”; `SCHEMAS §1.1:144,151–152` “8 assets… além de `off`” | — |
| **C20** | **FECHADO** | `UI §9.9:817` `idle` com “`{emptyReason}`”; `:827` “`idle` é **um** estado… Não existe uma nona linha”; `FLUXO §3.2:153` “Também é o estado do projeto vazio” | — |
| **C21** | **FECHADO** | `ARQUITETURA §9:690` “Job de still de fumaça (1080p, `samples: 32`)… `1 amostra` não é valor válido (C21)”; `SCHEMAS §2.3` “**1 não é válido**” | — |
| **C22** | **PARCIAL** | `SCHEMAS §1.2:211–213` “`Project.render` **não tem** `still`, `skybox` de topo nem `quality.preview`… como no `FLUXO §5.2`”; `PROTOCOLO §3.5:377–379` sem bloco `preview`; `FLUXO §5.2:427–459` coerente | **`SPEC-QUALIDADE-PRESETS §6` #2:406 ainda diz `Project.render.still.quality`** — forma que `SCHEMAS §1.2:219` proíbe reabrir (R3) |
| **C23** | **FECHADO** | `UI:6` e `:625`; `FLUXO:18`, `:434`, `:583`; `PROTOCOLO:380`; `BENCHMARK:7` — todos citam `SPEC-QUALIDADE-PRESETS` (F0.16) | — |
| **C24** | **PARCIAL** | `PLANO:72` “F0.23 **entregue parcial**… faltam `CI.md` e entrada npm”; `ESTADO-ATUAL §3:45–51` idem | F0.23 aberta; `PLANO`/`ESTADO` não refletem F0.24/0.25/0.29 (R6) |
| **C25** | **FECHADO** | `BENCHMARK §4.1:286` “M2 ΔE 2000 — RGB→linear→XYZ D65→Lab→ΔE2000” (sem o passo `sRGB` antigo) | — |
| **C26** | **FECHADO** | `UI §10.2:852` “Fechar: `Tab` até a aba e `Enter` no `×` focável” (a pergunta “`Delete`? Não…” foi removida); `INVENTARIO §2.1/§2.2` anotados | — |

**Contagem:** 23 FECHADO · 1 FECHADO (ratificar) · 2 PARCIAL · **0 ABERTO**.
Comparação com a revisão F0.27 (`REVISAO-FINAL-F0 §1`): 8 fechados / 1 ratificar / 14 parciais / 3 abertos → **+15
fechados, −12 parciais, −3 abertos**. A propagação da F0.28 é real: nenhum dos 6 bloqueantes originais continua na
forma antiga.

**Sobre a atestação (`TRACEABILITY`/`CHECKLIST`/`DECISOES-F0`):** não encontrei nenhum item marcado **FECHADO** cujo
documento citado ainda contenha a forma antiga. Os quatro promovidos pela F0.28 fora da lista N01 — C06
(`BENCHMARK §5.4:405` + `SPEC-GI §6.1:616`), C15 (`FLUXO §8:700`), C22 (`SCHEMAS §1.2:211–213`) e C26 (`UI §10.2:852`)
— têm diff verificável. Os 12 itens de N01 seguem honestamente como `PARCIAL (F0.28)`; a tabela acima é a
verificação que faltava, e **cabe ao dono** usá-la para promover cada um. O `CHECKLIST §1` também deixou de dar ✅
aos itens 4 e 6 (`:18`, `:20`).

---

## 3. Regressões e resíduos encontrados

Nenhum é “regressão de conteúdo” no sentido de reintroduzir `output.path`/`ref-praca.hip`/3 cascatas. São
**contradições internas e resíduos de status** que sobrevivem ao diff e que o gate precisa decidir.

### R1 — `uiCompositionSubmit`: 0,7 × 1,0 → a soma dos passes não fecha (alto)

Três números para o mesmo item:

- `BENCHMARK §5.4:410` → `UI/composição/submit | ≤ 0,7`;
- `BENCHMARK §5.4:413–414` → “o valor de `uiCompositionSubmit` (**1,0 ms**) será reconciliado com esta linha pela
  F0.23” — a nota contradiz a própria tabela acima dela;
- `schemas/budgets.json:66` → `"uiCompositionSubmit": 1.0` com `"totalPreview": 16.7` (linha 67); a soma real é
  **17,0 ms** (2,0+1,5+2,5+3,0+6,0+1,0+1,0).

O `check-render-contracts` compara `docs` × `tests` (ambos 1.0) e **não pega** a aritmética nem a divergência com o
BENCHMARK. `SCHEMAS §9` chama `budgets.json` de “fonte única”. Resultado: a fonte única está errada em 0,3 ms e a
tabela que ela espelha está certa. **O `CHECKLIST` item 13 (`:27`) já registra isso como pendente** — logo, não é
falso positivo desta auditoria.

### R2 — `previewQuality` mapeia para `medium`, que não existe no enum de prévia (médio)

`SCHEMAS §3.1:361`: “`previewQuality` da UI (`Rascunho`/`Equilibrada`/`Alta`) mapeia para `draft`/**`medium`**/`high`”.
Mas `SCHEMAS §1.1:179` define `quality.preview` como `draft | **balanced** | high`, e
`schemas/render-settings.schema.json:132` tem `enum: ["draft","balanced","high"]`. `fixtures/settings.default.json`
usa `"preview": "balanced"`. Um implementador que siga §3.1 envia `medium` e recebe `invalid_settings` (§1.3).
Correção: `medium` → `balanced` na linha 361.

### R3 — `SPEC-QUALIDADE-PRESETS §6` reintroduz `Project.render.still` (médio; mantém C22 PARCIAL)

`SPEC-QUALIDADE-PRESETS.md:406` (normativa para presets, por `SCHEMAS §0:21`):

> “`Project.render.still.quality` = `capture` (padrão) ou `draft/high/ultra` (`FLUXO.md:435`); `captureQuality`
> (`UI.md:608`)…”

`SCHEMAS §1.2:219` diz “**Nenhum outro documento reabre `Project.render.still`**” e `FLUXO §5.2:468` repete. Além da
forma extinta, as referências de linha estão defasadas (hoje `FLUXO:434` é `capture` e `UI:610` é `captureQuality`).
É a mesma classe do N07/C22, agora dentro da spec de presets.

### R4 — `SPEC-PROJETO-RENDER` (F0.29) lista como “conflito aberto” quatro textos que a F0.28 já corrigiu (médio)

`SPEC-PROJETO-RENDER.md §2.4:213–228` abre dizendo que os conflitos “**não são resolvidos por esta task**”. Para
metade deles, o conflito **já não existe**:

| Conflito | Evidência citada na F0.29 | Estado atual (F0.28 aplicada) |
|---|---|---|
| C-R1 (`:220`) | “`FLUXO §5.2` … `still{…}`, `materialOverrides` e `skybox` de topo, **sem** `shadows`, `ground`, `output`” | `FLUXO §5.2:427–459` **tem** `shadows`, `ground`, `output`; **não tem** `still`/`skybox` |
| C-R2 (`:221`) | “`FLUXO §5.2` usa `still.folder`/`still.pattern`” | `FLUXO §5.2:448–456` usa `output.dir`/`output.basename` |
| C-R3 (`:222`) | “`FLUXO §5.2` cria um `skybox{path,hash}` de topo” | `FLUXO §5.2:464` “**não existe** `Project.render.skybox` de topo” |
| C-R8 (`:227`) | “`PROTOCOLO §3.5` ensina `settings.preview{…}`” | `PROTOCOLO §3.5:378` “**Não há** bloco `preview{…}`” |

**C-R9 continua real** e é um achado próprio: `FLUXO §5.1:406` ainda lista “Exposição, cor, **lente**” como
`Project.render`, enquanto `CONTRATO §3.7` e `SCHEMAS §1.2` tratam lente/câmera como **sessão**. C-R4 (bump de
`schemaVersion` em `FLUXO §5.6:543`), C-R5 (`CONTRATO §3.10` × `pluginData.ts`), C-R6 (IFC sem `render`) e C-R7
(sinal de `trueNorthOffset`) também estão corretos.

A F0.29 foi gravada às `09:23`, **depois** do `FLUXO` (`09:18`) e do `PROTOCOLO` (`09:15`): leu um snapshot anterior.
Enquanto não for atualizada, o leitor do gate vê “conflitos abertos” onde quatro já foram fechados — e a spec é a
que propõe a forma oficial de `Project.render`. **Não é falha da F0.28; é dívida criada pela paralelização** e
precisa ser fechada por quem é dono da F0.29 (e C-R9, por quem é dono do `FLUXO`).

### R5 — F0.23 continua aberta e o `--strict` reprova (alto para o gate)

- `docs/render/CI.md`: **não existe** (`ls` → “Arquivo ou diretório inexistente”).
- `package.json`: **sem** `check:render-contracts` (`grep` → 0).
- `node scripts/check-render-contracts.mjs --strict` → **REPROVADO**, exit 1, por
  `apps/web/src/ui/render/LiveRenderOverlay.tsx:293`. O próprio script imprime “isento: overlay legado de prévia” e
  **mesmo assim** conta o aviso como reprovação em `--strict` (l. 141 → `warn`, l. 616 → strict promove `aviso`).
- O script **parseia** os fixtures de `docs/` (`:471–474`) mas **não os valida contra os JSON Schemas**; confere só
  campos mínimos de fixtures de `tests/`. O critério 1 do `CHECKLIST §4:84` (“validar `docs/render/fixtures/*` contra
  `docs/render/schemas/*.schema.json`”) **não está implementado**.
- `tests/render/benchmark/request.schema.json:6` mantém `"x-status": "provisorio-ate-F0.22"` (N09).

### R6 — Status de tarefas paralelas desatualizado nos documentos de governança (médio)

- `enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md` (Task **F0.24**) **existe** (mtime `09:16`), mas `PLANO:73` diz
  “F0.24 | **a fazer**” e `ESTADO-ATUAL §3.2:52` diz “**não entregue**”.
- `PLANO §Primeira onda` termina em F0.24; **não lista** F0.25, F0.28, F0.29 nem F0.30. `ESTADO-ATUAL:41` lista a
  F0.28, mas não F0.29/F0.30.
- `DECISOES-F0 §3.1:118` exige que `D-ASSETS-STREAMING` entregue a spec com orçamento/regra; a spec existe, mas o
  status da decisão não foi atualizado.

### R7 — Resíduos editoriais de baixo impacto

1. `fixtures/still.request.json:2` e `fixtures/case.example.json:2` usam `"$schema"` apontando para o **schema de
   instância** (`../schemas/job-request.schema.json`). `$schema` deve apontar para o **metasschema**; o correto seria
   `$schema` = draft 2020-12 e a referência ao contrato em outra chave (ou nada).
2. `BENCHMARK §3.1:251` descreve o `done` como “caminho do arquivo + `case.json` preenchido”, sem citar `outputs[]`;
   não contradiz, mas é a única descrição de `done` no BENCHMARK que não usa o nome canônico.
3. `SCHEMAS §10:522–528` mantém os cinco critérios de pronto **desmarcados**, inclusive “UI, PROTOCOLO, FLUXO,
   BENCHMARK e F0.16 usam os mesmos nomes e os cinco valores” — que esta auditoria considera cumprido (fora R2).

---

## 4. Checklist do gate F0 — estado em 2026-11-21

### 4.1 O que aprovar (técnico)

| Item | Estado | Evidência |
|---|---|---|
| F0.1–F0.22 como base (inventário, cena/captura, atmosfera V2+Complemento, materiais, GI, pós, terreno, presets, CPU, cor, câmera, iluminação) | **pronto** | §2 desta auditoria; `CHECKLIST §1` itens 1–3, 5, 9–12, 14 |
| F0.28 — propagação documental (`BENCHMARK`, `FLUXO`, `UI`, `SCHEMAS`, `PROTOCOLO`, `CONTRATO`, `SPEC-GI`, `TRACEABILITY`, `CHECKLIST`, `DECISOES`, `PLANO`, `ESTADO`) | **pronto com ressalvas** | §1 (7/7 verificações mecânicas) e §2 (23 fechados); ressalvas R1–R3 e C-R9 |
| F0.23 — CI de contratos | **não pronto** | R5 |
| F0.24 — `SPEC-ASSETS-TEXTURAS-STREAMING` | **entregue** (`09:16`), status não refletido | `PLANO:73` e `ESTADO §3.2:52` ainda dizem “a fazer/não entregue” |
| F0.25 — reextração | **entregue** (`/run/media/dennylson/HD_1TB/enscape-artifacts/` com `MANIFEST.md`, `shaders/`, `strings/`, 1,2 GB) | não registrada em `PLANO`/`ESTADO` |
| F0.29 — `SPEC-PROJETO-RENDER` | **entregue como PROPOSTA**, com conflitos desatualizados | R4 |
| F0.30 — `DECISOES-TECNICAS-F1` | **em andamento** — arquivo termina com `<!-- F0.30:CONTINUA -->` (`:411`) | R4/§3 |

### 4.2 O que ratificar (dono)

- [ ] `D-ESCOPO-TERRENO` = **A** (v1 = terreno; grama/água v2/F6) — `DECISOES-F0 §1.1:46`.
- [ ] Hierarquia normativa — `PLANO` decisão 12 (`:20`) e `SCHEMAS §0:15–22`.
- [ ] `D-GATE-LOCAL` — `BENCHMARK §4.3:303–339` (já escrito; ratificação formal).
- [ ] `D-LIMITES-GPU` e `D-WEBGPU` — `DECISOES-F0 §1:38–39`.
- [ ] `D-PRESET-MAPA` — `DECISOES-F0 §1:40`.
- [ ] `D-APROVACAO-SPECS` — `DECISOES-F0 §5:146`; só depois de R1/R2/R3 e da F0.23.

### 4.3 O que pode começar em paralelo (F1)

| Frente | Pode começar? | Por quê |
|---|---|---|
| Workspace `crates/render` + `render-core` | **Sim** | `ARQUITETURA §2`; tipos podem ser gerados de `render-settings.schema.json` |
| `scripts/check-render-boundaries.mjs` | **Sim** | barato, independente de settings |
| Envelope/auth/ack/heartbeat do protocolo | **Sim** | `PROTOCOLO §1–§2`; C12 fechado |
| Sidecar: spawn, token, logs, `ready`, crash/restart | **Sim** | `ARQUITETURA §3` |
| View shell `OpenView{kind:'render'}` + ribbon + status + `RenderSession` | **Sim** | `UI §2`, `FLUXO §3` |
| **Painel de settings** | **Sim** (mudou em relação à F0.27) | C05 e C22 núcleo fechados; `SCHEMAS §1.2` = `FLUXO §5.2`; resta R2 (1 linha) |
| Harness de benchmark (scaffolding + `budgets.json`) | **Sim** | `BENCHMARK §5–§6`; request do §3.1 agora é válido |
| Raster: GBuffer + CSM 4 + PBR + tonemap | **Sim** | `SCHEMAS §3.2`; ingestão linear |
| Atmosfera WGSL (LUTs, céu, nuvens, névoa) | **Sim** | V2 + Complemento normativas; propagação feita |
| Still job + encode PNG/EXR | **Sim** | `SCHEMAS §2/§4` |
| `check-render-contracts` no CI | **Sim, em modo relatório** | `--strict` ainda reprova (R5) |

### 4.4 O que continua bloqueado

| Frente | Bloqueio | Quem fecha |
|---|---|---|
| **Reapresentação do gate** | F0.23 (R5) + F0.29/F0.30 + ratificações de §4.2 | COORD/DONO |
| Web still + OPFS com orçamento | `D-WEB-BUDGETS` tem **proposta** em F0.30 (`:131–170`), não ratificada; `DECISOES-F0 §3:110` ainda sem critério | DONO/RENDER |
| Textura web (bytes/OPFS × handle) | `D-TEXTURA-WEB` idem (F0.30 §2, proposta) | ARQ |
| Vegetação/água | C17 pendente de ratificação | DONO |
| F4 DOF / câmera fotográfica | `SCHEMAS §1` não tem campo de DOF/abertura; `CONTRATO §3.7:395` já cita `SPEC-CAMERA-LENTE`, mas a forma de fio não foi estendida | ARQ |
| `Project.render` como forma oficial | F0.29 é **PROPOSTA** e ainda lista conflitos que não existem (R4) | dono da F0.29 |

### 4.5 O gate pode ser reapresentado **hoje**?

# NÃO.

Não por causa da F0.28 — a propagação está feita e verificada. O gate não pode ser reapresentado hoje porque:

1. **F0.23 não fechou**: `CI.md` ausente, entrada npm ausente, `--strict` reprovando, fixtures de `docs/` não
   validados contra os schemas (`CHECKLIST §1` item 15; `PLANO:76` coloca a F0.23 **antes** da aprovação formal).
2. **F0.25 e F0.24 estão entregues mas não registradas** em `PLANO`/`ESTADO` — o pacote que o dono assinaria não é o
   pacote que existe.
3. **F0.29 está em conflito com o próprio diff da F0.28** (R4) e a F0.30 está **incompleta** (`CONTINUA`).
4. **Ratificações de §4.2 pendentes** — em especial `D-ESCOPO-TERRENO` e `D-APROVACAO-SPECS`.

O que falta, em ordem: R5 → R1 → R3 → R2 → R4 → sincronizar status (R6) → ratificar §4.2. Com R1–R4 corrigidos e a
F0.23 fechada, **a F0.28 não é mais o obstáculo**; o gate vira decisão do dono.

---

## 5. Veredito

# F0.28: PRONTO COM RESSALVAS · Gate F0: NÃO PRONTO HOJE

**Sobre o diff da F0.28:** ele é **real e substancial**. As sete verificações mecânicas passam; os três arquivos que a
F0.27 apontava como não propagados (`BENCHMARK`, `FLUXO`, `UI`) foram corrigidos de fato; `TRACEABILITY` deixou de
atestar FECHADO sem diff (os 12 itens de N01 estão explicitamente `PARCIAL (F0.28)`); C01–C26 saíram de
8/1/14/3 para **23 fechados / 1 ratificar / 2 parciais / 0 abertos**.

**As ressalvas são pontuais, não estruturais:** uma soma de orçamento (R1), um enum de prévia (R2), uma linha da spec
de presets que reintroduz `Project.render.still` (R3) e uma spec paralela com evidência velha (R4). Nenhuma exige
reabrir pesquisa, refazer spec ou tocar código.

### As 5 correções restantes, por prioridade

1. **Fechar a F0.23 e o registro (R5 + R6).** Criar `docs/render/CI.md`; adicionar `npm run check:render-contracts`;
   decidir a política do `--strict` (isenção explícita **ou** 0 avisos) e implementá-la no script, para que
   `--strict` passe; validar `docs/render/fixtures/*` contra `docs/render/schemas/*.json` (hoje só parseia); remover
   `x-status: provisorio-ate-F0.22`; atualizar `PLANO`/`ESTADO` para F0.24/F0.25/F0.28/F0.29/F0.30.
   *Sem isso o gate não tem portão técnico.*
2. **R1 — reconciliar `uiCompositionSubmit`.** `budgets.json:66` → `0.7` (e o espelho em `tests/`), remover a nota
   `BENCHMARK §5.4:413–414` que ainda fala em 1,0 ms. Fecha N12 e o `CHECKLIST` item 13.
3. **R3 — remover `Project.render.still.quality` de `SPEC-QUALIDADE-PRESETS §6` #2** e atualizar as referências
   (`FLUXO.md:434`, `UI.md:610`). Fecha o resíduo de C22 e elimina a terceira forma de persistência.
4. **R2 — `SCHEMAS §3.1:361`:** trocar `medium` por `balanced` no mapeamento de `previewQuality`. Uma linha; evita
   `invalid_settings` na primeira implementação do painel.
5. **R4 — atualizar `SPEC-PROJETO-RENDER §2.4`:** marcar C-R1/R2/R3/R8 como **resolvidos pela F0.28** (ou reescrever
   as evidências) e manter abertos só C-R4/R5/R6/R7, que são reais; tratar C-R9 no `FLUXO §5.1:406` (remover
   “lente” do que persiste em `Project.render`). Sem isso a spec que propõe a forma oficial de `Project.render`
   contradiz o estado atual do `FLUXO`/`PROTOCOLO`.

**Risco de não fazer:** o gate seria reapresentado com um portão de CI que reprova, um orçamento que soma 17,0 ms
para um total de 16,7 ms e duas specs (presets e `Project.render`) ensinando uma forma de settings que o `SCHEMAS`
proíbe. É exatamente o tipo de erro que a F0.22/F0.28 existiram para eliminar.

---

## 6. Limitações desta auditoria

- Sem `git` no PATH: autoria do diff inferida por conteúdo + mtime; nenhuma linha de código de produção foi revisada.
- Li integralmente `REVISAO-FINAL-F0`, `BENCHMARK`, `FLUXO`, `UI` (seções citadas), `SCHEMAS`, `PROTOCOLO` (§3.5/§3.6),
  `CONTRATO-CENA` (seções citadas), `TRACEABILITY`, `CHECKLIST`, `DECISOES-F0`, `PLANO`, `ESTADO-ATUAL`,
  `VALIDACAO`, `SPEC-GI` §6.1, `SPEC-QUALIDADE` §6/§7, `SPEC-POST` §9.2, `SPEC-PROJETO-RENDER` §2.1/§2.4 e
  `DECISOES-TECNICAS-F1` §0–§2.9. Não reli integralmente `ARQUITETURA-RUST` nem `INVENTARIO`; as citações desses
  vêm de trechos localizados por `grep` e da revisão anterior, e estão marcadas como tal.
- As tarefas F0.23/F0.25/F0.29/F0.30 estavam em execução durante esta auditoria (mtimes `09:16–09:23`); os estados
  de §4 são um retrato do instante da leitura, não um veredito sobre o trabalho delas.
- Este arquivo não altera nenhum documento revisado e não faz commit.
