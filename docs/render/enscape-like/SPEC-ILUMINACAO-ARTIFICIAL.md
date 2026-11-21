# F0.21 — Iluminação artificial, area lights e emissivos (Enscape 4.21.0.1088)

**Task:** F0.21 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Objetivo:** mapear a iluminação artificial do Enscape (tipos, unidades, area lights/LTC, IES, emissivos,
culling/tiled, sombras locais) para reimplementação **original** em Rust/WGSL no Hestia.
**Escopo:** análise estática dos shaders (`Light*.glsl`, `LightsTiled*`, `AreaLightIntegration*`,
`EmissiveDrawIndirect`, `ShadowMap*`, `DrawLightMap`) e das CVars `r_light*`/`r_tiled*`/`r_areaLight*` em
`renderer.strings.txt`. Nenhum código de produção foi criado ou alterado. Nenhum shader é copiado.
**Método:** mesma decodificação da F0.9 (`SHADER-CODEC.md` §4.4), artefatos em `/tmp/opencode/f09/all/`.
Sem Ghidra. Sem decompilação do C++.

> **Convenção de evidência.** `Arquivo.glsl:linha` é a linha **física** do dump decodificado em
> `/tmp/opencode/f09/all/` (o mesmo critério de `SHADER-CODEC.md` e das specs F0.10–F0.20). `Light.glsl` contém
> **quatro blocos** de variantes compiladas do mesmo `#include` (`AREA_LIGHT_MODE` 0, 1 e 2 + o `main` de vértice e
> de fragmento), então a mesma função aparece em faixas diferentes; citamos sempre o **bloco canônico** e, quando
> útil, a segunda ocorrência. `renderer.strings.txt:linha` cita o arquivo de strings; como o *pool* de strings não
> preserva a ordem de registro, a descrição só é reproduzida quando o pareamento nome↔descrição é inequívoco pelo
> texto (ver a mesma ressalva em `SPEC-GI-RT-SOMBRAS.md` §5).
> Confiança: **[C]** confirmado no shader/string · **[I]** inferido por uso/contexto · **[?]** desconhecido.

---

## Resumo executivo

1. **São sete emissores, não três.** Os três tipos de objeto do Enscape são *point* (`LT_POINT`), *spot*
   (`LT_SPOT`) e *hemisférica* (`LT_HEMI`) — `LightsTiledCommon.glsl:303–305`, `renderer.strings.txt:252851–252854`
   (`1 = pointlights, 2 = spotlights, 3 = hemilights`). A eles se somam **quatro formas de área** num único campo
   de 32 bits: linha, retângulo, disco e esfera (`POINT/LINE/RECT/DISC_LIGHT_MASK` em `Light.glsl:4020–4024`;
   `AREA_LIGHT_TYPE_RECT/LINE/DISC/SPHERE` em `Light.glsl:3146–3149`). A **esfera é um point light com
   `dims.x > 0`**, não um tipo próprio (`Light.glsl:4189–4196`).
2. **Cada luz ocupa 32 B de buffer + 16 B de posição/raio** = 48 B/luz, com a intensidade e o raio comprimidos em
   **dois half floats** (`unpackHalf2x16`, `Light.glsl:1034`) e a cor em **RGBA8** (`Light.glsl:4840`) — o alfa da
   cor é o **índice do perfil IES** (255 = sem IES), `Light.glsl:4841`. É a maior limitação de fidelidade do
   sistema: cor de 8 bits e intensidade de 11 bits de mantissa.
3. **A atenuação de pontuais é fisicamente correta (1/d²) com janela de raio** `(1 − (d/R)⁴)²`
   (`Light.glsl:4046–4054` + `Light.glsl:3847–3853`), mas **não há atenuação 1/d² para área**: a radiância é
   `P/(medida)` — `1/(4π·w·h)` para retângulo (`Light.glsl:4139`), `1/(4π·L)` para linha (`Light.glsl:4104–4109`),
   `1/(π·r²)` para disco (`Light.glsl:4174`) e `1/(4π·r²)` para esfera (`Light.glsl:4078`).
4. **O raio de influência não é um parâmetro do usuário — é derivado.** `r_lightMaxRange` limita
   (`renderer.strings.txt:253561`), `r_lightRadiusAdjustment`/`r_initialLightRadiusAdjustment` reescalam
   (`:253563`, `:253565`) e uma família de `r_lightRaycast*` (`:253567–253581`) **dispara raios contra a cena**
   para descobrir até onde a luz deve alcançar — com debug de linhas, percentil, raios secundários e fator de
   atenuação para esconder a borda do raio. É um sistema anti-leak, não um "range" de UI.
5. **Area lights têm três modos** selecionáveis por `r_areaLightShading` (`renderer.strings.txt:253686`):
   `0` = ponto mais próximo, `1` = **LTC (padrão)**, `2` = referência estocástica com **32 amostras**
   (`Light.glsl:4073–4080`, `AreaLightIntegration.glsl:139`). Os defines `AREA_LIGHT_MODE` 0/1/2 atravessam todos
   os caminhos (tiled, proxy e lightmap).
6. **O LTC é o de Heitz et al., com duas tabelas DDS 64×64** — `Enscape/Common/ltc_mat64.dds` e `ltc_amp64.dds`
   (`renderer.strings.txt:242801–242802`; variantes `_fp16` em `INVENTARIO.md:226`). Coordenada
   `(roughness, sqrt(1−NdotV))` com meio texel de margem, matriz `M` de 4 canais reconstruída como
   `[[m0,0,m2],[0,1,0],[m1,0,m3]]` e **amplitude de 4 canais** (x=especular, y=Fresnel, z=difuso, w=termo de
   borda) — `AreaLightIntegrationLtc.glsl:24–33`, `:41–58`.
7. **A variante LTC compilada é a "esférica"**, não a do polígono exato: `#define LTC_USE_SPHERIC_APPROX 1`
   (`AreaLightIntegrationLtc.glsl:4`) soma **três vetores de forma** com uma **aproximação racional** do termo de
   borda `acos(x)/sin(x)` (coeficientes 0.8543985, 0.4965115, 0.0145206, 3.4175940, 4.1616724 em
   `AreaLightIntegrationLtc.glsl:92–99`). O caminho do polígono com corte por `z>0` (16 casos) **está morto**
   (`#if LTC_USE_SPHERIC_APPROX == 0`, `:118`).
8. **IES é LM-63 completo** (parser com `Number of Vertical/Horizontal Angles`, `Lumen per Lamp`,
   `Candela Multiplier`, `Ballast Factor`, `Photometric type`, `Unit type`, `Number of lamps`, `Input watts`,
   `Candela Value` — `renderer.strings.txt:251849–251870`) e a avaliação é **uma textura 2D array em coordenadas
   lat-long no frame local da luz, com o eixo X do proxy como eixo polar**
   (`Light.glsl:4327–4336`): `uv = ((atan(z,−y)/π + 1)/2, asin(x)/π + 1/2)`, índice = 8 bits do alfa da cor.
   Não há nenhum `.ies` no manifesto — os perfis vêm do CAD (`INVENTARIO.md:245`).
9. **O spot é um `cos` de meio-ângulo em 8 bits** (`unpackUnorm4x8(dims).z`, `Light.glsl:4722`) com
   `HALF_ANGLE_PADDING = 0.009` (`Light.glsl:4560`) e queda `smoothstep(saturate(1.5·t))` — que **cria um cone
   interno implícito em 2/3 do caminho** (`Light.glsl:4799–4801`). A hemisférica usa a mesma forma com
   normalização `(2cos − cosOuter)/(1 − cosOuter)` (`Light.glsl:4793`).
10. **Sombras locais usam dois formatos de textura**: `samplerCubeArrayShadow` para point/hemisférica e
    `sampler2DArrayShadow` para spot (`Light.glsl:4563–4578`). O filtro é de **4 taps Poisson**
    (`Light.glsl:4646`, `PoissonDisk4` em `:1552–1557`), raio `0.01·d` (point/hemi) ou `0.007·d` (spot)
    (`:4590–4595`), com `saturate(shadow·(3−2·N·L))` por tap (`:4724–4727`) — um reforço de sombra em grazing.
    **Duas hemisféricas compartilham um layer de cube array**, espelhadas por `id & 1` (`:4627–4630`,
    `ShadowMapDebug.glsl:744`).
11. **Tiled shading é um cluster 3D**: `TILE_SIZE 64` px (`LightsTiledShading.glsl:4794`),
    **`DEPTH_SLICES 32`** com distribuição `log2(1+t)` (`LightsTiledCommon.glsl:648–656`), até **`MAX_LIGHTS 256`**
    por tile em `shared` (`:4790`, `LightsTiledShading.glsl:5500–5506`), `local_size 16×16` (`:5455`) e **quatro
    listas separadas por forma** (`LightCountPoint/Line/Rect/Disc`), despachadas **uma por forma**
    (`EMIT_SHAPE`), com **overflow em lotes de 256** (`LightsTiledShading.glsl:5757–5764`).
12. **O culling não é teste de esfera: é rasterização dos proxies.** Um passe desenha cada proxy e emite, por
    fragmento, uma **máscara de 32 bits de slices de profundidade** + bbox de tela
    (`LightsRasterizeToTiles.glsl:1790–1810`), gravando `uint8` por (tile, luz) com
    `GEO_OVERLAP_VISIBILITY 128` vs `NO_OVERLAP_VISIBILITY 1` (`:1905–1909`, `LightsTiledCommon.glsl:308–309`).
    Quem está atrás da geometria do tile é descartado no mesmo passe (`GeometryBitmaskPerTile`,
    `LightsRasterizeToTiles.glsl:1898`). Perto da câmera o proxy é **escalado até `r_tiledLightCullingMaxScale`**
    para não perder a luz que contém o observador (`LightCullCamIntersections.glsl:1461–1492`).
13. **Emissivo entra por quatro portas**: (a) luz triangular no ReSTIR (`r_restirEmissives`,
    `renderer.strings.txt:253556`; `ReSTIRLightCommon.inl:44–57`, com o discriminante `0xFFFF` no high word do
    campo empacotado); (b) radiância adicionada no path tracing com correção
    `L_e·(1 − metal·(1−rough)^k)` (`PathTrace.glsl:18232–18237`, `MULTIBOUNCE_EMISSIVE_CORRECTION` default `0.0`);
    (c) `EmissiveMask` para **MIS** no GI, evitando contar duas vezes (`EmissiveDrawIndirect.glsl:3460–3462`,
    `Gi.glsl:6288–6298`); (d) "glow" de tela (`r_emissive`, `renderer.strings.txt:253068`).
14. **O "Light View" é uma visualização false-color de iluminância/luminância**, com legenda e exposição forçada
    (`LightViewLegend.glsl:708–716`, `ToneMapping.glsl:1139–1144`), e o preset default do Enscape fixa a faixa em
    **500 lx … 90 000 lx** (`settings-u16.txt:354–359` → `r_lightViewScaleMin/Max`, `:253052/:253054`). Isso é a
    melhor âncora de unidade do sistema: o buffer de luz é **lux**.

---

## 1. Tipos e parâmetros

### 1.1 Os sete emissores

Todos os caminhos (proxy geometry, tiled compute, lightmap) compartilham uma única função de shading por luz,
`EX_10158728270672020047` (`Light.glsl:4677`), que despacha por tipo em `EX_14417967074279683982`
(`Light.glsl:4285`).

| # | Emissor | Discriminante | Proxy | Campos próprios | Radiância / atenuação | Sombra | Debug |
|---|---|---|---|---|---|---|---|
| 1 | **Point** | `POINT_LIGHT_MASK 0x01000000` (`Light.glsl:4021`) e `dims.x == 0` (`:4189`) | esfera unitária | I, R, cor | `I·N·L/d² · W(d)` | cube array 6 faces | `r_drawLightVolumes=1` `:252852` |
| 2 | **Sphere (área)** | mesmo `0x01000000` e `dims.x > 0` (`:4189–4196`) | esfera de raio r | + r | `P/(4πr²) · ∫` (`:4078`) | cube array | idem |
| 3 | **Spot** | coluna 0 do proxy é o eixo; `#ifdef SPOTLIGHT` (`Light.glsl:4559`) | cone | I, R, cos(out), cor, IES | `I·N·L/d² · W · cone` | 2D array 1 layer | `=2` |
| 4 | **Hemisférica** | `#ifdef HEMILIGHT` (`:4559`) | hemisfério | I, R, ângulo, cor, IES | `I·N·L/d² · W · cone(2cos)` | cube array, **2 luzes/layer** | `=3` |
| 5 | **Line** | `LINE_LIGHT_MASK 0x02000000` (`:4022`) | cilindro | `dims = (L/1.5, r/1.5)` | `P/(4πL) · ∫` (`:4104–4109`) | 2D array | — |
| 6 | **Rect** | `RECT_LIGHT_MASK 0x03000000` (`:4023`) | caixa | `dims = (w/1.5, h/1.5)` | `P/(4π·w·h)` (`:4139`) | 2D array | — |
| 7 | **Disc** | `DISC_LIGHT_MASK 0x04000000` (`:4024`) | cilindro | `dims.x = r/1.5` | `P/(π·r²)` (`:4174`) | 2D array | — |

Notas:

- **[C] Os limites de forma são duros.** `MAX_AREA_LIGHT_SIZE 1.5` (`Light.glsl:4025`, `LightLib.glsl:2130`) é o
  fator de `unpackUnorm4x8(dims).xy` (`Light.glsl:4060–4062`), e os eixos do proxy são **normalizados** no vertex
  shader (`Light.glsl:1052–1054`). Logo: **retângulo máximo 3 m × 3 m**, disco de raio 1,5 m, linha de 3 m.
  Acima disso não há codificação — é um teto de projeto, não uma escolha estética.
- **[C] O discriminante `mirror`** é o bit 31 do mesmo campo (`LIGHT_MIRROR_BIT 0x80000000`, `Light.glsl:4024`).
  Ele **não** é um tipo: em superfícies lisas (`roughness < MIRROR_ROUGHNESS_THRESHOLD = 0.25`, `Light.glsl:189`,
  `:1179–1182`) só luzes com esse bit contribuem especular — as demais têm o especular zerado
  (`LightsTiledShading.glsl:5682–5685`). Em outras palavras: luzes "de preenchimento" não aparecem em espelhos.
- **[C] Os três tipos "clássicos" têm nomes de classe serializados** (`PointLight`, `SpotLight`,
  `HemisphericalLight`, com cereal) — `INVENTARIO.md:358`, `:365`.
- **[C] O "shaped emitter"** (`shaped_emitter_{}`, `rectangle`) é o caminho de exportação das formas de área
  (`renderer.strings.txt:251422`, `:251427`), e o diagnóstico `Light shapes should contain a light:`
  (`:248578`) confirma que a forma é *derivada do mesh* do objeto de luz, não escolhida num enum.

### 1.2 O registro por luz (32 B + 16 B)

**[C]** O struct empacotado é o mesmo em todos os passes
(`LightsTiledShadingCommon_Interface.glsl:54–62`, idêntico em `LightsTiledShading.glsl:4768–4776`):

```glsl
struct Light {          // 32 B, 8 × uint
  uvec3 basis;          // 3 eixos do proxy, cada um octaédrico em 16 bits (2×snorm16)
  uint  colorIes;       // RGBA8: rgb = cor, a = índice IES (255 = sem IES)
  uint  dimsTypeAngle;  // RGBA8: x,y = meia-extensão/1.5 · z = cos(meio-ângulo) · w = tipo|mirror
  uint  intensityRadius;// half2: x = intensidade, y = raio
  uint  shadowXyToPos;  // half2: só spot (escala da projeção de sombra)
  uint  shadowMapId;    // uint16 (0xFFFF = NO_SHADOWMAP)
};
```

mais um `vec4` em buffer `std140` `PositionRadius` com `xyz = posição` e `w = raio`
(`LightsTiledShading.glsl:5484–5487`, `:5531`, decodificado em `DrawLightMap.glsl:10349–10350`).
Total **[C]** 48 B/luz. O vertex shader dos proxies mostra o mesmo packing pelos atributos
`uvec3 lightData` + `uint shadowmapIndex` + `vec2 shadowXyToPosIn` (`Light.glsl:1031–1038`), com
`intensityRadiusSqr = unpackHalf2x16(lightData.y)` e `dimensionsTypeAngle = lightData.z` (`:1055–1056`).

Consequências de precisão **[C]**:

| Campo | Bits | Efeito prático |
|---|---|---|
| cor | 8×3 | ~1/255 por canal; um branco quente "255,214,170" é o teto de fidelidade |
| intensidade | half (11 bits de mantissa) | acima de ~2048 cd o passo é de 2 cd; acima de 65 504 = inf |
| raio | half | idem; raio máximo representável 65 504 m |
| `cos(meio-ângulo)` | 8 bits | passo de ~0,004 em cos; perto de 90° isso é **~1,5°** de erro no cone |
| meia-extensão | 8 bits × 1,5 m | passo de 5,9 mm |
| IES | 8 bits | 255 perfis simultâneos, 255 = "nenhum" |
| eixos | 3 × 16 bits octaédricos | erro angular ~0,02° |

### 1.3 Unidades e intensidade

- **[C]** Para pontuais a atenuação é **1/d²** (`Light.glsl:4091–4094`: `invDist2 = 1/max(0.001, d²)`,
  `E = max(0,N·L)·invDist2`), o BRDF difuso é `albedo·(1−metal)/π` (o `M_1_PI` é aplicado no fim,
  `Light.glsl:4759`) e o resultado final é `(albedo(1−m)·difuso + especular)·1/π·cor·I·W·sombra`. Isso é
  Lambert com **I em candela** (cd) — consistente com os nomes `Lumen per Lamp`/`Candela Multiplier` do parser
  IES (`renderer.strings.txt:251851–251852`) e com a faixa de "Light View" em lux.
- **[I]** Para área, a normalização é `P/(medida)`, com `P` a *mesma* grandeza `intensity` empacotada em half.
  Se `P` fosse fluxo (lm) e a superfície Lambertiana de uma face, a radiância correta seria `P/(π·A)`; o código
  usa `1/(4π·A)` (retângulo), ou seja **um fator 4 abaixo** — não conseguimos determinar se o `∫` do LTC já
  carrega esse 4 ou se Enscape simplesmente define `intensity` como "potência esférica equivalente". **Marcado
  como lacuna L2**; a implementação do Hestia deve fixar a convenção (ver §8.1).
- **[C]** `r_lightBrightness` multiplica a cor **de todas as luzes** no shader
  (`Light.glsl:4840`: `cor = unpackUnorm4x8(colorIes).rgb · intensityRadius.x · params.brightness`;
  `LightsTiledShading.glsl:5523` faz o mesmo no caminho tiled). Descrição: *"Global light brightness level"*
  (`renderer.strings.txt:253587`). O preset default usa `LightBrightness: 100` → ÷100 → 1,0
  (`settings-u16.txt:438–439`; fator já fixado em `SPEC-QUALIDADE-PRESETS.md:308`).
- **[C]** Não há temperatura de cor por luz no shader: a cor é RGB8 e o único `r_*` de temperatura é
  `r_postColorTemperature` (`renderer.strings.txt:253095`), de pós-processamento. Temperatura por luz é
  conversão de UI/CAD → RGB.
- **[C]** `r_forceShadowLights` — *"Sets all Pointlights to shadowcasters by default"*
  (`renderer.strings.txt:252935–252936`): point lights **não** têm sombra por padrão.

### 1.4 Raio de influência derivado (o "range" que o usuário não digita)

| CVar | Linha | Descrição | Conf. |
|---|---|---|---|
| `r_lightMaxRange` | `:253561` | *"Sets the maximal range for light sources in meters/scene units. The maximum radius is approached according to the RADIUS_FACTOR parameter."* | **[C]** |
| `r_lightRadiusAdjustment` | `:253563` | *"Automatic adjustment of light radii to fit scene physics."* | **[C]** |
| `r_initialLightRadiusAdjustment` | `:253565` | *"Rescale light radii to match light intensity during loading."* | **[C]** |
| `r_lightRadiusIsHeight` | `:253559` | *"Use the height of the light as radius. This is used to create a reference to compare lighting area of effect algorithms against."* | **[C]** |
| `r_lightRaycastMin` | `:253567` | *"The minimum number of rays to cast for light radius evaluation."* | **[C]** |
| `r_lightRaycastPercentile` | `:253569` | *"The percentage of rays to consider for depth calculation of lights."* | **[C]** |
| `r_lightRaycastNeighborhood` | `:253571` | *"Also include radius adjustments of lights in vincinity after raycast."* | **[C]** |
| `r_lightRaycastSecondary` | `:253573` | *"The threshold below which biased secondary rays will be traced."* | **[C]** |
| `r_lightRaycastForceRecalculation` | `:253575` | *"Forces recalculation of the light radius adjustment even for serialized content (use for light tests)."* | **[C]** |
| `r_lightRaycastDebug` | `:253577` | *"Draws debug lines for the light mesh adaption rays"* | **[C]** |
| `r_lightRaycastStartOffset` | `:253579` | *"The start offset to avoid light fixtures"* | **[C]** |
| `r_lightRaycastAttenuationFactor` | `:253581` | *"The light source attenuation factor to hide the radius boundary"* | **[C]** |

**[I]** O modelo é: no carregamento, `R ← f(intensidade)` (reescala); depois, um conjunto de raios a partir da
luz (com offset para não bater na própria luminária) mede a *distância livre* até a geometria, e um percentil
dessas distâncias vira o raio — **inclusive propagado para luzes vizinhas** (`…Neighborhood`). O resultado é
serializado (daí `…ForceRecalculation`). Não há shader para isso: os raios são CPU (nenhum `.glsl` de
"lightRaycast" no pacote). **[?]** o número de raios, o percentil default e a função `f` exata.

O uso no shader é só o raio final: `W(d) = (1 − (d²/R²)²)²` = `(1 − (d/R)⁴)²`
(`Light.glsl:3847–3853`, aplicado em `Light.glsl:4803` e em `LightsTiledShading.glsl:5608`) e o corte duro
`d² > R² → fora` (`Light.glsl:4715–4718`).

### 1.5 Falloff de cone

**[C]** `cos(meio-ângulo)` vem de `unpackUnorm4x8(dimsTypeAngle).z` + `HALF_ANGLE_PADDING`
(`Light.glsl:4722`; padding `0.009` para spot em `:4560`, `0.0` para os demais em `:4563`). A queda é:

```glsl
// spot, Light.glsl:4799-4801
t = max(0, (dot(axis, -L) - cosOuter) / (1 - cosOuter));
t = min(1, 1.5 * t);          // satura antes do eixo -> cone interno implícito
cone = smoothstep(t);          // t*t*(3-2t), Light.glsl:248-251
```

- **[C]** O fator `1.5` faz `t = 1` quando `cos = cosOuter + (1−cosOuter)/1.5`, isto é, o "cone interno" fica a
  **2/3 do caminho angular** entre a borda e o eixo. Não é configurável.
- **[C]** Não há `innerConeAngle`/`penumbra` separado. O glTF importa `innerConeAngle`/`outerConeAngle`
  (`renderer.strings.txt:251385–251386`) mas o shader só consome **um** ângulo.
- **[C]** Hemisférica: `smoothstep(saturate((2·cos − cosOuter)/(1 − cosOuter)))` (`Light.glsl:4793`), e o valor
  só é aplicado quando a luz **não** tem IES nem é a variante point (`:4793`: `!isPoint || hasIes ? 1.0 : …`) —
  ou seja, IES **substitui** a queda de cone.

### 1.6 Compatibilidade: o caminho não-tiled

**[C]** `r_tiledLightShading` — *"Use tiled shading for artificial lighting"* (`renderer.strings.txt:253637`).
Quando desligado, o Enscape desenha os **proxies de luz** como geometria aditiva: o `main` de `Light.glsl`
(linhas `4837–4905`) roda por fragmento do proxy, usa `early_fragment_tests`, escreve `vec4(luz,1)` num alvo
`rgba16f` (`Light.glsl:4835`, `LightsTiledShading.glsl:5464`) e o `PositionRadius`/`radius` faz o recorte.
Os mesmos dois caminhos existem para lightmap (`DrawLightMap.glsl:10493`) e para ReSTIR.

### 1.7 Presets e orçamento observáveis (não são os do Hestia)

| Item | Valor no Enscape | Âncora | Conf. |
|---|---|---|---|
| `LightBrightness` (UI) | 100 → 1,0 | `settings-u16.txt:438–439` | **[C]** |
| `LightViewAuto` | `true` | `settings-u16.txt:351–353` | **[C]** |
| `LightViewMinimum` | **500** | `settings-u16.txt:354–356` | **[C]** |
| `LightViewMaximum` | **90 000** | `settings-u16.txt:357–359` | **[C]** |
| `r_tiledShadingTileSize` | deve ser **múltiplo de 32** | `renderer.strings.txt:246296` | **[C]** |
| tile default | 64 px | `LightsTiledShading.glsl:4794` | **[C]** |
| slices de profundidade | 32 | `LightsTiledCommon.glsl:317–319` | **[C]** |
| luzes por tile | 256 (com overflow em lotes) | `LightsTiledShading.glsl:4790`, `:5757` | **[C]** |
| resolução de sombra projetada | `r_shadowMapResProj` | `renderer.strings.txt:252937–252938` (valor **[?]**) | **[C]/[?]** |
| nº de shadow maps | 3 CVars (`max`, `min`, `baseline`) | `:253136`, `:253138`, `:253086` (valores **[?]**) | **[C]/[?]** |

---

## 2. Area lights / LTC

### 2.1 Três modos, um define

`r_areaLightShading` — *"(0) nearest point, (1) linearly transformed cosines (for selected emit shapes, nearest
point otherwise), (2) stochastic reference"* (`renderer.strings.txt:253686`). O modo vira `AREA_LIGHT_MODE`
(`Light.glsl:3142–3144`; as três variantes estão compiladas no mesmo dump, `:1284`, `:2112`, `:3143`).

| Modo | O que roda | Onde | Custo/luz/pixel |
|---|---|---|---|
| 0 nearest point | analítico por forma + `0.08` empírico | `Light.glsl:4064–4283` (sphere `:4064`, rect `:4127`, disc `:4161`, line `:4217`) | ~30 ALU |
| **1 LTC** (default) | 2–3 `texture()` + forma vetorial | `AreaLightIntegrationLtc.glsl:1–430` | 2–3 fetches + ~60 ALU |
| 2 estocástico | **32 amostras** + BRDF IS | `AreaLightIntegration.glsl:123–232` | 32 × (amostra + shadow + BRDF) |

### 2.2 Modo 0 — aproximações analíticas

- **Esfera** (`Light.glsl:4064`): `r = dims.x`, `invR² = 1/max(0.001,r²)`, `cosMax = sqrt(saturate(r²/d²))`;
  se `N·L < cosMax` usa a forma fechada com `acos`/`atan` (o "cone esférico"):
  `difuso = (cosMax²·(N·L·acos(y) − x·z) + atan(z/x)) / (π·r²)` (`:4070–4076`), senão cai para
  `invR²·N·L` (`:4096`). Normalização final `1/(4π·r²)` (`:4078`).
- **Retângulo** (`:4127`): um "ponto mais próximo" é usado só para escolher `L` (`:3980`), e a irradiância vem
  de uma integral de ângulo sólido por **5 direções** (4 vértices + centro),
  `E = Ω · 0.2 · Σ saturate(N·(vᵢ−p))` (`Light.glsl:3857–3866`) — normaliza por `1/(4π·w·h)` (`:4139`).
- **Linha** (`:4217`): forma fechada de cápsula (`:3944–3974`) + `1/(4π·L)` (`:4104–4109`).
- **Disco** (`:4161`): clamp de horizonte `saturate(L·(−N))` com `d²/(r²)+1` no denominador
  (`:3994–4013`) + `1/(π·r²)` (`:4174`).
- **[C]** O `0.08` em `Light.glsl:3982` (rect) e `:4013` (line) é uma constante empírica de calibração
  (não física) — um bom indício de que o modo 0 é "arte", não referência.

### 2.3 Modo 1 — LTC

**Tabelas.** `layout(binding) uniform sampler2D LtcMat; sampler2D LtcAmp` (`AreaLightIntegrationLtc.glsl:54–55`),
carregadas de `Enscape/Common/ltc_mat64.dds` e `ltc_amp64.dds` (`renderer.strings.txt:242801–242802`).
`N = 64.0`; `scale = (N−1)/N`; `bias = 0.5/N` (`AreaLightIntegrationLtc.glsl:56–58`) — meio texel, para que o
filtro bilinear não puxe a borda. Em iOS a amplitude é multiplicada por 10 (`:59–63`).

**Coordenada.** `uv = (roughness, sqrt(1 − saturate(N·V))) · scale + bias`
(`AreaLightIntegrationLtc.glsl:66–71`). Consequência **[I]**: a tabela é indexada por **rugosidade perceptual**
(não α) e por **N·V**, não por ângulo.

**Matriz.** `M = mat3(vec3(t.x,0,t.y), vec3(0,1,0), vec3(t.z,0,t.w))` (`:72–77`) — 4 canais, com o eixo
tangente fixo em 1. É a parametrização de Heitz et al. (2016).

**Amplitude de 4 canais** (`AreaLightIntegrationLtc.glsl:83–93`):

| Canal | Uso |
|---|---|
| `x` | multiplica a integral especular (amplitude) |
| `y` | termo de Fresnel: `F = x·f0 + (1−f0)·y` |
| `z` | multiplica o termo difuso |
| `w` | **só na aproximação esférica**: amplitude do termo de borda, indexada por `(z·0.5+0.5, |ΣVᵢ|)` (`:306–311`) |

**Integral da forma.** Com `LTC_USE_SPHERIC_APPROX 1` (`:3`), os 4 vértices são transformados por `M` e
normalizados, e o resultado é `|Σ cross(vᵢ, vᵢ₊₁) · w(θ)|` (`:260–281`), onde `w` é a aproximação racional de
`θ/sin θ` (polinômios em `|cos|`, `:94–113`). A magnitude é convertida em `uv` e o `amp.w` é buscado (`:310`).
O caminho "polígono exato", com 16 casos de corte no plano `z=0` e soma de ângulos, está sob
`#if LTC_USE_SPHERIC_APPROX == 0` (`:115–228`) — **código morto na build atual [C]**.

**Onde é chamado.** `EX_8236162417009412741` (especular+difuso, `:284`) e `EX_6989781345105328409`
(variante que devolve `(difuso, especular, E)` para o caminho "clareza/transmissão", `:404`). Nos dois, os
vértices do retângulo são montados com os eixos do proxy e a **meia-extensão** (`Light.glsl:4151–4157`).

**Espelho.** Para `roughness ≈ 0` a matriz `M` degenera; o caminho usa `1/(Q·cos)`, onde
`Q = |det M| / |M⁻ᵀ·n|` calculado sem inverter (`AreaLightIntegrationLtc.glsl:384–400`) — um truque para
evitar a inversa explícita. O especular é então dividido por `4·(R·L)` (`AreaLightIntegration.glsl:216`).

**Clamps de rugosidade** (`Light.glsl:4027–4033`):

| Constante | Valor | Quando |
|---|---|---|
| `MIN_AREA_LIGHT_ROUGHNESS` | `14e-4` = 0,0014 | rect/line, sem `CLAMP_GGX` |
| `MIN_AREA_LIGHT_ROUGHNESS_SPHERE_DISC` | `32e-4` = 0,0032 | esfera/disco |
| ambos | `0.00316227766` = 10^−2,5 | com `CLAMP_GGX` |
| `E` do lookup LTC | `0.017` (modo 1) / `0.005` (modos 0 e 2) | `Light.glsl:1287`, `:1290` |

### 2.4 Modo 2 — referência estocástica (32 amostras)

`AreaLightIntegration.glsl:123–131`: `const int = 32` (`:127`), laço com `samplePos` por forma e peso `dA` por
forma (`:158–181`):

| Forma | Amostragem | `dA/dω` |
|---|---|---|
| rect | uniforme no retângulo (`u¹¹·(2,2)−1`, `:132–136`) | `4·w·h·(N·L)/d²` (`:158–163`) |
| line | 1D estratificado (`i/32`) + jitter (`:137–142`) | `2·|L×T|·(2L)/d²` (`:164–170`) |
| disc | disco uniforme (`sqrt(u), 2πu`, `:143–149`) | `π·r²·(N·L)/d²` (`:171–176`) |
| sphere | direção uniforme na esfera, corrigida para o hemisfério visível (`:84–120`) | `r²·(1/2π)/d²` (`:177–181`) |

Depois, **segundo passo de importância por BRDF** só para o especular (rect/disc/sphere, não line):
GGX sample → reflexão → teste de visibilidade geométrica (retângulo por plano+UV `:10–32`, disco por
planos+raio `:38–50`, esfera por cone `:34–36`) → `especular += BRDF / (4·(R·L))` (`:214–218`).
Divisão final por 32 e por π (`:230–231`).

**[C]** É o único caminho que amostra a **área** de verdade — usado como referência, não em produção
(`r_areaLightShading = 2`).

### 2.5 Custo e o que isso significa

- **[C]** LTC por fragmento: 2–3 fetches de textura + ~60 ALU (normalizações, `cross`, matriz). Não há laço.
- **[C]** Referência: 32 iterações, cada uma com amostra + (no caminho especular) teste de interseção → ~2 ordens
  de grandeza mais caro. `[I]` é o "modo de captura" para validar LTC.
- **[I]** O custo real depende de quantas luzes de área passam pelo culling por pixel: no tiled shading o custo é
  `O(luzes_do_tile)` por pixel, com o laço em `LightsTiledShading.glsl:5544` e o `for` de lotes em `:5757`.

---

## 3. IES

### 3.1 Parser (LM-63 completo)

**[C]** O binário contém o vocabulário inteiro do formato IESNA LM-63:
`Number of Vertical Angles`, `Number of Horizontal Angles`, `Lumen per Lamp`, `Candela Multiplier`, `Length`,
`Ballast Factor`, `Photometric type`, `Unit type`, `Number of lamps`, `Input watts`, `Candela Value`,
`Vertical Angle`, `Horizontal Angle`, `Ballast Photometric Factor`, `TILT` (`renderer.strings.txt:251849–251870`),
mais as validações `No vertical angles.`, `The vertical angles are not in ascending order.`,
`Candela data is zero.` (`:242803–242810`). Portanto: parser completo, com **multiplicador de candela, fator de
ballast e nº de lâmpadas** — ou seja, o Enscape converte o arquivo para candela absoluta antes de gerar a textura.

**[C]** Há *duas* convenções de lumen no vocabulário: `_ABSOLUTELUMENS` e `_TOTALLUMINAIRELUMENS`
(`renderer.strings.txt:242811–242812`), ao lado do parser. `[?]` qual delas o loader aplica e como.

**[C]** O perfil vira `IESLookupTexture` (`renderer.strings.txt:24788x`, `:246331`), carregada como
`sampler2DArray` (`Light.glsl:4816–4818`). **[C]** `initIesLight` existe em `world::LightManagerBase`
(`renderer.strings.txt:24786x`; `INVENTARIO.md:245`), mas **não há nenhum `.ies` no manifesto** — os perfis vêm
do CAD/plugin.

### 3.2 Avaliação no shader (exata)

```glsl
// Light.glsl:4327-4336
float ies(vec3 L, in mat3 toLight, sampler2DArray tex, float index) {
  vec3 d = toLight * L;                                   // direção no frame da luz
  vec2 uv = vec2((atan(d.z, -d.y) * M_1_PI + 1.0) * 0.5,  // azimute  0..1
                 asin(clamp(d.x, -1.0, 1.0)) * M_1_PI + 0.5); // polar 0..1
  return textureLod(tex, vec3(uv, index), 0.0).x;
}
```

- **[C]** O eixo polar é **X local** (`asin(d.x)`), e o azimute gira em torno de X (`atan(z,−y)`). Como o eixo
  de emissão do proxy (cone/normal do retângulo) é a **coluna 0** da matriz (`Light.glsl:4723`, `:4131`), o
  "para cima" do perfil IES é o eixo de emissão. É um lat-long **não convencional** (o usual é Z para cima).
- **[C]** `textureLod(..., 0.0)` → sempre mip 0, sem anisotropia: um perfil de 64×64 já é suficiente.
- **[C]** O índice é `(colorIes >> 24) & 0xFF` (`Light.glsl:4841`, `LightsTiledShading.glsl:5580`), e `255`
  significa "sem IES" (`Light.glsl:4790`: `if (iesIndex != 255u)`). O multiplicador nunca é aplicado ao difuso
  separadamente: o IES **substitui** o falloff de cone e multiplica o resultado inteiro (`:4804`:
  `contrib *= shadow * ies * cone * W · lightColor`). **[I]** Isso significa que o IES já deve estar normalizado
  pelo pico (max = 1), caso contrário a luz inteira muda de intensidade ao trocar de perfil.
- **[C]** No caminho tiled o mesmo lookup é feito com `transpose(lightMatrix)`
  (`LightsTiledShading.glsl:5645–5649`).

---

## 4. Emissivos

### 4.1 O que o material carrega

**[C]** (e já coberto em `SPEC-MATERIAIS-PBR.md:24`, `:228`): o registro de material tem um `uvec2` que, na
variante emissiva, é **half3** (`EmissiveDrawIndirect.glsl:3359`), e `emissiveStrength` é multiplicado na cor no
carregamento (`renderer.strings.txt:251812`; `:251769` diz que *textura* emissiva não é suportada no glTF).

### 4.2 Passe aditivo e máscara

**[C]** `EmissiveDrawIndirect.glsl` desenha **só a geometria emissiva** (early-z), escreve
`lightingBuffer = albedo · emissivo` (`:3440–3443`) e, com `OUTPUT_EMISSIVE_MASK`, um `float` 0/1
(`:3444–3446`; `r_emissive`/`r_*` em `renderer.strings.txt:246452`, `248146`, `253068`). O alvo é aditivo no
`rgba16f` de luz — o emissivo **não passa pelo BRDF nem por 1/π**.

### 4.3 Como entra no GI/ReSTIR

| Porta | Mecanismo | Âncora | Conf. |
|---|---|---|---|
| ReSTIR | geometria emissiva vira **luz triangular**; discriminante `(x & 0xFFFF0000) != 0xFFFF0000` separa luz "normal" de emissiva; cor em half3; mesma `params.brightness` | `ReSTIRLightCommon.inl:44–57`, `:75–93`; `renderer.strings.txt:253556` | **[C]** |
| BVH | nós emissivos têm raio de influência por **ângulo sólido** e *proximity boost* para superfícies vizinhas | `renderer.strings.txt:253348–253350` (descrição de `r_bvhArtificialLightsCullingThreshold`), `:253307–253310` | **[C]/[I]** |
| Path tracing | `L_e` somado à radiance do hit com `(1 − metal·(1−rough)^k)`, `k = MULTIBOUNCE_EMISSIVE_CORRECTION` (**default 0,0**) | `PathTrace.glsl:18232–18237` | **[C]** |
| MIS no GI | `EmissiveMask` desliga a contribuição de ambiente naquele pixel do ReSTIR-MIS (evita contar duas vezes) | `Gi.glsl:6288–6298` | **[C]** |
| "Glow" | efeito de tela (bloom do emissivo) | `r_emissive` `renderer.strings.txt:253068–253069` | **[C]** |

**[I]** A intensidade do emissivo no ReSTIR é a própria radiância (half3, linear) multiplicada pelo
`brightness` global; não há unidade separada (`cd/m²` ou `lm`) no shader — o `emissiveStrength` do arquivo é a
única escala. **Lacuna L4**: não foi possível ver a conversão `emissiveStrength` → half3 (é C++).

---

## 5. Culling / tiled shading

### 5.1 O pipeline tem quatro passes (ordem inferida pelos recursos)

| # | Passe | Shader | Entradas | Saídas |
|---|---|---|---|---|
| 1 | bounds de profundidade por tile | `LightsTiledDepthBounds.glsl:1916` | `DepthBuffer` | `MinMaxDepthPerTile`, `GeometryBitmaskPerTile` |
| 2 | rasterização dos proxies | `LightsRasterizeToTiles.glsl:1739`, `:1880` | `LightVolumesVBO/IBO`, `CameraData` | `LightVisibilityPerTile` (u8), `TileVisibilityPerLightBuffer` |
| 3 | contagem + listas | `LightFillTiles.glsl:1651` | `LightVisibilityPerTile`, `LightShape` | `LightCountPerTile{Point,Line,Rect,Disc}`, `LightIndicesPerTile`, `TileIndicesBuffer*`, `DispatchCommandPerEmitShape` |
| 4 | shading | `LightsTiledShading.glsl:5697` | tudo acima + GBuffer + LTC + IES + shadows | `LightBuffer` (rgba16f) |

Os nomes de recurso estão listados em bloco em `renderer.strings.txt:246292–246350`
(`TiledLightShading`, `DepthBoundsPerTile`, `LightsRasterizeToTiles.glsl`, `MinMaxDepthPerTile`,
`LightVisibilityPerTile`, `LightShape`, `TileIndicesBufferPoint`, `LightIndicesPerTile`,
`DispatchCommandPerEmitShape`, `LightFillTilesParams`, `LightBuffer`, `LtcMat`, `LtcAmp`, `IesLookupTex`).
**[C]** A ordem 1→2→3→4 é inferida pela dependência de dados; **[?]** a ordem exata do grafo.

### 5.2 Passe 2: rasterizar o proxy em vez de testar esfera

**[C]** O vertex shader de `LightsRasterizeToTiles`:

- centro do proxy em clip space, expandido pelo raio (`:1743–1757`);
- **bitmask de slices**: `slice = floor(32·log2(1 + (−z−near)/(far−near)))`
  (`LightsTiledCommon.glsl:651–655`), e um `uint` com os bits do intervalo `[z−r, z+r]`
  (`LightsRasterizeToTiles.glsl:1833–1841`);
- para spot, o "raio" é `sqrt((L/2)² + (W/2)²)` do cone (`:1767–1772`) — bounding sphere do frustum do cone;
- bbox de tela via 4 cantos projetados (`:1784–1791`) + `CLIP_TO_BB` com os 8 cantos do volume (`:1816–1831`);
- descarte se o proxy está inteiro atrás do near (`:1844`).

O fragment shader grava **1 byte por (tile, luz)**: `128` se o bitmask de geometria do tile cruza o bitmask da
luz, senão `1` (`:1882–1891`). Isto é oclusão **por tile**, não por pixel — a granularidade é o tile de 64 px.

**[C]** O proxy é **escalado** quando perto o suficiente para conter a câmera:
`scale = clamp((r + Δscreen)/r, 1, r_tiledLightCullingMaxScale)` + `0.05` para não-point, com deslocamento
ao longo do eixo (`LightCullCamIntersections.glsl:1461–1492`); `r_tiledLightCullingMaxScale` —
*"the light proxies are scaled up… This defines the upper limit for the scaling"* (`renderer.strings.txt:253629`).

### 5.3 Passe 3: contagem por forma

**[C]** Um workgroup por tile; cada invocação varre `ceil(nLights/workgroup)` luzes, lê o byte de visibilidade e o
`LightShape` (uint8 em textura, `LightFillTiles.glsl:1637–1643`), conta por forma em `shared uvec4`
(`:1649–1650`, `:1664–1676`) e faz `atomicAdd` em 4 contadores. Depois:

- `imageStore` do contador em `LightCountPerTile{Point,Line,Rect,Disc}` (`:1679–1721`);
- `atomicAdd` no `DispatchCommandPerEmitShape` (dispatch indireto por forma, `:1682`);
- grava o índice da luz em `LightIndicesPerTile[tile·cap + slot]`, com `slot` **contíguo por forma**
  (point→line→rect→disc) e **descarte se `slot >= cap`** (`:1712–1727`).

O `cap` é o `params.maxLightsPerTile` (= `MAX_LIGHTS`), e as texturas de contagem são `r32ui`
(`:1603–1606`).

### 5.4 Passe 4: shading em um workgroup por tile

**[C]** `layout(local_size_x = TLS_GROUPSIZE=16, local_size_y = 16)` (`LightsTiledShading.glsl:5455`,
`LightsTiledShading_Interface.glsl:6`), ou seja **256 threads**, um workgroup por tile de 64×64 px
(`gl_WorkGroupID.x` = índice do tile vindo de `TileIndicesBuffer`, `gl_WorkGroupID.yz` = sub-bloco,
`:5700–5701`). Arrays em `shared`: posições+raio (`vec4`), cor, dims, matriz 3×3 e shadow id
(`:5500–5506`), com `barrier()` antes e depois do carregamento (`:5513`, `:5537`).

O laço por luz (`:5544–5693`):

1. `L`, `d`, `N·L` (`:5546–5551`);
2. dims + eixo + `cosOuter` (`:5552–5561`);
3. teste de cone/culling (`EX_3732634181064259975`, `LightsTiledCommon.glsl:888–896`:
   `d < R && cos > cosOuter`) em `:5564`;
4. teste de "luz atrás da superfície" `dot(N, lightPos + N·maxHalf − p) > 0` (`:5568–5569`);
5. **shadow map** (4 taps) + **SS shadows** opcionais (`:5611–5646`);
6. IES + cone (`:5600–5605` e `:5582–5598`);
7. janela `(1−(d/R)⁴)²` (`:5608`);
8. shading por forma (LTC/nearest), `1/π`, `+=` (`:5655–5690`).

`imageStore` **aditivo** no `LightBuffer` com `clampToMaxHalfFloat` (`:5768–5769`) — o passe roda **4 vezes**,
uma por `EMIT_SHAPE` (`:5655–5671`), cada uma com sua contagem e seu offset inicial (`:5736–5753`).

### 5.5 Overflow e limites

- **[C]** Até **256 luzes por tile** simultâneas no `shared`; acima disso o `main` **repete o workgroup em
  lotes** (`for (offset = MAX_LIGHTS; offset < count; offset += MAX_LIGHTS)`, `:5757–5760`). Cada lote
  recarrega o `shared` (2 `barrier()`), então o custo cresce em degraus.
- **[C]** O `LightIndicesPerTile` é limitado por `maxLightsPerTile`, então **o excedente é descartado na
  contagem** (`LightFillTiles.glsl:1723–1727`) — o número efetivo de luzes por tile é `min(count, 256)`.
- **[C]** O caminho `LIGHTCOUNT` (define) troca o shading por um contador de luzes (usa
  `LIGHT_NORMALIZATION_COUNT 64.0`, `LightsTiledCommon.glsl:323`), alimentando
  `r_tiledLightCountDebug` (*"1 = tile, 2 = cluster"*, `renderer.strings.txt:253625–253626`) e
  `r_tiledLightCullingDebug` (*"0 = point lights, 1 = spot lights, 2 = hemi lights"*, `:253623–253624`).
- **[C]** `LIGHTS_PER_TILE_DIM 16` (`LightsTiledCommon.glsl:313–315`) só é usado no debug
  (`LightCountDebug.glsl:1742–1743`) para desenhar a grade 16×16 do array por tile.

### 5.6 Custo

| Etapa | Trabalho | Comentário |
|---|---|---|
| 1 bounds | 1 thread por pixel do tile, `atomicMin/Max` | leitura linear do depth |
| 2 raster | área projetada do proxy (típico: poucos milhares de px) | proporcional ao **tamanho em tela**, não ao nº de luzes |
| 3 contagem | `O(nLuzes)` por tile | 1 byte/luz/tile lido |
| 4 shading | `O(nLuzes_do_tile) × (4 taps + LTC)` por pixel | dominante; laço de até 256 |

**[C]** Para 1080p com tile 64: `ceil(1920/64) × ceil(1080/64) = 30 × 17 = 510` tiles → 510 workgroups ×
256 threads no passe 4. **[I]** Nenhuma medição em ms é possível estaticamente (lacuna L1).

---

## 6. Sombras locais

### 6.1 Formatos e alocação

| Tipo | Sampler | Faces/layer | `id` |
|---|---|---|---|
| point | `samplerCubeArrayShadow` | 6 faces por layer | `id` direto |
| hemisférica | `samplerCubeArrayShadow` | **2 luzes por layer**, espelhadas por `id & 1` | `id` (layer = `id/2`) |
| spot | `sampler2DArrayShadow` | 1 layer | `id` |

Âncoras: `Light.glsl:4558–4572` (defines: padding e `SHADOW_SAMPLER_TYPE`), `:4627–4630` (hemi: `transpose`,
espelho, `id /= 2`), `ShadowMapDebug.glsl:744` (debug confirma `layer = id/2`), `Light.glsl:4667–4669`
(spot projeta para `(x/−z, y/−z) · −1/xyToPos`).

**[C]** `NO_SHADOWMAP = 0xFFFF` (`Light.glsl:161`) → até 65 534 shadow maps. `PositionRadius.w` = raio, usado
como `far` do mapa (`LightsTiledShading.glsl:5564`, `:4767`).

### 6.2 Render do mapa

**[C]** `ShadowMapShader.glsl` desenha geometria estática e animada por luz; parâmetros por luz:
`mat4[2]` (view/proj), `mat4` do mundo, near/far, `bias` e `normalBias`
(`Shadowmap_Interface.glsl:53–66`). O fragment shader aplica:

```
depth = 1 − ((−z) − near)/(far − near);              // LINEAR_DEPTH normalizado
bias   = depth − bias · (1/131072) − slope · normalBias;   // slope = |dFdx|,|dFdy|
```

(`ShadowMapShader.glsl:3061–3064`), isto é **profundidade linear normalizada + bias escalado pela inclinação**,
além do *polygon offset* de estado (`r_shadowOffsetFactor`/`Units`, `r_shadowOffsetDynamic` —
`renderer.strings.txt:253581`… ver `:253580–253584`; descrições *"Polygon Offset Units/Factor for artificial
light shadow maps"*).

### 6.3 Consulta (4 taps)

```glsl
// Light.glsl:4585-4601
angle = random·2π;                       // rotação por pixel
step  = (point||hemi ? 0.01 : 0.007) · d; // raio do filtro em unidades de direção
R     = mat2(cos,−sin, sin,cos) · step;
// 4 taps PoissonDisk4 (Light.glsl:1552-1557)
for i in 0..3: shadow += saturate(tap · (3 − 2·N·L));
return shadow / 4;
```

- **[C]** `saturate(tap · (3 − 2·N·L))` (`:4663`/`:4669`) — em `N·L = 1` é identidade; em grazing o fator chega
  a 3 e satura, o que **escurece a penumbra de contato**. É um remendo de bias, não física.
- **[C]** Bias de profundidade: `depth = (|z| − near)/(R − near) + normalOffset·0.0025` (`:4655–4661`), com
  `normalOffset` decodificado do `GeometricNormals` (`EX_6255172576392924711`, `:3097–3103`) — ou seja, o offset
  é proporcional à **inclinação da normal geométrica**, não à distância.
- **[C]** `REVERSE_Z` inverte o cálculo (`:4656–4658`).
- **[C]** Sombras de tela (`SS_SHADOWS`) complementam: *"if shadow map > 0.001"* faz um march de **8 passos**
  (16 com `SS_SHADOWS > 1`, `:4360–4368`) com jitter e clip de frustum (`:4438–4448`, aplicado em `:4770–4777`),
  com um `GRASS_SHADOW_FADE` (`:4518–4530`) para grama.

### 6.4 Orçamento de atualização

| CVar | Linha | Efeito |
|---|---|---|
| `r_updateShadowMaps` | `:253011` | liga/desliga atualização (cache entre frames) |
| `r_maxShadowMapsPerFrame` | `:253092–253093` | *"How many shadow maps do we want to update per frame"* |
| `r_maxNumberOfShadowMaps` | `:253136–253137` | teto de alocação (limitado pelo driver) `[C]` nome, `[?]` valor |
| `r_minNumberOfShadowMaps` | `:253138` | mínimo `[?]` valor |
| `r_shadowMapQualityLevels` | `:253082`, desc `:253091` (*"Total number of quality levels"*) | níveis |
| `r_baselineNumberOfShadowMaps` | `:253086`, desc `:253083` | mínimo para não abortar |
| `r_scalingBeyondBaselineShadowMaps` | `:253084–253085` | escala além do baseline |
| `r_shadowMaxDownscaleStepsOnLowMemory` | `:253080–253081` | passos de downscale em VRAM baixa |
| `r_shadowMapResProj` | `:252937–252938` | resolução por mapa |
| `r_lightDynamicShadows` | `:253617–253618` | *"Continously update light's shadow map if dynamic objects are visible from it"* |
| `r_debugShadowMapCulling` | `:253613` | debug do culling do mapa |
| `r_debugLocalLight` | `:252841–252842` | *"Display shadowmap and ies profile for the n next clostest light"* |

**[I]** O modelo é um **atlas de layers redimensionável** com atualização orçada por frame (as três CVars
`max/min/baseline` + `maxShadowMapsPerFrame` só fazem sentido nesse desenho), e **shadow maps nunca são por
pixel**: uma entrada por luz (2 por layer no caso hemisférica).

---

## 7. Mapa Enscape → Hestia (v1 / v1.5 / v2)

O contrato do Hestia já reserva luzes para a **v2** com unidades explícitas (`CONTRATO-CENA.md:328–359`,
`lights` sempre vazio na v1, `:731`) e limite de 4 096 (`:731`). Esta seção só diz **o que fazer com cada
mecanismo**.

### 7.1 v1 (raster puro) — nenhuma luz artificial

| Enscape | Hestia v1 | Onde |
|---|---|---|
| Todos os 7 emissores | **nada**: `lights[]` vazio, `features: ["lights"]` ausente | `CONTRATO-CENA.md:32–33`, `:330–332` |
| Emissivo (passe aditivo + glow) | **nada** (emissivo é v2 no contrato) | `CONTRATO-CENA.md:290` |
| Tiled shading / clusters | **nada** (não há luz) | — |
| Sombras locais | **nada** | — |
| Light View | **não expor** (é debug de fornecedor) | — |
| `LightBrightness` = 100 → 1,0 | reservado em `settings.render.lighting.brightness` (**não usado** na v1) | fator já em `SPEC-QUALIDADE-PRESETS.md:308` |

> **Por que v1 sem luz:** a UI do Hestia deixa "Luzes artificiais" desabilitada com o motivo *"O modelo ainda não
> tem luminárias"* (`UI.md:476`, `:479`), e o orçamento F1–F3 não usa luz artificial
> (`CONTRATO-CENA.md:330`).

### 7.2 v1.5 (SSGI + luzes analíticas, ainda sem BVH)

| Enscape | Hestia v1.5 | Justificativa |
|---|---|---|
| Point/spot/hemi com 1/d² + janela `(1−(d/R)⁴)²` | **igual** — é barato e correto | `Light.glsl:3847–3853`, `:4091–4094` |
| Raio derivado por raycast (`r_lightRaycast*`) | **não**: `range` explícito do contrato (`CONTRATO-CENA.md:344`) clampado por cena | custo CPU/qualidade de preview |
| Cone com `smoothstep(1.5t)` | **cone com `inner`/`outer` explícitos** (contrato já tem `innerConeDeg`/`outerConeDeg`) → `smoothstep` entre `cos(outer)` e `cos(inner)` | melhor controle, sem constante mágica |
| LTC (area lights) | **adiar**; área vira 1 point light no centro com `range` equivalente e um aviso `approx` na feature list | LTC exige as tabelas e um passe de área |
| IES | **adiar** (é v2 no contrato, `CONTRATO-CENA.md:354`) | precisa do parser LM-63 |
| Tiled shading 64×64×32 | **forward+ 2D**: tiles de 16×16 px, sem slices, `MAX_LIGHTS` 64 por tile, lista em storage buffer | `[I]` 16×16 é o padrão de fato; menos bandwidth |
| Sombras: cube array / 2D array, 4 taps | **1 atlas 2D de 2048², 4 layers para spot, cube 512² para point (opcional)**, 4 taps Poisson + normal offset | wgpu tem `texture_depth_2d_array`; cube array só em v2 |
| Emissivo como luz | **não** — só o passe aditivo visível (albedo·emissivo) | contrato |

### 7.3 v2 (RT/ReSTIR — F6)

| Enscape | Hestia v2 | Fonte |
|---|---|---|
| Emissivo como luz triangular no ReSTIR | **sim** (é o que dá fachada noturna) | `ReSTIRLightCommon.inl:44–57` |
| MIS com `EmissiveMask` | **sim** — obrigatório para não contar duas vezes | `Gi.glsl:6288–6298` |
| LTC com tabela 64×64 | **sim**, tabela gerada no build | §8.6 |
| IES LM-63 | **sim**, perfil 2D + normalização | §8.7 |
| Raio derivado (raycast CPU) | **opcional**: raio = `min(range, f(intensidade))` com BVH no GPU | §8.4 |
| Clusters 3D (32 slices) | **sim**, se o benchmark F6 pedir | §8.4 |
| Hemisférica | **sim** (`kind: "hemi"` com ângulo) | — |
| `LightView` | **não** copiar a UI; opcionalmente um debug nosso de iluminância | §10 |

### 7.4 Tabela de conversão de campos

| Enscape (GPU/CVar) | Hestia (contrato / settings) | Conversão |
|---|---|---|
| `colorIes.rgb` (unorm8) | `light.color` `#rrggbb` (sRGB) | 8 bits → bits (identidade) |
| `intensityRadius.x` (half) | `light.intensity` + `light.unit` | `cd` para point/spot; `cd/m²` para área |
| `intensityRadius.y` (half) | `light.range` (v1.5) ou derivado | — |
| `dimsTypeAngle.z` (unorm8 → cos) | `spot.outerConeDeg` / `spot.innerConeDeg` | `acos` + converter |
| `dimsTypeAngle.xy·1.5` | `area.width`/`area.height` | sem o teto de 1,5 m |
| `colorIes.a` (IES idx) | `light.ies` (**v2**) | por hash do arquivo |
| `LIGHT_MIRROR_BIT` | **não mapear** (é otimização interna) | §10 |
| `r_lightBrightness` | `settings.render.lighting.brightness` 0…2, default 1,0 | ÷100 da UI (`SPEC-QUALIDADE-PRESETS.md:308`) |
| `r_tiledShadingTileSize` | interno (`render.raster.tilePx = 16`) | sem UI |
| `r_shadowMapResProj` | `settings.render.shadows.localResolution` (`draft/medium/high/ultra`) | presets nossos |

---

## 8. Proposta original em Rust/WGSL

> **Princípios.** (1) Unidades explícitas e **físicas**: `cd` para pontuais, `cd/m²` (radiância) para área,
> `lm` só na borda de importação. (2) Nada de packing de 8 bits onde há precisão a ganhar: 48 B/luz é barato
> hoje. (3) Uma única função de shading compartilhada por tiled, RT e lightmap — como o Enscape faz — mas com o
> **tipo explícito** em vez de máscaras de bits. (4) Tabelas e perfis **gerados/normalizados por nós**.

### 8.1 Tipos e unidades (`render-core`)

```rust
// crates/render-core/src/light.rs  (proposta; não existe ainda)
pub struct LightId(pub u32);

pub enum LightShape {
    Point,                          // esfera implícita (sem área)
    Sphere { radius_m: f32 },       // área esférica
    Spot { inner: f32, outer: f32 },// rad; inner <= outer
    Hemi { angle: f32 },            // rad, abertura total do hemisfério
    Rect { half_w: f32, half_h: f32 },
    Disc { radius_m: f32 },
    Line { half_len: f32, radius_m: f32 },
}

pub struct Light {
    pub id: LightId,
    pub shape: LightShape,
    pub position: Vec3,       // m, mundo
    pub direction: Vec3,      // eixo de emissão (spot/hemi/área)
    pub up: Vec3,             // referência para o par (right, up)
    pub color_srgb: [u8; 3],  // como no contrato
    pub luminous_intensity_cd: f32,  // point/spot/hemi
    pub radiance_cd_m2: f32,         // área: radiância emitida (uma face)
    pub range_m: f32,
    pub ies: Option<IesId>,          // v2
    pub cast_shadow: bool,
}
```

**Regra de energia (a decisão que o Enscape deixa ambígua):** para área, `radiance = Φ / (π·A)` com `Φ` o fluxo
total e `A` a área de **uma** face (Lambertiano de uma face). Para importar de um arquivo que só dá `cd`, usar
`radiance = cd` diretamente e `Φ = π·A·cd`. Para importar lm de uma luminária de área, `radiance = Φ/(π·A)`.
**Isso substitui o `1/(4πA)` do Enscape (lacuna L2) e fica documentado no hash canônico da cena.**

### 8.2 Layout GPU (48 B/luz, sem packing destrutivo)

```wgsl
// crates/render-raster/src/shaders/light.wgsl
struct GpuLight {                 // 64 B, alinhado a 16
  pos_range:   vec4<f32>,         // xyz = posição, w = range (m)
  dir_cone:    vec4<f32>,         // xyz = eixo, w = cos(outer)
  right_halfw: vec4<f32>,         // xyz = right, w = half_w  (0 se não for área)
  up_halfh:    vec4<f32>,         // xyz = up,    w = half_h / radius
  color_int:   vec4<f32>,         // rgb = cor linear, a = intensidade (cd) ou radiância
  meta:        vec4<u32>,         // x = shape|flags, y = ies, z = shadowSlot, w = reserved
};
```

Uma única `array<GpuLight>` em `storage` + um `array<vec4<f32>>` de dados derivados por frame
(AABB de tela, raio, `cos_inner`) para o culling. **[I]** 64 B é 1,33× o Enscape, mas elimina todas as
conversões `unpackHalf2x16`/`unpackUnorm4x8` do laço interno.

### 8.3 Shading compartilhado

```wgsl
fn shade_light(l: GpuLight, p: Surface, sh: ShadowSample) -> vec3<f32>;
```

- **Point/spot/hemi**: `E = I · max(0, N·L) / d² · window(d, R) · cone(cosθ) · ies(dir) · shadow`
- **Área**: LTC (§8.6) com `radiance` como `L_o`; difuso = `albedo/π · ∫` e especular = `amp`
- **`window(d,R) = (1 − (d/R)⁴)²`** — manter (é o padrão de fato e evita pop).
- **Cone**: `t = saturate((cosθ − cos_outer)/(cos_inner − cos_outer)); smoothstep(t)` — **sem** o `1.5`, porque o
  contrato tem `innerConeDeg` explícito.
- **Nada de `saturate(shadow·(3−2N·L))`**: usar normal offset + slope bias no render do mapa (§8.8).

### 8.4 Culling (v1.5: 2D; v2: clusters)

**v1.5 — forward+ 2D, sem rasterização de proxy:**

```wgsl
// tile 16×16 px, workgroup 256, uma invocação por light
@compute @workgroup_size(256)
fn cull_lights_2d(@builtin(global_invocation_id) gid: vec3<u32>) {
  // esfera de influência projetada -> intervalo de tiles (AABB)
  // para cada (tile, luz): bitmask de 64 luzes por tile (array<u32>)
  // prefix-sum no fim -> lista compacta (storage buffer, cap 64/tile)
}
```

- Esfera, não rasterização: com `MAX_LIGHTS` baixo (64) e luzes convexas, o teste de esfera projetada +
  bitmask é mais simples e não perde luz (o caso "câmera dentro da luz" é tratado expandindo o raio por
  `near/cos`, equivalente ao `r_tiledLightCullingMaxScale` sem precisar do CVar).
- 1 passe de contagem + 1 de prefix-sum + 1 de shading (`[I]` 3 dispatches vs 4 do Enscape).
- Bitmask de 64 bits em `array<atomic<u32>>` × 2 palavras, ou `u32` se `cap = 32`.

**v2 — clusters 3D** (se o F6 pedir): tiles de 16×16 px × **24 slices** com
`slice = floor(24·log2(1 + t))` (a distribuição log do Enscape é boa e é nossa) e lista por cluster; cap 128.
Orçamento: `1920/16 × 1080/16 × 24 = 120 × 68 × 24 = 195 840` clusters — **`[I]` caro em memória**; só com
justificativa medida.

### 8.5 Shading tiled (WGSL)

```wgsl
@compute @workgroup_size(16, 16)
fn tiled_shade(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let px = wid.xy * 16u + lid.xy;
  let g  = load_gbuffer(px);              // N, V, albedo, rough, metal, matId
  var L = vec3<f32>(0.0);
  for (var i = 0u; i < tile.count; i++) { // cap 64
    L += shade_light(lights[tile.indices[i]], g, sample_shadow(...));
  }
  textureStore(light_buf, px, vec4<f32>(L, 1.0));
}
```

O `LightBuffer` é `rgba16f` (igual ao Enscape) e o composite soma no PBR. **Não** usar `clampToMaxHalfFloat`
artificial: usar `Rgba16Float` com `clamp(0, 65504)` documentado, ou `Rgba32Float` no modo captura.

### 8.6 LTC original

- **Tabela 64×64**, gerada no build (`build.rs` ou um binário `xtask ltc`), com o *fit* do paper de Heitz et al.
  (2016) — a implementação de referência é MIT e as equações são publicadas; **não** copiar os `.dds` do Enscape
  (`renderer.strings.txt:242801`).
- Formato: `Rgba16Float` para `mat` (4 canais) e `Rgba16Float` para `amp` (4 canais: `spec`, `fresnel`,
  `diffuse`, `brdf`). Coordenada `(roughness, sqrt(1−N·V))` com **meio texel** de margem — mesma convenção,
  porque é a que casa com o filtro bilinear.
- Integral: implementar **a forma vetorial com a aproximação esférica** (§2.3, item 7) — é a que está ativa e é
  mais barata; deixar o polígono exato como `#[cfg(debug_assertions)]` para validar.
- Clamp de rugosidade: `α_min = 1e-3` para rect/line e `3.2e-3` para sphere/disc (equivalente ao `CLAMP_GGX` do
  Enscape, `Light.glsl:4031–4033`).
- **Teste de energia**: "white furnace" — área de radiância 1 vista por superfície difusa branca deve dar
  `≤ 1` e convergir para o valor analítico; comparar LTC × 4 096 amostras (§8.10).

### 8.7 IES

- Parser LM-63 próprio (`lm63.rs`, `nom`-free, ~400 linhas): lê `TILT`, ângulos, candela, multiplicadores;
  valida ordenação e cardinalidade (as mesmas checagens de `renderer.strings.txt:242803–242810`).
- **Normalização na importação**: `perfil[dir] = candela[dir] / max(candela)` e a **fotometria absoluta** vai
  para `luminous_intensity_cd` (integral do perfil × lm/lâmpada × ballast). O shader **só** multiplica pelo
  perfil normalizado (0…1) — resolve a ambiguidade do Enscape (§3.2).
- Textura: `R16Float` em `texture_2d_array`, **128×64** (azimute × polar), `mesh` de mip 1; eixo polar = eixo de
  emissão (a mesma escolha do Enscape, porque é a única que casa com o cone).
- **Não** usar a convenção do Enscape de "255 = sem IES": usar `Option<IesId>` + `meta.y = 0xFFFF_FFFF`.

### 8.8 Sombras locais

- **v1.5**: atlas 2D `Depth32Float`, 4 layers por spot (2048²), point como 6 faces em `texture_depth_cube`
  separado (1024²) **só se** `cast_shadow` no point (o Enscape desliga por padrão,
  `renderer.strings.txt:252935`).
- Render: profundidade linear normalizada + `slope_bias` + `normal_bias` (mesma receita do
  `ShadowMapShader.glsl:3058–3076`, reescrita).
- Consulta: **4 taps Poisson com rotação por pixel** + `textureSampleCompareLevel`; sem o
  `saturate(3−2N·L)`. Penumbra por `r_shadowMapResProj` equivalente nosso (preset).
- Atualização orçada: `max_shadow_updates_per_frame` (nosso, default 8) + `dirty` por luz (equivale a
  `r_lightDynamicShadows`).

### 8.9 Presets (nossos, medidos)

| Preset | Tiles | Cap/tile | LTC | Sombras locais | IES | Emissivo |
|---|---|---|---|---|---|---|
| draft | 32 px | 32 | nearest point | 512², 1 tap | não | não |
| medium | 16 px | 64 | nearest point | 1024², 4 taps | não | aditivo |
| high | 16 px | 64 | LTC | 2048², 4 taps | sim | aditivo |
| ultra / capture | 16 px | 128 | LTC | 2048², 8 taps | sim | aditivo + ReSTIR (v2) |

`[I]` todos os números acima são **proposta**, não medição — a tabela final sai do F1/F6
(`BENCHMARK.md:341–350`).

### 8.10 Validação (o que provar antes de aceitar)

1. **Energia de área**: LTC vs 4 096 amostras do nosso próprio integrador de referência; erro < 3 % para
   `roughness ≥ 0,1`.
2. **Esfera analítica**: point light a 1 m com `I = 1 cd` → irradiância `1 lx` no plano perpendicular (teste
   numérico no `render-core`, sem GPU).
3. **IES**: perfil isotrópico (constante) deve reproduzir exatamente uma point light de mesma intensidade.
4. **Cone**: `inner == outer` deve dar borda dura; `inner = 0` deve dar o `smoothstep` de borda.
5. **Sem pop**: mover uma luz de `d = 0,99R` para `d = 1,01R` não pode gerar degrau (a janela garante `W → 0`).

---

## 9. Confiança e lacunas

| # | Afirmação | Nível | Como foi obtido |
|---|---|---|---|
| 1 | 7 emissores; esfera = point com `dims.x>0` | **confirmado** | `Light.glsl:4020–4024`, `:3146–3149`, `:4189–4196` |
| 2 | Registro de 32 B + `PositionRadius` 16 B | **confirmado** | `LightsTiledShadingCommon_Interface.glsl:54–62`, `LightsTiledShading.glsl:5484–5487` |
| 3 | Intensidade e raio em half; cor em RGBA8 com IES no alfa | **confirmado** | `Light.glsl:1034–1035`, `:4840–4841` |
| 4 | Teto de 1,5 m de meia-extensão | **confirmado** | `Light.glsl:4025`, `:4060–4062` |
| 5 | 1/d² + janela `(1−(d/R)⁴)²` | **confirmado** | `Light.glsl:4091–4094`, `:3847–3853` |
| 6 | Normalização de área `1/(4πA)`, `1/(πr²)`, `1/(4πr²)`, `1/(4πL)` | **confirmado** (fórmula) / **inferido** (unidade) | `Light.glsl:4139`, `:4174`, `:4078`, `:4104` |
| 7 | LTC 64×64, `(rough, sqrt(1−NV))`, 4+4 canais, aproximação esférica | **confirmado** | `AreaLightIntegrationLtc.glsl:4`, `:24–58`, `:92–109` |
| 8 | Modo 2 = 32 amostras | **confirmado** | `AreaLightIntegration.glsl:139` |
| 9 | IES = LM-63 + lat-long com eixo X polar, índice 8 bits, 255 = nenhum | **confirmado** | `renderer.strings.txt:251849–251870`, `Light.glsl:4327–4336`, `:4790` |
| 10 | Cone `smoothstep(1.5t)`, padding 0,009 | **confirmado** | `Light.glsl:4560`, `:4799–4801` |
| 11 | 4 taps, raio `0,01d`/`0,007d`, `saturate(·(3−2NL))` | **confirmado** | `Light.glsl:4585–4601`, `:4724` |
| 12 | Hemi = 2 luzes/layer de cube array | **confirmado** | `Light.glsl:4627–4630`, `ShadowMapDebug.glsl:744` |
| 13 | Tiles 64 px, 32 slices, 256 luzes, 16×16 threads, 4 dispatches, overflow em lotes | **confirmado** | `LightsTiledShading.glsl:4790`, `:4794`, `:5455`, `:5757–5764`; `LightsTiledCommon.glsl:313–319` |
| 14 | Culling = rasterização de proxy + bitmask de 32 slices + byte por tile | **confirmado** | `LightsRasterizeToTiles.glsl:1833–1841`, `:1882–1891` |
| 15 | Raio derivado por raycast CPU | **inferido forte** (só CVars + nomes) | `renderer.strings.txt:253559–253581` |
| 16 | `r_areaLightShading` default = 1 (LTC) | **inferido** (a descrição põe LTC como opção "para formas selecionadas") | `renderer.strings.txt:253686` |
| 17 | Emissivo no ReSTIR/MIS/correção multi-bounce | **confirmado** | `ReSTIRLightCommon.inl:44–57`, `PathTrace.glsl:18232–18237`, `Gi.glsl:6288–6298` |
| 18 | "Light View" em lux 500…90 000 | **confirmado** (valores do preset) | `settings-u16.txt:354–359`, `renderer.strings.txt:253052–253054` |
| 19 | Valores default das CVars `r_*` (exceto as de UI do preset) | **não encontrado** | strings trazem nome+descrição |
| 20 | Nº de raios/percentil do ajuste de raio | **não encontrado** | C++ |
| 21 | Custo em ms de qualquer passe | **não medido** | análise estática |
| 22 | Se o `∫` do LTC carrega o fator 4 da normalização | **desconhecido** | lacuna L2 |
| 23 | Ordem exata dos passes no frame graph | **inferido** | dependência de recursos |
| 24 | Formato interno do `IESLookupTexture` (resolução, canais) | **não encontrado** | só o sampler |
| 25 | `_ABSOLUTELUMENS` vs `_TOTALLUMINAIRELUMENS` no loader | **não encontrado** | duas strings adjacentes |

**Lacunas que valem task futura (sem Ghidra):** L1 medir ms/passe no Windows com `r_logNextFrame` e
`r_graphNextFrame`; L2 fechar a normalização de área com um teste de energia no Enscape (superfície branca +
luz de área de 1 m²); L3 achar o tamanho real do `IESLookupTexture` com `r_debugLocalLight` (que *"display
shadowmap and ies profile"*); L4 confirmar a conversão `emissiveStrength → half3` no loader glTF.

---

## 10. O que NÃO copiar

1. **Nada de shader.** Nem `Light.glsl`, `AreaLightIntegration*.glsl`, `LightsTiled*.glsl`,
   `LightFillTiles.glsl`, `LightsRasterizeToTiles.glsl`, `ShadowMapShader.glsl`, `EmissiveDrawIndirect.glsl`,
   `DrawLightMap.glsl`. As equações aqui estão reescritas como **comportamento**; os símbolos são hashes (`EX_…`).
2. **Nada de asset de terceiro**: `ltc_mat64.dds`, `ltc_amp64.dds`, `ltc_*_fp16*.dds`
   (`renderer.strings.txt:242801–242802`, `INVENTARIO.md:226`). Gerar as nossas com o *fit* publicado.
3. **Nada do packing de 8 bits**: cor RGBA8, `cos` do cone em 1 byte, meia-extensão em 1 byte, IES no alfa.
   São economias de 2016; hoje custam qualidade (1,5° de erro no cone!) e economizam 0,016 ms.
4. **Nada do teto de 1,5 m** de area light (`MAX_AREA_LIGHT_SIZE`). É limitação de codificação, não de domínio.
   Nossa API aceita qualquer dimensão e o packing é em `f32`.
5. **Nada da constante `1.5` no cone** (`Light.glsl:4800`). O contrato do Hestia já tem `inner`/`outer`
   explícitos; um cone interno implícito em 2/3 é um detalhe de autoria do Enscape.
6. **Nada de `saturate(shadow · (3 − 2·N·L))`** nem do "hemi = 2 luzes por layer com espelhamento por LSB".
   São truques de orçamento de VRAM; nossa meta é normal offset + slope bias + atlas dimensionado por preset.
7. **Nada do "raio derivado por raycast" como requisito.** É uma boa ideia de *qualidade*, mas na v1.5 o
   contrato já dá `range`. Se copiarmos o comportamento, é como **feature opcional** (v2) e com nome nosso.
8. **Nada dos nomes internos** (`LightManager`, `LightDataManager`, `TiledLightShading`, `LightsVisualizer`,
   `EX_…`) como se fossem nossos; a API é `render-core`/`RenderSettings`.
9. **Nada do "Light View" como feature de produto** (`LightViewLegend`, `r_lightView`,
   `LightViewMinimum/Maximum`). É ferramenta de suporte do fornecedor. Se quisermos, é um debug escondido nosso,
   com nome e faixa próprios.
10. **Nada de CVar como API pública.** `r_tiledShadingTileSize`, `r_lightBrightness`, `r_areaLightShading` são
    detalhes internos; o nosso equivalente é `Project.render.quality.*` + `RenderSettings`.
11. **Não redistribuir** `solid_full.bin`, os dumps de `/tmp/opencode/f09/all/` nem trechos de shader.
    O repositório guarda **este documento**.

---

## Anexo A — Como reproduzir

```bash
# 1) os decodificados já existem (F0.9): /tmp/opencode/f09/all/
ls /tmp/opencode/f09/all/ | grep -E 'Light|AreaLight|Emissive|ShadowMap|DrawLightMap'

# 2) reextrair do pacote (codec "CR" + byte+0x0A, ver SHADER-CODEC.md §4.4)
python3 /tmp/opencode/f09/extract.py Light.glsl LightLib.glsl Light_Interface.glsl \
  LightsTiledShading.glsl LightsTiledShadingCommon_Interface.glsl LightsTiledCommon.glsl \
  LightsRasterizeToTiles.glsl LightFillTiles.glsl LightsTiledDepthBounds.glsl \
  LightsWriteDrawCommands.glsl LightCullCamIntersections.glsl LightVisibility.glsl \
  LightCountDebug.glsl AreaLightIntegration.glsl AreaLightIntegrationClosestPoint.glsl \
  AreaLightIntegrationLtc.glsl EmissiveDrawIndirect.glsl ShadowMapShader.glsl \
  Shadowmap_Interface.glsl ShadowMapDebug.glsl DrawLightMap.glsl ReSTIRLightCommon.inl

# 3) conferir um número (ex.: o teto de area light)
grep -n "MAX_AREA_LIGHT_SIZE" /tmp/opencode/f09/all/Light.glsl

# 4) CVars de iluminação artificial
awk 'NR>=253550 && NR<=253700' /tmp/opencode/enscape/renderer.strings.txt
```

## Anexo B — Índice de arquivos lidos

`.glsl`: `Light`, `LightLib`, `Light_Interface`, `LightsTiledShading`, `LightsTiledShading_Interface`,
`LightsTiledShadingCommon_Interface`, `LightsTiledCommon`, `LightsTiledDepthBounds`, `LightsRasterizeToTiles`,
`LightFillTiles`, `LightsWriteDrawCommands`, `LightCullCamIntersections`, `LightVisibility`, `LightCountDebug`,
`LightViewLegend`, `LightShape` (via recurso), `AreaLightIntegration`, `AreaLightIntegrationClosestPoint`,
`AreaLightIntegrationLtc`, `EmissiveDrawIndirect`, `ShadowMapShader`, `Shadowmap_Interface`, `ShadowMapDebug`,
`DrawLightMap`, `ReSTIRLightCommon.inl`, `Gi` (só `EmissiveMask`), `PathTrace` (só o trecho de emissivo),
`ToneMapping` (só `LIGHTVIEW`), `AutoExposureCommon`.

`renderer.strings.txt`: CVars `r_light*` (`253052–253686`), `r_shadow*`/`r_cascade*`/`r_*NumberOfShadowMaps`
(`252935–253145`), `r_tiled*` (`253623–253637`), `r_areaLightShading` (`253686`), `r_restirEmissives` (`253556`),
`r_emissive` (`253068`), `r_bvh*Emissive*`/`r_bvhArtificialLights*` (`253307–253350`), recursos `Light*`/`Tiled*`
(`246292–246350`, `24778x–24281x`), parser IES (`242803–242812`, `251849–251870`), nomes de classe
(`248779–248782`, `24788x`).

`settings-u16.txt`: 351–359 (`LightViewAuto/Minimum/Maximum`), 438–439 (`LightBrightness`).
`settings-ascii.txt`: 22652–22657 (bloco `RendererVariable` com `r_lightViewScaleMin/Max`, `r_lightBrightness`).
Docs internos: `CONTRATO-CENA.md:328–359`, `:731`; `UI.md:465–479`; `SPEC-QUALIDADE-PRESETS.md:308`;
`SPEC-MATERIAIS-PBR.md:24`, `:228`; `SPEC-GI-RT-SOMBRAS.md` §5 (ReSTIR); `INVENTARIO.md:226`, `:245`,
`:262–263`, `:358`, `:391`.
