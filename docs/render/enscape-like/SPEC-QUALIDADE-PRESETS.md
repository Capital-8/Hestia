# SPEC-QUALIDADE-PRESETS — presets, resolução, limites e mapeamento de CVars (F0.16)

**Task:** F0.16 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Produto analisado:** Enscape 4.21.0.1088 (`Enscape.Renderer.dll`, `Enscape.Settings.dll`, shaders decodificados)
**Método:** leitura estática de strings, dumps de .NET e GLSL já decodificados. **Sem Ghidra.** Nenhum código de produção foi alterado; nenhum shader/LUT/binário entrou no repositório.
**Documentos irmãos:** `INVENTARIO.md` (registro de CVars), `SPEC-ATMOSFERA-V2.md` + `SPEC-ATMOSFERA-V2-COMPLEMENTO.md` (atmosfera, preset de exemplo), `SPEC-POST-AA-LENTE.md` (F0.14 — pós/AA/lente), `SPEC-GI-RT-SOMBRAS.md` (F0.13 — GI/RT/sombras), `SPEC-MATERIAIS-PBR.md` (F0.12), `SPEC-TERRENO-VEGETACAO-AGUA.md` (F0.15), `BENCHMARK.md` (F0.6 — orçamentos), `docs/render/UI.md` e `docs/render/FLUXO.md` (contrato do Hestia). Este documento complementa, não substitui.

> **STATUS: NORMATIVO para presets de qualidade (C05/C06/C23).** A tabela §7, reconciliada com F0.13/F0.14 em
> `docs/render/SCHEMAS.md §3.2`, é a **única** definição de preset do produto. A taxonomia canônica é
> `draft | medium | high | ultra | capture`; `capture` **não** é alias de `ultra`. Onde este documento divergir de
> F0.13/F0.14, vale a reconciliação de `SCHEMAS.md §3.2` (4 cascatas, taps por preset, GI desligada na v1, FXAA v2).

**Fontes e convenção de citação**

| Sigla | Arquivo | Raiz |
|---|---|---|
| `renderer.strings.txt:L` | strings do `Enscape.Renderer.dll` (registro de CVars em `:252695–253782`) | `/tmp/opencode/enscape/` |
| `settings-ascii.txt:L` | dump ASCII do `Enscape.Settings.dll` (**gerado por esta task**) | `/tmp/opencode/f09/` |
| `settings-u16.txt:L` | dump UTF-16 do `Enscape.Settings.dll` (**gerado por esta task**) | `/tmp/opencode/f09/` |
| `<shader>.glsl:L` | GLSL decodificado (`SHADER-CODEC.md`) | `/tmp/opencode/f09/all/` |
| `<doc>.md:L` | docs do próprio Hestia | `docs/render/` |

> **Aviso de integridade do pool de strings.** No registro de CVars o padrão "nome na linha L, descrição em L+1" vale na **maioria** dos casos (heurística do `INVENTARIO.md:255`), mas há deslocamentos verificados (ex.: `r_postSaturation` `:253090` fica com "Total number of quality levels" `:253091`; a descrição real está em `:253099`). Toda citação abaixo aponta **nome e descrição separadamente** quando a adjacência não é semântica.
>
> **Nível de confiança:** **[C]** confirmado no texto · **[I]** inferido (justificado) · **[?]** não resolvido · **não encontrado** = a evidência não existe nos artefatos.

---

## Resumo executivo

1. **O painel do Enscape tem 4 presets de qualidade** — `renderer.settings.visual.quality.{draft, medium, high, ultra}` (`renderer.strings.txt:247604-247607`), com títulos/textos em `:247611` e `:247628-247631`. O valor é persistido no campo `RenderQuality` (`:247563`; = **2** no preset de exemplo, `settings-u16.txt:381-383`) e escrito no CVar **`sys_spec`** (tabela `RendererVariable` do `Enscape.Settings.dll`, `settings-ascii.txt:22667`) **[I]**.
2. **`r_forceQualityMode` não é dirigido pelo painel** — o nome aparece só no registro (`renderer.strings.txt:253078`, descrição `:253079`) e **não** aparece no `Enscape.Settings.dll`. É o CVar do **protocolo de benchmark** (`BENCHMARK.md:122`, `:148`, `:174`).
3. **Há um segundo piso de qualidade no shader:** o *permutation* `QUALITY_MODE` ∈ {`QUALITY_DEFAULT`=0, `QUALITY_HQ`=1, `QUALITY_HQ_CAPTURING`=2} (`AlphaClearCoat.glsl:208-210`) é usado em **54 arquivos / 96 diretivas `#if`** (D2 da `AUDITORIA-SHADERS.md`; a primeira versão deste documento dizia 50/87). Efeito dominante: **taps de PCSS 8 (HQ) vs 4 (default)** (`SunShadow.glsl:885/897`); em GI muda limiares, nº de interseções e rejeição aleatória (`Gi.glsl:2568-2573`, `:5790-5809`, `:6056-6060`).
4. **Resolução** é um conjunto de 4 mecanismos independentes: dimensão fixa (`r_renderingResolution` `:252763`), janela (`r_windowResolution` `:252817`, `r_fixedRenderingResolution` `:252809`), **subsample por FPS** (`r_subsampleAutomatic` `:252779`) e **upscale por memória** (`r_upscaleAutomatic` `:252771` + limiar em MB `:252761`), mais DLSS (`:253709`, 0–7) / FSR (`:253697`, 0–4) / TAA (`r_tempAa` `:252811`).
5. **Limites** existem por categoria (textura, BVH/triângulos, shadow maps, memória, passes), mas **quase nenhum tem número default no binário**. O único default numérico explícito em descrição é `r_baseTextureBaseResolutionExponent = 9 → 512` (`:253666`). **Limite de contagem de luzes: não encontrado.**
6. **UI%→valor:** a tabela de campos existe (`settings-u16.txt:299-531`, 76 campos) e o **mapeamento campo→CVar existe** (`settings-ascii.txt:22641-22722`). O **fator numérico** (o que `FogHeight 70` vira em metros, o que `SunPower 80` vira de intensidade) é calculado na CPU e **não encontrado**; só há âncora para `CloudDensity` (`%÷100`, convenção já adotada em `BENCHMARK.md:80`).
7. **Defaults de fábrica: não encontrados.** O registro de CVars não guarda valores (`INVENTARIO.md:255`); os defaults reais vivem em IL do `Enscape.Settings.dll` (`DefaultRenderQuality`, `settings-ascii.txt:22104`) e não foram lidos. O bloco `VisualSettingsPresets` é **preset de exemplo**, não default.
8. Este documento fecha a **§7/§8 (presets e UI%→valor)** da F0.16 e entrega a **tabela v1 de presets** (§7) com âncoras Enscape × escolhas Hestia.

---

## 1. Presets e o que cada um liga

### 1.1 Os três planos de qualidade que coexistem

| Camada | O que é | Evidência | Conf. |
|---|---|---|---|
| **UI (4 botões)** | `draft`, `medium`, `high`, `ultra` | `renderer.strings.txt:247604-247607` (`renderer.settings.visual.quality.*`), título `:247611`, textos `VisualQuality{Draft,Medium,High,Ultra}Text` `:247628-247631` | **[C]** |
| **Campo persistido** | `RenderQuality` (enum inteiro) | `renderer.strings.txt:247563`; valor `2` no preset de exemplo `settings-u16.txt:381-383` / `:934-936` | **[C]** |
| **CVar de sistema** | `sys_spec` | nome `renderer.strings.txt:254134`; é o **único** CVar de qualidade na tabela `RendererVariable` do Settings (`settings-ascii.txt:22667`); `Setting+RenderQuality` existe (`settings-ascii.txt:22583`) | **[I]** |
| **CVar de runtime** | `r_forceQualityMode` | `renderer.strings.txt:253078`; **ausente** do `Enscape.Settings.dll` | **[C]** (ausência) |
| **Permutation de shader** | `QUALITY_MODE` 0/1/2 | `AlphaClearCoat.glsl:208-210`; 54 arquivos | **[C]** |

> A ponte `RenderQuality → sys_spec` é **inferida**: o bloco `RendererVariable` contém exatamente **um** CVar de qualidade e a lista de settings contém exatamente **um** campo de qualidade, e eles são vizinhos plausíveis na ordem do pool (grupo artístico `am_*` → `sys_spec` → `r_upscaleAllowCapturing`, `settings-ascii.txt:22665-22668`). Não há literal pareando os dois. **[I]**

### 1.2 Enumerações de qualidade encontradas (e sua ambiguidade)

| Enum | Linha | Texto | Dono provável | Conf. |
|---|---|---|---|---|
| A | `renderer.strings.txt:253551` | `-1: Default, 0: Draft, 1: Low, 2: Medium, 3: High, 4: Capture` | `r_forceQualityMode` (`:253078`) **ou** `r_restirQualityPreset` (`:253558`, sem descrição adjacente) | **[?]** |
| B | `renderer.strings.txt:254075-254079` | `Sets the graphics detail level: 0 - Low / 1 - Medium / 2 - High / 3 - Ultra` | vizinho de `s_debug` (`:254074`) — bloco de comandos de console, semântica incoerente | **[?]** |
| C | `renderer.strings.txt:253071` | `-1= Automatically adjust, 0= Force DEFAULT, 1= Force HQ, 2= Force HQ_CAPTURING` | `r_polystyrolTransmission` (`:253070`) — **mesmo trio** do `QUALITY_MODE` do shader | **[C]** |

A enum A é a **única** que casa com `RenderQuality = 2 = medium` (leitura do `SPEC-ATMOSFERA-V2-COMPLEMENTO.md:420`). A enum B casa com a **contagem** dos 4 botões da UI (Low/Medium/High/Ultra = 4) mas não com os **rótulos** (Draft/Medium/High/Ultra). **Não é possível decidir sem executar o produto** — ver lacuna **G1** (§8).

### 1.3 O que `sys_spec` efetivamente liga/desliga (evidências indiretas)

Nenhuma tabela preset→lista-de-CVars foi encontrada; o que existe são **efeitos condicionados a `sys_spec`** citados nas descrições:

| Efeito por nível | Evidência |
|---|---|
| Passos de raymarch da névoa: `-1` = automático **"depending on the sys spec"** | `renderer.strings.txt:252857-252858` (`r_fogRaymarchStepCount`) |
| Limiar de LOD de cluster: `If < 0.0, select via sys_spec` | `renderer.strings.txt:253201` (`r_triangleClusterLodUvThreshold`) |
| ReSTIR ignora textura de albedo / fresnel em **`sys_spec <= 2`** | `:253495`, `:253497` |
| GI ignora albedo/fresnel em **`sys_spec 2`** | `:253503`, `:253505` |
| Sombras coloridas (sol) ignoram albedo/fresnel em **`sys_spec 0` e `1`** | `:253511`, `:253513` |
| Sombras coloridas SWRT: auto ativa em **`sys_spec 3` e nas capturas** | `:253501` |
| Log de mudança em runtime | `sys_spec changed` (`:248470`) |

Leitura: `sys_spec` é um **tier de hardware 0..3** (0/1 = baixo, 2 = médio/alto, 3 = alto) e as **capturas** recebem um nível próprio acima do 3 (coerente com o `4: Capture` da enum A) **[I]**.

### 1.4 O que o `QUALITY_MODE` (DEFAULT / HQ / HQ_CAPTURING) muda no shader

| Área | DEFAULT (0) | HQ (1) | HQ_CAPTURING (2) | Evidência |
|---|---|---|---|---|
| Sombras (PCSS) | **4 taps** | **8 taps** | 8 taps | `SunShadow.glsl:884-897`; idem `SkyAtmosphere.glsl:967-984`, `Fog.glsl:971-984`, `ShadowMapShader.glsl:1038-1051`, `SkyboxLighting.glsl:2159-2172`, `SunLight.glsl:1084-1097` |
| GI — limiar | 0,3 | 0,4 | 0,4 | `Gi.glsl:2568-2572` |
| GI — `MAX_INTERSECTIONS` (difuso) | 32 | 128 | 128 | `Gi.glsl:5788-5795` |
| GI — `MAX_INTERSECTIONS` (especular) | 64 | 128 | 128 | `Gi.glsl:5797-5809` |
| GI — rejeição aleatória de amostra | **ativa** | desativada | desativada | `Gi.glsl:6150-6155` |
| GI/PathTrace — nº de iterações | 2 | — | **8** | `Gi.glsl:3613-3618`, `PathTrace.glsl:13041-13046` |
| Alpha (clearcoat) | recusa precoce só em `idx == −1` | `idx <= 0` quando `QUALITY_MODE > DEFAULT && !FULL_RES` | — | `AlphaClearCoat.glsl:3275` |

Total: **54 arquivos** declaram/usam `QUALITY_MODE` (grep `#if.*QUALITY_MODE` no dump dos 430 shaders), com **96** diretivas — **76** `#if defined(QUALITY_MODE) && QUALITY_MODE > QUALITY_DEFAULT`, **10** `#if QUALITY_MODE > QUALITY_DEFAULT`, **5** `== QUALITY_HQ_CAPTURING`, **2** `== QUALITY_DEFAULT` e **3** outras (`!= DEFAULT`, `> DEFAULT && !FULL_RES`, `defined(DIFFUSE) && …`). Correção da D2 da `AUDITORIA-SHADERS.md` (versão anterior: 50 arquivos / 87 diretivas).

### 1.5 Nuvens, céu e GI: o que **não** é controlado por preset

Os passos de nuvem são escolha de **permutação de modo**, não de preset:

| Modo | Passos de nuvem | Passos de luz | Evidência |
|---|---:|---:|---|
| build `REFERENCE` | **220** | **100** | `SkyAtmosphere.glsl:1465-1470` |
| `SKY_SCREEN` / `HQ_CUBEMAP` | **120** | **14** | `SkyAtmosphere.glsl:1473-1475` |
| cubemap (`SKY_CUBEMAP`) | **80** | **5** | `SkyAtmosphere.glsl:1476-1479` |

`#ifdef REFERENCE` só existe em `PathTrace.glsl` e `SkyAtmosphere.glsl` (grep) — é um build de validação, **não** um preset de usuário **[I]**. O `r_screenSpaceSky` (`renderer.strings.txt:253104`, desc `:253105`) escolhe céu em tela "high quality" vs cubemap; `r_skyboxUpdateInterval` (`:253130`) controla o ritmo do cache.

**GI:** `r_gi = 0` desliga toda a iluminação indireta (`:253179-253180`), `r_restir` liga/desliga ReSTIR (`:253552-253553`), `r_bvhRayTracingMode` 0=AUTO / 1=HWRT / 2=SWRT (`:253319-253320`) e `r_hwrt` existe (`:253494`, descrição adjacente incoerente). Nenhum desses é exposto no painel.

### 1.6 Captura = nível próprio

| Controle | Evidência |
|---|---|
| `r_captureResolution <w> <h>` — "Screenshot or Video resolution" | `renderer.strings.txt:252893` |
| `r_captureOriginalRes` — "If true, the current screen resolution is taken for captures." | `:252887` |
| `r_screenshotRawHdr` — gera `.exr` ao lado do PNG | `:252889` |
| `r_upscaleAllowCapturing` — "Use upsampling if out of memory **also when capturing**" | `:252759` |
| `r_subsampleAllowCapturing` — "Used for tests." | `:252767` |
| `r_profileMode` — fixa resolução, desliga subsample, desliga restmode… | `:252823` |
| permutation `QUALITY_HQ_CAPTURING` (§1.4) | shaders |
| benchmark usa `r_forceQualityMode <preset>` | `BENCHMARK.md:122`, `:148`, `:174` |

### 1.7 O que **não** foi encontrado em §1

- **Tabela preset → lista de CVars** (o que `draft` liga/desliga vs `medium` vs `high` vs `ultra`): **não encontrado**.
- **Mapeamento rótulo UI → inteiro** (`draft`=0? `ultra`=3?): **não encontrado** (lacuna G1).
- **Default de `RenderQuality`**: método `DefaultRenderQuality` existe (`settings-ascii.txt:22104`) mas o valor está em IL, não lido: **não encontrado**.
- **Uso de `r_forceQualityMode` pela UI**: **não encontrado** (ausente do Settings.dll).

---

## 2. Resolução / upscale / subsample

### 2.1 CVars de dimensão

| CVar | Linha | Descrição (verbatim) |
|---|---:|---|
| `r_renderingResolution` | 252763 | "Rendering dimensions." |
| `r_windowResolution` | 252817 | "Window dimensions." |
| `r_fixedRenderingResolution` | 252809 | "If enabled resolution will not change when window is resized." |
| `r_captureResolution` | 252893 | "Screenshot or Video resolution" |
| `r_captureOriginalRes` | 252887 | "If true, the current screen resolution is taken for captures." |
| `r_viewThumbResolution` | 253585 | "Rendering resolution of the favorite view thumbs" |
| `r_footprintImageResolutionPixelsPerMeter` | 253744 | "Suggested resolution in pixels per meter for rendering the footprint image. Not guaranteed to be used because of hardware limits" |

### 2.2 Subsample (escala de shading por FPS)

| CVar | Linha | Descrição |
|---|---:|---|
| `r_subsample` (base) | — | **não encontrado** como nome no registro; é citado nas descrições abaixo |
| `r_subsampleAutomatic` | 252779 | "Sets r_subsample depending on FPS" |
| `r_subsampleTargetFps` | 252769 | "The desired FPS for subsampleAutomatic." |
| `r_subsampleDebugOverride` | 252781 | "The subsampling factor of the current render target, for debug purpose. **0=off**" |
| `r_subsampleAllowCapturing` | 252767 | "Use subsampled images for capturing. Used for tests." |

### 2.3 Upscale (por memória — "auto resolution")

| CVar | Linha | Descrição |
|---|---:|---|
| `r_upscaleAutomatic` | 252771 | "Use upsampling if out of memory. Doesn't apply for capturings." |
| `r_upscaleAutomaticMemoryThreshold` | 252761 | "Threshold of min available GPU memory **in MB** when automatic upscaling kicks in" |
| `r_upscaleMaxFactor` | 252765 | "Max factor allowed upscale factor for automatic upscaling" |
| `r_upscaleFactorOverride` | 252773 | "Forces an upscale factor between shading res and output res" |
| `r_upscaleAllowCapturing` | 252759 | "Use upsampling if out of memory also when capturing." |

**Ligação com a UI:** `AutomaticResolutionIsEnabled` (`renderer.strings.txt:247559`) / `renderer.settings.performance.autoresolution` (`:247618`) / `Setting+AutoResolution` (`settings-ascii.txt:22387`, `:22536`) → `r_upscaleAutomatic` (lista UTF-16 `settings-u16.txt:705`); `Setting+AutoUpscaleDuringCapturing` (`settings-ascii.txt:22537`) → `r_upscaleAllowCapturing` (`settings-ascii.txt:22668`). **[C]** para a existência, **[I]** para o pareamento exato.

### 2.4 Upscalers e AA

| CVar | Linha | Valores |
|---|---:|---|
| `r_dlss` | 253709 | `0=disabled, 1=auto-quality, 2=Ultra Performance, 3=Max Performance, 4=Balanced, 5=Max Quality, 6=Ultra Quality, 7=DLAA` |
| `r_dlssDebugExposure` | 253707 | "Debug Exposure value used for DLSS input - debug overwrite off when 0" |
| `r_fsr` | 253697 | `0=Disables FSR; 1=auto, 2=FSR2, 3=FSR3, 4=ASR` |
| `r_fsrAllowRestmode` | 253695 | "Enables FSR for restmode." |
| `r_tempAa` | 252811 | "Enables temporal AA" |
| `r_tempAaSampleCount` | 252805 | "The number of samples in the sampling pattern" |
| `r_tempAaFeedback` | 252799 | "Factor of the new frame that is mixed into the clamped history" |
| `r_tempAaRadius` | 252801 | "Scales the jitter pattern" |
| `r_tempAaMaskVideoTextures` | 252793 | "…1: only for HQ-Capturing, 2: always on" |
| `r_sharpening` | 253593 | "Sharpening amount to counter TAA/FSR" |
| `r_vsync` | 252725 | `0 = disable, 1 = enable, 2 = implementation decides` |
| `g_maxFrameRate` | 252578 | descrição "Max target frame rate" em `:252587` (deslocada) |
| `r_profileMode` | 252823 | "Stable power mode, fixed rendering resolution, disable subsampling, no restmode and more." |

Disponibilidade por hardware é consultável via API: `Enscape_QueryDlssAvailability` / "Get DLSS support" (`renderer.strings.txt:251669-251671`).

**Números de fator de upscale, resolução de shading default e limiar MB default: não encontrado.**

---

## 3. Limites e orçamentos

> Nenhum destes CVars tem valor default no binário (ver §5). A coluna "número" traz o que o texto da descrição revela; quando não há, **não encontrado**.

### 3.1 Textura

| CVar | Linha | Descrição / número |
|---|---:|---|
| `r_sceneTextureMaxSize` | 253651 | "Maximal side size of a scene texture" — **não encontrado** |
| `r_sceneTextureMaxAnisotropy` | 253641 | "Maximum anisotropy used for" (texto truncado) — **não encontrado** |
| `r_baseTextureBaseResolutionExponent` | 253665 | `:253666` "…increases based on gpu memory available. **Default is 9, meaning 512**" — **[C]** |
| `r_forceTextureBaseResolutionExponent` | 253675 | `:253676` "E.g. 9 results in a base scene texture resolution of 512" — **[C]** |
| `r_textureDownscaleThreshold` | 253663 | `:253664` downscale abaixo do threshold — número **não encontrado** |
| `r_textureArrayOverallocation` | 253673 | `:253674` "Number of scene texture array layers to overallocate" — **não encontrado** |
| `r_maxAsyncTexturesLoadingSimultaneously` | 253711 | limite de texturas async em CPU — **não encontrado** |
| `m_textureStreamingMemorySafetyMarginMB` | 252691 | `:252692` margem em **MB** subtraída da GPU disponível antes do budgeting — **não encontrado** |
| `m_textureStreamingAvailableMemoryOverrideMB` | 252687 | `:252688` override de memória disponível (MB) — debug |
| `m_textureStreamingInitialBaseMipLevel` | 252675 | `:252676` `0 = upload da cadeia inteira` |

### 3.2 Buffers, comandos e filas

| CVar | Linha | Descrição |
|---|---:|---|
| `r_vkMaxCommandBuffers` | 252717 | "Maximum number of command buffers that will be allocated for any queue…" |
| `r_vkMaxDrawcallsPerCommandBuffer` | 252775 | "If a command buffer reaches that number of contained draw calls, it is submitted…" |
| `r_vkMaxFramesInQueue` | 252741 | "…(-1: unlimited; 0: only current frame; >0: number of past frames allowed in queue)" |
| `r_vkInitial{Default,Compute,Transfer}QueueCommandBuffers` | 252711 / 252713 / 252723 | nº inicial de command buffers por fila |

**Números: não encontrado.**

### 3.3 VRAM

| CVar | Linha | Mecanismo |
|---|---:|---|
| `r_upscaleAutomaticMemoryThreshold` | 252761 | upscale automático quando a memória livre cai abaixo de **X MB** — X **não encontrado** |
| `r_bvhGiCullingVariableCaptureTriangleCountHwrt` | 253356 | "…based on **percentage of available VRAM** (HWRT only). Value equals the percentage, 0 is off." |
| `r_bvhCacheEvictionMaxDynamicSizeRatio` | 253428 | "Ratio of the maximum cache size relative to **free GPU memory**." |
| `r_bvhPoolBlockSize` | 253313 | "Block size for the acceleration structure memory pool **in MB**" |
| `r_baseTextureBaseResolutionExponent` | 253665 | "increases based on gpu memory available" |
| `m_textureStreamingMemorySafetyMarginMB` | 252691 | margem de segurança em MB |
| `Enscape_RetrieveGpuMemoryAvailable` | 251660-251662 | API pública de memória disponível ("Available GPU memory check failed: ") |
| `d_triggerLowMemoryNotification` / `d_triggerCriticalMemoryError` | 252476 / 252530 | gatilhos de teste de condição de memória baixa |

**VRAM total máxima / orçamento global: não encontrado.**

### 3.4 Triângulos e simplificação

| CVar | Linha | Descrição |
|---|---:|---|
| `r_bvhMaxTriangleCount` | 253325 | "Max allowed triangle count in Bvh structure." — número **não encontrado** |
| `r_bvhGiCullingMaxTriangleCountHwrt` | 253352 | "Max allowed triangle count in Bvh structure (HWRT only)." |
| `r_bvhMeshletGroupMaxTriangleCount` | 253311 | "Triangle limit for a single group in BVH MeshletGrouping" |
| `r_triangleClusterTemporalCullingResolve` | 253194 | `:253195` "Target fraction of triangles. E.g. **0.9 -> retain 90%** of triangle count." **[C]** para a fórmula |
| "The target fraction of the total triangle count to be the result of simplification" | 253143 | descrição **órfã** (vizinha de `r_updateAllCascades` `:253142`); dono provável `r_modelSimplificationFraction` (`:253186`, sem descrição adjacente) — **[?]** |
| `r_simplifyModels` / `r_simplifyClusters` / `r_simplifyModelsAggressive` | 253192 / 253196 / 253198 | liga/desliga simplificação; "Scales the LOD error inversly" |
| `r_modelSimplificationBaseErrorThreshold` / `r_modelSimplificationFraction` | 253185 / 253186 | sem descrição adjacente (par deslocado) — **[?]** |
| log de culling | 248467 | "Skipping culling, selecting complete scene with {} triangles (**current limit is: {}**)" — o limite existe mas é dinâmico |

### 3.5 Passes, orçamento e denoise por captura

| CVar | Linha | Descrição |
|---|---:|---|
| `r_jobsGPUTimeBudget` | 253736 | "Budget (in ms) for GPU tasks per frame for GPU jobs (albedo- and light maps & AS build)" |
| `r_jobsGPUTimeBudgetExtended` | 253740 | idem "while loading screen is shown" |
| `r_maxShadowMapsPerFrame` | 253092 | "How many shadow maps do we want to update per frame" — número **não encontrado** |
| `r_giNvDenoisingCaptureImageGiPasses` | 253776 | "Number of Diffuse/Specular passes per frame for **screenshots** (GI)" |
| `r_restirNvDenoisingCaptureImagePasses` | 253773 | idem (ReSTIR) |
| `r_restirNvDenoisingCaptureVideoPasses` | 253771 | idem (**vídeo**) |
| `r_giNvDenoisingCapture` / `r_restirNvDenoisingRecacheFrames` | 253722 / 253767 | frames interrompidos pelo denoiser após flush |

### 3.6 Luzes

| CVar | Linha | Descrição |
|---|---:|---|
| `r_lightMaxRange` | 253561 | "Sets the **maximal range** for light sources in meters/scene units…" — alcance, não contagem |
| `r_lightBrightness` | 253587 | `:253588` "Global light brightness level" |
| `r_tiledLightShading` | 253637 | "Use tiled shading for artificial lighting" |
| `r_areaLightShading` | 253685 | `0` nearest point, `1` LTC, `2` stochastic reference |
| `r_tiledLightCullingMaxScale` | 253629 | "upper limit" da escala do proxy no culling por tiles |
| `r_forceShadowLights` | 252935 | "Sets all Pointlights to shadowcasters by default" |
| `r_alphaMaxLayerCount` | 252973 | "Max numbers of alpha layers for main camera rendering" |

**Limite máximo de luzes por cena/tile: não encontrado.**

### 3.7 Sombras

| CVar | Linha | Descrição |
|---|---:|---|
| `r_sunShadowResolution` | 253045 | "Sun shadow resolution" — **não encontrado** o número |
| `r_shadowMapResProj` | 252937 | "Sets the shadowmap resolution for projected- or pointlights" |
| `r_maxNumberOfShadowMaps` | 253136 | `:253137` "How many shadow maps do we allocate at maximum for a scene, **this setting is limited by the OpenGL implementation**" (resquício) |
| `r_shadowMapQualityLevels` | 253082 | `:253083` "Minimum number of shadowmaps; if this amount cannot be allocated, abort" |
| `r_baselineNumberOfShadowMaps` / `r_scalingBeyondBaselineShadowMaps` | 253086 / 253084 | base e escalonamento além da baseline |
| `r_shadowMaxDownscaleStepsOnLowMemory` | 253080 | "maximum number of steps the quality will be decreased in low memory situations" |
| `r_globalShadowMapMaxSize` | 253024 | "Maximum world space edge length of the bounding box for the global shadow map" |
| `r_cascadeRange` | 252997 | "The absolute maximum view distance of the cascades" |
| `r_cascadeScale` | 253005 | "0=pure logarithmic, 1=linear" |
| `r_updateShadowMaps` / `r_filteredShadows` | 253011 / 253041 | liga/desliga |
| `r_sunShadowSharpness` | 253639 | "This value controls shadow strength" |

**Nº de cascatas, resolução em px e valores default: não encontrado.** (O Hestia já atribui `shadowQuality` a `r_sunShadowResolution` em `UI.md:487`.)

### 3.8 Orçamentos do Hestia (âncora v1)

Já definidos e **não** derivados do Enscape: `BENCHMARK.md:294-309` (fps, VRAM, still 4K, sync) e `BENCHMARK.md:341-350` (ms por passe, total ≤ 16,7 ms @1080p). Presets de atmosfera do Hestia: `SPEC-ATMOSFERA-V2.md:572-577`.

---

## 4. UI% → valor (tabela de fatores)

**Fonte dos valores de UI:** preset embutido `VisualSettingsPresets` (GUID `3d7429bd-…`, `Version: 4`, **76 campos**) em `settings-u16.txt:299-531` (bloco repetido em `:852-1084` = dados de teste).
**Fonte do mapeamento campo→CVar:** bloco `RendererVariable` do `Enscape.Settings.dll`, `settings-ascii.txt:22641-22722`.
**Fonte do fator:** — **não encontrado** (a conversão é CPU; ver lacuna G2).

### 4.1 Fatores deriváveis com âncora

| Campo (UI) | Valor no preset | CVar alvo | Fator proposto | Conf. | Âncora |
|---|---:|---|---|---|---|
| `CloudDensity` | 50 | `r_cloudDensity` `:252941` | **÷100** → 0,5 | **[C]** (convenção do projeto) | `BENCHMARK.md:80` já usa `cloudDensity` 0 / 0,3 / 0,6 para 0 % / 30 % / 60 % |
| `CloudVariety` | 50 | `r_cloudVariety` `:252939` | ÷100 → 0,5 | **[I]** | mesma escala do grupo |
| `CloudCirrusAmount` | 50 | `r_cloudCirrusAmount` `:252929` | ÷100 → 0,5 | **[I]** | idem |
| `Saturation` | 100 | `r_postSaturation` (desc `:253099` "Enhancing or decreasing image saturation") | ÷100 → 1,0 | **[I]** | 100 = "neutro" |
| `SunPower` | 80 | `g_SunPower` (`settings-ascii.txt:22685`; registro `g_sunPower` `:252626`, desc "The sun intensity" `:252571`) | ÷100 → **0,8** | **[I]** | `SPEC-ATMOSFERA-V2.md:450` define `sun_intensity` 0…2 com **1 = físico** |
| `StarsMoonPower` | 100 | `r_starBrightness` `:252923` + `g_moonPower` `:252624` (desc `:252625` "1 equals the physical brightness") | ÷100 → 1,0 | **[I]** | 100 = físico |
| `MoonSize` | 100 | `r_moonSize` `:252977` | ÷100 → 1,0 (multiplicador) | **[I]** | raio = `0,016·size` rad (`SPEC-ATMOSFERA-V2.md:497`) |
| `LightBrightness` | 100 | `r_lightBrightness` `:253587` | ÷100 → 1,0 | **[I]** | "Global light brightness level" |
| `WindIntensity` | 25 | `g_windStrength` `:252599` | ÷100 → 0,25 | **[I]** | faixa 0…1 (`UI.md:439`) |
| `ShadowSharpness` | 50 | `r_sunShadowSharpness` `:253639` | ÷100 → 0,5 | **[I]** | `UI.md:488` usa 0…1 · 0,50 |
| `AmbientAmount` | 50 | `r_giAmbientAmount` `:253233` (desc `:253234` "Ambient amount for BVH hits") | ÷100 → 0,5 | **[I]** | |
| `MotionBlur` | 50 | `r_motionBlur` ↔ registro `r_motionblur` `:252885` | ÷100 → 0,5 | **[I]** | "Sets amount of motion blur" |
| `LensflareIntensity` | 50 | `r_lensFlare` `:252975` | ÷100 → 0,5 | **[I]** | |
| `BloomIntensity` | **15** | `r_bloomIntensity` `:252807` | ÷100 → **0,15** | **[I]** | shader: `L = L·(1−w) + Bloom` (`ToneMapping.glsl:1291`) — `w` é o mix |
| `VignetteIntensity` | 30 | `r_vignette` `:252981` | ÷100 → 0,30 | **[I]** | shader: `vignette(2·(uv−0,5)·aspect, inner, outer)` (`ToneMapping.glsl:1299-1302`) |
| `ChromaticAberration` | 25 | `r_chromaticAberration` `:252999` | ÷100 → 0,25 | **[I]** | escala radial `·(1 − (i−2,5)/5·p)` (`ToneMapping.glsl:1263-1272`) |
| `WindDirectionAngle` | 0 | `g_windDirection` `:252605` | graus | **[C]** | |
| `CloudContrails` | 2 | `r_cloudContrails` `:252925` | contagem (default do shader **8**) | **[C]** valor | `SkyAtmosphere.glsl:2331-2333` (`#ifndef NUM_PLANES` / `#define NUM_PLANES 8`) |
| `CloudX` / `CloudY` | 5000 | `r_cloudOffsetX` `:252931` / `r_cloudOffsetZ` `:252921` | **metros** | **[I]** | `SPEC-ATMOSFERA-V2.md:473` (offset em metros) |
| `HorizonRotation` | 0 | `r_horizonPlateRotation` `:253539` | 0…1 = 2π | **[C]** | "1.0 equals 2PI" (`:253540`) |
| `ColorTemperature` | 6600 | `r_postColorTemperature` (desc `:253095` "reference color temperature") | **Kelvin direto** | **[I]** | `UI.md` usa 2000–12000 K |
| `ProjectionMode` | 0 | `r_projectionType` `:253060` | `0` perspectiva, `1` ortográfica | **[C]** | |
| `WhiteBackground` | false | `r_whiteBackground` `:253064` | bool | **[C]** | |
| `AutoExposure` | true | `r_autoExposure` `:252871` | bool ("Enables Automatic HDR Exposure") | **[C]** | |
| `RecordFramesPerSecond` | 30 | `rec_fps` `:254067` | fps | **[C]** | |
| `RecordBitrateMode` | 3 | `rec_bitrateMode` `:254069` | `0 Email, 1 Web, 2 BluRay, 3 Maximum, 4 Lossless` | **[C]** | |

### 4.2 Fatores **não** derivados (marcar como abertos)

| Campo | Valor | CVar alvo | Por que fica aberto |
|---|---:|---|---|
| `FogHeight` | **70** | `r_fogHeight` `:252867` ("Atmospherical Fog Height") | Unidade real (m?) e escala da UI: **não encontrado**. A laje é `[base, base+espessura]` no UBO (`SPEC-ATMOSFERA-V2-COMPLEMENTO.md:77`) e a conversão é CPU. O Hestia adota `H = 100 m` para `70 %` (`SPEC-ATMOSFERA-V2-COMPLEMENTO.md:588`) — **escolha nossa**. |
| `GodraysDensity` | **10** | candidato `r_fog` `:252869` ("Atmospherical Fog Density") **[?]** | `GodraysDensity` e `FogHeight` são vizinhos no preset (`settings-u16.txt:420-425`) e `Setting+GodraysDensity`/`Setting+FogHeight` são vizinhos no Settings (`settings-ascii.txt:22500-22501`); `r_fog`/`r_fogHeight` são vizinhos no bloco `RendererVariable` (`settings-ascii.txt:22677-22678`). Alinhamento sugere `GodraysDensity → r_fog`, mas **não há literal**. |
| `ExposureBrightness` | 50 | `r_exposureBrightness` `:252877` | Entra como **escala** ou como **EV fotográfico** (`SPEC-ATMOSFERA-V2.md:495`): `:849` vs `:845` do `AutoExposure.glsl`. 50 → 0 EV? → 1,0? **não encontrado**. |
| `TonemapHighlights` / `TonemapShadows` | 0 / 0 | `r_tonemapHighlights` `:252865` / `r_tonemapShadows` `:252863` | Ganhos fixos `3,5` e `0,7` no shader (`ToneMapping.glsl:1196-1205`), mas o mapeamento %→ganho é CPU. |
| `DofStrength` / `DofFocalPoint` | 0 / 2 | `r_dof` `:252791` / `r_dofFocal` `:252813` | unidades: "strength" e "focal distance value in meters" (`:252792`/`:252814`) — fator **não encontrado**. |
| `FieldOfView` | 90 | `r_fov` `:253032` | 90° do preset vs 60° verticais do benchmark: convenção de eixo (H/V) **não encontrado**. |
| `SkyboxNormalizeBrightness` | 2000 | `r_skyboxBrightnessCorrection` `:253140` | "average HDR cubemap brightness… 0 = no correction" — escala (nits?) **não encontrado**. |
| `RenderQuality` | 2 | `sys_spec` `:254134` | rótulo do 2: Medium (enum A) ou High (UI/enum B) → **G1**. |
| `ScreenshotResolution` / `X` / `Y` | 3 / 1920 / 1080 | `r_captureResolution` `:252893` | significado do enum `3` **não encontrado**. |
| `PanoramaResolution` | 1 | `pa_resolution` `:254105` / `settings-ascii.txt:22702` | as strings `2048 / 4096 / 8192` existem (`settings-u16.txt:676-678`) mas o mapeamento do índice **não encontrado**. |
| `SurfaceDetail`, `PolystyrolTransmission`, `OutlineThickness`, `Jitter`, `Palette`… | 50 / 50 / 0,12345 / 0 / 0 | `am_*` (`settings-ascii.txt:22657-22666`) + `r_outlines` `:…` | modo artístico — fora do escopo desta spec (ver `SPEC-CENA-E-CAPTURA.md`). |

---

## 5. Defaults e faixas

### 5.1 O que é preset de exemplo e o que é default

| Item | Natureza | Evidência |
|---|---|---|
| Bloco `VisualSettingsPresets` (76 campos: `FogHeight 70`, `SunPower 80`, `Bloom 15`, `CloudDensity 50`, `RenderQuality 2`, `ColorTemperature 6600`, `WindIntensity 25`, `ScreenshotResolutionX/Y 1920/1080`, `RecordFramesPerSecond 30`…) | **preset de exemplo / dados de teste**, **não** default de fábrica | `settings-u16.txt:299-531` e bloco duplicado `:852-1084`; leitura já registrada em `SPEC-ATMOSFERA-V2-COMPLEMENTO.md:392-422` |
| Views de teste (`Noon Close`, `Evening + Sun`, `No Sun`, `WithVisualSettings`) com Berlim (13,417 / 52,533) | fixture do assembly | `settings-u16.txt:240-297`, `:721-850` |
| Defaults numéricos dos CVars | **não encontrado** no binário de strings | `INVENTARIO.md:255`; `SPEC-ATMOSFERA-V2.md:490` |
| Defaults do painel (IL) | **não lido** — método `DefaultRenderQuality` existe | `settings-ascii.txt:22104`; também `DefaultArtisticOutlines` `:21610`, `DefaultSwrtRayTracedSunShadowsWalkthrough` `:21040`, `get_DefaultHorizonSource` `:20697` |

### 5.2 Defaults que **dá** para derivar (todos citados)

| Default | Valor | Onde |
|---|---|---|
| Resolução base de textura de cena | **9 → 512 px** | `renderer.strings.txt:253666` **[C]** |
| `r_dlss` / `r_fsr` quando "auto" | `1 = auto-quality` / `1 = auto` | `:253709`, `:253697` **[C]** |
| `r_vsync` | `0/1/2` (2 = decide a implementação) | `:252725` **[C]** |
| `r_subsampleDebugOverride` | `0 = off` | `:252781` **[C]** |
| `r_fogRaymarchStepCount` | `-1 = automático por sys spec** | `:252857` **[C]** |
| `r_bvhRayTracingMode` | `0 = AUTO, 1 = HWRT, 2 = SWRT` | `:253319` **[C]** |
| `r_ssaoFilterMode` | `0 off / 1 espacial / 2 espacial+temporal` | `:253172` **[C]** |
| `r_areaLightShading` | `0/1/2` | `:253685` **[C]** |
| `r_cascadeScale` | `0 = log puro, 1 = linear` | `:253005` **[C]** |
| Contrails (`NUM_PLANES`) | **8** | `SkyAtmosphere.glsl:2331-2333` **[C]** |
| Passos de nuvem | 120/14 (tela e HQ cubemap), 80/5 (cubemap), 220/100 (`REFERENCE`) | `SkyAtmosphere.glsl:1465-1479` **[C]** |
| Taps de sombra por qualidade | 4 (default) / 8 (HQ) | `SunShadow.glsl:885/897` **[C]** |
| Piso ambiente da névoa | 0,004 | `FogUpsample.glsl:2378` (via `SPEC-ATMOSFERA-V2-COMPLEMENTO.md:591`) **[C]** |
| Peso de fase da névoa | 0,5 | `FogUpsample.glsl:2356` **[C]** |
| Extinção de nuvem na oclusão solar | 0,3 (500 passos) | `SunOcclusion.glsl:2048`, `:2042` **[C]** |
| `sys_gpu` | `7 = AUTO_DETECT` | `renderer.strings.txt:254133` **[C]** |
| `s_debug` (enum de detalhe) | `0 Low / 1 Medium / 2 High / 3 Ultra` | `:254075-254079` **[C]** (dono **[?]**, §1.2) |

### 5.3 Faixas derivadas de shader (resumo; detalhe na SPEC-ATMOSFERA-V2)

| Grandeza | Faixa/limite | Ref |
|---|---|---|
| base da nuvem | 0…20 000 m (teto `R_t − R_b`) | `SkyAtmosphere.glsl:2633-2643` |
| raio da lua | `0,016·size` rad; acima de ~5 vira disco | `SkyAtmosphere.glsl:2736-2741` |
| passos de névoa | inteiro ≥ 1 (`−1` = auto na CPU) | `Fog.glsl:9934` |
| extinção máx. da névoa | 5 m⁻¹ | `FogAlphaBlend.glsl:1365` |
| LOD do cubemap IBL | 0…6 (7 mips) | `SkyboxLighting.glsl:1828` |
| `r_upscaleMaxFactor` / threshold MB / `r_sunShadowResolution` / `r_maxNumberOfShadowMaps` / limite de luzes | **não encontrado** | — |

---

## 6. Mapa Enscape → Hestia

| # | Enscape | Hestia (já especificado) | Status v1/v2 |
|---|---|---|---|
| 1 | 4 presets da UI `draft/medium/high/ultra` (`renderer.strings.txt:247604-247607`) | `Project.render.quality.atmosphere` e `.shadows` = `draft/medium/high/ultra` (`FLUXO.md:428-429`); selects `atmosphereQuality` (`UI.md:589`) e `shadowQuality` (`UI.md:487`, já ancorado em `r_sunShadowResolution`) | **v1** |
| 2 | `RenderQuality` → `sys_spec` (`settings-ascii.txt:22667`) | `Project.render.quality.capture` = `capture` (padrão) ou `draft/high/ultra` (`FLUXO.md:434`); `captureQuality` (`UI.md:610`); **unificação resolvida**: `capture` é o preset de captura, `ultra` é o teto de comparação (C05). *Forma substituída (R3): a versão anterior dizia `Project.render.still.quality`, proibida por `SCHEMAS §1.2`; o caminho canônico é `Project.render.quality.capture`.* | **v1** |
| 3 | `r_forceQualityMode` (runtime, §1.6) | só no protocolo de benchmark (`BENCHMARK.md:122`, `:148`) | **v1 interno** (não expor na UI) |
| 4 | CVar `QUALITY_MODE` 0/1/2 (§1.4) | equivalente interno do Hestia: nº de taps por preset (§7) | **v1** |
| 5 | Subsample automático por FPS (`r_subsampleAutomatic` `:252779`) | `previewQuality` Rascunho/Equilibrada/Alta (`UI.md:587`) + refinamento automático ao parar a câmera (`UI.md:596`) | **v1** |
| 6 | Upscale automático por memória (`r_upscaleAutomatic` `:252771`, limiar MB `:252761`) | `previewScale` 50/75/100 % (`UI.md:588`) — semelhante em espírito, sem auto-por-memória | **v1** (auto-por-memória = **v2**) |
| 7 | `r_fixedRenderingResolution` / `r_windowResolution` | a saída **não** herda o tamanho da janela (`FLUXO.md:550`); `resolutionPreset` HD/QHD/4K/Personalizado (`UI.md:603`, `FLUXO.md:545`) | **v1** |
| 8 | DLSS 0–7 / FSR 0–4 / TAA (`r_dlss` `:253709`, `r_fsr` `:253697`, `r_tempAa` `:252811`) | "Upscalers (FSR/DLSS) indisponíveis na v1"; "TAA na captura desligado" (`FLUXO.md:563-564`); `temporalAA` toggle de sessão (`UI.md:590`) | **v2 / F6** |
| 9 | Captura em resolução própria (`r_captureResolution` `:252893`, `r_captureOriginalRes` `:252887`) | mesmo contrato (`FLUXO.md:545-547`: 320×240 mín., 8192 px/lado, 64 MP, web 4096/32 MP) | **v1** |
| 10 | Campos em **%** da UI (§4) | campos Hestia em **0…1**/unidades (`UI.md` §7.4–7.9: `cloudDensity` 0–1 · 0,40; `bloom` 0–1 · 0,10; `saturation` 0–2 · 1,0; `colorTemperature` 2000–12000 K; `fogHeight` 1–500 m · 50) | **v1** (fator ÷100) |
| 11 | `GodraysDensity` → `r_fog` **[?]** | `fogDensity` 0–1 · 0 (`UI.md:449`) — o Hestia **expõe** densidade diretamente | **v1** (parâmetro nosso) |
| 12 | Limites BVH/VRAM/textura (§3) | `Project.render.quality.textures` = `auto/2k/4k/8k` (`FLUXO.md:430`); `textureQuality`/`anisotropy` (`UI.md:534-535`) | **v1** (backend-only; sem número exposto) |
| 13 | RT/ReSTIR/denoise (`r_restir` `:253552`, `r_rtSunShadows` `:253482`, denoisers NRD) | `rtGi`/`rtShadows`/`denoise` desabilitados com selo "F6" (`UI.md:490`, `:592-593`) | **v2 / F6** |
| 14 | Modo artístico (`am_*`, `r_outlines`) | não existe no Hestia | **fora de escopo** |

---

## 7. Tabela final de presets (v1)

> **Como ler.** Coluna **Origem**:
> **E** = âncora no comportamento **observado** do Enscape (§1–§3) ·
> **H** = **escolha do Hestia**, ancorada em spec já aprovada ·
> **H?** = escolha do Hestia **sem número de referência** — calibrar em F1/F2 (`BENCHMARK.md:331-337`).
> Nada abaixo é default do Enscape.

| Dimensão | `draft` | `medium` | `high` | `ultra` | `capture` (still) | Origem |
|---|---|---|---|---|---|---|
| Nível de sistema | `sys_spec` 0 · `QUALITY_MODE = 0` | `sys_spec` 1–2 · `QUALITY_MODE = 1` | `sys_spec` 2 · `QUALITY_MODE = 1` | `sys_spec` 3 · `QUALITY_MODE = 1` | nível próprio da captura (`4: Capture` **[?]**; `QUALITY_HQ_CAPTURING`) | **E** `:253495-253513`, `AlphaClearCoat.glsl:208-210`; rótulos **[?]** (G1) |
| Céu — passos de nuvem | 24 | 48 | 96 | 160 | 160 | **H** `SPEC-ATMOSFERA-V2.md:574-577` (Enscape: 80/120/220 por **modo**, §1.5) |
| Céu — passos de luz | 4 | 8 | 12 | 16 | 16 | **H** `SPEC-ATMOSFERA-V2.md:574-577` (Enscape: 5/14/100) |
| Céu — LUT view | 128×72 | 160×90 | 192×108 | 256×144 | 256×144 | **H** `SPEC-ATMOSFERA-V2.md:574-577` (Enscape usa LUT 3D 256×128×32 fixa) |
| Céu — resolução do passe | 1/2 | 1/1 | 1/1 | 1/1 | 1/1 + supersample fixo | **H** idem (Enscape: céu em 1/4 por eixo com sub-pixel 4×4, `SPEC-ATMOSFERA-V2-COMPLEMENTO.md:170`) |
| Sombra — taps PCSS | 4 + 4 @1024² | 8 + 8 @1024² | 8 + 8 @2048² | 8 + 8 @2048² | 8 + 8 @4096² | **H** reconciliado com `SPEC-GI §6.1` (8 taps de bloqueador + 8 espirais; C06) · Enscape: **4 vs 8 taps** por `QUALITY_MODE` (`SunShadow.glsl:885/897`) |
| Sombra — cascatas | **4** | **4** | **4** | **4** | **4** | **H** `SPEC-GI §1.1/§6.1` (`NUM_CASCADES 4`); a versão anterior desta tabela citava 3 por engano (C06) |
| Sombra — resolução em px | não encontrado | não encontrado | não encontrado | não encontrado | não encontrado | CVar `r_sunShadowResolution` `:253045` sem número; calibrar |
| Sombras de nuvem | 1–2 taps | 1–2 taps | 1–2 taps | 1–2 taps | 2 taps | **E** nº por preset **não encontrado**; Enscape usa 1 tap (cubemap) / 2 taps (tela/HQ) |
| GI | **desligada** (IBL + GTAO) | **desligada** (IBL + GTAO) | **desligada** (IBL + GTAO) | **desligada** (IBL + GTAO) | **desligada** (IBL + GTAO) | **H** `SPEC-GI §6.1`: GI/ReSTIR/path tracing **não** na v1; indireta amortecida/especular e 8 iterações são **v2/F6** (C06) |
| Névoa — passos | 8 | 16 | 32 | 64 | 64 | **H?** Enscape: `-1` = auto por `sys_spec` (`:252857`); faixa 8…128, default 32 (`SPEC-ATMOSFERA-V2-COMPLEMENTO.md:593`) |
| Texturas | base 512 (`exp 9`) | 2K | 4K | 8K | 4K/8K | **E** 512 (`:253666`) · **H** opções (`FLUXO.md:430`) |
| AA/TAA | sem AA | TAA (prévia) | TAA (prévia) | TAA (prévia) | **sem TAA** (determinismo, `BENCHMARK.md:91`) | **H** `SPEC-POST §7.3/§8`: **FXAA é v2** (não usar como fallback na v1); C06 |
| Upscale/subsample | subsample agressivo | subsample leve | 1:1 | 1:1 | 1:1 (`r_subsampleAllowCapturing` off) | **H?** Enscape: `r_subsampleAutomatic` por FPS (`:252779`) — fatores **não encontrado** |
| Pós | tonemap + dither | + bloom 0,15 | + vinheta 0,30 / aberração 0,25 | + todos | idem, sem dither variável | **E** valores do preset (`settings-u16.txt:408-416`) via §4 (**[I]** fator ÷100) |
| Resolução de saída | a pedida | a pedida | a pedida | a pedida | a pedida (320×240 … 8192, 64 MP) | **H** `FLUXO.md:545-547` |
| Alvo de orçamento | ≥ 60 fps preview | ≥ 60 fps | ≥ 30 fps | still 4K ≤ 60 s | still 4K ≤ 60 s (`BENCHMARK.md:298-299`) | **H** `BENCHMARK.md:294-309`; atmosfera ≤ 3/5/6/6/7 ms por preset (C13) |
| Uso | prévia interativa | prévia padrão | still 1080p | comparação interativa | **benchmark e galeria** (`FLUXO.md:561`) | **H** `UI.md:587-608`; `capture` ≠ `ultra` (C05) |

> **Reconciliação obrigatória (C06).** As linhas de cascata, PCSS, GI, AA/TAA e uso acima foram alinhadas com
> `SPEC-GI-RT-SOMBRAS §6.1` e `SPEC-POST-AA-LENTE §7.3`. A versão anterior desta tabela (3 cascatas, 1/1/2/4 taps,
> GI em `high`/`ultra`, FXAA em `draft`) está **substituída** por esta. A fonte de forma é
> `docs/render/SCHEMAS.md §3`. `capture` é o preset do still/panorama/vídeo (sem TAA, 1:1, determinístico);
> `ultra` é o teto de comparação interativa — **não são aliases**.

**Nomes de campo no Hestia:** `previewQuality` (Rascunho/Equilibrada/Alta) governa a interação; `atmosphereQuality` e `shadowQuality` são por-subsistema; `captureQuality` governa o still (`UI.md:587-608`). O preset acima é o **alvo canônico** que os três selects devem projetar.

**Pendências desta tabela (não inventar valores):** resolução de `r_sunShadowResolution` em px, fator de subsample,
limiar MB de upscale e o rótulo do `sys_spec` — todos **não encontrado** nas fontes; calibrar por medição em F1/F2
(`BENCHMARK.md:331-337`). **Resolvido na F0.22:** cascatas (4), taps de PCSS por preset, GI v1 (desligada), AA/FXAA
e a taxonomia `capture` × `ultra` — ver `docs/render/SCHEMAS.md §3`.

---

## 8. Confiança e lacunas

| ID | Lacuna | Impacto | Por que não fechou | Como fechar |
|---|---|---|---|---|
| **G1** | Rótulo do `RenderQuality = 2` (Medium pela enum A `:253551` ou High pela UI/enum B `:254075`) e mapa inteiro↔rótulo dos 4 botões | **alto** (a tabela §7 depende do rótulo) | dois enums concorrentes, donos não provados; UI tem 4 chaves, enum A tem 5 valores | executar o Enscape e ler `sys_spec` ao trocar o preset — **não bloqueia o Hestia**: adotamos 5 nomes próprios (`DECISOES-F0 D-PRESET-MAPA`) |
| **G2** | Fator numérico UI%→uniforme (`FogHeight 70` → ? m; `SunPower 80` → ? ; `Bloom 15` → 0,15?) | **alto** (paridade visual) | a conversão é CPU (`Enscape.Renderer.dll`), sem literal no shader | leitura de IL (não Ghidra: `ilspycmd`/`monodis`) na rotina que monta os params, ou captura com valores conhecidos |
| **G3** | Dono do enum `"-1: Default, 0: Draft…4: Capture"` (`:253551`) | médio | pool de strings com deslocamentos verificados (§ aviso) | idem G1 |
| **G4** | Tabela preset→lista de CVars (o que cada preset liga/desliga) | **alto** | não existe como string; é código | **Resolvido para o Hestia (F0.22):** a tabela §7 é a nossa, reconciliada com F0.13/F0.14; não copiar a tabela do Enscape |
| **G5** | Defaults numéricos de todos os CVars | médio (UX) | registro sem defaults (`INVENTARIO.md:255`) | IL do `Enscape.Settings.dll` ou dump `GetCVar` |
| **G6** | `GodraysDensity → r_fog` (ou é `FogHeight` que seta os dois?) | médio | alinhamento de pool, sem literal | idem G2 |
| **G7** | Números de limite (resolução de sombra, `r_maxNumberOfShadowMaps`, VRAM, contagem de luzes) | médio | descrições sem número | execução + `r_*` de debug (`fb_showRt`, `r_profiler`) |
| **G8** | Papel exato de `r_forceQualityMode` (descrição `:253079` é sobre *scaling*, não sobre presets) | baixo | descrição ambígua; sem uso fora do benchmark | execução |
| **G9** | Validação visual dos presets (nenhuma captura possível neste ambiente) | **alto** | Enscape não roda no Linux (`BENCHMARK.md:477`) | protocolo de `BENCHMARK.md:§2` em máquina Windows |
| **G10** | Defaults do painel (`DefaultRenderQuality` etc.) | baixo | IL não lida nesta task | leitura de IL |

**Nível geral das seções:** §1.1–§1.6 e §2 e §3 = **[C]** (textos literais) · §4 = **[C]** para valores e pareamentos, **[I]** para fatores, **[?]** para 3 campos · §5 = **[C]** para os defaults listados, "não encontrado" para o resto · §6–§7 = proposta ancorada.

---

## 9. O que NÃO copiar

1. **Nada de código, shader ou binário do Enscape.** Este documento descreve *comportamento, nomes de CVars e números*; os artefatos ficam em `/tmp/opencode/enscape/`, `/tmp/opencode/f09/` e **não entram no repositório** (`INVENTARIO.md:571-587`, `SPEC-ATMOSFERA-V2.md:684-692`).
2. **Não copiar os dumps gerados nesta task** (`settings-ascii.txt`, `settings-u16.txt`) para o repo: são extrações de um `.dll` de terceiros.
3. **Não reproduzir a tabela §4 como "API do Hestia".** Os nomes `FogHeight`, `SunPower`, `BloomIntensity`, `RenderQuality` são **settings de terceiros**; no Hestia os campos já têm nomes e faixas próprios (`UI.md` §7.4–7.9). O fator ÷100 é uma *convenção nossa*, não uma especificação do Enscape.
4. **Não chamar nada de "Enscape-compatible"** nem expor `r_*`/`sys_spec` como API pública (`SPEC-ATMOSFERA-V2.md:691`).
5. **Não copiar hacks de produto** como design: `1−w` do bloom, `lod = √ρ·5` do IBL, clamp de 5 m⁻¹ da névoa, `a/(1−a)` da placa (`SPEC-ATMOSFERA-V2-COMPLEMENTO.md:568-578`).
6. **Não tratar o preset de exemplo como default.** `FogHeight 70 / SunPower 80 / Bloom 15` são valores de um *preset de demonstração* (`settings-u16.txt:299-531`), não a configuração de fábrica — qualquer default do Hestia é **nossa** escolha documentada.
7. **Não inventar números** para as células marcadas "não encontrado" (§3, §7 pendências): elas ficam abertas até medição/IL.
8. **Não redistribuir** `solid_full.bin`, `Enscape.Renderer.dll`, `Enscape.Settings.dll` nem os `.raw`/`.ktx2` (`SHADER-CODEC.md`).
