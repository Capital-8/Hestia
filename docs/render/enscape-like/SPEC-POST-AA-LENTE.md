# SPEC — Pós-processamento, AA e lente (Enscape → Hestia)

**Task:** F0.14 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Escopo:** mapear o pipeline de pós do Enscape (DOF, motion blur, TAA/upscale, AA, bloom/glare, sharpening, outlines, art mode, color grade, vinheta, aberração, dither) e propor implementação **original** em Rust/WGSL para o Hestia.
**Nada de código de produção foi criado ou alterado.** Este documento é a única saída.

Convenções de citação:

- Todos os shaders citados como `Arquivo.glsl:linha` estão em `/tmp/opencode/f09/all/` (430 arquivos já decodificados).
- CVars, nomes de recurso e strings de RTTI vêm de `/tmp/opencode/enscape/renderer.strings.txt` e são citados como `strings:linha`.
- "**inferência**" marca conclusão derivada de nomes de recursos/ordem de passes, não de código executado.

---

## Resumo executivo

1. **Não existe `Bloom.glsl`.** O bloom do Enscape é a cadeia genérica `BlurDownsample.glsl` (13 taps + média de Karis) → `BlurUpsample.glsl` (tent 3×3, blend aditivo, lens star opcional), com o céu atenuado a **0,15** (`BlurDownsample.glsl:952`) e composição final dentro do tonemap por `scene*(1−k)+bloom` (`ToneMapping.glsl:1291`). Não há bright-pass/threshold dedicado no dump.
2. **DOF é half-res com classificação por tiles**: `Classify` (tile 16×16, 20 amostras de blue-noise) → `Dilate` (3×3 max/min) → `Presort` (half-res, 8 taps) → `Dof` (49 taps de bokeh, split near/far, cobertura alfa) → `Median` (3×3) → `Upsample` (9 taps + clamp perceptual σ=0,85). `DofCommon.glsl:17` fixa **49** taps e a CoC é a fórmula de lente fina com `COC_FACTOR`.
3. **Motion blur é "McGuire-lite"**: `Classify` (tile 20×20, 20 amostras, codifica direção com sinal dobrado e módulo mínimo) → `Dilate` (3×3) → `Filter` (7 taps, jitter ±4 px, early-out < 0,8 px, reconstrução por "cone" de velocidade + profundidade e `MIRROR_FILTER`).
4. **TAA é o único AA principal**: reprojeção por velocidade (ou por profundidade quando não há vetor), histórico em Catmull-Rom 9 taps, clamp por **AABB de variância com `BB_SIGMA = 1,0`**, e peso do frame novo `α = feedback·w(d²)` com `w(x) = 1 + (0,905x − 1,9)x`. Como `d² = |offset subpixel|² ∈ [0; 0,5]`, `w ∈ [0,276; 1]`: **amostra centrada no texel pesa mais o frame novo** e amostra deslocada pesa mais o histórico (comportamento típico de upscaling) (`TemporalAA.glsl:1481,1653,1658,1676`).
5. **FXAA é o FXAA 3.11 da NVIDIA, literal, com 7 presets** (`Fxaa.glsl:759–845`), usado em cubemap (`CubeFxaa.glsl`) e no realce de seleção (`strings:247438`), não como AA principal do frame.
6. **Upscale**: `CameraData.upsampleFactorSubpixelOffset` carrega `xy` = fator de upscale e `zw` = jitter em pixels; o TAA acumula na resolução de shading e resolve na de saída (`TemporalAA.glsl:1553–1558,1641–1642`). `FsrReactiveMask.glsl` gera máscara reativa **só** a partir de alfa de transparência (`FsrReactiveMask.glsl:52–56`).
7. **Sharpen é um unsharp de 5 taps com sinal invertido**: `out = max(0, c·(1+k) − k·blur4)` (`Sharpening.glsl:82–86`), sem peso de luminância e sem clamp superior — coerente com domínio HDR linear.
8. **Todo o "color grade" mora no `ToneMapping.glsl`**: aberração cromática de 5 taps → bloom → ×30,6 → boost de croma em XYZ → exposição → vinheta → curva de sombras/highlights (`r_tonemapShadows/Highlights`) → ACES (fit de Hill) → HSV (saturação/tonalização) → sRGB → auto-contraste → dither 8-bit (`ToneMapping.glsl:1159–1169,1262–1327`).
9. **Vinheta, aberração e dither não têm shader próprio**; são `#ifdef` do tonemap (`VIGNETTE`, `ABERRATION`, `DITHERING` — `ToneMapping.glsl:1299,1263,1161`).
10. **Não há LUT/CC 3D** em nenhum shader de pós do dump; a "cor" é matriz + HSV + curvas (ver §6). Se o Enscape aplica LUT, é em CPU/asset externo — lacuna L5.
11. **Presets**: enum de qualidade `QUALITY_DEFAULT/HQ/HQ_CAPTURING` (`Composite.glsl:158–160`) e `DENOISER_OFF/AUTO/FULL_RES/CHECKER_BOARD/HALF_RES/HALF_RES_CHECKER_BOARD` (`Composite.glsl:176–181`); a qualidade visual do app é Draft/Low/Medium/High/Capture (`strings:253551`) — o mapeamento exato preset→define é lacuna L6.
12. **Ordem de passe por frame** (inferência com evidência forte): `Composite` (céu + light buffer) → SSAO → DOF → MotionBlur → TAA/upscale → Bloom (pirâmide) → Sharpen → ToneMapping → FXAA → `LinearToSrgbBlit`. Ver §1 para as evidências e para a variante `DofAfterTAA`.

---

## 1. Ordem dos passes

### 1.1 Frame interativo

| # | Passe | Entrada → saída | Evidência |
|---|---|---|---|
| 1 | **Composite** (céu + luz) | `LightBuffer`, `DepthTex`, `SkyboxComposite`/`BackgroundCache` → HDR linear | `Composite.glsl:1582–1628`; céu preenchido onde `depth == FAR` (`:1585`), saída `min(1e9, clamp(...))` (`:1625,1628`) |
| 2 | **SSAO** (3 passes) | depth/normal → AO, upsample | `SSAO.glsl`, `SsaoSpatial.glsl`, `SsaoUpsample.glsl` (nomes de recurso `SsaoMainPassResult`, `SsaoTemporalResult`, `SsaoUpsampled`, `strings:247083–247095`) |
| 3 | **DOF** (5–6 passes) | `DepthTex` → `CocTiles` → `DofPresort` → `DofFilterTemp`/`DofAlpha` → `AfterDof` | `strings:247116–247137`; §3 |
| 4 | **MotionBlur** (3 passes) | `LdrSource`, `VelocityTex0/1` → `VelocityDilated` → `MotionBlurred` | `strings:247099–247109`; §4 |
| 5 | **TAA / upscale** | `CurrentColorTex`, `HistoryColorTex`, `VelocityTex`, `ExposureSampler` → `TempAABufferRender` | `TemporalAA.glsl:1551–1688`; `strings:247039–247050` |
| 6 | **(opcional) NRD/DLSS/FSR** | color+depth+normal+velocity | `NRDWrapper.glsl`, `PrepareNvDenoiserInputs.glsl`, `ReblurTransform.glsl`, `strings:253709` |
| 7 | **Bloom/Glare** (pirâmide) | `HdrScene` → `BloomDownsampled` → `BloomUpsampled` (+ `LensStar`) | `strings:247144–247145`; `BlurDownsample.glsl:967–1042`; `BlurUpsample.glsl:775–800` |
| 8 | **Sharpening** | `Scene` → `AfterSharpening` | `Sharpening.glsl:76–87`; recurso `AfterSharpening` (`strings:246568`); CVar "Sharpening amount to counter TAA/FSR" (`strings:253594`) |
| 9 | **ToneMapping** | `Scene` + `Bloom` + `ExposureTexture` → LDR (+dither) | `ToneMapping.glsl:1206–1327`; recurso `AfterTonemapping` (`strings:246422`) |
| 10 | **FXAA** (se habilitado) | LDR → LDR | `Fxaa.glsl:1068–1071`; `FXAAParams`/`FXAA_PRESET` (`strings:247110–247114`) |
| 11 | **LinearToSrgbBlit** | linear → sRGB para `ViewRenderer::CompositeResult` | `LinearToSrgbBlit.glsl:873–877`; `strings:246421` |

Notas de ordem:

- **Sharpen antes ou depois do tonemap?** O shader não converte espaço de cor e não limita o topo (`Sharpening.glsl:81–86`), e o CVar diz "counter TAA/FSR" (`strings:253594`) ⇒ aplica-se no HDR linear logo após o TAA/upscale, antes do tonemap (**inferência**, confiança média-alta).
- **Bloom antes do tonemap** é certo: o tonemap soma `Bloom` em radiance linear (`ToneMapping.glsl:1291`) e o expoente de exposição vem depois (`:1298`).
- **`LinearToSrgbBlit` é o último**: o TAA compõe em linear e o tonemap já aplica sRGB (`ToneMapping.glsl:1311`), então o blit é usado para alvos que ficaram lineares (vídeo/captura/preview) — `LinearToSrgbBlit.glsl:873–877`.
- **Variante `DofAfterTAA`**: existe um recurso com esse nome (`strings:247134`), logo o DOF pode ser executado **depois** do TAA (para captura/upscale). O TAA tem o define `DOF_DEPTH_DISCARD` (`TemporalAA.glsl:1575`) que **pondera** os vizinhos pela similaridade de alfa (raio de CoC) — sinal de que o caso normal é **DOF antes do TAA**.
- **`Composite.glsl` ≠ composite final.** Ele só junta céu e light buffer e devolve HDR linear; o "composite" de imagem é o `LinearToSrgbBlit`/apresentação. A ordem em `INVENTARIO.md:470` (`… → ToneMapping → Composite → LinearToSrgbBlit`) deve ser lida como "ToneMapping → apresentação", não como `Composite.glsl` depois do tonemap.

### 1.2 Captura

| Modo | Sequência | Evidência |
|---|---|---|
| **Still** | mesmo frame graph, com resolução fixa (`r_fixedRenderingResolution`), sem restmode, e `r_captureOriginalRes` muda a resolução do frame | `strings:252809,252887`; `QUALITY_HQ_CAPTURING` (`Composite.glsl:160`) |
| **Still HDR** | idem + `r_screenshotRawHdr` gera EXR linear separado | `strings:252889` |
| **Camadas (layered)** | GBuffer por camada (`ObjectIds`, `MaterialIds`, `AlphaMask`, `UpscaledDepth`) acumulado em `LayeredAccumulatorComp` + `LayeredAccumulatorOutlines` → PNGs | `LayeredAccumulator.glsl:1999–2002`; `LayeredAccumulatorComp.glsl:1257–1297`; `LayeredAccumulatorOutlines.glsl:1047–1078` |
| **Panorama** | 6/12 faces de cubemap, cada face com `CubeFxaa` (`FXAA_PRESET`), depois `PanoramaStitch`/`PanoramaNormalize` | `CubeFxaa.glsl:1414,1714`; `PanoramaStitch.glsl`; `ARQUITETURA-RUST.md:502`; `strings:247112` |
| **Vídeo** | frame graph normal + `VideoColorConversionApprox` (conversão BT.709/2020) | `VideoColorConversionApprox.glsl` |

O `LayeredAccumulatorOutlines` é o único "outline" de captura: 3×3, limiar de profundidade `mix(0,5; 2,0; z/100)` e `dot(normal) < 0,3`, mais de 2 vizinhos ⇒ cinza 0,5 (`LayeredAccumulatorOutlines.glsl:1060–1074`) — **diferente** do `Outlines.glsl` de viewport (§6.2).

### 1.3 Grafo de dependências (resumo)

```
LightBuffer+Sky ─► Composite ─► HdrScene ─┬─► SSAO ─► (multiply)
                                          ├─► DOF ──► AfterDof ─┐
                                          └─► MotionBlur ───────┤
Depth, Velocity ────────────────────────────────────────────────┴─► TAA ─► (NRD/DLSS/FSR)
                                                                         │
HdrScene ─► BlurDownsample [mips] ─► BlurUpsample [mips] ─► Bloom ─┐     │
LensStar ─────────────────────────────────────────────────────────┤     │
                                                                  ▼     ▼
                                                            Sharpen ─► ToneMapping ─► FXAA ─► sRGB
```

---

## 2. Bloom (+ lens star)

### 2.1 O que é

Um **veiling glare** fisicamente motivado, não um bloom por threshold. A descrição oficial do CVar é "factor to which the light entering the camera is diffused through lens imperfection" (`strings:252807`), e o shader de downsample **atenua o céu** em vez de aplicar limiar: `if (depth == FAR) pixoutput.xyz *= 0.15` (`BlurDownsample.glsl:951–953`).

### 2.2 Downsample — 13 taps com Karis

`BlurDownsample.glsl:967–1037`:

- **Modo barato** (`LOW_QUALITY_FILTER`, flag `params.EX_939357472410371341 == 0`): média dos 4 cantos ±1 texel (`:973–981`).
- **Modo padrão**: 1 central + 4 cantos ±1 + 4 diagonais ±2 + 4 axiais ±2 = **13 taps** (`:997–1029`).
- **Karis average em duas etapas**: cada tap é comprimido por `c/(1 + luma(c)·k)` e a média de cada quarteto é reexpandida pelo par inverso `c/(1 − luma·k)`, com `k = 1e-4` (`Color.glsl:145–156`; uso em `BlurDownsample.glsl:991–1010`).
- Composição: 4 quartetos de 4 taps (centro + 3 externos) são somados com peso `0,125·0,25` por tap (`:1005–1009`), e as 4 diagonais ±1 entram depois com `0,5·0,25` por tap (`:1010`).
- `FIX_INFINITE_FLOATS` sanitiza NaN/Inf para ±65504 (`BlurDownsample.glsl:955–962`; `Color.glsl:83–94`).

Equação efetiva (modo padrão; `K(c)` = Karis), com pesos **não uniformes** resultantes dos quartetos:

```
out = 0,125·K(c)                                  // centro
    + 0,5·(1/4)·Σ_{4 cantos ±1} K(c_i)            // 0,125 cada
    + 0,0625·Σ_{4 axiais ±2} K(c_i)               // b5..b8, 2 quartetos cada
    + 0,03125·Σ_{4 diagonais ±2} K(c_i)           // b1..b4, 1 quarteto cada
```

Soma = `0,125 + 0,5 + 0,25 + 0,125 = 1`. O kernel é mais suave que um box 13-tap: axiais valem 2× as diagonais.

### 2.3 Upsample — tent 3×3 + blend + lens star

`BlurUpsample.glsl:775–800`:

- Tent ponderado: centro ×2, arestas ×1, diagonais ×1, tudo ÷16 (`:779–789`).
- `out = bloomScale · mix(tent, BlendSource[mesmo texel], blendFactor)` (`:790`) — o `blend` vem de `EX_7587853376660307640`, e o fator de escala `EX_16584665529367098480` tem a mesma semântica de `bloomIntensity` usada no tonemap.
- **Lens star** (`ADD_LENSFLARE`): 3 passos (`LENS_FLARE_STEPS = 3`) de "fantasmas" cromáticos com tabelas de cor fixas (`:723–731`), raio crescente `0,85, 1,8, 2,8` e peso radial `1 − min(len,0,5)·2` (`:757–772`); o resultado é multiplicado por `LensStar` amostrado com matriz de rotação (`:772`).
- Texturas de asset: `Enscape/Common/lensstar.png` (`strings:247150`) e `SystemData/Textures/Enscape/Common/Lensflare/sunGlare.xml` (`strings:247050`).

### 2.4 Composição no tonemap

```
scene = scene·(1 − bloomIntensity) + Bloom(uv)      // ToneMapping.glsl:1291
```

Observações críticas:

- É **substituição parcial**, não soma pura: com `bloomIntensity = 1`, a cena desaparece e fica só o bloom. Isso só faz sentido se `Bloom` já contiver a cena borrada (é o caso: o downsample é alimentado pelo HdrScene).
- O mesmo `bloomIntensity` escala a pirâmide (`BlurUpsample.glsl:790`), então há **dupla aplicação** de intensidade — quem calibra precisa saber disso.

### 2.5 Número de mips, raio e limiar

- **Mips**: não determinável do dump (o mesmo par de shaders é reutilizado; o número de níveis vem do frame graph). Lacuna **L1**.
- **Raio**: `BlurUpsampleParams.radius` em texels (`BlurUpsample.glsl:777–778`), com `RADIUS = 1,0` fixo no shader.
- **Limiar**: **inexistente**. O único viés é a atenuação do céu a 0,15 (só nos pipelines compilados com `SKIP_BACKGROUND` — provavelmente o primeiro nível, **inferência**) e a média de Karis, que reduz fireflies.

---

## 3. DOF

### 3.1 Passes

| Passe | Resolução | Trabalho | Evidência |
|---|---|---|---|
| `DofClassify` | 1/16 (tile 16×16) | 20 amostras blue-noise; guarda `maxDepth, maxCoC, minDepth` | `DofCommon.glsl:1`; `DofClassify.glsl:994–1013` |
| `DofDilate` | tiles | 3×3 max de `(maxDepth,maxCoC)` e min de `minDepth` | `DofDilate.glsl:718–727` |
| `DofPresort` | 1/2 | 8 taps em espiral + downsample com separação near/far | `DofPresort.glsl:1353–1383` |
| `Dof` (bokeh) | 1/2 | 49 taps de bokeh, split near/far, cobertura alfa | `Dof.glsl:1355–1399` |
| `DofMedian` | 1/2 | mediana 3×3 (rede de ordenação de 6 elementos) | `DofMedian.glsl:795–820` |
| `DofUpsample` | cheia | recombina sharp + filtered, clamp perceptual, 8 taps extras de cor | `DofUpsample.glsl:1437–1498` |
| `DofIndicator` | cheia | focus peaking durante foco manual | `DofIndicator.glsl:806–822` |

### 3.2 Círculo de confusão (CoC)

`DofCommon.glsl:5–8`:

```
CoC_px = |COC_FACTOR · (focalDepth − z) / (z · (focalDepth − FOCAL_LENGTH))|
CoC_px = min(MAX_KERNEL_RADIUS, CoC_px)                      // DofClassify.glsl:1008
```

- `FOCAL_DEPTH` = distância focal em metros (`strings:252813`: "focal distance value in meters").
- `COC_FACTOR` = `r_dof` / strength ("The depth of field strength", `strings:252791`).
- `MAX_KERNEL_RADIUS` = `r_dofMaxScreenFraction × largura` ("Fraction of the whole screen that is occupied by DOF radius", `strings:252795`).
- `FOCAL_LENGTH` = comprimento focal da câmera (usado só no denominador; `|focalDepth − f|` evita divisão por zero no plano focal).
- **Autofoco é CPU**: `r_dofAutoFocus` (`strings:252797`) e `r_dofAutoFocusSpeed` = "focal adjustment speed in focalDistance² per second" (`strings:252849`). A velocidade quadrática implica convergência mais rápida para objetos distantes (**inferência**). Nenhum shader de autofoco existe ⇒ lacuna **L2**.
- A energia do bokeh usa a PSF de disco: `min(1/(π·r²), 1/(π·0,7071²))` (`DofCommon.glsl:9–12`).

### 3.3 Classify: tiles de 16 px, 20 amostras

`DofClassify.glsl:994–1013`:

- `TILE = 16` (`DofCommon.glsl:1`), tile com stride `16×gl_FragCoord` (`:997`).
- 20 amostras em padrão blue-noise (`:1002–1011`), profundidade linearizada (`:1006`), `CoC` por amostra (`:1007`).
- Saída `vec4(maxZ, maxCoC, minZ, 1)` (`:1013`), com `minZ = max(minZ, 5·focalDepth)` (`:1012`) — impede que um pixel muito próximo "exploda" o raio do tile.

### 3.4 Presort: separa near/far antes do gather

`DofPresort.glsl:1353–1383`:

- Resolve em metade da resolução: `ivec2(2·gl_FragCoord)` (`:1357`), jitter de meio texel (`:1358–1359`).
- 8 taps em espiral `spiral8Pi3` (`:729–737`) com passo `max(1, CoC/3)` (`:1372`) — o espaçamento acompanha o disco (mínimo 1 texel).
- Para cada tap calcula `smoothstep` de profundidade relativa ao tile e acumula **dois** buffers: `wFar·c` e `wNear·c` (`:1373–1382`), depois mistura pelo `smoothstep` do pixel central (`:1383`).
- Banda de separação near/far: `min(2,5; (maxZ − minZ)/2)` — em **metros**, não em pixels (`:1366–1367`); o peso de cada lado é `smoothstep((maxZ − z)/banda)` (`:1346–1352`).
- `presortOut = (signedCoC, psf·w_far, psf·w_near, 1)` (`:1369`), `downsampledOut = (cor, signedCoC)` (`:1383`).

### 3.5 Gather (bokeh): 49 taps

`Dof.glsl:1355–1399`:

- Early-out: `CoC < 2` ⇒ copia o downsampled (`:1365–1373`).
- Kernel fixo de **49** pontos em 4 anéis (1 + 8 + 16 + 24) com raio crescente codificado no `.z` do tap (`DofCommon.glsl:17–18`). A orientação do kernel é dada por uma **matriz 2×2 vinda da CPU** (`DofParams.kernelMatrix`), não por ruído no shader.
- Raio de amostragem: `offset = CoC · kernelMatrix · tap.xy` em pixels (`:1379`), então o kernel cresce com o disco e o número de taps é fixo (não há subdivisão adaptativa).
- O fator `3,0/CoC` (`:1377`) normaliza a **cobertura** do tap: `saturate(|CoC_amostra| · 3/CoC − anel + 1)` (`:1384`), e amostras fora da tela são zeradas (`:1385–1388`).
- Separação near/far: o acumulador `near` recebe `×2` quando a amostra é far (`signedCoC ≥ 0`, `:1391`); a cobertura por anel é `saturate(|CoC|·passo − anel + 1)`, elevada ao cubo no primeiro anel (`:1346–1354`).
- **Cobertura alfa**: `alphaOut = saturate(accNear.a / (psf(CoC) · 49))` (`:1398`) — mede quanto do disco foi realmente coberto pelo lado near; `filteredOut = mix(farColor, nearColor, alphaOut)` (`:1399`).
- `1e-6` de bias cruzado entre os acumuladores para nunca dividir por zero (`:1394–1395`).

### 3.6 Median e upsample

- **Median**: se `tileCoC < 2` passa direto; senão mediana 3×3 com rede de ordenação reaproveitada (`DofMedian.glsl:795–820`).
- **Upsample** (`DofUpsample.glsl:1437–1498`):
  - `sharp`: 8 taps em 3×3 com rotação por pixel escolhida entre **4 matrizes** `params.rot4[(x%2) + (y/2)%2]` (`:1463,1468–1471`).
  - `blend = mix(4,3,CoC)`, `blendFar = mix(3,2,CoC_tile)` e correção por diferença de profundidade (`:1452–1455`).
  - `blendFinal = mix(blend, blendFar, alpha)` e depois `mix(blendFinal, 1, saturate(2,5 − CoC_tile))` (`:1455–1456`).
  - **Clamp perceptual opcional** (`params.EX_7878522322151177719 == 1`): média e σ de um 3×3 no buffer downsampled, `lo/hi = μ ∓ 0,85σ` (`:1478–1490`) — mesmo `BB_SIGMA = 0,85` do TAA, aplicado no espaço de cor.
  - Gate de trabalho: só faz o 9-tap extra se `blend > 0,01 && CoC_tile > 0,2 && 2·CoC > 0,4` (`:1465`).
  - Saída `mix(filtered, sharpReconstruído, saturate(blend))` (`:1498`).

### 3.7 Focus peaking (DofIndicator)

`DofIndicator.glsl:806–822`: banda de ±8% em torno da distância de foco (`:816`), cor `(0,9, 0,88, 0,85)` atenuada por `exp(−200·|Δz|/z)` (`:819`) e por `(1 − fade)` do parâmetro (`:821`). É UI, não faz parte da imagem final.

---

## 4. Motion blur

### 4.1 Vetores e classificação

`MotionBlurClassify.glsl:915–945`:

- Tile de **20×20** (`:915`), 20 amostras blue-noise (`:925–936`).
- Lê `VelocityTex` já em NDC/frame, negado (`:928`), escolhe a **maior magnitude** (`:931–935`) e guarda a **menor** (`:930`).
- Codifica direção com sinal dobrado para caber em [0,1]: `dir = 0,5·v + 0,5` com `if (dir.y < 0) dir = −dir` (`:938–943`), e `.z = saturate(maxBlurPx · |minVel| · largura / shutter)` (`:944`).
- `params.vec2` é a resolução de shading (`:927,944`), `shutter` é `shutterAngle/360` em px (`strings:252873`; `EX_11462479762842135922`), `maxBlurPx` é `r_motionBlurScreenFraction` (`strings:252883`).

### 4.2 Dilate

3×3 tomando a **maior** magnitude e o **menor** `.z` (`MotionBlurDilate.glsl:694–713`) — o `.z` mínimo é o "quanto o vizinho menos se moveu", usado como teste de oclusão.

### 4.3 Filtro (reconstrução)

`MotionBlurFilter.glsl:966–1050`:

- Lê o tile com jitter de até **±4 px** e fator `8,0` (`:969–970`).
- `dir = (2·x − 1, y)` desfaz o sinal dobrado (`:972`); `pixels = dir · shutterPx` (`:973–974`), `minPixels = z · shutterPx` (`:975`).
- **Early-out** se `|pixels| ≤ 0,8` px (`:976–985`).
- **Caminho barato** (padrão, quando `|pixels| − minPixels < 1`): **7 taps** em caixa ao longo da velocidade (3 por lado + centro, `:986–1006`), com offset inicial aleatório `ξ ∈ [0,1)` (`:989`) e passo `dir/3` (`:995–997`) — **sem** peso de profundidade nem cone.
- **Caminho caro** (streak longo, com `SAMPLE_DEPTH_WEIGHTING`): reconstrução de cone (McGuire 2012, simplificada):
  - `cone(t, vis) = saturate(scale·vis − max(t − 1, 0))`, `scale = 3/|pixels|` (`:958–964`, escala em `:1021`).
  - `vis = saturate(0,5 + vec2(−0,1, +0,1)·(lenSample − lenCenter))` (`:953–957`) — aceita vizinho que se move parecido.
  - `neighborhood rejection` = `dot(vis, cone)` (`:964`), com `z` de cada amostra e teste de sinal `z_c − z_s` (`:1012–1049`), o que evita "smear" de fundo sobre objeto próximo.
  - `MIRROR_FILTER` (`:1035–1040`): se as duas amostras espelhadas empataram em profundidade, força peso igual nas duas — remove costura no centro.
- Normalização `/(6+1)` e rejeição de NaN (`:1006`).

### 4.4 Qualidade

- Blur máximo por `r_motionBlurScreenFraction` (`strings:252883`) e `r_motionblur` como escala global (`strings:252885`).
- Shutter por `r_motionblurShutterAngle` (percentual de 360°, `strings:252873`).
- Sem passes temporais/reprojeção; é um blur de 1 quadro ⇒ **não** corrige "strobing" em capturas com shutter longo.
- Custo: ~29 leituras de velocidade nos tiles (20 classify + 9 dilate) + 7 taps por pixel com blur.

---

## 5. AA / TAA / upscale

### 5.1 Jitter e resolução de shading

- `CameraData.upsampleFactorSubpixelOffset` = `vec4(fatorX, fatorY, jitterX, jitterY)`; `xy` é o fator de upscale (≥1) e `zw` o offset subpixel do frame (`DofIndicator.glsl:809`: `gl_FragCoord / factor.xy`; `TemporalAA.glsl:1555`: `texCoord·size − offset.zw`).
- Jitter é aplicado na projeção (a cena é rasterizada deslocada) e **removido** no TAA por `floor(pos) + 0,5` (`TemporalAA.glsl:1555–1558`).
- `SHADING_RES` permite escalar a reprojeção por `params.vec2` (`TemporalAA.glsl:1641–1642`).
- CVars: `r_tempAa` (`strings:252811`), `r_tempAaRadius` ("scales the jitter pattern", `strings:252801`), `r_tempAaSampleCount` ("number of samples in the sampling pattern", `strings:252805`), `r_tempAaFeedback` ("factor of the new frame mixed into the clamped history", `strings:252799`).

### 5.2 TAA — estrutura

`TemporalAA.glsl:1551–1688`:

1. **Amostra atual** com snap em texel e remoção do jitter (`:1553–1559`).
2. **Compressão opcional dos samples** (`TONEMAP_SAMPLES`): `c/(1 + luma(c)·e)` antes de acumular e o par inverso `c/(1 − luma(c)·e)` na saída, com `e = 70·texel(ExposureSampler)` (`:1509–1521,1500,1683`; funções em `Color.glsl:145–156`). Objetivo: comprimir fireflies para o clamp de variância não cortar energia.
3. **Estatísticas de 8 vizinhos + centro** de cor e cor² (`:1562–1589`); com `DOF_DEPTH_DISCARD` cada vizinho é ponderado pela similaridade de alfa (raio de CoC): `w = (1 − |Δα|/max(α,1))²` (`:1534–1537,1575–1581`).
4. **Reprojeção**: `uv − velocity` (`:1626`); sem vetor, reprojeta por `invViewProj·(NDC, z)` (`:1628–1634`). Se `uv` sai de [0,1], devolve a cor atual e **reinicia** o histórico (`:1636–1639`).
5. **Histórico**: Catmull-Rom 9 taps com pesos cúbicos e `max(0, …)` (`:1646`; função em `:974–1002`).
6. **Clamp**: AABB de variância `μ ± BB_SIGMA·σ`, `BB_SIGMA = 1,0` (`:1481,1658–1665`). Não é min/max: é 1 desvio-padrão, o que preserva detalhe de alto contraste mas aceita ghosting curto.
7. **Peso**: `α = feedback · w(d²)` com `w(x) = 1 + (0,905x − 1,9)x`, `x = saturate(d²)` e `d² = |offset subpixel|² ∈ [0; 0,5]` (`TemporalAA.glsl:1653,1557`; `TemporalUpscaleCommon.glsl:13–29`). Como `w` é **sempre positiva** e decrescente nesse intervalo, `w ∈ [0,276; 1]` e `α ∈ [0,276·feedback; feedback]`: amostra centrada no texel ⇒ ~`feedback` de frame novo; amostra no canto do texel ⇒ só ~28% disso. O anti-ghosting real vem do clamp do passo 6.
8. **Feedback por luminância** (`LUMABASED_FEEDBACK`): se a diferença de luma entre histórico clampado e atual é grande, `α` sobe (`:1666–1669`).
9. **Vídeo-texturas** (`MASK_VIDEOTEXTURES`): identifica pixels de vídeo pelo material e reduz σ em 25%, além de `α += 0,1·mascarado` (`:1595–1598,1614–1622,1672–1674`). CVar `r_tempAaMaskVideoTextures` 1 = só HQ-capturing, 2 = sempre (`strings:252793`).
10. **Saída**: desfaz o tonemap opcional e clampa em ±65504 (`:1683`).

### 5.3 Máscara reativa (FSR/DLSS)

`FsrReactiveMask.glsl:40–58`:

```
FragColor = 0
if (MAC_CLOUD_WORKAROUND && depth == FAR) FragColor = 0.2       // :44–49
if (ALPHA_OPACITY && depth < alphaDepth)                        // :52
    FragColor = mix(0, 0.9, pow(alpha, 0.1))                    // :54–55
```

Isto é **tudo**: a reatividade vem de transparência alfa, não de velocidade nem de luminância. `pow(α, 0,1)` mapeia α=0,1 → ~0,79 (quase totalmente reativo), α=1 → 1.

### 5.4 FXAA

- Implementação **FXAA 3.11 (NVIDIA)**, presets 10–16 (`Fxaa.glsl:759–845`): limiar de borda `1/8`, mínimo `1/12…1/32`, busca 2–32 passos, subpixel 1 com cap 2/3–3/4.
- Luma `= g·(0,587/0,299) + r` (`:845–847`), i.e., luma perceptual só com R e G (ignora B) — herança do FXAA original.
- `FXAA_SRGB_ROP` converte sRGB→linear para medir contraste (`:851–864`), logo **roda em LDR**.
- Uso: cubemap (`CubeFxaa.glsl:1414`) e realce de seleção (`HighlightFxaa`, `strings:247438`). No frame principal o AA é TAA/upscaler.

### 5.5 Sharpening (contra TAA/FSR)

`Sharpening.glsl:76–87`:

```
blur4 = 0,25·(c(x+1) + c(x−1) + c(y+1) + c(y−1))
out   = max(0, c·(1 + k) − k·blur4)          // k = params.amount
```

Sem detecção de borda, sem peso de luma, sem clamp superior. Um único float de parâmetro (`Sharpening_Interface.glsl:56`). `k` alto ⇒ halos, por isso o CVar é "amount to counter TAA/FSR" e não "nitidez criativa" (`strings:253594`).

---

## 6. Sharpen / outlines / art mode / color

### 6.1 Cadeia de cor do tonemap (a "grade" real)

`ToneMapping.glsl:1206–1327`, na ordem exata:

| Etapa | Fórmula | Linha |
|---|---|---|
| **Aberração** (5 taps) | deslocamento radial `(uv−0,5)·(1 − ((i−2,5)/5)·k)`, `i = 0…4`; pesos por canal de uma tabela fixa aplicada como `.zyx` (leque espectral R↔B, soma 1) | `1263–1272` |
| **Bloom** | `c·(1 − bloomIntensity) + Bloom` | `1291` |
| **Escala** | `c·30,6` (constante `EX_459252203544729681`; o clamp ±65504 pertence ao lado da **escrita**) | `1294` (chamada; produto em `728–738`); `Color.glsl:3–4,83–94` |
| **Boost de croma** | `XYZ = M·c`; `XYZ.xy ·= 0,6 + 0,4·smoothstep(−0,15; 0,2; XYZ.xy)`, volta com `M⁻¹` | `1295–1297`; `Color.glsl:134–143` |
| **Exposição** | `c ·= exposure` | `1298` |
| **Vinheta** | `v = 1 − smoothstep(inner, outer, |2·(uv−0,5)·aspecto|)`; `c ·= v` | `1300–1301`; `1190–1194` |
| **Sombras/highlights** | `g = mix(c, luma(c), 0,75)`; `r = 1 − shadows·0,7·√(1−e^{−3g}) + highlights·3,5·e^{−30g}`; `c ·= max(r,0)` | `1196–1204` (params.y em `1201`, params.x em `1203`); CVars `r_tonemapShadows/Highlights` (`strings:252863`) |
| **ACES** | fit de S. Hill: `M_ACEScg · (v(v+0,0245786)−0,000090537) / (v(0,983729v+0,432951)+0,238081) · M_sRGB`, com `v = 2·c` | `1171–1189` (matrizes `1171–1178`, fit `1179–1184`, `×2,0` em `1187`) |
| **HSV grade** | `mix(c, c·gain, w)` em HSV + `S ·= saturação` | `1309`; `Color.glsl:218–225` |
| **sRGB** | curva exata (`0,0031308`, 12,92, 1,055, 2,4) | `1311`; `Color.glsl:71–82` |
| **Auto-contraste** | remapeia `[preto, branco]` das percentis 0,1%/0,03% para `[0,1; 0,9]` | `1314–1320` |
| **Dither** | `floor(c·256 + n)/255`, `n ∈ [−1,1]³` por hash de pixel | `1159–1169` |

Notas:

- A "saturação" do HSV (`Color.glsl:223`) é multiplicativa em `S`; `w` mistura o ganho por canal.
- **Não há LUT 3D/1D** em nenhum shader do dump; a curva "cinematográfica" é a soma de ACES + curva de sombras/highlights.
- **A dither é feita no tonemap**, e o `LinearToSrgbBlit` **não** ditheriza (`LinearToSrgbBlit.glsl:873–877`) — bom: quem passar por blit precisa ditherizar antes.
- `BayerDither.glsl:3–10` (matriz 8×8 padrão, 0…63) é usado por *dithering espacial de geometria/volumetria* — `GrassPosition.glsl:3284` (vegetação) e `Fog.glsl:9932` (raymarch) — **não** no pós.

### 6.2 Outlines de viewport

`Outlines.glsl:1470–1540`:

```
plano = (n, dot(n, p))
dist  = |dot(plano, q) − plano.w| / (|p.z|·|offset| + 1e-6)     // :1510
dist *= (dist < 0,003) ? exp(1e6·(saturate(dot(n·n')) − 1)) : 1 // :1520–1521
edge   = dist > 5e-4 || dot(n, n') < 0,8                        // :1495–1496,1530–1531
if edge: factor = min(factor, saturate(|offset| − width/2))      // :1534
out = scene·factor                                              // :1540
```

- `DIAMETER` default 1 ⇒ **4 amostras** em caixa 2×2 (laços `0…DIAMETER`, `:1450,1500–1507`).
- Exclui `MATERIAL_SUBSURFACE` e `MATERIAL_GROUND_GRASS` (`:1485–1489`).
- `exp(1e6·(dot−1))` é um pseudo-step: qualquer quase-perpendicularidade vira borda dura.
- CVar `r_outlines` (`strings:253058`).

### 6.3 Art mode

15 shaders, pipeline compute próprio:

1. `ArtModeExtractSurfaces` → `FillSBuffer` (SBuffer em shared memory) → `FilterSBuffer` / `NormalizeSurfaces` (`ArtModeFilterSBuffer.glsl:866`).
2. `ArtModeContour` (linhas de contorno com `GLASS_TRANSPARENT`, `:2839–2862`), `DownsampleContourLines`, `AccumulateExtendedLines`, `NormalizeExtendedLines`, `BlendContourLines` (2 entradas em `:1637,1707`).
3. `ArtModeDrawHatching` (aquarela/hatching; 3 camadas, `SBuffer`, `HATCHED_SHADOWS`, supressão de flicker, `:2832–2912`), `DrawWatercolor`, `DrawWatercolorBleeding`.
4. `ArtModePostProcess`: `cor = contorno · shading` após grade HSV (`ArtModePostProcess.glsl:1004–1014`).

Modos: `MODE_SKETCH = 1`, `MODE_WATERCOLOR = 2`; paletas `PEN/PENCIL/COLORED_PENCIL`; larguras `NONE/THIN/MEDIUM/THICK` (`ArtMode_Interface.glsl:78–86`); intensidade `NONE/LOW/MEDIUM/HIGH` (`:72–75`).

### 6.4 Color.glsl — biblioteca de cor

Funções reutilizáveis (úteis como referência de *comportamento*, não para copiar):

| Função | Fórmula | Linha |
|---|---|---|
| ACES aprox. (Narkowicz) | `x(2,51x+0,03)/(x(2,43x+0,59)+0,14)` | `6–32` |
| Inversa da ACES aprox. | forma fechada | `33–40` |
| Reinhard / inversa | `x/(1−x)`, `x/(1+x)` | `41–48` |
| γ 2,2 / 1/2,2 | `pow` | `49–64` |
| sRGB encode/decode | piecewise exato | `65–82` |
| clamp ±65504 ·30,6 | HDR clamp | `83–110` |
| luma Rec.601 | `0,299/0,587/0,114` | `111–118` |
| RGB↔HSV | padrão | `119–133` |
| Rec.709→XYZ / XYZ→sRGB | matrizes D65 | `134–143` |
| compressão de luma (Karis) | `c/(1+luma·k)` e inversa `c/(1−luma·k)` | `145–156` |
| pack/unpack RGBE-ish | `frexp/ldexp`, bit 0x80 = alfa | `157–185` |
| "heatmap" de debug | HSV com `0,66·(1−t)` | `186–193` |
| rampa polinomial (7 coef.) | `c0+t(c1+t(…))` | `194–204` |
| HSV grade (usada no tonemap) | ver §6.1 | `218–225` |

---

## 7. Custo e presets

### 7.1 Contagem de trabalho por pixel (frame 1080p, sem contar SSAO/RT)

| Estágio | Amostras/pixel | Observação |
|---|---:|---|
| DOF classify | 20 / 256 px (tile 16²) | `DofClassify.glsl:998` |
| DOF presort | 8 (half-res) | `DofPresort.glsl:1360` |
| DOF bokeh | **49** (half-res) | `DofCommon.glsl:17` |
| DOF median | 9 (half-res) | `DofMedian.glsl:795–820` |
| DOF upsample | 9 + 8 (opcional) | `DofUpsample.glsl:1468–1490` |
| MB classify | 20 / 400 px (tile 20²) | `MotionBlurClassify.glsl:915` |
| MB filter | 7 (+2 de profundidade no caminho caro) | `MotionBlurFilter.glsl:986–1035` |
| TAA | 9 cor + 9 prof + 9 histórico (Catmull) | `TemporalAA.glsl:1566,1600,1646` |
| Bloom | 13 por nível de down + 9 por nível de up | `BlurDownsample.glsl:997–1029`; `BlurUpsample.glsl:779–789` |
| Tonemap | 5 (aberração) + 1 bloom + 1 dither | `ToneMapping.glsl:1263–1272` |
| FXAA | 5 + 2·(4…32) + 9 | `Fxaa.glsl:789–1071` |

Estimativa relativa (não medida; ordem de grandeza, 1080p, 1 GPU integrada):

| Passe | % do pós | Comentário |
|---|---:|---|
| DOF (todos) | ~45% | 49 taps half-res + 17 full-res dominam |
| TAA | ~20% | Catmull 9 taps + 18 fetches |
| Bloom | ~15% | depende de mips (L1) |
| MB | ~10% | early-out barateia cena parada |
| Tonemap/grade | ~7% | 5 taps de aberração |
| Sharpen/FXAA | ~3% | FXAA só se ligado |

### 7.2 O que muda por preset (evidência)

| Recurso | Draft | Medium | High | Ultra | Capture |
|---|---|---|---|---|---|
| Denoiser | `DENOISER_OFF/AUTO` | `AUTO` | `FULL_RES` | `FULL_RES`/`RELAX` | `DENOISER_FULL_RES` |
| TAA | pode desligar (`r_tempAa`) | on | on | on | on, `HQ_CAPTURING` |
| DOF | `r_dof=0` | meio | cheio | cheio | cheio + `AfterDof` |
| Bloom | `r_bloomIntensity=0` | baixo | médio | alto | igual High |
| Outlines | off | off | on | on | on |
| Upscale | fator alto (≥1,5×) | ~1,5× | ~1,25× | ~1,0–1,25× | 1,0× |
| FXAA | possível | — | — | — | cubemap (panorama) |

Fontes: `Composite.glsl:158–160,176–181`; `r_dof` (`strings:252791`); `r_bloomIntensity` (`strings:252807`); `r_tempAa` (`strings:252811`); `r_subsampleAutomatic` (`strings:252779`); `r_restmode` (`strings:253016`); preset de DLSS 0–7 (`strings:253710`); qualidade visual Draft/Low/Medium/High/Capture (`strings:253551`) e rótulos Draft/Medium/High/Ultra (`strings:247622–247631`).

> **Lacuna L6:** o dump não traz a tabela preset→define; o que existe são CVars independentes. A coluna acima é reconstrução por CVar, não por binário.

### 7.3 v1 × v2 (escopo do Hestia)

| Item | v1 | v2 |
|---|---|---|
| Histograma + auto-exposição + auto-contraste | ✅ | — |
| Tonemap ACES-fit + grade HSV + vinheta + dither | ✅ | LUT/CC 3D |
| Bloom (pirâmide com N níveis conforme orçamento + tent) | ✅ | lens star/lens flare |
| Sharpen (unsharp HDR) | ✅ | sharpening adaptativo por contraste |
| DOF (CoC + gather half-res 33 taps + clamp) | ✅ (still) | 49 taps, bokeh catadióptrico, autofoco preditivo |
| Motion blur | ❌ (still não precisa) | ✅ vídeo |
| TAA | ✅ (ainda que sem histórico em still) | reprojeção + FSR/DLSS/XeSS |
| FXAA | ❌ | ✅ como fallback sem TAA |
| Outlines | ✅ (opcional, Arestas) | estilos |
| Art mode | ❌ | ✅ (sketch/watercolor) |

Justificativa: still de arquitetura não tem movimento; DOF e bloom são o que "vende" a imagem. Ver `PLANO-EXECUCAO.md:38` (F4 = pós + still + galeria) e `ARQUITETURA-RUST.md:125` (`render-post` = auto-exposição, tonemap, bloom, grade, dither, encode).

---

## 8. Mapa Enscape → Hestia (v1/v2)

| Enscape | Comportamento a reproduzir | Hestia (crate/módulo) | v1/v2 |
|---|---|---|---|
| `ToneMapping.glsl` (grade) | ACES-fit + curva shadows/highlights + HSV + vinheta + dither 8-bit | `render-post::tonemap` | v1 |
| `AutoExposure.glsl` + `Histogram.glsl` | 64 buckets log2 (passo 0,03 EV, offset 0,556), percentil 0,1%/0,03%, adaptação `exp2` com aceleração 3,75× ao escurecer, clamp 1,5 EV | `render-post::exposure` | v1 |
| `BlurDownsample`+`BlurUpsample`+`ToneMapping:1291` | bloom 13-tap Karis + tent, `scene·(1−k)+bloom` | `render-post::bloom` | v1 |
| `Sharpening.glsl` | unsharp 5 taps `c(1+k) − k·blur4` | `render-post::sharpen` | v1 |
| `Dof*.glsl` | classificação por tile + gather 49 taps + clamp σ | `render-post::dof` | v1 (reduzido) / v2 (completo) |
| `DofIndicator.glsl` | focus peaking | `render-post::dof::indicator` | v2 (UI de foco) |
| `MotionBlur*.glsl` | classificar/dilatar/filtrar com cone | `render-post::motionblur` | v2 |
| `TemporalAA.glsl` | AABB de variância + Catmull + feedback | `render-post::taa` | v2 (v1 sem histórico) |
| `Fxaa.glsl` | FXAA 3.11 (reescrever, ver §11) | `render-post::aa::fxaa` | v2 |
| `FsrReactiveMask.glsl` | máscara reativa por alfa | `render-post::upscale::reactive` | v2 |
| `Outlines.glsl` | borda por plano+normal, largura em px | `render-raster::edges` (precisa normal/depth) | v1 opcional |
| `Color.glsl` | helpers de cor (sRGB, ACES, HSV, luma) | `render-core::color` | v1 |
| `ArtMode*.glsl` | sketch/watercolor | `render-post::art` | v2 |
| `LayeredAccumulator*` | camadas EXR/IDs | `render-post::layers` | v2 |
| `CubeFxaa` | AA de face de cubemap | `render-post::aa::cube` | v2 (panorama) |
| `LinearToSrgbBlit` | encode final sem dither | `render-post::encode` | v1 |
| `BayerDither` | dither de geometria (LOD/alpha) | `render-raster::dither` | v2 |

Regra de arquitetura respeitada: `render-post` não importa `render-atmosphere` nem `render-service` (`ARQUITETURA-RUST.md:134–135`); o frame graph que ordena os passes vive em `render-service` (`:126`).

---

## 9. Proposta de implementação original (Rust/WGSL)

### 9.1 Estrutura do crate `render-post`

```
crates/render-post/src/
├── lib.rs              // PostPipeline: nós do frame graph + params
├── params.rs           // ToneParams, BloomParams, DofParams, TaaParams...
├── exposure.rs         // histograma + adaptação (compute)
├── tonemap.rs          // tonemap.wgsl + grade
├── bloom.rs            // downsample.wgsl + upsample.wgsl
├── dof.rs              // coc_tile.wgsl, presort.wgsl, gather.wgsl, median.wgsl, upsample.wgsl
├── motionblur.rs       // classify.wgsl, dilate.wgsl, filter.wgsl
├── taa.rs              // taa.wgsl (+ history ping-pong)
├── aa.rs               // fxaa.wgsl (implementação própria), smaa opcional
├── sharpen.rs
├── edges.rs            // outlines
└── encode.rs           // sRGB/EXR/PNG, dither
```

Todos os passes em `wgpu` compute (8×8) salvo tonemap/FXAA, que podem ser fragment full-screen. Sem `#[cfg(target)]` — `render-post` é o crate mais portátil (`ARQUITETURA-RUST.md:159`).

### 9.2 Ordem no frame graph (v1)

```
composite(sky + light) → ssao → dof → bloom.down ×N → bloom.up ×N
                        → sharpen → tonemap → encode
```

v2 insere `motionblur` antes do `taa`, e `taa` antes do `bloom`; **bloom continua antes do sharpen** (C14):

```
... → dof → motionblur → taa → bloom → sharpen → tonemap → fxaa → encode
```

> **Ordem canônica (C14).** A v1 e a v2 usam **bloom → sharpen → tonemap**. A formulação anterior da v2
> (`sharpen → bloom`) inverte a ordem do Enscape e da v1 e foi corrigida. FXAA só existe na v2 (fallback sem TAA);
> na v1 o caminho termina em `tonemap → encode`.

Cada nó declara `reads`/`writes` de textura para o frame graph do `render-service` fazer aliasing de memória (o Enscape reusa `DofFilterTemp`, `CocTilesPingPong` — `strings:247122–247135`).

### 9.3 Parâmetros (Rust)

```rust
#[repr(C)] #[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct ToneParams {
    pub exposure: f32,           // multiplicador linear (1/(1.2·2^EV))
    pub bloom: f32,              // 0..1
    pub vignette: [f32; 4],      // inner, outer, aspect_x, aspect_y
    pub grade_gain: [f32; 4],    // rgb gain, w = mistura
    pub saturation: f32,
    pub shadows: f32,            // 0..1 (r_tonemapShadows)
    pub highlights: f32,         // 0..1 (r_tonemapHighlights)
    pub aberration: f32,         // px no canto
    pub dither: f32,             // 0 = off
    pub contrast_black: f32,     // percentil 0.1%
    pub contrast_white: f32,     // percentil 0.03%
    pub _pad: [f32; 3],
}

#[repr(C)] #[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct DofParams {
    pub focal_depth: f32,        // m
    pub coc_strength: f32,
    pub focal_length: f32,       // m
    pub max_radius_px: f32,
    pub rot4: [[f32; 4]; 4],     // 4 matrizes 2x2: rotação por quadrante de pixel
    pub kernel: [[f32; 4]; 2],   // matriz do gather (presort) + escala
    pub quality: u32,            // 0 = 17 taps, 1 = 33, 2 = 49
    pub clamp_sigma: f32,        // 0 = off, 0.85 default
}
```

### 9.4 WGSL — CoC e classificação de tile

```wgsl
fn coc_px(z: f32, p: DofParams) -> f32 {
  let d = p.focal_depth - z;
  let denom = max(z * (p.focal_depth - p.focal_length), 1e-6);
  return min(p.max_radius_px, abs(p.coc_strength * d / denom));
}

@compute @workgroup_size(8, 8)
fn coc_tile(@builtin(global_invocation_id) gid: vec3<u32>) {
  let base = vec2<i32>(gid.xy) * 16;
  var max_z = 0.0; var max_coc = 0.0; var min_z = 1e9;
  for (var i = 0u; i < 20u; i++) {
    let o = vec2<i32>(floor(fract(vec2<f32>(f32(i) * 0.7548777, f32(i) * 0.5698403)) * 16.0));
    let z = linear_depth(textureLoad(depth, base + o).r);
    let c = coc_px(z, P);
    max_z = max(max_z, z);
    max_coc = max(max_coc, c);
    min_z = min(min_z, z);
  }
  min_z = max(min_z, P.focal_depth * 5.0);
  textureStore(coc_tiles, vec2<i32>(gid.xy), vec4(max_z, max_coc, min_z, 1.0));
}
```

O padrão `0,7548777 / 0,5698403` (R2) substitui o blue-noise do Enscape: é determinístico, não precisa de textura de ruído e distribui melhor que grade.

### 9.5 WGSL — gather de bokeh com cobertura (33 taps v1 / 49 v2)

```wgsl
// anéis com 1, 8, 24 (v1) ou 1, 8, 16, 24 (v2) taps; r = raio normalizado do anel
const TAPS: array<vec3<f32>, 33> = TAPS_33;

@fragment fn dof_gather(in: VsOut) -> @location(0) vec4<f32> {
  let px = pixel_of(in.uv);
  let c0 = textureLoad(coc_tiles, px / 16, 0);       // (maxZ, maxCoC, minZ)
  let coc = coc_px(linear_depth(textureLoad(depth, px).r), P);
  if (coc < 2.0) { return textureLoad(color_half, px / 2, 0); }

  let step = 3.0 / coc;
  let rot = rot4(px);                                 // rotação 4x4 por tile
  var far = vec4(0.0);
  var near = vec4(0.0);
  for (var i = 0u; i < 33u; i++) {
    let t = TAPS[i];
    let pos = px / 2 + vec2<i32>(rot * t.xy * step);
    if (any(pos < vec2<i32>(0)) || any(pos >= size_half)) { continue; }
    let pre = textureLoad(presort, pos, 0);           // (signedCoC, psf*wFar, psf*wNear)
    let cov = saturate(abs(pre.x) * step - t.z + 1.0);
    let c = textureLoad(color_half, pos, 0);
    far  += pre.y * cov * c;
    near += pre.z * cov * c * select(1.0, 2.0, pre.x >= 0.0);
  }
  let psf = min(1.0 / (PI * coc * coc), 2.0 / PI);    // disco de raio 1/sqrt(2)
  let a = saturate(far.a / (psf * 33.0));
  let far_c = far.rgb / max(far.a, 1e-6);
  let near_c = near.rgb / max(near.a, 1e-6);
  return vec4(mix(far_c, near_c, a), 1.0);
}
```

Diferenças propositais em relação ao Enscape: (a) `psf` é calculada por pixel, não herdada do tile; (b) a cobertura é normalizada por 33 em vez de 49 (`DofCommon.glsl:17`); (c) o peso de cobertura usa `saturate(|CoC|·passo − anel + 1)` sem o `pow(...,3)` do primeiro anel (`Dof.glsl:1346–1354`), o que reduz o "anel duro" em disco pequeno.

### 9.6 WGSL — bloom (down/up)

```wgsl
// 13 taps: centro + 4 cantos +-1 + 4 diagonais +-2 + 4 axiais +-2
const OUTER: array<vec2<f32>, 12> = array(
  vec2(-1,-1), vec2(1,-1), vec2(-1,1), vec2(1,1),
  vec2(-2,-2), vec2(2,-2), vec2(-2,2), vec2(2,2),
  vec2(-2,0), vec2(2,0), vec2(0,-2), vec2(0,2),
);

fn karis(c: vec3<f32>) -> vec3<f32> {
  return c / (1.0 + luma(c) * 1e-4);
}

@fragment fn bloom_down(in: VsOut) -> @location(0) vec4<f32> {
  let t = texel_size(src);
  // pesos derivados dos quartetos do Enscape: centro 0.125, axiais 0.0625,
  // diagonais ±2 0.03125, cantos ±1 0.125 (soma 1)
  var acc = karis(textureSampleLevel(src, samp, in.uv, 0.0).rgb) * 0.125;
  for (var q = 0u; q < 4u; q++) {
    acc += karis(textureSampleLevel(src, samp, in.uv + OUTER[q] * t, 0.0).rgb) * 0.125;      // ±1
    acc += karis(textureSampleLevel(src, samp, in.uv + OUTER[4u + q] * t, 0.0).rgb) * 0.03125; // ±2 diag
    acc += karis(textureSampleLevel(src, samp, in.uv + OUTER[8u + q] * t, 0.0).rgb) * 0.0625;  // ±2 axial
  }
  return vec4(acc, 1.0);
}

@fragment fn bloom_up(in: VsOut) -> @location(0) vec4<f32> {
  let t = texel_size(src) * radius;
  var tent = 2.0 * textureSampleLevel(src, samp, in.uv, 0.0);
  tent += textureSampleLevel(src, samp, in.uv + vec2( t.x, 0.0), 0.0);
  tent += textureSampleLevel(src, samp, in.uv + vec2(-t.x, 0.0), 0.0);
  tent += textureSampleLevel(src, samp, in.uv + vec2(0.0,  t.y), 0.0);
  tent += textureSampleLevel(src, samp, in.uv + vec2(0.0, -t.y), 0.0);
  tent *= 2.0;
  tent += textureSampleLevel(src, samp, in.uv + vec2( t.x,  t.y), 0.0);
  tent += textureSampleLevel(src, samp, in.uv + vec2(-t.x, -t.y), 0.0);
  tent += textureSampleLevel(src, samp, in.uv + vec2(-t.x,  t.y), 0.0);
  tent += textureSampleLevel(src, samp, in.uv + vec2( t.x, -t.y), 0.0);
  tent /= 16.0;
  let blended = mix(tent, textureLoad(blend_src, pixel_of(in.uv), 0).rgb, blend);
  return vec4(bloom_scale * blended, 1.0);
}
```

Proposta de política (diferente do Enscape): **threshold suave em luminância** antes do primeiro down (`luma > knee` com janela `smoothstep(knee, knee·2, luma)`), para que o bloom não "lave" branco de parede; e composição **aditiva** `c + bloom·k`, em vez de `c·(1−k)+bloom` (`ToneMapping.glsl:1291`), que é mais estável com exposição variável. Ambas são decisões de produto, não cópia.

### 9.7 WGSL — TAA (v2)

```wgsl
const NB: array<vec2<i32>, 8> = array(
  vec2(-1,-1), vec2(0,-1), vec2(1,-1), vec2(-1,0),
  vec2(1,0),   vec2(-1,1), vec2(0,1),  vec2(1,1),
);

@fragment fn taa(in: VsOut) -> @location(0) vec4<f32> {
  // remove o jitter: alinha ao centro do texel e guarda o resto em [0,1)
  let p = texel_pos(in.uv, size_color, jitter);
  let cur = textureLoad(color, p, 0);
  let rest = in.uv * vec2<f32>(size_color) - vec2<f32>(p) - 0.5;

  var m1 = cur; var m2 = cur * cur; var wsum = 1.0;
  for (var i = 0u; i < 8u; i++) {
    let q = clamp(p + NB[i], vec2<i32>(0), vec2<i32>(size_color) - 1);
    let c = textureLoad(color, q, 0);
    let w = select(1.0, depth_similarity(cur.a, c.a), DOF_ALPHA_WEIGHT);
    m1 += w * c; m2 += w * c * c; wsum += w;
  }
  let mu = m1 / wsum;
  let sigma = sqrt(max(vec4(0.0), m2 / wsum - mu * mu)) * upsample_factor;

  let uv_hist = in.uv - textureLoad(velocity, p, 0).xy;
  if (any(uv_hist < vec2(0.0)) || any(uv_hist > vec2(1.0))) { return cur; }

  let hist = catmull_rom(history, uv_hist);
  let lo = mu - BB_SIGMA * sigma;
  let hi = mu + BB_SIGMA * sigma;
  let clamped = clamp(hist, lo, hi);

  let d2 = saturate(dot(rest, rest) * 2.0);
  let alpha = saturate(feedback * (1.0 + (0.905 * d2 - 1.9) * d2));
  return mix(clamped, cur, alpha);
}
```

`BB_SIGMA` proposto: **1,0** (igual ao Enscape, `TemporalAA.glsl:1481`) com opção 0,8–1,2; `feedback` 0,85–0,92 a 60 Hz. Catmull-Rom de 9 taps com pesos cúbicos (implementação própria, inspirada na estrutura de `TemporalAA.glsl:974–1002`). O fator `* 2.0` em `d2` normaliza o resto de meio-texel para o intervalo [0,1] do Enscape.

### 9.8 Notas de integração com o Hestia

- O renderer atual do app é three.js/WebGPU (`packages/render/src/gpu/backend.ts:1–20`), mas o plano congela **worker nativo Rust + WGSL** (`PLANO-EXECUCAO.md:30–32`). O `render-post` deve nascer no workspace Rust e ser consumido pelos dois hosts (sidecar nativo e WASM).
- Os WGSL acima são `wgpu`-style; para three.js WebGPU, os mesmos passes viram `wgslFn`/TSL — **não** duplicar lógica: manter um único `.wgsl` e importar no worker.
- Histórico de TAA e pirâmide de bloom precisam de `texture` com `COPY_SRC|COPY_DST` e ping-pong; em WASM, cuidar do orçamento de memória (o Enscape tem `r_upscaleAutomaticMemoryThreshold`, `strings:252761`).

---

## 10. Confiança e lacunas

| ID | Lacuna | Impacto | Como fechar |
|---|---|---|---|
| **L1** | Nº de mips/raio do bloom não está nos shaders (frame graph) | calibração de bloom | disassemblar o orquestrador (`post::Bloom` RTTI, `strings:271112`) |
| **L2** | Autofoco é CPU: alvo (centro? RT?) e lei de integração desconhecidos | feel do DOF | decompilar `post::Dof` (Ghidra proibido nesta task) |
| **L3** | Ordem exata Sharpen×ToneMapping (HDR vs LDR) | halos | teste A/B visual; o shader sugere HDR (sem clamp) |
| **L4** | Sequência de jitter (Halton? blue noise? N=?) só em CVar | ghosting/estabilidade | `r_tempAaSampleCount` default + dump do CPU |
| **L5** | LUT/CC 3D: nenhum shader; pode existir em asset/CPU | fidelidade de cor | procurar `.cube`/`.ktx` em `install.xml` |
| **L6** | Tabela preset→define | presets do Hestia | engenharia reversa do settings (fora do escopo) |
| **L7** | `EX_7878522322151177719` do `DofParams` (liga clamp σ) — semântica do nome | qualidade DOF | idem L2 |
| **L8** | FXAA usado no frame principal? (só há evidência de cubemap/highlight) | AA em v1 | log de pipelines em runtime |
| **L9** | `MAC_CLOUD_WORKAROUND` = 0,2 é workaround de plataforma | máscara FSR | ignorar no Hestia |
| **L10** | Motion blur em `LdrSource` (nome sugere LDR, mas há depth fetch linear) | domínio do blur | teste: valores >1 sobrevivem? |

Confiança por seção:

| Seção | Confiança | Base |
|---|---|---|
| 2 Bloom | **alta** no mecanismo, **baixa** em mips/limiar | shaders completos |
| 3 DOF | **alta** | 7 shaders independentes + interface |
| 4 Motion blur | **alta** | 3 shaders + interface |
| 5 TAA | **alta** | shader único bem legível |
| 6 Grade/outlines/art | **alta** | shaders completos |
| 7 Presets/custo | **média** (reconstrução por CVar) | tabela é inferência |
| 1 Ordem | **média-alta** | nomes de recurso + `INVENTARIO.md:470` |

---

## 11. O que NÃO copiar

1. **FXAA 3.11 literal.** `Fxaa.glsl` é o código da NVIDIA (Timothy Lottes), com comentários e macros originais (`Fxaa.glsl:759–1071`). Portar linha a linha é violação de licença e não agrega: implementar **FXAA próprio** (ou SMAA) a partir da descrição do algoritmo, ou simplesmente usar TAA + sharpen.
2. **Constantes mágicas sem significado.** `30,6` (`Color.glsl:3`), `exp(1e6·(dot−1))` (`Outlines.glsl:1521`), `0,905/1,9` do TAA (`TemporalUpscaleCommon.glsl:11`) são ajustes empíricos do Enscape. No Hestia devem ser **parâmetros nomeados** com default justificado, não literais.
3. **Nomes ofuscados / estrutura de UBO.** Os `EX_…` são hash de símbolo; não replicar layout (há `mat2x4` em `DofParams`, `Dof_Interface.glsl:57–64`) — desenhar UBOs planos e alinhados a 16 B.
4. **A dupla aplicação de `bloomIntensity`** (pirâmide + mix no tonemap, `BlurUpsample.glsl:790` + `ToneMapping.glsl:1291`). É ambígua e difícil de calibrar; no Hestia: intensidade só na composição.
5. **`scene·(1−k)+bloom`**: com k alto a cena "desaparece". Preferir `c + bloom·k` (ou `mix` com clamp de k ≤ 0,5).
6. **O `MAC_CLOUD_WORKAROUND`** (`FsrReactiveMask.glsl:44–49`) e outros workarounds de plataforma (`GPU_TYPE` em `Bindings`): não transportar.
7. **A art mode inteira** (`ArtMode*`, 15 shaders ≈ 20 k linhas): é um produto separado; se o Hestia quiser sketch/watercolor, projetar do zero com o SBuffer como inspiração conceitual.
8. **`Color.glsl` como arquivo monolítico.** Ele mistura helpers de cor, pack RGBE, colormaps de debug e ruído. No Hestia: `render-core::color` só com sRGB/ACES/luma/HSV; debug fica em `render-debug`.
9. **`DofIndicator` como overlay de produção**: é UI de foco manual; no Hestia deve ser um overlay do editor, não um passe do still.
10. **Os presets "Ultra" com 49 taps de DOF em 4K.** Custo alto para ganho marginal em arquitetura; o Hestia deve expor 17/33/49 taps como qualidade, com default 33.

---

## Apêndice A — Índice de arquivos lidos

| Arquivo | Linhas | Uso neste doc |
|---|---:|---|
| `Dof.glsl` | 1406 | gather 49 taps, cobertura alfa |
| `DofCommon.glsl` | 66 | CoC, PSF, kernel 49, tile 16 |
| `DofClassify.glsl` | 1016 | classificação por tile |
| `DofDilate.glsl` | 729 | dilatação 3×3 |
| `DofPresort.glsl` | 1386 | presort half-res + separação near/far |
| `DofMedian.glsl` | 823 | mediana 3×3 |
| `DofUpsample.glsl` | 1501 | recombinação + clamp σ |
| `DofIndicator.glsl` | 823 | focus peaking |
| `Dof_Interface.glsl` | 72 | `DofParams` |
| `MotionBlurClassify.glsl` | 948 | classificação 20×20 |
| `MotionBlurDilate.glsl` | 714 | dilatação 3×3 |
| `MotionBlurFilter.glsl` | 1060 | reconstrução em cone |
| `TemporalAA.glsl` | 1691 | TAA completo |
| `TemporalUpscaleCommon.glsl` | 41 | peso de histórico |
| `FsrReactiveMask.glsl` | 61 | máscara reativa |
| `Fxaa.glsl` | 1073 | FXAA 3.11 (não copiar) |
| `CubeFxaa.glsl` | ~1750 | FXAA de cubemap |
| `Sharpening.glsl` | 89 | unsharp 5 taps |
| `BlurDownsample.glsl` | 1042 | 13 taps + Karis + 0,15 céu |
| `BlurUpsample.glsl` | 800 | tent + lens star |
| `ToneMapping.glsl` | 1334 | grade completo |
| `Color.glsl` | 227 | helpers de cor |
| `BayerDither.glsl` | 12 | matriz 8×8 |
| `Outlines.glsl` | 1543 | outlines de viewport |
| `LayeredAccumulatorOutlines.glsl` | ~1100 | outlines de captura |
| `ArtModePostProcess.glsl` | 1014 | composite do art mode |
| `ArtMode_Interface.glsl` | 131 | modos/paletas |
| `AutoExposure.glsl` | 857 | adaptação |
| `AutoExposureCommon.glsl` | 26 | mapeamento EV↔exposição |
| `Histogram.glsl` | 68 | 64 buckets log2 |
| `Composite.glsl` | 1631 | céu + light buffer |
| `LinearToSrgbBlit.glsl` | 879 | encode final |
| `SunGlare.glsl` | 986 | flare (coberto por outra task) |

## Apêndice B — Constantes-chave (para portar como parâmetros)

| Constante | Valor | Onde | Semântica |
|---|---:|---|---|
| tile DOF | 16 px | `DofCommon.glsl:1` | classificação |
| amostras classify DOF | 20 | `DofClassify.glsl:998` | blue-noise |
| taps bokeh | 49 | `DofCommon.glsl:17` | 1+8+16+24 |
| normalização de cobertura | 3,0 / CoC | `Dof.glsl:1377` | peso por anel |
| raio PSF clamp | 0,7071 | `DofCommon.glsl:2,11` | energia do disco |
| CoC mínimo p/ blur | 2,0 px | `Dof.glsl:1365` | early-out |
| banda near/far (cap) | 2,5 m | `DofPresort.glsl:1366` | separação por profundidade |
| σ do clamp DOF | 0,85 | `DofUpsample.glsl:1486` | anti-halo |
| tile MB | 20 px | `MotionBlurClassify.glsl:915` | classificação |
| taps MB | 7 | `MotionBlurFilter.glsl:986` | 3+1+3 |
| early-out MB | 0,8 px | `MotionBlurFilter.glsl:976` | custo |
| jitter MB | ±4 px | `MotionBlurFilter.glsl:969` | dithering do blur |
| cone bias | ∓0,1 | `MotionBlurFilter.glsl:955` | rejeição |
| BB_SIGMA TAA | 1,0 | `TemporalAA.glsl:1481` | clamp |
| feedback TAA | parâmetro | `TemporalAA.glsl:1653` | histórico × frame novo |
| curva de peso TAA | 0,905 / 1,9 | `TemporalUpscaleCommon.glsl:11` | responsividade |
| exposição do sample TAA | ×70 | `TemporalAA.glsl:1500` | pré-tonemap |
| reativo alfa | mix(0;0,9;α^0,1) | `FsrReactiveMask.glsl:54–55` | FSR/DLSS |
| bloom céu | ×0,15 | `BlurDownsample.glsl:952` | veiling glare |
| Karis k | 1e-4 | `BlurDownsample.glsl:991` | fireflies |
| escala HDR | ×30,6 | `Color.glsl:3` | tonemap |
| ACES (a,b,c,d,e) | 2,51 / 0,03 / 2,43 / 0,59 / 0,14 | `Color.glsl:8–12` | fit |
| ACES pré-escala | ×2,0 | `ToneMapping.glsl:1187` | RRT |
| aberração | 5 taps, 0,4 px | `ToneMapping.glsl:1265–1268` | lente |
| croma boost | 0,6 + 0,4·smoothstep(−0,15;0,2) | `ToneMapping.glsl:1296` | saturação de croma |
| desaturação do contraste | 0,75 | `ToneMapping.glsl:1198` | curva S/H |
| shadow lift | 0,7·√(1−e^{−3g}) | `ToneMapping.glsl:1201` | r_tonemapShadows |
| highlight lift | 3,5·e^{−30g} | `ToneMapping.glsl:1203` | r_tonemapHighlights |
| dither | 1/255, ±1 LSB | `ToneMapping.glsl:1162–1164` | banda |
| outline limiar | 5e-4 | `Outlines.glsl:1495` | plano |
| outline normal | 0,8 | `Outlines.glsl:1496` | dobra |
| outline largura | param/2 px | `Outlines.glsl:1498` | espessura |
| histograma | 64 buckets, 0,03 EV, offset 0,556 | `Histogram.glsl:1–3` | exposição |
| percentis | 0,1% / 0,03% | `Histogram.glsl:35` | preto/branco |
| adaptação rápida | ^3,75 | `AutoExposure.glsl:825` | escurecer |
| clamp EV | 1,5 | `AutoExposureCommon.glsl:24` | exposição |
| exposição | 1/(1,2·2^EV) | `AutoExposureCommon.glsl:15–19` | linear |
