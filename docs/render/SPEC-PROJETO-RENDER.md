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

<!-- F0.29-CONTINUA -->
