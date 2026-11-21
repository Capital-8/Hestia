# `Project.render` — persistência do render no modelo Hestia (F0.29)

**Task:** F0.29 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Status:** **PROPOSTA** — o desenho abaixo fecha a lacuna **F26-L1** (`FEATURES-PENDENTES-HESTIA.md §7`) e depende de
ratificação do dono no gate F0. **Não implementa código** e **não substitui** nenhum documento normativo.
**Fonte da forma dos dados:** [`SCHEMAS.md §1/§1.2`](SCHEMAS.md). Este documento é dono apenas de **onde o bloco
vive, como é lido/gravado/migrado e o que é projeto × sessão**. Se houver divergência com outro documento, ela está
registrada em §2.4 como conflito a resolver — nenhuma terceira forma é inventada aqui.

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
   **bloco**. Subir `SCHEMA_VERSION` é decisão do gate (`D-R-SCHEMA-BUMP`), com recomendação de **30 → 31** com
   migração vazia, para uma versão antiga não apagar settings silenciosamente ao salvar.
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
  /** Versão do bloco. Espelha `settings.version` (hoje 1). Ver §4. */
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

  /** SCHEMAS §1.2/§2.3 — padrões de saída; o job sempre envia o valor efetivo. Ver §2.4/C-R2. */
  output: Pick<RenderOutput, 'width' | 'height' | 'formats' | 'samples' | 'alpha' | 'dir' | 'basename'>;

  /** CONTRATO §3.10 — substituições por id de material. Ver §2.4/C-R5. */
  materialOverrides: Record<Id, RenderMaterialOverride>;
}
```

Regras de composição:

1. **Nada de `still`, `quality.quality`, `skybox` de topo, `presets` solto.** Essas formas do `FLUXO §5.2` são
   conflitos registrados em §2.3/C-R1, C-R3 e C-R8; a forma canônica é `SCHEMAS §1.2`.
2. **`atmosphere` tem o mesmo conteúdo nos dois lados** (projeto e fio), conforme `SCHEMAS §1.2` l. 206–207.
3. **`quality` persistido é o subconjunto de projeto.** `preview`, `temporalAA` e `maxFps` são de sessão e **nunca**
   aparecem no arquivo (`SCHEMAS §1.2` l. 199).
4. **`output` é padrão, não resultado.** O job envia `width/height/formats/samples/alpha/dir/basename` efetivos; o
   projeto guarda o que o usuário escolheu como padrão (`SCHEMAS §1.2` l. 202). `output` não tem `layers` na v1
   (`layers` não vazio = `unsupported_feature`, `SCHEMAS §2.3`).
5. **`materialOverrides` não entra em `settings`** (`SCHEMAS §1.2` l. 203) e não altera `Project.materials`
   (`CONTRATO §3.10` l. 457–460).

### 2.2 Projeto × sessão

| Dado | Onde vive | Vai para o arquivo? | Fonte |
|---|---|---:|---|
| `atmosphere.*` (tempo, local, sol, lua, estrelas, nuvens, vento, névoa, céu, exposição, grade) | `Project.render.atmosphere` | **Sim** | `SCHEMAS §1.2` l. 197 |
| `quality.atmosphere`, `quality.shadows`, `quality.textures`, `quality.capture`, `quality.denoise` | `Project.render.quality` | **Sim** | `SCHEMAS §1.2` l. 198 |
| `shadows.*` | `Project.render.shadows` | **Sim** | `SCHEMAS §1.2` l. 200 |
| `ground.*` | `Project.render.ground` | **Sim** | `SCHEMAS §1.2` l. 201 |
| Padrões de `output` (`width`, `height`, `formats`, `samples`, `alpha`, `dir`, `basename`) | `Project.render.output` | **Sim** (com ressalvas de portabilidade) | `SCHEMAS §1.2` l. 202 |
| `materialOverrides` | `Project.render.materialOverrides` | **Sim** | `SCHEMAS §1.2` l. 203; `CONTRATO §3.10` |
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

> **Exposição (esclarecimento).** O task fala em “exposição de prévia” como sessão. O que é sessão é o **valor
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
6. **Um gesto = um desfazer.** Arrastar um slider grava **um** comando `setRender` ao soltar, com etiqueta de
   histórico (FLUXO §5.2 l. 449). Nada de mutação direta de `Project.render`.
7. **Ausente ≠ `null`.** Ausente significa “nunca configurado”; `null` não é uma forma válida do bloco. Resetar
   remove a chave (`resetRender`), voltando ao estado “ausente”.

### 2.4 Conflitos com os documentos existentes (a resolver no gate)

Estes conflitos **não são resolvidos por esta task**. A recomendação aparece na §9; a correção é do dono do documento
indicado, não desta spec.

| ID | Conflito | Evidência | Resolução proposta |
|---|---|---|---|
| **C-R1** | O `FLUXO §5.2` define um `ProjectRender` com `quality{atmosphere,shadows,textures}`, `still{…}`, `materialOverrides` e `skybox` de topo, **sem** `shadows`, `ground` ou `output` no nível do projeto. É a “terceira forma” do N07. | `FLUXO.md` l. 419–447; `REVISAO-FINAL-F0.md` N07 (l. 152–158); `SCHEMAS §1.2` | **SCHEMAS vence.** `FLUXO §5.2` passa a mostrar só a composição da §2.1 (ou aponta para esta spec). Dono: F0.28/FLUXO. |
| **C-R2** | `SCHEMAS §1.2` mapeia `output.dir`/`basename` para `Project.render.output`; `FLUXO §5.2` usa `still.folder`/`still.pattern`, e a UI usa macro `"<projeto>_<data>_<L>x<A>"`, que **não** é um `basename` válido (§2.3: `[A-Za-z0-9._-]{1,120}`, sem extensão). | `SCHEMAS §1.2` l. 202 e §2.3 l. 322–323; `FLUXO.md` l. 440–441; `UI §7.11` | Manter `output.dir`/`basename` como **padrões efetivos**; macro é sessão/UI e expande no job. Se o dono quiser persistir a macro, acrescentar `output.basenamePattern` **opcional** ao SCHEMAS (aditivo, sem terceira forma). Ver `D-R-OUTPUT`. |
| **C-R3** | `SCHEMAS §1.2` põe o HDRI em `atmosphere.sky.skybox` (com `file/rotation/brightness/sunFromBrightest`), mas **não tem `hash`**; `D-HDRI` exige “caminho relativo + hash”; `FLUXO §5.2` cria um `skybox{path,hash}` de topo. | `SCHEMAS §1.2` l. 204; `DECISOES-F0 D-HDRI`; `FLUXO.md` l. 445 e §5.5 | **SCHEMAS vence na localização.** Acrescentar `hash?: "blake3:…"` **dentro** de `atmosphere.sky.skybox` (aditivo) e remover o `skybox` de topo do FLUXO. Ver `D-R-HDRI-HASH`. |
| **C-R4** | `FLUXO §5.6` diz que `schemaVersion` “só sobe quando a primeira escrita acontecer”. Isso não é implementável com um inteiro único gravado em todo save: o arquivo sempre leva a versão do programa. | `FLUXO.md` l. 522; `migrate.ts` l. 316–322 | Trocar por: “a versão sobe **uma vez**, quando a capacidade entra; o arquivo sempre grava a versão atual; o bloco fica ausente até a primeira escrita”. Ver `D-R-SCHEMA-BUMP`. |
| **C-R5** | `CONTRATO §3.10` define override com `color/gloss/opacity/textureMapping` (+ `params` experimental); `packages/model/src/pluginData.ts` tem `ViewMaterialOverrideData` com `color/opacity/gloss/params`, **sem** `textureMapping`. | `CONTRATO-CENA.md` l. 444–462; `pluginData.ts` l. 10–16 | `Project.render.materialOverrides` usa a forma do `CONTRATO §3.10` (v1: quatro campos; sem `params`). Overrides de plugin continuam em `Project.plugins.viewOverrides`. Ver `D-R-OVERRIDE`. |
| **C-R6** | O exportador IFC grava `SettingsJSON`, tipos, materiais, níveis, defaults, vistas, pranchas, grades, gráficos e `view3d`, mas **não** `render`: um round-trip IFC perde o bloco. | `packages/io/src/ifc/ifcHestia.ts` l. 149–175; `ifcImport/hestia.ts` l. 26–41 e 199–215 | Acrescentar `RenderJSON` opcional ao `Pset_Hestia_Project` (subconjunto portátil, sem `output.dir`) e lê-lo no import. Ver `D-R-IFC`. |
| **C-R7** | O seed de `trueNorthOffset` a partir de `localizacao.norteVerdadeiro` não tem convenção de sinal documentada: `localizacao` usa **radianos, horário a partir de +y**; `SCHEMAS` usa **graus** sem dizer o sentido. | `localizacao.ts` l. 10–11 e 28–39; `SCHEMAS §1.1` l. 112 | Definir `trueNorthOffset = graus(norteVerdadeiro)` **com o mesmo sentido** (horário a partir de +y), documentado no SCHEMAS; não somar 180°. Ver `D-R-SEED`. |
| **C-R8** | `PROTOCOLO §3.5` ensina `settings.preview{scale,maxWidth,maxHeight}`, que não existe no SCHEMAS (N06). Se `preview` fosse persistido, seria uma quarta forma. | `REVISAO-FINAL-F0.md` N06 (l. 143–150); `PROTOCOLO.md` §3.5 | `preview` é **sessão**; não entra em `Project.render` nem no `settings` canônico. O exemplo do PROTOCOLO deve ser corrigido (dono F0.28/ARQ). `quality.preview` continua sendo o preset canônico. |
| **C-R9** | `FLUXO §5.1` põe “Exposição, cor, lente” em `Project.render`; o CONTRATO trata câmera/lente como sessão e só exposição/grade como settings. | `FLUXO.md` l. 405; `CONTRATO §3.7`; `SCHEMAS §1` | Persistir exposição (`atmosphere.exposure`) e cor/grade (`atmosphere.grade`); **lente/câmera** (FOV, projeção, near/far) fica na sessão. Corrigir a linha do FLUXO. |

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
| `output` | `width = 1920`, `height = 1080`, `formats = ["png","exr"]`, `samples = 64`, `alpha = true`, `dir = <projeto>/Renderizacoes` (desktop), `basename = null` (gerado no job) | `FLUXO §5.2` l. 459; `UI §7.11`; `SCHEMAS §2.3` | **Sim** para `dir` (desktop/web) e para a existência de encoder de EXR; o job valida |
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
  `output` e `materialOverrides` são gravados inteiros, com todos os campos exigidos pelo schema. Isso evita um
  “objeto meio preenchido” que dependeria da versão do programa para ser lido.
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
3. um campo é opcional, mas a ausência dele num leitor antigo causaria **perda silenciosa** de dados que o usuário
   editou — o caso de `Project.render`.

**Não sobe** quando:

1. o campo é opcional e aditivo, ausente = comportamento anterior, e o leitor antigo simplesmente ignora;
2. o campo é derivado/recalculável e não representa escolha do usuário;
3. o dado vive fora do arquivo (sessão, galeria, cache).

> Há uma tensão real com `docs/handoff/regras-gerais.md` l. 5 (“não incremente `SCHEMA_VERSION`; campos novos devem
> ser opcionais”). Essa regra existe para campos de modelo em que ignorar é inofensivo. `Project.render` é diferente:
> um programa v30 que abrir um arquivo com render e salvar **apaga** atmosfera/qualidade/saída sem avisar. Por isso a
> recomendação é subir para **31** com migração vazia (`31: (raw) => ({ ...raw })`), como já foi feito em 24 → 25,
> 25 → 26 e 29 → 30 por motivo equivalente. Decisão: `D-R-SCHEMA-BUMP`.

### 4.3 Regra de migração `vN → vN+1`

1. Acrescentar `N: (raw) => …` em `migrations` (`migrate.ts`), com comentário do que entrou e por quê.
2. A migração **não reescreve dados que não precisam mudar**. Para um bloco novo opcional, devolver `{ ...raw }`.
3. Atualizar `SCHEMA_VERSION`, o cabeçalho de versões em `types.ts` e as asserções de versão nos testes
   (`esquema.test.ts`, `esquema30.test.ts` e o novo `esquema31.test.ts`).
4. `migrateProject` continua recusando `v > SCHEMA_VERSION` com `SchemaError` (“mais novo que este programa”).
5. A cadeia é **cumulativa**: um arquivo v1 chega a v31 passando por todas as migrações; nenhuma migração pode
   depender de a anterior ter rodado “recentemente”.
6. A migração é **idempotente** na prática: rodar `migrateProject` sobre a saída de `migrateProject` não muda nada.
7. O bloco `render` **não** é criado pela migração. Arquivo antigo continua sem `render`; a semeadura é em memória.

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
| `schemaVersion = 31`, com `render: 1` | Abre; bloco lido e completado; round-trip preserva |
| `schemaVersion = 31`, sem `render` | Abre; sem bloco; semeadura em memória |
| `schemaVersion > 31` | `SchemaError`: “Arquivo de versão X é mais novo que este programa (31)” |
| `schemaVersion ≤ 31`, `render.version > 1` | Abre em modo tolerante: bloco cru preservado, UI somente leitura, job usa defaults ou bloqueia com aviso |

O round-trip de um arquivo antigo **não deve** introduzir `render`. O round-trip de um arquivo novo **deve** preservar
o bloco byte a byte em termos de JSON (mesma ordem de chaves não é exigida; igualdade profunda de valores é).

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
| `output.formats` vazio | Default `["png"]`? **Não.** É inválido: aplica o default da semeadura e avisa | `render-field-invalid` |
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
4. **O bloco preservado cru não é usado no job** enquanto `version` for desconhecida; nesse caso a UI não oferece
   captura ou usa defaults explícitos com aviso.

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

<!-- F0.29-CONTINUA -->

