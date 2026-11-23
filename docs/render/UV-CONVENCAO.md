# Convenção única de UV/V dos blocos (W9f)

Decisão desta ficha: **`FurnitureAsset.defs[].uvs` usa a MESMA convenção do contrato do sidecar**
(`CONTRATO-CENA §2.3`): origem no **canto superior esquerdo** da imagem, `v` cresce para baixo (como o PNG e como o
glTF), `1,0` = uma imagem inteira (repetições). Assim a exportação para o render (`sceneBlocos.ts`) **não inverte nada** e
o 3D (`furnitureTexturas.ts`) carrega a imagem **sem espelho** (`createImageBitmap` sem `imageOrientation`; o
`texture.flipY` fica `false`, embora não tenha efeito em `ImageBitmap` — ver abaixo).

Antes desta ficha o V era compensado em DOIS lugares (asset assumido como base-esquerda: `v' = 1 − v` na exportação e
`imageOrientation: 'flipY'` no 3D). Os dois efeitos se somavam e a textura aparecia espelhada na vertical, igual no 3D e
no render.

## O que cada leitor entrega

| Formato | V do arquivo | Normalização no leitor |
|---|---|---|
| `gltf` / `glb` | topo-esquerda (`v` para baixo) | nenhuma: `gltf.ts` copia `TEXCOORD_0` como está |
| `obj` | base-esquerda (`v` para cima) | `v' = 1 − v` em `obj.ts` (no `vt`) |
| `dae` (COLLADA) | base-esquerda (`v` para cima) | `v' = 1 − v` em `dae.ts` (no `TEXCOORD`) |
| `skp` | glTF (topo-esquerda): o OpenSKP entrega primitivas glTF | nenhuma: `skp.ts` copia `p.uvs` como está |
| `zip` | herda do formato interno (glb > gltf > dae > obj > fbx) | nenhuma no `zip.ts`; o leitor interno normaliza |
| `fbx` | three.js/FBX (base-esquerda) | **pendente**: `fbx.ts` ainda copia sem inverter (ver Pendências) |

Os leitores gravam essa convenção em `ImportedMeshDef.uvs` (`packages/io/src/furniture/types.ts`), que é o que
`buildAssetFromModel` copia para o asset sem tocar nos UVs.

## Como cada consumidor amostra

Com largura `W` e altura `H` da imagem (em px), o texel amostrado por `(u, v)` é:

- **Contrato do sidecar** (e exportação TS): `x = clamp(floor(u·W), 0, W−1)`, `y = clamp(floor(v·H), 0, H−1)`, com a
  linha `0` no **topo** do PNG (`CONTRATO-CENA §2.3`). É o que `sceneBlocos.ts` entrega sem conversão.
- **3D (three.js)**: o PNG é decodificado como veio (`createImageBitmap` sem `imageOrientation`) e a primeira linha do
  PNG fica em `v = 0`, então a fórmula é a mesma do contrato. Para `ImageBitmap` o `texture.flipY` do three **não tem
  efeito** (documentado em `Texture.flipY`): a orientação é decidida na criação do bitmap. O `imageOrientation: 'flipY'`
  que existia aqui espelhava o PNG na decodificação (`v = 0` passava a ser a base) — era metade da compensação dupla
  removida. O código mantém `texture.flipY = false` só para o caso de uma fonte `HTMLImageElement`.

Textura de **catálogo** (planar em metros) e texturas de paredes/pisos não passam por esta convenção: elas usam
`uvSource: 'world'` com `textureMapping` e continuam como estavam.

## Compatibilidade com projetos antigos

Projetos salvos antes da W9f têm assets sem marcador de convenção: foram importados com o V cru do leitor (base-esquerda
no OBJ/DAE) e compensados em dois lugares (`imageOrientation: 'flipY'` no 3D e `v' = 1 − v` na exportação). Para eles não
mudarem de aparência sem aviso, o campo é **opcional e aditivo**:

| `FurnitureAsset.uvConvention` | Significado | Exportação (`sceneBlocos.ts`) | 3D (`furnitureTexturas.ts`) |
|---|---|---|---|
| `'top-left'` (asset novo) | UV já na convenção do contrato, V para baixo | nenhuma inversão | bitmap como veio (sem `imageOrientation`) |
| ausente (asset LEGADO) | V cru do leitor, base-esquerda | `v' = 1 − v` | `imageOrientation: 'flipY'` |

`buildFurnitureAsset` (e portanto todo o caminho de importação, inclusive o Web Worker) grava `uvConvention: 'top-left'`
em todo asset NOVO; reimportar o mesmo arquivo gera um asset novo, já marcado. O campo vive no próprio asset, então
cópias, duplicações, "salvar como", exportar/importar projeto e a área de transferência o preservam sem código extra; a
ausência não quebra a leitura de projeto antigo (nenhuma migração de esquema é necessária).

O cache de texturas do 3D usa `orientação + sha256` como chave: a mesma imagem usada por um asset legado e por um novo
tem DUAS texturas (uma decodificada espelhada, outra não). O `dispose` continua liberando as duas em
`liberarTexturasDeMoveis`.

## Prova

`apps/web/src/plugins/sceneUvBlocos.test.ts` usa um PNG **2×2 assimétrico** (topo-esquerdo vermelho, topo-direito verde,
base-esquerda azul, base-direita branco) e um quad cujo UV de arquivo aponta o canto superior esquerdo da imagem em cada
formato (`gltf`/`glb`/`skp`: `(0,0)`; `obj`/`dae`/`zip` com OBJ: `(0,1)`; `zip` com glTF: `(0,0)`). Ele afirma, com
valores literais:

1. o `FurnitureAsset` e o `SceneContent` exportado levam esse V a `0,0` (sem inversão na exportação);
2. o auxiliar `amostraContrato` (origem topo-esquerda) devolve **vermelho** no canto superior esquerdo, **verde** no
   superior direito, **azul** no inferior esquerdo e **branco** no inferior direito;
3. o auxiliar `amostra3d` (bitmap como veio; `flipY = true` modela o `imageOrientation: 'flipY'`) devolve as MESMAS
   cores que o contrato, e com `flipY = true` devolveria o espelho (vermelho↔azul, verde↔branco) — o teste falharia se
   o 3D voltasse a espelhar o bitmap.

## Pendências

1. **FBX**: `packages/io/src/furniture/fbx.ts` copia o `uv` do three (base-esquerda) sem inverter; para cumprir esta
   convenção precisa de `v' = 1 − v`. Não foi tocado nesta ficha (outro agente cuida do `fbx.ts`). Hoje não aparece:
   o leitor não extrai textura embutida de FBX e desenha só a cor difusa (`W9-COBERTURA`, pendência 3).
2. **SKP binário**: não há fixture autoral viável; a convenção foi verificada no código (`skp.ts` repassa `p.uvs` do
   OpenSKP, que entrega glTF) e `skp.test.ts` não cobre UV (as fixtures externas são puladas quando ausentes). A prova do
   pipeline usa o `ImportedModel` que o leitor devolve.
3. **Assets antigos sem marcador (`uvConvention` ausente)** continuam no caminho legado indefinidamente: o marcador só é
   gravado em assets novos, e não há promessa de migrar um projeto antigo para a convenção nova (faria a comparação
   visual e o hash de malha mudarem em massa). Reimportar o arquivo é o caminho para o asset nascer marcado.
