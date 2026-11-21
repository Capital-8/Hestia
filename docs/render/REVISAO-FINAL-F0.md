# Revisão final do gate F0 (F0.27)

**Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like` · **HEAD declarado:** `be360461`
**Escopo:** fechamento do gate F0 — verificação C01–C26, contradições introduzidas pela consolidação F0.22/F0.23, links e
caminhos, decisões que ainda bloqueiam F1 e checklist do portão.
**Método:** leitura integral de `DECISOES-F0.md`, `SCHEMAS.md`, `TRACEABILITY.md`, `DESVIOS.md`,
`CHECKLIST-IMPLEMENTACAO.md`, `PLANO-EXECUCAO.md`, `BENCHMARK.md`, `VALIDACAO.md`, `PROTOCOLO.md`, `CONTRATO-CENA.md`,
`ARQUITETURA-RUST.md`, `UI.md`, `FLUXO.md`, `ESTADO-ATUAL.md`, `TAREFAS-F0-PENDENTES.md`, das 16 specs de
`enscape-like/`, de `schemas/` e `fixtures/`; verificação automática de links Markdown; execução do check da F0.23
(`node scripts/check-render-contracts.mjs`, normal e `--strict`); confronto de mtimes e de conteúdo.
**Natureza:** revisão de fechamento. Nenhum documento revisado foi alterado; este é o único arquivo criado.
**Nota de snapshot:** os números de linha valem para este snapshot. `BENCHMARK.md` (23:18), `UI.md` (23:13) e
`FLUXO.md` (23:18) **não foram tocados pela F0.22** (00:10–00:19), o que explica a maior parte dos resíduos abaixo.

---

## Veredito

# F0 NÃO APROVADO

A consolidação **criou** a fonte única (`SCHEMAS.md`, `DECISOES-F0.md`, `schemas/`, `fixtures/`) e fechou de fato
C02, C08, C09, C11, C12, C14, C16, C21 e C17 (pendente de ratificação). Mas **não propagou** a consolidação para os
três documentos que governam o uso diário — `BENCHMARK.md`, `FLUXO.md` e `UI.md` — e o `TRACEABILITY.md` declara
**FECHADO** o que nesses arquivos continua na forma antiga.

Dos seis bloqueantes originais, **nenhum está integralmente fechado**:

| Bloqueante | Estado real |
|---|---|
| C01 atmosfera normativa | **parcial** — fonte única existe, mas UI/FLUXO/BENCHMARK ainda citam a v1 |
| C03 forma do request | **parcial** — SCHEMAS/PROTOCOLO ok; BENCHMARK e FLUXO ainda com `output.path`/`outputs` |
| C04 exemplo de benchmark | **aberto** — `BENCHMARK §3.1` ainda manda enviar um request inválido |
| C05 taxonomia de qualidade | **parcial** — SCHEMAS com 5 valores; UI/FLUXO/BENCHMARK com 3/4 e `ultra` |
| C06 presets × F0.13/F0.14 | **parcial** — reconciliado em SCHEMAS/F0.16; resíduo em `BENCHMARK §5.4` e `SPEC-GI §6.1` |
| C07 gate F2/F3 sem Enscape | **aberto** — `BENCHMARK §4.3/§9` continua exigindo SSIM vs Enscape como **[O]** |

Além disso, a atestação de governança está incorreta: `TRACEABILITY.md` (§1), `CHECKLIST-IMPLEMENTACAO.md` (§1) e
`DECISOES-F0.md` (§2) registram como fechadas correções que os documentos citados não contêm. Um gate aprovado com
base nesses três arquivos aprovaria documentos que ainda ensinam a forma errada.

**O que isso significa na prática:** não é preciso reabrir pesquisa nem refazer specs. É uma **F0.28 documental de
~1 dia** (10 correções abaixo, todas de propagação/atestação). Sem ela, a F1 codificaria o request do `BENCHMARK`,
o `Project.render` do `FLUXO` e o painel do `UI` — três formas que o `SCHEMAS` já substituiu.

**Resumo dos números:** 26 itens — 9 fechados, 1 fechado com ratificação pendente, 13 parciais, 3 abertos.
Além disso: 12 contradições novas, 3 caminhos exigidos e ausentes, 4 decisões de F1 sem critério numérico e
1 tarefa (F0.24) sem dono no registro de decisões.

---

## 1. C01–C26 — estado e evidência

Legenda: **FECHADO** · **FECHADO (ratificar)** · **PARCIAL** (há fonte única, mas documento de produto ainda
contradiz) · **ABERTO** (a correção não chegou ao documento que a executa).

| ID | Estado | Evidência do que fechou | O que ainda falta / onde |
|---|---|---|---|
| **C01** | **PARCIAL** | `SCHEMAS §0` (l. 15–22) e topo das três specs declaram V2+Complemento normativas; `PROTOCOLO §3.5` (l. 375–376) e `CONTRATO-CENA` topo (l. 14) remetem a elas | `UI` l. 6; `FLUXO` l. 15, 426 e 834; `BENCHMARK` l. 6, 70, 245, 347 e 407 ainda citam `SPEC-ATMOSFERA` v1. O topo da v1 (`SPEC-ATMOSFERA` l. 5) afirma que “UI/FLUXO/BENCHMARK já apontam para a V2” — **falso** |
| **C02** | **FECHADO** | `SHADER-CODEC` topo (l. 3–7); `INVENTARIO §2.1` nota F0.3 (l. 162–165); `SPEC-ATMOSFERA` topo (l. 7) e §6 #4 (l. 600) | — |
| **C03** | **PARCIAL** | `SCHEMAS §2/§2.1/§2.3` (l. 218–333); `PROTOCOLO` topo (l. 15–16) e §3.6 (l. 394–421); `SPEC-CENA-E-CAPTURA §5.2` (l. 575–586) | `BENCHMARK §3.1` l. 204 ainda usa `output.path`, `scenePath`, `atmosphere`, `quality`; `FLUXO §6.1` l. 538 envia `outputs` no request e l. 140 mantém `captureDraft.outputs` |
| **C04** | **ABERTO** | Existe request válido em `SCHEMAS §6` (l. 419–452) | `BENCHMARK §3.1` l. 201–206 continua sendo a **instrução operacional** do harness e manda enviar o request antigo. `TRACEABILITY` l. 19 declara fechado |
| **C05** | **PARCIAL** | `SCHEMAS §3/§3.1` (l. 337–354): 5 valores, `capture ≠ ultra`; `PROTOCOLO §3.5` (l. 379–381); `SPEC-QUALIDADE §7` | `UI §7.11` l. 608 não oferece “Captura” e tem default “Alta”; l. 622 mostra “Ultra”. `FLUXO §6.3` l. 561 ainda diz que “o F0.5 unifica”. `BENCHMARK` l. 197 (4 valores), l. 298 e §7 l. 449 (`ultra`) |
| **C06** | **PARCIAL** | `SCHEMAS §3.2` (l. 356–376); `SPEC-QUALIDADE §7` (l. 422–458); `SPEC-GI §1.1` l. 81 e §6.1 (l. 616–621); `SPEC-POST §7.3` (l. 439–456) | `BENCHMARK §5.4` l. 344 ainda diz “Sombras (CSM **3** cascatas)”; `SPEC-GI §6.1` l. 622 ainda lista “FXAA opcional” na coluna v1 |
| **C07** | **ABERTO** | `VALIDACAO §1/§2` já separa revisão local × paridade Windows; `budgets.json` declara `gates.local`/`gates.parity` | `BENCHMARK §4.3` (l. 261–274) mantém SSIM/ΔE **vs Enscape** como **[O]** em F2, F3 e F4; §9 (l. 495–499) idem. É o documento que define o portão — sem ele, `VALIDACAO` e `BENCHMARK` se contradizem |
| **C08** | **FECHADO** | `SPEC-ATMOSFERA §5.3` l. 563; `SPEC-CENA-E-CAPTURA §2.3` l. 273–274; `BENCHMARK §2.1` l. 124; `SCHEMAS §6` l. 449 | — |
| **C09** | **FECHADO** | `CONTRATO §2.4` l. 110–115; `SPEC-MATERIAIS §8.1` l. 418–433; `SPEC-COLOR §7.2/§7.3` l. 304–324 | — |
| **C10** | **PARCIAL** | `SCHEMAS §4` (l. 380–396); `PROTOCOLO §3.6` (l. 446–448); `CONTRATO §4.7` l. 576 | `UI §7.9` l. 581 mantém “a exposição do still usa o mesmo estado da prévia; não há exposição de captura”, sem o aviso “fixada para captura” exigido pelo `SCHEMAS §1.1` (l. 169–171) |
| **C11** | **FECHADO** | `CONTRATO §3.3` l. 247 e §9.1 l. 839–845/874 (posições 0–35, padding até 48, índices 48, `byteLength` 60) | — |
| **C12** | **FECHADO** | `PROTOCOLO §2.2` l. 206 e 227; §3.2 l. 292 (`events.subscribe`) | — |
| **C13** | **PARCIAL** | `SCHEMAS §3.2` l. 369 e 375–376 (≤3/5/6/6/7 ms); `schemas/budgets.json`; `SPEC-ATMOSFERA-V2 §8.6` | `BENCHMARK §5.1` l. 305 e §5.4 l. 347 seguem com um único “< 6 ms”; `F3-A7` l. 442 e `§9` l. 497 idem; sem orçamento por preset nem 7 ms de `capture` |
| **C14** | **FECHADO** | `SPEC-POST §9.2` (l. 506–523): bloom → sharpen → tonemap em v1 e v2 | — |
| **C15** | **PARCIAL** | `PROTOCOLO §3.7/§3.8` é normativo; `SCHEMAS §2.1` (l. 275–278) fixa variantes | `FLUXO §8.1` l. 681 ainda usa `outputs`; §8.2 l. 691 usa `output`; não há nota “pseudocódigo” em `FLUXO §8`. Impacto F5/v2 |
| **C16** | **FECHADO** | `PROTOCOLO §3.6` l. 439 e §10 l. 1231 (teste 20 riscado); `SCHEMAS §2.3` l. 328–333; `CONTRATO §8` l. 719–720 | — |
| **C17** | **FECHADO (ratificar)** | `DECISOES-F0 §1.1` (l. 46–51); `PLANO` decisão 13 (l. 21); `CONTRATO §3.8` (l. 395–416) e §8 (l. 719–720); `SPEC-TERRENO` topo e §7 (l. 599–611); `VALIDACAO §4` l. 62 | Falta apenas a ratificação do dono (`D-ESCOPO-TERRENO`) |
| **C18** | **PARCIAL** | `SCHEMAS §5` l. 408–409 e §6 l. 452; `BENCHMARK §6` l. 369 (`REF-praca-v1.json`) | `BENCHMARK §3.1` l. 194 ainda diz “projeto `ref-praca.hip`” |
| **C19** | **PARCIAL** | `SCHEMAS §1.1` l. 142 e 149–150 (8 assets + `off`) | `UI §7.4` l. 454 lista 6 + `off` com o rótulo “obra”; faltam `urban` e `whiteGround` |
| **C20** | **PARCIAL** | `FLUXO §3.2` l. 150 (`idle` também é o projeto vazio) | `UI §9.9` l. 812 e 820 ainda têm a linha “vazio” como nono estado; não há `emptyReason` |
| **C21** | **FECHADO** | `ARQUITETURA §9` l. 690 (`samples: 32`); `SCHEMAS §2.3` l. 326 | — |
| **C22** | **PARCIAL** (núcleo fechado) | `SCHEMAS §1/§1.1/§1.2` (l. 47–207); `schemas/render-settings.schema.json`; `fixtures/settings.default.json` | N06 (`PROTOCOLO §3.5` inventa `settings.preview`) e N07 (`SCHEMAS §1.2` mapeia `Project.render.quality/shadows/ground/output`, que o `FLUXO §5.2` não define) |
| **C23** | **PARCIAL** | `SCHEMAS §0` l. 21, `SPEC-GI` l. 620 e `PLANO` l. 65/75 citam a F0.16 | `grep` em `UI/FLUXO/PROTOCOLO/BENCHMARK` por `SPEC-QUALIDADE-PRESETS` ou `F0.16`: **nenhuma ocorrência**. `TRACEABILITY` l. 38 afirma o contrário |
| **C24** | **PARCIAL** | `PLANO §Primeira onda` lista F0.1–F0.24; governança e `schemas/` criados | `PLANO` l. 72 marca F0.23 “a fazer”, mas `scripts/check-render-contracts.mjs`, `render-frame-graph.json`, `tests/render/{benchmark,fixtures}` existem; `ESTADO-ATUAL` l. 40–42 diz “não entregue”. F0.24 não tem dono no registro de decisões |
| **C25** | **ABERTO** | — | `BENCHMARK §4.1` l. 240 mantém “RGB→linear→sRGB→XYZ D65→Lab”, a fórmula que a própria revisão mandou remover. `TRACEABILITY` l. 40 declara fechado |
| **C26** | **PARCIAL** | `INVENTARIO §2.1` l. 165 e §2.2 l. 295–296 anotados; `SPEC-ATMOSFERA §2.3` l. 265 corrigida | `UI §10.2` l. 845 mantém “`Delete`? Não: usar o `×`…” |

---

## 2. Contradições novas introduzidas pela consolidação

Nenhuma delas existia na F0.19; todas nascem da F0.22/F0.23 ter criado uma fonte nova sem atualizar (ou sem
reconciliar) os documentos antigos.

### N01 — A atestação de governança é falsa em 10 itens (crítico para o gate)

`TRACEABILITY.md §1` (l. 16–41) e `CHECKLIST-IMPLEMENTACAO.md §1` (l. 15–27) marcam como fechados itens cujo
documento citado não foi alterado:

| Item declarado | Documento citado | Estado real |
|---|---|---|
| C01 → `UI §7.4`, `FLUXO §5.2/§11`, `BENCHMARK` | UI l. 6; FLUXO l. 15/426/834; BENCHMARK l. 6/70/347/407 | ainda v1 |
| C03 → `FLUXO §6.1`, `BENCHMARK §3.1` | FLUXO l. 538; BENCHMARK l. 204 | ainda `outputs`/`output.path` |
| C04 → `BENCHMARK §3.1` | BENCHMARK l. 204 | request inválido |
| C05 → `UI §7.11`, `FLUXO §6.3`, `BENCHMARK §3.1/§5.1` | UI l. 608; FLUXO l. 561; BENCHMARK l. 197/298 | 3/4 valores, `ultra` |
| C07 → `BENCHMARK §4.3/§9` | BENCHMARK l. 261–274, 495–499 | [O] vs Enscape |
| C10 → `UI §7.9` | UI l. 581 | exposição herdada |
| C13 → `BENCHMARK §5.1/§5.4` | BENCHMARK l. 305/347 | < 6 ms único |
| C18 → `BENCHMARK §3.1` | BENCHMARK l. 194 | `.hip` |
| C19 → `UI §7.4` | UI l. 454 | 6 + off |
| C20 → `UI §9.9` | UI l. 812/820 | “vazio” como estado |
| C23 → UI/FLUXO/PROTOCOLO/BENCHMARK | grep: nenhuma citação | órfã nesses quatro |
| C25 → `BENCHMARK §4.1` | BENCHMARK l. 240 | fórmula antiga |

`CHECKLIST §1` ainda dá ✅ a “UI/PROTOCOLO/FLUXO/BENCHMARK usam os mesmos nomes” (item 4) e a “[O]/[P] separados”
(item 6). Ambas as verificações falham hoje. **Impacto:** o gate seria decidido com informações incorretas.
**Correção:** reclassificar como PARCIAL os itens acima e só promover a FECHADO após o diff no documento citado.

### N02 — O topo da SPEC-ATMOSFERA afirma uma propagação que não existe

`SPEC-ATMOSFERA` l. 5: “Referências de produto (`PROTOCOLO`, `UI`, `FLUXO`, `CONTRATO`, `ARQUITETURA`, `BENCHMARK`)
já apontam para a V2.” Verdadeiro para PROTOCOLO/CONTRATO/ARQUITETURA; **falso** para UI, FLUXO e BENCHMARK (N01).
Uma nota de status não pode servir de prova de propagação.

### N03 — `output.path` sobrevive no BENCHMARK contra o SCHEMAS

`BENCHMARK §3.1` l. 204: `output: { width, height, formats, path }` no mesmo request que ainda leva `scenePath`,
`atmosphere` e `quality` no topo. `SCHEMAS §6` l. 447–448 diz explicitamente: “**Não há** `scenePath`, `atmosphere`,
`quality` nem `caseId` no topo do request.” São duas instruções normativas opostas; a do BENCHMARK é a que um
implementador do harness lê primeiro.

### N04 — A “fonte única” dos orçamentos cita um documento que não contém os números

`schemas/budgets.json` l. 4: `"source": "docs/render/BENCHMARK.md §5.1/§5.4 (F0.6) e SCHEMAS.md §3.2"`. O BENCHMARK
não contém orçamento por preset (l. 305: um único `< 6 ms`), não tem `capture` a 7 ms e ainda diz “CSM 3 cascatas”
(l. 344). O arquivo espelho em `tests/render/benchmark/budgets.json` repete a citação. **Inversão de fonte:** o
derivado (budgets) está correto e o citado (BENCHMARK) está errado.

### N05 — O `case.json` do BENCHMARK não valida contra o schema novo

`BENCHMARK §2.4` (l. 159–178) não tem `preset` nem `seed`; `schemas/case.schema.json` exige ambos (e
`gitRev` é opcional). O exemplo do próprio BENCHMARK seria recusado pelo `case.schema.json` que a F0.22 publicou.
`SCHEMAS §5` (l. 405–406) lista os campos obrigatórios — inclusive `preset` e `seed` — mas não atualiza o exemplo.

### N06 — `settings.preview` existe no PROTOCOLO e não existe no SCHEMAS

`PROTOCOLO §3.5` l. 367 acrescenta ao settings:
`"preview": { "scale": 1.0, "maxWidth": 1920, "maxHeight": 1080 }`.
O `SCHEMAS §1` (l. 52–96) não tem esse bloco, `fixtures/settings.default.json` não o tem e o schema só o aceita
porque usa `additionalProperties: true`. Resultado: o campo é **silenciosamente ignorado** pelo contrato
(“campo desconhecido é ignorado”, SCHEMAS §1.3 l. 211). Ou o preview entra no schema como sessão, ou sai do exemplo
do PROTOCOLO — hoje o exemplo ensina um campo morto.

### N07 — `Project.render` continua com uma terceira forma

`SCHEMAS §1.2` (l. 195–207) mapeia `settings.shadows.*` → `Project.render.shadows`, `settings.ground.*` →
`Project.render.ground` e `output.*` → `Project.render.output`. O `FLUXO §5.2` (l. 424–446) define `ProjectRender`
com `quality{atmosphere,shadows,textures}`, `still{width,height,quality,outputs,samples,…}`, `materialOverrides` e
`skybox` — **sem** `shadows`, `ground` ou `output` no nível do projeto. É a mesma classe de problema do C22, agora
entre o schema canônico e o documento de persistência.

### N08 — A tabela reconciliada da F0.16 cita como prova as linhas que estão erradas

`SPEC-QUALIDADE §6` l. 406 cita `FLUXO.md:435` e `UI.md:608` como se já estivessem reconciliados. Essas linhas são
exatamente as que ainda têm 3 valores e default “Alta” (N01). A reconciliação é real no §7, mas a nota de §6 cria
uma referência circular que faria um leitor concluir que o FLUXO/UI já foram atualizados.

### N09 — Schemas duplicados e marcados “provisórios” depois da consolidação

`tests/render/benchmark/request.schema.json` l. 6–7: `"x-status": "provisorio-ate-F0.22"` e “deve ser substituído
quando o gate F0 congelar a fonte”. A F0.22 **já congelou** a fonte (`docs/render/schemas/job-request.schema.json`).
Além disso há duas cópias de `case.schema.json`, `request.schema.json` e `budgets.json`; o check da F0.23 compara
**somente** `budgets` e apenas campos `required` dos schemas — as fixtures de `docs/` nem são validadas contra os
schemas. O espelho pode divergir sem reprovar.

### N10 — O frame graph manda TAA para v2, o SCHEMAS usa TAA na v1

`render-frame-graph.json` → `deferred`: `taa` em `v2`. `SCHEMAS §3.2` (l. 363) e `SPEC-POST §7.3` (l. 448) dão TAA
na prévia da v1. Se o frame graph é só o caminho de captura, deve dizer isso; como está, é uma terceira resposta
para “TAA entra na v1?”.

### N11 — A F0.23 está pela metade e o portão em `--strict` reprova

Existem `scripts/check-render-contracts.mjs`, `render-frame-graph.json`, `tests/render/benchmark/*` e
`tests/render/fixtures/*`. **Não existem** `docs/render/CI.md` nem script npm; o `package.json` não tem entrada
para o check. Execução local:

- `node scripts/check-render-contracts.mjs` → 0 erros, 1 aviso, 7 pendentes, **APROVADO**;
- `node scripts/check-render-contracts.mjs --strict` → **REPROVADO** (exit 1) por
  `apps/web/src/ui/render/LiveRenderOverlay.tsx:293` (`toBlob` no caminho de render).

O aviso é conhecido e legítimo (overlay legado a ser substituído na F1), mas o gate não definiu se ele é isento.
`PLANO` l. 72 e `ESTADO-ATUAL` l. 40–42 ainda dizem que a F0.23 “não foi entregue”.

### N12 — Os orçamentos por passe somam mais que o total

`schema/budgets.json → passesMs1080p`: 2,0 + 1,5 + 2,5 + 3,0 + 6,0 + 1,0 + 1,0 = **17,0 ms**, contra
`totalPreview: 16,7`. O mesmo erro está em `BENCHMARK §5.4` (l. 341–350). Nenhum teste pega isso; o check valida
estrutura, não aritmética.

### N13 — Specs novas órfãs (F0.17, F0.20, F0.21)

`SPEC-CPU-MAPPINGS`, `SPEC-CAMERA-LENTE` e `SPEC-ILUMINACAO-ARTIFICIAL` só são citadas por `PLANO` e
`ESTADO-ATUAL`. Em especial:

- o contrato de câmera é `CONTRATO §3.7` (l. 366–385), que **não** cita `SPEC-CAMERA-LENTE`, embora a spec diga
  “define o contrato de câmera do renderer”;
- os defaults/faixas de `SCHEMAS §1.1` não citam `SPEC-CPU-MAPPINGS`, que é a fonte dos defaults de fábrica e da
  correção do rótulo `RenderQuality = 2`;
- `ESTADO-ATUAL` l. 35 registra a F0.21 como “✅ (parecer pendente)”, e nenhum documento de produto consome a spec de
  iluminação artificial (que é v2, mas deveria estar em `DESVIOS`/`DECISOES`).

---

## 3. Links e caminhos

### 3.1 Links Markdown

**0 links quebrados** em `docs/render/**` (verificação automática de todos os `[texto](alvo)`). Os três achados do
verificador são falsos positivos dentro de code spans (`IEnscape::[vtable+0xb0](…)` em `REVISAO-CONSISTENCIA` e
`SPEC-CENA-E-CAPTURA`).

### 3.2 Caminhos citados que não existem

| Caminho | Citado em | Situação |
|---|---|---|
| `docs/render/CI.md` | `PLANO` l. 72; `ESTADO-ATUAL` l. 42; `TAREFAS-F0-PENDENTES` §F0.23 | **exigido agora** (entrega da F0.23); ausente |
| `docs/render/FEATURES-PENDENTES-HESTIA.md` | `scripts/check-render-contracts.mjs` (check `features-e-flags`); `TAREFAS-F0-PENDENTES` §F0.23 | **exigido agora**; ausente. O script registra PENDENTE e diz que a F0.22 registrou o backlog no `CHECKLIST`, mas o `CHECKLIST` não tem essa tabela |
| `docs/render/enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md` | `PLANO` l. 73; `TAREFAS-F0-PENDENTES` §F0.24 | F0.24 não entregue; sem dono em `DECISOES-F0` |
| `tests/render/reference/**` (cenas, shots, regions, cases, CHANGELOG) | `BENCHMARK §6` l. 364–388 | planejado para F1/F2 — **não é erro** |
| `tests/render/contract/fixtures/` | `ARQUITETURA §5.4`; `PROTOCOLO §9.1` | planejado para F1 — não é erro |
| `scripts/compare-render.mts` | `BENCHMARK §4` l. 233; Anexo A l. 522 | planejado para F2+ — não é erro |
| `crates/render/**` (7 crates), `apps/web/src/render/**`, `renderSession.ts`, `render.worker.ts`, `renderView.css`, `i18n/areas/render-view.ts` | `ARQUITETURA`, `FLUXO`, `UI` | planejado para F1 — não é erro |

**Caminhos que passaram a existir e os documentos ainda negam:** `scripts/check-render-contracts.mjs`,
`docs/render/render-frame-graph.json` e `tests/render/*` (ver N11). A distinção “planejado” × “exigido agora” está
correta em todos os outros casos.

### 3.3 Caminhos duplicados para o mesmo artefato

- `tests/render/benchmark/budgets.json` (ARQUITETURA l. 673, BENCHMARK §6) × `docs/render/schemas/budgets.json`
  (SCHEMAS §9 l. 499). Hoje o script exige igualdade, mas o SCHEMAS ainda diz “até a F1, esta pasta é a fonte” e o
  teste/ARQ chamam a cópia de “fonte única”. Escolher uma e rebaixar a outra a espelho declarado.
- `tests/render/benchmark/{case,request}.schema.json` × `docs/render/schemas/{case,job-request}.schema.json`
  (N09).
