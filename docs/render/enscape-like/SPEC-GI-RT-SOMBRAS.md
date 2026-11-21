# F0.13 — GI, ray tracing, sombras e denoise (Enscape 4.21.0.1088)

**Task:** F0.13 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Objetivo:** mapear o caminho exato de iluminação global, ray tracing, sombras e denoise do Enscape para
reimplementação **original** em Rust/WGSL no Hestia.
**Escopo:** análise estática dos shaders (`.glsl`, `.inl`, `.rgen`, `.rint`) e das CVars `r_*`. Nenhum código de
produção foi criado ou alterado. Nenhum shader é copiado.
**Método:** codec da F0.9 (`SHADER-CODEC.md` §4.4) aplicado a `/tmp/opencode/enscape/solid_full.bin`;
decodificação em `/tmp/opencode/f13/dec/` e recorte do arquivo principal (sem os `#include` expandidos) em
`/tmp/opencode/f13/m/`. Sem Ghidra.

> **Convenção de evidência.** `Arquivo.glsl:linha` usa a numeração **lógica** do arquivo original, que sobrevive ao
> pré-processamento na forma `#line N 0` (o mesmo critério de `SPEC-ATMOSFERA-V2.md`). Para blocos de header cuja
> origem não é atribuível a um único arquivo, a citação aparece como `Arquivo.glsl (dump L)`, onde `L` é a linha
> física do dump decodificado. `renderer.strings.txt:linha` cita o arquivo de strings do pacote.

---

## Resumo executivo

1. **O Enscape não tem “um” caminho de GI: tem quatro, selecionáveis em runtime.** O mesmo `Gi.glsl` é compilado
   como *screen-space* (SSW), *screen-space + BVH* (híbrido, o normal), *BVH-only* (`r_giForceBvhRaysOnly`) e
   *path tracing de referência* (`r_giReferenceMode`). O que decide é o conjunto de `#define`s + `DENOISER` +
   `QUALITY_MODE` (`Gi.glsl:105–134`).
2. **Sombras de sol são CSM de 4 cascatas com PCSS opcional** (`NUM_CASCADES 4` em `SunLightConfig.glsl:3`;
   `SunShadow.glsl:13–166`), mais um *global sun shadow map* de mundo inteiro como fallback fora das cascatas
   (`SunLight.glsl:91–97`), mais sombras RT por cone sobre BVH (`RTSunLight.rgen:180–225`) e sombras de tela
   (`SS_SHADOWS`, `SunLight.glsl:141–160`), combinadas por `min()` (`RTSunLight.rgen:250`).
3. **A luz solar indireta nunca é “hardcoded”:** o termo ambiente do GI é
   `sunOcclusion * vec3(1.474,1.8504,1.91198) * vec3(98242.79, 69954.40, 66475.01) * 1e-7 * (1+ambient) +
   0.06 * luminância(tonemap(sky))` — números que casam com a atmosfera da F0.10 (`GiCommon.glsl:97–101`).
4. **PCSS real, com dois tamanhos de busca de bloqueadores:** 8 *gather4* (`SunShadow.glsl:51–62`, linha lógica) ou 16 taps
   simples (`:64–74`), penumbra `texelWorld · contactHardening · |d_recv−d_block| / lightSize` (`:14–17`) limitada a
   `0.1 · cascadeExtent / lightSize` (`:18–20`); filtro de 16 taps em espiral (`:100–101`) ou 8/4 taps sem PCSS
   (`:127–131`), com jitter de 3 texels (`:47`).
5. **O denoise de sombra RT tem dois caminhos — filtro bilateral próprio e NRD SIGMA** — e a família de CVars
   descreve a escolha como `0=No denoiser, 1=Heitz (joint bilateral filter), 2=NvDenoise`
   (`renderer.strings.txt:253463–253470`, para `r_rtSunDenoise`/`…Stills`/`…Video`/`…Walkthrough`; ver a ressalva de
   alinhamento em §8). O passe construído no shader é: estimador de ruído por
   variação total → 2 passes separáveis `8×8` (H depois V) com peso `exp(−(i/1.5R)²) · plano · normal⁴` →
   multiplicação por `SIGMA_BackEnd_UnpackShadow` (`SunShadowFilter.glsl:37–66` e `:86–126`, `SunShadowMultiply.glsl:22–31`).
6. **O BVH é triplo (GI, SunShadows, ArtificialLights)**, com máscaras de culling por tipo de geometria
   (`BvhCommon_Interface.glsl:3–6`: opaco+mascarado `0x1`, alpha `0x2`, água `0x4`, luz `0x8`) e dois backends:
   **SWRT** (travessia BVH2 em compute com pilha em LDS, `BvhCommonBvh2.glsl:22–288`) e **HWRT**
   (`traceRayEXT` com SBT, `BvhHWRT.glsl:29–106`).
7. **Refit animado é por triângulo, não rebuild:** `SwrtUpdateAnimatedGeometry.glsl:44–105` recalcula os AABBs das
   folhas e sobe refitando os pais, para modelos animados apenas.
8. **ReSTIR existe e é sofisticado:** 4 modos (`ANALYTIC`, `SIMPLE_MC`, `RESTIR`, `STREAMING_RIS`,
   `ReSTIR_Interface.glsl:53–56`), reservatório de 3 `uint` empacotados (`:76–88`), 4 amostras espaciais em código
   desenrolado (`ReSTIR.rgen:589–605`), histórico limitado a `initialLightSampleCount × 20`
   (`ReSTIRLib.glsl:56–64`), teste de similaridade de material (roughness relativa 0.5, F0 luma 0.25,
   `ReSTIR.rgen:165–167`), tabela de alias para luzes e amostragem de emisferio/disco/esfera/retângulo/spot/emissivo
   (`ReSTIRLightCommon.inl:37`, `ReSTIRCommon.glsl (dump 3344–3351)`).
9. **O path tracing de verdade (`PathTrace.glsl`) é usado para GI especular/difusa por BVH, não por pixel**: cada
   *ray request* vem de uma *frag list* (`PathTrace.glsl:970–984`), usa `NUM_BOUNCES` com corte de throughput
   (`:526`) e cache de *path space filtering* (`:369–393`).
10. **Lightmaps/maplets são um sistema completo** com atlas em array, tamanho por área em pixels de tela e por m²,
    dilatação, limiar de descarte e resize automático por watermark (`Maplets.glsl:1–78`,
    `MapletFormat.glsl:2–6`; CVars `r_giLightmap*`, `r_giMaplet*` em `renderer.strings.txt:253239–253301`).
11. **Denoise é NRD de terceiro** (`.spirv` de REBLUR/RELAX/SIGMA, 29 arquivos — contagem própria; `INVENTARIO.md:153`), com um
    wrapper de packing explícito (`NRDWrapper.glsl:13–61`): viewZ escalado por `0.125`, SIGMA guarda
    `cor * cor` e o *hit distance* é reescalado por uma curva que depende de roughness.
12. **AA/upscale:** TAA próprio com bbox 3×3, sigma 1.0, histórico Catmull-Rom e reprojeção por velocidade
    (`TemporalAA.glsl:36–246`); DLSS 0–7 (`r_dlss`), FSR2/FSR3/ASR (`r_fsr` 0–4), máscara reativa por profundidade
    (`FsrReactiveMask.glsl:22–44`) e sharpening para compensar (`r_sharpening`).
13. **Para o Hestia v1 isso tudo cabe em raster** (CSM + PCSS + SSAO/GTAO + IBL do céu), e o `render-rt` entra na v2
    com **SWRT em compute** (`wgpu` não expõe RT pipeline), RT sun shadows com cone, GI por ReSTIR + denoise
    temporal próprio. Ver §6 e §7.
14. **O maior risco não é o algoritmo, é o orçamento**: nenhum número de ms por passe é observável sem executar o
    produto (§8, lacuna L3). Os presets são `sys_spec` 0–3 + `QUALITY_DEFAULT/HQ/HQ_CAPTURING`
    (`renderer.strings.txt:254134`, `ShaderLib` em `Gi.glsl:105`).

---

## 1. Sombras

### 1.1 Cascatas e o mapa global

| Fato | Evidência |
|---|---|
| **4 cascatas** | `SunLightConfig.glsl:3` (`#define NUM_CASCADES 4`), incluído por `Pathtrace_Interface.glsl:56` |
| Matrizes por cascata no UBO | `Pathtrace_Interface.glsl:66` (`mat4 [NUM_CASCADES]`), `:75–76` (`vec4[NUM_CASCADES]` = escala/offset UV + `lightSize`) |
| Uma matriz de vista+projeção do sol por cascata | `Pathtrace_Interface.glsl:63–66`; `SunShadow.glsl:8–12` usa `texture(ShadowMapCascades, vec4(uv, cascata, depth))` |
| Existe **mapa global** além das cascatas | `ShadowMapGlobal` em `SunLight.glsl:44`, amostrado em `:83`; fallback quando `cascata == −1` (`:91–94`) |
| O mapa global cresce com a altura da cena | `r_globalShadowMapMaxSize` (`renderer.strings.txt:253024`), `r_globalShadowMapHeightAdaptionStart` (`:253028`), `…Step` (`:253018`) |
| Cascatas podem ser redimensionadas conforme uso | `r_cascadeMinUsage` (`:253003`), `r_shadowMapQualityLevels` (`:253082`), `r_shadowMaxDownscaleStepsOnLowMemory` (`:253080`) |
| Range/partição das cascatas | `r_cascadeRange` (`:252997`, “absolute maximum view distance of the cascades”), `r_cascadeScale` (`:253005`, “0=pure logarithmic, 1=linear”), `r_cascadeRangeScale` (`:252991`) |
| Zona segura para *pixel snapping* | `r_cascadeSafeZone` (`:252983`), `r_cascadeTightFitForCapturing` (`:252987`) |
| Compressão de profundidade 16F | `r_cascadeRangeCompression` (`:252989`) |

**Seleção de cascata** (função incluída, dump `PathTrace.glsl:14951–14977` e variante sem jitter `:14978–15005`;
usada em `SunLight.glsl:74`): para cada cascata, projeta o ponto e normaliza as UV pela escala da cascata; aceita se estiver
dentro de `[band, 1−band]`, com `band = mix(0, 0.04, sqrt(texCoord.y))` — ou seja, **a faixa de borda cresce com a
altura da tela (0–4%)** e é sorteada por `randomState`, o que dissolve o degrau entre cascatas em vez de fazer blend
explícito. Segunda passada aceita qualquer cascata que contenha o ponto (sem margem); `−1` se nenhuma → mapa global.

> **Leitura para o Hestia:** o “blend” entre cascatas aqui é *estocástico e sem peso*, não um `lerp` de duas
> amostras. Isso é mais barato (1 fetch) ao custo de ruído temporal — que o TAA/NRD já remove. É uma escolha
> legítima para nós se tivermos TAA ligado; sem TAA, preferir blend determinístico de 2 cascatas.

### 1.2 Passe de profundidade e bias

- O passe de sombra é **depth-only, com bias embutido no fragment shader** (não no *polygon offset* do rasterizador):
  `ShadowMapShader.glsl:166–170`
  ```
  d   = 1 - ((−z_view − near) / (far − near))            // profundidade linear normalizada
  m   = sqrt(dFdx(d)² + dFdy(d)²)                         // gradiente (slope)
  out = d − constBias·(1/2^17) − m·slopeBias
  ```
  com `constBias` e `slopeBias` em `ShadowMapParams` (`Shadowmap_Interface.glsl:60–63`).
- Há também `r_sunShadowOffsetFactor`/`Units` (`renderer.strings.txt:253595`/`:253597`) para *polygon offset* de
  geometria projetada, e `r_shadowOffsetDynamic` (`:253653`) para geometria que se move.
- Corte de faces traseiras finas: descarta se a face é traseira **e** o normal de tela é pequeno
  (`ShadowMapShader.glsl:137–144`, limiar em `params.EX_1567579037254721072`).
- Máscara alfa no passe de sombra usa `texture(...).x <= 0.5` (`:146–153`).
- Vegetação é deformada por vento **dentro** do passe de sombra (`:56–60`, `:121–123`), para casar com o GBuffer.

### 1.3 PCSS (contact-hardening)

`SunShadow.glsl`:

| Item | Valor/forma | Linha (lógica) |
|---|---|---|
| Raio fixo da fonte em texels de cascata | `LIGHT_RADIUS_FIXED = 2.0` | `:7` |
| Penumbra | `texelWorld.z · contactHardening · |z_recv − z_block| / lightSize.xy` | `:14–17` |
| Raio máximo | `cascadeExtent.xy · 0.1 / lightSize.xy` | `:18–20` |
| Busca de bloqueadores | 8 × `gather4` (`GATHER4_BLOCKER_SEARCH`) | `:51–62` |
| Alternativa | 16 taps simples | `:64–74` |
| Jitter do receptor | `±3 texels` (blue noise) | `:47` |
| Filtro PCSS | 16 amostras, `spiral16NonLinCenterSort` | `:100–101` |
| Filtro sem PCSS | 4 taps `PoissonDisk4` (LOW_QUALITY/PATH_TRACE) ou 8 taps `spiral8Pi3NonLin` | `:127–131` |
| Correção de overblur | `PCSS_OVERBLUR_FIX` + `USE_GATHER4_FILTER` | `:106–107`, `:145–148` |
| Viés de receptor em reverse-Z | `z += clamp(dot(offset, normalSlope), 0, N)` | `:138–143` |
| Média de bloqueadores | `blkSum / blkCount` (evita NaN quando 0) | `:65`, `:100–101` |

> **Numeração desta tabela:** as linhas são **lógicas** (as do `#line 0`), conforme a convenção de evidência acima.
> Para conferir com `grep -n` no dump, os equivalentes **físicos** são: `:7` → `:1791-1792`, `:19` → `:1805`,
> `:47` → `:1822`, `:51` → `:1826`, `:100-101` → `:1877-1878`. Fora desta tabela vale a convenção do topo:
> `Arquivo.glsl:linha` é **lógica**; quando a origem não é atribuível a um arquivo, a citação aparece como
> `Arquivo.glsl (dump L)`, com `L` **físico**.

O `contactHardening` vem de `1 + 0.8·saturate(1 − 1.5·sunOcclusion.g)` (`SunLight.glsl:112`,
`PathTrace.glsl:319–322`, `RTSunLight.rgen:91–93`): **quanto mais ocluso o pixel pelo céu, mais dura a sombra** —
artifício para reduzir penumbra onde ela não seria vista. O mesmo fator aparece no RT (`:94`).

### 1.4 Filtro espacial separável (o “Heitz” de `r_rtSunDenoise=1`)

`SunShadowFilter.glsl` (compute `8×8`, `:5`), dois passes `FIRST_PASS` (horizontal) e depois vertical
(`:89–94`):

- raio em pixels derivado da profundidade: `R = clamp(2.0 / (0.25·|z_view|), 0.01, 1.0)` escalado pelo estimador de
  ruído `NoiseEstimate.r` (`:66–68`);
- peso espacial `w_i = exp(−(i / (1.5R))²)`, com `w_0 = 1` (`:122–123`);
- peso de borda (`:37–57`): `1 − |Δz|·1` (plano) × `max(0, 1 − 1.5·(1−(N₁·N₂)⁴))` (normal) ×
  `pow(max(0, 1 − 2·1.5·|Δp·n|·invLen), 2)` (profundidade no plano);
- o segundo passe recombina **razão** `shadowed/unshadowed` para não escurecer o que já era claro
  (`:111–121`, `ADD_RESULT` em `:118`).

O ruído de entrada vem de `SunShadowTotalVariance.glsl`: variação total da imagem em `N` direções
(`params.EX_13645388700695554078`), com filtro de segunda diferença e normalização
`sqrt(Σ|d²|·0.5/N)` (`:18–31`), máximo entre direções (`:46–51`), opcionalmente rotacionado por blue noise
(`:38–43`).

### 1.5 RT sun shadows

`RTSunLight.rgen` (raygen **e** compute, `:6`):

| Item | Valor | Linha |
|---|---|---|
| Origem deslocada | `posWS += n · (0.00025 + |posWS|·0.000025 + |z_view|·0.01)` | `:170–176` |
| `t_min` | `1e-3 + |z_view|·5e-5 + depthLinear·0.03` (evita auto-interseção) | `:193`, `:206` |
| `t_max` | `1e5` (ou plano de corte) | `:63`, `:205` |
| Raio da fonte | cone uniforme em **ângulo sólido**: `z = cosMax + ξ₁(1−cosMax)`, `φ = 2πξ₂`, rotacionado por `mat3(sunView)` | `RTSunLight.rgen:178` (uso); função no bloco incluído, dump `:13087–13100` |
| Distribuição dos pesos | estratificação não enviesada: `w_i = 1/n · (i+1−ξ) − cdf_{i−1}` | `:194–196` |
| Amostras do cone | `params` (`r_rtSunShadowsSampleCone`/`MaxRays`, `renderer.strings.txt:253474`/`:253478`) | `:181`, `:195` |
| Híbrido | `min(sombra RT, CSM)` | `:250` |
| Sombras de tela | `SS_SHADOWS` 1–3, com depth tracing; modo 3 usa a direção do sol | `:264–290`, `:278` |
| Colored shadows | traça grupo `COLORED_SUN_SHADOWS` e acumula transmitância colorida | `:215–224`, `:237` |
| Saída p/ NRD | `shadowData = (dist·unitToDist, viewZ·0.125)`, `shadowTranslucencyData = (isMiss, sat(albedo))` | `:356–372`, `NRDWrapper.glsl:48–67` |

Flags: `gl_RayFlagsSkipClosestHitShaderEXT | TerminateOnFirstHitEXT` para oclusão pura (`BvhHWRT.glsl:88–94`);
grupos `NOCRYPT_*` (main hit, masked hit, transparent miss, colored-sun-shadows) (`:44–110`).

### 1.6 Sombras coloridas / translúcidas

- `SunShadowMultiplyTranslucency.glsl:24–35`: lê `rgba16f`, faz `UnpackShadow` (que é `x²` — `NRDWrapper.glsl:18`),
  mistura `mix(transmittance.yzw, vec3(1), occlusion.x)` e, no modo híbrido, escurece só se a luminância da
  transmitância for maior que a sombra do shadow map (`:29–32`).
- Albedo e Fresnel podem ser ignorados por `sys_spec` (`r_rtColoredShadowsSunShadowsIgnoreAlbedoTex` `:253518`,
  `…IgnoreFresnelTerm` `:253512`) e por `r_rtColoredShadowsRestirIgnore*` (`:253496`/`:253502`).
- O mesmo material de “transmitância colorida” é reutilizado no GI (`COLORED_SHADOWS_IN_GI`,
  `PathTrace.inl:41–50`) e nas sombras de névoa (`r_rtColoredShadowsFog`, `:253508`).

### 1.7 CVars de sombra (superfície de controle)

`r_sunShadowResolution` (`:253045`), `r_sunShadowSharpness` (`:253639`, “controls shadow strength”),
`r_filteredShadows` (`:253041`), `r_updateShadowMaps` (`:253011`), `r_updateAllCascades`,
`r_*NumberOfShadowMaps`, `r_scalingBeyondBaselineShadowMaps`. A família completa está em `INVENTARIO.md:320`.

---

## 2. GI / ReSTIR / path tracing

### 2.1 Estratégia do passe de GI

`Gi.glsl` é o passe central, em compute (`:10`), e é **recompilado em variantes** por `#define`:

| Variante | `#define` | Efeito |
|---|---|---|
| Difusa | `DIFFUSE` | traça no hemisfério, escreve `RadianceOut` |
| Especular | `SPECULAR` | traça na BRDF GGX, `MIRROR_THRESHOLD 0.05` (`:134`) dobra o nº de interseções (`:343–344`) |
| Alpha (vidro) | `ALPHA_DIFFUSE`/`ALPHA_SPECULAR` | lê a fila `AlphaRequests` (`rg32ui`) e só processa pixels pedidos (`:236–250`) |
| Pass-through | `PASS_THROUGH` | copia a entrada para a saída (upscale/composite) |
| Reflexão de tela | `SS_RAYS_ONLY` | usa o cubemap do céu no miss (`:544–553`) |
| Meia-res / checkerboard | `HALF_RES`, `DENOISER == DENOISER_*_CHECKER_BOARD` | `samplePos` remapeado (`:605–619` no dump do ShaderLib) |

**Orçamento de interseções** (`Gi.glsl:105–124`):

| Qualidade | Difusa | Especular | Panorama (`PANORAMA`) |
|---|---|---|---|
| `QUALITY_DEFAULT` | 32 | 64 | — |
| `QUALITY_HQ` | 128 | 128 | 32 |

**Espessura de fragmento** para aceitar um hit de tela (`:126–134`):
`0.001–0.03` (normal), `0.005–0.03` (grama), `0.03–0.5` (subsurface), limiar `0.06`/`0.004`.

Fluxo por pixel (`:211–580`):

1. lê profundidade/normal do GBuffer; `DEPTHBUFFER_FAR_PLANE` → escreve 0 e sai (`:267–274`);
2. escolhe direção por **blue noise** (canais distintos para difusa, especular, alpha, culling —
   `GiCommon.glsl:19–22`, `:63–66`, `:78–80`);
3. para especular, pode **descartar** o pixel por probabilidade (`Gi.glsl:321`, `GiCommon.glsl:66–68`);
4. traça em espaço de tela com hierarquia de profundidade (`TraceDepthHierarchy` + `TraceDepthBottomTexture`,
   `:53–54`); no miss, ou usa o céu (`SS_RAYS_ONLY`) ou **enfileira o raio** em `FragList` para um dispatch
   indireto (`:564`), com contador atômico (`:154–177`);
5. compacta o dispatch com `GiIndirect.glsl:26–56` (blocos de `params.invocations`, empacotando em 2D quando
   `DISPATCH_2D`);
6. empacota o resultado para o denoiser conforme `DENOISER_TYPE` (`:495–514`): RELAX recebe
   `(radiance, hitDist)`; REBLUR recebe `(radiance, saturate(hitDist/scale))` com escala que depende de roughness e
   viewZ.

### 2.2 Amostragem

- **GGX**: `GiCommon.glsl:17–56`; o componente `E.y` (altura do hemisfério) é multiplicado por
  `GGX_SAMPLING_BIAS = 0.7` (`:27–40`) e há até **5 tentativas** para evitar direção abaixo do horizonte
  (`:34–45`).
- **Difusa**: cosseno (`GiCommon.glsl:61–67`).
- **Especular alpha**: roughness efetiva `0.3` (default) ou `0.4` (HQ) (`:68–81`).
- **Sequências**: nenhuma sequência de baixa discrepância global; usa hash inteiro + blue noise por pixel
  (`ShaderLib` em `Gi.glsl` dump `:865–965`: `hash(u)`, `interleavedGradientNoise`-like, `R2`/bit-reversal
  `vec2(e1, reverseBits)`).

### 2.3 Path tracing

`PathTrace.glsl` (raygen **e** compute; os dois caminhos existem, `:18–61`):

- **Fonte de trabalho**: `FragList` (`:99–107`) — os pixels que erraram no passe de tela. `writePos` decodificado de
  um índice linear (`:970–984`).
- **Origem do raio primário**: reconstrói a posição do GBuffer e desloca pela normal geométrica
  `n·(depth·0.005)` (exceto grama) (`:1009–1012`).
- **Offset de qualquer raio subsequente**: `o + d·0.001` (`:442`, `:782`).
- **Bounces**: `NUM_BOUNCES` com corte de throughput `0.1` (0.01 com PSF) e de `sunVisibility < 0.9`
  (`:467–469`, `:517–526`).
- **Difusa multi-bounce**: reamostra o hemisfério e acumula até `MULTIBOUNCE` (`:480–537`).
- **Especular multi-bounce**: 6 amostras (`:594`), ou 2 com PSF/1 com `REDUCED_SPECULAR_MULTIBOUNCE`, com corte em
  `roughness > 0.5` (`:568`, `:594–595`); variante “extended” com até 6 bounces e atenuação por emissivo
  (`:644–673`).
- **Path Space Filtering (PSF)**: hash espacial com LOD (`EX_3440648243169058491`), leitura/escrita de cache,
  `PSF_TWO_PASS` para dividir baixo/alto bounce (`Gi.glsl:162–166`), material id opcional no hash
  (`r_giPsfUseMaterialId`), resolução de colisão linear/rehash (`r_giPsfCollisionResolution`).
- **BVH blending**: quando o hit de tela e o de BVH são próximos, prefere BVH com tolerância
  `(15·ξ + |z_view|)/10` e `0.001 + 0.008·t` (`:1153–1154`, `PREFER_BVH_HIT`).
- **Reference mode** existe para imagens de referência (`r_giReferenceMode`, `renderer.strings.txt:253291`), com
  “muitos bounces e amostras altas” (`:253293`).

### 2.4 ReSTIR (luzes artificiais)

- **Modos**: `RESTIR_MODE_RESTIR 0`, `STREAMING_RIS 1`, `SIMPLE_MC 2`, `ANALYTIC 3`
  (`ReSTIR_Interface.glsl:53–56`); o laço de RIS está em `ReSTIR.rgen:740–757`.
- **Reservatório**: `Reservoir { lightId, W, M, w_sum, randomState }` (`ReSTIR_Interface.glsl:109–116`),
  empacotado em **3 `uint`** com half-floats (`:76–88`, `ReSTIRLib.glsl:114–172`); `M` truncado em `uint16`
  (`ReSTIRLib.glsl:138`).
- **Histórico**: `MAX_HISTORY_FRAME_COUNT = initialLightSampleCount · 20` (`ReSTIRLib.glsl:56–64`), aplicado em
  cada merge (`ReSTIR.rgen:279`, `:356`, `:496`, `:650`).
- **Reuso espacial**: 4 amostras **desenroladas** (`:589–605`), raio `params.EX_9752429112616351560` e deslocamento
  em disco por `sqrt(ξ)` (`ReSTIRLib.glsl:231–237`); “doisocclusion boost” de 4 amostras extras quando
  `M <= initialLightSampleCount` (`:570–573`, `NUM_DISOCCLUSION_BOOST_SAMPLES 4` em `ReSTIRLib.glsl:61–63`).
- **Reuso temporal**: reprojeta o pixel via GBuffer anterior (`ReSTIRLib.glsl:174–201`), rejeita por
  `dot(n_prev, n) < 0.5`/plano (`EX_6631381111182578715`), aceita com `UNBIASED_MODE` opcional
  (`ReSTIR_Interface.glsl` + `ReSTIR.rgen:412–511`).
- **Pesos MIS**: `pairwise MIS` e `reuse visibility` existem e são ligados por `UNBIASED_MODE`
  (`ReSTIRLib.glsl:17–33`, `ReSTIR.rgen:350–400`).
- **Teste de similaridade**: `|Δroughness| > 0.5·max`, `|Δ luma(F0)| > 0.25` → rejeita reuso
  (`ReSTIR.rgen:165–167`).
- **Luzes**: ponto, spot (padding de meio-ângulo `0.009`), hemisfério, retângulo, linha, disco, esfera, emissivo
  (`ReSTIRCommon.glsl` dump `:4419–4428`, `ReSTIRLightCommon.inl:30–37`), tamanho máximo de area light `1.5`
  (`ReSTIRCommon.glsl` dump `:3344`), roughness mínima de area light `14e-4`/`32e-4` (ou `√0.001` em outro perfil,
  dump `:3346–3351`).
- **Amostragem de luzes**: tabela de alias opcional (`r_restirRisImportanceSampling`, `:253761`; buffer
  `LightAliasBuffer`, `ReSTIRLib.glsl:80–85`) e presampling em tiles de `8×8`
  (`PRESAMPLE_TILE_SIZE 8`, `ReSTIRLib.glsl:43–45`; `RestirPresample.glsl:37–48`).
- **Emissivos** são convertidos em luzes (`r_restirEmissives` `:253556`, `RESTIR_SHAPE_TYPE_EMISSIVE 0x80`).
- **Rejeição por visibilidade**: `LIGHT_SAMPLE_REJECTION` desligado por padrão (`ReSTIRLib.glsl:99`), mas o
  `RestirBrdfDownsample`/`RestirLightsCombine` completam o pipeline.

### 2.5 Lightmaps / maplets

- Formato empacotado em `uint` (`Maplets.glsl:5–78`): bit 31 = “constante”; se constante, `unpackUnorm4x8` com
  `alpha·2`; senão `(layer, escala/offset)` com expoente de 8 bits e índice morton-ish de 8 bits.
- Formatos de atlas: `RGBA16F`, `RGBA8`, `RGB8E7A1` (`MapletFormat.glsl:2–6`).
- Tamanho do maplet: estimado por **pixels de tela** e por **m²** (`r_giLightmapMapletPixelPerScreenPixel`
  `:253295`, `r_giLightmapMapletPixelPerWorldspaceArea` `:253297`), com bias incremental
  (`r_giMapletSizeBiasStep` `:253249`), nível de corte (`r_giLightmapMapletCutOffLevel` `:253301`) e resolução de
  tela máxima para a estimativa (`r_giMapletScreenPixelMaxResolution` `:253247`).
- A **contagem de área** por maplet é feita rasterizando meshlets e somando pixels num buffer atômico
  (`SurfaceAreaEstimation.glsl:19–30`: `atomicAdd(ctr[slot], 1)`), o que fecha o ciclo com o `MapletSizeCalculator`
  citado em `INVENTARIO.md:392`.
- Atlas: array com tamanho inicial/mín/máx (`r_giLightmapArrayInitialSize/MinSize/MaxSize` `:253245`/`:253241`/
  `:253239`), resize por watermark (`r_giMapletFillHighWatermark` `:253267`, `…LowWatermark` `:253255`,
  `…MomentumThreshold` `:253261`, `r_giMapletAutomaticArrayResizeEnabled` `:253263`), falha por percentual
  (`r_giMapletFailedRequestsThreshold` `:253257`), descarte por irradiância (`r_giLightmapDiscardThreshold`
  `:253243`).
- Dilatação/cópia: `MapletDilation.glsl`, `MapletCopyAfterDilation.glsl`, `ClearMaplet.glsl`, `CopyMaplet.glsl`,
  `DrawLightMap.glsl` (todos no manifesto; `INVENTARIO.md:194`).
- Uso no shading: `PathTrace.glsl:266–267` (`USE_LIGHTMAPS` → `mapletUv` → `image/texture` do atlas); o termo entra
  em `PathTrace.inl:42` (terceiro `out` do shade) e é somado em `:131–133`.

### 2.6 Ambiente / IBL / oclusão solar

`GiCommon.glsl:97–101` (chamado por `PathTrace.glsl:426` e `:654`):

```
ambient = (albedo_sun * sunOcclusion * (1.474,1.8504,1.91198) * (98242.79,69954.40,66475.01) * 1e-7 * (1+ambientAmount)
           + 0.06 * luminance(tonemap(textureLod(skybox, +Y)))) * skyVisibility
```

- `sunOcclusion` é uma textura 1×1 (ou pequena) com transmitância de nuvem: marcha de 500 passos ao longo da direção
  do sol, `exp(−0.3·depth)` e `smoothstep(0,0.05,sunDir.y)` (`SunOcclusion.glsl:33–40`, `:50`, `:64–68`).
- `r_giAmbientAmount` (`renderer.strings.txt:253233`) é exatamente o `(1+x)` acima.
- Na prática o “IBL” do GI é o cubemap do céu com **LOD por roughness** e a oclusão solar modulando o termo do sol.

### 2.7 Upscale do GI

`GiUpscale.glsl:57–158`: upscale bilateral conjunto de meia-resolução.

- 4×4 taps em torno do pixel, peso de caixa (`:97`), mais peso de plano/normal vindo de `depthWeight/normalWeight`
  retornados por `EX_3006316359453879001` (`:100–111`);
- média de confiança `r = Σ w_plane·w_normal / 16` (`:132–137`);
- blend final `mix(média_pesada, caixa, r³)` (`:156`/`:158`) — com `r → 1` (superfície coerente) domina a caixa,
  com `r → 0` (borda) domina o bilateral;
- há caminho de debug que substitui por bilinear (`:177`) e por razão `(a−b)/max` (`:108–111`).

`GiOverlay.glsl:41–108` reaplica a BRDF (`(1−metal)·albedo·kD·GI_diffuse` + `GI_specular`) sobre o resultado do
denoiser e multiplica pelo AO (`:68–72`), com casos especiais para grama (divide por `0.4`/`0.6`) e clearcoat
(`GiOverlay.glsl:74–105`, `RestirLightsPrepare.glsl:57–86`).

---

## 3. BVH

### 3.1 Três acelerações independentes

| BVH | Quem usa | Evidência |
|---|---|---|
| **GI** | `Gi.glsl`, `PathTrace.glsl`, `ReSTIR*.rgen` | `r_bvhGiCulling*` (`253303–253366`), `r_bvhGiDebugDraw` (`253404`) |
| **SunShadows** | `RTSunLight.rgen`, `RTShadows*` | `r_bvhShadowCulling*` (`253344–253394`), `r_bvhSimulateOOM` cita `SunShadowsBvh` (`253400`) |
| **ArtificialLights** | sombras RT de luzes locais, ReSTIR | `r_bvhArtificialLightsCulling` (`253350`), `BvhAttributeBuilder{GI,Shadows,SunShadows,ArtificialLights}` (`INVENTARIO.md:386`) |

Registro: `Renderer::{registerGiBvhScheduler, registerSunShadowBvhScheduler, registerArtificialLightsBvhScheduler}`
(`INVENTARIO.md:394`). Backend: `r_bvhRayTracingMode` 0=AUTO, 1=HWRT, 2=SWRT (`renderer.strings.txt:253319`).

**Máscaras de culling** (bits no nó/instância): `OPAQUE_AND_MASKED 0x1`, `ALPHA_MATERIAL 0x2`,
`WATER_MATERIAL 0x4`, `LIGHT_MATERIAL 0x8` (`BvhCommon_Interface.glsl:3–6`), combinadas por OR na consulta
(`BvhCommonBvh2.glsl:281` `OPAQUE_AND_MASKED_GEOMETRY`; `PathTrace.glsl:761` `WATER_MATERIAL_GEOMETRY`, `:775` `ALPHA_MATERIAL_GEOMETRY`; `:237` `NOCRYPT_COLORED_SUN_SHADOWS_HIT_GROUP`).
`PROPAGATE_CULL_MASKS` propaga a máscara da BLAS pela TLAS (`BvhCommonBvh2.glsl:178–198`).

### 3.2 SWRT: layout do nó e travessia

`BvhCommonBvh2.glsl` (compute; pilha em shared memory):

- `shared uint stack[workgroupSize · LDS_STACK_SIZE]`, uma pilha por invocação
  (`:22`, `:132`); há variante `GLOBAL_STACK` com spill para SSBO (`:117`, `:211–229`, `:277–282`).
- Nó interno contém **dois AABBs** (BVH2): `min1/max1`, `min2/max2`, `addr_left`, `addr_right`, `shapeIndex`,
  `cullMask` (`:150–173`; campos `node.EX_9598…`, `…4799…`, `…6868…`, `…5268…`, `node.addr_left`,
  `node.EX_5838…`, `node.EX_2249…`).
- Teste de caixa: slab com `invDir` protegido (`|d| < 1e-5` → `±1e-5`, `:39–50`, `:62`) e `tMax` limitado ao
  `isect.t` corrente (`:35`).
- Ordem: entra no filho mais próximo primeiro e empilha o outro (`:158–195`).
- Instanciação: nó-raiz de BLAS contém a matriz 4×3 (`:118`) e transforma origem/direção do raio; marcador
  `TLAS_TRANSITION_MARKER_ADDR` na pilha restaura o raio (`:124`, `:261–266`).
- Hit: `Möller–Trumbore` com `t_min/t_max` (`TriangleIntersection.glsl:3–21`), teste de backface
  (`dot(n, d) > 0`) e bit de frente no índice (`:18`, `BvhCommon.glsl:61–64`).
- Despacho de shaders por tabela de funções (`SHADER_TABLE_callAnyHitShader`, `…ClosestHitShader`, `…MissShader`,
  `:78`, `:249–256`), o que permite compilar o mesmo traversal para GI, sombra e primary rays sem duplicar código.

### 3.3 HWRT

`BvhHWRT.glsl`:

| Função | Flags | Uso |
|---|---|---|
| `EX_12183370290755413450` (alpha payload) | `SkipClosestHit`, máscara `ALPHA_MATERIAL_GEOMETRY` | transmitância de vidro/alpha (`:21–35`) |
| `EX_5138502294803105949` | `Opaque` | hit completo para shading (`:45–55`) |
| `EX_9087570886259674762` | flags do chamador | hit genérico (`:59–68`) |
| `EX_9626397765099142016` | `Opaque|SkipClosestHit|TerminateOnFirstHit` | **oclusão** (sombra) (`:88–94`) |
| `EX_5240342333631700849` | `SkipClosestHit|TerminateOnFirstHit` | oclusão mascarada (`:101–107`) |

Payload de hit: `t`, barycentrics, `instanceCustomIndex`, `primitiveId`, `frontFace`
(`DefaultClosestHitShader.glsl:26–36`; `BvhCommon.glsl:13–20`).

### 3.4 Build, compactação, cache e meshlets

| Item | CVar / evidência |
|---|---|
| Compactação de BLAS | `r_bvhCompactBLASes` (`253420`), classe `VulkanBvhBuilder::buildAndCompactBLASes` (`INVENTARIO.md:394`) |
| Pool adaptativo | `r_bvhAdaptivePoolSize` (`253323`), `r_bvhPoolBlockSize` (`253313`, MB) |
| Limite de triângulos | `r_bvhMaxTriangleCount` (`253325`), `r_bvhGiCullingMaxTriangleCount(Hwrt)` (`253366`/`253352`) |
| Número de BLASes | `r_bvhNumBlases` (0 = automático) (`253317`) |
| Cache de BLAS por hash de geometria | `r_bvhCacheEnabled*` (`253376–253382`), `r_bvhCacheShare*` (`253358–253374`), eviction por tempo/builds (`253416–253430`), tamanho máx. em MB (`253430`) |
| Meshlets | `r_bvhMeshoptimizerMeshletFaceAmount` (`253456`, potência de 2), `r_bvhMeshletFaceAmount` (`253462`), `r_bvhMeshletSurfaceArea` (`253460`), split por grid (`253442`/`253450`), unwrap/reorder (`253448`) |
| Simplificação de BLAS para sombra de sol | `r_rtSunShadowsSimplifiedBlases` (`253388`, 0/1/2=heurística), `architect::bvh::rl::SimplifiedBlases` (`INVENTARIO.md:384`) |
| Instancing estático | `r_bvhStaticInstancing` (`253338`), mínimo de instâncias (`253336`) |

### 3.5 Atualização animada (refit)

`SwrtUpdateAnimatedGeometry.glsl` (compute `256`, `:11`):

- por **triângulo-folha** listado (`LeafNodes`), relê os 3 vértices (`:44–62`) e reescreve o AABB do nó
  (`:63–73`);
- sobe refitando os pais até a raiz da BLAS, recomputando a união (`:74–105`), parando no nó-raiz;
- `SwrtUpdateBillboards.glsl` faz o mesmo para billboards/vegetação;
- no HWRT o equivalente é `VulkanBvhUpdater::updateASForDynamicModels` (`INVENTARIO.md:394`), com orçamento
  `r_bvhMaxDynamicMeshUpdatesPerFrame` (`253410`) e priorização por distância (`r_bvhAnimationComplexSortingMetric`
  `253408`, `r_bvhAnimationPartialSort` `253414`).

### 3.6 Meshlet BB ray queries (priorização de culling)

`MeshletBBRayQueriesTracing.glsl`: um raio por meshlet contra uma TLAS de *bounding boxes* (`:25–49`), com
`gl_RayFlagsOpaque`/máscara `0xFF`; o *intersection shader* faz `atomicAdd(hitCount[meshlet], peso)` (`:50–61`).
O resultado alimenta o score de culling do BVH com histerese (`r_meshletRayQueriesHitcountHysteresis`,
`renderer.strings.txt:253436`; `r_meshletRayQueries` `:253444`; `r_meshletRayQueriesBvhCullingWeight` `:253490`).
Isto é **culling**, não interseção primária — mas a CVar `r_meshletRayQueriesDebugDraw` (`:253432`) sugere uso
opcional para primárias.

---

## 4. Denoise / upscale / AA

### 4.1 NRD: o wrapper e o contrato de packing

`NRDWrapper.glsl` (header, dump `:1–69`):

| Constante | Valor | Efeito |
|---|---|---|
| `NRD_FP16_VIEWZ_SCALE` | `0.125` | viewZ é guardado dividido por 8 (`:52`) |
| `NRD_FP16_MAX` | `65504` | sentinela de “sem hit” (`:53–55`) |
| `SIGMA_MIN_DISTANCE` | `1e-4` | piso do hit distance (`:58`) |
| `SIGMA_BackEnd_UnpackShadow` | `color*color` | empacotamento quadrático de sombra (`:18`) |

Conversão de *hit distance* → “smb” (sombra média) usada antes do REBLUR (`:19–26`):

```
f  = (x0 + |viewZ|·x1) · lerp(1, x2, saturate(exp2(x3 · roughness²)))
w  = saturate(hitDist / f)
```

Depois: `float4(radiance, w)` para REBLUR (`:28–47`), `float4(radiance, hitDist)` para RELAX
(`:36–46`, usado em `Gi.glsl:505–514` e `PathTrace.glsl:1063–1068`).

### 4.2 Passes NRD presentes

`.spirv` pré-compilados (`INVENTARIO.md:153`; contagem própria = 29: 11 REBLUR + 9 RELAX + 5 SIGMA_Shadow + 4 translucency):

- **REBLUR** (11): `PrePass`, `TemporalAccumulation(+_NoPrepass)`, `DiffuseSpecular_Blur`,
  `…_PostBlur(+_NoTemporalStabilization)`, `…_TemporalStabilization`, `…_CopyStabilizedHistory`,
  `…_HistoryFix`, `…_HitDistReconstruction`, `Validation`.
- **RELAX** (9): `DiffuseSpecular_{PrePass, TemporalAccumulation, HistoryClamping, HistoryFix, Atrous, AtrousSmem,
  AntiFirefly, HitDistReconstruction}` + `RELAX_Validation`.
- **SIGMA** (5 + 4): `SIGMA_Shadow_{ClassifyTiles, Blur, PostBlur, SmoothTiles, TemporalStabilization}` e
  `SIGMA_ShadowTranslucency_{ClassifyTiles, Blur, PostBlur, TemporalStabilization}`.

Seleção: `DENOISER_OFF/AUTO/FULL_RES/CHECKERBOARD/HALF_RES/HALF_RES_CHECKERBOARD` (`ShaderLib`, em `Gi.glsl`
dump `:177–182`) e `DENOISER_REBLUR/RELAX` (`dump :187–188`). As CVars correspondentes são
`r_giNvDenoising` (nome em `renderer.strings.txt:253734`; enum 0–8 em `:253727`) e
`r_giNvDenoisingWalkthrough` (nome `:253732`; enum `0/1/2` = off/Reblur/Relax em `:253733`); para ReSTIR,
`r_restirNvDenoising` (nome `:253780`; enum 0–3 em `:253781`). `r_singleDenoisePass` (`:253759`) funde GI+ReSTIR
num único denoiser.

### 4.3 TAA

`TemporalAA.glsl`:

| Item | Valor | Linha |
|---|---|---|
| Bbox de vizinhança | 8 vizinhos (3×3 menos o centro) + centro | `:120–141`, `TemporalUpscaleCommon.glsl:35–45` |
| Sigma do clamp | `BB_SIGMA 1.0` | `:35–36` |
| Histórico | Catmull-Rom (`CATMULL_HISTORY 1`) ou bilinear | `:38–41`, `:215–220` |
| Reprojeção | por `VelocityTex` se disponível, senão por matriz + profundidade máxima do 3×3 | `:178–186`, `:154–173` |
| Feedback | `params.feedback · (1 + (0.905x − 1.9)x)` com `x = saturate(distScale·|d|²)` | `:207`, `TemporalUpscaleCommon.glsl:24–30` |
| Feedback por luma | piso `1e-4·luma(hist)/|luma(cur)−luma(hist)|` | `:239–241` |
| Máscara de vídeo-textura | reduz sigma em 25% e soma `0.1` ao feedback | `:231`, `:246` |
| Fora da tela | devolve o frame atual (sem histórico) | `:188–192` |

`r_tempAa` (`253811`), `r_tempAaFeedback` (`252799`), `r_tempAaRadius` (`252801`), `r_tempAaSampleCount`
(`252805`), `r_tempAaMaskVideoTextures` (`252793`).

### 4.4 DLSS / FSR / ASR e máscara reativa

- `r_dlss`: 0 desligado, 1 auto, 2 Ultra Performance … 7 DLAA (`renderer.strings.txt:253709`);
  `NvidiaDLSS::{initializeDLSSFeatures, evaluateDLSS}` (`INVENTARIO.md:401`).
- `r_fsr`: 0 desliga, 1 auto, 2 FSR2, 3 FSR3, 4 ASR (`:253697`); DLLs FSR2/FSR3 (`INVENTARIO.md:97`).
- **Máscara reativa** (`FsrReactiveMask.glsl:22–44`): `0.0` no caso normal; `0.2` para céu em
  `MAC_CLOUD_WORKAROUND`; e, com `ALPHA_OPACITY`, `mix(0, 0.9, alpha^0.1)` quando a profundidade alpha está à frente
  (para que o upscaler não “puxe” o fundo).
- **Sharpening** depois do upscale: `r_sharpening` (`:253593`) e `r_rcas_input` (`:241065`).
- `r_upscale*` (auto por VRAM: `r_upscaleAutomatic` `:252771`, `…AutomaticMemoryThreshold` `:252761`,
  `…MaxFactor` `:252765`, `…FactorOverride` `:252773`) e `r_subsample*` (`:252779`/`:252781`).

### 4.5 Ordem observada (e o que é inferência)

Cadeia deduzida dos bindings (cada elo tem evidência; a **ordem global** é inferida — ver §8, L3):

```
GI/ReSTIR (packed para NRD)  →  NRD (REBLUR/RELAX/SIGMA)  →  GiOverlay (reaplica BRDF+AO)
  →  SSAO (GTAO) → SsaoSpatial (4×4) → SsaoUpsample (2×2)   [se SSAO não estiver no overlay]
  →  composite → DoF → MotionBlur  →  TAA  →  DLSS/FSR  →  sharpening  →  tonemap
```

Evidências: `RestirLightsCombine.glsl:14–21` soma ReSTIR já denoisado ao buffer de luz; `GiOverlay.glsl:68–72`
reaplica BRDF/AO depois do denoiser; `SsaoSpatial.glsl:25–40` e `SsaoUpsample.glsl:21–45` filtram/sobem o SSAO;
`TemporalAA.glsl:11–21` consome a cor final da cena (pós-DoF, com `DOF_DEPTH_DISCARD`); `FsrReactiveMask.glsl:13–16`
consome profundidade + cor para alimentar o FSR.

---

## 5. Passes e presets

### 5.1 Ordem de frame (consolidada com a F0.1)

```
1. Culling (Culling*/Meshlet*)                          [INVENTARIO.md:464]
2. BVH schedulers (GI / SunShadow / ArtificialLights)   [INVENTARIO.md:459–460]
3. ShadowMapShader (CSM depth, vegetação animada)        [ShadowMapShader.glsl]
4. FillGBuffer (albedo, normal, geom normal, depth, velocity, materialId)
5. SunLight/RT sun shadows  (+ SS_SHADOWS, + HYBRID=min)
6. Shadow denoise (TotalVariance → Filter H → Filter V → Multiply)
7. LightsTiledShading (luzes locais, LTC para area lights)
8. ReSTIR (RIS → temporal → spatial → combine) ou GI analítico
9. Gi (difusa + especular, SSW + BVH, frag list) → PathTrace (dispatch indireto)
10. PSF (pre-filter por hash espacial) / GiUpscale
11. NRD (REBLUR/RELAX/SIGMA) — sombra e GI/ReSTIR
12. SSAO (GTAO) → SsaoSpatial (4×4) → SsaoUpsample (2×2)
13. Sky (AtmosphereRenderer → SkyCache) / CloudShadow / Fog
14. Alpha/Water pass  →  Composite / GiOverlay (aplica o SSAO)
15. DoF → MotionBlur → TemporalAA
16. DLSS/FSR (+ FsrReactiveMask) → Sharpening → ToneMapping → LinearToSrgbBlit
```

Cada linha tem símbolo/shaders correspondentes nas seções anteriores; a **sequência** vem de
`INVENTARIO.md:455–473` (inferida de nomes de recurso) + os bindings lidos aqui.

**Dependências de recurso (lidas dos `layout(binding=…)`):**

| Passe | Consome | Produz |
|---|---|---|
| CSM depth | `ShadowMapParams` (2 matrizes, near/far, bias) | `ShadowMapCascades` (array de profundidade) + `ShadowMapGlobal` |
| RT sun shadow | GBuffer (depth/normal/albedo), `SunOcclusionTex`, TLAS | `image` (shadowed), `unshadowedIllumination`, `shadowData` (rg16f) |
| Denoise de sombra | sombra + `DepthNormals`, `NoiseEstimate` (r8) | `FilteredShadowed/Unshadowed`, depois `ShadowedResult` |
| ReSTIR | GBuffer atual + anterior, luzes empacotadas, alias table | `RestirDiffuse/SpecularOutput` (rgba16f) |
| Gi | GBuffer, `TraceDepthHierarchy`, `ScreenReflectionSource`, `Skybox` | `RadianceOut` (rgba16f) + `FragList` |
| PathTrace | `FragList`, GBuffer, `ShadowMapCascades`, `SunOcclusionTex` | `PathResultBuffer` (+ `ConfidenceBuffer`) |
| PSF | posição/normal/material, hash espacial | cache PSF (SSBO) |
| NRD | radiance + `shadowData`/hitDist + normal/velocity | buffers denoisados |
| GiOverlay | denoisado + `BrdfLut` + `SsaoTex` + albedo | `SceneBuffer` de iluminação |
| SSAO | depth + normal | `ssao_tex` (r8) → espacial → upsample |
| TAA | cor atual + histórico + depth + velocity | cor estabilizada |
| FSR/DLSS | cor + depth + máscara reativa | cor upscalada |
| Tonemap | cor linear + exposição | saída sRGB |


### 5.2 Presets

- `sys_spec` é um nível numérico (`renderer.strings.txt:254134`) e é consultado diretamente para *features* de
  qualidade: “colored shadows em SWRT … auto ativa em `sys_spec 3` e em capturas” (`:253501`), “ignora textura de
  albedo no ReSTIR para `sys_spec <= 2`” (`:253495`), “ignora albedo no GI em `sys_spec 2`” (`:253503`),
  “ignora albedo em sombra colorida em `sys_spec 0/1`” (`:253511`).
- `QUALITY_DEFAULT / QUALITY_HQ / QUALITY_HQ_CAPTURING` (`ShaderLib`, em `Gi.glsl` dump `:159–161`) muda orçamento
  de raios, bias de amostragem e resolução interna.
- `r_forceQualityMode` (`:253078`) força o modo; `r_giNvDenoisingWalkthrough` (`:253732`) separa walkthrough de
  captura; `r_*Capture*Passes` (`:253771`/`:253773`) define passes extras por frame em captura.

### 5.3 Orçamento (o que dá para afirmar sem medir)

| Passe | Custo relativo | Base |
|---|---|---|
| Shadow map depth | 1× geometria (depth-only) | `ShadowMapShader.glsl` |
| PCSS | 8–16 taps de bloqueador + 16 taps de filtro **por pixel iluminado** | `SunShadow.glsl:53`, `:100` |
| Filtro de sombra | 2 × (2R+1) taps, `8×8` compute, R ≤ 1 px | `SunShadowFilter.glsl:68` |
| RT sun shadow | `nCone` raios/px (± multiplicadores de captura/rest) | `RTSunLight.rgen:181–195` |
| GI tela | até 128 interseções de tela/px em HQ | `Gi.glsl:110` |
| Path tracing | `nMissedRays` × `NUM_BOUNCES` | `Gi.glsl:564`, `PathTrace.glsl:526` |
| ReSTIR | `initialLightSampleCount` + 4 espaciais + 1 temporal | `ReSTIR.rgen:589–605`, `:746` |
| NRD | 3–11 dispatches de tela cheia | `.spirv` REBLUR/RELAX |
| TAA | 8 taps + 1 Catmull (9) | `TemporalAA.glsl:120–141`, `:215` |

Nenhum ms/passe é observável estaticamente (lacuna L3).

> **Ressalva sobre `renderer.strings.txt`.** Neste bloco de registro, **nome e descrição nem sempre estão em linhas
> adjacentes** (há CVars sem descrição e descrições que caem duas linhas abaixo do nome — por exemplo “Number of rays
> to use for cone sampling” aparece entre `r_rtSunDenoiseWalkthrough` e `r_rtSunShadowsMaxConeAngle`). Por isso as
> citações de CVar neste documento apontam a **linha do nome** e só reproduzem a descrição quando o pareamento é
> inequívoco pelo texto e pelo tipo.

---

## 6. Mapa Enscape → Hestia (v1 / v1.5 / v2)

### 6.1 O que entra na v1 (raster puro, sem `render-rt`)

| Enscape | Hestia v1 | Onde |
|---|---|---|
| CSM 4 cascatas + mapa global | CSM 4 cascatas (2048² default, 4096² em captura), sem mapa global na v1 | `render-raster::shadow` |
| PCSS 8/16 + 16 taps | PCSS simplificado: 8 taps de bloqueador + 8 taps espirais, rotação por ruído gerado | `render-raster` |
| Filtro bilateral separável | 1 passe bilateral 4×4 (não 2 passes) se o custo apertar | `render-raster` |
| SSAO GTAO 4×12 + espacial + upsample | GTAO 4 passos × 8 direções em half-res + bilateral 4×4 + upsample 2×2 | `render-raster` ou `render-post` |
| IBL do céu + `sunOcclusion` | LUT de céu da F0.10 como IBL; `sunOcclusion` = transmittance de nuvem a partir da LUT | `render-atmosphere` |
| GI/ReSTIR/path tracing | **não** na v1; ambiente = IBL + SSAO + “bent normal” barato (reconciliado com F0.16 em `docs/render/SCHEMAS.md §3.2`; C06) | — |
| NRD/DLSS/FSR | **não**; TAA próprio **somente na prévia**; **sem AA na v1** (FXAA é v2) | `render-post` |

### 6.2 v1.5 (SSGI + ReSTIR de luzes analíticas, ainda sem BVH)

| Enscape | Hestia v1.5 |
|---|---|
| `Gi.glsl` (SSW) | SSGI half-res: 16–32 passos de tela + hierarquia de profundidade, reusa o código do SSAO |
| `GiUpscale.glsl` | upscale bilateral conjunto (mesma matemática, pesos nossos) |
| `ReSTIR.rgen` (modo RESTIR) | ReSTIR para luzes pontuais/spot/area do nosso `SceneLight` (sem BVH: oclusão por shadow map ou depth) |
| `RestirLightsPrepare/Combine` | divisão pela BRDF + recombinação, como no original |
| TAA | já necessário na v1; aqui vira obrigatório |

### 6.3 v2 (`render-rt`, feature `rt`)

| Enscape | Hestia v2 |
|---|---|
| SWRT BVH2 + LDS stack | `render-rt::bvh` — BVH2 em storage buffer, travessia em compute WGSL, pilha por invocação |
| HWRT (`BvhHWRT`) | opcional atrás de feature; o `wgpu` estável não expõe RT pipeline → SWRT é o caminho default |
| Refit animado | refit por triângulo + subida de AABB, com orçamento por frame |
| RT sun shadows com cone | cone sampling uniforme em ângulo sólido + blue noise; `nCone` por preset |
| Denoise de sombra | nosso: variação total → bilateral H/V → composição por razão (equivalente funcional ao “Heitz”) |
| NRD REBLUR/RELAX | nosso denoiser temporal (SVGF/à-trous) — **não** linkar NRD |
| Path tracing + PSF | PT com N bounces para still 4K e GI de referência; cache por hash espacial |
| Lightmaps/maplets | atlas de lightmap para stills (opcional, F6+) com dilatação |
| DLSS/FSR | via SDK oficial do fornecedor (fora do `render-rt`) |

**Regra de dependência:** tudo de RT vive em `render-rt` (`ARQUITETURA-RUST.md:128`), que depende de
`render-core` + `render-raster`, nunca o contrário. `render-raster` precisa expor apenas
`GpuContext`, `GBufferView` e o `SceneBuffer` para o `render-rt` consumir.

---

## 7. Proposta de implementação original Rust/WGSL

### 7.1 Tipos e layout (nossos, não copiados)

```rust
// render-core::rt
pub struct BvhNode {          // 64 B, alinhado para cache line
    pub aabb: [[f32; 3]; 2],  // 2 filhos × min
    pub aabb_max: [[f32; 3]; 2],
    pub child: [u32; 2],      // índice do filho ou ~(tri_idx) para folha
    pub meta: u32,            // 4 bits tipo, 24 bits primitiva base, 4 bits flags
}
```

- Folha: `child[i] & 0x8000_0000 != 0` → triângulo `child[i] & 0x7fff_ffff`.
- Ordenação de travessia: `tNear` de cada filho; empilha o mais distante (mesma lógica do original, código nosso).
- Instancing: nó-raiz de BLAS guarda `mat4x3` (48 B) e um bit “root”; o traversal transforma o raio e restaura ao
  sair (marcador na pilha, como em `BvhCommonBvh2.glsl:261–266`, mas com structs nossos).

### 7.2 WGSL: travessia sem recursão

```wgsl
// render-rt/shaders/bvh_traverse.wgsl (esboço)
fn trace(ray_in: Ray, tmax: f32, mask: u32) -> Hit {
  var stack: array<u32, 48>;      // pilha por invocação (sem shared) — 48 × 4 B
  var sp = 0u;
  var node = 0u;
  var best = Hit{NONE, tmax, ...};
  loop {
    // teste dos 2 AABBs; ordena por tNear; empilha o outro
    // se folha: Möller–Trumbore; atualiza best
    if (sp == 0u) { break; }
    sp -= 1u; node = stack[sp];
  }
  return best;
}
```

- **Pilha em registrador/local array** (48 níveis) é suficiente para BVH2 de ~1 M triângulos; se estourar, cair
  para re-trace a partir da raiz com `tmin = best.t` (determinístico, sem perda).
- **Não** usar `shared` como o original: com 1 wave por workgroup, arrays locais compilam melhor em WGSL e evitam
  sincronização; medir no F1.
- `t_min` = `0.001` + offset por pixel (recomendação: `1e-4 + |p|·1e-6`), `t_max` = far plane.

### 7.3 CSM + PCSS (v1)

1. **Depth pass** por cascata: pipeline depth-only, `depth32float`, bias só no shader (slope + const, como §1.2);
   vegetação deformada no vertex shader; alpha-test com `discard` em 0.5.
2. **Fit de cascatas**: esfera da view frustum por cascata, `range` geométrico (proposta: `0.05·d_far` a `d_far`
   dividido em 4 com escala log/linear `λ = 0.75`), snap de texel para não tremer.
3. **PCSS**: 8 taps de bloqueador em disco (raio fixo de 2 texels), penumbra `contact · |Δz| / lightSize`, filtro
   8 taps espirais com rotação por `hash(pixel, frame)`; sem textura de blue noise pré-assada — gerar blue noise
   procedural (void-and-cluster em Rust, uma vez) ou usar ruído interleaved.
4. **Filtro espacial**: 1 passe bilateral `4×4` (half-res) + upsample por profundidade; se sobrar orçamento,
   2 passes separáveis com o raio derivado de `2/(0.25·|z|)` como o original (§1.4).
5. **TAA** obrigatório para dissolver o dither de cascata.

### 7.4 RT sun shadows (v2)

```wgsl
fn sun_visibility(p: vec3f, n: vec3f, cone_cos_min: f32, n_samples: u32) -> f32 {
  let o = p + n * (0.0005 + length(p) * 2e-5);        // nosso epsilon
  var vis = 0.0;
  for (var i = 0u; i < n_samples; i++) {
    let u = sample_blue(p, i);
    let z = cone_cos_min + u.x * (1.0 - cone_cos_min); // uniforme em ângulo sólido
    let r = sqrt(max(0.0, 1.0 - z*z));
    let d = sun_basis * vec3f(r*cos(TAU*u.y), r*sin(TAU*u.y), z);
    vis += select(0.0, 1.0, !occluded(Ray(o, d), tmax));
  }
  return vis / f32(n_samples);
}
```

- `cone_cos_min = cos(maxConeDeg)`, com meia-abertura default de ~0,27° (diâmetro aparente do Sol ≈0,53°) e teto
  por preset (2°–6° para penumbra artística); `n_samples` 1/4/8/16 por preset.
- Oclusão usa **any-hit** (`rayQuery` equivalente em SWRT: primeiro hit encerra).
- Denoise próprio: TV estimate + bilateral H/V + composição por razão (§1.4), tudo em `render-rt`.
- Híbrido: `min(rt, csm)` como o original, mas só onde o CSM existe (dentro do range).

### 7.5 GI (v2)

- **ReSTIR de luzes** (primeiro, mais barato): reservatório de 4 `u32` (nosso: `lightId`, `wSum`, `M`, `seed`),
  RIS inicial com tabela de alias construída em CPU (nosso `LightTable`), 4 vizinhos espaciais, reprojeção
  temporal com validação de normal/plano, similaridade de material (`|Δr| ≤ 0.5·max`, `|Δluma(F0)| ≤ 0.25` —
  números observados, mas adotados como escolha nossa e documentados como tal).
- **GI difusa**: SSGI half-res (`16` passos, hierarquia de profundidade de 5 níveis) + denoiser temporal
  à-trous 3 iterações; fallback de céu pela LUT da F0.10.
- **GI especular**: SSR com espessura de fragmento por material (0.001–0.03 m, subsurface até 0.5 m), blend por
  roughness (corte 0.05 para espelho, como §2.1).
- **Path tracing**: só em still/captura (`render.still`), com `seed` fixo e acumulação progressiva; PSF opcional
  atrás de flag.

### 7.6 Denoise e upscale (v1/v2)

| Etapa | v1 | v2 |
|---|---|---|
| Sombra | bilateral 4×4 | TV + bilateral H/V + razão |
| GI | — | à-trous temporal (SVGF-like) 3–5 iterações |
| ReSTIR | — | temporal + espacial com “doisocclusion boost” (nossa implementação) |
| AA | TAA próprio (bbox 3×3, Catmull-Rom, feedback) | idem |
| Upscale | opcional bilinear/FXAA | DLSS/FSR via SDK oficial, máscara reativa própria |

**Nada de NRD**: linkar `libnrd` traria dependência binária de terceiro e o `NRDWrapper` do Enscape não é
reutilizável (é código dele). O denoiser é nosso, com parâmetros expostos no `RenderSettings`.

### 7.7 Determinismo e captura

- Still: `frameIndex = 0`, `seed` fixo, **sem** TAA/upscaler, exposição fixa — casa com
  `ARQUITETURA-RUST.md:328–329`.
- Para RT: amostras por pixel fixas (`spp` do preset), sequência determinística (Sobol/Halton nossa), sem blue noise
  dependente de textura.
- Vídeo: exposição travada, denoise temporal com histórico resetado no primeiro frame (o original faz isso com
  `…RecacheFrames`, `renderer.strings.txt:253767`/`:253778`).

### 7.8 Critérios de aceite que esta spec impõe

1. CSM 4 cascatas com PCSS e TAA, sem *acne* visível em 4K (teste de imagem com plano inclinado).
2. SSAO/GTAO sem halos em bordas de silhueta (teste com caixa sobre plano).
3. Nenhuma dependência de NRD/DLSS/FSR na v1 (feature `rt` desligada compila e roda).
4. `render-rt` só é linkado com `--features rt`; o build web continua compilando (§2.5 de `ARQUITETURA-RUST.md`).
5. Still determinístico: mesmo `seed` + mesmo GPU ⇒ mesma imagem.

---

## 8. Confiança e lacunas

| # | Afirmação | Nível | Como foi obtido |
|---|---|---|---|
| 1 | 4 cascatas + mapa global | **confirmado** | `SunLightConfig.glsl:3`, `SunLight.glsl:44/91` |
| 2 | PCSS com 8 gather4 / 16 taps e filtro 16/8/4 | **confirmado** | `SunShadow.glsl:51–131` |
| 3 | Filtro bilateral separável com pesos exatos | **confirmado** | `SunShadowFilter.glsl:37–123` |
| 4 | RT sun shadow com cone uniforme em ângulo sólido | **confirmado** | `RTSunLight.rgen:178` (dump `:13087`) |
| 5 | Híbrido = `min(RT, CSM)` | **confirmado** | `RTSunLight.rgen:250` |
| 6 | Três BVHs + máscaras 1/2/4/8 | **confirmado** | `BvhCommon_Interface.glsl:3–6`, cvars |
| 7 | SWRT = BVH2 com pilha LDS | **confirmado** | `BvhCommonBvh2.glsl:22–288` |
| 8 | Refit animado por triângulo | **confirmado** | `SwrtUpdateAnimatedGeometry.glsl:44–105` |
| 9 | ReSTIR com 4 modos, M ≤ 20·N, 4 amostras espaciais | **confirmado** | `ReSTIR_Interface.glsl:53–56`, `ReSTIRLib.glsl:56–64`, `ReSTIR.rgen:589–605` |
| 10 | NRD com viewZ/8 e SIGMA `x²` | **confirmado** | `NRDWrapper.glsl:13–61` |
| 11 | TAA com bbox 3×3, sigma 1, Catmull-Rom | **confirmado** | `TemporalAA.glsl:36–246` |
| 12 | Maplets com packing em `uint` e 3 formatos | **confirmado** | `Maplets.glsl:5–78`, `MapletFormat.glsl:2–6` |
| 13 | Valores default das CVars numéricas | **não encontrado** | strings trazem nome+descrição, não valor |
| 14 | Mapeamento `sys_spec` → números (resolução, raios, samples) | **inferido fraco** | só as frases “em `sys_spec 3`”, “`<= 2`” |
| 15 | Ordem exata dos passes por frame | **inferido** | nomes de recurso + bindings; sem decompilação |
| 16 | Custo em ms por passe/preset | **não medido** | análise estática |
| 17 | Semântica de dezenas de campos `EX_…` nos UBOs | **inferida por uso** | obfuscação `EX_` (F0.9 §4.3) |
| 18 | Parâmetros internos do NRD (radii, taps) | **não legível** | são `.spirv` compilados de terceiro |
| 19 | `SSAO` temporal (quando `r_ssaoFilterMode=2`) | **não localizado** | só há `SSAO`, `SsaoSpatial`, `SsaoUpsample` |
| 20 | Pipeline RT do Vulkan (SBT layout, hit groups) | **parcial** | grupos nomeados; ordem/índices vêm do C++ |

**Lacunas que valem uma task futura** (sem Ghidra): (a) confirmar `sys_spec`→parâmetros com
`r_profiler`/`r_graphNextFrame`; (b) medir ms/passe; (c) achar o passe temporal do SSAO; (d) extrair os
`Default*.glsl`/SBT para mapear índices de hit group.

---

## 9. O que NÃO copiar

1. **Nada de shader.** Nem `Gi.glsl`, `PathTrace.glsl`, `ReSTIR*.rgen`, `SunShadow*.glsl`, `Bvh*.glsl`, nem os
   `.spirv` do NRD. As equações acima estão reescritas como **comportamento**; os nomes de símbolo são hashes
   (`EX_…`) e não são reutilizáveis.
2. **Nada de binário de terceiro**: `nvngx_dlss.dll`, `ffx_*`, `.spirv` de REBLUR/RELAX/SIGMA. Se precisarmos de
   DLSS/FSR, a via é o SDK oficial (mesma regra de `INVENTARIO.md:577`).
3. **Nada da arquitetura de arquivos** (`_Interface.glsl`, `#pragma alreadyincluded`, `#line`) — é detalhe do build
   da Enscape, não design nosso.
4. **Nada de nomes internos** (`EX_…`, `SkyScreenRenderer`, `GiPass`) como se fossem nossos; a nossa API é a do
   `render-core`/`RenderSettings`.
5. **Nada de “copiar o preset”**: os números de `sys_spec` são desconhecidos; os nossos presets são definidos por
   orçamento medido no F1/F6, não por engenharia reversa de valores que não temos.
6. **Não redistribuir** `solid_full.bin`, os dumps decodificados de `/tmp/opencode/f13/` nem trechos de shader.
   O repositório guarda **este documento**.

---

## Anexo A — Como reproduzir a decodificação

```bash
# 1) extrair (usa o codec da F0.9: "CR" + byte+0x0A)
python3 /tmp/opencode/f13/extract.py Gi.glsl PathTrace.glsl ReSTIR.rgen RTSunLight.rgen \
  SunShadow.glsl SunShadowFilter.glsl ShadowMapShader.glsl BvhCommonBvh2.glsl BvhHWRT.glsl \
  GiCommon.glsl GiUpscale.glsl GiAttributes.glsl ReSTIRLib.glsl ReSTIR_Interface.glsl \
  NRDWrapper.glsl TemporalAA.glsl SSAO.glsl Maplets.glsl MapletFormat.glsl

# 2) recortar o arquivo principal (sem os includes expandidos)
python3 /tmp/opencode/f13/mainonly.py /tmp/opencode/f13/dec/Gi.glsl /tmp/opencode/f13/m/Gi.glsl

# 3) ver as linhas lógicas (#line N 0) para citar
python3 /tmp/opencode/f13/lines.py /tmp/opencode/f13/m/Gi.glsl | sed -n 100,140p
```

Os scripts ficam em `/tmp/opencode/f13/` (descartáveis, como em `SHADER-CODEC.md` §7). O repositório guarda só
este documento.

## Anexo B — Índice de arquivos lidos

`.glsl`: `Gi`, `GiCommon`, `GiIndirect`, `GiAttributes`, `GiUpscale`, `GiMaskedTracing(+Hit/Mode)`,
`GiInvalidate`, `GiOverlay`, `GiAlphaTracingHitShader`, `Gi{Mask,Procedural,CombinedTexProc}Intersector`,
`PathTrace`, `Pathtrace_Interface`, `PathTrace.inl`, `ReSTIR*` (`Common`, `Lib`, `Filtering`,
`LightIndexSampling`, `LightCommon.inl`, `_Interface`), `Restir{Presample,LightsPrepare,LightsCombine,BrdfDownsample}`,
`ReSTIRIntersectShapes.rint`, `BvhCommon`, `BvhCommonBvh2`, `BvhHWRT`, `BvhRayTraversal`,
`BvhAttributeAddressing`, `TriangleIntersection`, `SurfaceAreaEstimation`, `SwrtUpdate*`, `MeshletBBRayQueries*`,
`Default{ClosestHit,AnyHit,Miss}Shader`, `ShadowMapShader`, `Shadowmap_Interface`, `SunShadow`,
`SunShadowFilter`, `SunShadowTotalVariance`, `SunShadowMultiply(+Translucency)`, `RTSunLight.rgen`,
`RTSunLightLib`, `RTSunLight_Interface`, `RTShadowsAttributes`, `RTShadowsMaskedTracing(+Hit)`,
`RTShadowsMaskTextureIntersector`, `SSAO`, `SsaoSpatial`, `SsaoUpsample`, `NRDWrapper`,
`PrepareNvDenoiserInputs`, `PrepareUnbiasedReSTIRInputs`, `ReblurTransform`, `TemporalAA`,
`TemporalUpscaleCommon`, `FsrReactiveMask`, `SunLight`, `SunOcclusion`, `Maplets`, `MapletFormat`,
`LightmapAccess`.
`.spirv` (29, nomes apenas): `REBLUR_*` (11), `RELAX_*` (9), `SIGMA_Shadow_*` (5), `SIGMA_ShadowTranslucency_*` (4).
