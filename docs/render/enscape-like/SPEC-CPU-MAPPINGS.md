# SPEC-CPU-MAPPINGS — mapeamentos de CPU, posição solar e defaults (F0.17)

**Task:** F0.17 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Produto analisado:** Enscape 4.21.0.1088 (`Enscape.Settings.dll`, `Enscape.RendererApi.dll`, `Enscape.Renderer.dll`, shaders decodificados)
**Método:** leitura estática dos shaders já decodificados (`/tmp/opencode/f09/all/`), strings do renderer e **leitura direta de metadados/IL do `Enscape.Settings.dll`** com um leitor de CLI próprio (PE + `#~` + `#US` + IL). **Sem Ghidra.** Nenhum binário, dump ou shader de terceiros entrou no repositório; nenhum arquivo de produção foi alterado.

**Fontes e convenção de citação**

| Sigla | Arquivo | Raiz |
|---|---|---|
| `renderer.strings.txt:L` | strings do `Enscape.Renderer.dll` (registro de CVars em `:252695–253782`) | `/tmp/opencode/enscape/` |
| `settings-u16.txt:L` | dump UTF-16 do `Enscape.Settings.dll` (bloco JSON `VisualSettingsPresets`) | `/tmp/opencode/f09/` |
| `Settings.dll!Tipo.Método` | IL do `Enscape.Settings.dll` lido nesta task (sem linha; o método é a âncora) | `/tmp/opencode/f011/` |
| `RendererApi.dll!Tipo.Método` | IL do `Enscape.RendererApi.dll` lido nesta task | `/tmp/opencode/f011/` |
| `<shader>.glsl:L` | GLSL decodificado (`SHADER-CODEC.md`) | `/tmp/opencode/f09/all/` |
| `<doc>.md:L` | docs do próprio Hestia | `docs/render/` |

> **Confiabilidade:** **[C]** confirmado no binário/IL/texto · **[I]** inferido (justificado) · **[?]** não resolvido · **não encontrado** = a evidência não existe nos artefatos.

> **Por que o IL é decisivo.** O `Enscape.Settings.dll` não é ofuscado no nível de nomes de tipos/métodos. Cada controle do painel é uma classe (ex.: `FogHeight`, `BloomIntensity`) anotada com `[CVar("r_…")]`, e a conversão fica no *override* de `get_RendererValue()`. Isso fecha o fator numérico que o `SPEC-QUALIDADE-PRESETS.md` (F0.16) deixou como lacuna **G2** e corrige **G1** (rótulo do `RenderQuality = 2`).

---

## Resumo executivo

1. **O fator UI→CVar é 0,01 para todo controle "percentual"**: a classe-base `RendererPercentageConsoleSetting.get_RendererValue` faz `valor × 0,01` (`Settings.dll!RendererPercentageConsoleSetting.get_RendererValue`, IL: `ldc.r4 0.01; mul`). Isso vale para nuvens, névoa (densidade), sol, lua, sombra, bloom, lente, vinheta, aberração, saturação, ambiente, motion blur e os parâmetros artísticos. **[C]**
2. **Nem todo controle é percentual.** `FogHeight` (70), `CloudX/Y` (5 000), `ColorTemperature` (6 600), `SkyboxNormalizeBrightness` (2 000) e `LightViewMin/Max` (500/90 000) usam a classe **crua** `RendererConsoleSetting<T>` — o valor chega ao CVar **sem escala**. **[C]**
3. **Duas conversões são não lineares:** `StarsMoonPower → r_starBrightness = (UI/100)²` e `LightBrightness → r_lightBrightness = (UI/100)⁴` (`Math.Pow`, `Settings.dll!StarsMoonPower.get_RendererValue`, `LightBrightness.get_RendererValue`). **[C]**
4. **`GodraysDensity` é o `r_fog`** — o atributo `[CVar("r_fog")]` está na classe `GodraysDensity`; não é mais hipótese. Default = 10 % → `r_fog = 0,10`. **[C]** (fecha G6 da F0.16).
5. **`FogHeight` é cru e é a espessura da laje em metros**: vai direto a `r_fogHeight`; o UBO de névoa usa `.y = espessura [m]` (`FogUpsample.glsl:2249–2252`, `:2341`). Default 70 → **70 m**. **[C]** para a ausência de escala; **[I]** para "metros" (a unidade do UBO é metros).
6. **`RenderQuality` = {DRAFT 0, MEDIUM 1, HIGH 2, ULTRA 3}** (enum `Enscape.BasicTypes.RenderQuality`); o preset traz **2 = HIGH** e o `DefaultValue` da classe também é **2** (`Settings.dll!RenderQuality..cctor`: `ldc.i4.2`). O valor enviado ao CVar `sys_spec` é o **nome** do enum (`Enum.ToString`, `get_RendererValue`), não o inteiro. **[C]**
7. **O preset embutido é, em grande parte, o default de fábrica**: 42 dos 76 campos batem exatamente com as constantes dos construtores; **1 diverge** (`OutlineThickness = 0,12345` vs default `0`). Ou seja: não é "tudo default", mas também não é um preset arbitrário — é um documento de teste montado sobre os defaults. **[C]**
8. **Exposição do painel é multiplicador linear, não EV**: `ExposureBrightness 50 → CameraParams.Exposure = 0,5` (`Settings.dll!ExposureBrightness.UpdateParams`: `mul 0.01; CameraParams::set_Exposure`). O shader aplica `exposure` como fator linear na cor (`ToneMapping.glsl:1212`, `:1298`) e o auto-exposure grava `0,5/2^EV` (`AutoExposure.glsl:854`). **[C]** para a cadeia; **[I]** para a ponte `CameraParams.Exposure ↔ r_exposureBrightness`.
9. **O sol não é calculado no shader nem no `Settings.dll`.** O painel envia data/hora/fuso/lat/long/norte para a API nativa (`SetProjectLocation` + `SetDateAndTime`) ou altitude/azimute (`SetExplicitSun`). O algoritmo (SPA/NOAA/outro) **não é identificável** nas strings; fica para execução/Ghidra. **[C]** para a delegação; **não encontrado** para o algoritmo.
10. **Convenção de eixos do céu é Z-up**: o shader converte direção em UV com `atan(dir.y, dir.x)`/`asin(dir.z)` (`SkyAtmosphere.glsl:2288–2290`), e o vento é serializado como vetor `(cos θ, 0, sin θ)` (`Settings.dll!WindDirectionAngle.get_RendererValue`). **[C]**
11. **`sys_spec` é um tier 0…3** e as descrições de CVars mostram o que ele desliga: passos de névoa automáticos, LOD de cluster, albedo/fresnel em GI/ReSTIR/sombras coloridas, sombras coloridas SWRT em `sys_spec 3` e capturas. **Não existe tabela preset→CVars** em string. **[C]** para os efeitos; **[I]** para o mapa de tiers.
12. **O que falta para paridade numérica** é curto e localizado: (a) fator `r_fog`→`σ₀` (1/m); (b) algoritmo solar e unidades de `Azimuth`/`NorthAngle`; (c) se `StarsMoonPower` também escreve `g_moonPower`; (d) eixo do FOV (H vs V). Ver §6.

---

## 1. UI% → UBO

### 1.1 Cadeia completa

```
campo do painel (SettingsData, float/int/bool/string)
   └─ classe do setting (ex.: FogHeight)  ──[CVar("r_fogHeight")]──► nome do CVar
        └─ get_RendererValue()  (transformação CPU: ×0,01 | cru | pow)
             └─ RendererSettings.Set(RendererVariable, string)
                  └─ CVarRegistry (renderer)  ──► uniform/UBO do passe
```

Evidência: `RendererSettings.Set` chama `ValueToString(setting.RendererValue)` e grava no dicionário (`Settings.dll!RendererSettings.Set`); `RendererConsoleSetting<T>.get_RendererVariable` devolve o backing field preenchido por reflexão do atributo `CVarAttribute<T>` no construtor (`Settings.dll!RendererConsoleSetting<T>..ctor`: `Object::GetType; CVarAttribute<T>::get_Setting`). **[C]**

### 1.2 Tabela mestra (atmosfera, nuvens, névoa, luz, pós, lente)

Valores da coluna "preset" são do documento de exemplo `settings-u16.txt:299–531`. "Enviado" é o que o CVar recebe, calculado pela transformação.

| Grupo | Campo UI | Preset | CVar | Transformação | Enviado | Conf. |
|---|---|---|---:|---|---|---|
| Pós | `TonemapHighlights` | 0 | `r_tonemapHighlights` | ×0,01 | 0,0 | **[C]** |
| Pós | `TonemapShadows` | 0 | `r_tonemapShadows` | ×0,01 | 0,0 | **[C]** |
| Pós | `Saturation` | 100 | `r_postSaturation` | ×0,01 | 1,0 | **[C]** |
| Pós | `ColorTemperature` | 6 600 | `r_postColorTemperature` | cru (K) | 6 600 | **[C]** |
| Pós | `AmbientAmount` | 50 | `r_giAmbientAmount` | ×0,01 | 0,5 | **[C]** |
| Pós | `MotionBlur` | 50 | `r_motionblur` | ×0,01 | 0,5 | **[C]** |
| Lente | `LensflareIntensity` | 50 | `r_lensFlare` | ×0,01 | 0,5 | **[C]** |
| Lente | `BloomIntensity` | 15 | `r_bloomIntensity` | ×0,01 | **0,15** | **[C]** |
| Lente | `VignetteIntensity` | 30 | `r_vignette` | ×0,01 | 0,30 | **[C]** |
| Lente | `ChromaticAberration` | 25 | `r_chromaticAberration` | ×0,01 | 0,25 | **[C]** |
| Arte | `OutlineThickness` | **0,12345** | `r_outlines` | ×0,01 | 0,0012345 | **[C]** |
| Arte | `SurfaceDetail` | 50 | `am_surfaceDetail` | ×0,01 | 0,5 | **[C]** |
| Arte | `Jitter` / `ExtendedLines` / `ColorGradient` / `BleedingColor` | 0 | `am_*` | ×0,01 | 0,0 | **[C]** |
| Qualidade | `RenderQuality` | **2** | `sys_spec` | nome do enum | `"HIGH"` | **[C]** |
| Nuvens | `CloudDensity` | 50 | `r_cloudDensity` | ×0,01 | 0,5 | **[C]** |
| Nuvens | `CloudVariety` | 50 | `r_cloudVariety` | ×0,01 | 0,5 | **[C]** |
| Nuvens | `CloudCirrusAmount` | 50 | `r_cloudCirrusAmount` | ×0,01 | 0,5 | **[C]** |
| Nuvens | `CloudContrails` | 2 | `r_cloudContrails` | cru (int) | 2 | **[C]** |
| Nuvens | `CloudX` / `CloudY` | 5 000 | `r_cloudOffsetX` / `r_cloudOffsetZ` | cru (m) | 5 000 | **[C]** valor; **[I]** unidade (descrições trocadas: `Z` diz "Y axis", `:252922`) |
| Névoa | `GodraysDensity` | 10 | **`r_fog`** | ×0,01 | 0,10 | **[C]** |
| Névoa | `FogHeight` | 70 | `r_fogHeight` | **cru** | **70** | **[C]** |
| Sol | `SunPower` | 80 | `g_SunPower` | ×0,01 | 0,80 | **[C]** |
| Lua/estrelas | `StarsMoonPower` | 100 | `r_starBrightness` | **(UI/100)²** | 1,0 | **[C]** |
| Lua | `MoonSize` | 100 | `r_moonSize` | ×0,01 | 1,0 | **[C]** |
| Luz | `LightBrightness` | 100 | `r_lightBrightness` | **(UI/100)⁴** | 1,0 | **[C]** |
| Luz | `ShadowSharpness` | 50 | `r_sunShadowSharpness` | ×0,01 | 0,5 | **[C]** |
| Clima | `WindIntensity` | 25 | `g_windStrength` | **×0,1** | **2,5** | **[C]** |
| Clima | `WindDirectionAngle` | 0 | `g_windDirection` | graus→rad; string `"(cos θ, 0, sin θ)"` | `(1, 0, 0)` | **[C]** |
| Skybox | `SkyboxNormalizeBrightness` | 2 000 | `r_skyboxBrightnessCorrection` | cru | 2 000 | **[C]** |
| Horizonte | `HorizonRotation` | 0 | `r_horizonPlateRotation` | **÷360** | 0,0 | **[C]** |
| Horizonte | `HorizonSource` | `"forest"` | `r_skyBoxFromFile` | `"[Skybox]"`→`"1"`, resto→`"0"` | `"0"` | **[C]** |
| Rest | `RestMode` | — | `r_restmode` | `false`→`"1"`, `true`→`"2"` | — | **[C]** |

Evidência das transformações (IL, todas **[C]**):
`RendererPercentageConsoleSetting.get_RendererValue` (`×0,01`); `StarsMoonPower.get_RendererValue` (`×0,01; Math::Pow(x,2)`); `LightBrightness.get_RendererValue` (`×0,01; Math::Pow(x,4)`); `WindIntensity.get_RendererValue` (`×0,1`); `WindDirectionAngle.get_RendererValue` (`DegreeToRadian; Math::Cos; ", 0, "; Math::Sin`); `HorizonRotation.get_RendererValue` (`÷360`); `HorizonSource.get_RendererValue`; `RestMode.get_RendererValue`.
Nomes de CVar: `r_fog` `renderer.strings.txt:252869`, `r_fogHeight` `:252867`, `r_cloudDensity` `:252941`, `r_cloudVariety` `:252939`, `r_cloudCirrusAmount` `:252929`, `r_cloudContrails` `:252925`, `r_cloudOffsetX/Z` `:252931`/`:252921`, `g_SunPower` `:252626`, `r_starBrightness` `:252923`, `r_moonSize` `:252977`, `r_lightBrightness` `:253587`, `g_windStrength` `:252599`, `g_windDirection` `:252605`, `r_sunShadowSharpness` `:253639`, `r_bloomIntensity` `:252807`, `r_lensFlare` `:252975`, `r_vignette` `:252981`, `r_chromaticAberration` `:252999`, `r_postSaturation` `:253090`, `r_postColorTemperature` `:253102`, `r_giAmbientAmount` `:253233`, `r_skyboxBrightnessCorrection` `:253140`, `r_horizonPlateRotation` `:253539`, `sys_spec` `:254134`.

### 1.3 Controles de câmera (não são CVar; vão em `CameraParams`)

Estes não têm atributo `[CVar]`; o valor é escrito em `CameraParams` no `UpdateParams`.

| Campo | Preset | Destino | Transformação | Enviado | Conf. |
|---|---|---:|---|---|---|
| `AutoExposure` | `true` | `CameraParams.AutoExposure` | bool | `true` | **[C]** |
| `ExposureBrightness` | 50 | `CameraParams.Exposure` | ×0,01 | **0,50** | **[C]** |
| `DofStrength` | 0 | `CameraParams.DofAmount` | ×0,01 | 0,0 | **[C]** |
| `DofAutoFocus` | `true` | `CameraParams.DofAutoFocus` | bool | `true` | **[C]** |
| `DofFocalPoint` | 2 | `CameraParams.DofDistance` | cru (m) | 2,0 | **[C]** valor; **[I]** unidade (descrição `r_dofFocal` diz "meters", `renderer.strings.txt:252814`) |
| `FieldOfView` | 90 | `CameraParams.SetFov` | `v/180·π` (rad) | 1,5708 rad | **[C]** |
| `ProjectionMode` | 0 | `CameraParams.ProjectionType` | `valor==2 ? 0 : 1` | 1 | **[C]** |

Evidência: `Settings.dll!ExposureBrightness.UpdateParams`, `DofStrength.UpdateParams`, `DofFocalPoint.UpdateParams`, `FieldOfView.UpdateParams`/`get_Radians`, `ProjectionMode.UpdateParams`.
Nota: `ProjectionMode` usa um enum `ProjectionModes` cujo valor **2** vira `0` (provável "ortográfica"); os demais viram `1`. Os inteiros do enum **não foram extraídos** (só o teste de igualdade a 2) → **[?]** para o rótulo.

### 1.4 O que o shader realmente consome

| Grandeza | UBO/campo | Unidade/uso | Evidência |
|---|---|---|---|
| Névoa — espessura | `FogUpsampleParams.fog.y` | **metros**; laje `[base, base+espessura]` | `FogUpsample.glsl:2249–2252`, `:2341`; `Fog.glsl:9910–9911` |
| Névoa — densidade | `FogUpsampleParams.fog.x` | `σ₀` em 1/m na fórmula `σ(h)=σ₀·exp(−k(h−base))` | `FogUpsample.glsl:2359–2366` |
| Névoa — decaimento | `fog.w = 1/H` | 1/m | `FogUpsample.glsl:2342`, `:2366` |
| Nuvens — base/espessura | `CloudParams` | metros; teto duro 20 000 m | `SkyAtmosphere.glsl:2633–2643` (ver `SPEC-ATMOSFERA-V2.md:401`) |
| Nuvens — contrails | `NUM_PLANES` | contagem; default do shader **8** | `SkyAtmosphere.glsl:2331–2333` |
| Sol — direção | `params.SunDir` (vec3) | unitário, **Z-up** | `SkyAtmosphere.glsl:2288–2290`, `:2619` |
| Sol — disco | `smoothstep` fixo | ~0,52° de raio; intensidade `1e5·T²` | `SkyAtmosphere.glsl:2746–2748` |
| Exposição | `ExposureTexture.x` | **multiplicador linear** | `ToneMapping.glsl:1212`, `:1298` |
| Auto-exposição | `LinearExposureTex` | `0,5/2^EV` | `AutoExposure.glsl:854` |
| Bloom | `params.<vec3>` | mistura `cor·(1−w)+bloom` | `ToneMapping.glsl:1291` |
| Vinheta | `params.<vec4>` | `vignette(uv, inner, outer)` | `ToneMapping.glsl:1299–1301` |

**Lacuna de escala entre CVar e UBO.** O CVar `r_fog` é adimensional (0…1) e o UBO espera `σ₀` em 1/m; **o fator CPU entre os dois não está no shader nem no `Settings.dll`**. Não inventar: usar `r_fog = 0,10` como *entrada* e calibrar o fator por comparação visual/medida (§6, G3). O mesmo vale para `r_cloudDensity` (0…1) vs. cobertura interna do shader.

### 1.5 Conversões confirmadas × inferidas (resumo)

- **Confirmadas [C]:** todo ×0,01; cru para `FogHeight`, `CloudX/Y`, `ColorTemperature`, `SkyboxNormalizeBrightness`, `LightViewMin/Max`, `CloudContrails`; ×0,1 para vento; ÷360 para horizonte; `(UI/100)²` e `(UI/100)⁴`; FOV em radianos; exposição ×0,01.
- **Inferidas [I]:** metros para `FogHeight`, `CloudX/Y`, `DofFocalPoint`; K para `ColorTemperature`; multiplicador linear para exposição; azimute/norte em graus.
- **Não encontrado:** fator `r_fog`→`σ₀`; fator `r_exposureBrightness`↔`CameraParams.Exposure`; se `StarsMoonPower` também escreve `g_moonPower`.

---

## 2. Posição solar

### 2.1 Modelo de dados (`Settings.dll`)

`SunPositionData` é uma união polimórfica com dois subtipos (`settings-u16.txt:127–135`, `:192–198`):

| Tipo | Campos | Como chega ao renderer |
|---|---|---|
| `ExplicitSunPosition` | `Altitude`, `Azimuth` | `IEnscapeSunAndLocationApi.SetExplicitSun(ProjectLocation, ExplicitSunPosition)` |
| `PlaceAndTimeSunPosition` | `Longitude`, `Latitude`, `NorthAngle`, `LocalTime` (ISO-8601 com offset) | `SetDateAndTime(LocalTime)` + `SetProjectLocation(lat, long, north, tz)` |

Evidência: `Settings.dll!ViewSettingsManager.ApplySunPosition` (IL): para `ExplicitSunPositionData` monta `ProjectLocation`+`ExplicitSunPosition` e chama `SetExplicitSun`; para `PlaceAndTimeSunPositionData` chama `SetDateAndTime(DateTimeOffset.DateTime)` e `SetProjectLocation` com `Latitude`, `Longitude`, `NorthAngle` e `TimeZone = DateTimeOffset.Offset.TotalHours`. **[C]**

Consequências diretas:
- **Fuso é em horas decimais** (de `TimeSpan.TotalHours`), não nome IANA. **[C]**
- `LocalTime` é um instante com offset; o offset é a fonte do fuso. **[C]**
- Latitude/longitude são repassadas sem conversão; os valores do exemplo (13,417 / 52,533) são Berlim em graus. **[C]** valor; **[I]** unidade.
- `NorthAngle` é repassado sem conversão; 0 no exemplo. Unidade (graus vs rad) **não confirmada** → **[?]**. A UI do Hestia deve tratar como graus (coerente com `trueNorthOffset −180…180°`, `UI.md:434`).

### 2.2 Onde o algoritmo solar roda

O `Settings.dll` **não** calcula o sol: apenas empacota parâmetros e chama a API nativa. O `Enscape.RendererApi.dll` expõe `Enscape_SetDate`, `Enscape_SetTimeZone`, `Enscape_SetNorthAngleOffset`, `Enscape_SetFullDate`, `Enscape_GetSunPosition` (exportações nativas referenciadas em `renderer.strings.txt:259223`, `:259331`). O cálculo em si está no binário nativo do renderer.

**Algoritmo (SPA/NOAA/Meeus/outro): não encontrado.** Não há string `NREL`, `SPA`, `Reda`, `Meeus`, `declination`, `equation of time` no pool do renderer (`grep` em `renderer.strings.txt`). O `Enscape.RendererApi.dll` tem `ExplicitSunPosition.ToSunVector`, mas não implementa posição solar por data. **[C]** ausência; resolver por Ghidra/execução (§6, G1).

### 2.3 Altitude/azimute → vetor (`ToSunVector`)

O IL de `RendererApi.dll!ExplicitSunPosition.ToSunVector` mostra o padrão:

```
altRad = conversão(Altitude)                 // chamada de conversão (graus→rad [I])
azRad  = conversão(2π − Azimuth − arg1)      // arg1 = offset de norte/rotação
dir    = (cos(altRad)·cos(azRad), cos(altRad)·sin(azRad), sin(altRad))  [I]
```

Evidência: `RendererApi.dll!ExplicitSunPosition.ToSunVector`, IL: `get_Altitude; conv.r4; call <conversão>` e `ldc.r8 6.283185307179586; get_Azimuth; sub; ldarg.1; sub; conv.r4; call <conversão>` seguido de seno/cosseno. **[C]** para a estrutura `2π − azimute − offset`; **[I]** para a ordem exata dos eixos e para "graus→rad" (a função de conversão não foi resolvida por nome).
Leitura: **azimute cresce no sentido horário a partir do norte** (por isso `2π − azimute`), o que casa com a convenção Z-up do céu (§2.4).

### 2.4 Convenção de eixos

- O céu converte direção em UV com `atan(dir.y, dir.x)` e `asin(dir.z)` → **Z é o eixo vertical**. **[C]** (`SkyAtmosphere.glsl:2288–2290`)
- O vento é enviado como `(cos θ, 0, sin θ)` → plano horizontal XZ. **[C]** (`Settings.dll!WindDirectionAngle.get_RendererValue`, literal `", 0, "`)
- O contrato do Hestia já proíbe "Y para cima" (`CONTRATO-CENA.md:93`), então a conversão de Z-up (Enscape) para o eixo do Hestia fica no importador/UBO. **Não copiar a base Z-up para a API pública.**

### 2.5 Override por vetor e CVars `g_*`

O registro de CVars expõe o caminho de override e o caminho por data:

| CVar | Descrição (verbatim) | Linha |
|---|---|---|
| `g_sunVec` | "Set sun vector explicitly" | nome `:252572`, desc `:252573` |
| `g_hour` | "Set the current hour. Hour can over- and underflow into adjacent days." | `:252580`/`:252581` |
| `g_year` / `g_month` / `g_day` | nomes; sem descrição própria | `:252579` / `:252570` / `:252569` |
| `g_longitude` / `g_latitude` | nomes | `:252567` / `:252568` |
| `g_timezone` | "timezone" | `:252628` |
| `g_trueNorthRotationOffset` | "The deviation between the cartesian north axis and the actual north direction" | nome `:252630`, desc `:252623` |
| `g_sunPower` | "The sun intensity" (descrição em `:252571`) | `:252626` |
| `g_moonPower` | "The moon intensity. 1 equals the physical brightness." | `:252624`/`:252625` |

**Precedência.** Quando `g_sunVec` é definido, ele substitui o vetor calculado por data/lugar; os `g_year…g_hour` continuam existindo para o relógio do céu (estrelas/lua) e para o cache. **[I]** — a precedência é a leitura natural de "Set sun vector explicitly", não há literal de prioridade.

### 2.6 Recomendação para o Hestia

1. Implementar **NOAA Solar Position Algorithm** (ou SPA) como padrão, com entradas `date`, `time_of_day`, `time_zone_hours`, `latitude_deg`, `longitude_deg`, `true_north_deg`.
2. Saída única: `sun_dir` unitário no eixo do mundo do Hestia + `sun_altitude_deg`/`sun_azimuth_deg` para a UI.
3. Modo explícito `Explicit { altitude_deg, azimuth_deg }` que pula o cálculo.
4. **Calibrar** contra o Enscape em 3 datas (solstícios + equinócio), 3 latitudes e 4 horas; comparar `EnscapeAPI_GetSunPosition`. Sem isso, o algoritmo é "plausível", não "paridade". Ver §6.

---

## 3. Presets e `sys_spec`

### 3.1 Enum de qualidade

`Enscape.BasicTypes.RenderQuality` (valores extraídos da tabela `Constant` do `Settings.dll`):

| Nome | Valor |
|---|---:|
| `DRAFT` | 0 |
| `MEDIUM` | 1 |
| `HIGH` | 2 |
| `ULTRA` | 3 |

**[C]**. O painel tem exatamente estes 4 botões (`renderer.strings.txt:247604–247607`, já citado em `SPEC-QUALIDADE-PRESETS.md:42`).
`RenderQuality.get_RendererValue` devolve `Enum.ToString()` → o CVar `sys_spec` recebe `"DRAFT"|"MEDIUM"|"HIGH"|"ULTRA"`. **[C]**
O valor do exemplo, **2**, é **HIGH** — corrige a leitura "2 = medium" de `SPEC-ATMOSFERA-V2-COMPLEMENTO.md:420` e fecha **G1** de `SPEC-QUALIDADE-PRESETS.md`. **[C]**

### 3.2 Default

`RenderQuality..cctor` grava `2` no campo estático `DefaultValue`, e o construtor o usa (`Settings.dll!RenderQuality..cctor`: `ldc.i4.2; stsfld`; `.ctor`: `ldsfld; call RendererConsoleSetting<RenderQuality>::.ctor`). Default de fábrica = **HIGH**. **[C]**
`ArtisticOutlines..cctor` idem = `2` (NORMAL). **[C]**

### 3.3 O que `sys_spec` liga/desliga

Não existe tabela preset→CVars. O que existe são **condicionais descritas no registro** (todas **[C]** no texto):

| Efeito | Condição | Evidência |
|---|---|---|
| Passos de raymarch da névoa | `-1` = automático "depending on the sys spec" | `renderer.strings.txt:252857–252858` |
| LOD de cluster por UV | `< 0.0` = "select via sys_spec" | `:253201` |
| ReSTIR ignora albedo e fresnel | `sys_spec <= 2` | `:253495`, `:253497` |
| GI ignora albedo/fresnel | `sys_spec == 2` | `:253503`, `:253505` |
| Sombras coloridas (sol) ignoram albedo/fresnel | `sys_spec 0` e `1` | `:253511`, `:253513` |
| Sombras coloridas SWRT | auto liga em `sys_spec 3` **e** capturas | `:253501` |
| Log de mudança em runtime | `sys_spec changed` | `:248470` |

Leitura: tier 0/1 = baixo, 2 = médio, 3 = alto, captura acima do 3. **[I]** (as descrições não dão uma tabela; a numeração é a única âncora).

### 3.4 O segundo piso: `QUALITY_MODE` (shader)

Independente de `sys_spec`, o *permutation* `QUALITY_MODE` ∈ {0 DEFAULT, 1 HQ, 2 HQ_CAPTURING} muda taps de sombra, iterações de GI etc. Resumo (detalhe em `SPEC-QUALIDADE-PRESETS.md:76–88`): PCSS 4 vs 8 taps (`SunShadow.glsl:884–897`), GI 32/64 vs 128 interseções (`Gi.glsl:5788–5809`), rejeição aleatória só em DEFAULT (`Gi.glsl:6150–6155`), PathTrace 8 iterações em captura (`PathTrace.glsl:13041–13046`). **[C]**
`sys_spec` e `QUALITY_MODE` **não são a mesma coisa**: o primeiro é CVar de hardware/qualidade; o segundo é compilação de shader. **[I]**

### 3.5 O que **não** é controlado por preset

- Passos de nuvem são escolha de permutação (`SKY_SCREEN` 120/14, `SKY_CUBEMAP` 80/5, `REFERENCE` 220/100 — `SkyAtmosphere.glsl:1465–1479`), não de `sys_spec`. **[C]**
- `r_gi`, `r_restir`, `r_rtSunShadows`, `r_hwrt` são CVars de runtime; **não** estão no painel (`renderer.strings.txt:253179`, `:253552`, `:253482`). **[C]** ausência.
- `r_forceQualityMode` só é usado pelo protocolo de benchmark (`BENCHMARK.md:122`, `:148`). **[C]** (ver F0.16 §1.1).

### 3.6 Tabela de presets do Hestia

A tabela canônica de v1 (passos de nuvem, taps de sombra, GI, névoa, texturas, AA, orçamento) está em `SPEC-QUALIDADE-PRESETS.md:416–442`. **Este documento não a duplica**; a única correção é o rótulo: `RenderQuality 2 = HIGH`.

---

## 4. Defaults

### 4.1 Fábrica × preset de exemplo

| Item | Natureza | Evidência |
|---|---|---|
| Constantes nos construtores de cada classe de setting | **default de fábrica** (cada classe chama o base com o valor) | `Settings.dll!FogHeight..ctor` (`ldc.r4 70`), `BloomIntensity..ctor` (`15`), `SunPower..ctor` (`80`), etc. |
| Campos estáticos `DefaultValue` (`..cctor`) | **default de fábrica** de enums | `RenderQuality..cctor` = 2; `ArtisticOutlines..cctor` = 2 |
| Bloco `VisualSettingsPresets` | **documento de exemplo/teste**, majoritariamente igual aos defaults | `settings-u16.txt:299–531` |

Comparação automática campo a campo (76 campos): **42 batem exatamente** com a constante do construtor, **1 diverge** e **33 não têm constante simples** (bool/enum/string inicializados por outro caminho). O divergente é `OutlineThickness = 0,12345` contra default `0` (`settings-u16.txt:303–305`; `Settings.dll!OutlineThickness..ctor`: `ldc.r4 0.0`). **[C]**
Conclusão: o preset embutido é um **fixture montado sobre os defaults** — serve para ler escalas, mas **não** é uma configuração de fábrica nem um "look" recomendado.

### 4.2 Defaults confirmados (subconjunto atmosfera/pós/câmera)

| Campo | Default UI | Valor efetivo | Evidência |
|---|---:|---|---|
| `AutoExposure` | `true` | `true` | `Settings.dll!AutoExposure..ctor` (`ldc.i4.1`) |
| `ExposureBrightness` | 50 | `0,50` | `.ctor` (`ldc.r4 50`), `UpdateParams` (×0,01) |
| `FieldOfView` | 90 | 1,5708 rad | `.ctor` (`90`), `get_Radians` |
| `DofStrength` | 0 | 0 | `.ctor` (`0`) |
| `DofAutoFocus` | `true` | `true` | `.ctor` (`ldc.i4.1`) |
| `DofFocalPoint` | 2 | 2 m | `.ctor` (`2`) |
| `ProjectionMode` | 0 | — | `.ctor` (`0`) |
| `Saturation` | 100 | 1,0 | `.ctor` (`100`), ×0,01 |
| `ColorTemperature` | 6 600 | 6 600 K | `.ctor` (`6600`) |
| `AmbientAmount` | 50 | 0,5 | `.ctor` (`50`), ×0,01 |
| `MotionBlur` | 50 | 0,5 | `.ctor` (`50`), ×0,01 |
| `LensflareIntensity` | 50 | 0,5 | `.ctor` (`50`), ×0,01 |
| `BloomIntensity` | 15 | 0,15 | `.ctor` (`15`), ×0,01 |
| `VignetteIntensity` | 30 | 0,30 | `.ctor` (`30`), ×0,01 |
| `ChromaticAberration` | 25 | 0,25 | `.ctor` (`25`), ×0,01 |
| `TonemapHighlights` / `Shadows` | 0 / 0 | 0 / 0 | `.ctor` (`0`) |
| `GodraysDensity` → `r_fog` | 10 | 0,10 | `.ctor` (`10`), ×0,01 |
| `FogHeight` | 70 | 70 (m) | `.ctor` (`70`), sem escala |
| `CloudDensity` | 50 | 0,5 | `.ctor` (`50`), ×0,01 |
| `CloudVariety` | 50 | 0,5 | `.ctor` (`50`), ×0,01 |
| `CloudCirrusAmount` | 50 | 0,5 | `.ctor` (`50`), ×0,01 |
| `CloudX` / `CloudY` | 5 000 | 5 000 | `.ctor` (`5000`) |
| `SunPower` | 80 | 0,8 | `.ctor` (`80`), ×0,01 |
| `StarsMoonPower` | 100 | 1,0 | `.ctor` (`100`), `(v/100)²` |
| `MoonSize` | 100 | 1,0 | `.ctor` (`100`), ×0,01 |
| `LightBrightness` | 100 | 1,0 | `.ctor` (`100`), `(v/100)⁴` |
| `ShadowSharpness` | 50 | 0,5 | `.ctor` (`50`), ×0,01 |
| `WindIntensity` | 25 | 2,5 | `.ctor` (`25`), ×0,1 |
| `WindDirectionAngle` | 0 | `(1,0,0)` | `.ctor` (`0`) |
| `SkyboxNormalizeBrightness` | 2 000 | 2 000 | `.ctor` (`2000`) |
| `HorizonRotation` | 0 | 0 | `.ctor` (`0`) |
| `RenderQuality` | **2 = HIGH** | `"HIGH"` | `..cctor` (`2`), `get_RendererValue` |

### 4.3 Defaults deriváveis de outros lugares (não do painel)

| Default | Valor | Onde |
|---|---|---|
| `sys_gpu` | `7 = AUTO_DETECT` | `renderer.strings.txt:254133` |
| `r_baseTextureBaseResolutionExponent` | `9 = 512 px` | `:253666` |
| `r_fogRaymarchStepCount` | `-1` = auto por `sys_spec` | `:252857` |
| `r_dlss` / `r_fsr` auto | `1` | `:253709`, `:253697` |
| `NUM_PLANES` (contrails) | 8 (shader) — sobreposto por `r_cloudContrails = 2` no preset | `SkyAtmosphere.glsl:2331–2333` |
| `g_moonPower` | valor default **não encontrado**; a descrição só define `1 = físico` | descrição `:252625`; ausência de `[CVar]` em `StarsMoonPower` |

### 4.4 Defaults que continuam **não encontrados**

- `SkyboxNormalizeBrightness` em unidades físicas (nits?) — a descrição só diz "average HDR cubemap brightness… 0 = no correction" (`:253141`).
- `ScreenshotResolution` (enum de 4 valores; o preset usa `3`).
- Unidade de `Azimuth`/`NorthAngle`.
- Fator `r_fog`→`σ₀` e `r_exposureBrightness`↔`CameraParams.Exposure`.

---

## 5. Mapa Hestia

### 5.1 Onde os campos vivem

O Hestia ainda **não tem** um `RenderSettings` implementado (grep em `crates/`, `packages/`, `desktop/` não encontra o tipo). A proposta abaixo materializa o contrato de `CONTRATO-CENA.md:63` e os campos de `UI.md:426–470` e `:555–580`, em `Project.render`.

### 5.2 Estrutura proposta

```rust
/// Persistido em Project.render.settings (settingsRev + hash BLAKE3, CONTRATO-CENA.md:661)
pub struct RenderSettings {
    pub sun: SunSettings,
    pub atmosphere: AtmosphereSettings,
    pub exposure: ExposureSettings,
    pub post: PostSettings,
    pub quality: QualitySettings,
}

pub struct SunSettings {
    pub mode: SunMode,                  // PlaceAndTime | Explicit
    pub date: NaiveDate,                // default: hoje
    pub time_of_day_h: f32,             // 0..24, default 14.0
    pub time_zone_h: f32,               // -12..+14, default do sistema
    pub latitude_deg: f32,              // -90..90
    pub longitude_deg: f32,             // -180..180
    pub true_north_deg: f32,            // -180..180
    pub sun_intensity: f32,             // 0..2, 1 = físico (UI.md:469)
    pub moon_intensity: f32,            // 0..2, 1 = físico
    pub shadow_sharpness: f32,          // 0..1
}
pub enum SunMode { PlaceAndTime, Explicit { altitude_deg: f32, azimuth_deg: f32 } }

pub struct AtmosphereSettings {
    pub cloud_density: f32,             // 0..1
    pub cloud_variety: f32,             // 0..1
    pub cirrus_amount: f32,             // 0..1
    pub contrails: u8,                  // 0..8
    pub cloud_base_m: f32,              // 200..5000
    pub cloud_thickness_m: f32,         // 100..3000
    pub cloud_offset_x_m: f32,
    pub cloud_offset_z_m: f32,
    pub fog_density: f32,               // 0..1 (adimensional; calibração §6-G3)
    pub fog_height_m: f32,              // 1..500
    pub fog_steps: Option<u16>,         // None = auto
    pub wind_strength: f32,             // 0..1 (nosso; não copiar 0..10)
    pub wind_direction_deg: f32,        // 0..360
    pub horizon_rotation: f32,          // 0..1 = 2π
    pub skybox_brightness: f32,         // 0..2 (nosso)
}

pub struct ExposureSettings {
    pub auto: bool,                     // default true
    pub target: f32,                    // 0.05..0.95 (auto), default 0.18
    pub ev: f32,                        // -5..+5 (manual), default 0
    pub adaptation_speed: f32,          // 0.1..10 /s
}
pub struct PostSettings {
    pub bloom: f32,                     // 0..1
    pub lens_flare: f32,                // 0..1
    pub vignette: f32,                  // 0..1
    pub chromatic_aberration: f32,      // 0..1
    pub saturation: f32,                // 0..2
    pub color_temperature_k: f32,       // 2000..12000
    pub tonemap_highlights: f32,        // 0..1
    pub tonemap_shadows: f32,           // 0..1
}
pub struct QualitySettings {
    pub preset: QualityPreset,          // Draft | Medium | High | Ultra
    pub capture: CaptureQuality,        // separado; ver FLUXO.md:561
}
```

**Regra de ouro:** o Hestia guarda **valores físicos e adimensionais na sua própria convenção**, nunca o inteiro do Enscape. A ponte Enscape→Hestia é uma função de importação, não o formato persistido. **[I]** (decisão de arquitetura, não paridade).

### 5.3 Conversão Enscape → Hestia (importador)

| Enscape (painel) | Hestia | Conversão |
|---|---|---|
| `BloomIntensity` 0…100 | `post.bloom` 0…1 | `÷100` |
| `LensflareIntensity` 0…100 | `post.lens_flare` 0…1 | `÷100` |
| `VignetteIntensity` 0…100 | `post.vignette` 0…1 | `÷100` |
| `ChromaticAberration` 0…100 | `post.chromatic_aberration` 0…1 | `÷100` |
| `Saturation` 0…200 | `post.saturation` 0…2 | `÷100` |
| `ColorTemperature` | `post.color_temperature_k` | direto (K) |
| `CloudDensity` / `Variety` / `Cirrus` | `atmosphere.cloud_*` | `÷100` |
| `CloudContrails` | `atmosphere.contrails` | direto |
| `CloudX` / `CloudY` | `cloud_offset_*_m` | direto (m) |
| `FogHeight` | `fog_height_m` | direto (m) |
| `GodraysDensity` | `fog_density` | `÷100` (com calibração, §6-G3) |
| `SunPower` | `sun.sun_intensity` | `÷100` |
| `ShadowSharpness` | `sun.shadow_sharpness` | `÷100` |
| `WindIntensity` | `wind_strength` | `÷10` (Enscape 0…10 → Hestia 0…1) |
| `WindDirectionAngle` | `wind_direction_deg` | direto (graus) |
| `ExposureBrightness` | `exposure.target`/`ev` | **não converter**; usar a escala do Hestia (§5.4) |
| `RenderQuality` | `quality.preset` | nome do enum, não inteiro |

### 5.4 Exposição: por que não copiar o 0,5

O Enscape expõe **um** número (`CameraParams.Exposure = UI×0,01`, default 0,50) que o shader trata como **fator linear** (`ToneMapping.glsl:1298`) e cujo auto-exposure grava `0,5/2^EV` (`AutoExposure.glsl:854`). O Hestia separa **alvo** (auto, 0,18 de cinza médio) de **EV** (manual). Equacionar `0,5` com `0,18` seria erro de unidade. **[C]** para os fatos; **[I]** para a recomendação de manter dois campos.

### 5.5 Sol: contrato mínimo

1. `PlaceAndTime` → calcula `sun_dir` (NOAA/SPA) e publica também `altitude_deg`/`azimuth_deg` para a UI.
2. `Explicit` → usa altitude/azimute diretos (sem cálculo).
3. Um override de sessão `sun_dir_override` equivale ao `g_sunVec` (não persistir como setting de projeto).
4. **Nunca** expor `g_hour`/`g_latitude` etc.; são CVars de terceiros. A UI fala `timeOfDay`, `latitude`, `longitude`, `trueNorthOffset` (`UI.md:429–434`).
5. O backend converte entre a base do projeto e a base do UBO uma única vez, no upload (o contrato proíbe Y-up, `CONTRATO-CENA.md:93`).

### 5.6 Presets no Hestia

- Um preset é um **conjunto parcial** de campos + um passo único de desfazer (`UI.md:420`).
- O tier de qualidade **não** deve reutilizar o inteiro do Enscape; use o enum próprio (`Draft/Medium/High/Ultra`) e a tabela de `SPEC-QUALIDADE-PRESETS.md:416–442`.
- Não herdar `sys_spec` como campo público: é detalhe de backend (ver §7).

---

## 6. Confiança e lacunas

| ID | Lacuna | Impacto | Por que não fechou | Como fechar |
|---|---|---|---|---|
| **G1** | Algoritmo solar (SPA/NOAA/outro) e constantes | alto (sombras e céu em data histórica) | está no binário nativo; strings não nomeiam biblioteca | Ghidra na rotina de `SetProjectLocation`/`GetSunPosition`, ou medição com 3 datas × 3 latitudes |
| **G2** | Unidades de `Azimuth`, `Altitude` e `NorthAngle` | alto (sol 90° errado) | `ToSunVector` chama conversões sem nome resolvido; sem doc local | executar `SetExplicitSun(alt=0, az=0/90/180)` e ler `GetSunPosition` |
| **G3** | Fator `r_fog` (0…1) → `σ₀` (1/m) | alto (densidade visual) | ponte CPU→UBO é código nativo | Ghidra no upload de `FogUpsampleParams` ou ajuste por comparação |
| **G4** | `StarsMoonPower` também escreve `g_moonPower`? | médio (brilho da lua) | o atributo só cobre `r_starBrightness`; `get_RendererSettings` extra não foi interpretado | IL do `GetRendererSettings` completo ou teste com lua visível |
| **G5** | Eixo do FOV (horizontal vs vertical) | médio (enquadramento) | `CameraParams.SetFov` recebe radianos, mas o tipo (`FovType`) é opaco | executar com FOV conhecido e medir o frustum |
| **G6** | `r_exposureBrightness` ↔ `CameraParams.Exposure` | médio | o caminho do painel vai para `CameraParams`; não há literal ligando ao CVar | Ghidra/`r_dumpValues` no renderer |
| **G7** | Valores default de 33 campos (bool/enum/string) | baixo | inicialização por outro caminho (não `ldc` no ctor) | ler o container que instancia os settings, ou `r_dumpValues` |
| **G8** | Unidade de `SkyboxNormalizeBrightness` | baixo | descrição sem unidade | comparar HDRI de brilho conhecido |
| **G9** | `ProjectionModes` (valor 2) | baixo | enum não extraído | tabela `Constant` do enum |
| **G10** | Validação visual de qualquer conversão | **alto** | Enscape não roda neste ambiente (`BENCHMARK.md:477`) | protocolo de `BENCHMARK.md:§2` em Windows |

**Nível geral:** §1 = **[C]** para escalas e nomes (IL), **[I]** para unidades; §2 = **[C]** para o contrato, **não encontrado** para o algoritmo; §3 = **[C]**; §4 = **[C]** para os 42+ defaults listados; §5 = proposta.

---

## 7. O que NÃO copiar

1. **Nada de binário, dump ou shader do Enscape** — `Enscape.Settings.dll`, `settings-u16.txt` e os `.glsl` ficam em `/tmp` e não entram no repo (`INVENTARIO.md:571–587`).
2. **Não expor `sys_spec`, `g_*`, `r_*` como API pública.** São detalhes do produto de terceiros; o Hestia tem nomes próprios (`CONTRATO-CENA.md:63`, `UI.md:426–470`).
3. **Não copiar a escala não linear** `(v/100)²`/`(v/100)⁴` de estrelas/luzes. São curvas de UX do Enscape; no Hestia `sun_intensity`/`moon_intensity` já são 0…2 com 1 = físico (`UI.md:469–470`).
4. **Não copiar o `0,5` de exposição como "cinza médio".** O `0,18` do Hestia é alvo de auto-exposição; o `0,5` do Enscape é fator linear (§5.4).
5. **Não copiar o vento 0…10** (`g_windStrength = UI×0,1`). O Hestia usa 0…1 (`UI.md:439`); converter na importação, não no formato.
6. **Não copiar a convenção Z-up** para a API. Converter no upload (§2.4).
7. **Não tratar o preset de exemplo como default de fábrica.** 42 campos coincidem, mas `OutlineThickness = 0,12345` prova que é fixture (§4.1).
8. **Não inventar** número para as lacunas G1–G9: ficam abertas até medição/IL.

---

## Anexo A — Como as conversões foram extraídas (reprodutível)

1. `strings -n 4 Enscape.Settings.dll` → nomes de tipos/métodos e CVars.
2. Leitor de CLI em Python (`/tmp/opencode/f017/dnread.py`): PE → CLI header → metadados `#~` (tabelas 0–44), `#Strings`, `#US`, `#Blob`; decodificador de IL (opcodes de 1 e 2 bytes, `ldc.r4/r8/i4`, `ldstr`).
3. Resolução de tokens: `MethodDef`/`MemberRef`/`TypeRef`/`TypeDef`/`TypeSpec` (assinaturas `GENERICINST`), e `CustomAttribute` (`CVarAttribute<T>` → string do CVar).
4. Extração de defaults: constantes `ldc.*` no `.ctor`/`.cctor` de cada classe de setting; enum via tabela `Constant`.
5. Comparação com o preset: JSON de `settings-u16.txt:169–651` contra as constantes (42 match / 1 mismatch / 33 sem constante).

Nenhum passo usou Ghidra ou executou o Enscape. O que depende de execução está marcado em §6.
