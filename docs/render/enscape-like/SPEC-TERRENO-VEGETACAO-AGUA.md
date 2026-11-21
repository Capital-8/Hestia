# SPEC-TERRENO-VEGETAÇÃO-ÁGUA — terreno, grama/vegetação, água e contexto no Enscape

**Task:** F0.15 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Produto analisado:** Enscape 4.21.0.1088 (`Enscape.Renderer.dll`, manifesto `install.xml`, `renderer.strings.txt`)
**Método:** leitura estática dos 430 GLSL **já decodificados** em `/tmp/opencode/f09/all/*.glsl` (codec em
`SHADER-CODEC.md`), do manifesto `install.xml` (linhas citadas direto do arquivo extraído) e das strings do
renderer. **Sem Ghidra.** Nenhum código de produção foi alterado; nenhum shader, modelo, textura ou binário do
Enscape é copiado ou reutilizado.

> **Escopo Hestia v1 (F0.22 — C17):** **v1 = terreno apenas** (entidade `kind:"terrain"` + `ground.mode`
> project/plane/none). **Grama e água = v2/F6.** A proposta da F0.22 foi adotada como recomendação; o dono ratifica
> no gate F0 (`DECISOES-F0.md` → `D-ESCOPO-TERRENO`). A infraestrutura de alpha-test pode existir no renderer, mas
> **não é feature anunciada** na v1; sem `water`/`vegetation`/`terrain.layers` no contrato e sem caso de benchmark,
> não há “v1 mínimo” de grama/água.

> **Convenção de citação.** `arquivo:linha` aponta para o dump **pré-processado** em `/tmp/opencode/f09/all/`
> (includes expandidos, símbolos renomeados). Os nomes originais se perdem (`EX_<hash>`); os nomes usados aqui
> (`GrassPosition`, `pivot`, `fadeDist`, …) são **nossos**, inferidos por assinatura, tipos e uso.
> Para `install.xml` e `renderer.strings.txt` a linha é a do arquivo original.
> **Confiança:** **[C]** confirmado no código/asset · **[I]** inferido (justificado) · **[?]** desconhecido.

---

## Resumo executivo

1. **Não existe shader de terreno.** Varredura de `terrain|heightmap|heightfield` nos 430 arquivos retorna apenas
   os cinco arquivos `Heightmap*` (3 shaders + 2 interfaces, §3). O terreno do projeto entra no render como
   **malha comum + material comum** no G-buffer. O que a "grama" precisa do terreno vem do **G-buffer já preenchido**. **[C]**
2. **Grama nasce de um *raster*, não de um *scatter* por m².** Um passe dedicado (`GrassPosition.glsl`)
   rasteriza a superfície com grama e, **por texel coberto**, sorteia 0–2 tufos com blue noise; o XZ do tufo é
   `(texel + 0,5)/params.tileSize` (grade ancorada na câmera por `tileOrigin`) e o Y vem da profundidade do
   G-buffer (`:3296-3300`, `:3320`, `:3415-3436`). Os dois usos de `UNITS_PER_METER = 45`
   (`GrassPosition.glsl:3192`, `GrassDraw.glsl:3270`) sugerem que essa grade é de mundo com **45 texels/m
   (2,2 cm)** — ver L11. Teto: `RASTER_SIZE` = **1 200 000** texels na geração e **2 000 000** instâncias no
   buffer de desenho (`GrassPosition.glsl:3196`, `GrassDraw.glsl:3131`). **[C]** para a mecânica, **[I]** para a
   escala em metros.
3. **Grama é geometria real (cards de um glTF), não folhas procedurais.** Há **11 glTF** de grama no manifesto
   (`install.xml:1605-1626`): `GrassMesh`, `Kentucky_Bluegrass_{Short,Medium,Tall}`,
   `Indiangrass_PraireTallGrass_01..04`, `TendedGrass`, `TendedGrass_lod` e `Trifolium_Pratense_RedClover_1`.
   O que é procedural é a **distribuição, rotação, escala, cor e LOD** (`GrassDraw.glsl:3250-3344`). **[C]**
4. **Cinco tipos de grama** (`GRASS_MODEL_TYPE_*` = default, carpet, tended, prairie, meadow —
   `GrassCommon.glsl:15-19`), cada um com uma **faixa de altura em metros** `vec2[5]`
   (`GrassCommon_Interface.glsl:95-98`), e o tipo/densidade vêm **empacotados em 4 bits no material** do
   terreno (`GrassCommon.glsl:31-46`). **[C]**
5. **Grama não é translúcida: é *alpha-tested estocástico* com blue noise**, escrita no G-buffer como
   `MATERIAL_SUBSURFACE` + tipo geométrico `MATERIAL_GROUND_GRASS` (`GrassDraw.glsl:3556-3577`), e recebe um
   *back-light*/translucidez específico no passe de luz (`Light.glsl:1526-1537`, `:1538-1541`). **[C]**
6. **Vento é ruído de textura em 2 escalas + um vetor de direção/força**, sem simulação:
   `VEGE_MAX_MOVEMENT = 8,0`, `NOISE_MAGNITUDE = 0,05`, escalas LF `3/64` e HF `10/8` por metro para grama
   (`Vegetation.glsl:2-9`, `:44-52`); árvores usam `VEGE_MAX_BRANCH_AMPLITUDE = 1,0`,
   `VEGE_MAX_LEAVES_AMPLITUDE = 0,1` e escalas `1/256` e `1/8` (`Vegetation.glsl:15-30`). **[C]**
7. **Água é um modelo com material, mas o shading é 100 % tela**: reflexo de cubemap de céu (ou especular
   traçado), refração com `1/1,33` e aberração cromática de 5 %, absorção exponencial por espessura de coluna,
   *inscatter* HG com `g = −0,6` e caustics **de textura** deslocada por senoides. Não há ondas de vértice, nem
   espuma, nem reflexo planar. (`water.glsl:1450-1455`, `:3955-3995`, `:4093-4097`, `:4273-4310`, `:4310-4337`,
   `:4425-4480`; constantes em `WaterCommon.glsl:1-11`.) **[C]**
8. **Caustics não são calculadas.** `waterCaustics.ktx2` (`install.xml:2213`) é amostrada em `xz·0,4`, com
   *warp* por `sin/cos` do tempo, e o resultado é **normalizado por 7,6** e atenuado por
   `exp2(−0,6·intensidade·profundidade)` (`water.glsl:4322-4337`). **[C]**
9. **"Contexto" não tem shader dedicado.** Prédios de entorno = geometria importada comum; o único elemento
   procedural é o **horizonte panorâmico** `HorizonPlate`, 8 `.ktx2` (`desert`, `forest`, `mountains`, `site`,
   `town`, `urban`, `white`, `whiteGround` — `install.xml:1538-1545`), mapeado por
   `(atan2(x,z)/2π, −asin(y)·2+0,455)` e iluminado só por um termo solar (`HorizonPlate.glsl:3-15`). **[C]**
10. **Terreno "esculpido" existe como pipeline de *heightmap*, não como shader de terreno:**
    `HeightmapGenQuadTree` (pirâmide de mínimos 2×2 + 8 diagonais — `:733-776`),
    `HeightmapGenNormalmap` (Sobel 3×3 sobre o canal **A** = altura — `:720-737`) e `HeightmapCopyNormalmap`
    (cópia de tile RGB com `A=1` — `:707-720`). **Não há shader de malha de terreno, nem splat/blend de
    camadas.**
    **[C]** para o pipeline, **[I]** para o consumidor (POM/`heightTexture` de material).

---

## 1. Grama / vegetação

### 1.1 Inventário de assets e de shaders

| Asset | Linha em `install.xml` | Papel evidenciado |
|---|---:|---|
| `Models\Enscape\GrassMesh\GrassMesh.gltf` | 1605-1606 | card genérico de grama |
| `…\GrassMesh\Kentucky_Bluegrass_{Short,Medium,Tall}.gltf` | 1615-1620 | 3 alturas de grama fina |
| `…\GrassMesh\Indiangrass_PraireTallGrass_01..04.gltf` | 1607-1614 | 4 variantes de grama alta de pradaria |
| `…\GrassMesh\TendedGrass.gltf` / `TendedGrass_lod.gltf` | 1621-1624 | grama aparada + variante *lod* |
| `…\GrassMesh\Trifolium_Pratense_RedClover_1.gltf` | 1625-1626 | trevo (flor de meadow) |
| `…\Common\grass.png` / `grass.ktx2` | 2160-2161 | atlas de albedo genérico |
| `…\Common\grassNormal.png` / `grassNormal.ktx2` | 2162-2163 | **atlas normal+opacidade** (RGB normal, A opacidade) |
| `…\Common\Kentucky_Bluegrass_{Short,Medium,Tall}_Nrm_rgba_2k.*` | 2168-2173 | normal+opacidade 2k por variante (`_rgba` = A = opacidade) |
| `…\Common\IndianGrass_Praire_TallGrass_{Albedo,Normal,Simpl_Normal}.ktx2` | 2164-2166 | albedo + normal + **normal simplificada** (LOD) |
| `…\Common\OxeyeDaisy_CornFlower_RedClover_{Albedov2,Normal}.ktx2` | 2192-2193 | atlas de flores (3 espécies no mesmo atlas) |
| `…\Common\PrairieDistanceMask.ktx2` | 2195 | máscara de "clumps" a distância |
| `…\Common\carpet.ktx2` | `renderer.strings.txt:246574` | textura do tipo *carpet* |
| `GrassNormalMap` (recurso) | `renderer.strings.txt:246583` | normal map de grama compartilhado |

Shaders: `GrassCommon.glsl` + `_Interface`, `GrassPosition.glsl` (3458 linhas), `GrassDraw.glsl` (3613),
`GrassInstanceBufferFilling.glsl`, `GrassOffsetCalculation.glsl`, `Vegetation.glsl`, `VegetationTransform.glsl`,
`Vegetation_Defines.inl`.

### 1.2 Pipeline (4 passes + 1 de desenho)

```
0. G-buffer opaco (terreno já renderizado: posWS, material, depth)
1. GrassPosition.glsl          rasteriza a superfície com grama → 0–2 registros por texel
                               (pos vec4 + attrs uint + modelId u8 + contador atômico)
2. GrassOffsetCalculation.glsl 1 thread → comandos indiretos por modelo + offsets (prefix sum)
3. GrassInstanceBufferFilling  compute 256 → buffers ORDENADOS por modelo (tufos contíguos)
4. GrassDraw.glsl              draw indirect, 1 por modelo → G-buffer (+ velocity)
```

- Passo 1: `GrassPosition.glsl:3296` (`void main`), escrita em `GrassPositions`, `GrassAttributes`,
  `GrassModelIds`, `GrassModelCounts` com `atomicAdd` (`:3433-3455`); buffers declarados em `:1990-2027`.
- Passo 2: `layout(local_size_x = 1)` e prefix sum serial (`GrassOffsetCalculation.glsl:129`, `:142-158`);
  o comando indireto tem `{indexCount, instanceCount, firstIndex, vertexOffset, firstInstance}`
  (`:110-117`).
- Passo 3: `layout(local_size_x = 256)` (`GrassInstanceBufferFilling.glsl:129`), realoca cada tufo para o
  *bucket* do seu modelo com `atomicAdd` (`:166-183`).
- Passo 4: `gl_InstanceID` indexa `GrassPositions[]` (`GrassDraw.glsl:3250-3251`); a ordem por modelo é o que
  permite um draw por tipo (`GrassHeightRangesBuffer` em `:3079-3082`).

### 1.3 Distribuição e densidade (o núcleo do sistema)

Entradas por texel do raster (`GrassPosition.glsl:3298-3320`):

| Símbolo | Uso | Ref |
|---|---|---|
| `tile` | `params.tileOrigin + ivec2(gl_FragCoord.yx)` (eixos trocados) | `:3298` |
| `uv01` | `(tile+0,5)/tileSize` → **vira o XZ do tufo** (unidade em metros: L11) | `:3300`, `:3320` |
| `dist` | `length(posWS − camPos) − nearOffset` | `:3317` |
| `heightT` | `saturate(grassHeight − amp/2 + amp·(0.5+noise))` | `:3311` |
| `fadeDist` | `globalFade · mix(0.55, 1.0, heightT)` | `:3314` (`:80-83` de `GrassCommon`) |
| `d` | `max(0, 1 − (dist − 0,2·fadeDist)/fadeDist)`; piso `MIN_DENSITY_DIST = 0,35` se `dist < fadeDist` | `:3315-3318` |
| `slope` | `2·acos(max(|N·Y|)) / π` (0 plano, 1 vertical) | `:3324-3328` |
| `rand` | blue noise por célula do grid (`BLUE_NOISE_GRASS_POSITION`), jitter `±0,5/256` | `:3279-3294` |

Regra de nascimento (`GrassPosition.glsl:3334`, `:3401`):

```
birth = (d² − slope · coverage · amplitude · rand − halo(border)) > 0
```

com `coverage = mix(3, 28, heightT²) · mix(0,4; 0,1; noise)` (`GrassCommon.glsl:75-79`) e `halo` = meia-espessura
da borda do modelo em pixels (`:3334`). O tufo **só nasce se `birth > 0` e se o teste de borda da tela passar**
(`EX_12692540511406048165`, um teste de 6 planos contra o frustum — `:3271-3278`, `:3363`).

Consequências de projeto (mecânica **[C]**; o efeito marcado em cada item):

- A densidade é **por texel do raster de grama**, não por m² de terreno: o orçamento é fixo (`RASTER_SIZE`) e a
  distribuição depende de `tileSize`/`tileOrigin`. Ao afastar a câmera a cobertura do raster muda (perspectiva),
  então uma mesma área do terreno recebe mais ou menos texels — a densidade real varia com FOV e inclinação. **[C]**
  para o acoplamento; **[I]** para o efeito visual.
- O tipo de grama vem do **material**: `modelType = (materialWord & 0x0F000000) >> 24`
  (`GrassCommon.glsl:36-46`), com override global `OVERRIDE_MODEL`
  (`r_grassTypeOverride` — `renderer.strings.txt:253168`: "0 default grass, 1 default carpet, 2 tended grass,
  3 prairie grass, 4 meadow grass").
- `grassHeight` por material é um **half float** guardado no material do terreno
  (`FillGBuffer.glsl:3649-3651`: `unpackHalf2x16(material.word2.y).x`), e a altura final em metros é
  `mix(range[type].x, range[type].y, heightT)` (`GrassPosition.glsl:3321-3322`, `GrassDraw.glsl:3260-3263`,
  `:3281`).
- Padrão especial "grama aparada": em `GRASS_MODEL_TYPE_GRASS_TENDED` o blue noise é trocado por uma **tabela
  8×8** (`mod(cell, 8)`, valor `/64` — `GrassPosition.glsl:3281-3287`), produzindo faixas periódicas de corte.

### 1.4 Regras (rules) por material

Buffer `GrassRules` de structs com 8 campos (`GrassCommon_Interface.glsl:72-82`) e três tipos de regra
(`GRASS_RULE_TYPE_HEIGHT`, `_SLOPE`, `_SIMPLIFIED` — `GrassPosition.glsl:3199-3201`):

- altura dentro de `[a, b]`, ou inclinação dentro de `[a, b]` (`:3257-3264`);
- as regras aplicáveis formam uma **janela contígua** `[first, last]`; se a janela tem mais de uma, escolhe uma
  ao acaso (`:3338-3356`), o que dá **mistura de espécies** por célula;
- campos restantes: escala de altura do modelo (`:3362`), escala de densidade, tamanho máximo em tela
  (`:3422`), `a`, `b`.

### 1.5 LOD (dois níveis + *fade*)

`GrassPosition.glsl:3417-3430`:

1. projeta base e topo do tufo e mede o comprimento em NDC (`:3417-3421`);
2. compara com `rule.maxScreenSize · params.lodScale` (`:3422`, `:3424`);
3. se **estourou o tamanho em tela E a distância passou de `fadeDist + 10 m`**, troca o `modelId` pelo
   **modelo simplificado** (`:3425-3430`);
4. `MIP_BIAS_DEFAULT = −0,5` / `MIP_BIAS_CARPET = −1,0` para o atlas (`:3202-3203`), e no fragmento
   `lod = queryLod + mipBias·3`, limitado a `MAX_MIP = 4` e **A ampliado** com o lod
   (`GrassDraw.glsl:3537-3540`, `:3556`).

Ou seja: **2 níveis de malha** (normal e `*Simpl*`/`*_lod`, ambos presentes no manifesto) e o resto resolvido por
mip bias e pela densidade em tela. Não há transição geométrica contínua.

### 1.6 Vento

`Vegetation.glsl:44-52` (versão grama, chamada em `GrassDraw.glsl:3345-3349`):

```
d = ( 0,005 · windDir·windStrength
    + 1,0·NOISE_MAGNITUDE · windAmp · T_LF(uvLF + (3/64)·p.xz)
    + 0,5·NOISE_MAGNITUDE · windAmp · T_HF(uvHF + (10/8)·p.xz) )
    · hFrac · vec3(0,25; 0,125; 0,25)          // hFrac = altura normalizada da folha
moved = p + d
p' = mix( base + normalize(moved − base)·|p − base| , moved, knee )   // grama: knee = 1 ⇒ p' = moved
```

- O fator `(0,25; 0,125; 0,25)` é o que dá o "bailado" (sobe menos do que desloca).
- A reconstrução mantém o comprimento do card (`normalize·dist`), i.e. **não estica** a folha.
- `NOISE_MAGNITUDE = 0,05`, `VEGE_MAX_MOVEMENT = 8,0` (`Vegetation.glsl:2`, `:9`).
- Para árvores/arbustos (`:12-30`) o peso vem do **vertex color**: `8·(2·rgb − 1)` dá o pivô do galho,
  `a` dá a amplitude (`:16-17`, `:20`); a fase LF/HF vem de `params` deslocado pela posição do modelo
  (`FillGBuffer.glsl:3654-3659`).
- Animação de **motion vector** correta: a posição animada e a estática são projetadas e a diferença vira
  `gBufferVelocity` (`GrassDraw.glsl:3605-3609`), e o mesmo cálculo é refeito no vertex
  (`FillGBuffer.glsl:3641-3647`).
- Controles: `g_windStrength` ("Controls wind strength") e `g_windDirection`
  (`renderer.strings.txt:252599`, `:252605`), `g_windReset` para determinismo (`:252603`).

### 1.7 Cobertura, sombreamento e cor

- **Alpha test estocástico**: `alpha = tex(normalOpacity).a · (1 + lod·0,25)`; descarta se
  `coverage · alpha < blueNoise(fragCoord)` (`GrassDraw.glsl:3556-3563`), com
  `coverage = min(visibilityProb, falloff(dist²))` e `falloff(x,y)=saturate(1−x²y²)²·…`
  (`:3485-3491`, `:3518-3534`).
- **Normais**: normal do card, girada com o tufo, misturada com a normal do terreno via derivadas
  (`:3545-3548`, `:3566-3571`); longe de 10 m a normal é **forçada para `(0; 0,25; 0)`** (média "para cima")
  (`:3570-3571`).
- **Cor**: o albedo é convertido RGB→HSV, modulado por hash da posição + tinta da ponta
  (`step(0,5; uv.x) · tipColor`) e devolvido como `1,1 · hsv2rgb` (`GrassDraw.glsl:3581-3586`);
  a variação por tipo de grama está em `GrassCommon.glsl:92-112` (desloca matiz, mexe em saturação e
  dessatura a base).
- **AO**: `albedo *= mix(min(1, uv.y+0,15), 0,875, min(1, dist·0,07))` (`GrassDraw.glsl:3593-3596`) — escurece a
  base e, longe, achata em 0,875.
- **Roughness**: `mix(0,9, alphaPacked, min(1, uv.y+0,25))` (`:3574`) — base fosca (0,9), ponta lisa.
- **Modelo de luz**: `MATERIAL_SUBSURFACE` + geométrico `MATERIAL_GROUND_GRASS` (`:3576-3577`). No passe de luz,
  `MATERIAL_GROUND_GRASS` ganha um *wrap* de translucidez:
  `L − 0,6·|L| + mix(0,3; 0,2; 0,5+0,5·N·V) + 0,1·(N·V)¹⁰` (`Light.glsl:1526-1537`) e a transmitida é
  multiplicada por `mix(0,01; 0,7; 0,5+0,5·N·V)` (`:1538-1541`).
- **Pradaria a distância**: `PrairieDistanceMask` entra no caminho `GRASS` de `FillGBuffer` com
  `uv = 0,25·(camXZ − posWS_XZ)`, `lod = mipBias − 2` e um segundo *tap* deslocado de (0,5; 0,5) quando um
  hash passa — é o que cria as manchas de capim alto que "somem" a distância (`FillGBuffer.glsl:4128-4148`).

### 1.8 Oclusão entre tufos e contra o opaco

- Duas texturas de profundidade: `OpaqueDepth` e `GrassDepth` (`GrassDraw.glsl:3148-3149`);
  o teste `depth == pos.y` com margem `OPAQUE_Y_OFFSET` define "já coberto" (`:3153-3174`).
- Se o tufo está marcado como `isTopLayer` (bit **20** do atributo — `GrassCommon.glsl:47-53`), o vertex **caminha
  a aresta até o topo em 11 passos de 0,1** procurando onde deixa de estar ocluído
  (`GrassDraw.glsl:3196-3226`, `:3317`) e **encolhe** o tufo por esse fator
  (`:3319`, `:3323-3325`, `:3361`).
- Resultado: os tufos se "podam" uns contra os outros sem sorting — não há blending, é *coverage*.

### 1.9 Vegetação arbórea (fora do escopo da grama, mas no mesmo sistema)

`VegetationTransform.glsl` é um **compute (`local_size_x = 128`, `:634`)** que anima **todos os vértices** de
uma malha de vegetação e escreve em `VtxPositionsOut` para reuso por raster e *velocity* (`:776-792`); o vertex
color carrega pivô e amplitude (`:780-790`). O raster equivalente está em `FillGBuffer.glsl:3654-3659`.
Não há LOD/billboard de árvore neste shader — isso fica no `*Billboard*`/`SwrtUpdateBillboards` (**[I]**, fora
do escopo).

---

## 2. Água

### 2.1 Onde ela vive

`water.glsl` é um shader de **superfície real** (vertex com `MODEL_VERTEX_BINDING` e matriz de modelo —
`water.glsl:1572-1600`) desenhado no **passe alpha** com camadas ordenadas
(`SINGLE_SHADING_PASS`/`NUM_ALPHA_LAYERS`/`ORDER_STORE_BY_INDEX` — `:4376-4382`), escrevendo
`waterLayer` (RGBA16F) ou, no modo *single pass*, `imageStore(CurrentSceneBuffer, …)` (`:3947`, `:4474-4480`).
O material é lido de `MaterialsBuffer` (`:1564-1571`) com o sub-struct de água
`{vec4 absorção; vec4 normal; vec4 caustics; float blend}` (`:465-470`).

### 2.2 Constantes (todas em `WaterCommon.glsl`)

| Constante | Valor | Interpretação |
|---|---|---|
| IOR | `1/1,33` | índice de refração da água (fixo no shader) |
| `F0` | `0,02033` | refletância de Fresnel normal (≈ Schlick de IOR 1,33) |
| `0,001` | ε | tolerância de profundidade/`early out` |
| `0,05` | 5 % | **abertura da aberração cromática** da refração |
| `0,66` | corte de ângulo rasante | aplicado só no Fresnel da água vista de baixo (`water.glsl:4101`) |
| `2000,0` | sentinela | profundidade "sem fundo" (`WaterCommon.glsl:6`; comparação em `water.glsl:4345`) |
| `vec2(2, 70)` | m | faixa de distância de crossfade das normais |
| `vec2(1/30, 1/50)` | 1/m | inclinação do crossfade |
| `vec2(1, 0,5)` / `vec2(1/12, 1/20)` | — | escalas de tiling **perto** / **longe** |
| `1/4` | — | escala do 3º *tap* de normal |
| refração Y | clamp | mistura obrigatória para `uv.y/H > 0,3` (`water.glsl:4290-4298`) |

### 2.3 Normais e ondas (sem deslocamento de vértice)

`water.glsl:3955-3995`:

1. `uv0 = posWS.zx · tiling` (`:3964`);
2. **3 taps** da mesma `waterNormal.png` (`install.xml:2214`): escala `A`, escala `B` e `1/4` com deslocamento
   `+0,15·uv.yx` (`:3971-3977`);
3. cada `A/B` é misturada com a normal plana por um peso `abs(t−0,5)·2`, com
   `t = saturate(vec2(1/30;1/50)·(dist − (2;70)))` (`:4086-4087`, `:4093-4097`);
4. `xy` somadas, `z` multiplicado, `a` médio (`:3991`);
5. resultado final `mix((0,0,1,0), n, 1,5·strength)` (`:3994`) — **a força da onda escala 1,5×**;
6. deslocamento de tiling por tempo: `uvOffset = flowMaterial · time` (`:4075`).

**Não há onda geométrica.** Toda a "onda" é normal map + Fresnel. O `heightTexture`/`waveHeight`/`waveScale`
do schema de material (`renderer.strings.txt:251806-251808`) não aparecem neste shader — mapeamento **[?]** (§9).

**Parallax** opcional (`PARALLAX_HEIGHT`): 3 iterações de bisseção sobre a "altura" = `pos.y + 0,1·(0,65 − a)`
(`:3996-3999`, `:4018-4053`), só quando a normal está a menos de `0,99` de horizontal e a espessura passa de
`0,55` (`:4020-4021`).

### 2.4 Reflexo

- Modos (`:1450-1455`): `DISABLED`, `SKYBOX`, `SPECULAR_REQUEST`, `WRITE_LAYERS`, `SPECULAR_COMPOSITE`.
- Caminho padrão: `SkyCubeMap` amostrado em `reflect(−V, N)` com peso `λ(C)` = Fresnel de Schlick
  (`:4187-4217`).
- Caminho "specular composite": soma o **resultado especular já traçado** para a cena
  (`SpecularResult`, `:4213-4217`) — ou seja, reflexo de água herda SSR/RT do pipeline, não um plano espelhado.
- O sol tem um realce próprio: o termo especular do céu é misturado com o *lobe* mais estreito a 95 %
  (`:4196-4199`).

### 2.5 Refração, profundidade e cromatismo

`water.glsl:4273-4310`:

1. reconstrói a profundidade do fundo a partir de `DepthNormals` no UV **refratado** (`:4303-4305`);
2. `thickness = |z_água − z_fundo| / |dir.z|` (`:4432`);
3. UV refratado = `refract(−V, N + 0,03·jitter, (1 + 0,06·ξ)·ior)` (`:4276-4279`), com
   **`ior` invertido quando a câmera está submersa** (`:4275`: `mix(1/1,33, mix(1,33; 1,0; (−V.y−0,7)/0,3))`
   — aproximação de reflexão total interna);
4. mistura obrigatória do UV com o UV do fragmento para `uv.y/H > 0,3` (`:4289-4298`);
5. **aberração cromática de 5 %**: 3 fetch de cena, `R` em `uv·1,05`, `G` no centro, `B` em `uv·0,95`
   (`:4356-4362`) — o modo `CHROMATIC_REFRACTIONS` (`renderer.strings.txt:246837`).

Se o UV refratado sair da tela **ou** o fundo estiver na frente da água, cai para o UV do fragmento
(`:4425-4429`). Água "atrás da cena" é descartada por `depthDiff < −0,0006·sceneDepth` (`:4253-4268`).

### 2.6 Absorção e *inscatter*

`WaterCommon.glsl:12-20` + `water.glsl:4308-4320` + `:4452-4454`:

```
T = exp( −(depth_view + thickness / max(0,4; |sun.y|)) · σ )      // σ = cor de absorção do material
L_water = (L_sun·T_sun + L_sky_amb) · (exp(depth·t) − 1)/t · phase · 6e-2
cor = cena · T · caustics + L_water
cor = mix(cor, reflexo, F(θ))
```

- `phase = mix(HG(g = −0,6), 1/4π, 0,5)` (`water.glsl:4318-4320`) — **lobe traseiro** (luz vinda de trás).
- `σ` é a cor do material (`:4452`), i.e. a "cor da água" é um coeficiente de absorção, não um albedo.
- O fator `6e-2` é o ganho fixo do *inscatter*.

### 2.7 Caustics

`water.glsl:4322-4337`:

- `uv = xz·0,4 − 0,2·flow` (`:4325`) + deslocamento `0,1·thickness` (`:4326`);
- **warp por tempo**: `x += 0,16·sin(0,5·cos(y·4,1 + t)) + 0,05·t`, `y += 0,12·sin(0,48·cos(x·4,8 + t))`
  (`:4328-4329`);
- **dois taps** (o segundo com `1,3·yx`), misturados por `0,5 + dot(sin(6t+12uv), (¼,¼))` (`:4333`);
- normalização `1/7,6` e mistura com 1 pela força do material (`:4324`, `:4334`);
- intensidade modulada pela normal do fundo (`0,3 + 0,7·|n_bottom.y|`, `:4331`) e pela sombra do fundo
  (`:4335`, PCF de 4 taps Poisson em `:4153-4173`);
- **atenuação por profundidade**: `mix(7,6·c, 1, 0,5+0,5·exp2(−0,6·I·depth))` (`:4336`).

### 2.8 Sombras e oclusão

- Sombra solar: 4 taps Poisson no `GlobalShadowMap` (`water.glsl:4153-4173`), com `SunOcclusionTex` 1×1
  multiplicando (`:4448`).
- Sombra do fundo: 1 tap por pixel na posição do fundo (`:4450`, `:4175-4179`) → "sombra da pedra no leito".

### 2.9 O que a água **não** faz

- sem espuma/foam, sem *shoreline fade*, sem *wetness* na margem (**[C]** — não há termo nem textura);
- sem reflexo planar/espelho (só cubemap/SSR);
- sem ondas de vértice, sem `tessellation`;
- sem simulação de nível (a superfície é a malha do projeto);
- sem interação com chuva/vento (o vento de `g_windDirection` não entra no shader da água).

---

## 3. Terreno / heightmap

### 3.1 Terreno renderizado

**Não existe shader de terreno.** O terreno é uma malha do projeto com material comum, escrita no G-buffer por
`FillGBuffer.glsl`. Evidências negativas:

- `grep -il "terrain|heightfield|heightmap"` em 430 arquivos retorna só os 5 `Heightmap*`
  (3 shaders de tela cheia + 2 interfaces);
- `MATERIAL_GROUND_GRASS` é um **tipo geométrico** de material (`FillGBuffer.glsl:172`, `:819`), não um tipo de
  terreno;
- não há shader de *splat*/blend de camadas, nem de tesselação, nem de LOD de malha de terreno.

O que o renderer espera do "terreno" é apenas: profundidade + normal + material + **um campo escalar de grama**
(§1.3). Isso conversa bem com o contrato do Hestia, que já trata terreno como entidade de malha
(`CONTRATO-CENA.md:391-410`).

### 3.2 Pipeline de heightmap (3 utilitários; cada um = vertex de quad NDC + fragment)

Todos são passes de tela cheia com quad NDC e `SrcTexture` em `sampler2D`:

| Shader | Params | Operação |
|---|---|---|
| `HeightmapGenQuadTree.glsl` | `vec2 invSize; int srcLod` (`:687-691`) | **pirâmide de MÍNIMOS**: min dos 4 texels `2·coord`, mais 8 amostras em meia-distância e nas bordas diagonais → um valor conservador por bloco (`:733-776`) |
| `HeightmapGenNormalmap.glsl` | `vec4 uvRect; vec2 invSize; float srcLod; float zScale` (`:687-694`) | **Sobel 3×3** sobre o canal **A** (altura) → `normalize(x, y, zScale)` gravado como `saturate(ceil(255·n)/255)` (`:720-737`) |
| `HeightmapCopyNormalmap.glsl` | `ivec2 offset; int srcLod` (`:687-691`) | copia `rgb` do tile para o atlas, `A = 1` (`:707-720`) |

- A altura mora no **canal A** de uma textura (o normal gerado ocupa `RGB`, com `RGBA_OUTPUT` ligado —
  `renderer.strings.txt:251878`).
- `HeightmapGenQuadTree` gera uma hierarquia de **mínimos** (não de máximos): serve para provar que um bloco
  *não tem* nada acima de um plano — exatamente o teste que POM/ray-march de altura precisa.
- `HeightmapCopyNormalmap` com `offset` inteiro é o passo de **atlas por tile**; `RasterizerState` indica
  composição incremental por tile.

**[I]** consumidor: `heightTexture` do material (`renderer.strings.txt:251808`) + `r_displacement`
("Enable parallax occlusion for bump-mapped surfaces" — `renderer.strings.txt:253187`), implementado em
`Displacement.glsl` (`DISP_MAX_ITER = 256`, `DISP_MAX_MIP = 12`, `DISP_AMOUNT_SCALE = 0,25` — `:1-4`;
`DISP_MAX_ITER` é o teto do *relaxation march*, não o custo típico: o loop real usa bisseção de 4–6 passos).

**[?]** Não há evidência, nos shaders, de que esse heightmap alimente a malha do terreno. É um pipeline de
**textura de altura → normal → atlas**, típico de material com deslocamento e de edição de heightmap em GPU.

### 3.3 Sombras e LOD do terreno

Não há caminho dedicado: o terreno usa o pipeline geral de cascatas (`ShadowMapShader.glsl`, coberto na
`SPEC-CENA-E-CAPTURA.md`) e o cluster/meshlet culling comum (`CullTriangleClusters*`). Nenhum `GRASS` no
`ShadowMapShader.glsl` (ver L6 na §9).

---

## 4. Contexto / site

| Elemento | Como é feito | Evidência |
|---|---|---|
| Prédios/entorno importados | **geometria comum** com materiais comuns; nenhum shader de "contexto" existe | ausência de `SiteContext`/`ContextModel` no manifesto e nas strings |
| Horizonte distante | **placa panorâmica** (`HorizonPlate`) com 8 texturas por estilo | `install.xml:1538-1545`; `HorizonPlate.glsl:3-15` |
| Céu / atmosfera | modelo de Bruneton (ver `SPEC-ATMOSFERA-V2.md`) | — |
| Névoa aérea | `Fog*` (ver `SPEC-ATMOSFERA-V2.md`) | — |
| Terreno de "site" | malha do projeto | §3.1 |

Detalhes do `HorizonPlate` (só para fechar o contexto; a atmosfera já está coberta):

- mapeamento: `u = 0,5 + atan2(x, z)/2π`, `v = −asin(y)·2 + 0,455` (`HorizonPlate.glsl:5`) — cilindro/equirect
  com **offset vertical 0,455** (a linha do horizonte fica acima do meio);
- iluminação: `0,2 · (1,474; 1,8504; 1,91198) · (98242,786; 69954,398; 66475,012) · sunIntensity · max(0, sun.y)
  · texelFetch(placa, 0, 0)` (`:9-13`) — a placa é **auto-iluminada modulada pelo sol** e usa o texel 0 (mip 0)
  como "cor média" para o termo ambiente. As constantes de radiância são as mesmas do sol da atmosfera.
- Controles: `r_horizonPlate` ("Toggles the horizon plate"), `r_horizonPlateRotation` ("1.0 equals 2PI"),
  `r_horizonPlateTexture` (`renderer.strings.txt:253536-253542`).
- Erros previstos: `"Unable to locate horizon plate texture in: "` e
  `"Unable to locate relative horizon plate texture for: "` (`:245613`, `:245628`).

**Procedural vs asset:** no Enscape, *contexto construído* é sempre **asset importado**; o único ambiente
procedural é céu/nuvens/névoa; o horizonte é **asset panorâmico** (não procedural). A **vegetação** é o
único elemento "semi-procedural" (asset de card + distribuição procedural).

### 4.1 Shaders que **não existem** (busca registrada)

Para cumprir o critério "se algum shader não existir, registre", a busca foi feita pelo nome de arquivo nos 430
decodificados (`ls | grep -i <padrão>`) e por conteúdo (`grep -rn`):

| Padrão procurado | Ocorrências como arquivo | Observação |
|---|---:|---|
| `Terrain*` | **0** | terreno não tem shader (§3.1) |
| `SiteContext*` / `Context*` | **0** | contexto é geometria importada (§4) |
| `HeightField*` | **0** | a altura usa `Heightmap*` (§3.2) |
| `Ocean*` / `Wave*` / `Caustic*` | **0** | água é um só `water.glsl`; caustics é textura (§2.7) |
| `Wind*` | **0** | o vento mora em `Vegetation.glsl` (o único `grep` positivo, `EmissiveDrawIndirect.glsl`, é falso positivo de "Dra**wInd**irect") |
| `Foliage*` / `Scatter*` / `Landscape*` / `Splat*` | **0** | não há scatter genérico nem splat de terreno |
| `GrassShadow*` | **0** | ver L6 (§9) |
| `Horizon*` | 1 (`HorizonPlate.glsl`) | coberto na §4 e na `SPEC-ATMOSFERA-V2.md` |
| `Fog*` | 4 | coberto na `SPEC-ATMOSFERA-V2.md` §1.5 — **não repetido aqui** |

---

## 5. Parâmetros e defaults

### 5.1 Schema de material (JSON `ENS_material`) — extraído de `renderer.strings.txt`

| Chave | Linha | Bloco | Interpretação |
|---|---:|---|---|
| `grassParams` | 251804 | — | objeto de grama |
| `GrassType` | 251805 | grama | 0..4 (igual aos `GRASS_MODEL_TYPE_*`) |
| `grassHeight` | 251810 | grama | altura normalizada (half float no material — `FillGBuffer.glsl:3651`) |
| `grassHeightVariation` | 251811 | grama | amplitude da variação (4 bits → `0..15/15`) |
| `overrideWindSettings` | 251816 | grama | usar vento próprio do objeto |
| `windDirection` | 251817 | grama | direção do vento |
| `albedoColor` | 251814 | grama | cor base (vira HSV e é modulada) |
| `waterParams` | 251813 | — | objeto de água |
| `waterColor` | 251818 | água | **coeficiente de absorção** (§2.6) |
| `causticsIntensity` | 251819 | água | multiplica as caustics (`water.glsl:4330`) |
| `indexOfRefraction` | 251820 | água | 1,33 no shader — valor do material **não é lido** neste passe **[?]** |
| `waveHeight` / `waveScale` | 251806-251807 | água | sem uso direto neste shader **[?]** (§9) |
| `tintColor` | 251815 | água | provável tinta/absorção secundária **[I]** |
| `heightTexture` | 251808 | material | textura de altura (§3.2) **[I]** |
| `bumpMapType` / `bumpAmount` | 251823-251824 | material | relevo (POM) |

### 5.2 Constantes de grama

| Nome | Valor | Ref |
|---|---|---|
| `UNITS_PER_METER` (hash) | **45** | `GrassCommon/Position/Draw` — `GrassPosition.glsl:3192`, `GrassDraw.glsl:3127` |
| `RASTER_SIZE` (nascimento) | **1 200 000** | `GrassPosition.glsl:3196` |
| `RASTER_SIZE` (draw) | **2 000 000** | `GrassDraw.glsl:3131` |
| `MIN_DENSITY_DIST` | **0,35** | `GrassPosition.glsl:3205` |
| `FLOWER_FADE_DIST` | **2,0 m** | `GrassPosition.glsl:3209` |
| `FLOWER_HEIGHT_FACTOR` | **1,75** | `GrassCommon.glsl:8` |
| `MIP_BIAS_DEFAULT` / `_CARPET` | **−0,5** / **−1,0** | `GrassPosition.glsl:3202-3203` |
| `MAX_MIP` | **4,0** | `GrassDraw.glsl:3472` |
| passo da sonda de oclusão | **0,1** (11 passos) | `GrassDraw.glsl:3143`, `:3204` |
| comprimento da sonda | `5×` o deslocamento do topo | `GrassDraw.glsl:3317` |
| `AO` da base | `0,875` + `0,07/m` | `GrassDraw.glsl:3594-3595` |
| `roughness` base/ponta | `0,9` → `α` | `GrassDraw.glsl:3574` |
| ganho de albedo | **1,1×** | `GrassDraw.glsl:3586` |
| faixa de altura por tipo | `vec2[5]` (metros) | `GrassCommon_Interface.glsl:95-98` — **valores na CPU [?]** |

### 5.3 Constantes de água

Ver §2.2. Adicionais: `0,03` (perturbação da normal usada na refração, `water.glsl:4276`), `0,06`
(jitter de IOR, `:4277`), `7,6` (normalização das caustics, `:4324`), `0,4` e `0,2` (escala/deslocamento do UV
de caustics, `:4325`), `0,1` (deslocamento por espessura, `:4326`), `6e-2` (ganho de *inscatter*, `:4320`),
`0,001` (ε de profundidade, `:4340`), `0,0006` (ε de "atrás da cena", `:4256`).

### 5.4 CVars (descrições verbatim de `renderer.strings.txt`)

| CVar | Linha | Texto |
|---|---:|---|
| `r_grass` | 253120 | *(vizinhança)* "Draw grass" |
| `r_grassAlbedoModHSV` | 253112 | *(vizinhança)* "Offset, applied to grass albedo color, in HSV color space" |
| `r_grassAlbedoVariation` | 253114 | *(vizinhança)* "Offset (semi-randomly) grass albedo color" |
| `r_grassEdgeOffsetOverride` | 253116 | *(vizinhança)* "Distance between grass blades and surface edge." |
| `r_grassEdgeOverlap` | 253118 | *(vizinhança)* "0: simplified models vs modelId, 1: isTopLayer, 2: opaque dist, 3: edge dist, 4: height, 5: visibility probability grass, 6: visibility probability flowers only" |
| `r_grassOpaqueModelCulling` | 253124 | "Don't render small models into opaque depth as a performance optimization." |
| `r_grassTypeOverride` | 253168 | *(vizinhança)* "-1 off, 0 default grass, 1 default carpet, 2 tended grass, 3 prairie grass, 4 meadow grass" |
| `r_grassFlowerHeightFactor` | 253170 | *(vizinhança)* (texto deslocado no binário) |
| `r_grassSkipPositionUpdate` | 253174 | *(nome isolado — cache do passe de posições)* **[I]** |
| `r_water` | 253056 | "Enable the rendering of water" |
| `r_waterFallbackLayer` | 252951 | "Draw always water as last alpha layer" |
| `r_displacement` | 253187 | "Enable parallax occlusion for bump-mapped surfaces" |
| `r_horizonPlate` | 253536 | "Toggles the horizon plate" |
| `r_horizonPlateRotation` | 253539 | "Rotation for the HorizonPlate: 1.0 equals 2PI" |
| `r_horizonPlateTexture` | 253541 | "Horizons/whiteGround.ktx2" |
| `g_windStrength` | 252599 | "Controls wind strength" |
| `g_windDirection` | 252605 | "Controls wind direction" |
| `g_windReset` | 252603 | "Reset wind scrolling to achieve deterministic test results" |
| `g_freezeAnimationTime` | 252614 | "Freezes the animation time, so animated elements don't move" |

> **Aviso de leitura.** Na faixa 253105-253135 os **nomes e as descrições estão em ordens diferentes** no
> binário (ex.: 253119 contém a legenda de debug, não a descrição de `r_grassEdgeOverlap`). As linhas marcadas
> *(vizinhança)* citam o texto que existe no arquivo, mas o pareamento nome↔texto é **inferido pelo conteúdo**.
> O `INVENTARIO.md:255` registra a mesma heurística ("555 têm uma linha de descrição imediatamente após o
> nome… validada por amostragem"); aqui ela **não** se sustenta nessa faixa.

---

## 6. Custo e presets

### 6.1 Orçamento de grama

| Item | Número | Origem |
|---|---:|---|
| tufos (nascimento, por raster) | ≤ 1 200 000 | `GrassPosition.glsl:3196` |
| tufos (buffer de desenho) | ≤ 2 000 000 | `GrassDraw.glsl:3131` |
| draws indiretos | 1 por modelo (~≤ 11) | `GrassOffsetCalculation.glsl:150-158` |
| passes | 4 + 1 draw (+ variante *depth only*) | §1.2 |
| fetch de textura por tufo (frag) | 2 (normal+opacidade) + 1 (albedo) | `GrassDraw.glsl:3538-3542` |
| fetch por tufo (vertex) | 2 por sonda × ≤ 11 sondas (só top-layer) | `GrassDraw.glsl:3196-3226` |

Estimativa (com card de ~8 triângulos): 1,2 M × 8 = **9,6 M triângulos** de grama + 3,6 M de *overdraw* de
alpha test. É o item mais caro do frame em cena externa. **[I]** (o número de triângulos por card depende do
glTF, que não está no dump — §9).

### 6.2 Orçamento de água

1 passe de superfície, early-z (`layout(early_fragment_tests)` — `water.glsl:3944`), por pixel:
3 fetch de normal + ≤ 1 de profundidade + ≤ 3 de cor + 4 de sombra + ≤ 2 de caustics + 1 de normal do fundo ≈
**13 fetch**; sem raymarch. Barato — o custo é a **largura de banda** de ler a cena corrente (refração).

### 6.3 Orçamento de terreno

Nenhum custo extra: já está no G-buffer. O heightmap custa 3 passes de tela cheia **uma vez** (bake), não por
frame (`Heightmap*` são passes de *setup*).

### 6.4 O que indica presets

- `MIN_DENSITY_DIST`, `RASTER_SIZE`, `maxScreenSize` por regra, `MIP_BIAS_*` e `GRASS_AO` são **constantes de
  compilação** de variantes (`#ifndef`), não CVars → o Enscape escalona qualidade **recompilando** shaders
  (`renderer.strings.txt:253168` "Override all grass materials…" é o único knob de runtime por tipo).
- `r_grassSkipPositionUpdate` + `CONVERGING` (`GrassDraw.glsl:3522-3527`) mostram o modo **still**: reusar as
  posições e acumular. `CONVERGING` só devolve visibilidade acima de 0,25 — estabilização temporal para captura.
- Água tem 1 knob (`r_water`) + `r_waterFallbackLayer`; o resto é material.
- Vegetação: `r_grass`/`r_grass*` desligam por completo.

### 6.5 v1 vs v2 (no Enscape)

| Elemento | Onde |
|---|---|
| grama + vento + LOD de 2 níveis | v1 (base do produto) |
| `TendedGrass_lod` / `Simpl_Normal` | v1 (LOD embutido no asset) |
| `CONVERGING` (still) | recurso de captura (v1 do produto, v2 do Hestia) |
| horizonte panorâmico | v1 |
| água com caustics de textura | v1 |
| água com `SPECULAR_COMPOSITE` (RT) | depende de RT (v2 do Hestia) |

---

## 7. Mapa Enscape → Hestia (v1 / v2)

Estado atual do contrato: terreno é entidade de malha com `meshHash` e fallback de plano
(`CONTRATO-CENA.md:391-413`); **vegetação/água estão fora de F1–F4** (`BENCHMARK.md:43`); "contexto do entorno"
é **[v2]** (`CONTRATO-CENA.md:413`). Isso define o corte abaixo.

| Elemento Enscape | Hestia v1 | Hestia v2 | Motivo |
|---|---|---|---|
| Terreno = malha + material | **sim** — já é o modelo do Hestia (TIN com regiões, `docs/terreno/ESTADO.md`) | — | nenhum shader novo |
| Grama por *instancing* sobre um raster ancorado na câmera | **não** | **sim** — mas por *scatter* em espaço de mundo com orçamento fixo de instâncias | §8.2: o esquema do Enscape depende de G-buffer completo + pass de posições por frame; em v1 o custo não cabe ao lado do alvo de 30 fps/512 MB |
| Grama como material *alpha-tested* no G-buffer | **não** na v1 (feature v2/F6; a infra de alpha-test pode existir, mas não é anunciada) | **sim** | C17: sem campo `vegetation` no contrato nem gate/caso de benchmark |
| Vento por ruído (2 escalas) | **v2** | **sim** | barato, mas exige `time` no contrato de preview para determinismo |
| Água (normal map + Fresnel + refração + absorção) | **não** (v2/F6) | **sim** em duas etapas: `water_forward` (sem scene-color) e depois refração/caustics | C17: v1 = terreno apenas; sem `water` no contrato nem gate/caso |
| Caustics de textura | **v2** | **sim** | precisa de fundo + profundidade |
| `heightTexture` + POM | **v2** | **sim** | `displacement` já é feature **[v2]** no contrato (`CONTRATO-CENA.md:702`) |
| Horizonte panorâmico | **não** | **sim** (`r_horizonPlate` equivalente) | o v1 usa plano neutro + atmosfera |
| Prédios de contexto | **não** | **sim** (geometria importada, sem shader novo) | já é **[v2]** no contrato |
| `GrassOpaqueDepth` / oclusão de tufos | **não** | **sim** | depende do scatter |

---

## 8. Proposta de implementação original (Rust/WGSL)

Alinhada ao workspace de `ARQUITETURA-RUST.md` §0 (crates `render-core`, `render-raster`, `render-post`, …).
Tudo aqui é **proposta** — nenhuma linha de código de produção é alterada por esta task.

### 8.1 Terreno

1. **Dados** (`render-core`): a malha do terreno já chega como entidade (`CONTRATO-CENA.md:395-413`). Para a **v2/F6**,
   acrescentar ao snapshot, **opcionalmente**, uma `grassMask` (uma textura R8 ou um campo por vértice) e
   `terrainLayers[]` (`{albedo, normal, tiling, roughness}`) para o material composto. **Não** faz parte da v1 (C17).
2. **Shading** (`render-raster`, novo `terrain.wgsl`): 1 a 4 camadas, peso por `slope` (já calculado como em
   `GrassPosition.glsl:3324-3328`) e por altura normalizada; **triplanar** nas encostas para não esticar UV.
   Sem tesselação na v1; LOD é o do meshlet/cluster existente.
3. **Heightmap**: implementar como *bake* offline/incremental (`height → normal` por Sobel, como
   `HeightmapGenNormalmap.glsl:720-737`, e a pirâmide de mínimos para POM). Guardar em R16 (altura) + RGBA8
   (normal), não em A de uma textura de cor.
4. **Sombra**: o terreno é *caster* e *receiver* normais; nenhum caminho especial.

### 8.2 Vegetação (grama) — scatter em mundo, não em tela

Diferença de projeto deliberada: o Enscape gera instâncias a partir de um raster ancorado na câmera; isso
acopla a densidade ao FOV e invalida o buffer a cada frame. Proposta para o Hestia:

```
tile = 8 m × 8 m (grade alinhada ao mundo, persistente)
por tile:
  count     = round(density × area)            // density de máscara/região (0..1)
  seeds     = RNG determinístico(Hash(tile.xy)) // estável entre frames
  por seed:
    xz      = tile.origin + Halton/Jitter(seed) × tile.size
    y       = sampleHeight(terrain, xz)        // altura da malha
    slope   = |N·Y|
    se slope > slopeMax ou grassMask(xz) = 0 → descarta
    scale   = mix(h_min, h_max, rng)  × material.grassHeight
    rot     = rng × 2π
    model   = regra (altura/inclinação) da camada
```

- **Compute** `vegetation_scatter.wgsl` grava `{pos.xyz, rot, scale, modelId}` em storage buffer; um
  `indirect` por modelo com prefix sum (mesma ideia de `GrassOffsetCalculation.glsl:142-158`).
- **Cache**: só re-gerar tiles que mudaram (câmera movendo → *ring* de tiles ao redor do frustum). Isso substitui
  `r_grassSkipPositionUpdate` por algo estruturalmente melhor.
- **Desenho** (`vegetation.wgsl`): card com 2 variantes no atlas, alpha test com **blue noise** (amostrado por
  pixel e reutilizado no sombreamento, para não perder a coerência), vento no vertex shader no modelo de §8.3,
  normal misturada com a do terreno e "para cima" a partir de 10 m (como `GrassDraw.glsl:3570-3571`).
- **LOD**: 3 níveis — card completo, card com atlas simplificado (`*Simpl_Normal`), e **billboard de terreno**
  (uma textura de grama pintada no próprio terreno) a partir de ~40 m. Sem esse 3º nível, o alvo de 400 k
  instâncias não fecha em 30 fps.
- **Orçamentos propostos**: 150 k instâncias visíveis no preview, 400 k no still; ~8 triângulos por card;
  ≤ 40 MB de VRAM para buffers; 1 compute + 1 draw por modelo.

### 8.3 Vento (original, sem copiar constantes)

```
sway(p, t, dir, strength, hFrac):
   n1 = noise2(p.xz × 0.047 + t·0.35)        // ~21 m de período
   n2 = noise2(p.xz × 1.25  + t·1.10)        // ~0,8 m
   a  = strength · hFrac² · (0.8·n1 + 0.2·n2)
   return p + dir·a + up·(-0.35·a)
```
O `hFrac²` (em vez de linear) evita que a base do card se desloque — é o que o Enscape obtém com a reconstrução
`normalize(p−base)·|p−base|` (`Vegetation.glsl:49-50`). Vento determinístico por `(tileSeed, t)` para o still.

### 8.4 Água

Duas camadas de implementação, para caber em v1 e evoluir:

**v1 (`water_forward.wgsl`)** — 1 passe, sem ler a cena:

```
N  = normalize(mix(N0, N0 + a1·T1(uv·s1) + a2·T2(uv·s2 + off), strength))
F  = FresnelSchlick(F0 = 0.02, V·N)
L  = F·skyCube(reflect(-V,N))·skyScale + sunSpec + absorb(depth)·deepColor
```
com `absorb(d) = exp(-σ·d)` e `σ` = cor de absorção do material (o Enscape faz o mesmo, `WaterCommon.glsl:19`).
Sombras: reusa o shadow map do pipeline; não escreve profundidade em SSR.

**v2 (`water_composite.wgsl`)** — lê `sceneColor` + `sceneDepth` (já existentes no `render-post`):

1. `thickness = (z_water − z_bottom)/|dir.z|`;
2. UV refratado com `ior`, jitter e clamp de borda em Y (§2.5);
3. 3 fetch cromáticos (5 % de abertura) — **parâmetro**, não constante;
4. absorção `exp(-(d + thickness/max(0.4,|sun.y|))·σ)`;
5. caustics **nossas**: derivar de uma textura de caustics autoral **ou** de uma soma de senoides
   (`sin(k·x+t)`) — nunca copiar a textura do Enscape; atenuação `exp2(-k·d)`;
6. composição `mix(cena·T·caustics + inscatter, reflexo, F)`.

Features a anunciar no contrato: `water.refraction = false` na v1 e no web (scene-color read é caro no WebGPU
com MSAA), `water.caustics = false` sem fundo.

### 8.5 Contexto

- **v2**: `horizon` como panorama equirect próprio (UV cilíndrico, sem o `+0,455` mágico — usar a linha do
  horizonte da câmera), **auto-iluminado modulado pelo sol**, exatamente como `HorizonPlate.glsl:9-13`, mas com
  a cor média vinda de uma redução de mip feita na importação (não `texelFetch(0,0)`).
- Prédios de contexto: geometria comum, sem shader novo; apenas um `kind: "context"` no contrato e uma regra de
  sombra (**não** projetar sombra no terreno do projeto na v2 inicial, para evitar popping).

---

## 9. Confiança e lacunas

| # | Lacuna | Impacto | Como fechar |
|---|---|---|---|
| L1 | **Topologia dos cards de grama** (glTF não extraído; `payload.zip` truncado) | calibra o orçamento de triângulos/pixel | extrair `GrassMesh/*.gltf` do pacote |
| L2 | **Valores de `GrassHeightRangesBuffer`** (`vec2[5]`, metros) | define altura real das 5 gramas | ler do binário na CPU (fora do escopo "só shader") |
| L3 | `params.EX_9192403791827672416` (normalização da densidade) | escala absoluta da densidade | idem |
| L4 | **Defaults do material de água** (`waterColor`, `causticsIntensity`) | aparência inicial da água | UI/`ENS_material` de exemplo |
| L5 | `waveHeight`/`waveScale`/`indexOfRefraction` do schema **não aparecem** no shader | 3 parâmetros "órfãos" | procurar em `WaterRendererBase` no binário |
| L6 | Se a grama **projeta sombra** | fidelidade de sombra em campo aberto | não há caminho `GRASS` em `ShadowMapShader.glsl` (busca por `GRASS` retorna só `GRASS_METALLIC_FACTOR` e as funções de vento) → **[I]** "não projeta" |
| L7 | Consumidor real dos 3 shaders de heightmap | §3.2 é **[I]** | xrefs no binário |
| L8 | Dimensão/formato de `waterNormal.png`, `waterCaustics.ktx2`, `PrairieDistanceMask.ktx2` | memória e qualidade | abrir os arquivos do pacote |
| L9 | Pareamento nome↔descrição de CVars na faixa 253105-253174 | §5.4 é parcialmente **[I]** | dump ordenado por offset da tabela de CVars |
| L10 | Se `GrassPosition` roda por frame ou por tile (cache) | custo real | `r_grassSkipPositionUpdate` sugere cache **[I]** |
| L11 | **Escala em metros do raster de grama**: `tileSize` (float) e `tileOrigin` (ivec2) vêm da CPU. A hipótese "45 texels/m" é inferência a partir de `UNITS_PER_METER` | densidade real (tufos/m²) e alcance | ler `GrassPositionParams` na CPU/captura |
| L12 | Se o raster de grama é a vista da câmera ou uma projeção ortográfica top-down | interpretação do "espaço de tela" | uma captura de `GRASS_DEBUG_VIZ = 0..6` resolveria |

Itens **sem** lacuna (alto valor já fechado): pipeline dos 4 passes, empacotamento 4/4 bits do material,
fórmula de densidade, LOD de 2 níveis, vento (duas variantes), modelo completo da água (normais, reflexo,
refração, absorção, caustics), constantes de água, lista de assets e o fato de não existir shader de terreno.

---

## 10. O que NÃO copiar

1. **Os modelos de grama** (`GrassMesh/*.gltf`, `Kentucky_Bluegrass_*`, `Indiangrass_*`, `TendedGrass*`,
   `Trifolium_*`). São assets autorais. O Hestia precisa de cards próprios (ou procedurais) com atlas próprio.
2. **Os atlas de grama/água** (`grass.png`, `grassNormal.ktx2`, `*_Nrm_rgba_2k.*`, `OxeyeDaisy_*`,
   `waterNormal.png`, `waterCaustics.ktx2`, `PrairieDistanceMask.ktx2`, `carpet.ktx2`). Nem redistribuir, nem
   "recriar por engenharia reversa" a partir do conteúdo dos pixels.
3. **As 8 placas de horizonte** (`Data/Horizons/*.ktx2`). O Hestia deve gerar/produzir o seu próprio panorama
   (céu procedural ou asset licenciado).
4. **A tabela 8×8 de grama aparada** (`GrassPosition.glsl:3284`) — é um padrão autoral de "listras de corte".
   Nossa versão: padrão derivado de ruído periódico próprio.
5. **As constantes de "feel"** que são assinatura visual: `FLOWER_HEIGHT_FACTOR = 1,75`, o ganho `1,1×` do
   albedo, o `mix(0,3; 0,2; …)` da translucidez de grama, o `−0,6` do HG da água, o `1/7,6` das caustics e a
   abertura cromática de 5 %. São números a **calibrar com o benchmark do Hestia**
   (`BENCHMARK.md`), não a herdar.
6. **O esquema de *instancing* sobre o raster da câmera** (§1.2). Funciona, mas acopla densidade ao enquadramento e
   invalida buffers por frame; a proposta da §8.2 é estruturalmente diferente de propósito.
7. **Nomes/estruturas internas** (`GrassDrawParams`, `GrassHeightRangesBuffer`, bit-packing 20/1/3/8). Servem de
   mapa mental, não de contrato — o packing do Hestia deve ser decidido pela ergonomia do WGSL.
8. **A textura `periodicPerlinNoise.png`** e o `NoiseTexture` usado no vento: usar ruído gerado por nós
   (hash/blue noise próprios) para garantir determinismo entre desktop e web.

---

### Referências cruzadas

- Atmosfera/céu/nuvens/névoa: `SPEC-ATMOSFERA-V2.md` (§1.5 cobre `Fog*`; o `HorizonPlate` só aparece aqui por
  completar o "contexto").
- Pipeline de cena, alpha pass, captura: `SPEC-CENA-E-CAPTURA.md`.
- Materiais PBR (água e folhagem como materiais): `SPEC-MATERIAIS-PBR.md`.
- GI/RT/sombras (reflexo especular traçado usado pela água, sombra do terreno): `SPEC-GI-RT-SOMBRAS.md`.
- Lista completa de shaders e assets: `INVENTARIO.md` §2.2/§2.3.
- Codec dos shaders decodificados: `SHADER-CODEC.md`.
- Contrato de cena do Hestia (terreno, quality, limites): `../CONTRATO-CENA.md` §3.8, §6, §7.1.
