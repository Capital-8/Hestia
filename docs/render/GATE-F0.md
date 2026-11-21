# Gate F0 — dossiê de ratificação (F0.39)

**Task:** F0.39 (dossiê de ratificação) · **Data do snapshot:** 2026-11-21 **09:36 –03**
**Branch:** `feat/render-enscape-like` · **Repo:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`
**Papel:** este é o documento de **decisão** do gate F0. Ele não decide nada por conta própria: reúne as 14 pendências
de `DECISOES-F0.md` §0 em formato de leitura única, com pergunta, opções, recomendação, impacto, critério de aceite e
evidência. A assinatura é a §5.
**Natureza:** nenhuma spec, código de produção ou outro documento foi alterado; nenhum commit. Este é o único arquivo
criado por esta task.

> **Aviso de snapshot (vale para todo o documento).** As tasks **F0.23** (CI), **F0.36** (citações), **F0.37** (D2) e
> **F0.38** (TRACEABILITY/CHECKLIST) estavam em execução às 09:36. Estados marcados **[em andamento]** podem mudar
> antes da assinatura; a §6 diz exatamente o que precisa ser reconferido. Números de linha de outros documentos são
> os do snapshot e podem deslocar. O binário `git` **não está no PATH** deste ambiente; `HEAD` é o declarado nas
> specs (`be360461`) e o commit da assinatura deve ser preenchido no ato.

**Como ler em 5 minutos:** §1 (estado) → §2 (as 12 decisões técnicas, recomendações já prontas) → §3 (`D-ESCOPO-TERRENO`)
→ §4 (`D-APROVACAO-SPECS`) → §5 (assinar). Só duas decisões exigem julgamento de produto; as outras 12 têm
recomendação fechada e podem ser ratificadas em bloco.

---

## 0. Contagem e leitura de bloqueio

`DECISOES-F0.md` §0 registra **14 pendências de ratificação**: 12 novas em §7.1/§7.2 (9 `D-R-*` + 3 técnicas de F1) e
2 pré-existentes em §5 (`D-ESCOPO-TERRENO`, `D-APROVACAO-SPECS`).

| Grupo | IDs | Bloqueia a fase? |
|---|---|---|
| `Project.render` (6) | `D-R-BLOCO`, `D-R-SCHEMA-BUMP`, `D-R-OUTPUT`, `D-R-HDRI-HASH`, `D-R-OVERRIDE`, `D-R-VALIDACAO` | **Sim** (F1/v1) |
| Técnicas de F1 (3) | `D-WEB-BUDGETS`, `D-TEXTURA-WEB`, `D-SHM-IPC` | **Sim** (F1-W / F1 do web / spike do desktop) |
| `Project.render` sem bloqueio (3) | `D-R-IFC`, `D-R-SEED`, `D-R-PRESETS` | **Não** (IFC bloqueia só a paridade IFC) |
| Dono, pré-existentes (2) | `D-ESCOPO-TERRENO`, `D-APROVACAO-SPECS` | **Sim** (gate/v1) |

**Duas contagens que não se contradizem.** “9 bloqueiam a fase” refere-se às **9 novas** que bloqueiam a fase indicada
(6 `D-R-*` + 3 técnicas). Somando as 2 pré-existentes, **11 das 14** têm “bloqueia = sim”; as outras 3 não bloqueiam.
O que o dono precisa enxergar é a diferença entre **bloquear a fase F1** e **bloquear a assinatura do gate** — a §6
separa as duas coisas.

---

## 1. Resumo do estado

### 1.1 Entregue até a F0.35

| Bloco | Tasks | Entrega verificável |
|---|---|---|
| Mapeamento do Enscape | F0.1, F0.2, F0.3, F0.9, F0.10, F0.11 | `INVENTARIO`, `SPEC-CENA-E-CAPTURA`, `SPEC-ATMOSFERA` (histórica), `SHADER-CODEC`, `SPEC-ATMOSFERA-V2` + `COMPLEMENTO` (normativas) |
| Especificação técnica | F0.12–F0.18, F0.20, F0.21, F0.24 | materiais/PBR, GI/sombras, pós/AA/lente, terreno, presets, CPU mappings, cor, câmera/lente, iluminação artificial, assets/texturas/streaming |
| Produto e arquitetura | F0.4, F0.5, F0.6 | `FLUXO`, `UI`, `ARQUITETURA-RUST`, `CONTRATO-CENA`, `PROTOCOLO`, `BENCHMARK`, `VALIDACAO` |
| Consolidação e governança | F0.22, F0.28, F0.31–F0.35 | `SCHEMAS` + `schemas/` + `fixtures/` como fonte de **forma**; `DECISOES-F0`, `TRACEABILITY`, `DESVIOS`, `CHECKLIST`; propagação documental; auditorias; `MATRIZ-TESTES-V1`; 12 decisões incorporadas |
| Extração reproduzível | F0.25 | `/run/media/dennylson/HD_1TB/enscape-artifacts/` (`MANIFEST.md`, 430 shaders, strings) + `scripts/dev/extract-enscape.py` |
| Propostas para o gate | F0.29, F0.30, F0.33 | `SPEC-PROJETO-RENDER` (`Project.render`), `DECISOES-TECNICAS-F1` (web/textura/SHM), `MATRIZ-TESTES-V1` (60 testes) |

**Estado dos 26 itens de consistência:** a `AUDITORIA-F0.28.md` §2 mediu **23 FECHADO · 1 FECHADO (ratificar) · 2
PARCIAL · 0 ABERTO**. A F0.34 aplicou as correções R2/R3/R4/R6 dessa auditoria. As ressalvas que sobrevivem estão na
§5 e na §7: **C22** (resíduo do campo `presets`), **C24** (F0.23), **N01 parcial** (12 itens aguardando conferência de
diff) e **D2** (propagação do layout). Nada disso é reabertura de pesquisa.

### 1.2 Em andamento — retrato de 09:36

| Task | O que entrega | Estado no snapshot | O que pode mudar |
|---|---|---|---|
| **F0.23** | CI de contratos + `CI.md` | `scripts/check-render-contracts.mjs` **existe**; `npm run check:render-contracts` **existe** (`package.json`); `--strict` → **APROVADO**, 0 erro, 1 aviso isento, 6 pendentes, 7 ok; valida 8/8 fixtures contra os schemas; **`docs/render/CI.md` ainda ausente**, embora o próprio script a cite (§3) | `CI.md` pode aparecer; a política de isenção já está implementada no script |
| **F0.36** | citações/evidências | em execução | linhas e referências citadas neste dossiê |
| **F0.37** | D2 | em execução; `FLUXO §10.2` ainda lista D2 como aberta (fase F1) e `UI §2` já declara palco inteiro | estado de D2 nas tabelas de decisão |
| **F0.38** | coluna `Teste:` em `TRACEABILITY`/`CHECKLIST` | em execução; `TRACEABILITY` (09:19) e `CHECKLIST` (09:16) ainda sem a coluna | promoção de N01 e mapeamento Cxx → `T-V1-*` |

> **Regra de assinatura:** nenhum item **[em andamento]** é base de aprovação. A §6.4 lista o que precisa estar
> fechado antes do primeiro commit de F1. Se a assinatura acontecer antes disso, ela vale para o **pacote
> documental**, não para o estado operacional.

### 1.3 O que o gate aprova — e o que não depende dele

**O gate aprova:**

1. o **pacote de specs congeladas** da §4 como referência normativa da v1 (forma em `SCHEMAS`; comportamento em
   `CONTRATO`/`PROTOCOLO`/`SPEC-CENA`; atmosfera em V2+Complemento; presets em F0.16; cor em F0.18);
2. as **14 ratificações** da §2–§4, com as ressalvas declaradas;
3. a **autorização condicional de F1**, nos termos da §6.

**O gate não aprova (e não deveria):**

- **paridade visual com o Enscape** — `C07`/`D-GATE-LOCAL`: portão separado, Windows, pós-F4; nenhum teste `local`
  depende de imagem do Enscape (`MATRIZ-TESTES-V1` §5, `T-V1-058…060`);
- **números de desempenho** — os orçamentos são critério de aceite de F1/F2/F3/F4 e do gate web `F1-W`; o gate F0 só
  congela a régua, não a mede;
- **escopo de v2/F5/F6** — grama/água, camadas, GI/RT, vídeo, presets de usuário e luzes artificiais seguem adiados
  com dono e fase (`DECISOES-F0 §3`, `DESVIOS`);
- **reabertura de pesquisa** — não há nova extração do Enscape a fazer para assinar.

**O que não depende deste gate:** o gate de paridade (Windows/Enscape), a captura de referência do Enscape, os casos
`[P]` (`T-V1-058…060`), a calibração visual de F2–F4 e todo o escopo de v2/F5/F6.

---

<!-- F0.39:CONTINUA -->
