# SPEC-ATMOSFERA-V2 — atmosfera estilo Enscape a partir dos shaders reais

> **STATUS: NORMATIVO para atmosfera (C01).** Em conflito com `SPEC-ATMOSFERA.md` (F0.3), **este documento vence**;
> em conflito com `SPEC-ATMOSFERA-V2-COMPLEMENTO.md`, **o Complemento vence**. Para a **forma dos settings**
> (camelCase, faixas, defaults) vale `docs/render/SCHEMAS.md §1`; os nomes snake_case abaixo são internos do Rust.
>
> **Task:** F0.10 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Produto analisado:** Enscape 4.21.0.1088 (pacote `solid_full.bin` + `Enscape.Renderer.dll`)
**Método:** leitura estática dos GLSL **já decodificados** (`/tmp/opencode/f09/dec/*.glsl`, codec descrito em `SHADER-CODEC.md`), strings do renderer, manifesto `install.xml` e leitura binária das LUTs `.raw`. **Sem Ghidra.**
**Escopo:** fechar as lacunas de modelo/constantes do `SPEC-ATMOSFERA.md` para permitir reimplementação **original** em Rust/WGSL. Nenhum código de produção foi alterado; nenhum shader foi copiado.

> **Convenção de citação.** As referências `arquivo:linha` apontam para a **linha do arquivo decodificado** em `/tmp/opencode/f09/dec/` (dump pré-processado, includes expandidos). O nome original dos símbolos é perdido (`EX_<hash>`), então os nomes usados aqui (`Rayleigh`, `Mie`, `transmittance`, …) são **nossos**, inferidos por assinatura, tipos e uso — a estrutura é inconfundível (modelo de Bruneton, 2008/2017).
> **Nível de confiança por afirmação:** **[C]** confirmado no código/asset · **[I]** inferido (justificado) · **[?]** desconhecido.

---

## Resumo executivo

1. **O céu é o modelo de Bruneton "precomputed atmospheric scattering", reproduzido quase literalmente.** Constantes idênticas às da literatura: `R_planeta = 6360 km`, `R_topo = 6420 km`, `β_R = (0,005802; 0,013558; 0,033100) km⁻¹` (escala 8 km), `β_M,sca = 0,003996` / `β_M,ext = 0,004440` (escala 1,2 km, `g = 0,8`), ozônio em tenda de 10–40 km (pico 25 km), albedo do solo `0,1`, `μ_s,min = −0,207912` (= cos 102°). `AtmosphereLib.glsl:280-294`. **[C]**
2. **As três LUTs são RGBA32F e batem byte a byte com as dimensões do modelo:** transmittance `256×64` (262 144 B), irradiance `64×16` (16 384 B), inscatter **3D `256×128×32`** (16 MiB = 16 B/texel). Conferido por aritmética de tamanho **e** por leitura do payload (primeiros texels de `transmittance.raw` = `0.940, 0.868, 0.762, A=0`). **Não existe LUT de "sky view"**: a fase é aplicada por pixel. **[C]**
3. **O disco solar é analítico, com raio angular ≈ 0,52° (≈ 2× o real) e borda suavizada por um único `smoothstep`, sem função de limb darkening.** O valor físico `0,004675 rad` (0,268°) **não** é o disco: serve só para suavizar o terminador em `GetTransmittanceToSun` (`AtmosphereLib.glsl:388-399`, `SkyAtmosphere.glsl:2746-2748`). **[C]** para os números, **[I]** para a intenção.
4. **Nuvens:** raymarch de laje única com **120 passos** (`SKY_SCREEN`/`HQ_CUBEMAP`) ou **80** (cubemap), **14/5** passos na marcha de luz (30 m), ruído `128³ R8` (confirmado por autocorrelação), `weather` 512² (R = perfil vertical, G/B = duas coberturas), `cirrus` 2 camadas 2D, **contrails procedurais** (não textura) e fase HG dual-lobe `g = (−0,2; 0,8)` com `0,7` de peso no lobe frontal e **g dependente de canal** (fator 0,9) — ou seja, fase cromática. **[C]**
5. **Sombra de nuvem** = mapa em disco (warp radial quadrático) com **4 "planos" que na verdade são 4 limiares de profundidade óptica** `0,5 / 10,2 / 40 / 80`; o shader de céu reconstrói a transmitância por interpolação entre eles. A afirmação anterior ("NUM_PLANES planos de sombra") está **errada**: `NUM_PLANES` é o número de trilhas de avião. **[C]**
6. **`Fog.glsl` não é o passe de cor da névoa.** É um passe (half-res) que devolve **visibilidade solar média** dentro da laje de névoa + `sqrt(depth)`. A densidade/cor da névoa ficam em `FogUpsample.glsl`/`FogAlphaBlend.glsl`, **não decodificados** → lacuna. **[C]** para o que o arquivo faz, **[?]** para a fórmula de densidade.
7. **Tonemap = ACES (fit de Stephen Hill)**, com matrizes de entrada/saída e `RRTAndODTFit` idênticos aos publicados, entrada multiplicada por `2,0`, precedido de um ajuste "shadows/highlights" e de uma compressão de cromaticidade em XYZ; depois white balance por multiplicador de canal + saturação em HSV. Há ainda a aproximação de Narkowicz (2,51/0,03/2,43/0,59/0,14) usada só como *helper* no auto-contraste e no lightview. **[C]**
8. **Auto-exposição:** histograma de **64 bins** em `log2(L)·0,03 + 0,556` (33,3 stops, 0,52 stop/bin), média ponderada entre os percentis **40 % e 99,5 %**, `EV = log2(L̄) + 3` (`100/12.5`), *boost* de até **+4 stops** abaixo de EV 2, adaptação em **espaço log2** com retenção `a` (e `a^3,75` quando o alvo escurece), exposição `1/(1,2·2^EV)` limitada a **1,5**. **[C]**
9. **Escala HDR interna = luminância física / 30,6** (`COLOR_GLSL`, usado no fim do shader de céu e na entrada do tonemap). O céu calcula em cd/m² (`radiance × 683`) e grava `clamp(L/30,6, 0, 65504)` em `RGBA16F`. **[C]**
10. **Correções relevantes** ao `SPEC-ATMOSFERA.md` e ao `SHADER-CODEC.md` estão listadas na §1.9 — inclui LUTs (não são half), ausência de LUT de view, estrelas vêm de textura (não são procedurais) e a curva de tonemap (não é "desconhecida").

---

## 1. Modelo confirmado

### 1.1 Cadeia de dados

```
transmittance.raw (256×64 RGBA32F)  ──► TransmittanceTex ─┐
inscatter.raw (256×128×32 RGBA32F)  ──► ScatteringTex  ──┤
irradiance.raw (64×16 RGBA32F)      ──► IrradianceTex  ──┤
cloudShape.raw (128³ R8)            ──► NoiseHighRes   ──┼─► SkyAtmosphere.glsl ─► ScreenSkyTex / SkyCubeMap
weather.ktx2 (512²)                 ──► WeatherTex     ──┤        (120/80 passos de nuvem)
cirrus.ktx2 (1024²)                 ──► CirrusTex      ──┤
curl.png (128²)                     ──► CurlTex        ──┤
CloudShadowMap (disco, 4 canais)    ──► CloudShadowMap ──┘
nightsky.ktx2 + moonTexture.ktx2    ──► NightSky/MoonTex
```

Bindings declarados em `AtmosphereLib.glsl:154-176` e `SkyAtmosphere.glsl:2273-2295`. `COMBINED_SCATTERING_TEXTURES` está **ligado** (`AtmosphereLib.glsl:191`), o que define o empacotamento RGBA da LUT 3D (§3.2).

### 1.2 Céu (geometria e integração)

- **Unidades internas:** o mundo é em **metros**; o modelo atmosférico é em **km**. A ponte é `const float = 1e3` (`AtmosphereLib.glsl:143`) e o centro do planeta `vec3(0, −6360, 0)` km (`:142`). Altitude de olho usada no céu: **50 m** (`:144`, `vec3(0,50,0)/1e3`) — o céu não tem paralaxe de altitude. **[C]**
- **Raio de intersecção:** forma fechada `t = −b ± √(b² − c)`, com variante numericamente estável por `q = −b ± √Δ / 2` (`AtmosphereLib.glsl:688-698` e `:699-724`). **[C]**
- **Sem raymarch no céu:** a radiância é `LUT(uvw) · P_Rayleigh(μ) + LUT_mie(uvw) · P_Mie(μ)`, tudo pré-computado em disco. Só nuvens/cirros/contrails fazem marcha. **[C]** (`AtmosphereLib.glsl:526-578`, `:639-646`)
- **Chão:** quando o raio atinge o planeta, o shader devolve `LUT_toPoint` do ponto de impacto + uma radiância constante de solo `700 · max(0, sunDir.y)` cd/m² (`SkyAtmosphere.glsl:2612-2616`). **[C]**
- **Termo de "air after clouds"**: reaplica a LUT de céu com a transmitância restante, com fade em `smoothstep(−0,2; −0,18; sunDir.y)` (pôr do sol) e um termo de luz da lua na direção **anti-solar** (`:2724-2731`). **[C]**

### 1.3 Sol

| Aspecto | Realidade no shader | Ref |
|---|---|---|
| Direção | vem da CPU (`params.sunDir`, `EX_15539014062946592578`) | `SkyAtmosphere.glsl:2277-2280` |
| Raio angular físico | `0,004675 rad` (0,268°) — só usado no `smoothstep` do terminador | `AtmosphereLib.glsl:282`, `:396-398` |
| Disco desenhado | `smoothstep(1−4,1e−5, 1−1e−6, μ_s)` ⇒ raio ≈ `acos(1−4,1e−5) = 9,06e−3 rad` = **0,52°** (diâmetro 1,04°), borda suave; intensidade `1e5 · T_sun²` | `SkyAtmosphere.glsl:2746-2748` |
| Limb darkening | **não existe função**; só o `smoothstep` da borda | idem |
| Halo/glare | shaders separados (`SunGlare*`) + bloom aditivo no tonemap | `ToneMapping.glsl:1290-1292` |
| Oclusão | modo `SKY_SCREEN` só desenha onde `depth == FAR`; iluminação usa `SunOcclusionTex` **1×1** (RGB) | `SkyAtmosphere.glsl:2790-2796`, `:2288-2291`, `Fog.glsl:9995` |
| Cor/irradiância | `(1,474; 1,8504; 1,91198)` × `T_sun`; luminância `×683` | `AtmosphereLib.glsl:281`, `:295`, `:296` |
| `g_sunPower` | **não aparece** neste shader; o disco é fixo em `1e5` | — **[I]** (atua na luz/sombra) |

### 1.4 Nuvens (visão de alto nível — detalhes na §4)

Laje única entre `R+base` e `R+topo`, densidade `0,12 · perfil(weather) · pow(5·remap(cov, 0,6·(1−noise)), 1−h)`; marcha uniforme com jitter de 1 passo e *early out* em transmitância 0,001; iluminação = `T_sun through cloud(τ) · powder · fase(μ)` + ambiente da LUT de irradiância (`0,2`) + termo de múltiplo espalhamento (`15e-8 · sunIrradiance · MOON`) + lua (fase em `−μ`) + sombra do `CloudShadowMap`. **[C]**

### 1.5 Névoa/aerial

`Fog.glsl` = passe `FogHalfRes` (compute/raygen/fragment) que:
1. reconstrói a posição do pixel a partir da depth **half-res** (`DepthTex`, `texelFetch(... *2)`, `Fog.glsl:9892-9894`);
2. recorta o segmento câmera→superfície pela laje de névoa `[base, base+height]` (`:9908-9927`);
3. marcha `N` passos (`params.stepCount`, jitter de blue-noise 8×8 de 64 valores — `:9932`) acumulando **visibilidade solar** (`:9936-9993`);
4. multiplica por `SunOcclusionTex` 1×1 e grava `vec4(visibilidade.rgb, sqrt(depth))` (`:9995-10002`).

A cor/densidade da névoa **não** estão aqui. **[C]** para o passe; **[?]** para `fogDensity`.

### 1.6 Tonemap e exposição

Cadeia do `ToneMapping.glsl` (linha a linha em `:1294-1311`):

```
L  = cena HDR (buffer já em L/30,6)
L *= 30,6                                   // volta a "físico"
L  = M_sRGB→XYZ · L
L.xy *= 0,6 + 0,4·smoothstep(-0,15, 0,2, L.xy)   // compressão de cromaticidade em XYZ
L  = M_XYZ→sRGB · L
L *= exposure
[vinheta]
[shadows/highlights tweak]
L  = ACES_Hill(L · 2,0)
[white balance por multiplicador + saturação em HSV]
L  = sRGB_encode(L)
[auto-contraste opcional, já em sRGB]
[dither 8-bit]
```

Auto-exposição (§5.2) roda em paralelo num compute de `1×1` e escreve `ExposureLevelsTex` (RGBA32F: `x` = exposição linear, `y`/`z` = luminâncias de percentil, `w` = exposição-alvo limitada a 1,5) e `LinearExposureTex` (R16F). **[C]**

### 1.7 Céu cacheado / skybox

Três permutações do **mesmo** shader (`:158-180` e `:2297-2317`):
`SKY_SCREEN` (tela cheia por frame), `SKY_CUBEMAP` (cubemap de fundo, 80 passos) e `HQ_CUBEMAP` (capturas, 120 passos). O modo `SKY_SCREEN` sem `FULL_SKY_UPDATE` renderiza **1 pixel a cada 4×4** (`gl_FragCoord·4 + offset`) e marca validade no **alpha** — o compositor é `SkyCache.glsl` (**não decodificado**). **[C]** + **[?]** para o compositor.

### 1.8 Noite, lua e estrelas

- **Estrelas vêm de textura** (`nightsky.ktx2`), amostrada com matriz de rotação `mat3`, multiplicadas por `STARS_BRIGHTNESS` (`:2734-2735`). **Não** são procedurais (correção da hipótese anterior). **[C]**
- **Lua** = sprite de `MoonTex` com raio angular `0,016 · MOON_SIZE` rad (0,92° em `size=1`, diâmetro 1,83° ≈ 3,5× a real) e brilho `min(15, 3658·MOON_BRIGHTNESS / MOON_SIZE²)` (`:2736-2741`). A lua é **anti-solar** (o halo `exp2(−50·|acos(μ)−π|)·0,2` está em `μ≈−1`). **[C]**
- O céu noturno ainda soma `MOON_BRIGHTNESS · 2,902e−6 · L_céu(−sunDir)` (`0,26/(128 km·0,7)`), i.e. um "luar" reespalhado pela mesma LUT. **[C]**

### 1.9 Correções às specs anteriores

| Afirmação anterior | Correção | Evidência |
|---|---|---|
| LUTs provavelmente half-float | **RGBA32F (16 B/texel)** nas três | tamanho exato ÷ texels = 16 e leitura do payload (§3) |
| `inscatter` "provavelmente 128³" / "LUT de view 192×108" | é **3D 256×128×32** (nu×mu_s, mu, r); **não há LUT de view** | `AtmosphereLib.glsl:183-190`, `:429-458` |
| `CloudShadowMap` gerado em `NUM_PLANES` planos | 4 planos = **4 limiares de τ** (0,5/10,2/40/80); `NUM_PLANES` = nº de contrails | `AtmosphereLib.glsl:137-138`, `CloudShadow.glsl:1935-1942` |
| Curva de tonemap desconhecida | **ACES (Hill fit)**, com tweaks | `ToneMapping.glsl:1171-1188` |
| Estrelas procedurais | textura `nightsky` | `SkyAtmosphere.glsl:2734-2735` |
| Raio do disco solar desconhecido | ≈ 0,52° de raio, borda suave; `0,004675` é outro uso | `SkyAtmosphere.glsl:2746-2748` |
| `Fog.glsl` = cor da névoa | é o passe de **visibilidade** (half-res) | §1.5 |
| `exposureBrightness` = alvo 0,05–0,95 no shader | o alvo sai do histograma; o campo só escala a exposição | `AutoExposure.glsl:843-850` |

---

## 2. Constantes e equações

### 2.1 Atmosfera (modelo, km)

| Símbolo | Valor | Significado | Ref |
|---|---|---|---|
| `R_b` | **6360,0 km** | raio do planeta | `AtmosphereLib.glsl:140`, `:283` |
| `R_t` | **6420,0 km** | topo da atmosfera (60 km) | `:284` (o `6380,0` de `:141` é outra constante, definida e **sem uso** no dump) |
| `I_sol` | `(1,474000; 1,850400; 1,911980)` | irradiância solar espectral | `:281` |
| `sunAngularRadius` | `0,004675 rad` | raio aparente p/ terminador | `:282` |
| `β_R` | `(0,005802; 0,013558; 0,033100) km⁻¹` | espalhamento Rayleigh | `:286` |
| `H_R` | `8,0 km` | `exp_scale = −0,125` | `:285` |
| `β_M,sca` | `0,003996` (cinza) | espalhamento Mie | `:288` |
| `β_M,ext` | `0,004440` (cinza) | extinção Mie (absorção 0,000444) | `:289` |
| `H_M` | `1,2 km` | `exp_scale = −0,833333` | `:287` |
| `g_M` | **0,8** | anisotropia Mie | `:290` |
| `β_O` | `(0,000650; 0,001881; 0,000085) km⁻¹` | absorção do ozônio | `:292` |
| ozônio | `0,066667·h − 0,666667` (h<25) / `−0,066667·h + 2,666667` (h>25) | tenda 10→25→40 km | `:291` |
| `albedo` | **0,1** (cinza) | solo | `:293` |
| `μ_s,min` | `−0,207912` (cos 102°) | limite da LUT | `:294` |
| `K_lum` | `683` | W→lm | `:295` |
| `Y_rgb` | `(98242,786222; 69954,398112; 66475,012354)` | integral fotópica RGB→lux | `:296` |
| escala HDR | **30,6** | `L_buffer = L_cd/m² / 30,6` | `Fog.glsl:1377` (COLOR_GLSL) |

Densidade de uma camada (`DensityProfileLayer` = `(h0, expTerm, expScale, linearTerm, constTerm)`):

```
ρ(h) = max(0, expTerm·exp(expScale·h) + linearTerm·h + constTerm)
β_ext(h) = β_R·ρ_R(h) + β_M,ext·ρ_M(h) + β_O·ρ_O(h)
```

Rayleigh usa o **segundo** layer (`(0,1,−0,125,0,0)`) ⇒ `ρ_R = e^{−h/8}`; Mie análogo com `ρ_M = e^{−h/1,2}`. **[C]**

### 2.2 Fases

```
P_R(μ)  = 3/(16π) · (1 + μ²)                                       // AtmosphereLib.glsl:410-413
P_M(μ)  = 3/(8π) · (1−g²)(1+μ²) / ((2+g²)(1+g²−2gμ)^{3/2})          // Cornette–Shanks, :414-417
P_HG(μ) = (1−g²) / (4π (1+g²−2gμ)^{3/2})                            // nuvens, :684-687
```

Nuvens usam **dual-lobe** com `g = (−0,2; 0,8)` e peso `0,7` no lobe frontal (`SkyAtmosphere.glsl:1487`, `:2569-2576`), e o `μ` é **escalado por canal** (`1; 0,9; 0,81`) antes da fase — fase cromática (`:1486`, `:2582-2588`).

### 2.3 Transmitância e terminador

```
T(r,μ)      = LUT_T(r,μ)                                            // :354-361
T_sun(r,μ_s) = LUT_T(r,μ_s) · smoothstep(−a, +a, μ_s − μ_horizonte)  // :388-399
a = (R_b/r) · sunAngularRadius,   μ_horizonte = −√(1 − (R_b/r)²)
T(θ0,θ,d)   = min( LUT(r,μ)/LUT(r',μ'), 1 )  (ou a razão inversa se o raio sai)  // :362-387
```

### 2.4 Radiância do céu

```
L(r,μ,μ_s,ν) = [ LUT_3D(r,μ,μ_s,ν).rgb · P_R(μ) + LUT_3D(...).a · P_M(μ) ] · 683   [cd/m²]
```

O canal `A` da LUT guarda a **Mie reduzida** e o `RGB` a Rayleigh, ambos reescalados para caber num único RGBA. A reconstrução desfaz a escala:

```
mie = rgb · (a/r) · (β_R.r / β_Ms.r) · (β_Ms / β_R)      // :486-496
```

Como `β_Ms` é cinza (`0,003996`), isso reduz a `rgb · a / r`. Para o Hestia é mais simples guardar `RGB = Rayleigh` e `A = Mie` **já normalizados** e não repetir essa ginástica. **[C]** para o empacotamento, **[I]** para a motivação.

Iluminância do céu (usada em IBL/`SkyboxLighting`): `E = LUT_irr(r,μ_s) · (1 + n·r̂)/2`, e a componente direta `I_sol · T_sun · max(0, n·sunDir)` (`:647-679`). **[C]**

### 2.5 Nuvens (constantes da marcha)

| Constante | Valor | Ref |
|---|---|---|
| segmentos da marcha | **120** (`SKY_SCREEN`/`HQ_CUBEMAP`), **80** (cubemap), **220** (build `REFERENCE`) | `SkyAtmosphere.glsl:1464-1481` |
| passos da marcha de luz | **14** / **5** / **100** (`REFERENCE`) | `:1467-1480` |
| passo da luz | **30 m** / 5 m (`REFERENCE`) | `:1469-1482` |
| offset de amostragem do shadow map | **13 702,9** (só no build `REFERENCE`; nos demais = `30·passos_luz`) | `:1470`, `:1483` |
| jitter | 1 passo · hash do pixel (`fract` com blue-noise no fog) | `:2643`, `Fog.glsl:9932` |
| *early out* | `transmitância verde < 0,001` | `:1490`, `:2656` |
| densidade base | **0,12** | `AtmosphereLib.glsl:776` |
| escala do `weather` | `0,7·xz / 10 000 m` (1 texel ≈ 27,9 m) | `:752`, `:757` |
| escala do ruído 3D | `pos / (1,5 · thickness)` | `:764-765` |
| distorção `curl` | `±0,15·h` e `±0,15·(1−h)`, só `SKY_SCREEN` | `:767-773` |
| limiar de horizonte | `sunDir.y > 0,01` | `:1489`, `:2651` |
| *hack* de transparência | `pow(smoothstep(0,61; 0,01; y), 5)` mistura o céu pré-nuvem | `:2714-2719` |
| atenuação por nuvem | `exp(−τ·(0,8; 0,1; 0,002)) · (2; 0,8; 0,4)` | `:2558-2562` |
| powder | `mix(0,5+0,5·sat(1−2e^{−80·dC}), 1, sat(τ·0,2))` | `:2565-2567` |
| ambiente | `0,2 · LUT_irr(cloud)` | `:1488`, `:2650` |
| múltiplo espalhamento | `15e−8 · MOON · (0,3;0,375;0,45) · I_sol · Y_rgb · (0,8+1,5·max(0,h−0,1))` | `:1491`, `:2655`, `:2664` |
| lua nas nuvens | fase em `−μ`, `2,902e−6 = 0,26/(128 km·0,7)` | `:2630`, `:2671` |

### 2.6 Sombras de nuvem

`CloudShadow.glsl`: **100 passos** (`:1912`, laço em `:1930-1943`), origem = ponto **subsolar no solo** (`mat4·direção + sunDir·R_b`, `:1951`) e direção de volta ao sol. O passe acumula `τ = Σ 1e3·ds·densidade`; quando `τ` cruza cada limiar `(0,5; 10,2; 40; 80)` grava a **altura ao longo da direção solar** naquele canal (`:1935-1942`). Ou seja, cada texel do mapa é um perfil vertical de 4 cruzamentos de τ — daí o nome "planos". O céu amostra em `posWS + 13,7 km·sunDir`, interpola entre os 4 valores pela altura (`SkyAtmosphere.glsl:2503-2517`) e, em `SKY_SCREEN`/`HQ`, faz **2 taps** com jitter (`:2532-2555`). Mapa em disco com warp radial quadrático (área ≈ uniforme), UV = `√r` (`:2529-2544`).

---

## 3. LUTs: dimensões, formato e mapeamento

### 3.1 Tabela

| LUT | Dimensões | Formato | Bytes | Amostras/uso |
|---|---|---|---|---|
| `TransmittanceTex` | `256 × 64` | RGBA32F | 262 144 | 2–6 fetch/pixel |
| `ScatteringTex` | `256 × 128 × 32` (3D) | RGBA32F | 16 777 216 | 2 fetch (lerp em ν) |
| `IrradianceTex` | `64 × 16` | RGBA32F | 16 384 | 1 fetch (nuvens/IBL) |
| `NoiseHighRes` | `128³` | R8 | 2 097 152 | 1–2 fetch/passo |
| `WeatherTex` | `512²` | RGBA8 | — | 1 fetch |
| `CirrusTex` | `1024²` | RGBA8 (2 canais) | — | 2 fetch |
| `CurlTex` | `128²` | RGB8 (~0,5 neutro) | — | 2 fetch |
| `CloudShadowMap` | disco (res. da CPU) | 4 canais | — | 1–2 fetch |

Dimensões: `AtmosphereLib.glsl:183-190`. Tamanhos: tabela do pacote (SPEC §1.6) — **16 B/texel exatos** em todas as três `.raw`.

### 3.2 Mapeamento — transmittance

```
u_r   = √(r² − R_b²) / √(R_t² − R_b²)
u_μ   = (d − (R_t − r)) / (√(r²−R_b²) + √(R_t²−R_b²) − (R_t − r))
uv    = remap_half_texel(u_r, u_μ; 256, 64)      // 0,5/N + u·(1−1/N)
```
`AtmosphereLib.glsl:338-353`; a inversa (`u→x`) está em `:332-337`. **[C]**

### 3.3 Mapeamento — irradiance

```
u_μ = 0,5·μ_s + 0,5                →  x (64)
u_h = (r − R_b)/(R_t − R_b)        →  y (16)
```
`:465-474`. **[C]**

### 3.4 Mapeamento — inscatter 3D (empacotado)

```
x = (ν_idx + u_μs) / 8      (8 = SCATTERING_TEXTURE_NU_SIZE)
y = u_μ
z = u_r
uvw = tex(floor(left)/8, u_μ, u_r) * (1−f) + tex(floor(right)/8, u_μ, u_r) * f
```
com `u_μs`, `u_r`, `u_μ` calculados como em Bruneton (`:418-459`) e `ν_idx = floor(f·7)`, `f = fract(f·7)` (`:506-512`). Ou seja: **`x ∈ [0,1)` cobre 8 fatias de ν × 32 de μ_s**; `RGB = Rayleigh`, `A = Mie`. **[C]**

### 3.5 Evidência de formato (leitura do payload)

- `transmittance.raw` primeiros texels: `(0,94038; 0,86766; 0,76241; 0,0)`, `(0,93728; 0,86108; 0,75138; 0,0)`, … `min=0, max=1` → **floats IEEE-754 de 32 bits em RGBA32F; A não usado**. **[C]**
- `cloudShape.raw`: 244 valores distintos, `min 0`, `max 255`; autocorrelação lag-1 `0,937`, e **0,937 / 0,935 também em strides 128 e 16 384**, caindo para `0,83 / 0,63` em 2/4 e 32 768/65 536 → periodicidade de **128 amostras em x** ⇒ **128³ R8**. **[C]** (formato), **[I]** (que o volume seja usado como 128³ e não, p.ex., 512×128×32).

### 3.6 Custo por pixel no céu

- céu limpo: 2 fetch 3D (lerp de ν) + 2 fetch 2D (transmittance) + fases;
- nuvens: `N` (120/80) × [1 fetch 3D + 14/5 × 1 fetch 3D + 1 fetch weather] ⇒ o gargalo é largura de banda de textura;
- sombra de nuvem: 1–2 fetch 2D.

---

## 4. Nuvens: algoritmo e parâmetros

### 4.1 Densidade (`AtmosphereLib.glsl:744-777`)

```
h     = (altura − base) / thickness                 // 0..1, em metros
uv_w  = 0,7 · (world.xz + cloudOffset.xy) / 10 000
w     = tex(WeatherTex, uv_w)                      // r,g,b
cov   = mix(w.b, w.g, variety)                     // variety = r_cloudVariety
cov   = saturate((cov − (1 − density + 0,5·h)) / (1,000001 − (1 − density + 0,5·h)))
cov  *= perfilVertical(h, w.r)                     // §4.2
se h ∉ [0,1] ou cov < 0,01 → 0
p     = world / (1,5·thickness)                     // y = altitude absoluta normalizada
p.xy += cloudOffset.zw                              // deslocamento do domínio (vento)
p.xy += curl(p) · (±0,15)                           // só SKY_SCREEN
n     = 1 − tex(NoiseHighRes, p).x                  // ruído invertido
ρ     = 0,12 · mix(max(0, 1 − 2·w.r), 1, h) · pow(5·saturate((cov − 0,6·n)/(1−0,6·n)), 1 − h)
```

Interpretação dos parâmetros:
- `r_cloudDensity` = **limiar de cobertura** (0 → quase nada; 1 → teto cheio). O termo `+0,5·h` faz a cobertura decrescer com a altura (base mais densa). **[C]**
- `r_cloudVariety` = mistura entre **duas** coberturas independentes (canais G e B do `weather`). **[C]**
- `weather.R` = **tipo/perfil vertical**: 0 desloca a base para ~13 % da laje, 1 para ~80 %. **[C]**
- `cloudOffset.xy` = deslocamento em **metros**; `cloudOffset.zw` = deslocamento do domínio de ruído (vento). **[C]**
- `pow(…, 1−h)` garante densidade nula no topo. **[C]**

### 4.2 Perfil vertical (remap por "tipo")

```
a = mix((0; 0,06; 0,13; 0,08), (0; 0,2; 0,7; 0,4), min(2·r, 1))
a = mix(a, (0,1; 0,4; 1,0; 0,8), max(0, 2·r − 1))
perfil(h) = smoothstep(a.x, a.y, h) · smoothstep(a.z, a.w, h)
```
`AtmosphereLib.glsl:733-743`. **[C]**

### 4.3 Marcha e iluminação (`SkyAtmosphere.glsl:2632-2680`)

```
t0 = raySphere(eye, dir, R + base/1000)
t1 = raySphere(eye + t0·dir, dir, R + top/1000)
dt = (t1 − t0)/N;  t = t0 + dt·rand()
while t < t1 and trans.g > 0,001:
    dC = ρ(1e3·(eye + t·dir))
    if dC > 0:
        τ  = Σ_{k<steps} ρ(p + k·30m·lightDir) · 30        // lightDir = ±sunDir (lua/sol)
        Ls = T_nuvem(τ) · powder(h, τ, dC) · cor_sol
           + ambiente(0,2·LUT_irr)  · (0,8 + 1,5·max(0,h−0,1))
           + brilho_múltiplo_espalhamento
           + T_nuvem(τ + τ_shadowmap) · fase(−μ) · T_sun     // lua anti-solar
        ext = exp(−dC·dt·1e3)
        L  += trans · Ls · (1 − ext)
        trans *= ext
    t += dt
```
Notas:
- a marcha de luz usa `+sunDir` quando `sunDir.y > −0,025` e `−sunDir` abaixo (evita marchar para dentro do planeta); **[C]**
- a "sombra" do `CloudShadowMap` é somada como **τ** (mesma unidade da marcha); **[C]**
- o `powder` escurece a borda de nuvens opticamente finas e usa `τ·0,2`; **[C]**

### 4.4 Cirros (`SkyAtmosphere.glsl:2682-2712`)

Duas camadas 2D projetadas em plano distante:

```
uv = 3e−4·cloudOffset.yx + 0,8·(dir.zx) / (|dir.y| + 0,02)
camada0: n = NoiseHighRes(0,   0,03·(uv + 0,03·cirrusOffset))
         m = saturate((n − 1 + 0,6·amount) / amount)         // amount = r_cloudCirrusAmount
         τ += 1,2 · smoothstep(m) · CirrusTex(0,5·uv).r
camada1: n = NoiseHighRes(0,7, 0,02·(uv + 0,005·cirrusOffset))
         m = saturate((n − 1 + 0,7·amount) / amount)
         τ += 0,6 · smoothstep(m) · CirrusTex(0,4·uv).g
```

O `amount` funciona como **limiar** — e o `/amount` torna a transição dura quando ele é pequeno. **[C]**
A iluminação dos cirros (`:2702-2709`) reaproveita `T_nuvem(τ)` e as duas fases (sol em `+μ`, lua em `−μ`) com `τ` fixo em `0,002`, mais o ambiente da LUT de irradiância, escalada por `dC` e pela transmitância restante; a extinção aplicada é `exp(−dC·0,002·1e3)`. **[C]**

### 4.5 Contrails (aerosóis de avião) — procedurais

`SkyAtmosphere.glsl:2455-2500`, até `NUM_PLANES` (default **8**, `:2332-2335`), só em `SKY_SCREEN`/`HQ_CUBEMAP`:

```
para i em 0..NUM_PLANES:
    t  = time + i·27,93225;  f = fract(t)
    ang = (rand(t−f) − 0,5)·20e3
    q  = rot(ang)·world.xz;  q.x += ang;  q.y += (f − 0,5)·80e3
    α  = smoothstep(max(0,001; 70 + 0,01·q.y), 0, |q.x|)      // 2 trilhas separadas por 40 m
    dens += 0,05 · α · (1 − 5e−5·q.y) · step(0, q.y + 5e3)
    luz  += faróis: exp2(−0,01·|q + (20; 5000−50)|²)·(14;4;2)·fract(−400f)
                  + 2 blobs brancos deslocados ±0,3·40 m
τ_cirros += dens
```

Ou seja: **`r_cloudContrails` não é uma textura nem um número de "linhas"** — é o nº de "aviões" (planos) e cada um desenha 2 trilhas + faróis. **[C]**

---

## 5. Tonemap e exposição

### 5.1 Tonemap (`ToneMapping.glsl`)

| Etapa | Fórmula | Ref |
|---|---|---|
| exposição | `L *= exposureLevels.x` (ou `params.overrideExposure`) | `:1207-1211` |
| vinheta | `1 − smoothstep(inner, outer, |uv−0,5|·2·aspect)` | `:1299-1302` |
| shadows/highlights | `c = mix(L, luma(L), 0,75)`; `g = 1 − sh·0,7·sat(1−e^{−3c})² + hi·3,5·e^{−30c}`; `L *= max(g,0)` | `:1196-1205` |
| ACES (Hill) | `sat( M_out · ((v(v+0,0245786)−0,000090537) / (v(0,983729v+0,432951)+0,238081)) )`, com `v = M_in · (L·2,0)` | `:1171-1188` |
| matrizes | `M_in = (0,59719 0,35458 0,04823; 0,07600 0,90834 0,01566; 0,02840 0,13383 0,83777)`, `M_out` inversa publicada | `:1171-1177` |
| white balance | `L = mix(L, L·wb.rgb, wb.w)`; saturação em HSV: `s = sat(sat·s)` | `:851-859`, `:1309` |
| sRGB | `mix(x·12,92, 1,055·x^{1/2,4}−0,055, step(x;0,0031308))` | `:706-712` |
| auto-contraste | sobre `y = sRGB(Narkowicz(low/high·exposure))`: `lo = max(0,1, y_b), hi = min(0,9, y_w)`, ganho por luminância | `:1314-1321` |
| dither | `floor(L·256 + rand−1)/255` | `:1159-1168` |
| bloom | `L = L·(1−w) + Bloom` | `:1290-1292` |
| aberração | 5 taps com pesos `(0,4;0;0)…(0;0;0,4)` | `:1262-1281` |

`smoothstep(2,0; −1,0; ·)` = remap invertido usado no *boost* noturno (§5.2). **[C]**

### 5.2 Auto-exposição (`AutoExposure.glsl`)

```
bin(u)      : u  = log2(L)·0,03 + 0,556 ;  64 bins;  largura 0,52 stop;  faixa 2^{−18,5} … 2^{14,8}
percentil(p): caminha os bins acumulando contagem até p·total; devolve L no ponto interpolado
média       : média ponderada de L entre os percentis 0,40 e 0,995
EV          = log2(L̄) + 3,0                     // 100/12,5
EV         += 4,0 · smoothstep(2,0; −1,0; EV)    // boost noturno de até +4 stops
exp_alvo    = min( 1/(1,2·2^EV) , 1,5 )
adaptação   : a = adaptSpeed; se exp_alvo < exp_anterior → a = a^3,75
              log_exp = mix(log2(exp_alvo), log2(exp_anterior), a)
percentis   : p_t = mix(p_hist, p_anterior, hysteresis)
saída       : ExposureLevelsTex = (exposição, p_baixo, p_alto, exp_alvo)
              LinearExposureTex = 0,5 / temp
modo manual : se flag==0 → exp = 1/(1,2·2^{log2(b²·100/(z·y))})   (EV fotográfico)
              senão       → exp = escala · exp_alvo
```

Refs: `:635-657` (conversões), `:662-664` (64 bins), `:696-723` (percentis), `:806-855` (main). **[C]** para as fórmulas; **[I]** para qual dos dois campos é a flag de auto.

Observações:
- a adaptação é feita em **log2** (perceptualmente linear) e a assimetria `a^3,75` torna o olho mais lento ao **clarear** a cena. **[C]**
- `1/(1,2·2^EV)` inclui um fator de calibração `1,2` (não é o `1/2^EV` puro). **[C]**
- o histograma é construído em outro passe (`HistogramPrefetch`, não decodificado): pesos por pixel e clamp de highlights são **[?]**.

---

## 6. Sky cache, skybox e IBL

| Modo | Como desenha | Marcha | Curl | Contrails | Sombra nuvem |
|---|---|---|---|---|---|
| `SKY_SCREEN` | fullscreen + depth test (`depth==FAR`); `FULL_SKY_UPDATE` = todo pixel; senão **1 em 16** (4×4) com alpha de validade | 120 | sim | sim | 2 taps |
| `SKY_CUBEMAP` | cubemap (vertex `vertexPos` → `viewProj`), 1×/intervalo | 80 | não | não | 1 tap |
| `HQ_CUBEMAP` | cubemap de alta qualidade p/ captura | 120 | não | sim | 2 taps |

- **Cache:** a atualização parcial usa `gl_FragCoord·4 + offset` (`SkyAtmosphere.glsl:2778`), `MARK_VALID_PIXELS` grava `alpha = 1` (`:2798-2800`) e o compositor é `SkyCache.glsl` (**não decodificado**). `r_skyboxUpdateInterval` e `DOMINANT_FRAME` (strings) controlam o ritmo. **[C]**/**[?]**
- **Depth:** em `SKY_SCREEN` sem `FULL_SKY_UPDATE`, pixels com geometria devolvem `vec4(0)` (não escrevem céu) — é assim que prédios "cobrem" o sol no modo tela. **[C]**
- **IBL:** `SkyboxLighting.glsl` + `CubemapManager` + `r_cubeGenerateLookups` (strings). A ordem/forma do SH **não** está nos shaders decodificados → **[?]**; a física de entrada (`LUT_irr`, `I_sol·T_sun`) está em `AtmosphereLib.glsl:647-679`. **[C]**
- **Horizon plate:** `uv.x = rotação + atan2(x,z)/2π` (0…1 = 2π, confirmado por `:1115-1118`), `uv.y = 0,455 − 2·asin(y)` — convenção vertical exata **[?]**; plate contribui com alpha e recebe iluminação `0,4·LUT_irr/π` + `SunOcclusionTex` (`:2286-2295`, `:2596-2608`).
- **Skybox HDRI custom** (`r_skyBoxFile`): caminho **fora** destes shaders (provavelmente um "sky source" substituindo `NightSky`/céu) → **[?]**.

---

## 7. Parâmetros do painel

### 7.1 Básico

| Grupo | Campo Hestia | Tipo/faixa | Default Enscape | Ref / Status |
|---|---|---|---|---|
| Tempo | `time_of_day` | 0…24 h contínuo | — | `g_hour` **[C]** |
| Tempo | `date`, `time_zone` | data / −12…+14 h | — | `g_*` **[C]** |
| Local | `latitude`, `longitude`, `true_north` | −90…90 / −180…180 / −180…180° | — | `g_*` **[C]** |
| Sol | `sun_intensity` | 0…2 (1 = físico) | 1 | `g_sunPower` **[C]**, mas **não afeta o disco do céu** (fixo `1e5`) **[I]** |
| Lua | `moon_intensity` | 0…2 | 1 | `g_moonPower` (1 = físico) **[C]** |
| Lua | `moon_size` | 0,5…5 (raio = 0,016·s rad) | 1 | `r_moonSize` **[C]** |
| Céu | `star_brightness` | 0…3 | 1 | `r_starBrightness` **[C]** |
| Nuvens | `cloud_coverage` | 0…1 (limiar) | — | `r_cloudDensity` **[C]** |
| Nuvens | `cloud_variety` | 0…1 | — | `r_cloudVariety` **[C]** |
| Nuvens | `cirrus_amount` | 0…1 (limiar) | — | `r_cloudCirrusAmount` **[C]** |
| Nuvens | `contrails` | 0…8 (aviões) | 8 (define) | `r_cloudContrails` **[C]** |
| Vento | `wind_strength`, `wind_direction` | 0…1 / 0…360° | — | `g_wind*` **[C]** |
| Exposição | `auto_exposure` | bool | true | `r_autoExposure` **[C]** |
| Exposição | `exposure_compensation` | −5…+5 EV | 0 | `r_exposureBrightness` **[C]/[I]** (ver §7.4) |
| Exposição | `adaptation` | 0…1 (retenção/frame) | — | `r_exposureAdaptionSpeed` **[C]** |
| Cor | `saturation` | 0…2 | 1 | `r_postSaturation` **[C]** |
| Cor | `color_temperature` + `strength` | 2000…12000 K / 0…1 | 6500 K / 0 | `r_postColorTemperature*` **[C]** |
| Cor | `auto_contrast` | bool | false | `r_postAutoContrast` **[C]** |
| Lente | `lens_flare`, `bloom`, `vignette`, `chromatic_aberration` | 0…1 | 0,1 / 0,1 / 0 / 0 | `r_lensFlare`, `r_bloomIntensity`, `r_vignette`, `r_chromaticAberration` **[C]** |

### 7.2 Avançado

| Grupo | Campo | Tipo/faixa | Notas reais | Ref |
|---|---|---|---|---|
| Nuvens | `cloud_base_height` | 0…**20 000 m** (teto duro `R_t−R_b`) | `params.cloud.x` | `SkyAtmosphere.glsl:2633-2643` |
| Nuvens | `cloud_thickness` | 100…20 000 m | `params.cloud.y`; topo = `x+y` | idem |
| Nuvens | `cloud_offset_x/z` | −50 000…50 000 m | soma em metros no mundo | `AtmosphereLib.glsl:756` |
| Nuvens | `cloud_shadow` | bool | 4 limiares de τ | `AtmosphereLib.glsl:138` |
| Nuvens | `cloud_shadow_strength` | 0…1 | escala `τ` somado (não existe no original; nosso) | — |
| Névoa | `fog_density` | 0…1 | **fórmula [?]** (não decodificada) | `r_fog` |
| Névoa | `fog_height` | 1…500 m | `params.fog.y` | `Fog.glsl:9910-9911` |
| Névoa | `fog_base` | 0…500 m | `params.fog.x` | idem |
| Névoa | `fog_steps` | 8…128 | `uint` no UBO; `−1` resolvido na CPU | `Fog.glsl:9934` |
| Céu | `sky_mode` | `screen` / `cubemap` / `hq` | define de permutação | `:158-180` |
| Céu | `sky_update_interval` | 0…2 s | CPU | `r_skyboxUpdateInterval` |
| Céu | `horizon_plate` + `rotation` | enum / 0…1 (=2π) | 4096×700 | `:1115-1118` |
| Skybox | `skybox_file`, `rotation`, `sun_from_brightest`, `brightness` | — / 0…360° / bool / 0…2 | `r_skyBox*` | strings |
| Tonemap | `tonemap_highlights`, `tonemap_shadows` | 0…1 | ganhos `3,5` e `0,7` | `ToneMapping.glsl:1196-1205` |
| Qualidade | `atmosphere_quality` | draft / medium / high / ultra | 80–120 segmentos de nuvem; 5–14 passos de luz | `:1464-1481` |
| Depuração | `histogram_debug` | bool | overlay 64 bins | `:1213-1245` |

### 7.3 Defaults que **não** estão no binário

O registro de CVars guarda nome + descrição, **sem valores default** (`renderer.strings.txt:252845-252945`). Portanto: **todo default numérico da tabela §7.1/7.2 marcado "—" é desconhecido**; os valores do `SPEC-ATMOSFERA.md §3` eram sugestões e continuam sendo sugestões do Hestia (não do Enscape). Não inventar "default = X do Enscape".

### 7.4 Correções de faixa/semântica

1. **`adaptation_speed`** não é em `1/s`: entra como fator de retenção por frame em `mix(alvo, anterior, a)` (`AutoExposure.glsl:822-827`). Se o Hestia quiser expor em `1/s`, converter (`a = exp(−dt/τ)`) e documentar.
2. **`exposureBrightness` (auto)** não é um alvo em 0,05…0,95 visível no shader: o alvo vem do histograma; o campo entra como escala (`:849`) **ou** como EV fotográfico no outro ramo (`:845`). Expor como **compensação EV** e calibrar.
3. **`contrails`** muda uma permutação (`NUM_PLANES`), default 8; limitar a 0…8 para não recompilar.
4. **`moon_size`**: o raio do sprite é `0,016·size` rad; a 5× a lua fica com 4,6° de raio. Faixa 0,5…5 é razoável; acima disso o sprite vira "disco de fundo".
5. **`sun_intensity`** deve escalar a **luz** (irradiância), não o disco do céu — o original mantém o disco em `1e5`.
6. **`fog`** não tem cor: a cor vem do espalhamento; expor só densidade/altura/passos (+ um `fog_color_tint` opcional do Hestia).

---

## 8. Proposta de implementação original (Rust + WGSL)

Nada abaixo é cópia: as equações são as da literatura pública (Rayleigh/Mie/ozônio, Beer–Lambert, Cornette–Shanks, HG, ACES) e a arquitetura é nossa.

### 8.1 Princípios

1. **Zero assets proprietários.** LUTs geradas em compute no boot; ruído 3D procedural (Worley+Perlin) cacheado em disco do próprio Hestia; `weather`/`cirrus` procedurais (nosso ruído fBm em 512²/1024²).
2. **Determinismo:** `frame_index` explícito, jitter de blue-noise de 64 valores, sem TAA obrigatório para still.
3. **Qualidade por preset** (tabela §8.4) mudando resolução de LUT, passos de nuvem e taps de sombra.
4. **Unidades físicas internas** (cd/m², lux), com o **mesmo tipo de ponte** `L/scale` para o buffer HDR (escolher `scale` nossa e fixar no shader e na exposição — o original usa 30,6).
5. **Nada de "passar por Enscape":** nomes, layout de UBO e organização de arquivos são nossos.

### 8.2 Estruturas

```rust
// crates/hestia-renderer/src/atmosphere/settings.rs
// Nomes internos em snake_case; o fio canônico é camelCase em docs/render/SCHEMAS.md §1.
pub struct AtmosphereSettings {
    pub time: TimeOfDay, pub sun: Sun, pub moon: Moon,
    pub sky: Sky, pub clouds: Clouds, pub fog: Fog,
    pub exposure: Exposure, pub grade: Grade,
}
pub struct Clouds {
    pub base_m: f32, pub thickness_m: f32,   // teto 20_000
    pub coverage: f32, pub variety: f32,
    pub cirrus: f32, pub contrails: u8,      // 0..=8
    pub offset_m: [f32; 2], pub shadow: f32, // 0..1
}
```

```rust
#[repr(C)] #[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct AtmosphereUbo {
    pub planet: [f32; 4],   // R_b, R_t (km), eye_alt (km), mu_s_min
    pub ray:    [f32; 4],   // β_R.rgb (1/km), H_R (km)
    pub mie:    [f32; 4],   // β_Ms.rgb, H_M
    pub ozone:  [f32; 4],   // β_O.rgb, peak_km
    pub sun:    [f32; 4],   // dir.xyz, sun_angular_radius
    pub sun_i:  [f32; 4],   // irradiance.rgb, strength
    pub cloud:  [f32; 4],   // base, top, coverage, thickness
    pub cloud2: [f32; 4],   // variety, cirrus, contrails, offset_x
    pub cloud3: [f32; 4],   // offset_z, wind, shadow, time
    pub fog:    [f32; 4],   // base, height, density, steps
    pub expo:   [f32; 4],   // ev, target, retention, flags
    pub view:   [f32; 4],   // eye.xyz, hdr_scale
}
```

### 8.3 Passes (ordem de frame)

| # | Passe | Tipo | Formato | Quando |
|---|---|---|---|---|
| 1 | `transmittance_lut` | compute | 256×64 **R16G16B16A16F** | boot |
| 2 | `sky_view_lut` (ou `scatter_lut` 3D) | compute | 192×108 RGBA16F (ou 256×128×32) | boot / mudança de sol |
| 3 | `irradiance_lut` | compute | 64×16 HDR | boot |
| 4 | `noise3d` | compute | 128³ R8 | boot (cache) |
| 5 | `weather_map` + `cirrus_map` | compute | 512² / 1024² RGBA8 | boot |
| 6 | `cloud_shadow` | compute | 1024² R16G16B16A16F (4 τ) | 1/2 frames |
| 7 | `sky_render` | fullscreen/cubemap | RGBA16F | por frame (ou cache) |
| 8 | `aerial_fog` | compute half-res | RGBA16F | por frame |
| 9 | `fog_upsample` | fullscreen | — | por frame |
| 10 | `exposure_histogram` | compute (atomics) | 64 bins | por frame |
| 11 | `exposure_solve` | compute 1×1 | 2 buffers | por frame |
| 12 | `tonemap_grade` | fullscreen | LDR | por frame |
| 13 | `ibl_from_sky` | compute | SH9 + 128² cubemap | quando o céu "assenta" |

> **Decisão de arquitetura (nossa, diferente do original):** usar **LUT de view** (`sky_view_lut` 192×108, Hillaire-like) em vez da LUT 3D 256×128×32. Custo de boot menor, mesma qualidade para céu limpo, e a fase continua por pixel. Se a fidelidade em horários baixos exigir, trocar por 3D.

### 8.4 Presets

| Preset | LUT view | passos nuvem | passos luz | sombra | resolução céu |
|---|---|---|---|---|---|
| draft | 128×72 | 24 | 4 | 1 tap 512² | 1/2 |
| medium | 160×90 | 48 | 8 | 1 tap 1024² | 1/1 |
| high | 192×108 | 96 | 12 | 2 taps 1024² | 1/1 |
| ultra (still) | 256×144 | 160 | 16 | 4 taps 2048² | 1/1 + supersample fixo |

### 8.5 Núcleo WGSL (esboço original, curto)

```wgsl
// densidade óptica por camada (nosso formalismo, sem os tipos do Bruneton)
fn density(h_km: f32) -> vec3<f32> {
  let r = exp(-h_km / u.ray.w);
  let m = exp(-h_km / u.mie.w);
  let o = max(0.0, 1.0 - abs(h_km - u.ozone.w) / 15.0);   // tenda 10..40, pico 25
  return u.ray.rgb*r + u.mie.rgb*m + vec3(0.000650,0.001881,0.000085)*o;
}
fn phase_r(mu: f32) -> f32 { 3.0/(16.0*PI) * (1.0 + mu*mu) }
fn phase_cs(mu: f32, g: f32) -> f32 {                     // Cornette–Shanks
  let g2 = g*g;
  return 3.0/(8.0*PI) * (1.0-g2)*(1.0+mu*mu) / ((2.0+g2)*pow(max(1e-4,1.0+g2-2.0*g*mu), 1.5));
}
```

```wgsl
// nuvem: cobertura vinda do nosso weather procedural; ruído 3D trilinear
fn cloud_rho(p_m: vec3<f32>, uv: vec2<f32>) -> f32 {
  let h = saturate((p_m.y - u.cloud.x) / u.cloud.w);
  let w = textureSampleLevel(weather_tex, lin, uv).rgb;
  var cov = mix(w.b, w.g, u.cloud2.x);
  cov = saturate((cov - (1.0 - u.cloud.z + 0.5*h)) / (1.0 - (1.0 - u.cloud.z + 0.5*h)));
  cov *= vprofile(h, w.r);
  if (h <= 0.0 || h >= 1.0 || cov < 0.01) { return 0.0; }
  let mut q = p_m / (1.5*u.cloud.w);
  q.x += u.cloud2.w; q.y += u.cloud3.x;                 // offsets do vento
  let n = 1.0 - textureSampleLevel(noise3d, lin, q, 0.0).r;
  return 0.12 * mix(max(0.0, 1.0 - 2.0*w.r), 1.0, h)
       * pow(5.0*saturate((cov - 0.6*n) / (1.0 - 0.6*n)), 1.0 - h);
}
```

```wgsl
// exposição: histograma 64 bins, percentis 40/99.5, adaptação em log2
fn ev_from_avg(l: f32) -> f32 { log2(max(l,1e-6)) + 3.0 }        // 100/12.5
fn solve_exposure(ev: f32, prev: f32, a: f32) -> f32 {
  let e = 1.0/(1.2*exp2(ev));
  let ret = select(a, pow(a, 3.75), e < prev);
  return exp2(mix(log2(e), log2(prev), ret));
}
```

### 8.6 Orçamento (1080p, GPU integrada)

| Item | Alvo |
|---|---|
| LUTs + ruído (boot, cacheado) | < 500 ms |
| `sky_render` half-res com 48 passos | < 1,5 ms |
| nuvens 96 passos full-res | < 4,0 ms |
| `cloud_shadow` half-rate | < 0,7 ms |
| `aerial_fog` half-res | < 0,9 ms |
| histograma + solve + tonemap | < 0,6 ms |
| **total** | **< 7 ms** |

> **Orçamento por preset (C13).** O total de 7 ms acima é o teto do preset **`capture`** (still, sem TAA e sem
> orçamento interativo). Para a prévia, o gate F3 mede o preset **`high`** com **≤ 6 ms**; `draft` ≤ 3 ms e
> `medium` ≤ 5 ms. A tabela canônica está em `docs/render/SCHEMAS.md §3.2` e em `docs/render/schemas/budgets.json`;
> `BENCHMARK.md §5.1` cita a mesma fonte.

---

## 9. Confiança

| Afirmação | Nível |
|---|---|
| Modelo = Bruneton (60 km de atmosfera, 3 LUTs, fase por pixel) | **confirmado** |
| `R_b=6360`, `R_t=6420`, β_R, β_M, ozônio, albedo 0,1, μ_min | **confirmado** (literais em `:280-294`) |
| LUTs RGBA32F e dimensões 256×64 / 64×16 / 256×128×32 | **confirmado** (tamanho + payload) |
| `cloudShape` = 128³ R8 | **confirmado** (autocorrelação em strides 128/16384) |
| Mapeamento UV das três LUTs | **confirmado** (código) |
| Disco solar ≈ 0,52° de raio com borda suave; `0,004675` só no terminador | **confirmado** (valores) / **inferido** (intenção) |
| Fase de nuvem dual-lobe `(−0,2; 0,8)`, peso 0,7, cromática (0,9) | **confirmado** |
| 120/80 passos de nuvem; 14/5 passos de luz; 30 m | **confirmado** |
| Sombra de nuvem = 4 limiares de τ (0,5/10,2/40/80) em mapa de disco | **confirmado** |
| `NUM_PLANES` = nº de contrails (default 8) | **confirmado** |
| Cirros = 2 camadas 2D de 1024² com canais R/G | **confirmado** |
| Tonemap = ACES fit (Hill) + tweaks + WB/saturação | **confirmado** |
| Auto-exposição: 64 bins, 40/99,5 %, EV+3, +4 stops, clamp 1,5, `a^3,75` | **confirmado** |
| Escala HDR = luminância/30,6 | **confirmado** |
| Estrelas/lua vêm de textura; lua anti-solar | **confirmado** |
| `g_sunPower` não afeta o disco do céu | **inferido** |
| Qual dos 2 campos de `AutoExposureParams` é a flag de auto | **inferido** |
| Densidade/cor da névoa | **desconhecido** (shader não decodificado) |
| SH/IBL (`SkyboxLighting`) | **desconhecido** |
| Defaults numéricos dos CVars | **desconhecido** (não existem no dump) |
| Algoritmo de posição solar (SPA/HOY) | **desconhecido** (CPU) |

---

## 10. Lacunas restantes

| # | Lacuna | Impacto | Como fechar |
|---|---|---|---|
| 1 | `FogUpsample.glsl` / `FogAlphaBlend.glsl` / `FogLib.glsl` não decodificados → densidade, cor, blend e sombras da névoa | **alto** (aerial é 1 dos 4 pilares) | decodificar esses 3 (mesmo codec); extrair `FogParams.vec2` não usado e a exponencial de altura |
| 2 | `SkyCache.glsl` (composição do céu em cubemap + `DOMINANT_FRAME`) | médio | decodificar; observar que a base já é `alpha` como máscara |
| 3 | `SunGlare.glsl` / `SunGlareVisibility.glsl` → tamanho/curva do glare e visibilidade do disco | médio (sol "bonito") | decodificar; calibrar por captura |
| 4 | `SunOcclusion.glsl` (como o disco vira 1×1 RGB) | baixo | decodificar |
| 5 | `CloudShadowAa.glsl` (ping-pong `NewMap`/`History`, jitter temporal) | médio | decodificar; ou adotar nosso TAA próprio |
| 6 | `SkyboxLighting.glsl` (ordem do SH, convolução, `BrdfLookupTable`) | médio (IBL/reflexos) | decodificar |
| 7 | `HorizonPlate.glsl` (convenção vertical do `uv.y`) | baixo | decodificar ou calibrar visualmente |
| 8 | Passe que constrói o histograma (pesos, clamp, tratamento de céu) | médio | decodificar `AutoExposureHistogram`/`HistogramPrefetch` |
| 9 | Defaults numéricos de todos os CVars | médio (UX) | executar o Enscape e ler `GetCVar` (ou dump de config) |
| 10 | `g_sunPower`/`g_moonPower`: onde entram (luz direta, sky LUT, exposição) | médio | Ghidra/execução |
| 11 | Posição solar (SPA vs NOAA) e `trueNorth` | baixo (<0,5°) | comparar `GetSunPosition` com SPA |
| 12 | Validação visual (sem Windows/Wine) | **alto** | capturas da matriz do `SPEC-ATMOSFERA.md §5.2` |

---

## 11. O que NÃO copiar

1. **Não copiar shader, nem trechos.** Este documento descreve **comportamento e números**; os arquivos decodificados ficam em `/tmp/opencode/f09/dec/` e **não** entram no repositório.
2. **Não reproduzir a estrutura do dump** (`#pragma alreadyincluded`, esquema `#line N F`, arquivos `*_Interface.glsl`, ofuscação `EX_<hash>`, `binding = auto`). Isso é detalhe do pipeline de build da Enscape.
3. **Não reutilizar os assets** (`transmittance.raw`, `inscatter.raw`, `irradiance.raw`, `cloudShape.raw`, `weather/cirrus/curl`, `nightsky`, `moonTexture`, `Horizons/*`). As LUTs do Hestia são **geradas em runtime**; as texturas, procedurais.
4. **Não copiar a ordem exata da cadeia de pós** como "design": o `*2,0` no ACES, a compressão de cromaticidade em XYZ, o tweak shadows/highlights e o auto-contraste em sRGB são *hacks* de produto. No Hestia: implementar ACES-fit como **uma** opção de curva, com nossos próprios parâmetros e sem os hacks (ou com hacks equivalentes, se a paridade visual exigir, decidido por medição).
5. **Usar da spec apenas:** constantes físicas públicas, mapeamento de LUT (matemática padrão), contagens de amostras, semântica dos parâmetros e faixas — tudo reescrito do zero, com atribuição de que foi **derivado por análise estática** do produto e validado por comparação de imagens.
6. **Não chamar nada de "Enscape-compatible"** nem usar os nomes de CVar como API pública do Hestia; os nomes acima são apenas mapa de equivalência interno.
7. **Não redistribuir** `solid_full.bin`, os `.raw`/`.ktx2` extraídos nem os MD5 do `SHADER-CODEC.md`.

---

## Anexo A — Índice de referências por arquivo

| Arquivo (decodificado) | Linhas úteis | Conteúdo |
|---|---|---|
| `AtmosphereLib.glsl` | 137-144 | constantes globais (R, câmera 50 m, 1e3, limiares de sombra) |
| | 154-191 | UBO + bindings + dimensões das LUTs |
| | 280-296 | **parâmetros físicos completos** |
| | 303-459 | geometria, UVs, fases, empacotamento 3D |
| | 461-578 | irradiância, fetch, radiância |
| | 634-679 | luminância/iluminância (683 e integral fotópica) |
| | 684-777 | nuvens: HG, ray-sphere, perfil, densidade |
| `SkyAtmosphere.glsl` | 1464-1491 | qualidade (passos), fase, ambiente, limiares |
| | 2273-2295 | `SkyAtmosphereParams`, Lua/estrelas, shadow map |
| | 2297-2317 | vertex (screen vs cubemap), horizon plate lighting |
| | 2332-2335 | `NUM_PLANES` (nº de contrails) |
| | 2455-2500 | contrails procedurais |
| | 2503-2588 | sombra de nuvem, marcha de luz, fases |
| | 2590-2630 | horizon plate, solo, setup |
| | 2632-2680 | **marcha de nuvens** |
| | 2682-2712 | cirros (+contrails, AA de sombra) |
| | 2714-2748 | hacks de transparência, air after clouds, noite, **disco solar** |
| | 2770-2815 | main (modos, checkerboard, clamp/30,6) |
| `CloudShadow.glsl` | 1912-1952 | passe de sombra: 100 passos, 4 limiares |
| `Fog.glsl` | 1377 | `COLOR_GLSL` (escala 30,6) |
| | 6440-6520 | `SectionPlanesParams` |
| | 9888-10002 | **main**: recorte da laje, jitter, visibilidade, saída |
| `ToneMapping.glsl` | 641-664 | ACES-Narkowicz (helper) |
| | 706-712 | sRGB encode |
| | 851-859 | WB + saturação |
| | 1039-1076 | histograma (64 bins, 0,03, 0,556) |
| | 1159-1205 | dither, matrizes ACES, fit, shadows/highlights |
| | 1294-1321 | **cadeia de pós completa** |
| `AutoExposure.glsl` | 635-657 | conversões EV (100/12.5, 1/(1,2·2^EV), clamp 1,5) |
| | 662-723 | bins e percentis |
| | 806-855 | **solve**: média 40-99,5 %, boost, adaptação |
| `SimplexNoise.glsl` | 3-22 | simplex 2D puro (consumidores fora destes arquivos) |

## Anexo B — Números de bolso para calibração

| Grandeza | Valor |
|---|---|
| céu claro no zênite (estimativa de literatura, meio-dia) | ~5 000–9 000 cd/m² → 160–290 no buffer |
| disco solar | `1e5` (pré-exposição) → 3 268 no buffer |
| escala de exposição para cinza 18 % | `EV = log2(L)+3`, `exp = 1/(1,2·2^EV)` ⇒ `L=0,18 → exp≈0,58` |
| *boost* noturno máximo | +4 stops (abaixo de EV 2, `smoothstep(2;−1)`) |
| lua cheia (sprite) | `min(15; 3658/size²)` no buffer |
| teto de nuvens | 20 km (raio 6380 km) |
| trilhas de avião | ~10 km (plano em `R+10 km`) |
