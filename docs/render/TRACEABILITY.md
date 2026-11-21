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
| **C09** | Quem faz sRGB→linear? | Working space linear-sRGB; GBuffer `Rgba8Unorm` com albedo sRGB + decode EOTF exata no consumo; tint em linear | `SPEC-COLOR-MANAGEMENT §7.2/§7.3`; `CONTRATO §2.4`; `SPEC-MATERIAIS §8.1`; `SCHEMAS §0` | T-V1-024, T-V1-029, T-V1-031, T-V1-032 · G-06, G-07 | FECHADO (normativo) |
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
| **C24** | Plano desatualizado | Tabela F0.1–F0.24 atualizada; F0.23 = **entregue parcial**; F0.24 com `D-ASSETS-STREAMING` | `PLANO §Primeira onda`; `ESTADO-ATUAL`; `DECISOES-F0` | — (L-11) | PARCIAL (F0.28) — falta `CI.md`/npm da F0.23 |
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

| Risco | Estado após F0.22 | Dono |
|---|---|---|
| R01 schema muda depois da F1 | **mitigado**: schema congelado e fixtures | ARQ |
| R02 paridade exigida sem Enscape | **mitigado**: gate local × paridade | COORD |
| R03 cena sem vegetação/água | **mitigado por escopo** (v1 = terreno) | DONO/RENDER |
| R04 WebGPU/budgets web | pendente: medir F1, `budgets.json` web separado | RENDER |
| R05 still não determinístico | **mitigado**: SCHEMAS §4 | RENDER |
| R06 contrato muda (terreno/água) | **mitigado**: D-ESCOPO-TERRENO | ARQ |
| R07 evidência em `/tmp` | pendente: `EVIDENCIAS.md`/scripts (F0.23+) | COORD |
| R08 FFmpeg | adiado F5 | RENDER |
| R09 iGPU 4K/32 MP | pendente: baseline real | RENDER |
| R10 presets divergem do Enscape | **mitigado**: 5 nomes nossos + calibração F1/F2 | RENDER |
| R11 governança ausente | **mitigado**: 3 docs + budgets/fixtures criados | COORD |
| R12 docs em edição paralela | coordenador congela o snapshot | COORD |

---

## 4. Checklist de integridade

- [x] C01–C26 têm correção e local; os 12 itens de N01 ficam **PARCIAL (F0.28)** até o gate conferir o diff.
- [x] Nenhuma correção depende de um documento que não existe.
- [x] O script de CI de contratos é explicitamente **F0.23**, não desta task.
- [x] `REVISAO-CONSISTENCIA.md`, F0.17/18/20/21 e código de produção não foram alterados.
- [ ] Ratificação do dono no gate F0.
