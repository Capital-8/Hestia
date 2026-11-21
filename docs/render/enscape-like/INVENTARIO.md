# Inventário técnico do Enscape 4.21.0.1088 (F0.1)

**Data:** 2026-11-20  
**Branch:** `feat/render-enscape-like` (nenhum código de produção tocado por esta task)  
**Escopo:** inventário estático dos artefatos extraídos em `/tmp/opencode/enscape/` — `install.xml`, `solid_full.bin`, `renderer.strings.txt`, `head.strings.txt`, `renderer-inspect-*.json`, `native-load.json`, `host-managed.json`.  
**Fora de escopo:** Ghidra (usado por outro subagente), execução do Enscape, cópia de binários para o repositório.  
**Documento irmão:** `docs/render/enscape-like/ANALISE-INSTALADOR.md` (origem do frame, formato Solid, captura). Este documento complementa, não substitui.

Convenção de evidência neste documento: `install.xml:LINHA`, `renderer.strings.txt:LINHA`, `head.strings.txt:LINHA`, ou nome do JSON + campo. Tudo que não pôde ser confirmado aparece como **não encontrado**, com o motivo.

---

## Resumo executivo

1. O produto é um **host .NET/Avalonia + renderer nativo Vulkan** em processo separado: `RendererHost\Enscape.RendererHost.exe` carrega `Renderer\Bin64\Enscape.Renderer.dll` (PE32+ x86-64, 28.268.368 bytes, 633 exports, 461 `EnscapeAPI_*`).
2. O renderer é **Vulkan-only na prática**: `vulkan-1.dll` é import delay-load (49 funções), há `shaderc_shared.dll` (compilação GLSL em runtime) e nenhum par DX12 (`d3d12`, `dxcompiler`, `dxil` não aparecem nas importações).
3. Os shaders não vêm compilados: `install.xml` instala **421 `.glsl` + 29 `.spirv`** (os `.spirv` são exclusivamente os passes NRD REBLUR/RELAX/SIGMA). O resto é compilado no load por `shaderc_shared.dll`.
4. A atmosfera é **baseada em LUTs pré-computadas em disco** (`transmittance.raw`, `inscatter.raw`, `irradiance.raw`, `cloudShape.raw`) mais texturas (`weather.ktx2`, `cirrus.png`, `curl.png`), consumidas por `rl::sky::AtmosphereRenderer` — não há `Rayleigh`/`ozone`/`mie` em strings, indício de modelo físico assado fora do renderer.
5. O registry expõe **559 CVars `r_*`** com descrições em `renderer.strings.txt:252695–253782`; a API pública do CAD **não** expõe atmosfera/exposição/nuvens — só `SetSunPosition`, `SetSunLightDirection`, `SetDateTime`, `SetProjectLocation`, `SetNorthAngleOffsetRadians`, `ValidateSkyboxFile`, `ExtractSkyboxParameters`.

---

## 1. Mapa de arquivos

### 1.1 FileSets do manifesto

`install.xml` tem **17 `<FileSet>`** e **3.054 entradas `<FN>`** (14 delas só com `Alias`, sem `Dest`). Nenhuma entrada `<FN>` carrega tamanho (`Size`), hash ou data — só `Dest`, `Alias` e `Executable` (`install.xml`, atributos contados em todo o documento).

| # | FileSet | Condição | FNs | Destino (`Dest=`) | Papel |
|---|---|---|---:|---|---|
| 1 | `Splash` | `EarlyAccess=1` | 1 | (alias) | `./gui/splash_image.png` |
| 2 | `Uninstaller` | `[INSTALL_ENSCAPE]==1` | 5 | — | desinstalador |
| 3 | `GUI` | — | 6 | (alias) | logo/setup/imagens do wizard |
| 4 | `AgreementsAcceptance` | `[AUTO_INSTALL]==0` | 1 | (alias) | marcador `.agreementsAccepted42100` |
| 5 | `AgreementsAcceptanceTexts` | — | 2 | — | textos de EULA |
| 6 | `LaunchConfig` | `[INSTALL_ENSCAPE]==1` | 1 | `[STDROOT]` | `installation/enscape.launch.json` (`install.xml:654`) |
| 7 | `Redist` | `[INSTALL_ENSCAPE]==1` | 4 | `[STDROOT]/redist` | .NET 10.0.12, ASP.NET Core 10, .NET FW 4.8, VC++ x64 (`install.xml:657`) |
| 8 | `CertificateFiles` | `[INSTALL_ENSCAPE]==1` | 3 | (alias) | certs Chaos A17/A18 + .bat (`install.xml:663`) |
| 9 | `Scripts` | `[INSTALL_ENSCAPE]==1` | 3 | (alias) | .bat de detecção de runtime (`install.xml:668`) |
| 10 | `LicenseFiles` | — | 1 | `[STDROOT]/tools` | `setvrlservice.exe` (`install.xml:678`) |
| 11 | `Enscape.Archicad.Plugin.Host` | `[INSTALL_ARCHICAD]==1` | 42 | `[STDROOT]\Enscape.Archicad.Plugin.Host-net10.0` | plugin Archicad (+`.apx` 27/28/29) (`install.xml:738`) |
| 12 | `Enscape.Revit.Plugin` | `[INSTALL_REVIT]==1` | 477 | `…\Enscape.Revit.Plugin-net48 / -net8.0-windows / -net10.0-windows` | plugin Revit + famílias `.rfa/.rft` (`install.xml:782`) |
| 13 | `Enscape.Rhino.Plugin` | `[INSTALL_RHINO]==1` | 46 | — | plugin Rhino (`install.xml:1261`) |
| 14 | `Enscape.Sketchup.Plugin.Host` | `[INSTALL_SKETCHUP]==1` | 164 | — | plugin SketchUp (`install.xml:1309`) |
| 15 | `Enscape.Vectorworks.Plugin.Host` | `[INSTALL_VECTORWORKS]==1` | 46 | — | plugin Vectorworks (`install.xml:1475`) |
| 16 | `InstallerRuntime` | — | 9 | `[STDROOT]\InstallerRuntime` | runtime do instalador (`install.xml:1523`) |
| 17 | **`RendererHost`** | — | **2.243** | `[STDROOT]\RendererHost\…` | **produto de renderização** (`install.xml:1534`) |

### 1.2 Composição do `RendererHost` (2.243 arquivos)

Contagem por extensão (todas as entradas com `Dest=[STDROOT]\RendererHost…`):

| Ext | # | Ext | # | Ext | # |
|---|---:|---|---:|---|---:|
| `.glsl` | 421 | `.cal` | 107 | `.gltf` | 47 |
| `.dll` | 395 | `.csv` | 80 | `.gfs` | 35 |
| `.png` | 215 | `.txt` | 53 | `.json` | 33 |
| `.fwt` | 191 | `.fmt` | 52 | `.epw` | 31 |
| `.exe` | 145 | `.pb` | 51 | `.spirv` | 29 |
| `.bin` | 48 | `.ttf` | 18 | `.ktx2` | 27 |
| `.ffd` | 16 | `.xml` | 12 | `.dds` | 4 |

Distribuição por diretório de destino (entradas):

| Destino | # | Conteúdo |
|---|---:|---|
| `RendererHost\Renderer\SystemData\Shaders` | 459 | shaders do renderer (`install.xml:1675–2133`) |
| `RendererHost` (raiz) | 272 | 261 `.dll`/`.exe` (host .NET + runtime MTE/OpenCASCADE) + JSON/config |
| `RendererHost\mte_data\weather` | 222 | 191 `.fwt` + 31 `.epw` (dados climáticos, MTE/IES VE) |
| `RendererHost\mte_data\radiance\5.4\bin` | 147 | Radiance (simulação de luz natural) |
| `RendererHost\mte_data\gdal` | 146 | GDAL |
| `RendererHost\mte_data\radiance\5.4\lib` | 142 | Radiance libs |
| `RendererHost\mte_data\apache\0.10.0` | 193 | Apache (simulação térmica): 78 na raiz + 115 em `\apache` |
| `RendererHost\Renderer\SystemData\Textures` | 241 | texturas do renderer |
| `RendererHost\Renderer\SystemData\Models` | 94 | glTF/bin de câmera, gizmos, grama |
| `RendererHost\mte_data\ve_export` | 68 | templates de export (VE) |
| `RendererHost\Renderer\SystemData\Fonts` | 19 | fontes (Oswald, Noto, RobotoMono) |
| `RendererHost\mte_data\tzdata` | 32 | timezones |
| `RendererHost\mte_data\proj` / `media` / `location` | 15 / 24 / 11 | projeções, mídia, dados geográficos |
| `RendererHost\mte_data` (total) | 1.067 | inclui `suncast\2025.0.0` (6) e plugins Radiance |
| `RendererHost\Renderer\Bin64` | 29 | binários nativos do renderer |
| `RendererHost\UI` | 11 | XAML/Avalonia |
| `RendererHost\Data\Horizons` | 8 | `.ktx2` de horizonte |
| `RendererHost\Data\Assets` / `Data\Sounds` | 3 / 2 | XMLs de mapeamento, `.mp3` |

> Contagem por `Dest=` (o agregado `mte_data` é a soma dos subdiretórios). Agrupamentos por caminho podem diferir em ±5 (ex.: `gdal` por caminho = 148, por `Dest` = 146).

### 1.3 `RendererHost\Renderer\Bin64` (29 entradas, `install.xml:1559` e `3719–3739`)

| Arquivo | Papel inferido | Evidência |
|---|---|---|
| `Enscape.Renderer.dll` | renderer nativo (PE32+ x64, 633 exports) | `install.xml:3719`; `renderer-inspect-native-exports.json` |
| `EnscapeClient.exe` | executável do renderer (`Executable="1"`) | `install.xml:3721` |
| `Enscape.WindowAPI.dll` | janela/superfície nativa | `install.xml:3720` |
| `shaderc_shared.dll` | compilador GLSL→SPIR-V em runtime | `install.xml`; 13 funções importadas |
| `amd_fidelityfx_vk.dll`, `ffx_backend_vk_x64.dll` | FidelityFX (FSR/SPD) Vulkan | `install.xml`; delay-import |
| `ffx_fsr2_api.dll`, `ffx_fsr2_api_vk.dll`, `ffx_fsr3_x64.dll`, `ffx_fsr3upscaler_x64.dll` | FSR2/FSR3 | `install.xml`; `r_fsr` |
| `nvngx_dlss.dll` | DLSS (pacote `enscape.renderer.dependencies/2.0.75`) | `install.xml:1559` |
| `cudart64_12.dll` | runtime CUDA (decoder de vídeo NVDEC) | `install.xml`; `cuda::videotextures` |
| `assimp-vc143-mt.dll`, `AssetConverterglTF.exe` | import de malha/asset | `install.xml` |
| `avcodec/avfilter/avformat/avutil/swresample/swscale-*.dll`, `mpg123.dll` | FFmpeg + MP3 (vídeo/áudio) | `install.xml`; `rl::videotextures` |
| `Noesis.dll`, `NoesisApp.dll` | UI in-render (NoesisGUI) | `install.xml`; 861 importações |
| `sfml-audio-3.dll`, `sfml-system-3.dll` | áudio (auralização) | `install.xml`; `sound::Auralization` |
| `zlib1.dll` | compressão | `install.xml` |
| `TDx.SpaceMouse.Navigation3D.dll` | SpaceMouse | `install.xml`; `spacemouse::input` |
| `Release\RPCapi.dll`, `RPCcls.dll`, `RPCJPeg.dll` | bridge RPC/JPEG | `install.xml:3731–3733` |

### 1.4 Núcleo do host (`RendererHost\`, 272 entradas)

Confirmados em `install.xml` com linha:

| Arquivo | Linha | Papel |
|---|---:|---|
| `Enscape.RendererHost.exe` | 3605 | host nativo (`Executable="1"`); **sem CLI header** (`host-managed.json`: `cli-directory-absent`) |
| `Enscape.RendererHost.dll` | 3604 | lógica do host |
| `Enscape.RendererApi.dll` | 3603 | API consumida pelo CAD |
| `Enscape.SceneModel.dll` | 3606 | modelo de cena |
| `Enscape.StandaloneHost.dll` | 3609 | host standalone/player |
| `Chaos.Envision.LiveLink.dll` | 3537 | live link (Envision) |
| `Enscape.Cad.Base/Abstractions/Remote.dll` | — | camada CAD |
| `Enscape.Settings.dll`, `Enscape.FeatureFlags.dll` | — | settings/feature flags |
| `Enscape.Mcp.dll`, `Enscape.Mcp.Abstractions.dll` | — | servidor MCP embutido (host) |
| `Enscape.Panorama.Adapter.dll`, `Enscape.Export.Pdf/Xlsx.dll` | — | panorama, export |
| `Enscape.OpenExr.dll` | — | escrita EXR |
| `EnscapeSettings.json` | 1546 | config do host |
| `StandaloneEnscapeSettings.json` | 1550 | config do standalone |

Bibliotecas de imagem/IO do host (todas em `install.xml`): `OpenEXR-3_1/3_4`, `OpenEXRCore-*`, `OpenEXRUtil-*`, `Iex-*`, `IlmThread-*`, `Imath-3_1/3_2`, `OpenImageIO(.Util)`, `OpenColorIO_2_5`, `libpng16`, `jpeg62`, `turbojpeg`, `tiff`, `openjph.0.26`, `zstd`, `liblzma`, `libexpat`, `SkiaSharp`, `HarfBuzzSharp`.

### 1.5 Plugins CAD (o que entregam ao renderer)

| Host | Arquivos-chave vistos | Observação |
|---|---|---|
| Archicad | `Enscape.Archicad.Plugin.dll`, `Enscape.Archicad.ArchicadApi.dll`, `.apx` 27/28/29 | `install.xml:738` |
| Revit | `Enscape.Revit.Plugin-*` (net48/net8/net10) + `Data\RevitFamilies\2023…2025` (`EnscapeCamera.rfa`, `EnscapeMaterial.rfa`, `EnscapeSoundsource.rfa`) | `install.xml:782` |
| Rhino / SketchUp / Vectorworks | hosts próprios (`*Plugin.Host`) | `install.xml:1261/1309/1475` |

Os plugins (confirmado na lista do Archicad) compartilham `Enscape.Cad.Abstractions/Base/Remote`, `Enscape.Remote.dll`, `Enscape.Core.dll` — ou seja, **o CAD serializa cena e envia por um canal remoto**; o renderer não lê o arquivo CAD.

### 1.6 Camadas de dados que não são render

`mte_data\` (IES VE) traz 222 arquivos climáticos (`weather/*.fwt`, `*.epw`), ≈290 de Radiance, 146 de GDAL, 193 de Apache, 68 de export VE, e `suncast/2025.0.0` com `SunCalc.exe`, `mpiexec.exe`, `msmpi.dll`, `VEnet64.dll`, `VEsys64.dll` (`install.xml`, caminhos `ies.mte.enscape/0.37.5`). É o módulo **Building Performance / daylight**, não o pipeline de imagem em tempo real — inclui até um renderer CPU separado (`mte.exe`, `mte_algorithm.dll`, OpenCASCADE `TK*.dll`).

---

## 2. Shaders e assets candidatos

### 2.1 Contagem e formato

| Tipo | # | Onde |
|---|---:|---|
| `.glsl` | 421 | `Renderer\SystemData\Shaders` |
| `.spirv` | 29 | idem — **só** `REBLUR_*` (11), `RELAX_*` (10), `SIGMA_*` (8) |
| `.rgen` | 3 | `ReSTIR.rgen`, `ReSTIRBRDFImportanceSample.rgen`, `RTSunLight.rgen` |
| `.rint` | 1 | `ReSTIRIntersectShapes.rint` |
| `.inl` | 3 | `PathTrace.inl`, `ReSTIRLightCommon.inl`, `Vegetation_Defines.inl` |
| `.h` | 2 | `ffx_a.h`, `ffx_spd.h` (FidelityFX, third-party) |
| **total** | **459** | `install.xml:1675–2133` |

Conclusão de formato: o renderer usa **um `.glsl` por passe, com múltiplos entry points** (o par `<Nome>.glsl` + `<Nome>_Interface.glsl` define UBO/`#define`s). `shaderc_shared.dll` compila em runtime; `r_vkDumpShadersOnPipelineCreationFailure` existe justamente para despejar o GLSL pré-processado quando a pipeline falha (`renderer.strings.txt`, registro de CVars).

> **Nota F0.3 (corrigida pela F0.9 — C02):** o manifesto lista os `.glsl` e o payload do instalador usa um codec
> reversível (`CR` + `byte+0x0A`, detalhado em `SHADER-CODEC.md` §4). O conteúdo **é** texto GLSL após decodificação;
> a leitura foi feita na F0.10/F0.11. Não há mais bloqueio de leitura.

Verificação cruzada: os 209 **nomes de shader** citados em `renderer.strings.txt` são **subconjunto** dos 459 do `install.xml` (única diferença: `CubePreprocess.glsl` vs `cubePreprocess.glsl` — diferença cosmética de caixa, sem impacto de resolução; C26). Não há shader embutido escondido no DLL.

### 2.2 Shaders por área

**Atmosfera / céu / sol / nuvens / névoa (≈37)**

| Arquivo | Nota |
|---|---|
| `AtmosphereLib.glsl`, `Atmosphere_Interface.glsl`, `SkyAtmosphere.glsl` | núcleo do modelo |
| `SkyCache.glsl`, `SkyCache_Interface.glsl` | cache de céu em tela (`SkyScreenCache`, `DOMINANT_FRAME`, `LastSkyCache`) |
| `SkyboxLighting.glsl`, `SkyboxLighting_Interface.glsl` | IBL do céu |
| `CloudShadow.glsl`, `CloudShadowAa.glsl` | sombra de nuvem no solo (`CLOUD_SHADOWMAP`) |
| `HorizonPlate.glsl` | placa de horizonte (`HorizonPlate`, `HORIZONPLATE`) |
| `SunLight.glsl`, `SunLightLib.glsl`, `SunLightConfig.glsl`, `SunLight_Interface.glsl`, `sunglobal.glsl` | luz solar direta |
| `SunGlare.glsl`, `SunGlareVisibility.glsl` (+`_Interface`) | glare/lens flare solar |
| `SunOcclusion.glsl`, `SunShadow*.glsl` (5), `SunShadowTotalVariance*` | oclusão e sombra solar |
| `Fog.glsl`, `FogLib.glsl`, `FogUpsample.glsl`, `FogAlphaBlend.glsl` | névoa volumétrica (half-res + upsample) |
| `RTSunLight.rgen`, `RTSunLightLib.glsl`, `RTSunLight_Interface.glsl` | raytracing da luz solar |
| `SunmapsDebug.glsl` (+`_Interface`) | debug de sun maps |

**Sombras (22; inclui 12 `.spirv` do NRD, também contados em §2.2 “Denoise”)**

`ShadowMapShader.glsl`, `Shadowmap_Interface.glsl`, `ShadowMapDebug(+_Interface).glsl`, `RTShadowsAttributes(+_Interface).glsl`, `RTShadowsMaskedTracing.glsl`, `RTShadowsMaskedTracingHitShader.glsl`, `RTShadowsMaskTextureIntersector.glsl`, `BvhDebugDrawRTShadow.glsl`, e os 8 `SIGMA_Shadow*` / 4 `SIGMA_ShadowTranslucency*` em `.spirv` (NRD).

**Raster / GBuffer / culling / vegetação (39)**

`FillGBuffer.glsl`, `FillGBufferZ.glsl`, `GBufferEncoding.glsl`, `GBuffer_Interface.glsl`, `GBufferMaterialTypeDebug.glsl`, `DrawRenderables.glsl`, `ModelVertexFetch(+_Interface).glsl`, `ModelTexturing.glsl`, `ModelTexturingConstants.glsl`, `BindlessTexturing.glsl`, `TextureFiltering.glsl`, `TexturingDecl.glsl`, `Culling*.glsl` (7), `FrustumCulling.glsl`, `BoundingBoxCullTest.glsl`, `CullTriangleClusters.glsl`, `CullingTriangleClustersResolve.glsl`, `TriangleClusterCullingCommon_Interface.glsl`, `MeshletBBDebugTrace*`, `MeshletBBRayQueries*`, `DepthReduce(+_Interface).glsl`, `BuildDepthHierarchy(+_Interface).glsl`, `CacheDepthNormals.glsl`, `Displacement.glsl`, `Vegetation.glsl`, `VegetationTransform(+_Interface).glsl`, `Vegetation_Defines.inl`, `Grass*` (6), `BayerDither.glsl`.

**Ray tracing / BVH / GI (≈40 arquivos nomeados)**

`BvhCommon.glsl`, `BvhCommonBvh2.glsl`, `BvhCommon_Interface.glsl`, `BvhHWRT(+_Interface).glsl`, `BvhRayTraversal.glsl`, `BvhAttributeAddressing.glsl`, `BvhDebugDraw*` (3), `TriangleIntersection.glsl`, `PathTrace.glsl` + `PathTrace.inl`, `Pathtrace_Interface.glsl`, `Gi.glsl`, `GiCommon.glsl`, `GiAttributes(+_Interface).glsl`, `GiIndirect(+_Interface).glsl`, `GiInvalidate(+_Interface).glsl`, `GiMaskedTracing.glsl`, `GiMaskedTracingHitShader.glsl`, `GiMaskedTracingMode.glsl`, `GiMaskTextureIntersector.glsl`, `GiProceduralMaskIntersector.glsl`, `GiCombinedTexProcIntersector.glsl`, `GiUpscale.glsl`, `GiOverlay(+_Interface).glsl`, `DefaultAnyHitShader.glsl`, `DefaultClosestHitShader.glsl`, `DefaultMissShader.glsl`, `HWRTTransparentAnyHit(.WithoutOpacity).glsl`, `Swrt*` (4), `SurfaceAreaEstimation(+_Interface).glsl`, `ReSTIR*` (12: `.rgen`, `.rint`, `Common`, `Lib`, `Filtering`, `LightIndexSampling`, `Presample`, `LightsPrepare`, `LightsCombine`, `BrdfDownsample`, `LightCommon.inl`, `_Interface`).

**Denoise / upscale / AA (13 `.glsl` + 29 `.spirv`)**

`NRDWrapper.glsl`, `PrepareNvDenoiserInputs.glsl`, `PrepareUnbiasedReSTIRInputs.glsl`, `ReblurTransform(+_Interface).glsl`, `TemporalAA(+_Interface).glsl`, `TemporalUpscaleCommon.glsl`, `FsrReactiveMask.glsl`, `Fxaa.glsl`, `CubeFxaa(+_Interface).glsl`, `Sharpening(+_Interface).glsl`, mais 29 `.cs.spirv` de REBLUR/RELAX/SIGMA.

**Pós-processamento (≈43)**

`ToneMapping.glsl` + `ToneMapping_Interface.glsl` (defines `OVERRIDE_EXPOSURE`, `KEEP_ALPHA`, `VIGNETTE`, `BLOOM_SUNGLARE`, `ABERRATION`, `AUTO_CONTRAST`, `DITHERING`, `LIGHTVIEW` — `renderer.strings.txt:247027–247035`; `ToneMappingParams` em `:247036`), `AutoExposure.glsl`, `AutoExposureCommon.glsl`, `Histogram.glsl`, `HistogramPrefetch.glsl`, `Dof*.glsl` (9), `MotionBlur*.glsl` (4), `SSAO.glsl`, `SsaoSpatial.glsl`, `SsaoUpsample.glsl`, `SsCommon.glsl`, `Composite.glsl`, `LinearToSrgbBlit.glsl`, `Outlines.glsl`, `Color.glsl`, `ArtMode*.glsl` (15, modo artístico), `BuildingPerformance*.glsl` (6).

**Captura / panorama / vídeo (13)**

`PanoramaStitch.glsl`, `PanoramaNormalize.glsl`, `LayeredAccumulator.glsl`, `LayeredAccumulatorComp.glsl`, `LayeredAccumulatorOutlines.glsl`, `VideoColorConversion_Interface.glsl`, `VideoColorConversionApprox.glsl`, `VirtualCameraRenderer.glsl`, `ViewFinderGrid.glsl`, `copyCubemap.glsl`, `ImageRGBAToBufferRGB.glsl`, `TextureExportConversion.glsl`, `CustomRGBE.glsl`.

**UI / debug / seleção (≈44)**

`ImGui.glsl`, `Font.glsl`, `UI.glsl`, `Noesis.glsl`, `Simple2D.glsl`, `SelectionHighlight*.glsl`, `SelectionOutline(s)*.glsl`, `SelectionRectangle*.glsl`, `SectionBoxShading.glsl`, `SectionPlanesCommon.glsl`, `MiniMap.glsl`, `PieChart.glsl`, `Footprint.glsl`, `ScreenSpaceMouse.glsl`, `AxisDebugDraw.glsl`, `EntitiesOnScreen*.glsl`, `AuxRenderablesOnScreen*.glsl`, `DebugGeom*.glsl`, `DebugDrawModels.glsl`, `DebugColors.glsl`, `InvalidValueDetector*.glsl`, `ShaderDebugMessages.glsl`, `DeviceLoss_*.glsl`, `WriteCheckpoint*.glsl`, `LightCountDebug*`, `LightCullCamIntersections*`, `LightsVisualizer` (via `auxrenderables`).

### 2.3 Texturas, LUTs e assets de ambiente

| Arquivo | Destino | Uso evidenciado |
|---|---|---|
| `Common\Atmosphere\transmittance.raw` | `SystemData\Textures\Enscape\Common\Atmosphere` | `AtmosphereRenderer::Transmittance`; `TransmittanceTex` |
| `Common\Atmosphere\inscatter.raw` | idem | `AtmosphereRenderer::Scatter`; `ScatteringTex` |
| `Common\Atmosphere\irradiance.raw` | idem | `AtmosphereRenderer::Irradiance`; `IrradianceTex` |
| `Common\Atmosphere\cloudShape.raw` | idem | `AtmosphereRenderer::NoiseHighRes`; `NoiseHighRes` |
| `Common\Atmosphere\curl.png` | idem | `CurlTex` (turbulência de nuvem) |
| `Common\Atmosphere\cirrus.png` / `cirrus.ktx2` | idem | `CirrusTex` |
| `Common\Atmosphere\weather.png` / `weather.ktx2` | idem | `WeatherTex` |
| `Common\moonTexture.ktx2` | `…\Common` | `MoonTex` |
| `Common\nightsky.jpg` / `nightsky.ktx2` | idem | `NightSky`, `NightSkyPlaceholder` |
| `Common\Lensflare\0..3.png` + `sunGlare.xml` | `…\Common\Lensflare` | `SunGlare::loadDefinitionIfNecessary` |
| `Common\ltc_amp64.dds`, `ltc_amp64_fp16_premult.dds`, `ltc_mat64.dds`, `ltc_mat64_fp16.dds` | `…\Common` | LTC para area lights (`LtcAmp`, `LtcMat` em `LightsTiledShading`) |
| `Common\waterNormal.png`, `waterCaustics.ktx2` | `…\Common` | água (`WaterNormalTex`, `CausticsTex`) |
| `Common\grass*.ktx2/png`, `Kentucky_Bluegrass_*`, `IndianGrass_*`, `OxeyeDaisy_*`, `PrairieDistanceMask.ktx2` | `…\Common` | vegetação/grama |
| `Common\periodicPerlinNoise.png` | `…\Common` | ruído periódico |
| `Common\ShaderFont.png` | `…\Common` | fonte bitmap p/ UI in-render |
| `Common\invalidTexture.png`, `NotAllowed.png/.json/.cur` | `…\Common`, `…\Enscape` | fallback |
| `Enscape\gradient.tga` | `…\Textures\Enscape` | gradiente utilitário |
| `gradient`, `Lights\*` (29), `Standard\icons\*` (38), `Hatching\{Pencil,Pen,Watercolor,Debug}` (31), `VRController` (12), `SpaceMouse` (7) | `…\Textures\Enscape\…` | UI, ícones de luz, hachura de modo artístico |

`Data\Horizons` (8 `.ktx2`): `desert`, `forest`, `mountains`, `site`, `town`, `urban`, `white`, `whiteGround` (`install.xml:1536–1543`). Consumidos por `r_horizonPlateTexture` — descrição literal do CVar cita `Horizons/whiteGround.ktx2`. Em código: `standalone::AddHorizonTextureToFileTree`.

### 2.4 O que **não** existe

| Procurado | Resultado |
|---|---|
| `.spv` isolado | **não encontrado** (só `.cs.spirv` do NRD) |
| `.hlsl`, `.wgsl` | **não encontrado** |
| `.exr` / `.hdr` de ambiente | **não encontrado** como asset do renderer; os nomes achados no `solid_full.bin` (`_envmap.exr`, `_skybox.exr`, `fisheye.hdr`, `probe.hdr`, `IRC.hdr`) são strings de utilitário de export/teste em `rhi::TextureUtils`, não arquivos instalados |
| LUT de cor 3D (`.cube`, `.3dl`) | **não encontrado**; color grading é por parâmetros (`Saturation`, `ColorTemperatur`, `AmbientBrightness`) em `renderer.strings.txt:247553–247555` |
| Perfis IES | **não encontrado** em `RendererHost`; há `initIesLight` em `world::LightManagerBase` mas nenhum `.ies` no manifesto |

### 2.5 Dados climáticos (contexto, não render)

191 `.fwt` + 31 `.epw` (222 no total) em `mte_data\weather`, mais `radiance`/`apache`/`suncast`. Servem ao Building Performance (daylight/clima), não ao céu em tempo real. Nenhum CVar `r_*` de atmosfera referencia `.fwt`/`.epw`.

---

## 3. CVars por categoria

**Total: 559 nomes `r_*` distintos** (extração: `grep -ohE '\br_[A-Za-z][A-Za-z0-9_]{2,60}' renderer.strings.txt | sort -u`). O bloco de registro com nome + descrição ocupa `renderer.strings.txt:252695–253782` (1.088 linhas). 555 têm uma linha de descrição imediatamente após o nome (heurística validada por amostragem); 4 não têm.

Classificação por prefixo (aproximada; um CVar pode pertencer a duas áreas):

| Categoria | # | Prefixos usados |
|---|---:|---|
| Atmosfera / céu / nuvens | 24 | `r_cloud*`, `r_sky*`, `r_skybox*`, `r_star*`, `r_moon*`, `r_fog*`, `r_horizonPlate*`, `r_screenSpaceSky` |
| Sol e sombras | 51 | `r_sun*`, `r_sunShadow*`, `r_rtSun*`, `r_shadow*`, `r_cascade*`, `r_globalShadow*`, `r_*NumberOfShadowMaps`, `r_updateShadowMaps`, `r_useGlobalShadowMap`, `r_filteredShadows`, `r_forceShadowLights` |
| Iluminação artificial | 27 | `r_light*`, `r_tiledLight*`, `r_areaLight*`, `r_initialLightRadius*`, `r_drawLight*`, `r_tiledShading*`, `r_debugLocalLight`, `r_debugDynamicLights` |
| GI / ray tracing / BVH | 167 | `r_gi*`, `r_bvh*`, `r_rt*`, `r_restir*`, `r_hwrt*`, `r_meshlet*`, `r_*ColoredShadows*` |
| Denoise / upscale / AA | 24 | `r_dlss`, `r_fsr`, `r_giNvDenois*`, `r_rtSunDenoise*`, `r_singleDenoise*`, `r_tempAa*`, `r_upscale*`, `r_renderingResolution`, `r_subsample*`, `r_rcas_input` |
| Pós-processamento | 27 | `r_tonemap*`, `r_exposure*`, `r_autoExposure`, `r_bloomIntensity`, `r_dof*`, `r_motionblur*`, `r_ssao*`, `r_vignette`, `r_chromaticAberration`, `r_post*`, `r_outlines`, `r_dithering`, `r_whiteBackground`, `r_lensFlare`, `r_sharpening` |
| Materiais / texturas | 39 | `r_texture*`, `r_sceneTexture*`, `r_alpha*`, `r_displacement`, `r_emissive`, `r_water*`, `r_grass*`, `r_polystyrol*`, `r_forceMaterialType`, `r_opacity*`, `r_normalMapShadow`, `r_baseTexture*` |
| Câmera | 18 | `r_camera*`, `r_fov*`, `r_projectionType`, `r_twoPointProj`, `r_orthoWindow*`, `r_stereo*`, `r_farClippingDistance`, `r_viewThumb*`, `r_screenText*` |
| Captura | 18 | `r_capture*`, `r_screenshot*`, `r_*video*`, `r_headless`, `r_showCaptureSafeFrame`, `r_unscaledscreenshot`, `r_flushAfterCaptureTrace` |
| Qualidade / performance | 29 | `r_jobs*`, `r_profiler*`, `r_tracy`, `r_profileMode*`, `r_lod*`, `r_simplify*`, `r_modelSimplification*`, `r_occlusionCulling`, `r_restmode*`, `r_vsync`, `r_windowResolution`, `r_fixedRenderingResolution`, `r_forceQualityMode` |
| Vulkan / diagnóstico | 49 | `r_vk*`, `r_vma*`, `r_aftermath*`, `r_rendererErrorSuppressLevel`, `r_detectInvalidValues`, `r_showNaNs`, `r_showINFs` |
| Estado / force / skip | 26 | `r_force*`, `r_skip*`, `r_save*`, `r_reset*`, `r_enable*`, `r_allow*`, `r_freeze*`, `r_lock*`, `r_min/max*`, `r_miniMap` |
| Debug/outros (não classificados) | 60 | `r_input_*` (DLSS), `r_dilated_*`, `r_gBuffer*`, `r_triangleCluster*`, `r_auxRenderables*`, `r_wireframe`, `r_paperModelMode`, `r_noesisSpeedup`, … |
| **soma** | **559** | confere com o total extraído |

### 3.1 Atmosfera, céu e nuvens — descrições literais

Todas de `renderer.strings.txt` (nome na linha L, descrição em L+1):

| CVar | Linha | Descrição (verbatim) |
|---|---:|---|
| `r_screenSpaceSky` | 253104 | "Draw high quality sky in screen space every frame. If false, draw once into skybox cubemap." |
| `r_skyBoxFile` | 253108 | "The API defined Sky file" |
| `r_skyBoxFromFile` | 253110 | "Will be enabled in future Enscape versions, keep backwards compatible for now." |
| `r_skyBoxUseSunSpot` | 253096 | "Sets the sun position to the brightest spot in the skybox" |
| `r_skyboxBrightnessCorrection` | 253140 | "The average HDR cubemap brightness, applied after loading. 0 = no correction" |
| `r_cloudDensity` | 252941 | "Defines the cloud density on the sky" |
| `r_cloudHeight` | 252927 | "The height where the clouds start" |
| `r_cloudRange` | 252933 | "The cloud range from start to end" |
| `r_cloudVariety` | 252939 | "The amount of non-local cloud placements" |
| `r_cloudCirrusAmount` | 252929 | "Defines the cloud cirrus Amount" |
| `r_cloudContrails` | 252925 | "Number of contrails in the high sky" |
| `r_cloudOffsetX` | 252931 | "Cloud offset in X axis" |
| `r_cloudOffsetZ` | 252921 | "Cloud offset in Y axis" (descrição do binário diz “Y”; o campo é o eixo **Z** horizontal — C26) |
| `r_cloudShadowmap` | 252919 | "Cloud long distance shadows" |
| `r_fog` | 252869 | "Atmospherical Fog Density" |
| `r_fogHeight` | 252867 | "Atmospherical Fog Height" |
| `r_fogRaymarchStepCount` | 252857 | "Number of raymarch steps per pixel for fog, -1 automatically sets the step count depending on the sys spec" |
| `r_starBrightness` | 252923 | "Star brightness multiplier" |
| `r_moonSize` | 252977 | "Moon size multiplier" |
| `r_horizonPlate` | 253536 | "Toggles the horizon plate" |
| `r_horizonPlateRotation` | 253539 | "Rotation for the HorizonPlate: 1.0 equals 2PI" |

Campos de atmosfera **sem CVar** (aparecem como chave de settings PascalCase, `renderer.strings.txt:247553–247580`): `SunPower`, `MoonPower`, `MoonSize`, `CloudVariety`, `CloudCirrusAmount`, `CloudContrails`, `CloudOffsetX`, `CloudOffsetZ`, `CloudDensity`, `Vignette`, `ChromaticAberration`, `LensFlare`, `Saturation`, `ColorTemperatur`, `AmbientBrightness`, `ExposureBrightness`, `AutoExposureIsEnabled`, `AutoContrastIsEnabled`, `RenderQuality`, `FieldOfView`, `ViewMode`. É o **schema de settings persistidos** — não confundir com `r_*` (runtime).

### 3.2 Sol, sombras e cascatas

| CVar | Linha | Descrição (verbatim) |
|---|---:|---|
| `r_rtSunShadows` | 253482 | "Sample just one the sun direction (false) or a cone of directions(true)" |
| `r_rtSunShadowsMaxConeAngle` | 253472 | "Maximum angle (in degrees) of the sampling cone for the sunlight; also influenced by sun shadow sharpness" |
| `r_rtSunDenoise` | 253464 | "Enable sun shadow denoising. This setting is overwritten by r_bvhRayTracingMode 0 for SWRT." |
| `r_sunShadowSharpness` | 253639 | "This value controls shadow strength" |
| `r_sunShadowResolution` | 253045 | "Sun shadow resolution" |
| `r_sunOcclusion` | 253627 | "Toggle drawing sun occlusion." |
| `r_cascadeRange` | 252997 | "The absolute maximum view distance of the cascades" |
| `r_cascadeScale` | 253005 | "Cascade distance scale. 0=pure logarithmic, 1=linear" |
| `r_bvhRayTracingMode` | 253319 | "Raytracing mode, 0=AUTO, 1=Force HWRT, 2=Force SWRT. Force modes will not just override the selection, but also other cvars" |

Família completa: `r_rtSunShadows{Hybrid,MaxRays,SampleCone,Walkthrough,SimplifiedBlases,RayMultCapture,RayMultRestmode,GiSpecialCascadesForceOff}`, `r_rtSunDenoise{MaxBilateralRadius,NoiseBoxFilter,NoiseEstimateRadius,Stills,Video,Walkthrough}`, `r_rtColoredShadows*` (11), `r_cascade{MinUsage,SafeZone,ShowFrusta,ShowMaps,TightFitForCapturing,Visualization,RangeCompression}`, `r_shadowMap{ResProj,QualityLevels}`, `r_shadow{OffsetFactor,OffsetUnits,OffsetDynamic,MaxDownscaleStepsOnLowMemory}`, `r_*NumberOfShadowMaps` (3), `r_scalingBeyondBaselineShadowMaps`, `r_updateAllCascades`, `r_updateShadowMaps`.

### 3.3 Exposição, tonemap e pós

| CVar | Linha | Descrição (verbatim) |
|---|---:|---|
| `r_tonemapHighlights` | 252865 | "Tonemapping modification to make clamped highlights visible." |
| `r_tonemapShadows` | 252863 | "Tonemapping modification to make clamped shadows visible." |
| `r_exposureAdaptionSpeed` | 252875 | "Speed to adjust the virtual eye." |
| `r_ssaoFilterMode` | 253172 | "SSAO filtering. 0 = off, 1 = spatial only, 2 = spatial and temporal" |
| `r_bloomIntensity` | 252807 | "Factor to which the light entering the camera is diffused through lens imperfection." |
| `r_vignette` | 252981 | "Amount of vignetting" |
| `r_chromaticAberration` | 252999 | "Creates Wavelength aberrations at the screen edges" |
| `r_sharpening` | 253593 | "Sharpening amount to counter TAA/FSR" |
| `r_dithering` | 253591 | "Dithering for our 8Bit output Rendertarget" |
| `r_whiteBackground` | 253064 | "Replaces the background with no impact on reflections" |

`r_autoExposure`, `r_exposureBrightness`, `r_fov`, `r_projectionType`, `r_orthoWindow`, `r_screenshot`, `r_hwrt`, `r_dlss` **não têm descrição confiável** no arquivo (a linha seguinte pertence a outro bloco) — **não encontrado** o texto; só o nome.

### 3.4 Captura

`r_captureResolution` = "Screenshot or Video resolution" (`:252893`); `r_screenshotRawHdr` = "Generate the raw HDR information in a separate .exr image." (`:252889`); `r_screenshotLayered*` (7 variantes, incl. `IdJsonExport`, `DepthRange`, `ForcePngLayerOutput`); `r_subsampleAllowCapturing`, `r_upscaleAllowCapturing` (captura ignora subsampling/upscale); `r_headless` (`:252815`) = "Set to true to start in headless/windowless mode (also needs -headless param set in EnscapeClient for headless mode)." — única menção a argumento de linha de comando, e é de `EnscapeClient`, não do host.

---

## 4. Classes e passes por área

Fontes: nomes RTTI (`?AV<Classe>@<ns>@renderer@enscape@@`) em `renderer.strings.txt` (2.112 nomes RTTI no total, 520 namespaces em `enscape::renderer`) e `renderer-inspect-native-exports.json` (633 exports).

### 4.1 Cena e mundo — `enscape::renderer::world`

| Classe | Papel |
|---|---|
| `World`, `IWorld`, `WorldDataContainer`, `WorldDataManager(+Base)` | raiz da cena; `initializeSceneRendering`, `saveWorldData` |
| `Entity`, `EntityId`, `ModelEntity`, `ViewEntity`, `ModelEntityManager` | instâncias e views |
| `ModelData`, `ModelDataManager` | malhas + material por modelo |
| `Mesh`, `IndexedMesh`, `IndexedGpuMesh`, `GpuMesh`, `SimpleMesh` (`meshes::rl`) | geometria |
| `Material`, `MaterialDataManager(+Base)`, `MaterialIndexGroup`, `MaterialTextureParameter`, `MaterialParams` | materiais PBR |
| `Light`, `PointLight`, `SpotLight`, `HemisphericalLight`, `LightManager(+Base)`, `LightDataManager(+Base)` | luzes |
| `Camera`, `CameraParams`, `ViewParams`, `Spectator`, `SpectatorTeleporter`, `ISpectator` | câmera/navegação |
| `TimeOfDay`, `TimeData` | hora do dia / sol |
| `SectionPlane(+DataManager/Observer)`, `SectionBox*` | corte |
| `GrassParams`, `WaterParams`, `WindProperties` | vegetação, água, vento |
| `Physics` (Bullet-like), `RigidBody`, `CollisionShape{Box,Sphere,Capsule,ConvexHull,Mesh}` | colisão (walk mode) |

Serialização: **cereal** — exports `InputBindingCreator`/`OutputBindingCreator`/`bind_to_archives` para `PointLight`, `SpotLight`, `HemisphericalLight`, `Entity`, `IndexedMesh`, `ModelEntity`, `ModelData`, `ViewEntity`, `Mesh`, `Light` (`renderer-inspect-native-exports.json`, 380 ocorrências de `cereal@`).

### 4.2 RHI, Vulkan e raster

| Namespace | Classes |
|---|---|
| `rhi` (49) | `RenderExecutor`, `GPUTaskQueueBase`, `GPUTask`, `JobScheduler`, `RenderTargetManager`, `Texture2D/2DArray/3D`, `CubeMapArray`, `Cubemap`, `VBO/IBO/SSBO/UniformBuffer`, `TopLevelAccelerationStructure`, `BottomLevelAccelerationStructure`, `GPUResourceAllocator`, `GpuMemoryTrackerBase`, `TransferMonitor` |
| `vulkan` (59) | `VulkanInitializer`, `VulkanExecutor`, `Device`, `Swapchain`, `RenderPass`, `Framebuffer`, `CommandBuffer/Pool/Queue`, `ComputePipeline`, `GraphicsPipeline`, `RaytracingPipeline`, `DescriptorSet/Layout/Pool`, `ShaderModule`, `Sampler`, `Fence`, `Semaphore`, `TimelineSemaphore`, `QueryPool`, `PipelineCache`, `AmdFsr2`, `AmdFsr3`, `ArmAsr`, `NvidiaDLSS`, `VulkanSoftwareCheckpointing` |
| `rl` (52) | `Renderer`, `RendererBase`, `ViewRenderer`, `RenderWindow`, `SceneRenderingManager`, `SceneTextureManagementNextGen`, `GBuffer`, `SceneBuffer`, `DrawCommandManager`, `ShadowDrawCommandManager`, `ModelRenderManager`, `CullingManager`, `IndexCollectorManager`, `DepthNormalCache(+WithDepthHierarchy)`, `Fog`, `AlphaPass`, `WaterRendererBase/AlphaPass`, `GrassRenderer`, `VirtualCameraRenderer`, `LowMemoryHandler`, `FrameAccumulationDependency` |

Métodos que revelam o pipeline: `VulkanExecutor::{startFrameApi, prepareDescriptorSets, prepareResourcesAndRecordCommands, setupPushConstants, submitPendingCommands, blit, copyImageToImage, downloadBufferContents}`; `Device::{createComputePipeline, createGraphicsPipeline, createRaytracingPipeline}`; `SceneTextureManagementNextGen::{mipRequestBudgetingGreedy, reserveMemoryAndAdjustQualityIfRequired, queueLodRequestReadback}`.

### 4.3 BVH e ray tracing

| Namespace | Classes |
|---|---|
| `bvh::rl` (13) | `AccelerationStructureScheduler(+StateManager)`, `SoftwareBvhBuilder`, `SoftwareBvhUpdater`, `BvhSpecificAnimationsUpdaterDelegate` |
| `bvh::vulkan` (3) | `VulkanBvhBuilder`, `VulkanBvhUpdater`, `CompactionQueryPool` |
| `bvh::rhi` (3) | `BvhBuilderBase`, `BvhUpdaterBase`, `BvhCacheEntryPlaceholder` |
| `architect::bvh::rl` (12) | `BvhArchitect(+Base/AdaptiveMeta)`, strategies `MeshletGroup`, `Meshlet`, `Shape`, `SimplifiedBlases`; `GpuHwrtArchitectureCreator`, `GpuSwrtArchitectureCreator` |
| `culling::bvh::rl` (13) | `BvhCullingGI`, `BvhCullingSunShadows`, `BvhCullingArtificialLights`, `BvhAnimationUpdateSelector*` |
| `attributes::bvh::rl` (6) | `BvhAttributeBuilder{GI,Shadows,SunShadows,ArtificialLights,Base}` |
| `cache::bvh::rl` (23) | `BvhAnimatedModelCache`, `BvhMeshletModelCache`, `BvhMeshletInstanceCache`, `EvictionStrategy`, `MemoryBudgetGI` |
| `meshlets::bvh::rl` (4) | `MeshletUnwrapperBvhProcessor`, `AccelerationStructureMeshletProcessorBase`, `BvhMeshlet`, `BvhMeshletInstance` |
| `gi::rl` (7) | `GiPass`, `GiStrategyBase/Swrt/Hwrt`, `GiPathSpaceFiltering`, `AlphaOcclusionGenerator`, `ProjectedSurfaceAreaEstimator` |
| `hwrt::gi::rl` | `MeshletBoundingBoxBvh`, `GiStrategyHwrt` |
| `lighting::rl` | `ReSTIRPass`, `TiledLightShading` |
| `maplets::gi::rl` (14) | `MapletMaintainerBase`, `LightmapMaintainer`, `MeshletLightmapRenderer`, `MapletSizeCalculator`, `MapletProcessorCommon` |

Fluxo de BVH: `Renderer::{registerGiBvhScheduler, registerSunShadowBvhScheduler, registerArtificialLightsBvhScheduler}` (`renderer.strings.txt`, métodos de `Renderer::rl`) → `AccelerationStructureSchedulerFactory::{createGiBvhScheduler,…}` → `VulkanBvhBuilder::{buildAndCompactBLASes, buildBvh, updateASForDynamicModels}`.

### 4.4 Denoise, upscale e AA

| Classe | Evidência |
|---|---|
| `NvDenoiser`, `NvReblurDenoiser`, `NvRelaxDenoiser`, `NvSigmaDenoiser` (`denoiser::rl`) | RTTI; texturas `NvSigmaDenoiserTexture`, `NvRelaxDenoiserTexture`, `NvReblurDenoiserTexture` |
| `NvidiaDLSS::{initializeDLSSFeatures, evaluateDLSS, releaseDLSSFeature}` | `renderer.strings.txt:245049` |
| `AmdFsr2`, `AmdFsr3`, `FsrBase`, `ArmAsr` (`vulkan`) | RTTI |
| `TemporalAA`, `TemporalUpscaleCommon`, `FsrReactiveMask` | shaders + CVars `r_tempAa*` |

### 4.5 Pós-processamento

`post::rl` (11 símbolos RTTI, 9 classes): `ArtMode`, `ExposureControl`, `SSAO`, `AutoExposure`, `Bloom`, `Dof`, `DofIndicator`, `MotionBlurPost`, `SunGlare` (o tonemap não tem classe RTTI própria — vive em `ToneMapping.glsl` + `ToneMappingParams`, acionado por `post::ExposureControl`).

### 4.6 Atmosfera, céu e sol

| Classe | Evidência |
|---|---|
| `sky::rl::AtmosphereRenderer` | RTTI; métodos `load{Transmittance,Scatter,Irradiance,Noise}Texture` (`renderer.strings.txt:246885–246913`) |
| `sky::rl::SkyScreenRenderer` | RTTI; ctor recebe `RenderExecutor`, `RenderTargetManager`, `AtmosphereRenderer`, `CubemapManager`, `CVarRegistry`, `RenderingMode`, `TimeOfDay` (`renderer.strings.txt:269003`) |
| `sky::rl::SkyBoxDrawer` | `initialize`, `updateSkybox`, `updateThumbnailSkybox` |
| `rl::CubemapGenerator`, `CubemapManager` | `initialize`, `update`; shaders `cubePreprocess.glsl`, `copyCubemap.glsl`, `CubeFilter.glsl` |
| `world::TimeOfDay`, `TimeData` | sol/relógio |
| `shadow::rl::RaytracedSunlight`, `SunShadows`, `SunShadowsHybrid` | `initialize`; shaders `RTSunLight.rgen` |
| `shadow::rl::ShadowGeneratorDirectional(+Base/AnimatedOnly)`, `LocalShadowMapGenerator(+Base)` | cascatas CSM |
| `capture::detail::ToDKeyframeInterpolator` | animação de hora do dia em vídeo |

Recursos e FBOs nomeados (`renderer.strings.txt:246890–246925`): `AtmosphereRendererFboManager`, `AtmosphereRenderer::{Scatter, Transmittance, Irradiance, NoiseHighRes, ScreenSkyTex, ShadowMap, SunOccluderTexture}`, `AtmosphereParams`, `SkyAtmosphereParams`, `SkyCacheParams`, `WeatherTex`, `CirrusTex`, `CurlTex`, `MoonTex`, `NightSky`, `CloudShadowMap`, `SunOcclusionWrite`, `HORIZONPLATE`, `SKY_CUBEMAP`, `SKY_SCREEN`, `HQ_CUBEMAP`, `FULL_SKY_UPDATE`, `CLOUD_SHADOWMAP`, `NUM_PLANES`. Consumidores: `SkyboxLighting.glsl` (IBL), `CloudShadow.glsl` (sombra projetada), `Fog.glsl` (aerial perspective).

**Leitura arquitetural:** `SkyScreenRenderer` guarda o céu num cubemap (`r_screenSpaceSky=false`) ou desenha em screen space a cada frame; `AtmosphereRenderer` produz LUTs a partir dos `.raw` + `weather.ktx2`; `CloudShadow` deriva um shadow map de nuvens de longa distância; `Fog` faz raymarch half-res + upsample e recebe `HorizonPlate` como fallback de horizonte.

### 4.7 Captura

| Classe | Papel |
|---|---|
| `CaptureController`, `CaptureBaseclass` | orquestra |
| `Screenshot`, `BatchScreenshot`, `LayeredAccumulator` (+`KeyframeRenderable`, `KeyframeIndicatorsRenderable`) | still e acumulação em camadas |
| `Panorama` (+`VirtualCameraRenderer`) | panorama (cubemap + `PanoramaStitch.glsl`) |
| `VideoCaptureController`, `VideoEncoder`, `VideoRecorder`, `IVideoEncoder`, `VideoPathVisualizer`, `detail::{Fov,ToD,FocalDistance}KeyframeInterpolator` | vídeo com keyframes |
| `GLTFExport`, `MitsubaExport`, `ExportBase` | export de cena |
| `BenchmarkRecorder` | benchmark |

API pública correspondente (exports): `EnscapeAPI_CaptureImage`, `CaptureImageToHostMemory`, `CapturePanorama`, `CaptureVideo`, `CaptureFavoriteViews`, `CancelCapturing`, `ShowCaptureSafeFrame`, `EncodePNG`, `CreateKeyframe(WithIndex)`, `DeleteKeyframe`, `EnterKeyframe`, `ExitKeyframe`, `SetVideoPath(Params)`, `PreviewVideoPath`, `GenerateVideoThumbnail`.

### 4.8 API de atmosfera exposta ao CAD (ausências importantes)

`renderer-inspect-native-exports.json` → 461 `EnscapeAPI_*`. Buscas por termo:

| Termo | Resultado |
|---|---|
| `Sky` | `ExtractSkyboxParameters`, `ValidateSkyboxFile` (2) |
| `Sun` | `GetSunPosition`, `SetSunPosition`, `GetSunLightDirection`, `SetSunLightDirection` (4) |
| `Atmosphere` / `Cloud` / `Weather` / `Exposure` | **0** |
| `Time` | `GetDateTime`, `SetDateTime`, `SetTime`, `RegisterDateTimeChangedCallback` |
| `Location` / `North` | `Get/SetProjectLocation`, `Get/SetNorthAngleOffsetRadians` |

Ou seja: exposição, nuvens, densidade de névoa e qualidade **não** passam pela API do CAD — são settings/UI do host (`Enscape.Settings.dll`, `renderer.settings.*`). Para o Hestia isso é uma decisão de produto: nosso protocolo pode (e provavelmente deve) expor atmosfera explicitamente.

### 4.9 Fluxo de frame (deduzido de símbolos)

```
RenderWindow::update                                   (RL)
  └─ RenderWindow::initConsoleVariables / setupVulkanOnly
  └─ WorldDataManagerBase::saveWorldData / initializeSceneRendering
  └─ Renderer::{prepareHybridShadows, register*BvhScheduler}
       └─ AccelerationStructureScheduler (GI / SunShadow / ArtificialLights)
  └─ ViewRenderer(RenderExecutor, RendererErrorState, WorldDataManagerBase, ViewDataManager,
                  LightManager, CVarRegistry, CubemapManager, AtmosphereRenderer,
                  TimerBase, BrdfLookupTable, GPUResourceAllocator, ICaptureStateQuery)   [strings:269009]
       ├─ CullingManager → CullingCompact / CullingResolve
       ├─ FillGBuffer / DrawRenderables (bindless) → GBuffer (albedo, normal, depth, velocity, material)
       ├─ Shadows: ShadowMapShader (CSM) → SunShadow* ; SIGMA_* (NRD) ; RTShadows*
       ├─ Lighting: TiledLightShading ; ReSTIRPass ; GiPass (SWRT/HWRT) ; PathSpaceFiltering
       ├─ Sky: AtmosphereRenderer → SkyCache/SkyScreenRenderer → SkyboxLighting (IBL)
       ├─ Fog / CloudShadow / HorizonPlate
       ├─ Alpha/Water pass → SSAO → Dof → MotionBlur → TemporalAA → Denoise(NRD/DLSS/FSR)
       └─ ToneMapping → Composite → LinearToSrgbBlit  → ViewRenderer::CompositeResult
  └─ CaptureController (se captura) → Screenshot / Panorama / VideoEncoder
```

Cada seta acima tem símbolo correspondente listado nas seções 4.1–4.7; a **ordem** é inferida de nomes de shaders e recursos, não de decompilação — ver lacuna L3.

---

## 5. Evidências

### 5.1 Arquivos analisados

| Arquivo | Tamanho | Uso neste doc |
|---|---:|---|
| `/tmp/opencode/enscape/install.xml` | 631.039 B | FileSets, caminhos, shaders, texturas (fonte primária) |
| `/tmp/opencode/enscape/Enscape.Renderer.dll` | 28.268.368 B | SHA-256 `a5d678ae…7ea5f`; 633 exports; imports |
| `/tmp/opencode/enscape/Enscape.RendererHost.exe` | 225.616 B | não gerenciado (`cli-directory-absent`) |
| `/tmp/opencode/enscape/renderer.strings.txt` | 2.931.729 B / 272.835 linhas | RTTI, CVars, nomes de recurso |
| `/tmp/opencode/enscape/head.strings.txt` | 451.656 B / 30.502 linhas | host (pouco útil: sem `--flags`, sem JSON schema) |
| `/tmp/opencode/enscape/renderer-inspect-native-exports.json` | 87.081 B | 633 exports |
| `/tmp/opencode/enscape/renderer-inspect-pe-imports.json` | 248.976 B | 29 imports + 5 delay |
| `/tmp/opencode/enscape/renderer-inspect-gpu-code-objects.json` | 2.320 B | `objects: []`, `kernels: []`, `ptx_artifacts: []` — nenhum code object GPU (DXIL/PTX/cubin) detectado |
| `/tmp/opencode/enscape/solid_full.bin` | 1.248.843.103 B | conferência de assets (sem novidades) |
| `/tmp/opencode/enscape/renderer-inspect-binary-layout.json` | 972 B | **falhou**: `provider_unavailable` (pwntools) — sem seções/entropia |

### 5.2 Comandos usados (reproduzíveis)

```bash
# FileSets e FNs
python3 - <<'EOF'
import re
x=open('install.xml',encoding='utf-8',errors='replace').read()
for m in re.finditer(r'<FileSet Name="([^"]+)"([^>]*)>(.*?)</FileSet>', x, re.S):
    print(m.group(1), len(re.findall(r'<FN', m.group(3))))
EOF

# Shaders instalados
grep -oE '[^\\>]+\.(glsl|spirv|rgen|rint|inl)' install.xml | sort -u | wc -l

# CVars
grep -ohE '\br_[A-Za-z][A-Za-z0-9_]{2,60}' renderer.strings.txt | sort -u | wc -l     # 559
grep -n '^r_cloudDensity$' renderer.strings.txt                                      # 252941

# RTTI por namespace
grep -oE '([A-Za-z0-9_]+)@((?:[A-Za-z0-9_]+@)*)renderer@enscape@@' renderer.strings.txt | sort -u

# Imports/delay-imports
python3 -c "import json;d=json.load(open('renderer-inspect-pe-imports.json'))['normalized_result'];print([i['name'] for i in d['imports']],[i['name'] for i in d['delay_imports']])"

# Assets no payload Solid
strings -n 5 solid_full.bin > /tmp/solid.strings.txt
grep -aoE '[A-Za-z0-9_.\-]+\.(ktx2|dds|exr|hdr|spirv|glsl|raw|fwt|epw)' /tmp/solid.strings.txt | sort -u
```

### 5.3 Âncoras de linha citadas

| Assunto | Local |
|---|---|
| `RendererHost` FileSet inicia | `install.xml:1534` |
| `Data\Horizons` (8 ktx2) | `install.xml:1536–1543` |
| `EnscapeSettings.json` / `StandaloneEnscapeSettings.json` | `install.xml:1546` / `1550` |
| `nvngx_dlss.dll` | `install.xml:1559` |
| Bloco de shaders (459) | `install.xml:1675–2133` |
| Texturas `Common\Atmosphere` (9) | `install.xml:2140–2148` |
| `Common\Lensflare` (5) | `install.xml:2174–2178` |
| `Renderer\Bin64` | `install.xml:3719–3739` (release RPC) |
| `Chaos.Envision.LiveLink.dll` | `install.xml:3537` |
| `Enscape.RendererApi/SceneModel/StandaloneHost/RendererHost.exe` | `install.xml:3603/3606/3609/3605` |
| Bloco `AtmosphereRenderer` | `renderer.strings.txt:246885–246925` |
| `NvidiaDLSS` | `renderer.strings.txt:245049` |
| Params de `ToneMapping` (defines) | `renderer.strings.txt:247027–247038` |
| Settings PascalCase (atmosfera/visual) | `renderer.strings.txt:247553–247580` |
| Registro de CVars | `renderer.strings.txt:252695–253782` |
| RTTI `AtmosphereRenderer` | `renderer.strings.txt:271088` |
| Ctor de `SkyScreenRenderer` (deps) | `renderer.strings.txt:269003–269005` |
| Ctor de `ViewRenderer` (deps) | `renderer.strings.txt:269009` |

---

## 6. Lacunas e próximos passos

| ID | Lacuna | Por que strings/XML não bastam | Próximo passo |
|---|---|---|---|
| L1 | Fórmula física da atmosfera (Rayleigh/Mie/ozone, escala de altura, raio do planeta) | Não há strings `Rayleigh`/`ozone`/`mie`; só LUTs `.raw`. Não se sabe se as LUTs são geradas em runtime ou assadas | Ghidra em `AtmosphereRenderer::loadTransmittanceTexture` / `loadScatterTexture` (`0x…` não resolvido) para ver se há loop de integração ou só upload |
| L2 | Conteúdo/dimensão das LUTs `.raw` | `install.xml` não tem `Size`; os `.raw` não foram extraídos | Extrair do `solid_full.bin` só os headers (dimensão, canais, float16/32) — leitura binária, sem copiar conteúdo |
| L3 | Ordem exata dos passes por frame | Inferida de nomes; `Renderer::update` não foi decompilado | Ghidra em `Renderer::update`/`ViewRenderer::render` e instrumentar `r_graphNextFrame` / `r_logNextFrame` em execução |
| L4 | Semântica dos settings PascalCase vs CVars | Bloco `247553–247580` é lista de chaves, sem tipo/intervalo | Ler `Enscape.Settings.dll` (IL) e `EnscapeSettings.json` do instalador (necessita Wine/.NET) |
| L5 | Layout de `EnscapeSettings.json` / `StandaloneEnscapeSettings.json` | Só o nome do arquivo está no manifesto; conteúdo vive no payload | Extrair e ler os JSON (são texto, não código) |
| L6 | Modelo de nuvens (volumétrico? 2.5D?) | Só `CloudShadow`, `NUM_PLANES`, `curl`, `cloudShape.raw` | Decompilar `SkyAtmosphere.glsl` (é texto — **legível sem Ghidra**) e `AtmosphereLib.glsl` |
| L7 | Denoiser: quais passes NRD são usados em cada modo | `.spirv` presente, seleção é runtime | Instrumentar `r_giNvDenoising`/`r_restirNvDenoising` ou decompilar `NvReblurDenoiser::draw` |
| L8 | Custo/qualidade real (ms por passe) | Análise estática não mede | Executar em Windows/Wine com `r_profiler`/`r_tracy` |
| L9 | Formato do pacote Solid (para reextrair seletivamente) | Já resolvido em `ANALISE-INSTALADOR.md` (§2, item 4); este doc não reabriu | Reusar o descompressor existente |
| L10 | `renderer-inspect-binary-layout.json` falhou | `provider_unavailable` (pwntools ausente) | Reexecutar com `REA_PWNTOOLS_PYTHON` ou usar `objdump -h` |

**Sugestão de prioridade para F0.2/F0.3 (cena/captura e atmosfera):** L6 é o de melhor custo/benefício — `SkyAtmosphere.glsl` e `AtmosphereLib.glsl` são **arquivos-texto** listados no manifesto; lê-los responde nuvem, fase, integração e mapping dos `.raw` sem Ghidra. Depois L5 (JSONs) e L3.

---

## 7. O que NÃO copiar

Este inventário existe para **comportamento e arquitetura**, não para reuso de material proprietário. Vedado:

1. **Código** de `Enscape.Renderer.dll`, `EnscapeClient.exe`, `Enscape.WindowAPI.dll`, `Enscape.RendererHost.*`, `Enscape.SceneModel.dll`, `Enscape.RendererApi.dll`, `Chaos.*` — nem decompilado, nem traduzido, nem "inspirado" linha a linha.
2. **Shaders** `.glsl`, `.spirv`, `.rgen`, `.rint`, `.inl`, `.h` sob `Renderer\SystemData\Shaders` — inclusive os 29 `.spirv` do NRD. Nada de copiar `AtmosphereLib.glsl`, `SkyAtmosphere.glsl`, `Fog.glsl`, `CloudShadow.glsl` para `shaders/` do Hestia.
3. **Texturas, LUTs e assets**: `transmittance.raw`, `inscatter.raw`, `irradiance.raw`, `cloudShape.raw`, `weather.ktx2`, `cirrus.*`, `curl.png`, `moonTexture.ktx2`, `nightsky.*`, `Lensflare/*`, `ltc_*.dds`, `Horizons/*.ktx2`, grama, água, hachuras, ícones, fontes.
4. **Modelos** `.gltf`/`.bin` (câmera, gizmos, grass mesh) e famílias `.rfa/.rft`.
5. **Binários de terceiros** redistribuídos pelo Enscape (`amd_fidelityfx_*`, `ffx_fsr*`, `nvngx_dlss.dll`, `cudart`, FFmpeg, Noesis, assimp, GDAL, Radiance, Apache, OpenCASCADE). Se o Hestia precisar de FSR/DLSS, a via é a **dependência oficial do fornecedor**, não o arquivo do Enscape.
6. **Dados climáticos** `.fwt`/`.epw` do pacote MTE.

O que **pode** ser usado como referência (e é o objetivo deste doc):

- a **lista de conceitos** (atmosfera com LUTs, sky cache em cubemap, cloud shadow map, fog half-res com upsample, CSM + RT sun shadows com cone);
- o **conjunto de parâmetros** e seus nomes/semânticas públicas (`r_*`, descrições citadas);
- a **decomposição em passes** e as dependências entre eles;
- as **escolhas de arquitetura** (host/renderer separados, Vulkan, shaderc em runtime, NRD como biblioteca).

Toda implementação no Hestia deve ser **original**: WGSL/Rust próprios, com LUTs geradas pelo nosso código ou aproximações analíticas nossas, sem arquivos do Enscape.
