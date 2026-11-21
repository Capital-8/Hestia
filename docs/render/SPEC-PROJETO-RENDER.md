# `Project.render` — persistência do render no modelo Hestia (F0.29)

**Task:** F0.29 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Status:** **PROPOSTA** — o desenho abaixo propõe fechar a lacuna **F26-L1** (`FEATURES-PENDENTES-HESTIA.md §7`) e
depende de ratificação do dono no gate F0. **Não implementa código** e **não substitui** nenhum documento normativo.
**Fonte da forma dos dados:** [`SCHEMAS.md §1/§1.2`](SCHEMAS.md). Este documento é dono apenas de **onde o bloco
vive, como é lido/gravado/migrado e o que é projeto × sessão**. Se houver divergência com outro documento, ela está
registrada em §2.4 como conflito (com o estado de cada um em 2026-11-21) — nenhuma terceira forma é inventada aqui.

**Irmãos consultados:** [`SCHEMAS.md`](SCHEMAS.md) (forma), [`CONTRATO-CENA.md`](CONTRATO-CENA.md) (cena e overrides),
[`FLUXO.md`](FLUXO.md) (produto e persistência), [`ARQUITETURA-RUST.md`](ARQUITETURA-RUST.md) (fronteira TS/Rust),
[`UI.md`](UI.md) (campos), [`DECISOES-F0.md`](DECISOES-F0.md) (registro de decisões),
[`REVISAO-FINAL-F0.md`](REVISAO-FINAL-F0.md) (N06/N07), [`FEATURES-PENDENTES-HESTIA.md`](FEATURES-PENDENTES-HESTIA.md)
(F26-L1).

---

## 0. Resumo executivo

1. **Hoje não existe `Project.render`.** O projeto persiste `schemaVersion: 30`, mas settings de render só existem no
   fio (`render.settings.set` + `settings` inline no job). Fechar e reabrir o projeto perde atmosfera, qualidade,
   sombras, terreno, saída e overrides.
2. **Proposta:** `Project.render?: ProjectRender`, campo opcional no topo do `Project`, irmão de `graphics`/`view3d`.
   Quando presente, é um **objeto completo** (semântica *replace*) cujos subobjetos têm exatamente a forma de
   `SCHEMAS §1`: `atmosphere`, `quality` (subconjunto persistido), `shadows`, `ground`, mais `output` (padrões) e
   `materialOverrides`.
3. **Projeto × sessão:** atmosfera/exposição do usuário, qualidade de projeto, sombras, terreno, padrões de saída e
   overrides persistem. Câmera, qualidade de prévia, escala de prévia, TAA, limite de FPS, painel, safe frame, job e o
   **EV adaptado em tempo real** ficam na `RenderSession` e nunca entram no arquivo.
4. **Opcional na leitura, completo na escrita:** arquivo sem `render` abre igual e não é sujado; a semeadura é em
   memória (FLUXO §5.2). A primeira alteração real grava o bloco completo. Campo desconhecido é preservado.
5. **Duas versões independentes:** `schemaVersion` versiona o **arquivo**; `Project.render.version` versiona o
   **bloco**. Como `render` é **aditivo opcional** (ausente = comportamento antigo), a recomendação é **não subir**
   `SCHEMA_VERSION`; se o gate exigir que uma versão antiga **recuse** o arquivo, sobe 30 → 31 com migração vazia
   (`D-R-SCHEMA-BUMP`).
6. **O backend nunca lê `Project.render`:** o host projeta o bloco + sessão para o `settings` canônico do job
   (`SCHEMAS §1`), calcula `settingsHash` e envia inline (`CONTRATO §4.7`). O job não altera o projeto.

---

## 1. Estado atual

### 1.1 O que o `Project` persiste hoje

`Project` está em `packages/model/src/types.ts` (l. 1047–1136). O arquivo é um único JSON com:

| Grupo | Campos | Regra atual |
|---|---|---|
| Núcleo obrigatório | `schemaVersion`, `name`, `levels`, `materials`, `wallTypes`, `floorTypes`, `slabTypes`, `ceilingTypes`, `roofTypes`, `stairTypes`, `rampTypes`, `tiposGuardaCorpo`, `openingTypes`, `elements`, `nextOrder`, `defaults`, `settings`, `views` | `migrateProject` recusa arquivo sem `elements`/`wallTypes`/`levels`/`materials`/`openingTypes` (`migrate.ts` l. 339) |
| Tipos opcionais | `componentFamilies`, `componentGroups`, `catalog`, `openingProfiles`, `perfisNorma`, `mullionTypes`, `curtainPanelTypes`, `columnTypes`, `beamTypes`, `footingTypes`, `gridTypes`, `roomCategories`, `colorSchemes` | ausente = padrões por leitura |
| Dados de projeto opcionais | `localizacao`, `copyLinks`, `graphics`, `view3d`, `sectionGraphics`, `plugins`, `furniture`, `view3dPoints`, `sheets`, `grids`, `areaPlans`, `dxfLayers`, `thumbnail` | ausente = nenhum/padrão; campos aditivos |
| **Render** | **não existe** | — |

- **`schemaVersion`** é `SCHEMA_VERSION = 30` (`types.ts` l. 47). Cada mudança de esquema acrescenta uma entrada em
  `migrations` (`migrate.ts` l. 33–303) que leva `n → n+1`; o cabeçalho de `types.ts` (l. 42–46) documenta o que entrou
  em cada versão. O padrão do repositório é: **campo novo com migração testada** (`docs/01-ARQUITETURA.md` l. 53;
  `docs/04-ROTEIRO.md` l. 68).
- **Leitura:** `migrateProject(raw)` (`migrate.ts` l. 310–343) valida o objeto, recusa `schemaVersion` ausente ou
  maior que o do programa (`SchemaError`), aplica a cadeia de migrações, acrescenta defaults de `createEmptyProject()`
  e normaliza materiais/malhas. O `spread` de `...p` preserva campos de topo desconhecidos em tempo de execução,
  embora o tipo `Project` não os declare.
- **Gravação:** `serializeProject` (`packages/model/src/meshArrays.ts` l. 154) é o ponto único (Salvar, autosave,
  biblioteca); grava JSON com malhas como arrays. Não há arquivo lateral de settings.
- **`Project.settings`** (`types.ts` l. 918–973) é configuração **do editor** (tolerância de junção, etiquetas,
  cotas, unidades, famílias). **Não é** settings de render.
- **`Project.view3d`** (`graphics.ts` l. 120–138) é a vista 3D do editor (estilo, sol azimute/elevação, sombras de
  viewport). **Não é** a atmosfera do renderizador; reutilizá-lo criaria uma segunda fonte de verdade para sol e sombra.
- **`Project.thumbnail`** é o card da tela inicial (FLUXO §5.1) e **não** é still do render.
- **`Material`** (`types.ts` l. 66–91) é o material do projeto: `id`, `name`, `color`, `hatch`, `gloss`, `opacity`,
  `cost`, `unit` e blocos opcionais (`identidade`, `graficos`, `aparencia`, `fisico`, `termico`, `category`). Os
  overrides do render são uma camada **por cima** dele (`CONTRATO §3.10`) e não alteram esse registro; o export/import
  de materiais continua levando só o material do projeto.

### 1.2 Onde os settings de render estão hoje

- **Somente no fio.** `RenderSettings` é definido em `SCHEMAS §1` (l. 47–96), validado por
  `docs/render/schemas/render-settings.schema.json` e exemplificado em `docs/render/fixtures/settings.default.json`.
  Ele viaja inteiro em `render.settings.set` e é repetido inline em cada job (`SCHEMAS §2.1`, `CONTRATO §4.7`).
- **Não há tipo `RenderSettings` implementado** no TS nem no Rust; a F0.22 publicou o schema e a fixture, e a F1 cria
  os dois lados (`enscape-like/SPEC-CPU-MAPPINGS.md` registra a ausência; `ARQUITETURA-RUST.md §5.4` exige paridade).
- **Consequência:** atmosfera, qualidade, sombras, terreno, padrões de saída e overrides não sobrevivem a fechar o
  projeto. A decisão de produto “presets no projeto” (`FLUXO §5.1`, `DECISOES-F0 D-PRESET-MAPA`) não se cumpre.
  É o bloqueador **F26-L1**, registrado em `FEATURES-PENDENTES-HESTIA.md` l. 420 e 438.

### 1.3 Onde `render` deve viver

No **topo do `Project`**, como campo opcional, ao lado de `graphics`, `view3d` e `sectionGraphics`:

```ts
// proposta — NÃO implementar nesta task
export interface Project {
  // … campos atuais …
  /** Settings de render persistidos; ausente = sem configuração salva (semeadura em memória). */
  render?: ProjectRender;
}
```

O bloco fica fora de `elements`, fora de `materials` e fora de `Project.settings`: é documento de produto, não cena,
não material e não preferência do editor. Isso segue `SCHEMAS §1.2` (l. 193–207) e `ARQUITETURA-RUST.md §5.1`
(l. 427: “store, undo/redo, `Project.render`, persistência, migração” é responsabilidade do TS).

---

## 2. Contrato proposto

### 2.1 Forma: composição por referência, sem redefinir campos

`ProjectRender` **não redefine** nenhum campo de `SCHEMAS §1`. A forma é uma composição:

```ts
/** Pseudocódigo de composição. O dono dos campos, tipos, unidades, faixas e defaults é SCHEMAS §1/§1.1. */
interface ProjectRender {
  /** Versão do bloco. Alinhada inicialmente a `settings.version` (hoje 1), mas evolui com o bloco. Ver §4. */
  version: 1;

  /** SCHEMAS §1 — bloco `atmosphere` inteiro (tempo, local, sol, nuvens, vento, névoa, céu, exposição, grade). */
  atmosphere: RenderSettings['atmosphere'];

  /** SCHEMAS §1.2 — só as chaves persistidas de `quality`. */
  quality: Pick<RenderSettings['quality'],
    'atmosphere' | 'shadows' | 'textures' | 'capture' | 'denoise'>;

  /** SCHEMAS §1 — bloco `shadows` inteiro. */
  shadows: RenderSettings['shadows'];

  /** SCHEMAS §1 — bloco `ground` inteiro. */
  ground: RenderSettings['ground'];

  /** SCHEMAS §1.2/§2.3 — padrões de saída; o job sempre envia o valor efetivo. Ver §2.4/C-R2 e D-R-OUTPUT. */
  output: Pick<RenderOutput, 'width' | 'height' | 'formats' | 'samples' | 'alpha'> & {
    /** Pasta de destino; dependente da máquina (desktop). Ausente no web ou quando nunca escolhida. */
    dir?: string;
    /** Nome-base literal; ausente = gerado no job. Macro de nome é sessão/UI (C-R2). Se D-R-OUTPUT=B, entra `basenamePattern?`. */
    basename?: string;
  };

  /** CONTRATO §3.10 — substituições por id de material. Ver §2.4/C-R5. */
  materialOverrides: Record<Id, RenderMaterialOverride>;
}
```

Regras de composição:

1. **Nada de `still`, `quality` duplicado, `skybox` de topo, `presets` solto.** Essas formas do `FLUXO §5.2` **eram**
   conflitos (C-R1/C-R3, fechados pela F0.28 — ver §2.4); `presets` é tratado em `D-R-PRESETS`; a forma canônica é `SCHEMAS §1.2`.
2. **`atmosphere` tem o mesmo conteúdo nos dois lados** (projeto e fio), conforme `SCHEMAS §1.2` l. 206–207.
3. **`quality` persistido é o subconjunto de projeto.** `preview`, `temporalAA` e `maxFps` são de sessão e **nunca**
   aparecem no arquivo (`SCHEMAS §1.2` l. 199).
4. **`output` é padrão, não resultado.** O job envia `width/height/formats/samples/alpha/dir/basename` efetivos; o
   projeto guarda o que o usuário escolheu como padrão (`SCHEMAS §1.2` l. 202). `output` não tem `layers` na v1
   (`layers` não vazio = `unsupported_feature`, `SCHEMAS §2.3`).
5. **`materialOverrides` não entra em `settings`** (`SCHEMAS §1.2` l. 203) e não altera `Project.materials`
   (`CONTRATO §3.10` l. 457–460).

> **Nota sobre o `version` do bloco.** `SCHEMAS §1.2` não lista `settings.version` no mapeamento; o `version: 1` de
> `ProjectRender` é metadado **do bloco** (não um campo de settings) e existe para o bloco poder viajar sozinho no
> `RenderJSON` do IFC e evoluir sem depender do `schemaVersion` do arquivo. Se o gate rejeitar, o fallback é não ter
> `version` próprio e usar só `schemaVersion`; não é uma terceira forma de settings. Ratificação em `D-R-BLOCO`.

### 2.2 Projeto × sessão

| Dado | Onde vive | Vai para o arquivo? | Fonte |
|---|---|---:|---|
| `atmosphere.*` (tempo, local, sol, lua, estrelas, nuvens, vento, névoa, céu, exposição, grade) | `Project.render.atmosphere` | **Sim** | `SCHEMAS §1.2` l. 197 |
| `quality.atmosphere`, `quality.shadows`, `quality.textures`, `quality.capture`, `quality.denoise` | `Project.render.quality` | **Sim** | `SCHEMAS §1.2` l. 198 |
| `shadows.*` | `Project.render.shadows` | **Sim** | `SCHEMAS §1.2` l. 200 |
| `ground.*` | `Project.render.ground` | **Sim** | `SCHEMAS §1.2` l. 201 |
| Padrões de `output` (`width`, `height`, `formats`, `samples`, `alpha`; `dir`/`basename` quando definidos) | `Project.render.output` | **Sim** (com ressalvas de portabilidade) | `SCHEMAS §1.2` l. 202 |
| `materialOverrides` | `Project.render.materialOverrides` | **Sim** | `SCHEMAS §1.2` l. 203; `CONTRATO §3.10` |
| Preset aplicado (ex.: `capture` em `quality.capture`) | `Project.render.quality.*` (valores canônicos que o preset define) | **Sim**, como valores; não como id/nome | `SCHEMAS §1.2`; `SCHEMAS §3` |
| Presets embutidos (`draft`…`capture`) | Código; aplicam patch nos blocos persistidos | Não (o **valor aplicado** persiste em `quality.*`) | `FLUXO §5.1`; `SCHEMAS §3` |
| Presets do usuário | v2 (`D-PRESETS-USUARIO`) | Não na v1 | `DECISOES-F0 §3` |
| `quality.preview` (Rascunho/Equilibrada/Alta) | `RenderSession` | **Não** | `SCHEMAS §1.2` l. 199 |
| `quality.temporalAA`, `quality.maxFps` | `RenderSession` | **Não** | `SCHEMAS §1.2` l. 199 |
| Escala da prévia (`previewScale`) | `RenderSession` | **Não** | `UI §7.10` |
| `camera` (pose, `fovY`, projeção, `near`/`far`) | `RenderSession` (+ `sessionStorage`) | **Não** | `DECISOES-F0 D-CAMERA-PERSISTE`; `CONTRATO §3.7` |
| EV **adaptado em tempo real** / estado de convergência da prévia | `RenderSession` | **Não** | `SCHEMAS §4` (o EV efetivo do still vai no `done`) |
| `exposure.auto/target/ev/adaptationSpeed` (escolha do usuário) | `Project.render.atmosphere.exposure` | **Sim** | `SCHEMAS §1.2` l. 197; `UI §7.9` |
| `navMode`, painel, safe frame, filtros da galeria | `RenderSession` | **Não** | `FLUXO §3.1` |
| Job, progresso, `outputs[]`, `settingsHash`, `exposureEv` do done | `RenderSession` / galeria | **Não** | `CONTRATO §4.7`; `FLUXO §5.4` |
| Miniatura do projeto | `Project.thumbnail` | Sim, mas **não é render** | `FLUXO §5.1` |

> **Presets (esclarecimento).** O preset escolhido **não** é gravado como um id/nome separado: o que persiste são os
> valores canônicos que ele aplicou em `quality.*` (e, se o preset tocar atmosfera, em `atmosphere.*`). Isso cumpre a
> decisão 2 do PLANO (“presets no projeto”) sem criar um campo `presets` que ninguém lê; presets nomeados do usuário
> são `D-PRESETS-USUARIO` (v2).

> **Exposição (esclarecimento).** A task fala em “exposição de prévia” como sessão. O que é sessão é o **valor
> adaptado** que a prévia converge e o estado transitório de adaptação; a **escolha** (`auto`, `target`, `ev`,
> `adaptationSpeed`) é configuração de atmosfera e persiste (`SCHEMAS §1.2`; `UI §7.9`: “a exposição do still usa o
> mesmo estado da prévia; não há ‘exposição de captura’ separada na v1”). O still com `deterministic:true` congela ou
> registra o EV efetivo (`D-EXPOSICAO-STILL`; `SCHEMAS §4`), sem gravar esse EV no projeto.

### 2.3 Invariantes do bloco

1. **Documento de produto × objeto de fio.** `Project.render` é o que o usuário escolheu; `settings` é o objeto
   completo enviado no job. O host projeta um no outro; o backend **não lê** `Project.render` (`SCHEMAS §1.2` l. 206).
2. **Sem mutação pelo job.** Nenhum job grava cena, câmera, settings ou `Project.render` (`CONTRATO §4.7` regra 8;
   `ARQUITETURA-RUST.md` l. 338).
3. **Sem caminho absoluto em campo compartilhável.** `output.dir` é a exceção consciente: é por máquina e pode ser
   ignorado ao abrir noutro computador (FLUXO §5.2 l. 451). O resto do bloco não guarda caminho de máquina.
4. **Sem bytes.** HDRI/textura viajam por referência (`SCHEMAS §1.2`; `CONTRATO §2.4` l. 119: “sem `data:` e sem
   base64”). O bloco guarda `atmosphere.sky.skybox.file` (relativo) e, se a decisão `D-R-HDRI-HASH` for aprovada, um
   `hash` ao lado — nunca a imagem.
5. **Escrita completa e atômica.** Toda escrita grava o objeto completo com todos os blocos persistidos; não existe
   patch parcial no arquivo (mesmo regime de `settings`, `SCHEMAS §1.3`). Leitura aceita subconjunto e completa com
   defaults (§3).
6. **Um gesto = um desfazer.** Arrastar um slider ou aplicar um preset grava **um** comando `setRender` ao soltar/aplicar,
   com etiqueta de histórico (FLUXO §5.2 l. 449). Nada de mutação direta de `Project.render`.
7. **Ausente ≠ `null`.** Ausente significa “nunca configurado”; `null` não é uma forma válida do bloco. Resetar
   remove a chave (`resetRender`), voltando ao estado “ausente”.

### 2.4 Conflitos com os documentos existentes (estado em 2026-11-21)

**Atualização F0.34 — lista reclassificada.** Quatro conflitos desta tabela foram fechados pela propagação da F0.28
e um pela F0.34. **Seguem abertos apenas C-R4, C-R5, C-R6 e C-R7.** Evidência do estado atual, conferida no arquivo:

- **C-R1 fechado (F0.28)** — `FLUXO.md:437–459` tem `shadows`, `ground` e `output` no nível do projeto e **não** tem
  `still{…}` nem `skybox` de topo; `:464` confirma.
- **C-R2 fechado (F0.28)** — `FLUXO.md:448–455` usa `output.dir`/`output.basename` (não `still.folder`/`still.pattern`).
- **C-R3 fechado (F0.28)** — `FLUXO.md:464`: “não existe `Project.render.skybox` de topo”; HDRI em `atmosphere.sky.skybox`.
- **C-R8 fechado (F0.28)** — `PROTOCOLO.md:377–379`: “não há bloco `preview{scale,maxWidth,maxHeight}`… `quality.preview`
  é só o enum de preset, escopo sessão”.
- **C-R9 fechado (F0.34)** — `FLUXO.md:408` e `:321` não põem mais “lente” no projeto; lente/câmera é sessão
  (`CONTRATO-CENA.md §3.7`), e exposição/grade persistem em `Project.render.atmosphere` (`SCHEMAS §1.2`).

As linhas abaixo são preservadas como registro histórico; a coluna **ID** indica o estado atual. A resolução das que
seguem abertas continua sendo do dono do documento indicado, não desta spec.

| ID | Conflito | Evidência original | Resolução proposta |
|---|---|---|---|
| **C-R1** — fechado (F0.28) | O `FLUXO §5.2` definia um `ProjectRender` com `quality{atmosphere,shadows,textures}`, `still{…}`, `materialOverrides` e `skybox` de topo, **sem** `shadows`, `ground` ou `output` no nível do projeto. Era a “terceira forma” do N07. | `FLUXO.md` l. 419–447 (versão anterior); `REVISAO-FINAL-F0.md` N07 (l. 152–158); `SCHEMAS §1.2` | **Aplicado.** `FLUXO §5.2:427–459` mostra a composição de `SCHEMAS §1.2`. Dono: F0.28/FLUXO. |
| **C-R2** — fechado (F0.28) | `SCHEMAS §1.2` mapeia `output.dir`/`basename` para `Project.render.output`; `FLUXO §5.2` usava `still.folder`/`still.pattern`, e a UI usa macro `"<projeto>_<data>_<L>x<A>"`, que **não** é um `basename` válido (`SCHEMAS §2.3`: `[A-Za-z0-9._-]{1,120}`, sem extensão). | `SCHEMAS §1.2` l. 202 e `SCHEMAS §2.3` l. 322–323; `FLUXO.md` l. 448–455; `UI §7.11` | **Aplicado no FLUXO** (`output.dir`/`basename` como padrões efetivos). A macro continua sendo sessão/UI e expande no job; persistir a macro segue em `D-R-OUTPUT`. |
| **C-R3** — fechado (F0.28) | `SCHEMAS §1.2` põe o HDRI em `atmosphere.sky.skybox` (com `file/rotation/brightness/sunFromBrightest`), mas **não tem `hash`**; `D-HDRI` exige “caminho relativo + hash”; `FLUXO §5.2` criava um `skybox{path,hash}` de topo. | `SCHEMAS §1.2` l. 204; `DECISOES-F0 D-HDRI`; `FLUXO.md` l. 464 e §5.5 | **Localização aplicada** (sem `skybox` de topo). Acrescentar `hash?: "blake3:…"` **dentro** de `atmosphere.sky.skybox` continua em `D-R-HDRI-HASH`. |
| **C-R4** — aberto | `FLUXO §5.6` diz que `schemaVersion` “só sobe quando a primeira escrita acontecer”. Isso não é implementável com um inteiro único gravado em todo save: o arquivo sempre leva a versão do programa. | `FLUXO.md` l. 522; `migrate.ts` l. 316–322 | Trocar por: “se houver bump, ele sobe **uma vez**, quando a capacidade entra; o arquivo sempre grava a versão atual; o bloco fica ausente até a primeira escrita; se não houver bump, o campo é aditivo e o arquivo continua na versão atual”. Ver `D-R-SCHEMA-BUMP`. |
| **C-R5** — aberto | `CONTRATO §3.10` define override com `color/gloss/opacity/textureMapping` (+ `params` experimental); `packages/model/src/pluginData.ts` tem `ViewMaterialOverrideData` com `color/opacity/gloss/params`, **sem** `textureMapping`. | `CONTRATO-CENA.md` l. 444–462; `pluginData.ts` l. 10–16 | `Project.render.materialOverrides` usa a forma do `CONTRATO §3.10` (v1: quatro campos; sem `params`). Overrides de plugin continuam em `Project.plugins.viewOverrides`. Ver `D-R-OVERRIDE`. |
| **C-R6** — aberto | O exportador IFC grava `SettingsJSON`, tipos, materiais, níveis, defaults, vistas, pranchas, grades, gráficos e `view3d`, mas **não** `render`: um round-trip IFC perde o bloco. | `packages/io/src/ifc/ifcHestia.ts` l. 149–175; `ifcImport/hestia.ts` l. 26–41 e 199–215 | Acrescentar `RenderJSON` opcional ao `Pset_Hestia_Project` (subconjunto portátil, sem `output.dir`) e lê-lo no import. Ver `D-R-IFC`. |
| **C-R7** — aberto | O seed de `trueNorthOffset` a partir de `localizacao.norteVerdadeiro` não tem convenção de sinal documentada: `localizacao` usa **radianos, horário a partir de +y**; `SCHEMAS` usa **graus** sem dizer o sentido. | `localizacao.ts` l. 10–11 e 28–39; `SCHEMAS §1.1` l. 112 | Definir `trueNorthOffset = graus(norteVerdadeiro)` **com o mesmo sentido** (horário a partir de +y), documentado no SCHEMAS; não somar 180°. Ver `D-R-SEED`. |
| **C-R8** — fechado (F0.28) | `PROTOCOLO §3.5` ensinava `settings.preview{scale,maxWidth,maxHeight}`, que não existe no SCHEMAS (N06). Se `preview` fosse persistido, seria uma quarta forma. | `REVISAO-FINAL-F0.md` N06 (l. 143–150); `PROTOCOLO.md` l. 377–379 | **Aplicado.** `PROTOCOLO §3.5:377–379` declara `preview` como sessão; `quality.preview` continua sendo o preset canônico. |
| **C-R9** — fechado (F0.34) | `FLUXO §5.1` punha “Exposição, cor, lente” em `Project.render`; o CONTRATO trata câmera/lente como sessão e só exposição/grade como settings. | `FLUXO.md` l. 408 e 321 (versão anterior); `CONTRATO §3.7`; `SCHEMAS §1` | **Aplicado.** `FLUXO.md:408` lista só “Exposição, cor” e anota que lente é sessão/câmera; `:321` idem. |

---

## 3. Defaults e opcionalidade

### 3.1 Presença do bloco

| Situação no arquivo | Leitura | Escrita |
|---|---|---|
| `render` ausente (todo arquivo ≤ 30 e todo projeto novo que nunca abriu o render) | **Válido.** O host semeia settings **em memória** e não cria a chave. | Nada é gravado ao abrir, navegar ou capturar. A primeira alteração real de settings grava o bloco completo. |
| `render` presente e válido | Lido, completado com defaults por leitura e usado como configuração efetiva. | Substituído por objeto completo a cada comando. |
| `render` presente e parcial (arquivo editado à mão ou versão futura) | Campos ausentes caem no default; o resto vale. | A primeira escrita normaliza para o objeto completo. |
| `render` presente e inválido (não é objeto) | Bloco ignorado com aviso; o projeto **abre**. A semeadura em memória vale. | Só grava quando o usuário alterar settings; aí o bloco é substituído por um válido. |
| `render` com `version` maior que a suportada | Bloco preservado **cru**; não é interpretado; UI em modo somente leitura com aviso. | **Não sobrescrever** enquanto o usuário não pedir reset explícito. |

> O regime é o mesmo de `graphics`/`view3d` (`graphicsOf(p)` devolve o padrão quando ausente), mas com uma diferença:
> **a semeadura não vira arquivo sozinha**. Isso cumpre `FLUXO §5.2` l. 453–461 e evita que abrir a view suje o
> projeto (e o histórico de desfazer).

### 3.2 Defaults explícitos × defaults de host

Os valores canônicos de cada campo são os de **`SCHEMAS §1.1`** (l. 103–191) e **não são repetidos aqui**. A tabela
abaixo diz apenas **qual default se aplica quando o bloco não existe** e **quem depende do host**.

| Bloco | Quando ausente, a semeadura usa | Fonte | Depende do host/versão? |
|---|---|---|---|
| `version` | `1` | `SCHEMAS §8` | Não |
| `atmosphere` | Todos os defaults de `SCHEMAS §1.1`. `timeOfDay = 14.0`; `date = hoje`; `timeZone = fuso do sistema`; `latitude/longitude = 0/0`; `trueNorthOffset` derivado de `localizacao.norteVerdadeiro` | `SCHEMAS §1.1`; `FLUXO §5.2` l. 455–457 | **Sim** para `date`, `timeZone` e `trueNorthOffset` no momento da semeadura; depois de gravados, são valores concretos do projeto |
| `quality` | `atmosphere = high`, `shadows = high`, `textures = auto`, `capture = capture`, `denoise = false` | `SCHEMAS §1.1` l. 178–182 | Não |
| `shadows` | `enabled = true`, `quality = high`, `sharpness = 0.5`, `cloudShadow = true` | `SCHEMAS §1.1` l. 185–188 | Não |
| `ground` | `mode = project`, `color = #9d9c96`, `roughness = 0.95` | `SCHEMAS §1.1` l. 189–191 | Não (o **efetivo** pode cair para `plane` se não houver terreno; §5) |
| `output` | `width = 1920`, `height = 1080`, `formats = ["png","exr"]`, `samples = 64`, `alpha = true`, `dir = <projeto>/Renderizacoes` (desktop), `basename` ausente (o job gera um nome válido) | `FLUXO §5.2` l. 459; `UI §7.11`; `SCHEMAS §2.3` | **Sim** para `dir` (desktop/web) e para a existência de encoder de EXR; o job valida |
| `materialOverrides` | `{}` | `CONTRATO §3.10` | Não |

Regras:

1. **Default de schema ≠ default de semeadura.** O SCHEMAS define o valor canônico de um campo quando ele existe;
   a semeadura é a escolha de produto do primeiro uso (por exemplo, `samples = 64` é seed do FLUXO, não default
   normativo do `output`).
2. **Campos de host só são materializados na primeira escrita.** `date = hoje`, `timeZone` do sistema e
   `trueNorthOffset` derivado são calculados na sessão; depois de gravados, são dados do projeto e não mudam sozinhos
   ao abrir noutro dia ou noutro fuso.
3. **Campo derivado não é persistido.** Azimute/elevação do sol, `exposureEv` adaptado, `settingsHash`, resolução
   efetiva depois de limite do host e `frameIndex` **não** entram no bloco; são calculados no job (`SCHEMAS §4`).
4. **`output.dir` é a única dependência de máquina.** Ausente/inválido noutro host → a UI pede a pasta e mantém o
   default; **não** se grava caminho de outra máquina por cima sem ação do usuário (FLUXO §5.2 l. 451).
5. **`trueNorthOffset`:** ver C-R7/`D-R-SEED`. Recomendação: `graus(localizacao.norteVerdadeiro)`, mesmo sentido
   (horário a partir de +y), sem somar 180°; se `localizacao` ausente, `0` (o default do SCHEMAS).

### 3.3 Opcionalidade dentro do bloco

- **Quando presente, o bloco é completo na escrita.** `atmosphere`, `quality` (subconjunto), `shadows`, `ground`,
  `output` e `materialOverrides` são gravados inteiros, com todos os campos exigidos pelo shape do projeto — em
  `output`, `dir`/`basename` são opcionais e os demais obrigatórios. Isso evita um “objeto meio preenchido” que
  dependeria da versão do programa para ser lido.
- **Na leitura, subconjunto é aceito.** Um `render` com só `atmosphere` é válido e completa o resto com defaults;
  é o caso de arquivo editado à mão ou de versão futura que removeu um bloco.
- **`null` não é valor de bloco.** `render: null`, `atmosphere: null` etc. são inválidos (não “desligado”); a
  validação trata como campo inválido e aplica o default (§5).
- **`materialOverrides` vazio não é gravado como `null`.** `{}` é o estado “sem substituições”; remover todas as
  substituições pode deixar `{}` (forma canônica) ou remover a chave do mapa, mas nunca `null`.
- **`presets` não existe na v1.** Presets embutidos são código; presets do usuário são v2 e entram como campo
  aditivo próprio (`D-PRESETS-USUARIO`). Não criar um array reservado vazio que ninguém lê (ver `D-R-PRESETS`).

---

## 4. Versionamento

### 4.1 Três versões, três donos

| Versão | Onde | Dono | O que significa |
|---|---|---|---|
| `Project.schemaVersion` | topo do arquivo | modelo (`SCHEMA_VERSION`) | Compatibilidade do **arquivo** inteiro; `migrateProject` recusa versão maior que a do programa |
| `Project.render.version` | bloco de render | esta spec / `SCHEMAS §8` | Compatibilidade do **bloco**; aditivo dentro da major |
| `settings.version` | objeto de fio | `SCHEMAS §1/§8` | Compatibilidade do **objeto de settings** enviado no job |

Nunca usar uma para substituir a outra. `settings.version` não é gravado no projeto; `Project.render.version` não é
enviado no job (o `settings` enviado tem o seu próprio `version`).

### 4.2 Quando subir `SCHEMA_VERSION`

**Sobe** (`N → N+1`, com `migrations[N]` e teste) quando:

1. um campo novo é **obrigatório** (arquivo antigo não o tem e a leitura não consegue inferir um default seguro);
2. um campo é **removido ou renomeado**, ou muda de **semântica/unidade**;
3. o formato deixa de ser legível por um leitor antigo sem perda (por exemplo, um campo obrigatório novo ou uma
   reestruturação que um leitor antigo não consegue preservar).

**Não sobe** quando:

1. o campo é opcional e aditivo, ausente = comportamento anterior, e o leitor antigo simplesmente ignora;
2. o campo é derivado/recalculável e não representa escolha do usuário;
3. o dado vive fora do arquivo (sessão, galeria, cache).

> **Aplicação a `Project.render`.** O bloco é opcional e aditivo: arquivo sem ele abre igual, e o `migrateProject`
> atual preserva campos de topo desconhecidos (`{ ...base, ...p }`, `migrate.ts` l. 341), assim como
> `serializeProject` os grava. Portanto um leitor v30 que abrir um arquivo v30 **com** `render` não perde o bloco ao
> salvar; ele apenas não o interpreta. Pela regra acima, a recomendação é **não subir** `SCHEMA_VERSION` (continua 30),
> como manda `docs/handoff/regras-gerais.md` l. 5 e como já ocorreu com `graphics`/`view3d`. Se o gate quiser que uma
> versão antiga **recuse** o arquivo (em vez de abri-lo sem mostrar a config de render), aí sim sobe para **31** com
> migração vazia (`31: (raw) => ({ ...raw })`). Decisão: `D-R-SCHEMA-BUMP`.

### 4.3 Regra de migração `vN → vN+1` (se o bump for aprovado)

1. Acrescentar `N: (raw) => …` em `migrations` (`migrate.ts`), com comentário do que entrou e por quê.
2. A migração **não reescreve dados que não precisam mudar**. Para um bloco novo opcional, devolver `{ ...raw }`.
3. Atualizar `SCHEMA_VERSION`, o cabeçalho de versões em `types.ts` e as asserções de versão nos testes
   (`esquema.test.ts`, `esquema30.test.ts` e, se o bump for aprovado, o novo `esquema31.test.ts`).
4. `migrateProject` continua recusando `v > SCHEMA_VERSION` com `SchemaError` (“mais novo que este programa”).
5. A cadeia é **cumulativa**: um arquivo v1 chega a vN passando por todas as migrações; nenhuma migração pode
   depender de a anterior ter rodado “recentemente”.
6. A migração é **idempotente** na prática: rodar `migrateProject` sobre a saída de `migrateProject` não muda nada.
7. O bloco `render` **não** é criado pela migração. Arquivo antigo continua sem `render`; a semeadura é em memória.

> **Se o bump não for aprovado**, não há `migrations[30]`: a única mudança é declarar `Project.render?: ProjectRender`.
> Arquivo v30 com ou sem render continua v30; o teste de migração v30 → v30 (identidade) prova que nada foi reescrito.

### 4.4 Evolução de `Project.render.version`

- **Major 1, aditivo:** campo novo opcional, enum novo em campo opcional, campo que não muda o significado dos
  existentes. Não sobe `version`; quem não conhece ignora.
- **Sobe `version`:** campo removido/renomeado, unidade alterada, default que muda o resultado, semântica de um campo
  existente alterada. Exige migração do bloco e negociação (não é leitura tolerante).
- **Versão futura desconhecida (`render.version > 1`):** preservar o objeto cru, não projetar para o job, mostrar
  aviso “configuração de render de uma versão mais nova” e **não sobrescrever** ao salvar (FLUXO §5.6 l. 523).
- **Versão menor/ausente:** `version` ausente é tratado como `1` (arquivo editado à mão); `version: 0` ou não inteiro
  é inválido (§5).

### 4.5 Retrocompatibilidade de arquivos antigos

| Arquivo | Resultado |
|---|---|
| `schemaVersion ≤ 30`, sem `render` | Abre; `render` continua `undefined`; nenhuma escrita forçada; geometria/editor idênticos |
| `schemaVersion = 30`, com `render: 1` (sem bump) | Abre; bloco lido e completado; round-trip preserva. Um leitor v30 antigo também preserva o campo desconhecido no `spread`, mas **não o interpreta** |
| `schemaVersion = 31`, com `render: 1` (se o bump for aprovado) | Abre; bloco lido e completado; round-trip preserva |
| `schemaVersion = 31`, sem `render` (se o bump for aprovado) | Abre; sem bloco; semeadura em memória |
| `schemaVersion > SCHEMA_VERSION` | `SchemaError`: “Arquivo de versão X é mais novo que este programa (valor atual de `SCHEMA_VERSION`)” |
| `schemaVersion` era 30 e o programa é 31, com `render: 1` | Abre; bloco lido; round-trip preserva (o bump não reescreve o bloco) |
| `schemaVersion ≤ SCHEMA_VERSION`, `render.version > 1` | Abre em modo tolerante: bloco cru preservado, UI somente leitura, captura bloqueada com aviso |

O round-trip de um arquivo antigo **não deve** introduzir `render`. O round-trip de um arquivo novo **deve** preservar
o bloco sem perda (igualdade profunda de valores; a ordem das chaves não é exigida).

---

## 5. Validação

### 5.1 Fonte de faixas, unidades e tipos

- **Faixas, unidades, enums e defaults:** `SCHEMAS §1.1` (l. 103–191) e `SCHEMAS §2.3` (output). Esta spec **não**
  repete números; se a faixa mudar, muda lá e a validação acompanha.
- **Unidades:** metros, graus (settings), horas decimais, EV, K, ms, px (`SCHEMAS §7`). O bloco de projeto usa as
  mesmas unidades do fio; não há conversão ao gravar.
- **Cores:** `#rrggbb` sRGB, decodificação exata (`CONTRATO §2.4`; `SCHEMAS §7`).
- **Números:** `f64` no JSON é aceito; o backend converte para `f32`. `NaN`/`Inf` são inválidos (`SCHEMAS §7`;
  `CONTRATO §7.2`).
- **JSON Schema:** `docs/render/schemas/render-settings.schema.json` valida o **objeto de fio**. O bloco de projeto
  não tem schema próprio na v1; a projeção `render + sessão → settings` é o que se valida contra esse schema
  (§5.5). Se o gate quiser schema próprio, ele deve ser **derivado** de `SCHEMAS §1.2`, não uma cópia divergente.

### 5.2 Política de carregamento (arquivo) × validação de job (fio)

São **duas camadas** com políticas diferentes, e isso não é contradição:

| Camada | Política | Por quê |
|---|---|---|
| **Carregar o projeto** | **Tolerante.** Campo ausente → default; campo inválido → default + aviso; campo desconhecido → preservado. **Nunca** impede abrir o projeto por causa de `render`. | Um projeto não pode ficar inacessível porque um slider ficou fora da faixa; FLUXO §5.2 l. 450 |
| **Enviar um job** | **Estrita.** Settings completo, faixa exata, sem clamp silencioso; violação = `invalid_settings` (`SCHEMAS §1.3` l. 209–214). | O job não pode “quase” renderizar; o resultado tem de ser reproduzível |

Tabela de casos na **leitura do arquivo**:

| Caso | Ação | Código de aviso |
|---|---|---|
| `render` não é objeto | Ignora o bloco; semeadura em memória | `render-block-invalid` |
| `version` ausente | Assume `1` | — |
| `version` não inteiro/< 1 | Bloco inválido: ignora e usa default | `render-version-invalid` |
| `version` > suportada | Preserva cru, não interpreta, UI somente leitura | `render-version-newer` |
| Campo conhecido com tipo errado | Substitui **aquele campo** pelo default; mantém o resto | `render-field-invalid` (com caminho) |
| Número fora da faixa | Substitui pelo default; **não** faz clamp para o limite | `render-field-invalid` |
| `NaN`/`Inf` | Substitui pelo default | `render-field-invalid` |
| Enum desconhecido em campo opcional | Default + aviso | `render-field-invalid` |
| Enum desconhecido em campo obrigatório | Default + aviso (arquivo abre); se o usuário enviar o valor cru no job, o backend recusa | `render-field-invalid` |
| Campo desconhecido (em qualquer nível) | Ignora semanticamente, **preserva no objeto** para o round-trip | — (sem aviso) |
| `ground.mode = "project"` sem terreno no projeto | Mantém `"project"` (escolha do usuário); o efetivo cai para `plane` no render | `render-ground-no-terrain` |
| Override com `materialId` inexistente | Mantém o override (órfão), aviso; nunca apaga sozinho | `render-override-orphan` |
| `output.width`/`height` acima do limite do host | Mantém o valor; aviso no painel; o job recusa com `invalid_settings`/limite | `render-output-limit` |
| `output.formats` vazio | Inválido: aplica o default da semeadura (`["png","exr"]`) e avisa | `render-field-invalid` |
| `output.formats` com formato não suportado pelo host | Mantém; o job recusa; aviso ao capturar | `render-output-unsupported` |

Regras:

1. **Sem clamp silencioso.** “Corrigir” significa **voltar ao default**, não aproximar do limite. O usuário vê o
   aviso e o valor default; nunca um valor que ele não digitou.
2. **Aviso não é erro de abertura.** `migrateProject` só lança `SchemaError` por problemas do arquivo raiz
   (sem versão, versão futura, campos obrigatórios ausentes). Problemas de `render` são issues de validação.
3. **Preservação de desconhecidos é obrigatória.** O normalizador do bloco deve fazer *merge* sobre o objeto cru
   (`{ ...cru, ...defaults, atmosphere: { ...cru.atmosphere, ...defaultsAtmosphere } }`) e nunca reconstruir por
   whitelist. `normalizarMaterial` (`materialBlocks.ts` l. 167) é um precedente de normalização que **descarta**
   desconhecidos em alguns blocos; **não** copiar esse comportamento para `render`.
4. **O bloco preservado cru não é usado no job** enquanto `version` for desconhecida; nesse caso a UI **bloqueia a
   captura** e oferece “Redefinir configurações de render”. Não se projeta o objeto cru nem se sobrescreve o arquivo.

### 5.3 Superfície de erros

- **Modelo:** `ValidationIssue { severity, code, message, elementId? }` (`validate.ts` l. 24–33). Os códigos de render
  começam com `render-` e são estáveis para teste/filtro. `severity: 'warning'` para o que não impede; `'error'`
  apenas para inconsistência que o usuário precisa resolver antes de capturar (ex.: `output` sem formato).
- **Abertura:** `migrateProject` devolve o projeto mesmo com issues de render; o chamador (`abrirProjeto`,
  `controller.load`) exibe o resumo de avisos no status, não um diálogo de falha.
- **Comando:** `setRender` valida o objeto **candidato completo** e **recusa** (lança erro pt-BR, não altera o
  projeto) se algum campo estiver fora da faixa. É o mesmo padrão de `applyProjectGraphics`/`refuse`
  (`graphicsCommands.ts` l. 57–71).
- **Job:** validação estrita no host antes de enviar e revalidação no backend; erro `invalid_settings` com o caminho
  do campo (`SCHEMAS §1.3`; `PROTOCOLO §9`).

### 5.4 “Campo desconhecido não quebra”

Teste obrigatório em três níveis:

1. **Topo do bloco:** `render: { …, futureBlock: { … } }` → abre, preserva `futureBlock`, projeta só o conhecido.
2. **Dentro de um bloco conhecido:** `atmosphere: { …, futureAtmosphereField: 123 }` → preserva, não usa.
3. **Dentro de um override:** `materialOverrides.m1.futureParam: true` → preserva, não usa.

O round-trip (`serializeProject` → `migrateProject`) deve devolver os três. Se o campo desconhecido for um objeto com
chaves `__proto__`/`constructor`, a política de segurança do projeto (rejeitar chaves proibidas) vale antes da
preservação; não é um caso de render.

> **Escrita preserva desconhecidos.** `applyRender` parte do objeto **cru** `p.render` (ou da semeadura, quando
> ausente) e faz *merge* do patch + defaults; **não** parte do objeto normalizado devolvido por `renderOf`. Assim,
> mexer um slider não apaga um campo que esta versão não conhece. `renderOf` é para leitura/UI; a escrita usa o cru.

### 5.5 Projeção para o fio (o teste que fecha a paridade)

O host monta o `settings` do job assim:

```
settings = {
  version: 1,
  atmosphere: project.render.atmosphere,                 // mesmo conteúdo
  quality: {
    preview: session.quality.preview,                    // sessão
    atmosphere: project.render.quality.atmosphere,
    shadows: project.render.quality.shadows,
    textures: project.render.quality.textures,
    capture: project.render.quality.capture,
    denoise: project.render.quality.denoise,
    temporalAA: session.quality.temporalAA,              // sessão
    maxFps: session.quality.maxFps,                      // sessão
  },
  shadows: project.render.shadows,
  ground: project.render.ground,
}
output = { ...project.render.output, ...effectiveJobOutput }
```

- A projeção é **pura** e testável sem GPU.
- `settingsHash` é BLAKE3 do JSON canônico **do settings projetado** (`CONTRATO §5.4`), não do `Project.render`.
- O mesmo `Project.render` + a mesma sessão deve produzir o mesmo hash em TS e em Rust.
- `output.dir`/`basename` efetivos são os do job; o padrão do projeto só entra quando o usuário não escolheu outro.

---

## 6. Import/export

### 6.1 Matriz

| Formato / caminho | O que é | `render` hoje | Regra proposta |
|---|---|---|---|
| **JSON do projeto** (`.hestia.json`, biblioteca, autosave) | documento completo | preservado por `serializeProject`/`migrateProject` **se existir** (o `spread` de topo preserva) | **Preserva integralmente**, inclusive campos desconhecidos. `output.dir` é mantido, mas é marcado como dependente da máquina |
| **IFC** (`Pset_Hestia_Project`) | compartilhamento BIM com o registro nativo Hestia | **perdido**: `projectPset` grava settings/tipos/materiais/níveis/defaults/vistas/pranchas/grades/gráficos/view3d, mas não render (`ifcHestia.ts` l. 149–175) | Acrescentar `RenderJSON` **opcional** (propriedade aditiva; `HESTIA_VERSION` não precisa subir); importar se presente; ausente = `undefined` (não inferir de `view3d`). Levar o **subconjunto portátil** (sem `output.dir`/`basename` de máquina). Ver `D-R-IFC` |
| **glTF/GLB/OBJ/DAE/FBX/SKP** | importação de **móveis** (`packages/io/src/furniture`) | não se aplica | **Ignora `render`.** Não há exportação de projeto em glTF hoje; se houver no futuro, `render` não vai em `extras` na v1 |
| **`hestia-familia`** | arquivo de famílias de componentes (ADR 0049) | não se aplica | **Ignora `render`.** O arquivo carrega famílias/tipos/materiais; não é projeto |
| **`hestia-catalogo`** | catálogo de chapas/fitas/ferragens | não se aplica | **Ignora `render`** |
| **`hestia-componentes`** / biblioteca de tipos | tipos de abertura/componentes | não se aplica | **Ignora `render`** |
| **DXF / CAD / PDF** | desenho/prancha | não se aplica | **Ignora `render`** |
| **Galeria (IndexedDB)** | metadados de capturas | não se aplica | Guarda um **resumo** de settings da captura (`FLUXO §5.4`), não o `Project.render`; não é fonte para reabrir settings na v1 (`D-RESTAURAR-CAPTURA` é v2) |
| **Snapshot/delta de cena** | protocolo do renderizador | não se aplica | **Nunca** carrega `render`; o backend recebe `settings` inline (`SCHEMAS §1.2` l. 206; `CONTRATO §4.7`) |

### 6.2 Regras de comportamento

1. **Importar não inventa.** Um IFC sem `RenderJSON`, um glTF de móvel ou uma família **não** geram `render` a partir
   de `view3d.sunAzimuth`, da UI ou de defaults de sessão. O bloco só nasce de um bloco explícito ou da primeira
   alteração do usuário.
2. **IFC é formato de compartilhamento, não de máquina.** `RenderJSON` não leva `output.dir`/`basename` se eles
   contiverem caminho absoluto; o receptor usa o default do seu host. Se o dono preferir preservar tudo, o import
   deve ignorar caminho inexistente com aviso, nunca bloquear.
3. **Exportar não traduz.** `render` não vira `Pset_Hestia_*` público, não vira propriedade IFC padrão e não vira
   `extras` de glTF. Se viajar, viaja no pset privado, com o mesmo shape da §2.1.
4. **Campos desconhecidos sobrevivem** ao round-trip de projeto e ao `RenderJSON` do IFC (mesma política da §5.4).
5. **Formato sem lugar para `render`** declara a perda: a UI de exportação mostra “as configurações de render não
   são exportadas neste formato” quando o projeto tiver `render` e o formato for família/catálogo ou um futuro export
   de projeto em glTF. Não é erro; é transparência.
6. **Arquivos de saída** (PNG/EXR) não embutem `Project.render`; os metadados de determinismo são os do `done`
   (`settingsHash`, `exposureEv`, `seed`), não uma cópia do projeto (`SCHEMAS §2.2/§4`).

---

## 7. Testes obrigatórios

Todos são de **modelo/IO**, sem GPU. A F1 cria os arquivos; os nomes abaixo são o contrato de teste.

### 7.1 Fixtures

| Fixture | Papel | Onde |
|---|---|---|
| `docs/render/fixtures/settings.default.json` | settings canônico default (já existe) | normativo, F0.22 |
| `tests/render/contract/fixtures/project.render.full.json` | projeto com `render` completo + campo desconhecido aninhado | F1 |
| `tests/render/contract/fixtures/project.render.partial.json` | só `atmosphere` + `output` (leitura tolerante) | F1 |
| `tests/render/contract/fixtures/project.render.legacy-v30.json` | projeto v30 sem `render` | F1 |
| `tests/render/contract/invalid/project.render.out-of-range.json` | faixa/tipo/`NaN`/enum inválidos | F1 (pasta separada para não parecer normativa) |
| `tests/render/contract/fixtures/project.render.ifc.json` | subconjunto portátil para o `RenderJSON` | F1 |

> As fixtures normativas continuam em `docs/render/fixtures/`; a F1 copia para `tests/render/contract/fixtures/`
> (`CHECKLIST §2.1`; `ARQUITETURA-RUST.md §5.4`). O check da F0.23 deve validá-las quando a cópia existir; hoje ele
> valida só parte dos `required` e não valida as fixtures de `docs/` contra os schemas (N09 da `REVISAO-FINAL-F0.md`).

### 7.2 Matriz de testes

| ID | Teste | Entrada | Asserção | Fase |
|---|---|---|---|---|
| **T-R1** | Round-trip completo | `project.render.full.json` → `serializeProject` → `migrateProject` | igualdade profunda; `schemaVersion` final; nenhum campo perdido | F1 |
| **T-R2** | Desconhecido preservado | campos futuros no topo, na atmosfera e no override | round-trip devolve os três; projeção os ignora | F1 |
| **T-R3** | Ausência não escreve | projeto v30 sem `render`; abrir view, navegar, capturar (mock) | `render` continua `undefined`; `serializeProject` não contém `"render"` | F1 |
| **T-R4** | Sem bump (recomendado) | `project.render.legacy-v30.json` → `migrateProject` | continua `schemaVersion = 30`; `render` ausente; resto idêntico; idempotente | F1 |
| **T-R4b** | Bump v30 → v31 (se aprovado) | `project.render.legacy-v30.json` | `schemaVersion = 31`; `render` ausente; resto idêntico; idempotente | F1 |
| **T-R5** | Versão futura | `schemaVersion = 99` | `SchemaError` com mensagem de programa antigo | F1 |
| **T-R6** | `render.version` futura | `render.version = 2` | abre; bloco cru preservado; `renderOf` não interpreta; aviso `render-version-newer` | F1 |
| **T-R7** | Defaults | projeto sem `render` com data/fuso fixos no teste | settings efetivo = `settings.default.json` (campos de host controlados); `trueNorthOffset` derivado como C-R7 | F1 |
| **T-R8** | Leitura parcial | `project.render.partial.json` | completa com defaults por bloco; não grava até comando | F1 |
| **T-R9** | Inválido não derruba | `project.render.out-of-range.json` | abre; issues `render-field-invalid`; campos viram default; nenhum clamp | F1 |
| **T-R10** | Bloco não-objeto | `render: "x"` / `render: []` | abre; aviso `render-block-invalid`; semeadura em memória | F1 |
| **T-R11** | Terreno ausente | `ground.mode = "project"`, sem `Terrain` | valor persistido continua `"project"`; efetivo `plane`; aviso `render-ground-no-terrain` | F1 |
| **T-R12** | Override órfão | override para material removido | mantido; aviso `render-override-orphan`; captura ignora | F1 |
| **T-R13** | Comando atômico | `setRender` com um campo inválido | lança; `Project.render` não muda; um comando válido = um passo de desfazer | F1 |
| **T-R14** | Projeção/hash | `render` + sessão fixas | `settings` projetado valida contra `render-settings.schema.json`; `settingsHash` estável entre execuções | F1 |
| **T-R15** | Paridade TS × Rust | `project.render.full.json` | TS (`renderOf` + projeção) e Rust (`render-protocol`) decodificam o **mesmo JSON** e produzem o mesmo settings canônico/hash | F1 (paridade real pós-F4 no Windows) |
| **T-R16** | IFC round-trip | projeto com `render` → `exportIfc`/`withHestiaPsets` → `readHestia`/`applyHestiaProject` | `RenderJSON` presente; subconjunto portátil igual; `output.dir` não volta; ausência = `undefined` | F1/F4 |
| **T-R17** | Formatos que ignoram | glTF de móvel, `hestia-familia`, `hestia-catalogo` | import não cria `render`; export não falha por existir `render` | F1 |
| **T-R18** | Limite de host | `output` 8K num host web | carrega e preserva; aviso `render-output-limit`; job recusa sem clamp | F1/F4 |
| **T-R19** | Schemas | settings projetado | valida contra o JSON Schema; fixture inválida é recusada pelo schema (prova de que o teste tem dente) | F1 |

### 7.3 Comandos e portões

- Modelo: `npx vitest run packages/model/src/renderSettings.test.ts packages/model/src/esquema.test.ts`.
- Se o bump for aprovado: `npx vitest run packages/model/src/esquema30.test.ts packages/model/src/esquema31.test.ts`.
- IO: `npx vitest run packages/io/src/ifc/ifcRender.test.ts` (nome proposto).
- F1: `npm run typecheck`, `npm run lint`, `npx vitest run`; Rust: `cargo test -p render-protocol` (paridade).
- O teste **T-R3** é o portão contra “abrir a view suja o projeto”; o **T-R14/T-R15** são o portão contra uma
  terceira forma de settings.

---

## 8. Mapa de implementação

### 8.1 Arquivos e responsáveis

| Arquivo | Mudança proposta | Dono | Fase |
|---|---|---|---|
| `packages/model/src/types.ts` | declarar `Project.render?: ProjectRender` e reexportar os tipos; **não** mudar os tipos existentes | ARQ | F1 |
| `packages/model/src/renderSettings.ts` (novo) | `ProjectRender`, `RenderOutputDefaults`, `RenderMaterialOverride`, `DEFAULT_RENDER_*`, `renderOf(p)`, `renderSettingsOf(p, session)`, `renderIssues(render, p)`, `seedRender(p, host)` | ARQ/RENDER | F1 |
| `packages/model/src/renderCommands.ts` (novo) + `commands.ts` | união `setRender`/`resetRender`; `applyRender`/`resetRender` no padrão de `graphicsCommands.ts`; etiquetas de histórico | ARQ/UI | F1 |
| `packages/model/src/migrate.ts` + `types.ts` | **Sem mudança obrigatória.** Se `D-R-SCHEMA-BUMP` aprovar o bump: `SCHEMA_VERSION = 31`; `migrations[30] = (raw) => ({ ...raw })`; comentário da versão; nenhum dado reescrito | ARQ | F1 |
| `packages/model/src/defaults.ts` | **não** semear `render` em `createEmptyProject`; projeto novo nasce sem bloco | ARQ | F1 |
| `packages/model/src/validate.ts` | chamar `renderIssues` e devolver os códigos `render-*` | ARQ | F1 |
| `packages/model/src/index.ts` | reexportar tipos/funções | ARQ | F1 |
| `packages/io/src/ifc/ifcHestia.ts` | `RenderJSON` opcional no `Pset_Hestia_Project` (subconjunto portátil) | IO/ARQ | F1/F4 |
| `packages/io/src/ifcImport/hestia.ts` | `render?: Project['render']` em `HestiaProjectData`; aplicar em `applyHestiaProject`; validar com a mesma política | IO/ARQ | F1/F4 |
| `apps/web/src/editor/*` (store/autosave/abrir) | nada especial: o `spread` já preserva; garantir que nenhum sanitizador descarte `render`; UI grava por comando | UI | F1/F3 |
| `apps/web/src/ui/render/*` (painel) | ler `renderOf`, escrever `setRender`; nenhum campo de sessão no projeto | UI | F1/F3 |
| `packages/plugin-api/src/scene.ts`/`protocol.ts` | **não** entra `render`; o fio continua `settings` | ARQ | F1 |
| `docs/render/FLUXO.md §5.1/§5.2` | **já alinhado** (F0.28/F0.34): §5.1 sem “lente”; §5.2 com `shadows`/`ground`/`output` e sem `still`/`skybox` de topo (C-R1/C-R2/C-R3/C-R9 fechados) | — | fechado |
| `docs/render/FLUXO.md §5.6` | alinhar `schemaVersion` à decisão `D-R-SCHEMA-BUMP` (C-R4) | dono FLUXO | gate |
| `docs/render/SCHEMAS.md §1.2` | se aprovado `D-R-HDRI-HASH`/`D-R-OUTPUT`, ajustar a tabela (aditivo) | dono SCHEMAS/F0.22 | gate |

> **Fora do escopo desta task:** `types.ts`, `migrate.ts`, `SCHEMAS.md`, `DECISOES-F0.md`, `TRACEABILITY.md`,
> `CHECKLIST-IMPLEMENTACAO.md` e qualquer arquivo das F0.23/F0.24/F0.25/F0.28. A tabela acima é plano, não alteração.

### 8.2 Critérios de aceite da F1 para `Project.render`

1. `Project.render` é opcional no tipo e ausente em `createEmptyProject`.
2. Arquivo v30 sem render continua v30 (ou vira v31, se o bump for aprovado) sem criar o bloco e sem alterar qualquer outro dado.
3. Arquivo com render completo faz round-trip profundo, inclusive campos desconhecidos nos três níveis.
4. Abrir a view, navegar e capturar **não** grava `render`; a primeira alteração real grava o objeto completo.
5. Um slider = um comando = um passo de desfazer; patch inválido não altera o projeto.
6. A projeção `render + sessão → settings` valida contra `render-settings.schema.json` e tem `settingsHash` estável.
7. O mesmo fixture decodifica em TS e Rust com o mesmo settings canônico/hash (paridade F1).
8. IFC round-trip preserva o subconjunto portátil; glTF/família/catálogo ignoram sem erro.
9. `npm run typecheck`, `npm run lint` e `npx vitest run` passam; o check da F0.23 continua verde.
10. As decisões da §9 estão ratificadas no gate F0 (sem editar `DECISOES-F0.md` nesta task).

---

## 9. Decisões propostas (para o dono ratificar no gate F0)

> Nenhuma decisão abaixo está registrada em `DECISOES-F0.md`; esta task **não** edita aquele arquivo. Os IDs são
> locais à F0.29 e devem ser incorporados ao registro pelo dono/coordenador.

| ID | Tema | Opções | Recomendação | Dono | Bloqueia? |
|---|---|---|---|---|---|
| **D-R-BLOCO** | Adotar `Project.render` | **A:** bloco opcional composto por `SCHEMAS §1.2` (atmosfera, qualidade de projeto, sombras, terreno, output, overrides) · **B:** settings só de sessão (contradiz a decisão 2 do PLANO) · **C:** bloco com a terceira forma do FLUXO §5.2 | **A** | DONO/ARQ | **Sim, v1** |
| **D-R-SCHEMA-BUMP** | Subir `SCHEMA_VERSION` ao introduzir render | **A:** manter 30 (aditivo; o `migrateProject`/`serializeProject` atuais preservam o campo desconhecido; leitor antigo abre e não interpreta) · **B:** 30 → 31 com migração vazia (leitor antigo recusa; sem perda silenciosa) | **A**, pela regra da §4.2 e pela convenção de `docs/handoff/regras-gerais.md`; **B** só se o gate exigir recusa explícita de arquivos com render | DONO/ARQ | **Sim, v1** |
| **D-R-OUTPUT** | O que `Project.render.output` guarda | **A:** `width/height/formats/samples/alpha` + `dir`/`basename` efetivos como padrão; macro de nome é sessão · **B:** acrescentar `output.basenamePattern` opcional ao SCHEMAS e persistir a macro · **C:** só `width/height/formats/samples/alpha` (SCHEMAS §1.2 ajustado) | **B** para cumprir “a última escolha vira padrão” com o campo de nome da UI; **A** é o fallback se o gate congelar o SCHEMAS | ARQ/UI | Sim (forma) |
| **D-R-HDRI-HASH** | Onde fica o `hash` do HDRI | **A:** `atmosphere.sky.skybox.hash?` (aditivo, mesma árvore) · **B:** `skybox{path,hash}` de topo (terceira forma) · **C:** sem hash | **A** | ARQ/UI | Sim (D-HDRI) |
| **D-R-OVERRIDE** | Forma do override persistido | **A:** `CONTRATO §3.10` (color, gloss, opacity, textureMapping; `params` fica fora da v1) · **B:** `ViewMaterialOverrideData` do pluginData (sem textureMapping) · **C:** dois tipos | **A**; overrides de plugin continuam em `Project.plugins.viewOverrides` | ARQ/RENDER | Sim |
| **D-R-IFC** | `render` no IFC | **A:** `RenderJSON` opcional no `Pset_Hestia_Project`, subconjunto portátil · **B:** não levar (perda declarada) | **A** | IO/ARQ | Não bloqueia F1; bloqueia paridade IFC |
| **D-R-SEED** | Seed de `trueNorthOffset` | **A:** graus(`localizacao.norteVerdadeiro`), mesmo sentido, sem +180° · **B:** 0 fixo · **C:** gravar no projeto ao abrir | **A**; **nunca** C (abrir não escreve) | ARQ/UI | Não |
| **D-R-PRESETS** | Presets do usuário na v1 | **A:** só embutidos; `presets` não existe até a v2 · **B:** array reservado vazio já na v1 | **A** (evita campo morto; `D-PRESETS-USUARIO` é v2) | UI/ARQ | Não |
| **D-R-VALIDACAO** | Política de arquivo inválido | **A:** tolerante (default + aviso, abre) e fio estrito · **B:** recusar o projeto · **C:** preservar inválido sem corrigir | **A**; a §5.2 é a regra | ARQ | Sim (comportamento) |

### 9.1 Notas de ratificação

- **D-R-BLOCO** é o fecho de **F26-L1**; sem ele a F1 não tem onde persistir e a decisão “presets no projeto” não se
  cumpre.
- **D-R-SCHEMA-BUMP** segue a regra da §4.2: sem bump, o `spread` de `migrateProject` preserva `render` e um leitor
  antigo apenas não o interpreta. O bump 30 → 31 só se justifica se o gate quiser **recusa explícita** de arquivos
  com render (por exemplo, para não abrir uma cena ignorando a config salva). Se o dono escolher o bump, a migração é
  vazia e o teste `esquema31.test.ts` prova que nada além da versão mudou.
- **D-R-OUTPUT** e **D-R-HDRI-HASH** são os dois únicos pontos em que a recomendação pode exigir um ajuste **aditivo**
  no `SCHEMAS §1.2`. Se o gate preferir congelar o SCHEMAS como está, valem os fallbacks: `basename` literal e macro
  só de sessão (`D-R-OUTPUT`, opção A) e hash derivado/ausente (`D-R-HDRI-HASH`, opção C) — nunca uma terceira forma.
- **D-R-IFC** não bloqueia o still; bloqueia a promessa de round-trip completo por IFC. Se ficar para F4, o bloco
  continua no JSON e a UI avisa que o IFC não o leva.

---

## 10. Critérios de pronto desta task (F0.29)

- [x] `Project.render` especificado por composição, sem redefinir a forma de `SCHEMAS §1`.
- [x] Projeto × sessão separados, incluindo a distinção entre exposição persistida e EV adaptado de sessão.
- [x] Defaults, opcionalidade e dependências de host documentados.
- [x] Regra de `SCHEMA_VERSION` (obrigatório × aditivo) e migração `vN → vN+1`.
- [x] Validação em duas camadas (arquivo tolerante, fio estrito) e política de campo desconhecido.
- [x] Import/export por formato, com o que preserva e o que ignora.
- [x] Testes obrigatórios, incluindo round-trip, migração, defaults, fixture inválida e paridade TS × Rust.
- [x] Mapa de implementação com dono, fase e critérios de aceite.
- [x] Decisões propostas com ID, opções e recomendação — sem editar `DECISOES-F0.md`.
- [x] Conflitos registrados (C-R1…C-R9) — sem inventar terceira forma.


