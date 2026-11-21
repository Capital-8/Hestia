# SPEC — Atmosfera estilo Enscape (céu, sol, nuvens, aerial, exposição)

> **STATUS: HISTÓRICO — substituído por `SPEC-ATMOSFERA-V2.md` + `SPEC-ATMOSFERA-V2-COMPLEMENTO.md` (C01).**
> Este documento (F0.3) permanece como registro da primeira leitura do binário. Para **modelo, constantes, LUTs,
> nuvens, névoa, tonemap, exposição e IBL**, valem a V2 e o Complemento — e o Complemento prevalece onde divergir.
> Referências de produto (`PROTOCOLO`, `UI`, `FLUXO`, `CONTRATO`, `ARQUITETURA`, `BENCHMARK`) já apontam para a V2.
> A lacuna bloqueante nº 4 (codec) foi fechada pela F0.9: ver `SHADER-CODEC.md` §4.
>
> **Task:** F0.3 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Alvo analisado:** `Enscape.Renderer.dll` 4.21.0.1088 (PE32+ x86-64, 28.268.368 bytes) + pacote de instalação
**Método:** strings do binário, manifesto `install.xml`, tabela de assets do pacote (`solid_full.bin`), cabeçalhos de textura. **Sem Ghidra nesta task** (outro subagente está usando). Nada proprietário foi copiado; este documento contém apenas nomes, tamanhos, dimensões e comportamento observado.

Artefatos usados: `/tmp/opencode/enscape/{renderer.strings.txt, install.xml, solid_full.bin, renderer-inspect-native-exports.json}`.

---

## Resumo executivo

1. **O céu do Enscape é físico com LUTs pré-computadas**, não um modelo analítico tipo Preetham/Hosek. O binário **carrega** três tabelas do disco (`transmittance.raw`, `inscatter.raw`, `irradiance.raw`) e tem passes de render separados para `Transmittance`, `Scatter`, `Irradiance`, `NoiseHighRes`, `ShadowMap`, `SunOccluderTexture` e `ScreenSkyTex`. Não existe nenhuma string `Preetham`, `Hosek`, `Wilkie`, `turbidity`, `Rayleigh`, `ozone` ou `multiscatter` no binário. **[CONFIRMADO]**
2. **O sol é dirigido por data/hora + latitude/longitude + fuso + norte verdadeiro**, ou por vetor explícito. Existem `g_hour`, `g_day`, `g_month`, `g_year`, `g_latitude`, `g_longitude`, `g_timezone`, `g_sunVec`, `g_trueNorthRotationOffset`, além de `EnscapeAPI_SetDateTime/SetTime/SetTimeZone/GetSunPosition/GetSunLightDirection/SetSunPosition/SetSunLightDirection`. A hora "transborda" para dias adjacentes (variação contínua). **[CONFIRMADO]**
3. **Nuvens são volumétricas com ruído 3D empacotado**: `cloudShape.raw` tem **exatamente 2.097.152 bytes (2 MiB)** de ruído 8-bit suave (244 valores distintos, média 181,8, autocorrelação lag-1 = 0,93) — compatível com um volume 128³ R8. Somam-se `weather.ktx2` **512×512** (mapa de tempo), `curl.png` **128×128** (fluxo/distorção), `cirrus.png` **1024×1024** (camada de cirros) e um `CloudShadowMap` gerado por raymarch em `NUM_PLANES` planos + AA temporal. **[CONFIRMADO para existência/tamanho; INFERIDO para o formato 128³]**
4. **Aerial perspective é um passe de névoa de altura com raymarch** (`Fog.glsl`, `FogUpsample.glsl`, half-res + upsample, `r_fog`, `r_fogHeight`, `r_fogRaymarchStepCount`, sombras coloridas na névoa). **[CONFIRMADO na arquitetura]**
5. **Exposição é automática por histograma** (`AutoExposure.glsl`, `AutoExposure::Histogram`, `LinearExposureTex`, `ExposureLevelsTex`, `HistogramPrefetch.glsl`), com adaptação temporal, modo manual, auto-contraste por histograma e ajustes de cor pós-tonemap. O operador de tonemap exato **não** aparece por nome (sem `ACES`/`AgX`/`Reinhard` no código do renderer). **[CONFIRMADO no método; DESCONHECIDO na curva]**
6. **O céu é cacheado**: ou em cubemap atualizado em intervalos (`SKY_CUBEMAP`, `r_skyboxUpdateInterval`, `SkyCache.glsl`, `SkyScreenCache`, `LastSkyCache`), ou desenhado em tela cheia por frame (`SKY_SCREEN`, `r_screenSpaceSky`). Há ainda `HQ_CUBEMAP` para capturas. **[CONFIRMADO]**
7. **Skybox custom (HDRI) é cidadão de primeira classe**: `EnscapeAPI_ExtractSkyboxParameters`, `ValidateSkyboxFile`, `r_skyBoxFile`, `r_skyBoxRotation`, `r_skyBoxUseSunSpot` ("põe o sol no ponto mais brilhante do skybox"), `r_skyboxBrightnessCorrection`. **[CONFIRMADO]**
8. **Lacuna maior (fechada pela F0.9):** no payload do instalador os `.glsl` aparecem **codificados** (stream de bytes 0x00–0x73, sem `#version`/`layout` legíveis; o instalador os materializa como texto no disco). A F0.9 resolveu o codec — `CR` + `byte+0x0A`, ver `SHADER-CODEC.md` §4 — e a leitura foi feita na F0.10/F0.11. Ver §6, lacuna 4.

---

## 1. Evidências

### 1.1 Como foi obtido

| Fonte | O que rendeu |
|---|---|
| `strings` do `Enscape.Renderer.dll` | 272.835 linhas: nomes de classes, símbolos mangled, nomes de render targets, defines de shader, **registro de CVars com descrição** |
| `install.xml` (manifesto de instalação) | lista completa de shaders `.glsl/.rgen` e texturas do produto, com caminhos de origem |
| `solid_full.bin` (payload descomprimido, 1,25 GB) | tabela de arquivos do pacote com **tamanho exato por arquivo**; cabeçalhos KTX2/PNG legíveis no próprio pacote |
| `renderer-inspect-native-exports.json` | exports da API de atmosfera/tempo (`EnscapeAPI_*`) |

> **Nota sobre as descrições de CVar:** o registro guarda nome e descrição em blocos separados e alguns pares aparecem deslocados na ordem do dump. Sempre que a descrição não casava semanticamente com o nome, ela foi descartada. Só entram na §1.4 pares verificados por conteúdo.

### 1.2 Classes e passes

**Namespace `enscape::renderer::rl::sky`** (confirmado por símbolos mangled):

| Símbolo | Papel aparente |
|---|---|
| `AtmosphereRenderer` | dono das LUTs, render targets e passes de atmosfera |
| `AtmosphereRenderer::Transmittance` | RT da LUT de transmitância |
| `AtmosphereRenderer::Scatter` | RT da LUT de espalhamento (inscatter) |
| `AtmosphereRenderer::Irradiance` | RT/LUT de irradiância do céu |
| `AtmosphereRenderer::NoiseHighRes` | RT de ruído de alta resolução (nuvem) |
| `AtmosphereRenderer::ShadowMap` | RT de sombra (nuvem) |
| `AtmosphereRenderer::SunOccluderTexture` | RT de oclusão do disco solar |
| `AtmosphereRenderer::ScreenSkyTex` | RT do céu em espaço de tela |
| `AtmosphereRenderer::loadTransmittanceTexture` | carrega `transmittance.raw` |
| `AtmosphereRenderer::loadScatterTexture` | carrega `inscatter.raw` |
| `AtmosphereRenderer::loadIrradianceTexture` | carrega `irradiance.raw` |
| `AtmosphereRenderer::loadNoiseTexture` | carrega `cloudShape.raw` |
| `AtmosphereRendererFboManager` | gerência de FBOs das LUTs |
| `SkyScreenRenderer` | desenha o céu; ctor recebe `RenderTargetManager`, `AtmosphereRenderer`, `CubemapManager`, `CVarRegistry`, `RenderingMode`, `TimeOfDay` |
| `SkyBoxDrawer` | desenha/atualiza o cubemap do céu: `updateSkybox(bool,bool)`, `updateThumbnailSkybox(float, vec3, bool)`, `initialize()` |
| `HorizonPlate` (`world::`) | placa de horizonte (pano distante), registrada via CVar + `TextureDataManager` |
| `TimeOfDay` (`world::`) | data/hora/fuso/norte → vetor solar; registra ~12 lambdas em `CVarRegistry` |
| `Fog` (`rl::`) | passe de névoa/aerial |
| `SunGlare`, `SunGlare::GlareVisibility` | lens flare e visibilidade do disco |
| `RaytracedSunlight` (`shadow::`) | sombra solar por ray tracing |

**Outros símbolos relevantes:** `ReSTIRPass` (GI/reflexos, não atmosfera), `BvhCullingSunShadows`, `SunLight`, `sunGlobal`, `SkyboxLighting`, `BlueNoiseSampler`, `AutoExposure`.

### 1.3 Strings de passes, render targets e defines

Bloco contíguo de strings do renderer (render targets + shaders, na ordem em que o registro os emite):

```
ScreenDepth · SkyAtmosphereParams · AtmosphereRenderer::ScreenSkyTex
HORIZONPLATE · SkyCache.glsl · SkyScreenCache · DOMINANT_FRAME · Skybox
SkyCacheParams · LastSkyCache · SkyScreenTex
AutoExposure.glsl · AutoExposureParams · SKYBOX_BACKGROUND
ExposureLevelsTex · LinearExposureTex · AutoExposure::ExposureLast
AutoExposure::Histogram · AutoExposure::ExposureCurrent

SkyCubeMap · SunOcclusionTex · AfterTonemapping · SkyboxComposite · ExposureTex
FogHalfRes · FogUpsample.glsl · FogParams · "Fog Fullres" · "Fog Halfres"
FogUpsampleParams · Fog.glsl · FOG_SHADOWS
FogOverlayTarget · FogAlphaBlendParams · FogTex · FogAlphaBlend.glsl
SkyboxLightingParams · SkyboxShading · SkyboxLighting.glsl
SkyboxThumbnail · irradiance.raw
"Sky transmittance texture could not be found: " · transmittance.raw
"Scatter texture could not be found: " · inscatter.raw
"Cloud noise texture not found. Regenerate and move to " · cloudShape.raw
AtmosphereRendererFboManager · Enscape/Common/nightsky.jpg
Enscape/Common/Atmosphere/cirrus.png · NightSkyPlaceholder
AtmosphereRenderer::ShadowMap · Enscape/Common/Atmosphere/curl.png
HQ_CUBEMAP · SKY_CUBEMAP · SKY_SCREEN
Enscape/Common/Atmosphere/weather.ktx2 · AtmosphereRenderer::NoiseHighRes
IrradianceTex · TransmittanceTex · CurlTex · NoiseHighRes
CloudShadow.glsl · AtmosphereParams · ScatteringTex · CirrusTex · SkyAtmosphere.glsl
CLOUD_SHADOWMAP · NUM_PLANES · FULL_SKY_UPDATE · WeatherTex · CloudShadowMap
MoonTex · NightSky · SunOcclusionWrite · NewMap · History
CloudShadowAa.glsl · CloudShadowParams · SunOcclusionParams · SunOcclusion.glsl
CLEAR_SKY · CloudShadowAaParams
```

**Leitura:** `SkyAtmosphere.glsl` recebe `AtmosphereParams` + `ScatteringTex` + `CirrusTex` + `WeatherTex` + `CloudShadowMap` + `MoonTex` + `NightSky` + `SunOcclusion`. `CLOUD_SHADOWMAP`, `NUM_PLANES` e `FULL_SKY_UPDATE` são defines do `CloudShadow.glsl`; `CLEAR_SKY` desliga a camada de nuvens; `SKY_SCREEN`/`SKY_CUBEMAP`/`HQ_CUBEMAP` são as três modalidades de desenho do céu.

### 1.4 CVars (registro do renderer, descrições literais)

**Tempo / sol / orientação**

| CVar | Descrição no binário | Leitura |
|---|---|---|
| `g_hour` | "Set the current hour. Hour can over- and underflow into adjacent days." | hora decimal contínua |
| `g_day` `g_month` `g_year` | sem descrição adjacente | data civil |
| `g_latitude` `g_longitude` | sem descrição adjacente | posição geográfica |
| `g_timezone` | "timezone" | fuso (validado em `Enscape_SetTimeZone`, ±limite) |
| `g_sunVec` | "Set sun vector explicitly" | sobrescreve o cálculo solar |
| `g_mouseSunSpeed` | — | velocidade de arrasto do sol na UI |
| `g_sunPower` | "The sun intensity" | multiplicador de intensidade solar |
| `g_moonPower` | "The moon intensity. 1 equals the physical brightness." | lua física em 1,0 |
| `g_trueNorthRotationOffset` | "The deviation between the cartesian north axis and the actual north direction" | norte verdadeiro |
| `g_windStrength` / `g_windDirection` / `g_windReset` | "Controls wind strength" / "Controls wind direction" / "Reset wind scrolling to achieve deterministic test results" | vento procedural (afeta nuvens/vegetação) |

**Céu / nuvens / névoa**

| CVar | Descrição no binário |
|---|---|
| `r_cloudDensity` | "Defines the cloud density on the sky" |
| `r_cloudHeight` | "The height where the clouds start" |
| `r_cloudRange` | "The cloud range from start to end" |
| `r_cloudVariety` | "The amount of non-local cloud placements" |
| `r_cloudCirrusAmount` | "Defines the cloud cirrus Amount" |
| `r_cloudContrails` | "Number of contrails in the high sky" |
| `r_cloudOffsetX` / `r_cloudOffsetZ` | "Cloud offset in X axis" / "Cloud offset in Y axis" (descrição do binário trocada; o nome indica plano horizontal X/Z — C26) |
| `r_cloudShadowmap` | "Cloud long distance shadows" |
| `r_starBrightness` | "Star brightness multiplier" |
| `r_moonSize` | "Moon size multiplier" |
| `r_fog` | "Atmospherical Fog Density" |
| `r_fogHeight` | "Atmospherical Fog Height" |
| `r_fogRaymarchStepCount` | "Number of raymarch steps per pixel for fog, -1 automatically sets the step count depending on the sys spec" |
| `r_screenSpaceSky` | "Draw high quality sky in screen space every frame. If false, draw once into skybox cubemap." |
| `r_skyboxUpdateInterval` | "Fraction of a second that has to pass until a next skyupdate occurs" |
| `r_skyboxBrightnessCorrection` | "The average HDR cubemap brightness, applied after loading. 0 = no correction" |
| `r_skyBoxFile` | "The API defined Sky file" |
| `r_skyBoxFromFile` | "Use the API defined Sky file" |
| `r_skyBoxRotation` | "The rotation of a custom loaded Skybox in Degrees" |
| `r_skyBoxUseSunSpot` | "Sets the sun position to the brightest spot in the skybox" |
| `r_horizonPlate` | "Toggles the horizon plate" |
| `r_horizonPlateRotation` | "Rotation for the HorizonPlate: 1.0 equals 2PI" |
| `r_horizonPlateTexture` | "Defines the HorizonPlate texture file" (default citado: `Horizons/whiteGround.ktx2`) |
| `r_sunOcclusion` | "Toggle drawing sun occlusion." |
| `r_sunShadowResolution` | "Sun shadow resolution" |
| `r_sunShadowSharpness` | "This value controls shadow strength" |
| `r_skipSunUpdate` | "Skips the shadow map update for the cascaded shadow maps per frame" |
| `r_rtSunShadows` / `r_rtSunShadowsHybrid` / `r_rtSunDenoise` | sombras solares por RT e denoise |

**Exposição / tonemap / cor**

| CVar | Descrição no binário |
|---|---|
| `r_autoExposure` | "Enables Automatic HDR Exposure" |
| `r_exposureBrightness` | "The target brightness for auto exposure or absolute brightness for manual exposure" |
| `r_exposureAdaptionSpeed` | "Speed to adjust the virtual eye." |
| `r_histogramDebug` | "Draws a debug histogram" |
| `r_tonemapShadows` | "Tonemapping modification to make clamped shadows visible." |
| `r_tonemapHighlights` | "Tonemapping modification to make clamped highlights visible." |
| `r_postAutoContrast` | "Histogram adjustment to optimize contrast, as done in classic image processing" |
| `r_postSaturation` | "Enhancing or decreasing image saturation" |
| `r_postColorTemperature` | "The post color adjustment reference color temperature" |
| `r_postColorTemperatureStrength` | "Strength of the color adjustment blending" |
| `r_vignette` | "Amount of vignetting" |
| `r_chromaticAberration` | "Creates Wavelength aberrations at the screen edges" |
| `r_bloomIntensity` | "Factor to which the light entering the camera is diffused through lens imperfection." |
| `r_lensFlare` | "Lensflare Amount" |
| `r_screenshotRawHdr` | "Generate the raw HDR information in a separate .exr image." |

### 1.5 TimeOfDay e API pública

- `TimeOfDay::setTimeZone` (`enscape::renderer::world::TimeOfDay`), com validação de faixa.
- Exports: `EnscapeAPI_GetDateTime`, `SetDateTime`, `SetFullDate`, `SetDate`, `SetTime`, `SetTimeZone`, `GetSunPosition`, `GetSunLightDirection`, `SetSunPosition`, `SetSunLightDirection`, `GetNorthAngleOffsetRadians`, `SetNorthAngleOffsetRadians`, `RegisterDateTimeChangedCallback`, `GetProjectLocation`, `ExtractSkyboxParameters`, `ValidateSkyboxFile`.
- Existe caminho "CAD manda" (posição do sol explícita, ex.: sombras do SketchUp) **e** caminho "relógio + geografia" (`g_hour`/`g_latitude`).
- `Show Luminance`/`cd/m2` aparece em string de UI de debug (leitura de luminância absoluta no viewport).

### 1.6 Assets (tamanho exato lido da tabela do pacote)

| Arquivo | Bytes | Dimensões/observação |
|---|---|---|
| `SystemData/Textures/Enscape/Common/Atmosphere/transmittance.raw` | **262.144** (256 KiB) | sem cabeçalho; LUT de transmitância |
| `SystemData/Textures/Enscape/Common/Atmosphere/inscatter.raw` | **16.777.216** (16 MiB) | sem cabeçalho; LUT de espalhamento |
| `SystemData/Textures/Enscape/Common/Atmosphere/irradiance.raw` | **16.384** (16 KiB) | sem cabeçalho; LUT de irradiância |
| `SystemData/Textures/Enscape/Common/Atmosphere/cloudShape.raw` | **2.097.152** (2 MiB) | ruído 3D 8-bit (244 níveis, média 181,8, autocorr. lag-1 0,93) |
| `SystemData/Textures/Enscape/Common/Atmosphere/weather.ktx2` | 340.116 | **512×512**, 10 mips, supercomprimido (Basis) |
| `.../weather.png` | 492.894 | **512×512** RGBA8; R/G/B com faixa completa, A=255 |
| `.../cirrus.ktx2` | — | **1024×1024**, 11 mips, supercomprimido |
| `.../cirrus.png` | 1.584.148 | **1024×1024** RGBA8; R/G variam, B=0, A=255 |
| `.../curl.png` | 28.094 | **128×128** RGB8; R/G ≈ 63–194 (vetor com bias), B ≈ 206–255 |
| `Enscape/Common/nightsky.jpg` + `nightsky.ktx2` | — | céu noturno de fallback |
| `Enscape/Common/moonTexture.ktx2` | — | disco lunar |
| `RendererHost/Data/Horizons/{desert,forest,mountains,site,town,whiteGround}.ktx2` | — | **4096×700**, 13 mips (~360° × 61,5° de banda de horizonte) |
| `Enscape/Common/Lensflare/{0..3}.png`, `sunGlare.xml`, `lensstar.png` | — | flare solar paramétrico |
| `.../periodicPerlinNoise.png`, `sampleNoise5/16/32.png`, `jitterNoise.png` | — | ruído azul/periódico para dithering e jitter |

**Shaders instalados (nomes, sem conteúdo):** `AtmosphereLib.glsl`, `Atmosphere_Interface.glsl`, `SkyAtmosphere.glsl`, `SkyCache.glsl`, `SkyCache_Interface.glsl`, `HorizonPlate.glsl`, `CloudShadow.glsl`, `CloudShadowAa.glsl`, `SunOcclusion.glsl`, `Fog.glsl`, `FogLib.glsl`, `FogUpsample.glsl`, `FogAlphaBlend.glsl`, `SkyboxLighting.glsl`, `SkyboxLighting_Interface.glsl`, `ToneMapping.glsl`, `ToneMapping_Interface.glsl`, `AutoExposure.glsl`, `AutoExposureCommon.glsl`, `AutoExposure_Interface.glsl`, `SunGlare.glsl`, `SunGlareVisibility.glsl`, `SunLight*.glsl`, `RTSunLight.rgen`, `SimplexNoise.glsl`, `BlueNoiseSampler.glsl`, `SunShadow*.glsl`.

### 1.7 O que **não** foi encontrado (evidência negativa)

- Nenhuma ocorrência de `Preetham`, `Hosek`, `Wilkie`, `Bruneton`, `Hillaire`, `turbidity`, `Rayleigh`, `ozone`, `multiscatter`, `skyview`, `aerial` no binário.
- Nenhum `ACES`, `AgX`, `Filmic`, `Reinhard`, `Neutral` no código do renderer (só `ACES` como perfil ICC de imagem e `reinhard_tonemapped` na biblioteca de compressão Basis).
- Nenhum cvar de `exposureMin/Max`, `EV100`, `whiteBalance` no renderer (o `WhiteBalance` que aparece é metadado EXIF de imagem).
- Não há shader de geração de LUT em runtime; as LUTs vêm prontas do disco (só há loader).

---

## 2. Modelo provável

Legenda: **[C]** confirmado por evidência direta · **[I]** inferido (justificado) · **[?]** desconhecido.

### 2.1 Céu

**[C]** Atmosfera física com LUTs pré-computadas em disco:

```
transmittance.raw ──► TransmittanceTex ──┐
inscatter.raw     ──► ScatteringTex    ──┼──► SkyAtmosphere.glsl ──► ScreenSkyTex / SkyCubeMap
irradiance.raw    ──► IrradianceTex    ──┤         ▲
cloudShape.raw    ──► NoiseHighRes     ──┤         │
weather/cirrus/curl ─► WeatherTex/CirrusTex/CurlTex┘
```

Três modalidades de desenho (`HQ_CUBEMAP`, `SKY_CUBEMAP`, `SKY_SCREEN`) controladas por `r_screenSpaceSky` e pelo modo de qualidade/captura:

- `SKY_CUBEMAP`: renderiza o céu uma vez num cubemap e reusa; atualiza a cada `r_skyboxUpdateInterval` segundos. `SkyCache.glsl` + `SkyScreenCache`/`LastSkyCache` + define `DOMINANT_FRAME` sugerem cache temporal com atualização parcial.
- `SKY_SCREEN`: céu "de alta qualidade" por pixel, todo frame.
- `HQ_CUBEMAP`: variante de alta qualidade para capturas.

**[I]** O conjunto `transmittance + inscatter + irradiance` é a assinatura clássica de uma atmosfera de espalhamento único pré-computada (modelo tipo Bruneton/Nishita): transmitância óptica em função de altitude/ângulo zenital, radiância inscatter em função de direção de visão e direção solar, e irradiância no solo/chão para iluminação ambiente. **[I]** O `inscatter` provavelmente já embute o termo de fase e a transmitância solar, para que o pixel só faça uma busca em LUT + fase.

**[C]** O céu alimenta a iluminação indireta: `SkyboxLighting.glsl`, `SkyboxShading`, `CubemapManager`, `r_cubeGenerateLookups` ("Generate the shader include vectors for the cubemap convolution"), `BrdfLookupTable`. Ou seja, céu → SH/prefiltrado → IBL difusa/especular.

**[C]** Há placa de horizonte opcional (`HorizonPlate.glsl`, CVars `r_horizonPlate*`) desenhada sobre/atrás do céu, com pano 4096×700 e rotação normalizada (1,0 = 2π).

**[I]** Céu noturno: quando o sol está abaixo do horizonte, entram `nightsky.jpg`/`nightsky.ktx2` como *placeholder*, `moonTexture.ktx2`, `r_moonSize`, `r_starBrightness`; estrelas são procedurais (não há textura de estrelas no pacote).

### 2.2 Sol

**[C]** Direção:
- via relógio/geografia (`g_hour`+data+lat/long+fuso+norte verdadeiro), ou
- via vetor explícito (`g_sunVec`, `SetSunPosition`/`SetSunLightDirection`), ou
- via skybox custom (`r_skyBoxUseSunSpot` = ponto mais brilhante do HDR).

**[I]** Cor/irradiância do sol derivada da transmitância na direção solar (é exatamente para isso que serve uma LUT de transmitância carregada separadamente). `g_sunPower` escala a intensidade; `g_moonPower` com "1 = brilho físico" indica que a luz noturna também é calibrada em unidades físicas.

**[C]** Disco solar + oclusão: `SunOcclusion.glsl` grava `SunOcclusionWrite`; `AtmosphereRenderer::SunOccluderTexture`; `SunGlareVisibility.glsl` calcula visibilidade para o flare; `r_sunOcclusion`. O disco é atenuado por geometria (prédios) sem precisar de ray query por pixel no shader de céu.

**[?]** Raio angular do disco, *limb darkening* e halo: sem evidência (o loader de LUT não revela).

**[C]** Sombras: CSM (`SunShadowsCascadedArray`, `r_cascadeRange`, `r_sunShadowResolution`, `r_sunShadowSharpness`) + opcional HWRT (`RaytracedSunlight`, `RTSunLight.rgen`, `r_rtSunShadows*`, `SunShadowFilter`, `PCSS`), com denoise (`r_rtSunDenoise*`).

### 2.3 Nuvens

**[C]** Volumétricas com camada(s):
- `cloudShape.raw` = ruído 3D de 2 MiB (base de forma).
- `curl.png` 128×128 = distorção/fluxo (adveção).
- `weather.ktx2`/`weather.png` 512² = mapa de "tempo" (cobertura/tipo) — a UV é deslocada por `r_cloudOffsetX/Z` e pelo vento (`g_windStrength`/`g_windDirection`).
- `cirrus.png`/`cirrus.ktx2` 1024² = véu de cirros em altitude (2 canais).
- `AtmosphereRenderer::NoiseHighRes` = versão em alta resolução do ruído (re-amostragem para o raymarch).
- `CLOUD_SHADOWMAP` + `NUM_PLANES` + `CloudShadow.glsl` + `CloudShadowAa.glsl` (`NewMap`/`History`) = mapa de sombra de nuvem no chão, gerado por amostragem da densidade em N planos e acumulado temporalmente.
- `r_cloudShadowmap` = "Cloud long distance shadows".

**[I]** Parametrização: `r_cloudHeight` (base) + `r_cloudRange` (extensão vertical) definem uma laje; `r_cloudDensity` (cobertura/densidade global), `r_cloudVariety` (variação não-local = quantas "manchas" independentes), `r_cloudCirrusAmount`, `r_cloudContrails` (número de trilhas de avião), `r_cloudOffsetX/Z` (deslocamento do domínio → vento).

**[I]** Iluminação: Beer–Lambert + fase (provavelmente HG dual-lobe) com poucas amostras em direção ao sol; a sombra da nuvem no chão é coerente com iluminação direcional única. **[?]** Número de passos, *powder effect*, múltiplo espalhamento, e se há camada 2D separada para cirros (o asset é 2D, então quase certamente cirros = camada 2D projetada).

### 2.4 Aerial perspective / névoa

**[C]** Passe dedicado `Fog.glsl` com `FogParams`, em **half-res** (`FogHalfRes`) e **full-res** (`Fog Fullres`), com `FogUpsample.glsl` e `FogAlphaBlend.glsl` (névoa em objetos transparentes, `FogOverlayTarget`, `FogTex`).

**[C]** `r_fog` = densidade, `r_fogHeight` = altura característica → névoa exponencial em altura; `r_fogRaymarchStepCount` = passos por pixel; `FOG_SHADOWS` + `r_rtColoredShadowsFog` = névoa recebe sombra solar (e sombra colorida por RT).

**[I]** A cor da névoa não é um RGB fixo: sai do espalhamento na direção de visão (inscatter) modulado pela transmitância até o ponto — coerente com ter a LUT de inscatter disponível no passe de névoa. **[?]** Se há termo de *sun shafts* separado (não há shader com esse nome).

### 2.5 Exposição e tonemap

**[C]** Cadeia de pós:

```
cena HDR → AutoExposure.glsl (histograma) → ExposureTex/LinearExposureTex
        → ToneMapping.glsl (TonemappingParams, ExposureSampler, define OVERRIDE_EXPOSURE)
        → bloom / SunGlare / AUTO_CONTRAST / VIGNETTE / ABERRATION → sRGB
```

- `AutoExposure::Histogram`, `ExposureLevelsTex`, `HistogramPrefetch.glsl`, `AutoExposure::ExposureCurrent/ExposureLast` → **exposição automática baseada em histograma** (percentil), não média simples. `DEBUG_HISTOGRAM` para debug.
- `r_autoExposure` liga/desliga; `r_exposureBrightness` é alvo (auto) ou brilho absoluto (manual); `r_exposureAdaptionSpeed` controla a velocidade de adaptação (olho virtual).
- `r_tonemapHighlights`/`r_tonemapShadows` são *tweaks* de depuração para ver valores clampados — indicam tonemap com *shoulder/toe* e clamp.
- Cor: `r_postColorTemperature` + `...Strength` (temperatura de cor de referência), `r_postSaturation`, `r_postAutoContrast` (equalização por histograma).

**[?]** A curva exata (ACES-fit, U2, AgX, custom) é desconhecida. **[I]** O uso de "auto contrast por histograma" + "tonemap highlights/shadows" é mais compatível com um tonemap filmíco paramétrico próprio do que com ACES rígido.

---

## 3. Parâmetros que o painel do Hestia deve expor

Separar em **Básico** (o que o Enscape expõe na UI principal) e **Avançado**. Nomes de código em inglês (GPU/protocolo), rótulos em PT-BR.

### 3.1 Básico

| Grupo | Parâmetro Hestia | Tipo / faixa | Default sugerido | Equivalente Enscape | Status |
|---|---|---|---|---|---|
| Data/Hora | `timeOfDay` | hora decimal 0–24 (contínua) | 14,0 | `g_hour` | [C] |
| Data/Hora | `date` | ano/mês/dia | hoje | `g_year/g_month/g_day` | [C] |
| Data/Hora | `timeZone` | −12…+14 h | do projeto | `g_timezone` | [C] |
| Local | `latitude`, `longitude` | −90…90 / −180…180 | 0,0 | `g_latitude/longitude` | [C] |
| Local | `trueNorthOffset` | −180…180° | 0 | `g_trueNorthRotationOffset` | [C] |
| Sol | `sunIntensity` | 0…2 (1 = físico) | 1,0 | `g_sunPower` | [C] |
| Sol | `moonIntensity` | 0…2 (1 = físico) | 1,0 | `g_moonPower` | [C] |
| Sol | `moonSize` | 0,5…5× | 1,0 | `r_moonSize` | [C] |
| Céu | `starBrightness` | 0…3× | 1,0 | `r_starBrightness` | [C] |
| Nuvens | `cloudDensity` | 0…1 | 0,4 | `r_cloudDensity` | [C] |
| Nuvens | `cloudVariety` | 0…1 | 0,5 | `r_cloudVariety` | [C] |
| Nuvens | `cirrusAmount` | 0…1 | 0,3 | `r_cloudCirrusAmount` | [C] |
| Nuvens | `contrails` | 0…8 | 0 | `r_cloudContrails` | [C] |
| Nuvens | `cloudOffsetX/Z` | metros (auto-scroll pelo vento) | 0 | `r_cloudOffsetX/Z` | [C] |
| Vento | `windStrength`, `windDirection` | 0…1 / 0…360° | 0,3 / 0° | `g_windStrength/Direction` | [C] |
| Exposição | `autoExposure` | bool | true | `r_autoExposure` | [C] |
| Exposição | `exposureBrightness` | −5…+5 EV (manual) / alvo 0,05…0,95 (auto) | 0,18 | `r_exposureBrightness` | [C] |
| Exposição | `adaptationSpeed` | 0,1…10 /s | 2,0 | `r_exposureAdaptionSpeed` | [C] |
| Cor | `saturation` | 0…2 | 1,0 | `r_postSaturation` | [C] |
| Cor | `colorTemperature` | 2000…12000 K | 6500 K | `r_postColorTemperature` | [C] |
| Cor | `colorTemperatureStrength` | 0…1 | 0 | `r_postColorTemperatureStrength` | [C] |
| Cor | `autoContrast` | bool | false | `r_postAutoContrast` | [C] |
| Lente | `lensFlare` | 0…1 | 0,1 | `r_lensFlare` | [C] |
| Lente | `bloom` | 0…1 | 0,1 | `r_bloomIntensity` | [C] |
| Lente | `vignette` | 0…1 | 0 | `r_vignette` | [C] |
| Lente | `chromaticAberration` | 0…1 | 0 | `r_chromaticAberration` | [C] |

### 3.2 Avançado

| Grupo | Parâmetro Hestia | Tipo / faixa | Default | Equivalente | Status |
|---|---|---|---|---|---|
| Nuvens | `cloudBaseHeight` | 200…5000 m | 1200 | `r_cloudHeight` | [C] |
| Nuvens | `cloudThickness` | 100…3000 m | 800 | `r_cloudRange` | [C] |
| Nuvens | `cloudShadow` | bool | true | `r_cloudShadowmap` | [C] |
| Névoa | `fogDensity` | 0…1 | 0 | `r_fog` | [C] |
| Névoa | `fogHeight` | 1…500 m | 50 | `r_fogHeight` | [C] |
| Névoa | `fogSteps` | 8…96 / auto | auto | `r_fogRaymarchStepCount` | [C] |
| Céu | `skyMode` | `cubemap` / `screen` / `hq` | `cubemap` | `r_screenSpaceSky`, `HQ_CUBEMAP` | [C] |
| Céu | `skyUpdateInterval` | 0…2 s | 0,1 | `r_skyboxUpdateInterval` | [C] |
| Céu | `horizonPlate` | off / `whiteGround` / `desert` / `forest` / `mountains` / `site` / `town` | off | `r_horizonPlate*` | [C] |
| Céu | `horizonRotation` | 0…1 (=2π) | 0 | `r_horizonPlateRotation` | [C] |
| Skybox | `skyboxFile` | .hdr/.exr | — | `r_skyBoxFile` | [C] |
| Skybox | `skyboxRotation` | 0…360° | 0 | `r_skyBoxRotation` | [C] |
| Skybox | `skyboxSunFromBrightest` | bool | true | `r_skyBoxUseSunSpot` | [C] |
| Skybox | `skyboxBrightness` | 0…2 | 1 | `r_skyboxBrightnessCorrection` | [C] |
| Sol | `sunAzimuth/elevation` (somente leitura + override) | ° | — | `GetSunPosition`/`g_sunVec` | [C] |
| Qualidade | `atmosphereQuality` | draft/medium/high/ultra | high | `sys_spec` | [I] |

> **Nota:** o Enscape **não** expõe `r_cloudHeight`, `r_cloudRange`, `r_fog*`, `r_skyBox*` na UI principal (são CVar/API). No Hestia eles podem ir para "Avançado" sem virar ruído visual.

---

## 4. Proposta de implementação original (Rust + WGSL)

Nada aqui é copiado do Enscape: equações e constantes são as padrão da literatura pública (Rayleigh/Mie/ozono, Beer–Lambert, Henyey–Greenstein), escolhidas por nós.

### 4.1 Princípios

1. **Zero assets proprietários.** As LUTs são geradas em runtime no worker Rust (compute), não carregadas do Enscape. Nuvem usa ruído procedural gerado no início (custo único) e cacheado em disco do próprio Hestia.
2. **Determinismo.** Frame index explícito, jitter de blue-noise determinístico, sem TAA obrigatório para still.
3. **Um único `AtmosphereSettings` serializável** por projeto (persistência decidida no plano F0: ambiente no projeto, câmera na sessão).
4. **Qualidade escalável** por preset (`draft/medium/high/ultra`) que muda resolução das LUTs, passos de nuvem e resolução do céu.
5. **Física calibrável.** Unidades físicas (lux, cd/m²) internamente; painel em unidades "amigáveis" (EV, %, K).

### 4.2 Estruturas (Rust)

```rust
// hestia-renderer/src/atmosphere/settings.rs
#[derive(Clone, Serialize, Deserialize)]
pub struct AtmosphereSettings {
    pub time: TimeOfDay,          // hora decimal, data, fuso, lat/long, norte
    pub sun: SunSettings,         // intensity, angular_radius_deg, color_override
    pub moon: MoonSettings,       // intensity, size
    pub sky: SkySettings,         // mode, horizon_plate, skybox
    pub clouds: CloudSettings,    // base, thickness, density, variety, cirrus, contrails
    pub wind: WindSettings,       // strength, direction, scrolling
    pub fog: FogSettings,         // density, height, steps
    pub exposure: ExposureSettings,
    pub grade: GradeSettings,     // saturation, temperature, contrast, vignette...
}

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct AtmosphereUniforms {
    pub sun_dir: [f32; 4],        // xyz = direção (para o sol), w = ângulo angular (rad)
    pub sun_irradiance: [f32; 4], // rgb = irradiância (lux), a = intensidade relativa
    pub camera_pos: [f32; 4],     // w = altura do olho (m)
    pub planet: [f32; 4],         // raio do planeta, raio do topo, altura do observador, Mie G
    pub rayleigh: [f32; 4],       // coef. RGB, a = escala de altura
    pub mie: [f32; 4],            // coef. RGB, a = escala de altura
    pub ozone: [f32; 4],          // coef. RGB, a = centro/altura
    pub cloud: [f32; 4],          // base, topo, densidade, cobertura
    pub cloud2: [f32; 4],         // variedade, cirros, contrails, offset X
    pub cloud3: [f32; 4],         // offset Z, vento, sombra, tempo
    pub fog: [f32; 4],            // densidade, altura, passos, anisotropia
    pub exposure: [f32; 4],       // EV, alvo, velocidade, flag auto
    pub grade: [f32; 4],          // saturação, temp K, força, contraste
}
```

### 4.3 Passes (ordem de frame)

| # | Passe | Tipo | Formato / resolução | Custo |
|---|---|---|---|---|
| 1 | `transmittance_lut` | compute | 256×64 RGBA16F | 1× no boot |
| 2 | `multiscatter_lut` (opcional) | compute | 32×32 RGBA16F | 1× no boot |
| 3 | `sky_view_lut` | compute | 192×108 RGBA16F | quando muda sol/qualidade |
| 4 | `cloud_noise` (Worley/Perlin 3D) | compute | 128³ R8 | 1× no boot, cache em disco |
| 5 | `weather_map` | procedural | 512² RGBA8 | 1× no boot |
| 6 | `cloud_shadow` | render/compute | 1024² R16F + ping-pong | por frame (half-rate) |
| 7 | `sun_visibility` | compute | 1/4 res R8 | por frame |
| 8 | `sky_render` | fullscreen | half-res HDR | por frame |
| 9 | `aerial_fog` | compute | half-res HDR + upsample | por frame |
| 10 | `exposure_histogram` | compute (atomic) | 256 bins | por frame |
| 11 | `tonemap+grade` | fullscreen | LDR | por frame |
| 12 | `ibl_from_sky` | compute | SH9 + 128² cubemap | quando céu "assenta" |

### 4.4 Núcleo WGSL (esboço original)

```wgsl
// atmosfera.wgsl — transmitância óptica por integração numérica
fn atmosphere_density(h: f32) -> vec3<f32> {
    let r = exp(-h / u.rayleigh.w);
    let m = exp(-h / u.mie.w);
    let o = max(0.0, 1.0 - abs(h - u.ozone.w) / u.ozone.z);
    return u.rayleigh.rgb * r + u.mie.rgb * m + u.ozone.rgb * o;
}

fn optical_depth(p: vec3<f32>, dir: vec3<f32>, steps: i32) -> vec3<f32> {
    var od = vec3<f32>(0.0);
    var t = 0.0;
    let dt = ray_to_top(p, dir) / f32(steps);
    for (var i = 0; i < steps; i++) {
        let s = p + dir * (t + 0.5 * dt);
        od += atmosphere_density(length(s) - u.planet.x) * dt;
        t += dt;
    }
    return od;
}

fn rayleigh_phase(mu: f32) -> f32 { return 3.0 / (16.0 * PI) * (1.0 + mu * mu); }
fn mie_phase(mu: f32, g: f32) -> f32 {          // Cornette–Shanks
    let g2 = g * g;
    return 3.0 / (8.0 * PI) * ((1.0 - g2) * (1.0 + mu * mu))
         / ((2.0 + g2) * pow(max(0.0, 1.0 + g2 - 2.0 * g * mu), 1.5));
}

fn sky_radiance(ray_dir: vec3<f32>) -> vec3<f32> {
    let mu = dot(ray_dir, u.sun_dir.xyz);
    let t_view = textureSampleLevel(transmittance_lut, samp, lut_uv(u.camera_pos.y, ray_dir.y), 0.0).rgb;
    let inscatter = textureSampleLevel(sky_view_lut, samp, sky_uv(ray_dir), 0.0).rgb;
    return inscatter * rayleigh_phase(mu) * t_view; // + termos Mie/ozônio
}
```

**Nuvens (raymarch de laje):**

```wgsl
fn cloud_density(p: vec3<f32>) -> f32 {
    let uv = p.xz / cloud_scale + u.cloud3.xy + wind_offset();
    let weather = textureSampleLevel(weather_tex, samp, uv, 0.0);
    let base = textureSampleLevel(noise3d, samp, p * 0.002 + curl(uv), 0.0).r;
    let shaped = remap(base, weather.r, 1.0) * weather.g;
    let h = saturate((p.y - u.cloud.x) / max(1.0, u.cloud.y - u.cloud.x));
    return max(0.0, shaped * u.cloud.z * height_profile(h) - (1.0 - u.cloud.w));
}

fn march_clouds(ro: vec3<f32>, rd: vec3<f32>, t_max: f32) -> vec4<f32> {
    var t = entry_distance(ro, rd);
    var trans = 1.0; var lum = vec3<f32>(0.0);
    for (var i = 0; i < CLOUD_STEPS; i++) {
        let p = ro + rd * t;
        let d = cloud_density(p);
        if (d > 0.0) {
            let light_t = optical_depth(p, u.sun_dir.xyz, 6);
            let sun_t = exp(-light_t * u.mie.rgb);
            let phase = hg_dual(dot(rd, u.sun_dir.xyz), 0.6, -0.2, 0.7);
            let s = d * sun_t * phase * u.sun_irradiance.rgb;
            let ext = exp(-d * CLOUD_EXTINCTION);
            lum += trans * s * (1.0 - ext) / max(d, 1e-4);
            trans *= ext;
            if (trans < 0.01) { break; }
        }
        t += step_size(t);
    }
    return vec4<f32>(lum, trans);
}
```

**Exposição por histograma (compute):**

```wgsl
// 1) luminance -> bin log2; 2) redução por workgroup; 3) percentil no CPU/1 thread
fn exposure_from_percentile(hist: array<u32,256>, p: f32) -> f32 {
    let total = reduce_sum(hist);
    var acc = 0u;
    for (var i = 0u; i < 256u; i++) {
        acc += hist[i];
        if (f32(acc) >= p * f32(total)) { return bin_to_ev(i); }
    }
    return 0.0;
}
```

**Tonemap:** implementação própria (ex.: curva filmíca com *toe* e *shoulder* + dessaturação de highlights), **não** um fit copiado. Comparar com a referência e calibrar (§5).

### 4.5 Orçamento (1080p, GPU integrada de referência)

| Item | Alvo |
|---|---|
| LUTs no boot | < 120 ms (uma vez) |
| Ruído 3D no boot | < 400 ms, cacheado |
| `sky_render` half-res | < 1,2 ms |
| Nuvens (48 passos) | < 3,0 ms |
| `cloud_shadow` half-rate | < 0,6 ms |
| `aerial_fog` half-res | < 0,8 ms |
| Exposição + tonemap | < 0,6 ms |
| Total atmosfera | < 6 ms |

### 4.6 Integração no Hestia

- `hestia-renderer` (sidecar Rust) expõe `setAtmosphere(AtmosphereSettings)` no protocolo; o worker devolve `RenderTarget` já tonemapeado.
- Preview WebGPU/WGSL reaproveita **os mesmos dados** (settings), com preset `draft` (LUTs 128×32, nuvens 24 passos).
- Still 4K: `ultra` + amostras fixas (sem TAA) para determinismo.
- `skyMode=cubemap` para navegação; ao parar a câmera, chaveia para `screen`/`hq` e depois faz o still.

---

## 5. Como validar contra o Enscape

### 5.1 Cena fixa de referência

- Plano 60×60 m, cubo 10×10×10 m, esfera r=2 m, parede 20×6 m, todos com albedo difuso 0,5 (branco neutro) e um piso 0,25.
- Câmera fixa: altura 1,6 m, FOV 60° vertical, yaw 0°, pitch +8°, distância 25 m do cubo.
- Sem vegetação, sem luzes artificiais, sem materiais complexos.

### 5.2 Matriz de casos

| Eixo | Valores |
|---|---|
| Hora | 06:00, 08:00, 10:00, 12:00, 14:00, 16:00, 18:00, 20:00 |
| Data | 21/mar e 21/jun (sol alto/baixo) |
| Local | lat 0 (equador) e lat −23,5 (trópico) |
| Nuvens | 0 %, 30 %, 60 %, 90 %; cirros 0/0,5; contrails 0/4 |
| Névoa | 0 e 0,3 (altura 30 m) |
| Exposição | auto e manual (0 EV) |
| Skybox | procedural e HDR custom (com `useSunSpot` on/off) |

Total: ~40 capturas. Fixar `frameIndex` e desligar TAA/upscaler no Enscape (`r_fixFrameSampleIndex`, `r_screenshotRawHdr`).

### 5.3 Captura

- 1920×1080 PNG (LDR) + EXR (HDR) por caso.
- No Enscape: `r_screenshotRawHdr 1`, **`r_captureOriginalRes 0`** (fixado em todos os protocolos — C08), `r_forceQualityMode` no mesmo preset.
- No Hestia: saída EXR linear + PNG com o mesmo OETF.
- Guardar metadados (hora, lat/long, cvars) em JSON ao lado de cada par.

### 5.4 Métricas

| Métrica | Como | Critério de aceite |
|---|---|---|
| ΔE2000 no céu | 5 regiões (zênite, 45°, horizonte, antisolar, disco) | P95 ≤ 4 (céu limpo), ≤ 6 (nublado) |
| Perfil vertical de luminância | coluna central, 0–90° em passos de 2° | erro relativo ≤ 8 % acima de 5° |
| Cor do horizonte | ΔE no maior gradiente | ≤ 5 |
| Disco solar | diâmetro em px + pico de luminância | diâmetro ±5 %, pico ±15 % |
| Gradiente de sombreamento da nuvem | variância da luminância na base | tendência monotônica com cobertura |
| Sombra de nuvem | ΔL no piso entre sol/nuvem | coerente em sinal e ordem de grandeza |
| Exposição | EV convergido em 60 frames | ±0,3 EV |
| Curva de adaptação | EV(t) após corte de 4 stops | meia-vida ±25 % |
| Fachada iluminada | luminância média | ≤ 10 % |
| Razão céu/fachada | stop diference | ±0,4 stop |

### 5.5 Ferramenta

Script Python (`scripts/compare-atmosfera.py`, fora do escopo desta task) que:
1. lê os pares PNG/EXR;
2. recorta as regiões por máscara fixa (céu por segmentação de profundidade no EXR do Hestia e por luminância no Enscape);
3. calcula ΔE2000 (converter para Lab com iluminante D65);
4. emite CSV + gráfico do perfil vertical;
5. falha o gate se P95 > limite.

---

## 6. Lacunas e riscos

| # | Lacuna | Impacto | Como resolver |
|---|---|---|---|
| 1 | Curva exata do tonemap | alto (dominante no ΔE) | decodificar `ToneMapping.glsl` ou ajustar por regressão contra EXRs |
| 2 | Coeficientes de espalhamento (Rayleigh/Mie/ozono) e raios do planeta/atmosfera | alto | decodificar `AtmosphereLib.glsl`/`SkyAtmosphere.glsl`; ou calibrar por regressão nos EXRs |
| 3 | Dimensões/formato exatos das LUTs `.raw` | médio | 256 KiB / 16 KiB / 16 MiB são compatíveis com 256×64 RGBA32F, 32×32 RGBA32F e 128³ RGBA16F; confirmar lendo o loader em Ghidra |
| 4 | ~~Shaders codificados no payload do instalador~~ | **fechada pela F0.9** — codec `CR` + `byte+0x0A`; leitura feita na F0.10/F0.11 | ver `SHADER-CODEC.md` §4 |
| 5 | Semântica dos canais de `weather.png` / `cirrus.png` | médio (nuvens) | inspeção visual das texturas + correlação com cvars; ou decodificar `SkyAtmosphere.glsl` |
| 6 | Passos de raymarch de nuvem, fase e múltiplo espalhamento | médio | Ghidra em `CloudShadow`/`SkyAtmosphere`; ou *sweep* de parâmetros contra capturas |
| 7 | Metodologia de exposição (percentil, bins, clamp) | médio | Ghidra `AutoExposure`, ou medir a curva EV(t) e o histograma (`r_histogramDebug`) |
| 8 | Se a atmosfera entra em reflexos/GI | baixo | `SkyboxLighting` sugere que sim via SH; confirmar em captura com espelho |
| 9 | Algoritmo de posição solar (SPA/NOAA/outro) | baixo (erro < 0,5°) | comparar `GetSunPosition` com SPA em datas teste |
| 10 | Não executamos o Enscape (sem Windows/Wine) | alto para validação | rodar em Windows e capturar a matriz §5.2; sem isso, a validação fica só visual/qualitativa |
| 11 | `gensky.exe`/`SunCalc.exe`/`sun_pos.dll` são do pacote IES/MTE (análise de luz natural), **não** do renderer em tempo real | — | não usar como evidência do modelo de céu do renderer (evita inferência falsa) |
| 12 | Performance real do Enscape por passe | baixo | profiling com `r_profiler` no Windows |

### Riscos de projeto

- **R1 — Copiar sem perceber.** As LUTs são pré-computadas; gerar em runtime com parâmetros "parecidos" pode divergir muito do Enscape em horários baixos. Mitigação: calibrar contra EXRs e aceitar ΔE maior no crepúsculo.
- **R2 — Nuvens dominarem o custo.** Raymarch volumétrico é o item mais caro; sem *budget* por preset, o preview cai abaixo de 30 fps. Mitigação: half-res + *blue-noise* + reprojeção temporal no preview; still sem TAA.
- **R3 — Exposição automática mascarar erros de céu.** Comparar sempre em EV manual antes de ligar auto.
- **R4 — Determinismo.** Ruído procedural e jitter precisam de seed fixa; caso contrário, stills 4K não são reproduzíveis.

---

## Anexo A — Comandos reproduzíveis

```bash
# nomes de classe/passe
grep -n "Atmosphere\|SkyScreen\|SkyBoxDrawer\|CloudShadow\|SunOcclusion" /tmp/opencode/enscape/renderer.strings.txt

# cvars de atmosfera
grep -nE "^r_(cloud|fog|sky|sun|moon|star|horizon|exposure|tonemap|post|bloom|lens|vignette|chromatic)" \
  /tmp/opencode/enscape/renderer.strings.txt

# lista de shaders do produto
grep -o "[A-Za-z0-9_]*\.\(glsl\|rgen\)" /tmp/opencode/enscape/install.xml | sort -u

# tamanho exato de um asset no pacote (magic 0x63280020 + 3 u32 antes do nome)
python3 - <<'EOF'
import struct
data=open('/tmp/opencode/enscape/solid_full.bin','rb').read()
off=data.find(b'Atmospheretransmittance.raw')
h=data[off-3000:off]; j=h.rfind(bytes.fromhex('20002863'))
print(struct.unpack('<III', h[j+4:j+16]))   # (262144, 0, 262144)
EOF
```

## Anexo B — Mapa de confiança

| Afirmação | Nível |
|---|---|
| Céu com LUTs pré-computadas carregadas do disco | confirmado |
| Três RTs de atmosfera (transmittance/scatter/irradiance) | confirmado |
| Sol por data/hora/lat/long + norte verdadeiro, com override por vetor | confirmado |
| Nuvens volumétricas com ruído 3D de 2 MiB + weather 512² + curl 128² + cirros 1024² | confirmado (existência/tamanho) |
| Formato 128³ R8 do `cloudShape.raw` | inferido (estatística + tamanho exato) |
| LUTs em half/float e dimensões prováveis | inferido (só o tamanho é confirmado) |
| Névoa de altura com raymarch, half-res, sombreada | confirmado (arquitetura) |
| Cor da névoa derivada do espalhamento | inferido |
| Exposição automática por histograma | confirmado |
| Curva de tonemap | desconhecido |
| Coeficientes físicos exatos | desconhecido |
