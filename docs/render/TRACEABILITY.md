# Rastreabilidade — revisão F0.19 → consolidação F0.22

**Task:** F0.22 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Fonte:** `REVISAO-CONSISTENCIA.md` (F0.19), itens C01–C26 e Top 10.
**Regra:** toda correção desta consolidação cita o código `Cxx` no documento que a implementa. Este arquivo é o
índice; se um item não estiver aqui, não foi tratado.
**F0.38 (amarração à matriz):** a coluna **Teste** liga cada linha a `MATRIZ-TESTES-V1.md` (`T-V1-*`; `G-*` quando
o caso é golden). `—` não significa “sem teste no projeto”: significa **linha de recurso sem teste**, listada com
dono e fase na §5. A cobertura inversa (teste sem linha) está na §6. Contagens conferidas na §6.3.

Legenda de estado: **FECHADO** · **FECHADO (normativo)** · **PARCIAL (F0.28)** · **ADIADO (v2/F6)** ·
**PENDENTE (dono no gate)**.

> **Reclassificação F0.28 (N01).** Doze itens estavam declarados FECHADOS sem que o documento citado tivesse o diff.
> A F0.28 aplicou o diff nesses documentos; até o gate conferir o arquivo citado, eles ficam **PARCIAL (F0.28)**.
> A coluna “Onde está escrito” aponta a seção que **realmente** fecha cada um; nada é promovido a FECHADO por esta
> task.

---

## 1. Contradições C01–C26

| Código | Problema (resumo) | Correção aplicada | Onde está escrito | Teste (F0.38) | Estado |
|---|---|---|---|---|---|
| **C01** | Qual spec de atmosfera é normativa | V2 + COMPLEMENTO declaradas normativas; v1 marcada histórica; referências de produto **substituídas** em UI/FLUXO/BENCHMARK | notas de topo de `SPEC-ATMOSFERA*`; `PROTOCOLO §3.5`; `UI` topo/§7.4; `FLUXO` topo/§5.2/§11; `BENCHMARK` topo/§1.3/§7; `SCHEMAS §0` | T-V1-015, T-V1-019 · G-08 | PARCIAL (F0.28) — diff aplicado; gate confere 0 citações à v1 |
| **C02** | Codec dos shaders: resolvido ou bloqueante? | Lacuna 4 fechada; nota F0.3 corrigida; `SHADER-CODEC` marcado resolvido | `SHADER-CODEC` topo; `INVENTARIO §2.1`; `SPEC-ATMOSFERA` resumo 8/§6; `TRACEABILITY` | — | FECHADO |
| **C03** | Quatro formas de pedir um still | Um schema: `output{dir,basename,width,height,formats[],samples,alpha,layers?}`; `outputs[]` no done; `output` no request em BENCHMARK/FLUXO | `SCHEMAS §2`; `PROTOCOLO` topo/§3.6; `FLUXO §6.1`; `BENCHMARK §3.1` | T-V1-006, T-V1-007 · G-03 | PARCIAL (F0.28) — diff aplicado; gate confere request |
| **C04** | Exemplo de benchmark inválido no protocolo 1.2 | Passo 2 do BENCHMARK reescrito com pins, `settings` inline, `output` canônico; sem `scenePath/atmosphere/quality` no topo | `BENCHMARK §3.1` (bloco JSON); `SCHEMAS §6`; `fixtures/still.request.json` | T-V1-006 · G-03 | PARCIAL (F0.28) — diff aplicado; gate valida o exemplo |
| **C05** | `capture` × `ultra` × `medium` | Cinco valores canônicos; `capture` ≠ alias de `ultra`; UI com “Rascunho·Alta·Ultra·Captura” e default Captura; FLUXO/BENCHMARK com 5 valores | `SCHEMAS §3`; `UI §7.11`; `FLUXO §6.3`; `BENCHMARK §3.1/§5.1`; `SPEC-QUALIDADE §6/§7` | T-V1-006, T-V1-026, T-V1-050 · G-12 | PARCIAL (F0.28) — diff aplicado; gate confere os 5 nomes |
| **C06** | F0.16 contradiz F0.13/F0.14 | 4 cascatas; PCSS 4/8/8/8/8 taps; GI off na v1; FXAA v2; TAA só prévia; BENCHMARK com CSM 4 | `SCHEMAS §3.2`; `SPEC-QUALIDADE §7`; `SPEC-GI §6.1`; `SPEC-POST §7.3`; `BENCHMARK §5.4` | T-V1-026, T-V1-035, T-V1-050 | FECHADO (F0.28 no BENCHMARK) |
| **C07** | Gate F2/F3 impossível sem Enscape | Gate local **[O]** (golden + revisão + orçamento) separado da paridade **[P]** (Windows, pós-F4); métricas vs Enscape rebaixadas para **[P]** | `BENCHMARK §4.3.1/§4.3.2/§7/§9`; `VALIDACAO §1/§2` | T-V1-058, T-V1-059, T-V1-060 [P] | PARCIAL (F0.28) — diff aplicado; gate confere nenhum [O] vs Enscape |
| **C08** | `r_captureOriginalRes` 0 × 1 | Fixado **0** em todos os protocolos; `SPEC-ATMOSFERA §5.3` corrigida | `BENCHMARK §2.1`; `SCHEMAS §6`; `SPEC-ATMOSFERA §5.3` | T-V1-040, T-V1-041, T-V1-042 | FECHADO |
| **C09** | Quem faz sRGB→linear? | Working space linear-sRGB; GBuffer `Rgba8UnormSrgb` (sRGB 8-bit) + decode EOTF exata no consumo; tint em linear | `SPEC-COLOR-MANAGEMENT §7.2/§7.3`; `CONTRATO §2.4`; `SPEC-MATERIAIS §8.1`; `SCHEMAS §0` | T-V1-024, T-V1-029, T-V1-031, T-V1-032 · G-06, G-07 | FECHADO (normativo) |
| **C10** | Still determinístico × auto-exposição | Auto off **ou** EV congelado e registrado; TAA/upscaler off; seed/frameIndex explícitos; `exposureEv` no done; UI mostra “exposição fixada para captura” e o EV | `SCHEMAS §4`; `PROTOCOLO §4.5`; `UI §7.9`; `CONTRATO §4.7`; `BENCHMARK §3.2` | T-V1-011, T-V1-012, T-V1-013 | PARCIAL (F0.28) — diff aplicado; gate confere UI §7.9 |
| **C11** | Alinhamento do blob: regra × exemplo | Exemplo corrigido: posições 0–35, padding 36–47, índices 48–59, `byteLength` 60 | `CONTRATO §3.3/§9.1` | T-V1-005 · G-04 | FECHADO |
| **C12** | `events.subscribe` ausente no `granted` | Incluído em `granted`; `render.preview` documentado | `PROTOCOLO §2.2` | T-V1-050 · G-12 | FECHADO |
| **C13** | Orçamento de atmosfera 6 × 7 ms | Por preset: ≤3/5/6/6 ms (prévia) e ≤7 ms (`capture`); gate F3 em `high`; BENCHMARK com a tabela por preset | `SCHEMAS §3.2`; `BENCHMARK §5.1/§5.4/§7`; `budgets.json`; `SPEC-ATMOSFERA-V2 §8.6` | T-V1-048 | PARCIAL (F0.28) — diff aplicado; gate confere 7 ms |
| **C14** | Ordem de pós: sharpen × bloom | Bloom antes de sharpen em v1 e v2; tonemap depois | `SPEC-POST §9.2` | T-V1-030 | FECHADO |
| **C15** | Panorama/vídeo: FLUXO × PROTOCOLO | PROTOCOLO normativo; FLUXO §8 com nota de pseudocódigo e `output` | `FLUXO §8`; `PROTOCOLO §3.7/§3.8` | — (F5) | FECHADO (F0.28) |
| **C16** | Camadas na v1 ou v2? | Contrato aceito, implementação v2; v1 recusa `layers` não vazio; teste 20 sai do gate | `CONTRATO §4.4/§8`; `PROTOCOLO §3.6/§4.4/§10`; `SCHEMAS §2.3`; `UI §7.11` | T-V1-009 | FECHADO |
| **C17** | Terreno/vegetação/água em três estados | v1 = terreno apenas; grama/água v2/F6; contrato/PLANO/VALIDACAO/BENCHMARK alinhados | `PLANO` fase/portão; `CONTRATO §3.8/§8`; `VALIDACAO §4`; `BENCHMARK §1.1`; `SPEC-TERRENO §7`; `DECISOES-F0 D-ESCOPO-TERRENO` | T-V1-038, T-V1-039 · G-10 | PENDENTE (ratificação do dono) |
| **C18** | Nome da cena `.hip` × `.json` | `REF-praca-v1.json` (e `ref-praca.hestia.json` como alias de extensão); nunca `.hip` no BENCHMARK | `BENCHMARK §3.1/§6`; `SCHEMAS §5/§6`; `fixtures/case.example.json` | T-V1-006, T-V1-007 · G-01, G-03 | PARCIAL (F0.28) — diff aplicado; gate confere §3.1 |
| **C19** | Horizontes da UI × assets | Enum com os 8 assets + `off` na UI | `SCHEMAS §1.1`; `UI §7.4` | T-V1-019 | PARCIAL (F0.28) — diff aplicado; gate confere o select |
| **C20** | “vazio” × `idle` | `idle` é estado; “vazio” é `emptyReason` (`noGeometry`/`projectionEmpty`); nona linha removida | `UI §9.9/§9.1`; `FLUXO §3.2` | — (L-14) | PARCIAL (F0.28) — diff aplicado; gate confere a matriz |
| **C21** | “1 amostra” | Trocar por `samples: 32` (ou 0) | `ARQUITETURA §9`; `SCHEMAS §2.3` | T-V1-006 | FECHADO |
| **C22** | Sem schema JSON canônico de settings | `SCHEMAS.md` + JSON Schemas + fixtures; camelCase; unidades/faixas/defaults; mapeamento `Project.render`; `settings.preview` removido e `Project.render.still` migrado | `SCHEMAS §1/§1.2`; `PROTOCOLO §3.5`; `FLUXO §5.2`; `schemas/render-settings.schema.json`; `fixtures/settings.default.json` | T-V1-006, T-V1-007, T-V1-055, T-V1-057 · G-02, G-05 | FECHADO (F0.28 no mapeamento) |
| **C23** | F0.16 órfã | Referenciada por UI/FLUXO/PROTOCOLO/BENCHMARK (topo e seções de qualidade) | `PLANO`; `SCHEMAS §0`; `UI` topo/§7.11; `FLUXO` topo/§5.2/§6.3; `PROTOCOLO §3.5`; `BENCHMARK` topo/§5.1 | T-V1-026, T-V1-050 · G-12 | PARCIAL (F0.28) — diff aplicado; gate confere as 4 citações |
| **C24** | Plano desatualizado | Tabela F0.1–F0.24 atualizada; F0.23 **entregue** (`CI.md` + npm `check:render-contracts`; `--strict` APROVADO, exit 0); F0.24 com `D-ASSETS-STREAMING` | `PLANO §Primeira onda`; `ESTADO-ATUAL`; `DECISOES-F0` | — (L-11) | FECHADO (F0.43) — reconciliação textual: `CI.md`/npm existem e o `--strict` aprova |
| **C25** | Fórmula da métrica M2 | RGB→linear→XYZ D65→Lab→ΔE2000 (sem passo `sRGB`) | `BENCHMARK §4.1` | T-V1-032, T-V1-058 · G-06 | PARCIAL (F0.28) — diff aplicado; gate confere M2 |
| **C26** | Resíduos editoriais | Pergunta do `Delete` removida; caixa de `CubePreprocess` anotada; descrições X/Z corrigidas na v1 histórica | `UI §10.2`; `INVENTARIO §2.1/§2.2`; `SPEC-ATMOSFERA §2.3` | — (editorial) | FECHADO (F0.28 no UI §10.2) |

---

## 2. Top 10 → artefato

| # | Correção | Documento(s) | Teste (F0.38) | Estado |
|---:|---|---|---|---|
| 1 | Hierarquia normativa | `SCHEMAS §0` + notas de topo das specs | — (documental; ver C01) | FECHADO |
| 2 | Schema único de request/response | `SCHEMAS §2` + `schemas/job-*.json` + `fixtures/` | T-V1-007 · G-03 | FECHADO |
| 3 | Schema de settings + taxonomia | `SCHEMAS §1/§3` + `render-settings.schema.json` | T-V1-007, T-V1-009 · G-02 | FECHADO |
| 4 | Gate local × paridade | `BENCHMARK §4.3` + `VALIDACAO` | T-V1-058, T-V1-059, T-V1-060 [P] | FECHADO |
| 5 | Escopo terreno/vegetação/água | `DECISOES-F0 D-ESCOPO-TERRENO` + PLANO/CONTRATO/VALIDACAO | T-V1-038, T-V1-039 · G-10 | PENDENTE (dono) |
| 6 | Protocolo de benchmark | `BENCHMARK §3.1` + `SCHEMAS §6` | T-V1-006 · G-03 | FECHADO |
| 7 | Cor/GBuffer | `SPEC-COLOR-MANAGEMENT §7` + CONTRATO/MATERIAIS | T-V1-024, T-V1-029, T-V1-031, T-V1-032 · G-06, G-07 | FECHADO |
| 8 | Determinismo | `SCHEMAS §4` + PROTOCOLO/UI/CONTRATO | T-V1-011, T-V1-012, T-V1-013, T-V1-014 | FECHADO |
| 9 | Backlog de decisões | `DECISOES-F0.md` | — (backlog; sem teste) | FECHADO |
| 10 | Governança/benchmark | `TRACEABILITY/DESVIOS/CHECKLIST` + `schemas/budgets.json` + fixtures | T-V1-050, T-V1-051 · G-12 | FECHADO (script de CI = F0.23) |

---

## 3. Riscos R01–R12 → dono

| Risco | Estado após F0.22 | Teste (F0.38) | Dono |
|---|---|---|---|
| R01 schema muda depois da F1 | **mitigado**: schema congelado e fixtures | T-V1-007 | ARQ |
| R02 paridade exigida sem Enscape | **mitigado**: gate local × paridade | — (regra de gate; C07) | COORD |
| R03 cena sem vegetação/água | **mitigado por escopo** (v1 = terreno) | — (escopo v1; C17/T-V1-038) | DONO/RENDER |
| R04 WebGPU/budgets web | pendente: medir F1, `budgets.json` web separado | — (L-10) | RENDER |
| R05 still não determinístico | **mitigado**: SCHEMAS §4 | T-V1-011, T-V1-012, T-V1-013 | RENDER |
| R06 contrato muda (terreno/água) | **mitigado**: D-ESCOPO-TERRENO | T-V1-038, T-V1-039 · G-10 | ARQ |
| R07 evidência em `/tmp` | pendente: `EVIDENCIAS.md`/scripts (F0.23+) | — (L-11; scripts de evidência) | COORD |
| R08 FFmpeg | adiado F5 | — (F5) | RENDER |
| R09 iGPU 4K/32 MP | pendente: baseline real | — (L-09) | RENDER |
| R10 presets divergem do Enscape | **mitigado**: 5 nomes nossos + calibração F1/F2 | T-V1-058…060 [P] | RENDER |
| R11 governança ausente | **mitigado**: 3 docs + budgets/fixtures criados | — (governança; revisão) | COORD |
| R12 docs em edição paralela | coordenador congela o snapshot | — (processo; SHA/snapshot) | COORD |

> `—` nesta tabela = risco de processo/escopo, não recurso de produto; o dono continua na última coluna. Nenhum
> risco é gate de pixel; os que têm teste usam os IDs já mapeados em `MATRIZ §7.2`.

---

## 4. Checklist de integridade

- [x] C01–C26 têm correção e local; os 12 itens de N01 ficam **PARCIAL (F0.28)** até o gate conferir o diff.
- [x] Nenhuma correção depende de um documento que não existe.
- [x] O script de CI de contratos é explicitamente **F0.23**, não desta task.
- [x] `REVISAO-CONSISTENCIA.md`, F0.17/18/20/21 e código de produção não foram alterados.
- [x] F0.38: coluna **Teste** aplicada a C01–C26 e ao Top 10; `—` resolvido na §5 (dono + fase).
- [x] F0.38: nenhum teste da matriz sem âncora documental; os sem linha `Cxx` estão na §6.1.
- [x] F0.38: contagens 60 testes / 12 goldens / 14 lacunas conferidas na matriz (F0.33 intocada).
- [ ] Ratificação do dono no gate F0.

---

## 5. Recursos sem teste — dono e fase (F0.38)

`—` na coluna **Teste** das §1–§2 significa que **nenhum `T-V1-*` cobre a linha**. Não é aprovação tácita: cada
linha abaixo tem dono e fase, e segue a regra “sem teste não fecha” do `CHECKLIST-IMPLEMENTACAO.md`.

| Recurso | Por que não tem teste | Dono | Fase | Como fecha |
|---|---|---|---|---|
| **C02** — codec de shaders | Decisão documental já resolvida (`SHADER-CODEC`); não há comportamento de render separado a medir | ARQ | F0 (gate) | Revisão do documento no gate; nenhum ID novo necessário |
| **C15** — panorama/vídeo | Contrato de F5, fora da v1 (`MATRIZ §8`); o teste nasce com o contrato de F5 | RENDER | F5 | Casos próprios de F5; não reciclar `T-V1-*` |
| **C20** — `idle` × `emptyReason` | Lacuna **L-14**: teste de estado da view não está na matriz (não é pixel de render) | UI | F1 | Adicionar em E1/E2 (L-14) ou aceitar por escrito fora do escopo de render |
| **C24** — plano/CI desatualizado | Lacuna **L-11** fechada: o wiring de CI (F0.23) entregou `CI.md` + npm e o `--strict` aprova; reconciliação textual na F0.43 — não é comportamento do renderer, por isso sem teste | COORD | F0 (gate) | ✅ F0.43 — `CI.md`/npm existem, `--strict` APROVADO (exit 0); gate confere `PLANO`/`ESTADO-ATUAL` |
| **C26** — resíduos editoriais | Correção textual (UI/INVENTARIO/spec histórica); a prova é leitura, não execução | COORD | F0 (gate) | Revisão do gate, arquivo a arquivo |
| **Top 10 #1** — hierarquia normativa | Precedência entre documentos é regra editorial; nenhum teste executa precedência | COORD | F0 (gate) | `grep` “NORMATIVO/HISTÓRICO” + revisão (`CHECKLIST §1 #1`) |
| **Top 10 #9** — backlog de decisões | Conteúdo de `DECISOES-F0.md`; verificação é revisão do dono | ARQ/COORD | F0 (gate) | Revisão do gate (`CHECKLIST §1 #11`) |

> **Riscos não são recursos de produto.** `MATRIZ §7.2` liga R01→T-V1-007, R04→L-10, R05→T-V1-011…013, R09→L-09 e
> R12→matriz/SHA; a §3 acrescenta R06→T-V1-038/039 e R10→T-V1-058…060 [P]. R02, R03, R07, R08 e R11 são de
> processo/escopo e não têm teste de comportamento; continuam sob o dono da §3.

---

## 6. Órfãos nos dois sentidos (F0.38)

### 6.1 Testes da matriz sem linha `Cxx`

Trinta e um testes nascem de `FEATURES`, `FLUXO`, `BENCHMARK` ou de spec direta, e não de uma contradição Cxx.
**Nenhum é órfão de projeto** (todos citam spec na matriz); são órfãos apenas desta tabela. Não foram inventadas
linhas Cxx para absorvê-los.

| Teste(s) | Tema | Âncora fora das linhas Cxx | Veredito |
|---|---|---|---|
| T-V1-001…004 | Contrato de cena (snapshot/delta/hashes/blob) | `CONTRATO-CENA §3–§5`; FEATURES §2 (Snapshot); G-04 | ancorado — sem Cxx |
| T-V1-008 | Job: pins, `stale_*`, `busy`, progresso | `PROTOCOLO §3.6/§3.10/§5` | ancorado — sem Cxx |
| T-V1-010 | Protocolo sem pixels | `PROTOCOLO §4.1`; `SPEC-CENA §5.1` | ancorado — sem Cxx |
| T-V1-014 | Ordem de desenho | Top 10 #8; R05; `SPEC-GI §7.7` | ancorado — Top 10, não Cxx |
| T-V1-016…018 | Atmosfera: sol/hora, exposição, nuvens | `SPEC-ATMOSFERA-V2`; C01 (V2 normativa); L-01/L-02 | ancorado — C01 indireto |
| T-V1-020…023, T-V1-025 | PBR: BRDF, F0, normal map, alpha, override | FEATURES §6.1; L-03/L-12 | ancorado — sem Cxx |
| T-V1-027, T-V1-028 | Sombras: acne e contato | `SPEC-GI §7.8`; BENCHMARK §7 F2; L-04 | ancorado — sem Cxx |
| T-V1-033, T-V1-034, T-V1-036 | Câmera: unproject, FOV, reverse-Z | FEATURES §6.4; L-05/L-12 | ancorado — sem Cxx |
| T-V1-037 | Orbit/fly | `FLUXO §9 E3`; `UI §6.1` | ancorado — sem Cxx |
| T-V1-043 | Still — integridade do arquivo | `FLUXO §9 E4`; `PROTOCOLO §5.3` | ancorado — sem Cxx |
| T-V1-044, T-V1-045 | Galeria: item/thumb e persistência | `FLUXO §5.4/§9 E5`; G-11; L-08 | ancorado — sem Cxx |
| T-V1-046, T-V1-047, T-V1-049 | Performance: prévia, sync, memória | `BENCHMARK §5.1–§5.3`; `CHECKLIST §2.2`; L-09 | ancorado — sem Cxx |
| T-V1-052…054, T-V1-056 | Migração `Project.render` | `SPEC-PROJETO-RENDER §7.2` (T-R1…T-R16); C22 indireto; L-12/L-13 | ancorado — C22 indireto |

### 6.2 Recursos sem teste

Sete linhas: **C02, C15, C20, C24, C26** (5 de 26 Cxx) e **Top 10 #1 e #9** (2 de 10). Todas na §5 com dono e
fase; nenhuma fecha gate por omissão.

### 6.3 Contagens (matriz F0.33 × rastreabilidade)

| Item | Esperado | Verificado em 2026-11-21 | Status |
|---|---:|---|---|
| Testes `T-V1-*` | 60 | 60 IDs únicos em 60 linhas da tabela principal; sem lacuna 001–060 | ✅ |
| Goldens `G-*` | 12 | 12 (`G-01…G-12`, §3 da matriz) | ✅ |
| Lacunas `L-*` | 14 | 14 (`L-01…L-14`, §6 da matriz) | ✅ |
| Linhas Cxx com teste | — | 21 de 26 | informativo |
| Linhas do Top 10 com teste | — | 8 de 10 | informativo |
| Testes sem linha Cxx | — | 31 (ancorados na §6.1) | informativo |
| Testes sem nenhuma âncora | 0 | 0 | ✅ |

> A matriz **não** foi editada pela F0.38; os números acima são a leitura do snapshot da F0.33.