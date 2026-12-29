# Contrato de cena do renderizador (F0.5)

**Task:** F0.5 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Status:** proposta para o gate F0.7. Nenhum código de produção foi criado ou alterado.
**Base:** protocolo 1.1 e contrato `packages/plugin-api/src/scene.ts` (metros, radianos, +Z para cima, matriz 4×4 em
colunas). Este documento é **aditivo**: a cena do render é a mesma cena do host, com campos novos e limites
explícitos para o renderizador.
**Irmãos:** [ARQUITETURA-RUST.md](ARQUITETURA-RUST.md) (workspace e ciclo de vida), [PROTOCOLO.md](PROTOCOLO.md)
(mensagens, framing e job), [FLUXO.md](FLUXO.md) §4 (contrato de alto nível), [BENCHMARK.md](BENCHMARK.md)
(cena de referência e orçamentos).

> **Integra F0.2 final, 2026-11-20.** A `SPEC-CENA-E-CAPTURA.md` foi concluída e é a fonte do **comportamento** de captura.
> Esta revisão acrescenta o **pin do job** (§4.7): cena + câmera + settings congelados, captura sem alterar a cena.
> **Forma de dados:** `docs/render/SCHEMAS.md §2` (C03). **Comportamento:** F0.2. Não existe mais precedência
> circular “a F0.2 vence” sobre a forma; a F0.2 continua dona do comportamento de captura.

> **Integra F0.44, 2026-11-21.** Política **única** de limite de textura (§7.1.1), explícita por backend: desktop
> acima do limite da GPU = `asset_too_large`; web acima do efetivo
> (`min(teto do preset, 4.096, maxTextureDimension2D)`) = **downscale anunciado** + registro em `stats`, nunca erro de
> cena nem falha silenciosa. **Norma:** `§7.1.1` desta (política única dos dois backends — desktop e web);
> **referência técnica:** `ARQUITETURA-RUST §4.5`; **decisão:** `DECISOES-TECNICAS-F1 §2.5` (`D-TEXTURA-WEB`,
> opção A). Nenhum schema, campo de `stats` ou código de produção foi alterado.

> **Revisão 1.3 (2026-11-23, Passo 0a do `CONTRATO-DE-EXECUCAO`).** Contrato `render-scene/1.3`, **aditivo**: luzes
> `point`/`spot`/`area` em `lights[]` e em `light.add/update/remove` (unidades `cd` e `cd/m2`, nunca `lm` no fio, §3.6);
> `material.emissive`, `alphaCutoff` e `alphaMode: mask`; slots `metalness`, `ao` e `emissive` (§3.4/§3.5). O sidecar
> **aceita e guarda**; nada disso é renderizado ainda (aviso `feature_parsed_not_rendered`, uma vez por tipo). Cena sem
> luz mantém o `sceneHash` antigo (§5.3). Compatibilidade em §6.3. Fixture de paridade:
> `tests/render/contract/fixtures/scene-lights-1.3.json`.

Legenda: **[C]** decidido · **[P]** proposta desta task · **[v2]** fora da v1 · **[a confirmar]** gate F0.7.

---

## 0. Resumo executivo

1. `RenderSceneSnapshot` é o `SceneSnapshot` do protocolo 1.1 **mais** `contract`, `sceneHash`, `terrain`,
   `visibility` e extensões de material; `camera` e `overrides` continuam no snapshot por compatibilidade.
2. Geometria viaja inline (malha pequena) ou em **blobs binários** (malha grande), com hash de conteúdo e cache
   por hash. Dois donos do mesmo hash não duplicam bytes. **[P]**
3. Unidades e eixos são fixos: metro, radiano, destro, **+X leste, +Y norte, +Z cima**, matriz em colunas,
   triângulos com winding anti-horário visto de fora, UV com origem no canto superior esquerdo (v para baixo).
4. Deltas são `add/update/remove` por coleção, sobre `baseRevision` exata; malha e textura são cacheadas por hash,
   material por id. Resync é sempre possível e nunca perde a cena.
5. Hash de malha é BLAKE3 sobre uma codificação canônica; `sceneHash` é SHA-256 sobre o manifesto canônico (para
   casar com o `sceneSha256` do BENCHMARK). Textura é hash dos **bytes do arquivo**.
6. **v1:** entidades, malhas, materiais read-only, overrides, câmera, terreno project/plane/none.
   **1.3 (aditivo, §6):** luzes `point`/`spot`/`area` (unidades `cd` e `cd/m2`), emissivo, slots `metalness`/`ao`/
   `emissive`, `alphaMode: mask` com `alphaCutoff`. O sidecar **aceita e guarda**; nada disso é renderizado ainda
   (aviso `feature_parsed_not_rendered`, uma vez por tipo). **v2:** visibilidade por nível/categoria, instancing, LOD,
   orthographic, displacement, ktx2/EXR, surroundings, IES. Nada de anotação, seleção ou geometria provisória.
7. A cena é **imutável** no backend durante um job (still/panorama/vídeo): deltas que chegam são confirmados e
   aplicados depois do estado terminal; a captura usa a **tupla pinada** `(sceneRevision, camera, settings)` (§4.7).
8. Limites são anunciados pelo backend (`hello.render.limits`) e validados antes de subir para a GPU; cena acima do
   limite é erro claro, não clamp silencioso. **Exceção única:** a dimensão de textura no web — acima do efetivo sofre
   downscale **anunciado** (§7.1.1), nunca erro de cena nem falha silenciosa.

---

## 1. Escopo e relação com o contrato 1.1

### 1.1 O que muda (aditivo)

| Item | 1.1 (`scene.ts`) | Render 1.2 | Observação |
|---|---|---|---|
| Cabeçalho | `projectId`, `projectName`, `revision`, `units`, `axes` | + `contract`, `sceneHash` | `contract` = `render-scene/1.2` |
| Entidade | `id`, `kind`, `name`, `levelId`, `materialIds`, `transform`, `mesh`, `visible` | + `aabb?`, `mesh.shared?` | nada removido |
| Malha | `positions`, `normals?`, `uvs?`, `indices`, `groups`, `hash` | + `vertexCount`, `indexCount`, `topology`, `binary?`, `aabb?` | inline continua válido |
| Material | `id`, `name`, `color`, `gloss`, `opacity`, `textures`, `textureMapping` | + `metalness?`, `alphaMode?`, `doubleSided?`, `normalScale?`, `uvSource?` | 1.3: `emissive`, `alphaCutoff`, slots novos (§3.4); `uvSource` é aditivo (W9) |
| Textura | `id`, `mime`, `hash`, `uri` | + `colorSpace?`, `width?`, `height?` | bytes fora do protocolo |
| Luzes | não existe | `lights[]` | 1.3: aceitas e guardadas (§3.6); sem render ainda |
| Terreno | não existe | `terrain` | project/plane/none |
| Visibilidade | `entity.visible` | + `visibility` | por nível/categoria é v2 |
| Câmera | `camera` | igual | pose inicial; updates por `camera.update` |
| Overrides | `overrides` | igual | mapa por material, read-only no projeto |

### 1.2 O que **não** é cena

| Dado | Onde vive | Por quê |
|---|---|---|
| Atmosfera, sol, nuvens, névoa, exposição, grade | `render.settings.set` / `Project.render` | decisão 2: ambiente no projeto |
| Qualidade de prévia, modo orbit/fly, painel | sessão | não suja o projeto |
| Pedido de still/panorama/vídeo e resultado | `render.*.request` / job | não é cena; o job pina a cena |
| Overrides | mensagem `overrides.set` / snapshot | não altera o material do projeto |
| Anotações, cotas, textos, níveis de UI, seleção, geometria provisória | **fora** | FLUXO §4.2 |
| Thumbnail do projeto | `Project.thumbnail` | não é still (FLUXO §5.1) |

---

## 2. Convenções

### 2.1 Unidades

| Grandeza | Unidade | Regra |
|---|---|---|
| Comprimento | metro (`m`) | posições, transforms, raio, near/far |
| Ângulo | radiano (`rad`) | FOV, rotações, cones; a UI mostra graus |
| Tempo | segundo (`s`) | `timeOfDay`, exposição/adaptação, animação |
| Temperatura | kelvin (`K`) | cor de luz/grade |
| Intensidade de luz | `lm` (ponto/spot), `cd` (área), `lux` (direcional) **[v2]** | unidade explícita no campo |
| Exposição | EV | settings, não cena |
| Resolução | pixel | still/preview |

### 2.2 Coordenadas

- Destro, **+X leste, +Y norte, +Z cima**; a mesma convenção do modelo do Hestia.
- `transform` é local→mundo, 16 números em **ordem de colunas** (glTF/three.js).
- A geometria da malha está no espaço local da entidade; o backend não aplica transform nos vértices antes do
  upload.
- Escala negativa (espelhamento) é permitida; o backend inverte o winding ao detectar determinante negativo.
- Sem “Y para cima” em nenhum ponto do contrato. Conversão, se houver, é do importador, não do render.

### 2.3 Malha, winding e UV

- Topologia `triangles`; `indices` em grupos de 3. Winding **anti-horário visto de fora** (frente = CCW).
- `normals` são por vértice, normalizadas; se ausentes, o backend calcula normais de área (flat/smooth conforme
  o material) e o resultado pode diferir do host — para still de qualidade, o host deve enviar normais.
- `uvs` são por vértice, 2 floats; origem no **canto superior esquerdo** (v cresce para baixo), como glTF. O
  renderer **não** inverte V; quem exporta textura para o projeto segue essa convenção.
- `groups` particiona `[0, indexCount)` em faixas contíguas, sem sobreposição. Sem `groups`, há um grupo único com
  `materialId = entity.materialIds[0] ?? null`.
- `materialId: null` = material default do renderer (cinza neutro, roughness 0,8), usado apenas quando o host não
  sabe o material por triângulo.

### 2.4 Cores e texturas

**Decisão única (C09), normativa em `SPEC-COLOR-MANAGEMENT.md §7.2/§7.3`:**

- Cor de material/luz: `#rrggbb` em **sRGB**. A ingestão decodifica com a **EOTF sRGB exata** para **linear-sRGB D65**,
  que é o espaço de trabalho de uniforms, shaders, IBL e GI. Nada de `pow(2.2)` como atalho de shading.
- O GBuffer pode guardar o albedo **sRGB-encoded** (`Rgba8Unorm`) por banda; nesse caso **todo** consumidor aplica a
  EOTF exata e faz o produto tint × textura **em linear**. O GBuffer não é um domínio de cor independente.
- Textura de cor: `colorSpace: "srgb"`. Normal/roughness/outros: `colorSpace: "linear"`.
- Textura de cor é decodificada uma vez; mips de albedo são gerados em espaço **linear** (não sobre bytes gama).
- `opacity` e `alphaMode` são independentes: `opacity` multiplica o alpha; `alphaMode` decide o passe.
- Sem `data:` e sem base64. Textura é sempre um `uri` endereçável + `hash`; os bytes não viajam no JSON.

### 2.5 Matrizes e vetores

- Matriz: 16 números, coluna-maior, sem transposição.
- `Vec3` no JSON é `{x,y,z}` (como no contrato 1.1), não array, exceto em `transform` (array de 16).
- `f32` em toda a matemática de cena; o JSON pode trazer `f64`, mas o backend converte e rejeita `NaN`/`Inf`.

---

## 3. `RenderSceneSnapshot`

### 3.1 Forma geral

```json
{
  "contract": "render-scene/1.3",
  "projectId": "p_01J...",
  "projectName": "Casa Vila",
  "revision": 42,
  "units": { "length": "m", "angle": "rad" },
  "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
  "sceneHash": { "algo": "sha256", "value": "…" },
  "entities": [ … ],
  "materials": [ … ],
  "textures": [ … ],
  "lights": [],
  "camera": { … },
  "terrain": { … },
  "visibility": { … },
  "overrides": { "m1": { "color": "#cccccc" } }
}
```

- `contract`: versão do contrato de cena (`render-scene/1.3`). O protocolo (1.2) é independente; ver §6.
- `revision`: contador crescente do host, base dos deltas. Não é versão de contrato.
- `sceneHash`: hash do **conteúdo** (sem revisão, câmera, settings ou overrides), para benchmark e cache.
- `camera` e `overrides` são mantidos por compatibilidade; a câmera viva vem por `camera.update` e os overrides
  podem ser atualizados por mensagem. O snapshot é o estado inicial consistente.

### 3.2 Entidades

```json
{
  "id": "e_01J...",
  "kind": "wall",
  "name": "Parede externa",
  "levelId": "l_terreo",
  "materialIds": ["m_concreto"],
  "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
  "mesh": { … },
  "visible": true,
  "aabb": [0, 0, 0, 5, 0.2, 3]
}
```

| Campo | Obrigatório | Regra |
|---|---|---|
| `id` | sim | único no snapshot; até 128 caracteres; estável entre revisões |
| `kind` | sim | texto livre (`wall`, `floor`, `slab`, `roof`, `opening`, `terrain`, …) |
| `name` | não | até 200 caracteres; não é chave |
| `levelId` | não | agrupamento informativo na v1; filtro por nível é v2 |
| `materialIds` | não | materiais de origem; `mesh.groups` manda por triângulo |
| `transform` | sim | 16 números finitos; matriz local→mundo |
| `mesh` | sim/null | `null` = entidade sem geometria (agrupador) |
| `visible` | sim | v1 o host envia `true`; `false` é respeitado (skip) |
| `aabb` | não | local, `[minX,minY,minZ,maxX,maxY,maxZ]`; se ausente, o backend calcula |

- Entidade sem malha não gera draw call, mas continua no mapa (para overrides e futura visibilidade).
- `kind: "terrain"` é reservado para o terreno do projeto (§3.8); não é uma categoria de decoração.
- Duplicar `id` no mesmo snapshot é `invalid_scene`; no mesmo delta, também.

### 3.3 Malhas

Não há tabela `meshes[]` separada na v1: a malha vive na entidade e é deduplicada por `hash`. Uma tabela
top-level de malhas (para instancing/LOD) é **[v2]**; o cache por hash já evita upload duplicado.

**Forma inline** (malha pequena; limite sugerido: ≤ 4.096 vértices e ≤ 12.288 índices):

```json
{
  "hash": "blake3:…",
  "vertexCount": 24,
  "indexCount": 36,
  "topology": "triangles",
  "positions": [0,0,0, 1,0,0, …],
  "normals": [0,0,1, …],
  "uvs": [0,0, 1,0, …],
  "indices": [0,1,2, …],
  "groups": [{ "start": 0, "count": 36, "materialId": "m_concreto" }],
  "aabb": [0,0,0, 1,1,1]
}
```

**Forma binária** (malha grande):

```json
{
  "hash": "blake3:…",
  "vertexCount": 1200000,
  "indexCount": 2400000,
  "topology": "triangles",
  "binary": {
    "blobId": 1,
    "byteLength": 67200000,
    "layout": {
      "positions": { "offset": 0, "type": "f32x3" },
      "normals":   { "offset": 14400000, "type": "f32x3" },
      "uvs":       { "offset": 28800000, "type": "f32x2" },
      "windWeights": { "offset": 38400000, "type": "f32x4" },
      "indices":   { "offset": 57600000, "type": "u32" }
    }
  },
  "groups": [{ "start": 0, "count": 2400000, "materialId": "m_concreto" }],
  "aabb": [ … ]
}
```

| Campo | Regra |
|---|---|
| `hash` | BLAKE3 da codificação canônica (§5.1); igual = geometria idêntica |
| `vertexCount`/`indexCount` | inteiros > 0; conferem com os arrays/layout |
| `topology` | só `triangles` na v1; outros valores = `unsupported` |
| `positions` | `f32x3`, obrigatório (inline ou blob) |
| `normals` | opcional; se presente, `3 × vertexCount` |
| `uvs` | opcional; se presente, `2 × vertexCount` |
| `windWeights` | opcional (só vegetação); `4 × vertexCount`: peso de tronco, galho, folha e altura normalizada. **Fora do hash** `HSM1`; sem ele a planta não balança |
| `indices` | obrigatório; `u32`; cada índice < `vertexCount` |
| `groups` | opcional; se presente, particiona os índices; material deve existir |
| `aabb` | opcional; local; se presente, deve conter todos os vértices |
| `binary.layout` | offsets em bytes, alinhados a **16**; sem sobreposição; dentro de `byteLength`. `byteLength` não precisa ser múltiplo de 16, mas cada offset sim (C11) |
| `binary.blobId` | id do blob no manifesto da mensagem (§4.1) |

- **Malha compartilhada:** se duas entidades usam o mesmo `hash`, a segunda pode enviar
  `"mesh": { "hash": "blake3:…", "shared": true }`; o backend resolve no cache da mensagem/sessão. Se o hash não
  existir, é `invalid_scene` (não tenta adivinhar).
- **Vegetação:** um ativo por espécie e nível de detalhe (`kind: "vegetation_asset"`, `visible: false`, malha completa; o
  `name` do nível 0 é `l1=<hash>|l2=<hash>`) e uma entidade `vegetation`/`vine` por planta, só com `hash`, contagens,
  grupos e `shared: true`. O backend não copia a malha por planta.
- **Cache:** buffers de GPU são indexados por `hash`, com contagem de referência. Remover a última entidade que usa
  um hash libera o buffer (LRU sob pressão).
- **Limite por malha:** 16 M vértices e 50 M índices (desktop); web 4 M/10 M. Acima disso, o host deve dividir a
  malha em entidades/malhas menores.
- Uma cena cujo JSON inline passe de 64 MiB precisa usar blobs; o backend recusa com `scene_too_large`, sem
  tentar parsear além do limite.

### 3.4 Materiais

```json
{
  "id": "m_concreto",
  "name": "Concreto aparente",
  "color": "#b8b4aa",
  "gloss": 0.25,
  "opacity": 1.0,
  "metalness": 0.0,
  "alphaMode": "opaque",
  "doubleSided": false,
  "normalScale": 1.0,
  "emissive": { "color": "#ffaa00", "intensity": 0.0 },
  "textures": [
    { "slot": "color", "textureId": "t_concreto" },
    { "slot": "normal", "textureId": "t_concreto_n" },
    { "slot": "roughness", "textureId": "t_concreto_r" },
    { "slot": "ao", "textureId": "t_concreto_ao" }
  ],
  "textureMapping": {
    "scaleMeters": 1.0,
    "rotationDeg": 0,
    "offsetMeters": [0, 0],
    "repeat": true
  }
}
```

| Campo | v1 | Regra |
|---|---|---|
| `color` | sim | `#rrggbb` sRGB; multiplica a textura de cor |
| `gloss` | sim | 0 fosco … 1 espelhado; `roughness = 1 - gloss` |
| `opacity` | sim | 0…1; multiplica alpha |
| `metalness` | aceito (default 0) | 0 dielétrico … 1 metálico; a UI não edita na v1 |
| `alphaMode` | `opaque`/`blend`/`mask` | `blend` entra no passe transparente. `mask` é aceito na 1.3 com `alphaCutoff`; o raster ainda usa o limiar fixo 0,5. **Não** usar `mask` como “grama v1” (C17) |
| `alphaCutoff` | 1.3, opcional | 0…1; ausente = 0,5 (glTF). Aceito e validado; o raster ainda não o aplica (aviso `feature_parsed_not_rendered`) |
| `emissive` | 1.3, opcional | `{ "color": "#rrggbb", "intensity": n }`, `n` em 0…1000 (0 desliga). Aceito e guardado; sem render ainda |
| `doubleSided` | sim | desliga culling de face |
| `normalScale` | sim | multiplicador da normal map |
| `textures[].slot` | `color`/`normal`/`roughness`/`metalness`/`ao`/`emissive` | 1.3: `metalness`, `ao` e `emissive` são aceitos e guardados (aviso `feature_parsed_not_rendered`). `displacement` é **[v2]**: slot desconhecido é aceito com aviso `unsupported_feature`, nunca recusa a cena |
| `textureMapping` | sim | escala em metros, rotação em graus, offset em metros, repeat; só vale com `uvSource = world` |
| `uvSource` | sim, aditivo (W9) | `world` (padrão): planar em metros por `textureMapping`; `mesh`: coordenada = `mesh.uvs` (repetições da textura, origem no canto superior esquerdo, §2.3), usada pelas texturas embutidas dos blocos. Material `mesh` em malha sem `uvs` cai no fator de cor, com aviso `texture_fallback` |
| `alphaMode`, `alphaCutoff`, `normalScale` (aditivo, W9h) | tipo TS aceita; o sidecar lê e valida (1.3) | `alphaMode` aceita `opaque`/`blend`/`mask`. `alphaCutoff` é lido e validado em 0…1 desde a 1.3. `normalScale` é lido e default 1 |

- Material é **somente leitura**: o render não altera o projeto. Override é um mapa separado (§3.9).
- Material referenciado por grupo/entidade e ausente na coleção é `invalid_scene` (não usar default silencioso).
- Material sem uso pode existir; não vira draw call.
- `roughness`/`metalness` ausentes caem em `1 - gloss` e `0`; o renderer não inventa mapa.

### 3.5 Texturas

```json
{
  "id": "t_concreto",
  "mime": "image/png",
  "hash": "blake3:…",
  "uri": "textures/concreto.png",
  "colorSpace": "srgb",
  "width": 2048,
  "height": 2048
}
```

Mapa de normal do catálogo (convenção DirectX, `NormalDX.jpg`):

```json
{ "id": "Bricks003:normal", "mime": "image/jpeg", "colorSpace": "linear", "normalConvention": "dx", "…": "…" }
```

| Campo | Regra |
|---|---|
| `mime` | allowlist v1: `image/png`, `image/jpeg`; `image/webp` e `image/ktx2` são **[v2]** |
| `hash` | BLAKE3 dos **bytes do arquivo** (não dos pixels decodificados) |
| `uri` | caminho relativo à raiz do projeto ou absoluto dentro de raiz permitida; nunca `data:` |
| `colorSpace` | `srgb` para cor; `linear` para normal/roughness; default `srgb`. Incoerência entre o slot e o espaço de cor é **aviso** `texture_role_mismatch` (não recusa a cena) |
| `normalConvention` | `gl` (default) ou `dx`. Só faz sentido no slot `normal`: com `dx`, o sidecar **inverte o canal verde** (`255 − G`) logo após o decode e **antes** dos mips/renormalização. Valor fora de `gl`/`dx` é erro de parse. `dx` fora do slot `normal` é aviso `texture_role_mismatch`; o sidecar inverte o verde da textura do mesmo jeito (a inversão é por textura, não por slot), por isso o host só emite `dx` no mapa de normal. Ausente ou `gl` não entra no hash canônico (§5.3); `dx` entra |
| `width`/`height` | opcionais; se presentes, o backend confere no decode |

- Bytes são carregados **fora do protocolo** (arquivo no desktop; blob/OPFS no web **[a confirmar]**). O protocolo
  só carrega `uri` + `hash`.
- **Limite de lado:** a textura é validada contra `hello.render.limits.maxTextureDim` (§7.1). No **web**, acima do
  efetivo (`min(teto do preset, 4.096, maxTextureDimension2D)`) vale **downscale anunciado** + `stats`, não
  `asset_too_large`; no **desktop**, acima de `min(8.192, maxTextureDimension2D)` é `asset_too_large`. Detalhe e
  registro em §7.1.1 (`ARQUITETURA §4.5`, `D-TEXTURA-WEB`).
- `width`/`height` declarados são conferidos no decode, mas **não substituem** o limite: se o arquivo decodificado
  exceder o efetivo, vale §7.1.1 — o downscale é do **efetivo usado**, não do valor declarado.
- `uri` é validada contra a allowlist de raízes do projeto; `..` que escape, symlink externo ou esquema
  desconhecido = `invalid_scene`.
- Textura ausente no disco: `asset_missing` no job; no preview, o material cai para `color` e o backend emite um
  aviso (uma vez por hash).
- **Coerência slot × espaço de cor × convenção** (W9h, 1.3): `color` e `emissive` pedem `srgb`; `normal`, `roughness`, `metalness` e `ao` pedem `linear`.
  Divergência, ou `normalConvention: dx` fora do slot `normal`, gera aviso `texture_role_mismatch` (uma vez por par
  textura + slot). O pixel sai do slot de qualquer forma; o aviso só diz que o dado declarado não bate com o uso.
- Cache do sidecar: a textura é relida quando muda `hash` **ou** `normalConvention` (mudar só a convenção relê o
  mesmo arquivo com a inversão nova).

### 3.6 Luzes (1.3, aditivo)

Desde a 1.3 o contrato aceita luzes artificiais. O sidecar **aceita e guarda** (snapshot e delta `light.*`); ainda não
renderiza luz artificial, então a cena segue sem a luz no quadro e o sidecar emite o aviso
`feature_parsed_not_rendered` (uma vez por tipo). O modelo do Hestia fornece a luz já convertida por
`packages/model/src/luzParaCena.ts` (lm → cd e cd/m²).

```json
{
  "id": "l_01J...",
  "kind": "point",
  "position": { "x": 5, "y": 3, "z": 4 },
  "color": "#ffd9a0",
  "intensity": 800,
  "unit": "cd",
  "range": 8,
  "castShadow": true
}
```

| `kind` | Campos adicionais | `unit` | Faixa (validação) |
|---|---|---|---|
| `point` | `range?` | `cd` | `intensity` 0…1e9 cd |
| `spot` | `direction`, `innerConeDeg`, `outerConeDeg`, `range?` | `cd` | `intensity` 0…1e9 cd; cones 0…90°, `inner ≤ outer` |
| `area` | `direction`, `width`, `height` | `cd/m2` | `intensity` 0…1e9 cd/m²; lados em (0, 1000] m |
| `directional` | — | — | **proibido**: o sol é setting (`settings.atmosphere`), não luz de cena |

- **Unidades no fio:** `cd` para pontual/spot e `cd/m2` para área. **`lm` nunca vai no fio** (`unit` diferente da do
  `kind` é `invalid_scene` em `lights.unit`). A conversão de lúmen é do modelo, na borda.
- `position` em metros, finito. `direction` é unitária com tolerância de 1e-3 (`|d| = 1 ± ε`); obrigatória em
  `spot` e `area`. `range` em (0, 1000] m.
- `color` é `#rrggbb` sRGB. `castShadow` é booleano.
- `ies` (opcional, **reservado**): caminho seguro dentro do projeto (sem esquema, sem `..`). Aceito e sem efeito na 1.3;
  o uso é v2 (§8).
- `id` é único no snapshot e no delta (`invalid_scene`, campo `lights.id`).
- **Limite:** 4.096 luzes no desktop (`unsupported_feature`, campo `lights`); 0 no web até a frente web anunciar
  `lights` (§7.1).
- Deltas: `light.add`, `light.update` e `light.remove` (§4.1). Add/update são validados como o snapshot; remove
  só exige o id existir no espelho.
- IES (`SPEC-ILUMINACAO-ARTIFICIAL §3`) e luz colorida por temperatura são **[v2]**. “Light linking” é **[v2]**.
- O sol/lua **não** entram em `lights`: vêm de `settings.atmosphere` (SPEC-ATMOSFERA §3). Duas fontes para o sol
  seria um bug de contrato.

### 3.7 Câmera

```json
{
  "projection": "perspective",
  "position": { "x": 12, "y": -8, "z": 1.6 },
  "target": { "x": 0, "y": 5, "z": 1.6 },
  "up": { "x": 0, "y": 0, "z": 1 },
  "fovY": 1.0471976,
  "orthoHeight": 0,
  "near": 0.1,
  "far": 1000
}
```

| Campo | v1 | Regra |
|---|---|---|
| `projection` | `perspective` | `orthographic` é **[v2]** |
| `position`/`target`/`up` | sim | metros; `up` normalizado; `position ≠ target` |
| `fovY` | sim | vertical, radianos; 20°…120° na UI |
| `orthoHeight` | ignorado | só ortho (v2) |
| `near`/`far` | sim | > 0; `near < far`; se ausentes, backend usa 0,1/1000 |

- A câmera do snapshot é a pose inicial. Durante a sessão, `camera.update` manda a pose viva (≤ 30 Hz).
- O backend não move a câmera sozinho (sem órbita automática, sem colisão na v1).
- **Still/panorama/vídeo:** o pedido carrega a câmera pinada (pode ser diferente da pose viva se o usuário mudou
  durante o enquadramento). O contrato de captura final está na F0.2 §2/§3/§4; a regra aqui é que a câmera do job
  é explícita, não lê o estado da sessão no meio do job e não altera a câmera do usuário.
- **Óptica:** o contrato de câmera/lente (projeção, FOV, DOF e exposição de lente) é o de
  `enscape-like/SPEC-CAMERA-LENTE.md` (F0.20). Na v1 o render consome `projection`, `position`, `target`, `up`,
  `fovY`, `near`, `far`; DOF/profundidade de campo entra na F4 e campos novos são aditivos (SCHEMAS §1).

### 3.8 Terreno e ambiente

O terreno do projeto é uma entidade reservada; o **modo** (usar terreno, plano neutro ou nada) é setting, não
geometria.

```json
"terrain": {
  "entityId": "e_terrain",
  "meshHash": "blake3:…",
  "planeFallback": { "color": "#9d9c96", "roughness": 0.95 }
}
```

| Campo | Regra |
|---|---|
| `entityId` | id de uma entidade `kind: "terrain"`; `null` se o projeto não tem terreno |
| `meshHash` | hash da malha do terreno, para cache; deve casar com a entidade |
| `planeFallback` | parâmetros do plano neutro quando `settings.ground.mode = "plane"` |

- `settings.ground.mode` (UI §7.8): `project` usa a entidade de terreno; `plane` usa um plano infinito com
  `planeFallback`; `none` não desenha piso.
- Se `mode = project` e não há terreno, o backend cai em `plane` com aviso (`terrain_missing`), como na UI.
- O plano é “infinito” para efeito de horizonte; o backend o limita ao `far` da câmera e não gera sombra própria
  além do necessário.
- **Escopo v1 (C17):** só o terreno entra. Grama/vegetação e água são **v2/F6**, sem campos neste contrato e sem
  caso de benchmark; o renderer pode ter infraestrutura de alpha-test, mas ela não é feature anunciada na v1.
- “Contexto do entorno” (prédios vizinhos) é **[v2]** e não entra no contrato v1.

### 3.9 Visibilidade e níveis

```json
"visibility": {
  "mode": "all",
  "hiddenLevels": [],
  "hiddenCategories": []
}
```

| Campo | v1 | Regra |
|---|---|---|
| `mode` | `all` | `filtered` é **[v2]** |
| `hiddenLevels` | vazio | filtro por nível é **[v2]** |
| `hiddenCategories` | vazio | filtro por categoria é **[v2]** |
| `entity.visible` | respeitado | v1 o host envia `true`; `false` é skip |

- O render **não** herda “Hide in View” da vista 3D (FLUXO §4.6). A visibilidade é a do modelo construído.
- Na v1, `visibility` é informativo; a UI não expõe filtro de categoria. Na v2, o backend aplica antes do culling.
- Níveis (`levelId`) são agrupamento informativo; não há tabela de níveis na v1. Tabela/cores de nível é **[v2]**.

### 3.10 Overrides

```json
"overrides": {
  "m_concreto": {
    "color": "#d8d4ca",
    "gloss": 0.5,
    "opacity": 1.0,
    "textureMapping": { "scaleMeters": 0.5, "rotationDeg": 0, "offsetMeters": [0, 0], "repeat": true }
  }
}
```

- Chave = `materialId` do projeto; valor = `RenderMaterialOverride` (extensão de `ViewMaterialOverride`).
- Override **não** altera a cena; o backend aplica no shading por cima do material.
- Override órfão (material removido) é ignorado com aviso e mantido no host para o usuário limpar (UI §7.7).
- Override é persistido em `Project.render.materialOverrides`, não no snapshot do projeto.
- `params` (mapa escalar livre) é aceito para experimentos, mas a v1 só usa `color`, `gloss`, `opacity` e
  `textureMapping`; o resto é ignorado.

---

## 4. Deltas

### 4.1 Forma

```json
{
  "baseRevision": 42,
  "revision": 43,
  "ops": [
    { "op": "entity.update", "entity": { … } },
    { "op": "material.update", "material": { … } },
    { "op": "texture.update", "texture": { … } },
    { "op": "entity.remove", "id": "e_01J..." }
  ]
}
```

| Op | v1 | Semântica |
|---|---|---|
| `entity.add` | sim | id novo; substituir é erro |
| `entity.update` | sim | registro **completo**; transform pode mudar sem remontar malha |
| `entity.remove` | sim | remove e libera referência de malha |
| `material.add/update/remove` | sim | registro completo; update não mexe em textura |
| `texture.add/update/remove` | sim (`update` é aditivo 1.2) | update mantém o id e troca `hash`/`uri` |
| `light.add/update/remove` | **[v2]** | só com `features: ["lights"]` |
| `terrain.update` | não | terreno muda por `entity.update` da entidade `kind: "terrain"` |
| `visibility.update` | **[v2]** | filtros por nível/categoria |

- Todo registro de update é completo (sem patch parcial). Patch parcial é **[v2]** e exigiria máscara de campos.
- `texture.update` existe para o caso de o usuário trocar a imagem mantendo o id; se o host preferir, pode remover
  e adicionar com outro id (mais simples, porém invalida referências).
- Op desconhecida: o backend ignora com aviso **se** for de uma feature não anunciada; se for de uma versão maior
  do contrato, é `unsupported_contract`. Não adivinhe.

### 4.2 Revisão

- `revision` é `u64` crescente; cada delta publicado tem `revision = baseRevision + 1`.
- O delta só vale se `baseRevision` for **exatamente** a revisão aplicada. Fora de ordem → `scene.resync` →
  snapshot novo. Não há aplicação parcial.
- Delta vazio é proibido. Se não há mudança, não há delta.
- O host pode agrupar mudanças por ~300 ms (protocolo 1.1). Um arrasto de slider de material gera um delta, não
  um por frame.
- Revisão não volta atrás, nem em undo: o undo publica uma nova revisão com o estado anterior.
- Troca de projeto é **snapshot novo** (nova `projectId`), não delta.

### 4.3 Chaves de cache

| Chave | Cache | Invalidação |
|---|---|---|
| `entity.id` | registro da entidade, transform, visibilidade | update/remove |
| `mesh.hash` | VBO/IBO, AABB, contagem | quando nenhuma entidade usa mais |
| `texture.id + texture.hash` | textura GPU + sampler | hash muda, remove, ou LRU |
| `material.id` | uniform/material bind group | update do material ou override |
| `blob.id` | só dentro da mensagem; não é cache entre mensagens | fim da mensagem |
| `revision` | estado da cena | próximo delta |
| `levelId` | agrupamento informativo | v2 |

- Dois ids de textura com o mesmo `hash` compartilham a mesma GPU texture (o cache é por hash; o id é a chave
  lógica).
- Um `entity.update` que só muda `transform` não reenvia malha: o host manda o registro com o mesmo `mesh.hash`
  (ou `shared: true`) e o backend reaproveita.
- `material.update` não invalida textura; `texture.update` invalida o bind group do material que a referencia.
- O backend pode aplicar LRU sob pressão de VRAM; o que sai do cache é recarregado do host no próximo uso (o
  snapshot/delta continua autoritativo).

### 4.4 Ordem e coalescência

- Ops são aplicados na ordem do array; id duplicado no mesmo delta é `invalid_scene`.
- O host não envia delta enquanto um snapshot/delta com blobs não foi confirmado (backpressure do PROTOCOLO §6).
- Deltas são serializados; não há dois em voo. Se o host tem muitas mudanças, publica revisões sucessivas.
- Um delta que referencia `mesh.shared` só vale se o hash já existe na sessão **ou** foi enviado no mesmo delta,
  antes da referência.
- Se o delta exceder o limite (32 MiB desktop / 16 MiB web), o host divide em revisões menores; se uma única
  entidade exceder, ela vira blob chunked (até 512 MiB).

### 4.5 Resync

- `scene.resync` (plugin→host) é a válvula de escape: o host responde com `scene.snapshot` na revisão atual.
- Motivos: `baseRevision` fora de ordem, hash de blob inválido, cache perdido, reconexão sem `resume` compatível,
  cena acima do limite após delta.
- O backend **não** tenta remendar delta perdido. Resync é mais barato e determinístico.
- Após resync, overrides e câmera continuam (não são cena); settings continuam (não são cena).

### 4.6 Deltas durante um job

A F0.2 final fixa a captura como **re-render da cena pinada**, com arquivo de saída; a regra de arquitetura é:

- O job pina `sceneRevision`, a câmera (`cameraRev`) e os settings (`settingsRev`) no pedido (§4.7).
- `scene.delta` que chega durante o job é **acked** e **bufferizado**, não aplicado no meio da captura.
- Ao terminar (done/cancel/error), o backend aplica os deltas pendentes em ordem e publica a revisão final.
- Buffer de deltas durante o job: no máximo 8 deltas ou 64 MiB. Se estourar, o backend descarta o buffer e pede
  `scene.resync` **depois** do job; a captura em andamento não é afetada.
- Se o host precisar mudar a cena para a captura, cancela e refaz o job; não há “captura com cena mutável”.
- A UI mantém `pendingDeltas` (FLUXO §3.1) e mostra “cena alterada durante a captura” quando aplicável.
- O job **não altera a cena**: só lê o snapshot na revisão pinada e grava arquivos. `Project.render` e a câmera da
  sessão ficam intactos.

### 4.7 O que o job congela (still, panorama e vídeo)

Um job de captura é definido pela tupla abaixo; todos os campos precisam ser **auto-consistentes** no momento do
pedido. A F0.2 §2/§3/§4 define o comportamento de captura; aqui fica o que a cena precisa fornecer. `settings` não
fazem parte do snapshot: chegam por `render.settings.set` e vão **inline** no request do job; o `settingsRev` só
confere.

| Pino | Origem | Congela | Mudança durante o job |
|---|---|---|---|
| `sceneRevision` | snapshot/delta | entidades, malhas, materiais, texturas, terreno, luzes, visibilidade | delta é acked/bufferizado; aplica depois |
| `cameraRev` + `camera` | `camera.update`/snapshot | posição, target, up, projeção, `fovY`, near/far | não afeta o job; `cameraRev` divergente = `stale_camera` |
| `settingsRev` + `settings` | `render.settings.set` | atmosfera, qualidade (`capture`), sombras, terreno, exposição/grade | não afeta o job; `settingsRev` divergente = `stale_settings` |
| `output` | request | resolução, formato, amostras, alpha, camadas, destino | não muda no meio; cancelar/refazer |
| `seed`/`deterministic` | request | jitter, frame index, exposição | fixos; ver PROTOCOLO §4.5 e SCHEMAS §4 |

Regras:

1. **Cena:** `sceneRevision` precisa ser exatamente a revisão aplicada. Se o host mudou a cena antes do job e o
   backend ainda não aplicou, o host espera o ack do delta ou pede `scene.resync`; o job não “espera” a cena mudar.
2. **Câmera:** o job usa a câmera inline; `cameraRev` é só conferência. O job não move a câmera da sessão e não
   sofre `camera.update` durante a captura.
3. **Settings:** o job usa o `settings` inline; `settingsRev`/`settingsHash` são conferência. O job não grava
   settings no projeto; a UI pode ter mudado o slider, mas o job continua com o snapshot.
4. **Preview × captura:** o preview pode usar `previewScale`/upscale; a captura usa a resolução e a qualidade
   `Capture` do job. O still **re-renderiza**; não é screenshot nem upscale do canvas (F0.2 §2.3, R1).
5. **Panorama:** mesma tupla, com `panorama.width/height/stereo/yawOffset`; 6 faces (12 estéreo) e costura
   equiretangular (F0.2 §3).
6. **Vídeo:** mesma cena/settings; a câmera é o `VideoPath` (keyframes), avaliado em `t = frame/fps`; exposição
   automática desligada ou fixa por job para evitar flicker (F0.2 §4, R5).
7. **Still determinístico (C10):** `autoExposure=false` **ou** EV convergido/congelado antes do frame 0 e registrado
   em `exposureEv` no `done`; TAA e upscaler desligados; `frameIndex=0`; `seed` explícito. A UI mostra “exposição
   fixada para captura”. Duas capturas iguais não podem divergir por adaptação.
8. **Sem mutação:** nenhum job escreve em entidades, materiais, texturas, câmera da sessão ou `Project.render`.
   A única escrita é nos arquivos de saída (`.part` → rename) e nos metadados do job.
9. **Falha de pino:** `stale_scene`/`stale_camera`/`stale_settings` são erros de job, não corrompem a cena; a UI
   atualiza os pins e reenvia.

---

## 5. Hashes

### 5.1 Hash de malha (BLAKE3)

A malha é serializada em uma codificação canônica antes do hash; o mesmo algoritmo vale para inline e blob.

```
"HSM1"                       4 bytes
u32 version = 1
u32 vertexCount
u32 indexCount
u32 flags                    bit0 normals, bit1 uvs, bit2 groups
u32 groupCount
u32 indexType = 0            (u32)
u32 reserved = 0
f32 positions[3 * vertexCount]
f32 normals[3 * vertexCount]        se flags.bit0
f32 uvs[2 * vertexCount]            se flags.bit1
u32 indices[indexCount]
groups[groupCount]:
  u32 start
  u32 count
  u16 materialIdLen
  u8  materialId[materialIdLen]
  u8  padding até múltiplo de 4
```

- Tudo little-endian; `f32` exato (sem normalização); `materialId` vazio = `null`.
- O blob contém apenas os arrays (`positions`/`normals`/`uvs`/`indices`); contagens, `flags` e `groups` entram no
  hash a partir do JSON, na ordem acima. O backend reconstrói o fluxo canônico para conferir o hash.
- `hash` no JSON é `"blake3:<hex>"`. Igual = bytes idênticos = geometria idêntica.
- O host e o backend precisam da **mesma** codificação; o teste de paridade usa fixtures com hash conhecido.
- Hash não inclui `transform`, `visible`, `name` ou `levelId` — só geometria/grupos.

### 5.2 Hash de textura (BLAKE3)

- Sobre os **bytes do arquivo** (PNG/JPEG como armazenado), não sobre pixels decodificados.
- Reencodar a mesma imagem gera hash novo; é aceitável (o cache é por bytes).
- `texture.hash` e `mesh.hash` usam o mesmo prefixo `blake3:`.

### 5.3 Hash de cena (SHA-256)

Para casar com `sceneSha256` do BENCHMARK e provar integridade de cena:

```
sha256(
  "HSC1\n" +
  sort(entities).map(e =>
    e.id + "\n" + e.kind + "\n" + (e.levelId ?? "") + "\n" +
    canonical16(e.transform) + "\n" + (e.visible ? "1" : "0") + "\n" +
    (e.mesh ? e.mesh.hash : "null") + "\n" +
    sort(e.materialIds ?? []).join(",") + "\n"
  ).join("") +
  sort(materials).map(m => canonicalMaterial(m)).join("") +
  sort(textures).map(t => t.id + "\n" + t.hash + "\n" + t.colorSpace + "\n" + (t.normalConvention === "dx" ? "normalConvention\ndx\n" : "")).join("") +
  canonicalTerrain(terrain) +
  sort(lights).map(canonicalLight).join("")
)
```

- Exclui `revision`, `projectId`, `projectName`, `camera`, `overrides` e settings: o hash é do **conteúdo**.
- `canonicalMaterial` inclui `id`, `color`, `gloss`, `opacity`, `metalness`, `alphaMode`, `doubleSided`,
  `normalScale`, a lista ordenada de `{slot, textureId}` e o `textureMapping` canônico. Na 1.3, `emissive` e
  `alphaCutoff` entram **só quando presentes**, em linhas que começam com U+0001 (que o escape nunca produz, então não
  colidem com o id do material seguinte). Material sem esses campos mantém o hash de antes.
  `canonicalLight` (1.3) inclui `id`, `kind`, posição/direção, cor, intensidade/unidade, range/cones, width/height,
  `castShadow` e `ies` (`null` ou `s:` + caminho escapado). Luzes entram **só se houver** (cena sem luz = hash antigo).
- `canonical16` formata cada `f32` com `to_bits()` em hex (não decimal), para não depender de impressão de float.
- **Escape do manifesto:** campos textuais (`id`, `kind`, `levelId`, `materialId`, `colorSpace`, `hash`) são
  escapados com `\\`, `\n`, `\r`, `\t`, `\,` e `\uXXXX` para os demais controles C0/DEL. Sem isso,
  `id = "a", kind = "b\nc"` e `id = "a\nb", kind = "c"` colidiriam no mesmo `sceneHash`.
- **Separadores:** `\n` entre campos, `,` entre itens de lista (por isso a vírgula é escapada nos textos). A ordem
  é por bytes UTF-8 (`id`), sem espaço e sem newline final extra. Mudar separador, escape ou ordem é **mudança de
  versão do hash** e exige atualizar fixtures dos dois lados.
- `sceneHash` no snapshot é `{ "algo": "sha256", "value": "<hex>" }`.
- O host pode enviar `projectId` diferente com a mesma cena; o hash continua igual (útil para comparar cópias).

### 5.4 Hash de settings e de arquivo

- `settingsHash`: BLAKE3 do JSON canônico de `RenderSettings` (chaves ordenadas, números em forma canônica). Usado
  no job para provar que a captura usou os settings pedidos.
- `outputs[].hash`: BLAKE3 do arquivo final (PNG/EXR), para deduplicação da galeria e prova de determinismo.
- Nenhum hash substitui validação; hash é cache/integridade, não autorização.

---

## 6. Versionamento e features

### 6.1 Versões

| Versão | O que significa |
|---|---|
| `contract: "render-scene/1.3"` | contrato de cena; major.minor (1.3 é aditivo sobre 1.2) |
| protocolo `1.2` | envelope/mensagens (PROTOCOLO) |
| `revision` | revisão da cena (u64), não é versão de contrato |

- Minor é **aditivo**: campo novo opcional, enum novo em campo opcional, feature nova. Quem não conhece ignora.
- Major quebra: campo removido/renomeado, semântica alterada. Só com negociação explícita.
- O backend anuncia `hello.render.contract` (máximo que suporta) e `hello.render.features` (lista). O host escolhe
  a maior interseção de **major**; um minor menor é aceito, e o backend valida o que conhece, ignorando o resto com
  aviso. Se o host mandar um minor maior, o backend continua aceitando os campos conhecidos.
- Se não houver interseção de major: `unsupported_contract`, a view `render` fica indisponível; não tenta abrir a
  cena.

### 6.2 Features

| Feature | v1 | Efeito |
|---|---|---|
| `mesh.inline` | sim | malha pequena em JSON |
| `mesh.blob` | sim | malha grande em blob binário |
| `mesh.normals` | sim | normais por vértice |
| `mesh.uvs` | sim | UVs por vértice |
| `material.metalness` | sim (default 0) | PBR metálico |
| `material.alpha` | sim (`opaque`/`blend`) | transparência |
| `terrain.plane` | sim | plano neutro |
| `lights` | 1.3: aceita e guarda | luzes artificiais (§3.6); sem render ainda |
| `material.emissive` | 1.3: aceita e guarda | emissivo (§3.4); sem render ainda |
| `texture.slots.metalness` | 1.3: aceita e guarda | slot metal (§3.5); sem render ainda |
| `texture.slots.ao` | 1.3: aceita e guarda | slot de oclusão (§3.5); sem render ainda |
| `texture.slots.emissive` | 1.3: aceita e guarda | slot emissivo (§3.5); sem render ainda |
| `material.alphaMode` | 1.3 | `opaque`/`blend`/`mask` (`mask` com `alphaCutoff`, §3.4) |
| `visibility.filter` | **[v2]** | filtro por nível/categoria |
| `instancing` | **[v2]** | instância por hash |
| `lod` | **[v2]** | níveis de detalhe |
| `ortho` | **[v2]** | câmera ortográfica |
| `displacement` | **[v2]** | deslocamento |
| `ktx2` | **[v2]** | textura comprimida |
| `rt` | **[v2/F6]** | BVH/ray tracing |

- O host consulta `features` e **não envia** o que o backend não suporta, exceto para testar fallback (aí o
  backend ignora com aviso).
- Feature não anunciada + campo obrigatório = `unsupported_feature`; campo opcional = ignora com aviso.
- **v1 não anuncia** `water`, `vegetation` nem `terrain.layers` (C17); eles entram na v2/F6 junto com os campos e
  o caso de benchmark. `alphaMode: "mask"` é aceito desde a 1.3 (§3.4), mas **não** é usado para “grama v1”.

### 6.3 Compatibilidade da 1.3 (aditivo)

- **Sidecar antigo (1.2) × host 1.3:** o host envia `contract: render-scene/1.3`; o sidecar 1.2 **ignora** campo que não
  conhece (o serde do `render-core` não usa `deny_unknown_fields`). Luzes, emissivo e slots novos somem sem erro, e a
  cena abre igual à de antes. O host deve checar `hello.render.features` antes de depender de um campo.
- **Host 1.2 × sidecar 1.3:** cena 1.2 é aceita; a negociação escolhe o menor minor (`negotiate_contract`).
- **Anúncio:** `lights`, `material.emissive`, `texture.slots.metalness|ao|emissive` e `material.alphaMode` no
  `hello.render.features` significam “aceito e guardado”. A renderização de cada um chega nas frentes seguintes; até
  lá o sidecar avisa `feature_parsed_not_rendered` (um aviso por tipo).
- **Slot desconhecido** (qualquer nome fora de `color|normal|roughness|metalness|ao|emissive`): aceito com aviso
  `unsupported_feature`, nunca recusa a cena (na 1.2 era recusa).

---

## 7. Limites e validação

### 7.1 Limites anunciados

O backend anuncia em `hello.render.limits`; os valores abaixo são a proposta inicial (desktop/web).

| Limite | Desktop | Web v1 | Erro |
|---|---:|---:|---|
| Entidades por snapshot | 200.000 | 50.000 | `invalid_scene` |
| Triângulos por snapshot | 50.000.000 | 10.000.000 | `invalid_scene` |
| Vértices por malha | 16.000.000 | 4.000.000 | `invalid_scene` |
| Malhas distintas | 200.000 | 50.000 | `invalid_scene` |
| Materiais | 20.000 | 5.000 | `invalid_scene` |
| Texturas | 10.000 | 2.000 | `invalid_scene` |
| Grupos por malha | 64 | 64 | `invalid_scene` |
| Dimensão de textura (lado) | `min(8.192, maxTextureDimension2D)` | `min(teto do preset, 4.096, maxTextureDimension2D)` | desktop: `asset_too_large` · web: downscale (§7.1.1) |
| Snapshot (JSON + blobs) | 512 MiB | 192 MiB | `scene_too_large` |
| Delta | 32 MiB | 16 MiB | `delta_too_large` |
| Blob | 512 MiB | 192 MiB | `scene_too_large` |
| Arquivo de textura (W9) | 32 MiB | 32 MiB | aviso `texture_fallback`; o slot cai no fator de cor |
| Luzes | 4.096 (1.3: aceitas e guardadas) | 0 (até a frente web anunciar `lights`) | `unsupported_feature` |
| Nome/ID | 200/128 caracteres | idem | `invalid_scene` |

- Limite é **anunciado** e **aplicado**; não há clamp silencioso. Cena acima do limite é erro com detalhe
  (contagem e limite), para a UI explicar. **Exceção declarada:** dimensão de textura no web, que sofre downscale
  anunciado (§7.1.1) — decisão `D-TEXTURA-WEB`, opção A.
- O host pode pedir limites menores (ex.: preview) via `settings.quality`; o backend respeita o menor. No web, o teto
  do preset entra no efetivo de textura antes do `min` com 4.096 e com `maxTextureDimension2D`.
- A cena de referência do BENCHMARK (1 M triângulos) cabe com folga; o limite existe para não estourar VRAM.

#### 7.1.1 Textura acima do limite — política única, por backend

**Norma: esta seção (`§7.1.1`)** — política única, explícita para os **dois backends** (desktop e web, tabela abaixo).
**Referência técnica:** `ARQUITETURA-RUST §4.5` (limite efetivo, downscale e `stats`), que se declara referência e
aponta para cá. **Decisão:** `DECISOES-TECNICAS-F1 §2.5` (`D-TEXTURA-WEB`, opção A). Esta seção **traduz** a política
para o contrato de cena; não cria limite, efeito, erro nem campo novos.

| Backend | Limite efetivo de lado | Acima do efetivo | Registro |
|---|---|---|---|
| **Desktop/sidecar** | `render.limits.maxTextureDim` = `min(8.192, maxTextureDimension2D)` | `asset_too_large` (erro `render.job.error`) com id, dimensão e limite; a textura não sobe | erro com detalhe; preview mantém o `color` do material (§3.5) |
| **Web/WASM** | `min(teto do preset, 4.096, maxTextureDimension2D)`, anunciado em `hello` (`render.limits.maxTextureDim` = `render.texture.maxDimension`) | **downscale determinístico** para o efetivo, uma vez por `hash`; cena e job continuam | `stats.textures.downscaled[] = {id, hash, from, to}` + aviso na UI |

- O `hash` é dos **bytes do arquivo** (§3.5) e **não muda** com o downscale; `from`/`to` são lados em pixels do
  **efetivo usado**, não do arquivo.
- O downscale é **determinístico**: mesmo `hash` + mesmo efetivo ⇒ mesmo `to`. Ele é a **única** exceção ao “limite é
  aplicado, não clamp”; mesmo assim é **anunciado** (UI + `stats`) — falha silenciosa é proibida. Os demais limites da
  tabela de §7.1 continuam sendo erro.
- `maxTextureDimension2D` pode ser **menor** que 4.096 no web; o anunciado é sempre o efetivo, nunca a constante. Um
  `hello` com `texture.maxDimension` ≠ `limits.maxTextureDim` é inválido (`PROTOCOLO §2.1`).
- `image/ktx2`/WebP continuam fora da allowlist (§3.5): rejeição de formato é `unsupported` e **não** vira downscale.
- **Escopo de schema:** `stats` é aberto a chaves de diagnóstico (`SCHEMAS §2.2`) e `textures.downscaled[]` já é
  normativo (`PROTOCOLO §7.3`); a F0.44 **não** alterou schema nem `stats`. O aviso de downscale **por job**
  (`done.warnings[]`) não é criado aqui — se o produto exigir, é aditivo e fica com o dono do `SCHEMAS`
  (`DECISOES-TECNICAS-F1 §4.5`, `L-C2`; pendência C11).

### 7.2 Validação obrigatória

| Regra | Ação |
|---|---|
| `NaN`/`Inf` em qualquer float | `invalid_scene` (campo e id) |
| Índice ≥ `vertexCount` | `invalid_scene` |
| `normals`/`uvs` com tamanho errado | `invalid_scene` |
| `groups` sobrepostos ou fora de `[0,indexCount)` | `invalid_scene` |
| `materialId` de grupo inexistente | `invalid_scene` |
| `textureId` inexistente | `invalid_scene` |
| `transform` não finita / matriz degenerada | `invalid_scene` (determinante 0 é rejeitado) |
| AABB não contém os vértices | aviso + recomputa (não falha) |
| `id` duplicado | `invalid_scene` |
| `revision` não crescente | `bad_request` (protocolo) |
| `contract` major desconhecido | `unsupported_contract` |
| URI fora da allowlist | `invalid_scene` |
| Textura acima do efetivo de lado | desktop: `asset_too_large`; web: **downscale anunciado** + `stats` (§7.1.1) |
| Textura ausente no disco | `asset_missing` (job) / aviso (preview) |
| Luz (1.3): `unit` ≠ `cd`/`cd/m2` do `kind`, `lm` incluído | `invalid_scene` (`lights.unit`) |
| Luz (1.3): intensidade negativa/NaN/acima do limite; cone interno > externo; direção não unitária; spot/área sem direção | `invalid_scene` (campo `lights.*`) |
| Luz (1.3): `kind` fora de `point`/`spot`/`area` (ex.: `directional`) | `unsupported` (`lights.kind`) |
| Material (1.3): `alphaCutoff` fora de 0…1; `emissive` com cor inválida ou intensidade fora de 0…1000 | `invalid_scene` (`materials.*`) |

- A validação roda antes do upload; nada de “sobe e vê se quebra”.
- O backend nunca faz panic com cena do host; erro é mensagem, não crash.
- Estatísticas de descarte (triângulos degenerados, vértices duplicados) vão em `stats`, não em erro.

### 7.3 Normalização de entrada

- `f64` no JSON é convertido para `f32`; se o valor não for representável (fora de `f32`), é `invalid_scene`.
- `color` fora de `#rrggbb` é `invalid_scene`; não tenta adivinhar.
- `mime` fora da allowlist é `unsupported`; não tenta decodificar por extensão.
- `opacity`/`gloss` fora de 0…1 é `invalid_scene` (sem clamp).

---

## 8. v1 × v2

| Capacidade | v1 | v2 | Observação |
|---|---|---|---|
| Entidades/malhas/materiais/texturas | sim | — | base |
| Malha binária + cache por hash | sim | — | obrigatório para cena grande |
| Normais/UVs | sim | — | normais ausentes = calculadas |
| Materiais read-only | sim | — | edição de material é v2 (decisão 5) |
| Overrides (cor/gloss/opacidade/mapeamento) | sim | — | persistido no projeto |
| Câmera perspectiva | sim | — | ortho v2 |
| Terreno project/plane/none | sim | — | surroundings v2 |
| Grama/vegetação/água | não | sim (v2/F6) | **v1 = terreno apenas** (C17); sem `water`/`vegetation`/`terrain.layers` no contrato v1 |
| Luzes artificiais | 1.3: aceitas e guardadas (sem render) | sim (render) | modelo ainda não tem luminárias |
| Emissivo / alpha mask / metalness map | 1.3: aceitos e guardados (`mask` já renderiza com limiar fixo) | sim (render) | metalness escalar já é aceito |
| Visibilidade por nível/categoria | não | sim | `visible` por entidade já vale |
| Instancing / LOD / morph / skin | não | sim | fora do escopo arquitetônico atual |
| Displacement / ktx2 / EXR de material | não | sim | textura de material é PNG/JPEG |
| Clipping/section box | não | não decidido | fora do contrato; se entrar, será v2 |
| Panorama/vídeo (captura) | definido no contrato 1.2 | implementação F5 | não é cena; PROTOCOLO §3.7/§3.8 |
| RT/BVH/denoise | não | sim (F6) | `render-rt` |
| Anotações/cotas/seleção | não | não | fora do contrato de render |

**Fora do contrato em qualquer versão:** anotações, textos, cotas, níveis de UI, pranchas, tabelas, seleção,
alças, cursores, geometria provisória de ferramenta, estado “oculto na vista” da vista 3D. Isso é do editor, não do
render (FLUXO §4.2).

---

## 9. Exemplos

### 9.1 Snapshot com uma malha binária

```json
{
  "t": "scene.snapshot",
  "seq": 7,
  "snapshot": {
    "contract": "render-scene/1.2",
    "projectId": "p_casa",
    "projectName": "Casa Vila",
    "revision": 42,
    "units": { "length": "m", "angle": "rad" },
    "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
    "sceneHash": { "algo": "sha256", "value": "9f2c…" },
    "entities": [
      {
        "id": "e_parede",
        "kind": "wall",
        "levelId": "l_terreo",
        "materialIds": ["m_concreto"],
        "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
        "mesh": {
          "hash": "blake3:4a1b…",
          "vertexCount": 3,
          "indexCount": 3,
          "topology": "triangles",
          "binary": {
            "blobId": 1,
            "byteLength": 60,
            "layout": {
              "positions": { "offset": 0, "type": "f32x3" },
              "indices": { "offset": 48, "type": "u32" }
            }
          },
          "groups": [{ "start": 0, "count": 3, "materialId": "m_concreto" }]
        },
        "visible": true
      }
    ],
    "materials": [
      { "id": "m_concreto", "name": "Concreto", "color": "#b8b4aa", "gloss": 0.25, "opacity": 1.0 }
    ],
    "textures": [],
    "lights": [],
    "camera": {
      "projection": "perspective",
      "position": { "x": 12, "y": -8, "z": 1.6 },
      "target": { "x": 0, "y": 5, "z": 1.6 },
      "up": { "x": 0, "y": 0, "z": 1 },
      "fovY": 1.0471976,
      "orthoHeight": 0,
      "near": 0.1,
      "far": 1000
    },
    "terrain": {
      "entityId": null,
      "planeFallback": { "color": "#9d9c96", "roughness": 0.95 }
    },
    "visibility": { "mode": "all", "hiddenLevels": [], "hiddenCategories": [] }
  },
  "blobs": [
    { "id": 1, "byteLength": 60, "chunks": 1, "hash": "blake3:4a1b…" }
  ]
}
```

### 9.2 Delta de transform + material

```json
{
  "t": "scene.delta",
  "seq": 8,
  "delta": {
    "baseRevision": 42,
    "revision": 43,
    "ops": [
      {
        "op": "entity.update",
        "entity": {
          "id": "e_parede",
          "kind": "wall",
          "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 2,0,0,1],
          "mesh": { "hash": "blake3:4a1b…", "shared": true },
          "materialIds": ["m_concreto"],
          "visible": true
        }
      },
      {
        "op": "material.update",
        "material": { "id": "m_concreto", "name": "Concreto", "color": "#c8c4ba", "gloss": 0.4, "opacity": 1.0 }
      }
    ]
  }
}
```

---

## 10. Pendências e decisões abertas

| # | Pendência | Impacto | Encaminhamento |
|---|---|---|---|
| C1 | Contrato de captura (still/panorama/vídeo) | — | **resolvido pela F0.2 final**; o pin está em §4.7 |
| C2 | Terreno como entidade reservada vs bloco próprio | médio | **Fechado na F0.22:** entidade `kind:"terrain"` + `terrain.entityId` (§3.8); ver `DECISOES-F0 D-TERRENO-ENTIDADE`. Ratificação no gate. |
| C3 | Textura no web (bytes/OPFS) | médio se web ficar | **Limite e efeito fechados na F0.44 (§7.1.1):** downscale anunciado, não erro. Resta o transporte dos bytes (blob × OPFS) — F0.7 + teste no worker |
| C4 | `material.metalness` na UI? | baixo | hoje read-only; campo aceito no contrato |
| C5 | Patch parcial de entidade | baixo | v2; v1 manda registro completo |
| C6 | Instancing por hash | médio em cena repetitiva | v2; o cache por hash já evita upload duplicado |
| C7 | Categorias de visibilidade | médio | v2; precisa de taxonomia do modelo |
| C8 | Limites exatos por GPU | baixo | anunciar no `hello` e ajustar no benchmark; a política de textura está em §7.1.1 (`maxTextureDimension2D` é o teto do lado) |
| C9 | `doubleSided`/`normalScale` na UI | baixo | não expostos na v1; contrato aceita |
| C10 | Cena > 512 MiB | baixo | dividir por projeto/níveis ou recusar com detalhe |
| C11 | Aviso de downscale **por job** (`done.warnings[]`) | baixo | **não criado na F0.44**: `stats.textures.downscaled[]` já é normativo (`PROTOCOLO §7.3`) e `stats` é aberto (`SCHEMAS §2.2`); se o produto exigir, é aditivo e fica com o dono do `SCHEMAS` (`DECISOES-TECNICAS-F1 §4.5`, `L-C2`) |

---

## Anexo A — Mapa conceitual Enscape → Hestia (comportamento, não código)

| Enscape (evidência em `INVENTARIO.md`/`SPEC-CENA-E-CAPTURA.md`) | Hestia |
|---|---|
| `Begin/Update/EndUpdateWorld` + `UpdateCollection::applyChanges` | `scene.snapshot` / `scene.delta` com `baseRevision` |
| `Entity`/`ModelEntity`/`ModelData`/`IndexedMesh` + usage count | `SceneEntity`/`SceneMesh` com `hash` e refcount |
| `MaterialDataManager`/`TextureDataManager` | `SceneMaterial`/`SceneTexture` read-only + overrides |
| `LightManager` | `lights[]` (v2); sol em settings |
| `ViewEntity`/`FavoriteViews` | câmera da sessão; presets de câmera são do host |
| Mundo serializado (cereal) | cache de cena em disco (fora do protocolo) |
| Captura por comando de console | job tipado `render.still.request` (F0.2) |

## Anexo B — O que não copiar

Nada de código, formato binário proprietário, shader, LUT, textura, modelo ou asset do Enscape. O contrato acima é
original e usa apenas conceitos públicos (snapshot/delta, hash de conteúdo, cena imutável durante captura).
