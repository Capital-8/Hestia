# Features renderer-only × Hestia (F0.26)

**Task:** F0.26 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like` · **HEAD:** `be360461`
**Papel:** matriz única das features que o renderer pode implementar antes do modelo de projeto, com a coluna que
falta em cada uma, a flag canônica, a fase e o critério de aceite. É a fonte que o check
`scripts/check-render-contracts.mjs` lê para exigir flag de toda feature `renderer-only`.
**Não substitui:** `SCHEMAS.md` (forma do fio), `CONTRATO-CENA.md` (cena), `DECISOES-F0.md` (decisões),
`PLANO-EXECUCAO.md` (fases) e as specs de comportamento. Onde este documento divergir de uma spec, a spec vence e
a divergência vira lacuna na §7.

**Fontes lidas:** `CHECKLIST-IMPLEMENTACAO.md`, `TRACEABILITY.md`, `SCHEMAS.md`, `DECISOES-F0.md`,
`PLANO-EXECUCAO.md`, `enscape-like/SPEC-MATERIAIS-PBR.md`, `SPEC-ILUMINACAO-ARTIFICIAL.md`,
`SPEC-TERRENO-VEGETACAO-AGUA.md`, `SPEC-CAMERA-LENTE.md`, além de `CONTRATO-CENA.md`, `PROTOCOLO.md`, `UI.md`,
`SPEC-QUALIDADE-PRESETS.md`, `SPEC-POST-AA-LENTE.md`, `packages/model/src/types.ts`,
`packages/plugin-api/src/scene.ts` e `scripts/check-render-contracts.mjs`.

> **Regra de ouro.** O renderer pode existir antes do modelo. O que **não** pode é a UI ligar, a flag ser
> anunciada ou o dado ser gravado num projeto real antes de todas as colunas aplicáveis estarem prontas. Feature
> sem uma coluna aplicável é **`renderer-only`** — o token é literal porque o check o procura.

---

## 0. Resumo executivo

1. **35 features mapeadas; nenhuma `completo` no HEAD.** O renderer (`crates/render`, `crates/hestia-renderer`
   desenhando) não existe; logo `Renderer=não` e `Teste=não` em todas as linhas. A matriz serve ao gate de cada
   fase, não a um retrato de "quase pronto".
2. **O maior bloqueador da v1 não é gráfico, é de modelo:** `Project.render` **não existe** em
   `packages/model/src/types.ts`, mas `SCHEMAS §1.2` mapeia atmosfera, qualidade, sombras, terreno, saída e
   overrides para ele. Sem esse bloco, a decisão "ambiente/qualidade/presets no projeto" (PLANO, decisão 2) não se
   cumpre. É a lacuna **F26-L1**, dono ARQ, fase v1.
3. **O modelo de projeto cresceu por outro caminho:** `Material` já tem `aparencia.rugosidade`, `aparencia.metal`,
   `aparencia.opacidade` e `aparencia.cor` (`materialBlocks.ts`), mas não `emissive`, `ior`, `specular`, `height`,
   `alphaCutoff` nem `shadingModel`. `Terrain` e `TerrainRegion` existem e têm `materialId`, mas não há camadas
   com *splat*. Não existe elemento `Light` nem `Water`.
4. **O snapshot de fio tem três superfícies que divergem:** `CONTRATO-CENA.md` (documento), `packages/plugin-api/
   src/scene.ts` (tipo TS real) e o schema JSON. O TS **não** tem `terrain`, `lights`, `metalness`, `alphaMode`
   nem `normalScale`; tem `projection: "orthographic"` e `orthoHeight`, que o CONTRATO trata como v2 ignorado.
   A coluna `Snapshot` marca `parcial` onde isso ocorre (**F26-L9**).
5. **Unidades de luz são uma contradição aberta:** `CONTRATO-CENA §3.6` diz `lm` para point/spot e `cd` para
   área; `SPEC-ILUMINACAO §8.1` recomenda `cd` para pontuais e `cd/m²` para área, com `lm` só na importação.
   Precisa de decisão antes da v1.5 (**F26-L2**).
6. **A taxonomia de flags precisa de reconciliação:** o CONTRATO/PROTOCOLO usam tokens guarda-chuva (`lights`,
   `ortho`, `displacement`); esta matriz usa nomes granulares (`light.point`, `camera.ortho`, `material.height`).
   A F1 deve atualizar `hello.render.features` de forma aditiva e manter alias só até a fase seguinte
   (**F26-L3/L4**).
7. **Ordem recomendada:** v1 (pós + câmera perspectiva + terreno base + material base), v1.5 (luzes analíticas
   point/spot/unidades/sombras), v2 (vidro/emissivo/máscara/área/IES/água base/camadas de terreno/vegetação/
   ortho/two-point), F5 (estéreo) e F6 (refração/caustics, clearcoat/subsurface, emissivo como luz e upscalers).
8. **Nenhuma linha depende de arquivo do Enscape.** Quando a spec cita um comportamento do Enscape, o critério de
   aceite é nosso (teste numérico, golden próprio ou hash), nunca comparar com asset proprietário.
9. **Fixture sintética é permitida; default em projeto real não.** Teste de renderer usa cena sintética declarada
   no teste; projeto real só recebe campo quando o modelo e a migração existirem, e campo ausente continua
   significando "default do renderer", não um valor gravado.
10. **Critério de saída desta task:** toda linha tem flag não vazia, toda flag tem fase, dono e critério de aceite;
    nenhuma feature fora desta tabela pode ser anunciada.

---

## 1. Definição de pronto e como ler

### 1.1 Fórmula

Uma feature é **`completo`** somente quando todas as colunas abaixo são verdadeiras (ou comprovadamente
inaplicáveis, marcadas `—`):

```
Modelo + Migração + UI + Snapshot + Renderer + Teste + Flag ligada = completo
```

Faltando **qualquer** coluna aplicável, o estado é **`renderer-only`**:

```
qualquer coluna em {não, parcial, [?]}  ⇒  renderer-only
```

A flag é a última coluna a ligar. Ela anuncia "o backend faz", não "a UI mostra" nem "o schema aceita". Uma flag
ligada sem teste é o mesmo que uma feature quebrada.

### 1.2 Colunas

| Coluna | O que significa | Fonte de verdade |
|---|---|---|
| **Feature** | Nome curto da capacidade, na linguagem do produto | esta tabela |
| **Modelo** | O campo/elemento existe em `packages/model/src/types.ts` (documento do projeto) | `types.ts`, `materialBlocks.ts`, `terrainTypes.ts`, `sheet.ts` |
| **Migração** | Existe teste de compatibilidade de arquivo antigo (arquivo sem o campo carrega e cai no default do renderer). `—` = a feature não persiste no projeto | `SCHEMA_VERSION` e migrações de `packages/model` |
| **UI** | O controle existe e está **habilitado** na view `render` | `UI.md` §7 |
| **Snapshot** | O campo existe **e tem efeito** no fio: `CONTRATO-CENA.md` **e** `packages/plugin-api/src/scene.ts` | `CONTRATO-CENA` §3/§6; `scene.ts` |
| **Renderer** | O passe/caminho existe e produz imagem | `crates/render` (planejado), `crates/hestia-renderer` |
| **Teste** | Há teste automatizado do comportamento (não só do tipo) | `tests/render/**`; teste unitário no crate |
| **Flag** | Token canônico anunciado em `hello.render.features` (ou bloco equivalente) | §3 deste documento |
| **Fase** | Primeira fase em que a linha pode ficar `completo` | `PLANO-EXECUCAO.md` §Fases |
| **Dono** | Quem fecha a linha | `DECISOES-F0.md` legenda |
| **Estado** | `completo` ou `renderer-only` (derivado; nunca editado à mão) | §1.1 |

### 1.3 Legenda de células

| Valor | Significado |
|---|---|
| `sim` | Existe, está ligado e tem teste quando a coluna pede teste. |
| `parcial (...)` | Existe em parte; o parêntese diz exatamente o que falta. Conta como falta para o estado. |
| `não` | Deveria existir e não existe. Conta como falta. |
| `—` | Não se aplica à feature (ex.: pós-processamento não vai no snapshot de cena; campo de sessão não persiste). **Não** conta como falta. |
| `[?]` | Incerto; a lacuna está na §7. Conta como falta até ser resolvido. |

> **`—` ≠ `não`.** `—` é uma decisão de arquitetura ("este dado não pertence a esta camada"); `não` é uma
> pendência. Quem trocar um `—` por `não` sem justificativa transforma uma feature completa em `renderer-only`
> por engano; quem trocar um `não` por `—` esconde trabalho.

### 1.4 O que conta como "Snapshot"

O snapshot é o `RenderSceneSnapshot` do `CONTRATO-CENA §3`, implementado em `packages/plugin-api/src/scene.ts`.
Para marcar `sim`, os dois precisam concordar:

- `CONTRATO-CENA` descreve o campo com semântica e faixa;
- `scene.ts` expõe o campo no tipo `SceneSnapshot`/`SceneMaterial`/`SceneCamera`;
- o schema JSON de job (quando o campo é de settings) aceita o valor.

Hoje o TS está atrás do documento em `terrain`, `lights`, `metalness`, `alphaMode` e `normalScale`; por isso
essas linhas são `parcial`, não `sim` (**F26-L9**).

---

## 2. Matriz

> **Como o check lê esta tabela.** Ele procura o primeiro cabeçalho que tenha uma célula `Feature` e uma célula
> `Flag`, percorre as linhas contíguas e exige flag não vazia em toda linha cujo texto contenha `renderer-only`.
> Por isso: (a) a tabela abaixo é contígua; (b) a coluna `Estado` usa o token literal; (c) a célula `Flag` nunca
> fica `—`; (d) não há `|` dentro de célula. Ver §8.

| Feature | Modelo | Migração | UI | Snapshot | Renderer | Teste | Flag | Fase | Dono | Estado |
|---|---|---|---|---|---|---|---|---|---|---|
| Material — alpha blend | `parcial (opacity; sem alphaMode)` | `— (opacity já existe)` | `parcial (slider opacity; sem alphaMode)` | `parcial (CONTRATO sim; TS sem alphaMode)` | `não` | `não` | `material.alpha` | v1 | RENDER/UI | renderer-only |
| Material — metalness | `parcial (aparencia.metal)` | `— (campo opcional já existe)` | `não (D-METALNESS-UI v2)` | `parcial (CONTRATO sim; TS sem)` | `não` | `não` | `material.metalness` | v1 (UI v2) | RENDER/UI | renderer-only |
| Material — normalScale | `não` | `não` | `não (D-DOUBLE-SIDED-UI v2)` | `parcial (CONTRATO sim; TS sem)` | `não` | `não` | `material.normalScale` | v1 (UI v2) | RENDER/UI | renderer-only |
| Emissivo — cor + intensidade | `não` | `não` | `não` | `não (v2 em §3.4)` | `não` | `não` | `material.emissive` | v2 (como luz: F6) | RENDER/UI | renderer-only |
| IOR (vidro/água) | `não` | `não` | `não` | `não` | `não` | `não` | `material.ior` | v2 | RENDER | renderer-only |
| Transmissão / espessura (vidro) | `não` | `não` | `não` | `não` | `não` | `não` | `material.transmission` | v2 | RENDER | renderer-only |
| Specular (F0 dielétrico) | `não` | `não` | `não` | `não` | `não` | `não` | `material.specular` | v2 | RENDER/UI | renderer-only |
| Height / POM | `não` | `não` | `não (controle displacement desabilitado)` | `não (slot displacement é v2)` | `não` | `não` | `material.height` | v2 | RENDER | renderer-only |
| Alpha cutoff (mask) | `não` | `não` | `não` | `não (mask é v2)` | `não` | `não` | `material.alphaCutoff` | v2 | RENDER/UI | renderer-only |
| Shading model (vidro/clearcoat/subsurface) | `não (category é texto livre, não enum)` | `não` | `não` | `não` | `não` | `não` | `material.shadingModel` | v2 (vidro) / F6 (clearcoat/subsurface) | RENDER/ARQ | renderer-only |
| Luz pontual (point) | `não (sem elemento de luminária)` | `não` | `não (desabilitado, §7.5)` | `parcial (stub v2; TS sem lights)` | `não` | `não` | `light.point` | v1.5 | RENDER/ARQ | renderer-only |
| Luz spot | `não` | `não` | `não` | `parcial (stub v2; TS sem lights)` | `não` | `não` | `light.spot` | v1.5 | RENDER/ARQ | renderer-only |
| Unidades fotométricas | `não (sem Light.unit)` | `não` | `não` | `parcial (lm em §3.6 × cd na SPEC §8.1)` | `não` | `não` | `light.units` | v1.5 | ARQ/RENDER | renderer-only |
| Sombras locais | `não` | `não` | `não` | `parcial (só castShadow)` | `não` | `não` | `light.shadows` | v1.5 (spot) / v2 (point) | RENDER | renderer-only |
| Luz de área (rect/line/disc/sphere) | `não` | `não` | `não` | `parcial (kind area; sem LTC/line/disc)` | `não` | `não` | `light.area` | v2 | RENDER | renderer-only |
| IES (LM-63) | `não` | `não` | `não` | `não` | `não` | `não` | `light.ies` | v2 | RENDER | renderer-only |
| Luz hemisférica | `não` | `não` | `não` | `não (kind sem hemi)` | `não` | `não` | `light.hemi` | v2 | RENDER | renderer-only |
| Água — superfície/plano | `não (sem elemento Water)` | `não` | `não` | `não` | `não` | `não` | `water` | v2 (base) / F6 (refração) | RENDER/ARQ | renderer-only |
| Água — refração | `não` | `não` | `não` | `não` | `não` | `não` | `water.refraction` | F6 | RENDER | renderer-only |
| Água — caustics | `não` | `não` | `não` | `não` | `não` | `não` | `water.caustics` | F6 | RENDER | renderer-only |
| Terreno — project/plane/none | `parcial (Terrain existe; Project.render.ground não)` | `não` | `sim (§7.8)` | `parcial (CONTRATO sim; TS sem terrain)` | `não` | `não` | `terrain.plane` | v1 | RENDER | renderer-only |
| Terreno — camadas/splat | `parcial (regiões com materialId; sem splat)` | `não` | `não` | `não` | `não` | `não` | `terrain.layers` | v2 | RENDER/ARQ | renderer-only |
| Vegetação/grama | `não` | `não` | `não` | `não` | `não` | `não` | `vegetation` | v2 | RENDER/ARQ | renderer-only |
| Câmera — eixo do FOV + aspect | `não` | `— (job/sessão)` | `parcial (slider FOV; sem eixo)` | `não (só fovY)` | `não` | `não` | `camera.fovAxis` | v1 | ARQ/RENDER | renderer-only |
| Câmera ortográfica | `parcial (SheetView3DCamera.ortho, só prancha)` | `— (campo opcional)` | `parcial (select desabilitado; vista 3D tem ortho)` | `parcial (TS tem projection/orthoHeight; CONTRATO diz v2)` | `não` | `não` | `camera.ortho` | v2 | ARQ/RENDER | renderer-only |
| Câmera two-point | `não` | `— (job/sessão)` | `não` | `não` | `não` | `não` | `camera.twoPoint` | v2 | ARQ/RENDER | renderer-only |
| Câmera estéreo | `não` | `— (job)` | `não` | `não (panorama tem stereo próprio)` | `não` | `não` | `camera.stereo` | F5 | ARQ/RENDER | renderer-only |
| Presets/qualidade (5 valores) | `não (Project.render ausente)` | `não` | `sim (§7.3/§7.10/§7.11)` | `— (settings no job)` | `não` | `não` | `quality.presets` | v1 | UI/ARQ | renderer-only |
| Resolução de saída | `não (Project.render.output ausente)` | `não` | `sim (§7.11)` | `— (settings no job)` | `não` | `não` | `output.resolution` | v1 | UI/ARQ | renderer-only |
| Upscale / escala de prévia | `não` | `— (sessão)` | `parcial (previewScale; sem upscaler)` | `— (sessão)` | `não` | `não` | `quality.upscale` | v1 (escala) / F6 (FSR/DLSS) | UI/RENDER | renderer-only |
| Pós — bloom | `não (Project.render.grade ausente)` | `não` | `sim (grade.bloom)` | `— (settings)` | `não` | `não` | `post.bloom` | v1 | RENDER | renderer-only |
| Pós — DOF | `não` | `— (job)` | `não` | `— (settings)` | `não` | `não` | `post.dof` | v1 (still) / v2 (UI) | RENDER/UI | renderer-only |
| Pós — TAA | `não` | `— (sessão)` | `sim (temporalAA)` | `— (sessão)` | `não` | `não` | `post.taa` | v1 (prévia) / v2 (histórico) | RENDER | renderer-only |
| Pós — motion blur | `não` | `— (sessão)` | `não` | `— (sessão)` | `não` | `não` | `post.motionBlur` | v2/F5 | RENDER | renderer-only |
| Pós — FXAA | `não` | `— (sessão)` | `não` | `— (sessão)` | `não` | `não` | `post.fxaa` | v2 | RENDER | renderer-only |

---

## 3. Flags canônicas

### 3.1 Regras de nome

1. **Forma:** `namespace.subcapacidade`, tudo minúsculo antes do ponto; depois do ponto, camelCase quando a
   capacidade tem duas palavras (`camera.twoPoint`, `material.alphaCutoff`, `post.motionBlur`).
2. **Um token = uma capacidade.** Nada de guarda-chuva (`lights` não é flag de nenhuma linha desta matriz) e nada
   de token que signifique coisas diferentes em fases diferentes.
3. **A flag é promessa do renderer**, não do schema nem da UI. `material.ior` só liga quando o passe transparente
   usa o IOR de verdade; `camera.ortho` só liga quando a matriz e o LOD ortográfico funcionam.
4. **O mesmo token** aparece no `hello.render.features`, no teste, no fixture e nesta tabela. Teste que compara
   string é obrigatório; token com typo é feature invisível.
5. **Aditivo dentro do major.** Flag nova entra em minor; flag não some sem fase de alias. Alias fica **uma**
   fase, com aviso, e nunca é usado por UI/teste novo.
6. **Flag ausente = campo opcional ignorado com aviso** (`unsupported_feature`, CONTRATO §6.2); campo obrigatório
   sem flag = erro, não clamp.

### 3.2 Tabela por namespace

| Namespace | Flags | Onde anunciar | Observação |
|---|---|---|---|
| `material.` | `material.alpha`, `material.metalness`, `material.normalScale`, `material.emissive`, `material.ior`, `material.transmission`, `material.specular`, `material.height`, `material.alphaCutoff`, `material.shadingModel` | `hello.render.features` | `alpha` cobre opaque/blend; `alphaCutoff` cobre mask. `height` substitui o token legado `displacement`. |
| `light.` | `light.point`, `light.spot`, `light.units`, `light.shadows`, `light.area`, `light.ies`, `light.hemi` | `hello.render.features` | Granular por forma. `lights` é alias de família, não flag efetiva. |
| `water` / `water.` | `water`, `water.refraction`, `water.caustics` | `hello.render.features` | `water` = superfície base (normais + Fresnel + absorção). `refraction` e `caustics` são sub-capacidades. |
| `terrain.` | `terrain.plane`, `terrain.layers` | `hello.render.features` | `plane` cobre project/plane/none; `layers` cobre splat/blend. |
| `vegetation` | `vegetation` | `hello.render.features` | Inclui scatter, alpha test e vento; sub-flags só se o benchmark exigir. |
| `camera.` | `camera.fovAxis`, `camera.ortho`, `camera.twoPoint`, `camera.stereo` | `hello.render.features` | `fovAxis` cobre eixo do FOV + aspect explícito. `stereo` é captura (F5), não prévia. |
| `quality.` / `output.` | `quality.presets`, `quality.upscale`, `output.resolution` | `features` ou bloco `capabilities` **[?]** | São aceitação de settings, não campos de cena. Ver **F26-L10**. |
| `post.` | `post.bloom`, `post.dof`, `post.taa`, `post.motionBlur`, `post.fxaa` | `features` ou bloco `capabilities` **[?]** | Pós é renderer-first: não depende de modelo/snapshot. Ver **F26-L10**. |

> **Total:** 35 flags. Nenhuma linha da §2 usa alias na coluna `Flag`. Os tokens `panorama`, `video`, `layers`,
> `mesh.*`, `ktx2`, `rt`, `instancing`, `lod` e `visibility.filter` continuam válidos no PROTOCOLO e **não** são
> redefinidos aqui; `panorama`/`video`/`layers` têm contrato próprio na F0.2/F0.5.

### 3.3 Reconciliação com os tokens atuais

| Token atual | Onde está | Canônico nesta matriz | Ação na F1 |
|---|---|---|---|
| `lights` | `CONTRATO-CENA §6.2`; `UI §7.5` | `light.point` + `light.spot` (+ `light.hemi`, `light.area`, `light.ies`, `light.units`, `light.shadows`) | Anunciar os granulares; manter `lights` como alias de família **só** na v1.5 e remover na v2. |
| `ortho` | `CONTRATO-CENA §6.2` | `camera.ortho` | Renomear; alias `ortho` por uma fase. |
| `displacement` | `CONTRATO-CENA §6.2`; `UI §7.7` | `material.height` | Renomear; alias `displacement` por uma fase. O campo do material é `height` (SPEC-MATERIAIS §4.3). |
| `material.alpha` | `PROTOCOLO`; `CONTRATO §6.2` | `material.alpha` (sem mudança) | Separar `material.alphaCutoff` quando `mask` entrar (v2). |
| `material.metalness` | `PROTOCOLO`; `CONTRATO §6.2` | `material.metalness` (sem mudança) | Nenhuma; só falta UI (D-METALNESS-UI). |
| `terrain.plane` | `PROTOCOLO`; `CONTRATO §6.2` | `terrain.plane` (sem mudança) | Nenhuma. |
| `panorama`, `video`, `layers` | `PROTOCOLO` | fora desta matriz | Não renomear; têm contrato de job/captura. |

### 3.4 Alias e compatibilidade

- O backend **pode** anunciar `lights` e `light.point` juntos por uma fase; o teste novo sempre lê o granular.
- Alias nunca aparece em UI, fixture novo ou teste novo. Se aparecer, é dívida e o check de contratos deve
  acusar na revisão (não no script atual, que só valida a presença da flag).
- Remoção de alias é mudança de major de `hello.render.features`; a fase de remoção está na tabela acima.

---

## 4. Regras de habilitação

1. **UI só liga com modelo + renderer.** Enquanto um dos dois falta, o controle fica desabilitado **com motivo e
   próximo passo**, como "Luzes artificiais" em `UI §7.5` ("O modelo ainda não tem luminárias") e
   "Ortográfica v2". Cinza sem explicação é regressão de produto.
2. **Sem dado real = desligado.** A flag não liga por existir schema, botão ou fixture. Ela liga quando o caminho
   real (projeto → snapshot → renderer → arquivo) funciona. Feature sem dado real fica desligada, não "ligada
   com fallback silencioso".
3. **Fixture sintética é permitida.** `tests/render/fixtures/**` pode conter cena/material/luz sintéticos para
   exercitar o renderer. A fixture é declarada no teste (nome/`case.json`/comentário), **nunca** é copiada para
   `Project`, nunca vira default e nunca é apresentada como benchmark de produto. Padrão glTF de `alphaCutoff`
   (0.5) é valor de teste, não valor gravado.
4. **Sem default hardcoded em projeto real.** Nenhuma migração escreve `emissive = 0`, `ior = 1.5`,
   `specular = 0.5` ou `alphaCutoff = 0.5` no arquivo do usuário. Campo ausente significa "default do renderer";
   defaults do renderer vivem no schema de settings ou em constantes com `fonte:`/`spec:` (check §4). O projeto
   só ganha o campo quando o usuário o define.
5. **Ordem de ligação:** renderer → teste → flag → UI. A UI pode ser construída antes, atrás de estado
   desabilitado, mas não pode gravar dado nem anunciar flag.
6. **Flag desligada não quebra cena.** Campo opcional é ignorado com aviso; campo obrigatório é
   `unsupported_feature`/erro explícito. Nunca clamp silencioso (SCHEMAS §1.3).
7. **Uma linha por capacidade.** Se duas features compartilham passe, continuam duas linhas e duas flags (ex.:
   `material.ior` e `material.transmission`); o teste pode ser compartilhado, a flag não.
8. **Toda feature nova entra aqui antes do código.** Sem linha, não há flag; sem flag, o check reprova e a
   feature não pode ser anunciada. A tabela é o backlog executável, não um relatório pós-fato.
9. **Não apagar linha para "passar no check".** `renderer-only` é estado, não escopo. Se a feature saiu do
   produto, a linha vira `ADIADA` na §7 com decisão e data; não desaparece.
10. **Sem dependência de asset do Enscape.** Golden, textura, LUT e perfil IES são nossos; o critério de aceite
    nunca é "igual ao arquivo X do Enscape". A paridade visual é gate separado (BENCHMARK §4.3).
