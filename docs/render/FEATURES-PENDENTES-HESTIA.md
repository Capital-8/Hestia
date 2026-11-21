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
4. **O snapshot de fio tem duas implementações que divergem:** `CONTRATO-CENA.md` (documento) e
   `packages/plugin-api/src/scene.ts` (tipo TS real); os schemas JSON cobrem settings/job, não a cena. O TS **não**
   tem `terrain`, `lights`, `metalness`, `alphaMode`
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
| **Flag** | Token canônico anunciado pelo backend (bloco de capacidades ou equivalente) | §3 deste documento |
| **Fase** | Fase-alvo do **renderer**; o parêntese diz o que fecha depois e adia o estado `completo` | `PLANO-EXECUCAO.md` §Fases |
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
| Material — alpha blend | `sim (opacity)` | `— (opacity já existe)` | `sim (slider opacity)` | `parcial (CONTRATO sim; TS sem alphaMode)` | `não` | `não` | `material.alpha` | v1 | RENDER/UI | renderer-only |
| Material — metalness | `sim (aparencia.metal)` | `— (campo opcional já existe)` | `não (D-METALNESS-UI v2)` | `parcial (CONTRATO sim; TS sem)` | `não` | `não` | `material.metalness` | v1 (UI v2) | RENDER/UI | renderer-only |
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

---

## 5. Ordem por fase

### 5.1 A dependência que manda na ordem

```
contrato (forma) → modelo → migração/compatibilidade → renderer → teste → UI → flag
```

O contrato é o que mais custa mudar depois (R01); o modelo toca arquivo do usuário; o renderer pode ser
construído atrás de flag; a UI sem renderer é promessa quebrada. Por isso a fase do `completo` é a **mais tardia**
das colunas aplicáveis, não a fase em que o shader fica bonito. A coluna `Fase` da §2 registra a fase do
renderer; o parêntese registra o que atrasa o `completo`.

### 5.2 O que entra em cada fase

> **Entra nesta fase** = o caminho de renderer. A linha só fica `completo` quando o parêntese da §2 fechar.

| Fase | Entra nesta fase | Fica de fora | Por quê | Portão |
|---|---|---|---|---|
| **v1** (F1–F4) | `material.alpha`, `material.metalness`, `material.normalScale`, `camera.fovAxis`, `terrain.plane`, `quality.presets`, `output.resolution`, `quality.upscale` (só escala de prévia), `post.bloom`, `post.dof` (still), `post.taa` (prévia) | emissivo, ior, transmissão, specular, height, alphaCutoff, shadingModel, luzes, água, camadas de terreno, vegetação, ortho, two-point, estéreo, upscalers, motion blur, FXAA | A v1 já promete still 4K + prévia 1080p/30 (CHECKLIST §2/§3) sem aumentar a superfície do contrato. Essas features usam campos que o CONTRATO 1.2 ou os settings já têm, ou são internas do pós. O único trabalho de modelo é `Project.render` (**F26-L1**) e campos opcionais de material. | F4: still 4K `capture` ≤ 60 s; prévia 1080p ≥ 30 fps; 3× 1 hash |
| **v1.5** | `light.point`, `light.spot`, `light.units`, `light.shadows` (spot) | área, IES, hemisférica, emissivo como luz | `SPEC-ILUMINACAO §7.2`: luz analítica 1/d² + janela em forward+ 2D, sem BVH. É barato, correto e desbloqueia interior/noturno antes do RT. Exige elemento `Light`, ativação do contrato de luzes e um caso de benchmark. | Testes de energia/cone/sombra + caso noturno; sem regressão no still diurno |
| **v2** | `material.emissive`, `material.ior`, `material.transmission`, `material.specular`, `material.height`, `material.alphaCutoff`, `material.shadingModel` (vidro), `light.area`, `light.ies`, `light.hemi`, `water`, `terrain.layers`, `vegetation`, `camera.ortho`, `camera.twoPoint` | refração/caustics, clearcoat/subsurface, FSR/DLSS, emissivo como luz | Cada uma exige contrato + modelo + migração + UI + caso de benchmark. Agrupar materiais (emissivo/specular/ior/shadingModel) amortiza uma única mudança de `MaterialGpu`; vidro/água/vegetação compartilham o passe transparente e o alpha test. LTC e IES são caros, mas não são RT. | Gate v2 + caso por feature; still determinístico preservado |
| **F5** | `camera.stereo` | estéreo na prévia e no still | Estéreo é variante de **captura** (panorama/vídeo), não de cena. `SPEC-CAMERA §7.4` exige que não vaze para o still; o job declara o modo. | Costura/progresso do panorama/vídeo; still sem estéreo por default |
| **F6** | `water.refraction`, `water.caustics`, `material.shadingModel` (clearcoat/subsurface), `material.emissive` como luz (ReSTIR/MIS), `quality.upscale` (FSR/DLSS/XeSS) | — | Dependem de RT/BVH, leitura de cor/profundidade da cena ou histórico temporal. Só depois de F4/F5 estáveis, com orçamento medido; são qualidade opcional. | Benchmark F6; orçamento e determinismo do still |

> **Fase com parêntese.** `v1 (UI v2)` significa: o renderer entra na v1, mas a linha só fica `completo` quando a
> UI fechar na v2. O mesmo vale para `v2/F5`, `v1 (still) / v2 (UI)` e `v1 (escala) / F6 (upscalers)`. A fase
> externa é a do renderer; a do parêntese é a do `completo`.

> **Conflito a resolver antes da v1.5 (F26-L13).** `CONTRATO-CENA §8` diz que luzes artificiais são **v2**;
> `SPEC-ILUMINACAO §7.2` propõe uma **v1.5** com point/spot analíticos. As duas leituras são compatíveis se a
> v1.5 for um marco de produto dentro do minor 1.x, mas o dono precisa ratificar antes de a flag `light.point`
> ser anunciada. Enquanto não houver ratificação, a fase efetiva é **v2**.

### 5.3 Por que não antecipar

| Feature | Se antecipar para v1 | Consequência |
|---|---|---|
| `material.emissive` | Precisa de campo no modelo, migração e UI; sem isso a flag não liga e a UI não pode gravar. | Contrato e arquivo do usuário mudam antes do still estar estável; R01/R06. |
| `material.ior` + `transmission` | Exige passe transparente ordenado e `MaterialGpu` novo. | Atrasa o still 4K e o determinismo (C10) sem ganho no caso diurno. |
| `light.area` + `light.ies` | Exige LTC própria e parser LM-63; sombras locais em atlas. | Custo alto e sem caso de benchmark na v1; vira "feature de demo". |
| `water` + `vegetation` | Exige alpha test, scatter, vento determinístico e caso próprio (C17). | Muda o escopo ratificado (D-ESCOPO-TERRENO) e o orçamento de F1–F4. |
| `camera.ortho` | Exige permutação de LOD/culling, não só matriz (SPEC-CAMERA §2.3). | Quebra o LOD do raster e o orçamento; melhor depois do caminho perspectiva estável. |
| `post.fxaa` | A v1 usa "sem AA" na captura; FXAA é v2 (SCHEMAS §3.2). | Mascararia custo de TAA e mudaria o hash do still sem decisão. |

### 5.4 Dependências entre linhas

- `material.shadingModel` (vidro) depende de `material.ior` + `material.transmission` + `material.alphaCutoff`.
- `material.alphaCutoff` é pré-requisito de `vegetation` (alpha test) e de folhagem em geral.
- `water` depende do passe transparente (o mesmo de `shadingModel` vidro) e de `settings.atmosphere` para o sol.
- `light.area` depende de `light.units` (radiância) e de LUT LTC gerada por nós.
- `light.ies` depende de `light.units` e do parser LM-63; `light.shadows` depende de `light.point`/`light.spot`.
- `camera.twoPoint` depende de `camera.fovAxis` (aspect/eixo) e do lens shift; `camera.ortho` depende de um
  caminho de LOD sem divisão por distância.
- `post.motionBlur` depende de velocity; `post.taa` (histórico) depende de jitter + velocity; `quality.upscale`
  (F6) depende do histórico de `post.taa`.
- `terrain.layers` depende de `terrain.plane` (a entidade e o modo já existem) e de `material.*` para as camadas.

---

## 6. Critérios de aceite por feature

> **Como ler.** Cada item é uma asserção que um teste consegue negar. `[unit]` = teste numérico/unitário no crate
> ou no TS; `[schema]` = validação de contrato; `[golden]` = imagem de referência própria; `[hash]` = 3
> execuções com 1 hash; `[perf]` = orçamento medido; `[compat]` = arquivo antigo carrega; `[ui]` = teste de
> estado da view. Nenhum critério compara com arquivo do Enscape.

### 6.1 Materiais

- **`material.alpha`** — `[schema]` `opacity` fora de 0…1 = `invalid_scene`; `[unit]` `opacity=1` vai ao passe
  opaco e `0<opacity<1` ao transparente; `[hash]` still com `opacity=0.5` é idêntico em 3 execuções.
- **`material.metalness`** — `[unit]` `metal=0` ⇒ F0 = 0.04 ± 1e-4; `metal=1` ⇒ difusa 0 e F0 = albedo;
  `[compat]` projeto sem `aparencia.metal` carrega com metal 0.
- **`material.normalScale`** — `[unit]` escala 0 devolve a normal geométrica e 1 a normal do mapa; `[golden]`
  esfera com checker não muda de silhueta; `[schema]` `NaN`/`Inf` é rejeitado.
- **`material.emissive`** — `[unit]` passe aditivo grava `linear(emissive) × strength` **sem** 1/π; `[hash]`
  `strength=0` reproduz o baseline; `[golden]` fachada noturna legível; `[schema]` emissivo não entra no GBuffer.
- **`material.ior`** — `[unit]` Snell confere para 1.0/1.33/1.52; `[schema]` fora de 1…2.5 = `invalid_scene`;
  `[golden]` dois IORs produzem offsets de refração distintos.
- **`material.transmission`** — `[unit]` 0 = opaco e 1 = transmissão total; `[perf]` white furnace devolve ≤ 1;
  `[schema]` espessura negativa é rejeitada.
- **`material.specular`** — `[unit]` 0.5 ⇒ 0.04, 0 ⇒ 0, 1 ⇒ 0.16 (clamp); curva monotônica; `[compat]` ausente
  = 0.5 sem gravar no projeto.
- **`material.height`** — `[unit]` POM altera só o UV, não a posição; `[hash]` sem mapa de altura é no-op;
  `[perf]` custo antes/depois medido; `[schema]` escala 0 = no-op.
- **`material.alphaCutoff`** — `[unit]` cutoff 0.5 descarta alpha < 0.5; 0 e 1 são casos-limite válidos;
  `[golden]` folhagem sem halo em rasante; `[schema]` `mask` fora da v1 = `unsupported_feature`.
- **`material.shadingModel`** — `[unit]` vidro vai ao passe transparente e **não** escreve GBuffer opaco;
  clearcoat soma um segundo lobe; `[schema]` enum desconhecido = `unsupported_feature`; `[compat]` ausente =
  `standard`.

### 6.2 Luzes

- **`light.point`** — `[unit]` 1 cd a 1 m sobre plano perpendicular = 1 lx; `[unit]` `W(R)=0` e não há degrau
  entre `0,99R` e `1,01R`; `[schema]` `range ≤ 0` é inválido.
- **`light.spot`** — `[unit]` `inner=outer` produz borda dura; `inner=0` produz `smoothstep`; erro de cone
  ≤ 0,1°; `[golden]` spot em parede sem *banding*.
- **`light.units`** — `[unit]` conversão cd↔lm com ângulo sólido e área `radiance = Φ/(π·A)`; `[schema]` `unit`
  desconhecido = `unsupported_feature`; `[unit]` 1/π aplicado **uma** vez.
- **`light.shadows`** — `[unit]` ligar/desligar muda só pixels sombreados; 4 taps Poisson; `[perf]` atualiza
  ≤ N mapas por frame; `[hash]` still 3× com sombra local é idêntico.
- **`light.area`** — `[perf]` white furnace ≤ 1 e erro < 3 % contra 4096 amostras para `roughness ≥ 0,1`;
  `[unit]` LUT LTC é gerada por nós (hash + `fonte:`); `[schema]` tamanho sem o teto de 1,5 m do Enscape.
- **`light.ies`** — `[unit]` perfil isotrópico reproduz exatamente uma point de mesma intensidade;
  `[schema]` LM-63 inválido = erro; perfil normalizado com máximo 1; `[unit]` sem o sentinela 255.
- **`light.hemi`** — `[unit]` irradiância de hemisfério dentro de 1 % do analítico; `[schema]` ângulo em
  `(0, π)`; `[golden]` transição sem costura no horizonte.

### 6.3 Água, terreno e vegetação

- **`water`** — `[unit]` Fresnel rasante → 1, IOR 1.33, absorção `exp(-σd)`; `[hash]` normais animadas
  determinísticas com `t` congelado; `[perf]` 1 passe sem ler a cor da cena.
- **`water.refraction`** — `[unit]` UV refratado é clampado à tela; fundo na frente da água cai para o UV do
  fragmento; `[hash]` `refraction=false` reproduz a base; `[unit]` web não anuncia a flag.
- **`water.caustics`** — `[unit]` sem fundo não há caustics; intensidade 0 reproduz a base; `[unit]` textura é
  nossa (não do Enscape); atenuação por profundidade monotônica.
- **`terrain.plane`** — `[unit]` `project`/`plane`/`none` produzem as três imagens; `[schema]` sem terreno cai
  em `plane` com `terrain_missing`; `[perf]` plano não gera sombra própria; `[golden]` horizonte limitado ao far.
- **`terrain.layers`** — `[unit]` 1 a 4 camadas com pesos somando 1; máscaras de inclinação/altura; triplanar
  nas encostas; `[schema]` peso 0 não gera `NaN`; `[golden]` transição sem costura.
- **`vegetation`** — `[hash]` scatter determinístico por `(tileSeed, t)`; `[perf]` instâncias ≤ orçamento;
  `[unit]` rejeição por inclinação/máscara; `[golden]` alpha test sem halo; `[hash]` vento com `t` fixo.

### 6.4 Câmera

- **`camera.fovAxis`** — `[unit]` FOV 60° horizontal ≠ 60° vertical com o mesmo aspect; roundtrip
  `tanX = tanY · aspect` com erro < 1e-6; `[compat]` `fovY` default não muda.
- **`camera.ortho`** — `[unit]` esfera projetada tem o mesmo tamanho a 1 m e a 100 m; `orthoHeight` mapeia a
  altura do mundo; `[schema]` `orthoHeight ≤ 0` é inválido; `[perf]` LOD não divide por distância.
- **`camera.twoPoint`** — `[unit]` arestas verticais do mundo ficam paralelas em NDC (Δx < 1e-4); pitch vira
  `shift.y`; `|shift| ≤ 1`; `[schema]` ortho + shift é inválido.
- **`camera.stereo`** — `[unit]` offset de cada olho = IPD/2; `[hash]` still sem estéreo por default;
  `[unit]` panorama estéreo monta 12 vistas; `[ui]` modo não vaza para a prévia.

### 6.5 Settings e pós

- **`quality.presets`** — `[schema]` os 5 valores batem com `SCHEMAS §3.2`; `capture` desliga TAA/upscaler;
  `[schema]` preset desconhecido = `invalid_settings`; `[hash]` `settingsHash` estável.
- **`output.resolution`** — `[schema]` 320…8192 e ≤ 64 MP (web ≤ 4096/lado e 32 MP); aviso > 32 MP;
  `[unit]` `width`/`height` do `done` iguais ao pedido.
- **`quality.upscale`** — `[hash]` `previewScale` 50/75/100 não altera o arquivo final; `capture` não usa
  upscaler; `[schema]` upscaler ausente na v1 = `unsupported_feature`.
- **`post.bloom`** — `[unit]` `bloom=0` não altera a imagem; bloom roda **antes** de sharpen; `[hash]` 3×;
  `[perf]` número de mips dentro do orçamento.
- **`post.dof`** — `[unit]` CoC = 0 na distância focal; só pixels fora do foco mudam; `[perf]` 33 taps na v1;
  `[hash]` still determinístico; `[ui]` sem controle de foco até a v2.
- **`post.taa`** — `[unit]` média de 16 jitters = `proj_unjittered` (erro < 1e-6); `capture` desliga;
  `[golden]` sem ghost em câmera parada; `[unit]` reset ao cortar câmera.
- **`post.motionBlur`** — `[unit]` câmera estática produz imagem idêntica; `[unit]` câmera em movimento gera
  vetores não nulos; `[schema]` still não usa; `[golden]` vídeo sem *smear*.
- **`post.fxaa`** — `[unit]` borda de 1 px muda; `[golden]` área plana com SSIM ≥ 0,99; `capture` não usa;
  `[schema]` não é fallback da v1 (SCHEMAS §3.2).

---

## 7. Lacunas e decisões abertas

> Nenhuma lacuna abaixo é resolvida por esta task. Elas existem para o gate F0 e para a F1 não descobrirem o
> problema no meio do código. `[?]` = não há evidência suficiente nos documentos lidos.

| ID | Lacuna | Evidência | Impacto | Dono | Fase |
|---|---|---|---|---|---|
| **F26-L1** | `Project.render` não existe no modelo, mas `SCHEMAS §1.2` mapeia atmosfera, qualidade, sombras, terreno, saída e overrides para ele. | `packages/model/src/types.ts` (sem `render`); `SCHEMAS §1.2` | **Bloqueia a v1**: sem o bloco, settings não persistem e a decisão "presets no projeto" não se cumpre. | ARQ | v1 |
| **F26-L2** | Unidade de luz: `CONTRATO §3.6` diz `lm` para point/spot e `cd` para área; `SPEC-ILUMINACAO §8.1` recomenda `cd` para pontuais e `cd/m²` para área, com `lm` só na importação. | `CONTRATO-CENA §3.6`; `SPEC-ILUMINACAO §7.4/§8.1` | Duas conversões diferentes para o mesmo campo; energia errada por fator de ângulo sólido. | ARQ | v1.5 |
| **F26-L3** | Flags guarda-chuva (`lights`, `ortho`, `displacement`) × flags granulares desta matriz. | `PROTOCOLO` linha 172; `CONTRATO §6.2`; §3 deste documento | Host e backend podem anunciar conjuntos diferentes; UI consulta o token errado. | ARQ | F1 |
| **F26-L4** | `displacement` (contrato) × `material.height` (esta matriz e SPEC-MATERIAIS). | `CONTRATO §6.2`; `SPEC-MATERIAIS §4.3` | Duas flags para o mesmo caminho; alias sem prazo vira dívida permanente. | ARQ | F1 |
| **F26-L5** | `shadingModel` × `Material.category`: a categoria é texto livre de até 32 caracteres e não é enum de shading. | `types.ts` (`category`); `SPEC-MATERIAIS §4.1` (5 tipos) | `category: "glass"` não pode dirigir o passe transparente sem um enum estável. | RENDER/ARQ | v2 |
| **F26-L6** | Câmera do render não persiste no projeto: o modelo só tem `SheetView3DCamera` (prancha). Não há decisão sobre salvar vistas do render. | `sheet.ts`; `CONTRATO §3.7` (câmera de sessão); `PLANO` decisão 2 | Vista salva do render pode ficar só na sessão; presets de câmera viram v2 sem dono. `[?]` | UI/ARQ | v2 |
| **F26-L7** | Forma da água: elemento próprio × malha + material. `SPEC-TERRENO §8.4` propõe material + malha; o contrato não tem `water`. | `SPEC-TERRENO §7/§8.4`; `CONTRATO §8` | Se for elemento, precisa de `kind` e migração; se for material, precisa de `shadingModel` + `transmission`. | ARQ/RENDER | v2 |
| **F26-L8** | `alphaCutoff` por material × visibilidade por instância do Enscape. | `SPEC-MATERIAIS §4.1/§5.1` | Folhagem pode precisar de opacidade por instância (LOD/fade) além do cutoff. | RENDER | v2 |
| **F26-L9** | O tipo TS do snapshot está atrás do `CONTRATO`: sem `terrain`, `lights`, `metalness`, `alphaMode`, `normalScale`; com `projection: "orthographic"` e `orthoHeight` que o CONTRATO trata como v2. | `packages/plugin-api/src/scene.ts`; `CONTRATO §3.4/§3.6/§3.8` | Paridade TS×Rust quebra no primeiro fixture; a coluna `Snapshot` fica `parcial` em várias linhas. | ARQ | F1 |
| **F26-L10** | Canal das flags de pós/qualidade: `hello.render.features` × bloco `capabilities` separado. | `PROTOCOLO §2.2`; `SCHEMAS §1` | Se for `features`, o host pode desabilitar UI de pós por engano; se for `capabilities`, o check atual não lê. `[?]` | ARQ | F1 |
| **F26-L11** | A grama projeta sombra? A spec não encontra caminho `GRASS` no shadow map e marca **[I]** "não projeta". | `SPEC-TERRENO §9 L6` | Muda o custo e o golden de campo aberto; precisa de decisão antes do caso de vegetação. | RENDER | v2 |
| **F26-L12** | Nome do estéreo: `camera.stereo` (SBS de câmera) × `panorama.stereo` (campo do job de panorama). | `SPEC-CAMERA §2.5/§6`; `SCHEMAS §2.1` | Dois "stereo" com semânticas diferentes; o host pode ligar o errado. | ARQ | F5 |
| **F26-L13** | Fase das luzes: `CONTRATO §8` diz v2; `SPEC-ILUMINACAO §7.2` propõe v1.5. | `CONTRATO §8`; `SPEC-ILUMINACAO §7.2` | Muda o gate e o caso de benchmark; sem ratificação, a flag `light.point` não liga. | ARQ/DONO | antes da v1.5 |
| **F26-L14** | Formas de área: o contrato só tem `kind: "area"`; a spec tem rect/line/disc/sphere. | `CONTRATO §3.6`; `SPEC-ILUMINACAO §1.1` | Sem enum de forma, `light.area` não distingue LTC de aproximação; UI não sabe o que oferecer. | ARQ | v2 |
| **F26-L15** | Textura emissiva: o Enscape não a suporta no glTF e o contrato não tem slot; `emissive` desta matriz é cor + intensidade. | `SPEC-MATERIAIS §4.3`; `SPEC-ILUMINACAO §4.1` | Se o produto exigir letreiro/textura emissiva, é linha nova (e flag nova), não um detalhe de `material.emissive`. `[?]` | RENDER | v2 |

### 7.1 Decisões que o gate F0 precisa tomar

1. **F26-L1** é bloqueador de v1: aprovar `Project.render` (ou declarar que settings serão só de sessão, o que
   contradiz a decisão 2 do PLANO).
2. **F26-L2** precisa de decisão: `cd` ou `lm` no fio; a outra unidade fica na importação.
3. **F26-L13** precisa de fase: v1.5 é marco de produto ou as luzes ficam todas na v2?
4. **F26-L3/L4** precisam de um mapa de alias com prazo (uma fase), senão o check de flags passa a mentir.

---

## 8. Alinhamento com o check F0.23

### 8.1 O que o script faz com este arquivo

`scripts/check-render-contracts.mjs` (check `features-e-flags`):

1. Procura o **primeiro** cabeçalho de tabela com uma célula que case `/feature/i` **e** outra que case `/flag/i`.
2. Percorre as linhas **contíguas** seguintes (para na primeira linha que não começa com `|`).
3. Para cada linha cujo texto contenha `renderer-only`, exige que a célula da coluna `Flag` não esteja vazia nem
   seja `—`/`-`/`n/a`.
4. Se não houver nenhuma linha `renderer-only`, emite aviso ("revisar se o escopo mudou").
5. Se não achar o cabeçalho, emite aviso de formato não reconhecido.

Por isso a tabela da §2 é a **única** tabela `Feature × Flag` do documento e é contígua. As tabelas da §1, §3,
§5 e §7 não têm as duas células no cabeçalho.

### 8.2 Invariantes para editar

1. **Cabeçalho:** `Feature` e `Flag` presentes, com esses nomes. A **tabela de colunas da §1.2** não pode ter a
   palavra "feature" na mesma linha em que aparece `**Flag**`: o script aceita qualquer linha, não só o
   cabeçalho, e passaria a ler a legenda em vez da matriz.
2. **Contiguidade:** nenhuma linha em branco, comentário ou `---` no meio da tabela.
3. **Estado:** o token é `renderer-only` (com hífen) ou `completo`; não inventar `renderer only`, `renderer_only`
   ou `parcial`.
4. **Flag:** uma flag canônica por linha, entre crases, sem vírgula, sem alias, sem `—`.
5. **Sem pipe em célula:** `point/spot`, não `point | spot`; o `|` quebra a contagem de colunas.
6. **Linha nova = flag nova = critério novo na §6.** A ordem é renderer → teste → flag → UI.
7. **Não mover a tabela** para depois de outra tabela `Feature × Flag`; o script lê a primeira.

### 8.3 Comando e resultado esperado

```bash
node scripts/check-render-contracts.mjs --strict
```

- Esperado neste documento: `N feature(s) renderer-only com flag declarada` (N = 35), sem erro de
  `features-e-flags`.
- O script **não** valida: alias, fase, dono, critério de aceite, unidade ou existência do modelo. Esses são
  revisão humana e gate de fase; a tabela é a fonte.
- `--strict` promove aviso a erro; na F0, artefato planejado ausente continua `pendente`. Este arquivo não é
  artefato ausente: ele é a fonte da checagem.
- Na F0, o `--strict` ainda pode reprovar por aviso **pré-existente** de outro check (ex.: `toBlob` no overlay
  legado de prévia); isso não é erro deste documento. O critério desta matriz é a linha `features-e-flags`.

### 8.4 O que fazer quando a feature ficar pronta

1. Trocar as células `não`/`parcial` por `sim` **com a evidência** (teste, fixture, UI, migração).
2. Rodar o teste da §6 e o check de contratos.
3. Só então trocar `Estado` para `completo` e ligar a flag.
4. Se a flag mudar de nome, atualizar §3, `PROTOCOLO`, fixtures e o teste **no mesmo PR**; alias só por uma fase.
5. Se a feature sair do produto, marcar `ADIADA` na §7 com dono/data; não apagar a linha.

---

## 9. Critérios de pronto desta task

- [x] Definição de pronto explícita (modelo + migração + UI + snapshot + renderer + teste + flag).
- [x] Matriz com as 35 features acordadas, cobrindo materiais, luzes, água, terreno, vegetação, câmera, settings e pós.
- [x] Nomes canônicos de flag, com reconciliação dos tokens atuais.
- [x] Regras de UI/modelo/default/fixture.
- [x] Ordem por fase com justificativa e dependências.
- [x] Critério de aceite testável por feature.
- [x] Lacunas marcadas com ID, dono e fase; incerto marcado `[?]`.
- [x] Nenhum código de produção alterado; nenhum commit.
- [x] Tabela compatível com o check `features-e-flags` (flag não vazia em toda linha `renderer-only`).
- [ ] Ratificação do dono em F26-L1, F26-L2 e F26-L13 antes da v1/v1.5.
