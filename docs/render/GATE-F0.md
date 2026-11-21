# Gate F0 — dossiê de ratificação (F0.39)

**Task:** F0.39 (dossiê de ratificação) · **Data do snapshot:** 2026-11-21 **09:36 –03** · **Reconferência:** **09:44**
**Branch:** `feat/render-enscape-like` · **Repo:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`
**Papel:** este é o documento de **decisão** do gate F0. Ele não decide nada por conta própria: reúne as 14 pendências
de `DECISOES-F0.md` §0 em formato de leitura única, com pergunta, opções, recomendação, impacto, critério de aceite e
evidência. A assinatura é a §5.
**Natureza:** nenhuma spec, código de produção ou outro documento foi alterado; nenhum commit. Este é o único arquivo
criado por esta task.

> **Aviso de snapshot (vale para todo o documento).** O retrato principal é **09:36**; houve **reconferência às
> 09:44**, que incorporou o que fechou nesse intervalo (`CI.md` às 09:41, coluna `Teste:` às 09:39/09:40). As tasks
> **F0.23** (CI), **F0.36** (citações), **F0.37** (D2) e **F0.38** (TRACEABILITY/CHECKLIST) estavam em execução.
> Estados marcados **[em andamento]** podem mudar antes da assinatura; a §6 diz exatamente o que precisa ser
> reconferido. Números de linha de outros documentos são os do snapshot e podem deslocar. O binário `git` **não está
> no PATH** deste ambiente; `HEAD` é o declarado nas specs (`be360461`) e o commit da assinatura deve ser preenchido
> no ato.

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

### 1.2 Em andamento — retrato de 09:36, reconferido às 09:44

| Task | O que entrega | Estado no snapshot (09:44) | O que pode mudar |
|---|---|---|---|
| **F0.23** | CI de contratos + `CI.md` | `scripts/check-render-contracts.mjs` **existe**; `npm run check:render-contracts` **existe** (`package.json`); `--strict` → **APROVADO** (exit 0), 0 erro, 1 aviso isento, 6 pendentes, 7 ok; valida 8/8 fixtures contra os schemas; **`docs/render/CI.md` existe (09:41)** e documenta erro × aviso × isento × pendente. **Ressalva nova:** o próprio `CI.md §1.1` registra `cargo fmt --check` e `cargo clippy -D warnings` **REPROVANDO** no `crates/hestia-renderer` (dívida pré-existente; `cargo test` passa, 8 testes) | correção da dívida de Rust ou ressalva escrita do dono (§6.1) |
| **F0.36** | citações/evidências | em execução | linhas e referências citadas neste dossiê |
| **F0.37** | D2 | em execução; `FLUXO §10.2` ainda lista D2 como aberta (fase F1) e `UI §2` já declara palco inteiro | estado de D2 nas tabelas de decisão |
| **F0.38** | coluna `Teste:` em `TRACEABILITY`/`CHECKLIST` | **aplicada** em `TRACEABILITY` (09:39) e `CHECKLIST` (09:40); resíduo: os dois ainda dizem que falta `CI.md`/npm da F0.23 (texto de antes de 09:41) | promoção de N01 e reconciliação do C24 |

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

## 2. Brief por decisão — as 12 pendências de `DECISOES-F0 §7`

### 2.0 Sumário para ratificação em bloco

| ID | Tema em uma linha | Recomendação | Bloqueia |
|---|---|---|---|
| `D-R-BLOCO` | `Project.render` como bloco opcional do `SCHEMAS §1.2` | **A** | F1/v1 |
| `D-R-SCHEMA-BUMP` | manter `SCHEMA_VERSION` 30 ou subir para 31 | **A** (manter 30) | F1/v1 |
| `D-R-OUTPUT` | o que `Project.render.output` guarda (macro do nome?) | **B** (A é fallback) | F1/v1 |
| `D-R-HDRI-HASH` | onde fica o `hash` do HDRI | **A** (`skybox.hash?`) | F1 (D-HDRI) |
| `D-R-OVERRIDE` | forma do override persistido | **A** (`CONTRATO §3.10`) | F1/v1 |
| `D-R-VALIDACAO` | arquivo inválido: tolerar ou recusar | **A** (tolerante + fio estrito) | F1/v1 |
| `D-R-IFC` | `render` no IFC | **A** (`RenderJSON` opcional) | Não (paridade IFC) |
| `D-R-SEED` | seed de `trueNorthOffset` | **A** (graus, mesmo sentido) | Não |
| `D-R-PRESETS` | campo `presets` na v1 | **A** (só embutidos) | Não |
| `D-WEB-BUDGETS` | régua de desempenho do alvo web | **B** (própria, por pixels) | F1-W/F4 |
| `D-TEXTURA-WEB` | formato/compressão/cache de textura no web | **A** (RGBA8 + mips) | F1 web |
| `D-SHM-IPC` | transporte da prévia desktop | **A** (SHM só prévia, com regra medida) | Spike F1 |

> **Nenhuma linha tem opção “sem decisão”.** Todas as 12 são “proposta fechada com desenho pronto”; o que falta é o
> “sim” do dono (`DECISOES-F0 §0`, vocabulário `pendente de ratificação`).

### 2.1 `Project.render` — as 9 decisões `D-R-*`

#### `D-R-BLOCO` — adotar `Project.render`

- **Pergunta:** o projeto persiste ambiente, qualidade, sombras, terreno, saída e overrides num bloco **opcional**
  `Project.render`, composto pelo `SCHEMAS §1.2`?
- **Opções:** **A** bloco opcional composto (atmosfera, qualidade de projeto, sombras, terreno, output, overrides) ·
  B settings só de sessão (contradiz a decisão 2 do `PLANO`) · C a terceira forma que o `FLUXO §5.2` tinha.
- **Recomendação:** **A**.
- **Se não ratificar:** a F1 não tem onde persistir ambiente/qualidade/overrides; a decisão 2 do `PLANO`
  (“persistência no projeto”) fica sem forma e o conflito C-R1/N07 volta a ficar aberto.
- **Critério de aceite:** `SPEC-PROJETO-RENDER §8.2` itens 1–10; testes **T-R1/T-R2/T-R3** (round-trip profundo,
  desconhecido preservado, abrir a view **não** grava). Em `MATRIZ-TESTES-V1`: `T-V1-052…057`.
- **Evidência:** `DECISOES-F0 §7.1` · `SPEC-PROJETO-RENDER §2.1/§2.3/§8.2/§9` · `SCHEMAS §1.2`.
- **Bloqueia F1/v1?** **Sim.**

#### `D-R-SCHEMA-BUMP` — subir `SCHEMA_VERSION`?

- **Pergunta:** introduzir `render` mantém `SCHEMA_VERSION = 30` ou sobe para 31?
- **Opções:** **A** manter 30 (aditivo; o `spread` de `migrateProject` preserva o campo e leitor antigo ignora) ·
  B 30 → 31 com migração vazia (só se o gate exigir recusa explícita de arquivo com `render`).
- **Recomendação:** **A**.
- **Se não ratificar:** `migrateProject`/`serializeProject` ficam sem regra para arquivos com/sem `render`; T-R4 e
  T-R4b não têm qual rodar, e o C-R4 (`FLUXO §5.6`) permanece sem implementação possível.
- **Critério de aceite:** **T-R4** (continua 30, idempotente, resto idêntico); **T-R4b** só se B (nada além da versão
  muda). Em `MATRIZ-TESTES-V1`: `T-V1-054`.
- **Evidência:** `DECISOES-F0 §7.1` · `SPEC-PROJETO-RENDER §4.2/§9.1` · `FLUXO §5.6` (C-R4) · `migrate.ts`.
- **Bloqueia F1/v1?** **Sim.**

#### `D-R-OUTPUT` — o que `output` guarda

- **Pergunta:** o `output` persistido guarda só tamanho/formatos ou também a macro do nome do arquivo?
- **Opções:** **A** `width/height/formats/samples/alpha` + `dir`/`basename` efetivos, macro só de sessão (fallback se
  o `SCHEMAS` for congelado) · **B** acrescentar `basenamePattern?` **aditivo** ao `SCHEMAS` e persistir a macro ·
  C só `width/height/formats/samples/alpha` (exige ajustar o `SCHEMAS §1.2`).
- **Recomendação:** **B**; **A** é o fallback declarado. C não cumpre “a última escolha vira padrão”.
- **Se não ratificar:** a UI perde o padrão de nome (A) ou o `SCHEMAS` ganha campo sem dono (B); o C-R2 continua
  parcial e o job pode receber macro como `basename` literal.
- **Critério de aceite:** **T-R18** (8K em host web preserva, avisa e o job recusa sem clamp); `basename` obedece
  `SCHEMAS §2.3` (sem extensão); macro **nunca** vira `basename`.
- **Evidência:** `DECISOES-F0 §7.1` · `SPEC-PROJETO-RENDER §2.4/C-R2/§9` · `SCHEMAS §1.2/§2.3` · `UI §7.11`.
- **Bloqueia F1/v1?** **Sim** (bloqueia a forma).

#### `D-R-HDRI-HASH` — onde fica o `hash` do HDRI

- **Pergunta:** o `hash` BLAKE3 do HDRI mora dentro de `atmosphere.sky.skybox`?
- **Opções:** **A** `atmosphere.sky.skybox.hash?` (`blake3:…`, aditivo, mesma árvore) · B `skybox{path,hash}` de topo
  (terceira forma) · C sem hash.
- **Recomendação:** **A**.
- **Se não ratificar:** `D-HDRI` fica sem prova de identidade do arquivo; C-R3 continua parcial e o “Religar…” não
  tem como detectar que o HDRI mudou.
- **Critério de aceite:** round-trip preserva `hash`; **nenhum** `skybox` de topo; arquivo ausente → “HDRI ausente” +
  “Religar…” sem bloquear a abertura (T-V1-019).
- **Evidência:** `DECISOES-F0 §7.1` · `SPEC-PROJETO-RENDER §2.4/C-R3/§9` · `SCHEMAS §1.1/§1.2` · `FLUXO §5.5`.
- **Bloqueia F1/v1?** **Sim** (bloqueia `D-HDRI`).

#### `D-R-OVERRIDE` — forma do override persistido

- **Pergunta:** o override de material do projeto usa a forma do `CONTRATO §3.10` (com `textureMapping`) ou a do
  `pluginData`?
- **Opções:** **A** `CONTRATO §3.10` (`color`, `gloss`, `opacity`, `textureMapping`; `params` fora da v1) ·
  B `ViewMaterialOverrideData` sem `textureMapping` · C dois tipos.
- **Recomendação:** **A**; overrides de plugin continuam em `Project.plugins.viewOverrides`.
- **Se não ratificar:** C-R5 permanece real; o override do projeto e o do plugin divergem; perde-se o `textureMapping`
  que o `CONTRATO §3.10` prevê.
- **Critério de aceite:** **T-R12** (override órfão mantido + aviso `render-override-orphan`); quatro campos; **um**
  tipo só (T-V1-025/T-V1-056).
- **Evidência:** `DECISOES-F0 §7.1` · `SPEC-PROJETO-RENDER §2.1/§2.4/C-R5/§9` · `CONTRATO §3.10` · `pluginData.ts`.
- **Bloqueia F1/v1?** **Sim.**

#### `D-R-VALIDACAO` — política de arquivo inválido

- **Pergunta:** um `Project.render` inválido impede o projeto de abrir ou abre com defaults e aviso?
- **Opções:** **A** leitura de arquivo **tolerante** (default + aviso; o projeto abre) e **fio estrito** (job recusa
  sem clamp) · B recusar o projeto · C preservar o inválido sem corrigir.
- **Recomendação:** **A**; a `SPEC-PROJETO-RENDER §5.2` é a regra.
- **Se não ratificar:** o comportamento de abertura e de erro fica indefinido; T-R9/T-R10/T-R13 não têm política, e a
  F1 corre o risco de “clamp silencioso” ou de projeto que não abre por um slider corrompido.
- **Critério de aceite:** **T-R9/T-R10** (abre com issues `render-*`, sem clamp) e **T-R13** (comando atômico;
  inválido não altera o projeto).
- **Evidência:** `DECISOES-F0 §7.1` · `SPEC-PROJETO-RENDER §5.1/§5.2/§9` · `SCHEMAS §1.2`.
- **Bloqueia F1/v1?** **Sim** (bloqueia o comportamento).

#### `D-R-IFC` — `render` no IFC

- **Pergunta:** o IFC leva o bloco de render no `Pset_Hestia_Project`?
- **Opções:** **A** `RenderJSON` opcional, subconjunto portátil **sem** `output.dir` · B não levar (perda declarada,
  com aviso da UI).
- **Recomendação:** **A**.
- **Se não ratificar:** C-R6 continua real; o round-trip IFC perde a configuração de render sem que a perda esteja
  declarada na UI.
- **Critério de aceite:** **T-R16** (round-trip IFC preserva o subconjunto; `output.dir` não volta; ausência =
  `undefined`); em `MATRIZ-TESTES-V1`: `T-V1-057`.
- **Evidência:** `DECISOES-F0 §7.1` · `SPEC-PROJETO-RENDER §2.4/C-R6/§6.1/§9` · `ifcHestia.ts` ·
  `ifcImport/hestia.ts`.
- **Bloqueia F1/v1?** **Não**; bloqueia a **portabilidade/round-trip IFC** (F1/F4).

#### `D-R-SEED` — seed de `trueNorthOffset`

- **Pergunta:** como derivar `trueNorthOffset` da localização do projeto?
- **Opções:** **A** `graus(localizacao.norteVerdadeiro)`, mesmo sentido (horário a partir de +y), **sem somar 180°**;
  ausente = `0` · B `0` fixo (registrada na `SPEC-PROJETO-RENDER §9`) · C gravar no projeto ao abrir (vetada: abrir
  não escreve).
- **Recomendação:** **A**; **C nunca**.
- **Se não ratificar:** C-R7 continua real (radianos na origem × graus no `SCHEMAS`, sentido não documentado); o norte
  do render pode sair espelhado e o T-R7 fica sem critério.
- **Critério de aceite:** **T-R7** (seed determinístico com data/fuso fixos; abrir/navegar não grava); sentido
  documentado no `SCHEMAS` (T-V1-055).
- **Evidência:** `DECISOES-F0 §7.1` · `SPEC-PROJETO-RENDER §3.2 item 5/§9` · `localizacao.ts` l. 10–11 · `SCHEMAS §1.1`.
- **Bloqueia F1/v1?** **Não.**

#### `D-R-PRESETS` — presets do usuário na v1

- **Pergunta:** existe campo `presets` no `Project.render` da v1?
- **Opções:** **A** só embutidos; o campo **não existe** até a v2 — o que persiste são os valores canônicos em
  `quality.*` · B array reservado vazio já na v1.
- **Recomendação:** **A**; `D-PRESETS-USUARIO` (`DECISOES-F0 §3`) é a decisão de v2 e não deve ser recriada.
- **Se não ratificar:** cria-se campo morto (B) ou o `FLUXO §5.2`/`SCHEMAS §1.2` continuam citando `presets`
  reservado, contrariando a decisão; preset aplicado vira id/nome no arquivo sem feature que o leia.
- **Critério de aceite:** nenhum array reservado vazio; preset aplicado **não** vira id/nome no arquivo. Ao ratificar,
  remover `presets` de `FLUXO §5.2`/`§10.2` (D8) e de `SCHEMAS §1.2`.
- **Evidência:** `DECISOES-F0 §7.1` · `SPEC-PROJETO-RENDER §3.3/§9` · `FLUXO §5.1/§5.2` · `SCHEMAS §1.2`.
- **Bloqueia F1/v1?** **Não.**

### 2.2 Decisões técnicas da F1 (F0.30)

> O texto literal de ratificação das três está em `DECISOES-F0 §7.2`; o dono pode assiná-lo como está. O que a
> ratificação **não** autoriza está listado em `DECISOES-TECNICAS-F1 §4.2` (não mudar a régua desktop, não prometer
> 60 fps no web, não trocar WebGPU por WebGL2/CPU, não aceitar `image/ktx2` na v1, não criar OPFS na v1, não levar
> cena/still pelo SHM).

#### `D-WEB-BUDGETS` — orçamento do alvo web (WASM/WebGPU)

- **Pergunta:** qual régua de fps/memória/tempo vale para a prévia e o still no navegador?
- **Opções:** A paridade estrita com o desktop · **B** régua própria, medida separada e **normalizada por pixels**
  (canvas 1920×1080, escala interna em `[0,5; 1,0]`, gate ≥30 fps com escala ≥0,67 e p95 ≤33,3 ms; still/sync com
  teto de 2× o pior caso desktop; memória ≤256/≤384 MiB, aba ≤600 MiB; estouro: escala → `draft` → `maxFps=30` →
  erro claro, **nunca** WebGL2/CPU) · C sem régua de fps.
- **Recomendação:** **B**. C é explicitamente rejeitada (“prévia” sem fps não é prévia).
- **Se não ratificar:** o aceite do web v1 fica sem régua (R04/L-10); `F1-W1…W6` não têm gate e a F1 não consegue
  distinguir “lento” de “quebrado”.
- **Critério de aceite:** **F1-W1…W6** (`DECISOES-TECNICAS-F1 §1.7`): fps+p95+escala, TTF, memória, still 4K
  determinístico, degraus, 5000 px → `unsupported`. Em `MATRIZ`: `T-V1-046/049` variante web.
- **Evidência:** `DECISOES-F0 §7.2` · `DECISOES-TECNICAS-F1 §1/§1.7/§4.1` · `BENCHMARK §5.1` (nota web).
- **Bloqueia F1/v1?** **Sim** (gate F1-W; still web no F4).

#### `D-TEXTURA-WEB` — formato, compressão e cache de textura no web

- **Pergunta:** qual formato/compressão/cache de textura a v1 web usa?
- **Opções:** **A** RGBA8 + mips na v1 (`rgba8unorm-srgb` em cor, `rgba8unorm` em linear/normal; PNG/JPEG; decode no
  worker; cache por `texture.id + hash` em memória; sem KTX2/BC/ASTC/ETC2 e sem OPFS) · B KTX2/Basis já na v1 ·
  C híbrido (RGBA8 no projeto + KTX2 no catálogo), caminho de v2.1.
- **Recomendação:** **A na v1**, **C** como caminho de v2.1 com gatilho medido; **B** rejeitada na v1.
- **Se não ratificar:** não há regra de limite efetivo (`min(teto do preset, 4096, maxTextureDimension2D)`) nem de
  downscale anunciado; uma textura acima do teto falha silenciosamente ou estoura a memória, e `image/ktx2` pode
  entrar na v1 por acidente.
- **Critério de aceite:** **F1-T1…T7** (`§2.7`): 8 texturas 2K ≤256 MiB sem evicção, downscale registrado em
  `stats.textures.downscaled[]`, cache por hash, ausente/missing, NPOT, pressão sem `device.lost`, KTX2 recusado.
- **Evidência:** `DECISOES-F0 §7.2` · `DECISOES-TECNICAS-F1 §2/§2.7/§4.1` · `CONTRATO §3.5/§7.1` ·
  `SPEC-ASSETS §6.3`.
- **Bloqueia F1/v1?** **Sim** (v1 web; o orçamento de textura completa é F4).

#### `D-SHM-IPC` — transporte desktop app ↔ sidecar

- **Pergunta:** os frames de prévia viajam por memória compartilhada ou pelo WebSocket?
- **Opções:** **A** SHM transporta **só frames de prévia** (ring de 3 slots, header do `ARQUITETURA §3.8`, nome por
  env, `0600`/DACL dono, `stride` múltiplo de 256, seqlock, *latest-wins*, fallback WS anunciado) · B SHM também para
  blobs de cena (muda o protocolo) · C só WS binário (pipe/Unix socket é variante C2).
- **Recomendação:** **A**, com **regra medida**: mantém SHM se p95 de entrega ≤0,75× o do WS **e** CPU ≤0,25 core;
  senão reverte para WS. **B fica fora da v1.**
- **Se não ratificar:** o canal de prévia fica indefinido; ou se joga 237–474 MiB/s no socket (`ARQUITETURA §6.4`),
  ou se muda o contrato de blob sem decisão.
- **Critério de aceite:** **F1-S1…S8** (`§3.6`): sem tearing, A×C com ganho ≥25 %, 0 byte de pixel no WS, sem
  segmento órfão, rejeição antes do `mmap`, sync ≤3 s, fallback idêntico, latência ≤8 ms p95.
- **Evidência:** `DECISOES-F0 §7.2` · `DECISOES-TECNICAS-F1 §3/§3.4/§3.6/§4.1` · `ARQUITETURA §3.8/§6.4`.
- **Bloqueia F1/v1?** **Sim** (spike de 1–2 dias no início da F1).

---

## 3. `D-ESCOPO-TERRENO` — a decisão de produto

**Pergunta:** a v1 anuncia **grama e água**, ou entrega **terreno apenas** e deixa vegetação/água para v2/F6?

**Registro:** `DECISOES-F0 §1.1` (alias C17, F0.15 §7) · **Dono:** DONO · **Status:** FECHADA por proposta F0.22,
**ratificação do dono no gate F0**.

### 3.1 As duas opções

| | **A — v1 = terreno apenas** (recomendada) | **B — incluir grama/água na v1** |
|---|---|---|
| Escopo da v1 | Entidade `kind:"terrain"` + `ground.mode` = `project`/`plane`/`none` | Tudo de A **mais** vegetação/grama e água |
| Contrato | `CONTRATO §3.8` e `§8` já fechados; `SCHEMAS §1.2` **não tem** `water`/`vegetation`/`terrain.layers` | Exige **três** artefatos antes de qualquer código: campos `water`/`vegetation`/`terrain.layers` no contrato, **fase/portão próprios** e **caso de benchmark** (`DECISOES-F0 §1.1`) |
| Fase | F2 (terreno) / F6 (vegetação e água) | Nova fatia dentro de F1–F4 + fase/portão próprios |
| Benchmark | `BENCHMARK §1.1`: a cena de referência **não tem** vegetação/água | Precisa de cena e caso novos, com orçamento e golden próprios |
| UI | `ground.mode` + cor/roughness (`UI §7`) | Painel novo (densidade, espécies, água), estados e defaults |
| Validação | `VALIDACAO §4` lista terreno/vegetação/água como **fora** da validação | Sai de “fora”; entra em F2/F3 e no gate de paridade |
| Desvios | `DV-01` e `DV-20` registram a ausência de propósito | `DV-01`/`DV-20` são reescritos; a ausência deixa de ser desvio |
| Matriz de testes | `T-V1-038/039` cobrem terreno; §8 marca água/grama como fora da v1 | Cresce o escopo de `T-V1-038/039` + testes novos + goldens |
| Custo | **zero agora**; já está escrito em PLANO/CONTRATO/VALIDACAO/BENCHMARK | Reabrir contrato, UI, benchmark, validação e matriz **antes** da F1; risco de churn de schema durante a F1 |
| Risco | Cena do usuário com grama/água aparece sem esses elementos; mitigado por UI + `DV-01` declarado | Escopo da v1 cresce sem cena de referência, sem orçamento e sem gate — exatamente a dívida que o gate existe para evitar |

### 3.2 Recomendação: **A**

Razões, todas verificáveis nos documentos:

1. **O contrato não tem os campos.** `SCHEMAS §1.2` mapeia atmosfera, qualidade, sombras, terreno, output e overrides;
   não há `water`, `vegetation` nem `terrain.layers`. B obriga a mexer na fonte de forma antes da F1.
2. **Não há gate nem caso de benchmark.** A cena `REF-praca-v1` é piso/cubo/esfera/parede/cilindro (`MATRIZ §3`,
   G-01) e `BENCHMARK §1.1` não tem vegetação/água. Sem caso, não há critério de aceite.
3. **A infraestrutura de alpha-test pode existir no renderer, mas não é feature anunciada** (`DECISOES-F0 §1.1`).
   Implementar o passe não é o mesmo que prometer grama/água.
4. **A v1 já tem escopo suficiente:** still + galeria, orbit/fly, terreno, materiais read-only + overrides (PLANO).
   Água/grama são qualidade opcional de F6, junto com BVH/RT.

### 3.3 O que muda no plano se o dono escolher **B**

Nesta ordem, **antes de código**:

1. `SCHEMAS §1.2/§1.3` + `schemas/render-settings.schema.json` + fixtures: campos de água/vegetação/layers.
2. `CONTRATO-CENA §3.8/§8`: entidades/`terrain.layers`, parâmetros e limites.
3. `PLANO` decisão 13 + fase/portão próprios; `VALIDACAO §4` deixa de listar como fora.
4. `BENCHMARK §1.1` + caso/golden/orçamento; `MATRIZ-TESTES-V1` ganha testes e `T-V1-038/039` mudam de escopo.
5. `DESVIOS` (`DV-01`, `DV-20`) reescritos; `TRACEABILITY` R03 e `C17` mudam de estado.

> **Regra do registro:** “**Não** se declara v1 com grama/água sem esses três” (campos, fase/portão, caso de
> benchmark) — `DECISOES-F0 §1.1`. Escolher B sem 1–4 é escolher uma promessa sem critério.

**Texto de assinatura (A):** “Ratifico `D-ESCOPO-TERRENO` = **A**: a v1 entrega terreno apenas; grama e água ficam
para v2/F6, conforme `DECISOES-F0 §1.1`, `PLANO` decisão 13 e `VALIDACAO §4`.”

---

## 4. `D-APROVACAO-SPECS` — o que “aprovar” significa

**Pergunta:** o dono aprova o pacote de specs congeladas como referência normativa da v1?

**Opções:** **aprovar** · **aprovar com ressalvas** · **rejeitar**.
**Recomendação do registro:** **aprovar**, depois da propagação F0.28 (**feita**) e da F0.23 (**em andamento** —
§6.1). As ressalvas de §5/§7 não impedem a aprovação; elas passam a ser **condições registradas**, não surpresas.

### 4.1 O que a assinatura significa (e o que não significa)

1. **Congela a referência.** A versão listada em §4.2 é a que a F1 implementa. Mudar uma spec depois disso exige
   **entrada em `DESVIOS.md`** (`DV-NN`, com motivo/fase/dono) ou decisão nova com ID no `DECISOES-F0.md` — nunca
   edição silenciosa.
2. **Não é atestação de perfeição.** Aprovar aceita o pacote **com** as ressalvas registradas (C22/C24, N01 parcial,
   D2 pendente — §5.5). N01 continua “PARCIAL (F0.28)” até a conferência de diff; a aprovação não promove nada a
   FECHADO por si.
3. **Forma × comportamento.** Aprovar não transfere dono: forma de dados continua em `SCHEMAS.md`; comportamento de
   captura em `SPEC-CENA-E-CAPTURA`; atmosfera em V2+Complemento; presets em F0.16; cor em F0.18.
4. **Não amplia escopo.** Aprovar não autoriza v2/F5/F6, nem paridade Enscape/Windows, nem números de desempenho
   fora dos gates de fase.
5. **Habilita a F1 condicional.** A autorização de F1 vale nos termos da §6; o primeiro commit espera os itens verdes.

> **Mudança de spec depois da assinatura:** abrir `DV-NN` **antes** do código, atualizar `SCHEMAS`/fixtures e só então
> implementar (`DESVIOS §5`). “Quase implementar” não é desvio; é bug.

### 4.2 Specs congeladas — versão, data e papel

| Documento | Task | Data | Papel no gate |
|---|---|---|---|
| `SCHEMAS.md` (+ `schemas/`, `fixtures/`) | F0.22 | 2026-11-21 | **Normativo para forma** (nomes, tipos, unidades, faixas, defaults) |
| `CONTRATO-CENA.md` | F0.5 | 2026-11-20 | Normativo para cena, limites e comportamento do backend |
| `PROTOCOLO.md` | F0.5 | 2026-11-20 | Normativo para mensagens, erros e ciclo do job |
| `ARQUITETURA-RUST.md` | F0.5 | 2026-11-20 | Normativo para arquitetura, IPC e fronteiras |
| `SPEC-CENA-E-CAPTURA.md` | F0.2 | 2026-11-20 | Normativo para comportamento de captura |
| `SPEC-ATMOSFERA-V2.md` | F0.10 | 2026-11-21 | **Normativo para atmosfera** |
| `SPEC-ATMOSFERA-V2-COMPLEMENTO.md` | F0.11 | 2026-11-21 | **Normativo; prevalece sobre a V2 onde divergir** |
| `SPEC-QUALIDADE-PRESETS.md` | F0.16 | 2026-11-20 | **Normativo para presets** |
| `SPEC-COLOR-MANAGEMENT.md` | F0.18 | 2026-11-21 | **Normativo para cor/GBuffer** |
| `SPEC-MATERIAIS-PBR.md` | F0.12 | 2026-11-20 | Normativo para materiais/PBR |
| `SPEC-GI-RT-SOMBRAS.md` | F0.13 | 2026-11-20 | Normativo para GI/sombras da v1 |
| `SPEC-POST-AA-LENTE.md` | F0.14 | 2026-11-20 | Normativo para pós/AA/lente |
| `SPEC-TERRENO-VEGETACAO-AGUA.md` | F0.15 | 2026-11-20 | Normativo para terreno; grama/água = v2 (C17) |
| `SPEC-CPU-MAPPINGS.md` | F0.17 | 2026-11-21 | Fonte dos defaults de fábrica e rótulos |
| `SPEC-CAMERA-LENTE.md` | F0.20 | 2026-11-21 | Câmera/lente/projeção |
| `SPEC-ILUMINACAO-ARTIFICIAL.md` | F0.21 | 2026-11-21 | Parecer: v1 sem luzes; v1.5/v2 |
| `SPEC-ASSETS-TEXTURAS-STREAMING.md` | F0.24 | 2026-11-21 | Assets/texturas/streaming; orçamento de textura na F4 |
| `SHADER-CODEC.md` | F0.9 | 2026-11-20 | Formato/codec dos shaders (C02 fechado) |
| `INVENTARIO.md` | F0.1 | 2026-11-20 | Inventário/CVars de referência |
| `SPEC-ATMOSFERA.md` | F0.3 | 2026-11-20 | **Histórico** — não é fonte |
| `FLUXO.md` | F0.4 | 2026-11-20 | Comportamento/estado de produto |
| `UI.md` | F0.4 | 2026-11-20 | Campos, estados e textos da view |
| `BENCHMARK.md` | F0.6 | 2026-11-20 | Casos, orçamentos, gates de fase |
| `VALIDACAO.md` | F0.6 | 2026-11-20 | Validação local × paridade Windows |
| `DECISOES-F0.md` | F0.22/F0.35 | 2026-11-21 | **Registro único de decisões** |
| `DESVIOS.md` | F0.22 | 2026-11-21 | Desvios conscientes com dono/fase |
| `TRACEABILITY.md` | F0.22 | 2026-11-21 | Índice C01–C26 (F0.38 em andamento) |
| `CHECKLIST-IMPLEMENTACAO.md` | F0.22 | 2026-11-21 | Índice operacional do gate (F0.38 em andamento) |
| `PLANO-EXECUCAO.md` | F0.22 | 2026-11-21 | Fases, portões, modelos e regras |
| `SPEC-PROJETO-RENDER.md` | F0.29 | 2026-11-21 | **Proposta** — vira normativa com `D-R-*` ratificadas |
| `DECISOES-TECNICAS-F1.md` | F0.30 | 2026-11-21 | **Proposta** — vira normativa com `D-WEB-BUDGETS`/`D-TEXTURA-WEB`/`D-SHM-IPC` |
| `MATRIZ-TESTES-V1.md` | F0.33 | 2026-11-21 | **Proposta operacional** — 60 testes; ratificar junto |
| `REVISAO-FINAL-F0.md` · `AUDITORIA-F0.28.md` · `AUDITORIA-SHADERS.md` | F0.27/F0.31/F0.32 | 2026-11-21 | Auditorias (insumo, não norma) |

> **Título e efeito da assinatura.** `CONTRATO-CENA`, `PROTOCOLO`, `ARQUITETURA-RUST`, `FLUXO` e `UI` carregam no topo
> “proposta para o gate F0.7”. A assinatura da §5.1 é o ato que os promove a **normativos para a v1**; o texto deles
> não muda por causa disso.

**Impressão digital do snapshot** (mtime — reconferir no ato da assinatura; outros documentos podem ter mudado):

| Arquivo | mtime | Arquivo | mtime |
|---|---|---|---|
| `SCHEMAS.md` | 21/11 09:30 | `DECISOES-F0.md` | 21/11 09:34 |
| `FLUXO.md` | 21/11 09:30 | `MATRIZ-TESTES-V1.md` | 21/11 09:34 |
| `UI.md` | 21/11 09:15 | `SPEC-PROJETO-RENDER.md` | 21/11 09:32 |
| `BENCHMARK.md` | 21/11 09:32 | `DECISOES-TECNICAS-F1.md` | 21/11 09:28 |
| `PROTOCOLO.md` / `CONTRATO-CENA.md` | 21/11 09:15 | `TRACEABILITY.md` | 21/11 09:19 |
| `ARQUITETURA-RUST.md` | 21/11 00:18 | `CHECKLIST-IMPLEMENTACAO.md` | 21/11 09:16 |

---

## 5. Checklist de assinatura

> **Ratificação de 2026-11-21.** O dono aprovou o pacote de specs (5.1), ratificou terreno = **A** (5.2), aceitou
> as ressalvas (5.5) e **confirmou as 12 recomendações** de 5.3/5.4. O débito de CI da F1 fica como **corrigir
> `cargo fmt` e `cargo clippy`** (decisão 14 do `PLANO`). Falta apenas 5.6 (autorização de início da F1), condicionada
> ao CI verde.

> Marcar uma caixa = ratificar **a opção recomendada**; para escolher outra, escrever a letra ao lado. A assinatura
> vale para o snapshot de 2026-11-21 09:36 e para as versões da §4.2; se um arquivo mudar antes do ato, reconferir a
> impressão digital.

### 5.1 Aprovar o pacote de specs

- [x] **`D-APROVACAO-SPECS` = aprovar** o pacote da §4.2 como referência normativa da v1, com as ressalvas da §5.5. *(ratificado em 2026-11-21)*
- [ ] Ratificar a **hierarquia normativa** (`PLANO` decisão 12): atmosfera = V2 + Complemento; presets = F0.16;
      cor = F0.18; forma = `SCHEMAS`; captura = `SPEC-CENA-E-CAPTURA`.
- [ ] Ratificar a **`MATRIZ-TESTES-V1`** como proposta operacional (60 testes; lacunas `L-01…L-14` com dono/fase).

### 5.2 Ratificar o escopo de terreno

- [x] **`D-ESCOPO-TERRENO` = A** — v1 = terreno apenas; grama/água = v2/F6 (recomendado). *(ratificado em 2026-11-21)*
- [x] `D-ESCOPO-TERRENO` = B — incluir grama/água na v1. **Exige**, antes de código: campos no contrato, fase/portão
      próprios e caso de benchmark (`DECISOES-F0 §1.1`; §3.3 deste dossiê).

### 5.3 Ratificar as 9 decisões de `Project.render`

- [x] `D-R-BLOCO` = **A** (bloco opcional composto pelo `SCHEMAS §1.2`).
- [x] `D-R-SCHEMA-BUMP` = **A** (manter 30) · ou B (30 → 31) se o gate exigir recusa explícita.
- [x] `D-R-OUTPUT` = **B** (`basenamePattern?` aditivo) · fallback A se o `SCHEMAS` for congelado.
- [x] `D-R-HDRI-HASH` = **A** (`atmosphere.sky.skybox.hash?`).
- [x] `D-R-OVERRIDE` = **A** (`CONTRATO §3.10`, quatro campos, um tipo).
- [x] `D-R-VALIDACAO` = **A** (leitura tolerante + fio estrito).
- [x] `D-R-IFC` = **A** (`RenderJSON` opcional, sem `output.dir`).
- [x] `D-R-SEED` = **A** (graus, mesmo sentido, sem +180°; ausente = 0).
- [x] `D-R-PRESETS` = **A** (sem campo `presets` na v1; remover o reservado de `FLUXO`/`SCHEMAS`).

### 5.4 Ratificar as 3 decisões técnicas da F1

- [x] `D-WEB-BUDGETS` = **B** (régua própria, normalizada por pixels; texto literal em `DECISOES-F0 §7.2`).
- [x] `D-TEXTURA-WEB` = **A na v1** (RGBA8 + mips; KTX2/OPFS = v2.1, com gatilho medido).
- [x] `D-SHM-IPC` = **A** (SHM só prévia, com regra medida de manter/reverter).
- [x] Aceitar o texto de `DECISOES-TECNICAS-F1 §4.2`: a ratificação **não** autoriza mudar a régua desktop, prometer
      60 fps no web, trocar WebGPU por WebGL2/CPU, aceitar `image/ktx2` na v1, criar OPFS na v1, levar cena/still
      pelo SHM, mudar mensagens do protocolo 1.2 ou abrir segmento fora do padrão.

### 5.5 Aceitar as ressalvas registradas

- [x] **C22** — forma canônica fechada; resíduo declarado: o campo `presets` reservado em `SCHEMAS §1.2` e
      `FLUXO §5.2`/`§10.2` (D8) sai com `D-R-PRESETS`. Não é reabertura de desenho.
- [x] **C24** — `PLANO`/`ESTADO` refletem F0.24/F0.25/F0.28/F0.29; a F0.23 está **entregue** no snapshot
      (`CI.md` existe desde 09:41, npm existe, `--strict` verde). Resíduo: `CHECKLIST` item 15 (09:40) e
      `TRACEABILITY` C24 (09:39) ainda dizem “falta `CI.md`/npm” — reconciliação textual, não trabalho novo.
- [x] **N01 parcial** — os 12 itens de `TRACEABILITY` continuam **PARCIAL (F0.28)**; a verificação de diff é a
      `AUDITORIA-F0.28 §2` + a coluna `Teste:` da F0.38. A aprovação **não** promove nada a FECHADO sem conferência.
- [x] **D2 pendente** — `D2` (alias de `D-LAYOUT-PALCO`, `DECISOES-F0 §1`) está **FECHADA** na decisão, mas
      `FLUXO §10.2` ainda a lista como aberta; a F0.37 propaga. Não confundir com o achado homônimo `D2` da
      `AUDITORIA-SHADERS` §5 (contagem `QUALITY_MODE` 50/87 → 54/96), que é outro tema.
- [x] **F0.23/36/37/38 [em andamento]** — ciente de que esses estados podem mudar até o ato e de que a §6.4 precisa
      estar verde antes do primeiro commit de F1.

### 5.6 Autorizar F1

- [x] Autorizar o início da **F1** nos termos da §6, com o primeiro commit condicionado aos itens 6.1–6.5. *(autorizado em 2026-11-21)*
- [x] Autorizar a ordem de F1 do `ESTADO-ATUAL §3` (item 4): workspace/crates Rust → fronteiras → envelope/auth → ciclo
      do sidecar → shell da view `render` → scaffolding de benchmark. *(autorizado em 2026-11-21)*

### 5.7 Decisões de qualidade (2026-11-21)

- [x] **`D-QUALIDADE-ALVO`** — desktop é o alvo de qualidade; o web é prévia, sem promessa de paridade visual.
- [x] **`D-STILL-QUALIDADE`** — still 4K + EXR **antes** da galeria; default `capture`; teto de 256 amostras; still de
      validação em EXR; benchmark com cena pesada além da pequena. *(F1 mantém o still de fumaça 1080p como prova funcional.)*

### 5.7 Assinatura

| Campo | Preenchimento |
|---|---|
| Dono | ______________________________ |
| Data / hora | ______________________________ |
| Branch / commit | `feat/render-enscape-like` / ______________ (HEAD declarado `be360461`; `git` ausente no PATH) |
| `D-ESCOPO-TERRENO` | A ☐ · B ☐ |
| `D-APROVACAO-SPECS` | aprovar ☐ · aprovar com ressalvas ☐ · rejeitar ☐ |
| Observações | ______________________________ |

---

## 6. Condições de F1 — o que precisa estar verde antes do primeiro commit

> A F1 pode **preparar** trabalho em paralelo (workspace, fronteiras, envelope/auth, sidecar, shell da view,
> scaffolding de benchmark — ver `AUDITORIA-F0.28 §4.3`), mas o **primeiro commit** espera 6.1–6.5. O objetivo é não
> commitar código contra um contrato que ainda está mudando.

### 6.1 F0.23 — CI de contratos `--strict`

| Item | Estado em 09:44 | Condição para F1 |
|---|---|---|
| `scripts/check-render-contracts.mjs` | existe; roda sem dependências novas | permanecer verde |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO** (exit 0) — 0 erros, 1 aviso **isento** (overlay legado), 6 pendentes, 7 ok | verde no commit e em todo PR que toque `docs/render/`, `packages/*` ou `crates/render*` |
| `package.json` → `check:render-contracts` | **existe** (`--strict`) | usado no portão |
| `docs/render/CI.md` | **existe** (09:41); §1 comandos, §2 checks, §3 política do `--strict`, §1.1 estado conhecido | manter atualizado; é a prova documental do portão |
| Validação de fixtures de `docs/` contra schemas | **implementada** (8/8 válidos) | manter |
| `x-status: provisorio-ate-F0.22` | **removido** | — |
| Isenção do `LiveRenderOverlay.tsx:293` | documentada no script e no `CI.md §3`; sai sozinha na F1 | política explícita: 0 avisos **ou** isenção documentada |
| **Rust: `cargo fmt --check` / `cargo clippy -D warnings`** | **REPROVAM** no `crates/hestia-renderer` (dívida pré-existente; `cargo test` passa, 8 testes) — `CI.md §1.1` | **decisão do dono:** corrigir antes do primeiro commit de F1 **ou** aceitar por escrito como dívida com dono/prazo |

**A condição do check está cumprida; a do portão completo, não.** `CI.md` existe, o comando está no `package.json` e o
`--strict` sai com exit 0 sem aviso novo. Mas o próprio `CI.md §1.1` declara dois vermelhos de Rust **anteriores** à
F0.23 — nenhum deles nasce deste gate e nenhum foi escondido. A assinatura precisa dizer o que fazer com eles, senão
“verde” não é verdade no primeiro commit de F1 (§6.5).

### 6.2 Registro de F0.24/F0.25/F0.29

- [x] **F0.24** — `SPEC-ASSETS-TEXTURAS-STREAMING.md` entregue, com dono/critério em `D-ASSETS-STREAMING`
      (`DECISOES-F0 §3/§3.1`); registrada em `PLANO`/`ESTADO`. **Feito no snapshot.**
- [x] **F0.25** — artefatos duráveis em `/run/media/dennylson/HD_1TB/enscape-artifacts/` + extrator; registrada em
      `PLANO`/`ESTADO`. **Feito no snapshot.**
- [ ] **F0.29** — `SPEC-PROJETO-RENDER` deixa de ser “proposta” quando as 9 decisões `D-R-*` da §5.3 forem
      ratificadas; a forma oficial passa a ser a de `SCHEMAS §1.2` (não a do `FLUXO §5.2` antigo nem a de terceiros).
- [ ] **F0.30** — as três decisões já estão incorporadas em `DECISOES-F0 §7.2`; a ratificação da §5.4 as torna
      requisito de F1 (`F1-W`, `F1-T`, `F1-S`).

### 6.3 Testes mapeados

- [ ] `MATRIZ-TESTES-V1` ratificada (60 testes, `T-V1-001…060`), com dono, fase e gate por linha.
- [ ] Decisões `D-R-*` mapeadas: `T-V1-052…057` cobrem `D-R-BLOCO`/`SCHEMA-BUMP`/`OUTPUT`/`VALIDACAO`/`IFC`/`SEED`;
      `T-V1-056` cobre override órfão; `T-V1-019` cobre hash de HDRI.
- [ ] Coluna `Teste:` aplicada em `TRACEABILITY`/`CHECKLIST` pela **F0.38** (regra da `MATRIZ §7`).
- [ ] `L-11` resolvida no essencial (o `CI.md` e a entrada npm existem); os paths de teste restantes são F1. `L-12`
      (fixtures) é entrega da própria F1, não condição de assinatura.
- [ ] Lacunas `L-01…L-10` com dono/fase e sem número inventado; `L-09` (baseline de GPU) e `L-10` (orçamento web)
      viram medição de F1, não critério de assinatura.

### 6.4 Propagação documental das tasks em andamento

- [ ] **F0.36** — citações/evidências conferidas; nenhuma referência de linha usada como prova sem seção de apoio.
- [ ] **F0.37** — `D2` sai de “decisão aberta” em `FLUXO §10.2`; `UI §2` e `DECISOES-F0 §1` passam a dizer a mesma
      coisa (palco inteiro na v1; split é v2).
- [ ] **F0.38** — `TRACEABILITY`/`CHECKLIST` com a coluna `Teste:` e com os 12 itens de N01 tratados (promovidos com
      diff ou mantidos PARCIAL).
- [ ] Nenhum documento normativo citando forma antiga (`output.path`, `outputs` no request, `still{…}`,
      `skybox{path,hash}` de topo, `settings.preview`, 3 cascatas, `ref-praca.hip`) — o check da F0.23 é a prova.

### 6.5 Definição de “verde” para o primeiro commit

```bash
npm run check:render-contracts        # F0.23, --strict no package.json
npm run typecheck
npm run lint
npx vitest run
npm run build
# Rust: o hestia-renderer já tem cargo; o workspace crates/render entra na F1
cargo fmt --check --manifest-path crates/hestia-renderer/Cargo.toml
cargo clippy --manifest-path crates/hestia-renderer/Cargo.toml -- -D warnings
cargo test --manifest-path crates/hestia-renderer/Cargo.toml
```

Mais: revisão do coordenador, nenhum aviso novo além do isento documentado, e smoke visual da view quando ela
existir. **Não** são condição de F1: medir o orçamento web (F1-W), o resultado do spike SHM (F1-S) e qualquer
comparação com o Enscape (paridade, §7.2).

> **Ponto de atenção do portão (Rust).** Os comandos `cargo fmt --check`, `cargo clippy -D warnings` e `cargo test`
> do `crates/hestia-renderer` **já existem** e os dois primeiros **reprovam** por dívida pré-existente (`CI.md §1.1`).
> Para o primeiro commit de F1 não basta “estar verde no check”: a assinatura deve escolher **(a)** corrigir a
> formatação/clippy antes do commit ou **(b)** aceitar por escrito a dívida, com dono e prazo. O que não se aceita é
> declarar o portão verde ignorando dois comandos vermelhos.

---

## 7. Riscos residuais

### 7.1 O que fica registrado e com quem

| Risco | Impacto | Mitigação | Dono |
|---|---|---|---|
| **Dívida de Rust no portão** | `cargo fmt`/`clippy` reprovam no `hestia-renderer` antes da F1; “verde” fica falso | corrigir ou aceitar por escrito com dono/prazo (§6.5) | DONO/COORD |
| **C24 textual / item 15** | `CHECKLIST` (09:40) e `TRACEABILITY` (09:39) dizem “falta `CI.md`/npm”, mas `CI.md` existe desde 09:41 | reconciliar os dois textos; não é trabalho técnico | F0.38/COORD |
| **Propagação D2/D8** | `FLUXO §10.2` ainda lista D2 aberta; `D8` diz “campo `presets` reservado”, contra `D-R-PRESETS` | F0.37 propaga D2; `D-R-PRESETS` remove o reservado | F0.37/UI/ARQ |
| **N01 parcial (12 itens)** | gate aprovar com base em auditoria, não em diff | `AUDITORIA-F0.28 §2` como verificação + coluna `Teste:` (F0.38) | COORD/F0.38 |
| **C24 / status em paralelo** | `PLANO`/`ESTADO`/`CHECKLIST` divergirem durante o gate | assinatura contra o snapshot da §4.2; F0.38 sincroniza | COORD |
| **Orçamento web sem medição** | critérios absolutos `[?]`; adaptador de referência vazio | usar critérios relativos (`F1-W1`), preencher baseline em F1 (`L-09/L-10`) | RENDER |
| **Ganho do SHM incerto** | spike pode reverter para WS | regra medida de `D-SHM-IPC` (≤0,75× p95 e ≤0,25 core; senão WS) | ARQ |
| **C-R5/C-R6/C-R7 reais** | override, IFC e norte divergem se `D-R-*` não forem implementadas | ratificar A mesmo que a implementação venha depois; teste T-R12/T-R16/T-R7 | ARQ/IO |
| **Campos aditivos no `SCHEMAS`** (`basenamePattern?`, `skybox.hash?`) | risco de “terceira forma” se entrarem fora do dono | dono do `SCHEMAS` aplica; A/B explícitos, **nunca C** | ARQ |
| **Ressalvas de auditoria em specs paralelas** | `SPEC-PROJETO-RENDER §2.4` leu snapshot anterior | `DECISOES-F0 §7.3` é o estado conferido; F0.36 confere citações | F0.36 |
| **Baseline de GPU ausente** (`L-09`) | orçamento sem máquina de referência | registrar baseline em `tests/render/benchmark/baselines/` na F1 | RENDER/COORD |
| **Paridade tardia** | correção no Windows depois de F4 | fase de correção reservada (`VALIDACAO §3`); portão local verde antes | DONO/RENDER |
| **Documentos editados durante o gate** | assinatura sobre versão que já mudou | reconferir mtime da §4.2 no ato; congelar snapshot | COORD |

### 7.2 O que fica para o gate de paridade (Windows/Enscape)

Nada disto bloqueia F1–F4 e nada disto está sendo aprovado agora (`C07`, `D-GATE-LOCAL`):

- **Ambiente:** Windows com Enscape licenciado; mesma cena (`REF-praca-v1`), mesma câmera/FOV, sol/data/hora/local,
  EV manual, sem upscaler/TAA variável; 3 capturas por caso (`VALIDACAO §2.2`).
- **Métricas:** SSIM, ΔE2000, histograma, máscaras/heatmap, EV, disco solar, IoU de sombra/céu — `T-V1-058…060`.
- **Regra de material:** imagens do Enscape **fora do git**, com SHA-256 no `case.json` (`BENCHMARK §6`); nenhum
  asset proprietário no repositório.
- **Calibração:** um limite `[P]` que estoure por limitação conhecida (ex.: GI ausente na v1) é ajustado **uma vez**,
  com `CHANGELOG`; nunca por exceção em cima de um run.
- **Risco aceito:** divergência visual descoberta tarde; mitigada pela fase de correção e por não chamar nada de “v1”
  antes do gate final.

### 7.3 O que este dossiê **não** resolve

- Não mede desempenho, não roda golden e não valida imagem — isso é F1–F4.
- Não promove N01 a FECHADO nem substitui a conferência de diff.
- Não decide as ressalvas por conta própria: elas estão na §5.5 para o dono aceitar ou recusar explicitamente.
- Não altera nenhuma spec, código ou outro documento; não faz commit.

---

## 8. Ato de encerramento

1. **Ler** §2.0 (12 recomendações), §3.1 (terreno) e §4.1 (o que aprovar significa).
2. **Assinar** a §5 — em bloco para as 12 decisões técnicas; explicitamente para `D-ESCOPO-TERRENO` e
   `D-APROVACAO-SPECS`.
3. **Reconferir** a §6.1 (dívida de Rust) e a §6.4 (F0.36/37/38) antes do primeiro commit de F1.
4. Registrar o commit/data na §5.7 e arquivar este dossiê como a ata do gate F0.

> **Uma frase:** o pacote está pronto para decisão; o que resta é o “sim” do dono (14 itens, 12 com recomendação
> fechada), a reconciliação do C24 e a decisão sobre os dois vermelhos de Rust que o `CI.md` já declarou. Nenhuma
> dessas pendências exige nova pesquisa do Enscape ou nova spec; a dívida de Rust é formatação/lint, não desenho.

