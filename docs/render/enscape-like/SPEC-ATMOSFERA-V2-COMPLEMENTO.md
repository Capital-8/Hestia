# SPEC-ATMOSFERA-V2 — COMPLEMENTO (névoa, sky cache, glare, IBL, horizonte)

> **STATUS: NORMATIVO para atmosfera (C01) — prevalece sobre a V2 onde divergir.** A V2 continua normativa no que
> este documento não corrige. Para a forma dos settings vale `docs/render/SCHEMAS.md §1`.
>
> **Task:** F0.11 (complemento da atmosfera)
**Data:** 2026-11-20
**Branch:** `feat/render-enscape-like`
**Alvo:** pacote Solid do Enscape 4.21.0.1088 (`/tmp/opencode/enscape/solid_full.bin`), decodificado com o codec do `SHADER-CODEC.md` (§4.1).
**Escopo:** fecha as lacunas 1–8 do `SPEC-ATMOSFERA-V2.md` §10 na parte que é resolvível por leitura de shader. **Nenhum shader foi copiado** para o repositório; descrevem-se comportamento, constantes e custo.

**Convenções**

| Marca | Significado |
|---|---|
| **[C]** | confirmado no texto do shader decodificado |
| **[I]** | inferência a partir de assinatura/uso (não há literal provando) |
| **[?]** | não resolvível sem CPU (Ghidra) ou execução |
| `arquivo:linha` | linha do **texto decodificado** (mesma convenção do `SHADER-CODEC.md` §5.2). Para `Fog.glsl` e `SkyAtmosphere.glsl` a numeração é a de `/tmp/opencode/f09/dec/`; para os demais, a de `/tmp/opencode/f011/dec/` (idêntica em conteúdo) |
| `EX_<id>` | identificador ofuscado do dump; citado só quando necessário para localizar a linha |

---

## Resumo executivo

1. **A névoa não tem cor própria.** (`Fog.glsl` → `FogUpsample.glsl` → `FogAlphaBlend.glsl`). O primeiro passe, half-res, produz apenas a **visibilidade solar média** ao longo do segmento (marcha de N passos sobre o shadow map CSM) e `sqrt(depth)`. A cor sai no segundo passe como `sunColor · fase · (1−T) · vis^0,85`, onde `sunColor = 25 × média de 16 amostras da LUT de céu num anel de 0,01–0,1 rad de elevação` — ou seja, **a névoa é literalmente "céu do horizonte × sol"**, com um piso ambiente de `0,004`. `(1−T)` vem de uma **integral analítica** de densidade exponencial em altura, não da marcha. **[C]**
2. **Slab + altura exponencial são coisas distintas**: `[base, base+espessura]` recorta o segmento; a densidade é `σ(h) = σ₀·e^(−k(h−base))`. Os quatro números vivem num `vec4` do UBO (`σ₀, espessura, base, 1/H`); o mapeamento a partir dos CVars de UI é CPU. **[C]** para o shader, **[?]** para o mapeamento.
3. **O "sky cache" é reprojeção por direção, não por posição.** `SkyCache.glsl` reamostra o céu do frame anterior com a **view-proj anterior aplicada a um vetor `w=0`** — logo, translação de câmera não desloca o céu (sem paralaxe). O céu novo é renderizado em **1/4 de resolução** (1/16 dos pixels) com **sub-pixel de 4×4 girando a cada frame** (ciclo de 16 frames) e `alpha=1` como máscara de validade. **[C]**
4. **Glare = 24 "ghosts" declarativos** (`sunGlare.xml`, dentro do pacote), desenhados como billboards aditivos, multiplicados por uma visibilidade de disco (64 amostras de profundidade em 1×1) e por uma oclusão 1×1 que **não é só geométrica**: inclui transmitância atmosférica, cobertura do horizonte plate e **profundidade ótica de nuvem com 500 passos**. **[C]**
5. **IBL não usa SH.** O céu vira um **cubemap pré-filtrado de 7 mips** (512²): mip 6 = difusa (128 amostras por cosseno), mips 1–5 = GGX com 32 amostras + tabela de LOD por amostra; `lod = √roughness · 5`, `roughness = (lod/5)²`. A biblioteca de SH (9 coeficientes) existe, mas serve à **oclusão alfa** de objetos, não ao céu. **[C]**
6. **Horizonte**: `uv.x = rot + atan2(x,z)/2π`, `uv.y = 0,455 − 2·asin(y)` — a convenção da V2 estava **certa**. A oclusão total da placa é `alpha ≥ 0,95`; abaixo do horizonte a placa é "esparramada" da linha do horizonte com `saturate(−y − 0,2)/0,8`. **[C]**
7. **Defaults**: o binário não guarda defaults de CVar, mas `Enscape.Settings.dll` traz um **preset de exemplo** completo (76 campos) com a **escala real da UI em %**: `FogHeight 70`, `SunPower 80`, `CloudDensity 50`, `CloudContrails 2`, `CloudX/Y 5000`, `Bloom 15`, `Lensflare 50`, `Sun/Moon 100`, `ColorTemperature 6600`. **Não** é o default de fábrica (é um preset embutido), mas é a única evidência numérica disponível. **[C]** para os valores, **[I]** para "aproxima o default".
8. **11 lacunas das 12 da V2 §10 ficam fechadas ou parcialmente fechadas**; restam o mapeamento CPU (UI%→UBO), a posição solar e a validação visual.

---

## 1. Névoa

### 1.1 Cadeia de passes

```
DepthTex (full) ─┐
                 ├─ Fog.glsl            (half-res, N passos)  → FogHalfRes = (vis.rgb, sqrt(d))
FogParams ───────┘
                        ↓
 DepthTex (full) + FogHalfRes + FogUpsampleParams
                 ├─ FogUpsample.glsl      (full-res, analítico) → (inscatter.rgb, T)
                        ↓
 DepthBuffer + FragmentDepths + Background
                 └─ FogAlphaBlend.glsl    (full-res, resolve estocástico) → cena composta
```

Bindings e assinaturas: `FogUpsample.glsl:2244-2248` (`SunOcclusionTex`, `DepthTex`, `FogHalfRes`, `FogUpsampleParams`), `FogAlphaBlend.glsl:1318-1326` (`FogTex`, `Background`, `DepthBuffer`, `FragmentDepths` r32ui, `FragmentAlpha`). **[C]**

### 1.2 Passe 1 — `Fog.glsl` (marcha de sombra, half-res)

| Item | Valor | Ref |
|---|---|---|
| Resolução | meia em cada eixo; lê `DepthTex` em `pixel*2` | `Fog.glsl:9892` |
| Laje de névoa | `[base, base+espessura]` vinda de `params.fog` (`vec2`); `t0`/`t1` por interseção do raio com os dois planos horizontais | `Fog.glsl:9910-9911` |
| Recusa precoce | se a superfície está **antes** da laje, ou a laje está atrás → grava `vec3(1)` (nenhuma atenuação) e `sqrt(depth)` | `Fog.glsl:9912-9917` |
| Passos | `params.stepCount` (`uint`), `1/N` por passo | `Fog.glsl:9934`, `:9936` |
| Dither | matriz **Bayer 8×8** ordenada (0, 32, 8, 40, 2, …)/64 + deslocamento temporal por frame | `Fog.glsl:1713`, `:9932` |
| Sombreado por passo | `shadowAtPoint(p)` = shadow map CSM (cascata escolhida por pixel) | `Fog.glsl:9939-9941` |
| Variantes | `TRACE_ALL_SHADOWS` (ray query global), `SAMPLE_CONE` (cone por passo, semente `seed·N + i`), `COLORED_SHADOWS` (tinta o termo), `PAPER_MODEL_MODE` | `Fog.glsl:9939-9988` |
| Saída | `vec4(média da visibilidade solar .rgb, sqrt(depth))` × `SunOcclusionTex(0,0).rgb` | `Fog.glsl:9995`, `:9997` |

Detalhe importante: **o buffer half-res não guarda cor nenhuma** — só a visibilidade solar média (0…1 por canal) e a profundidade comprimida. **[C]**

O `COLORED_SHADOWS`/`SAMPLE_CONE` são permutações de qualidade: no modo cone, cada passo sorteia uma direção dentro de um cone (amostra de área), o que **suaviza a penumbra da névoa sem aumentar passos**. **[C]**

### 1.3 Passe 2 — `FogUpsample.glsl` (o modelo físico da névoa)

**Estrutura do UBO** (`FogUpsample.glsl:2249-2252`, struct `EX_3630655620522708308`):

| Campo | Papel | Evidência |
|---|---|---|
| `vec3 camPos` | posição da câmera (m) | `:2339` |
| `float X` | escalar de intensidade solar do UBO (sem CVar visível) **[?]** | `:2272` |
| `vec4 fog` | `.x = σ₀ [1/m]`, `.y = espessura [m]`, `.z = base [m]`, `.w = k = 1/H [1/m]` | `:2341-2342`, `:2359`, `:2366` |
| `int frame` | fase do dither 2×2 (temporal) | `:2313` |
| `float rotation` | rotação do horizon plate | `:2330` |

**Densidade e integração.** A densidade é exponencial em altura a partir da **base da laje**:

```
σ(h) = σ₀ · exp(−k · (h − base))          k = 1/H
OD   = |p1 − p0| · exp(−k·(y0 − base)) · (1 − exp(−k·Δy)) / (k·Δy)
T    = exp(−σ₀ · OD)
```

O caso `|Δy| < 1e-3` cai no limite `(1−e^{−t})/t → 1` (guardado por `+1e-9`). **[C]** — `FogUpsample.glsl:2359-2366`.

Ou seja: **a marcha de N passos de `Fog.glsl` só resolve sombra**; a extinção do meio é analítica no passe de upsample, o que é barato e sem banding. **[C]**

**Fase.** `mix(HG(μ, −0,2), HG(μ, 0,7), 0,5)` — os mesmos dois lóbulos das nuvens, mas com peso **0,5** (nuvens usam 0,7). HG normalizada por `1/4π`. **[C]** — `FogUpsample.glsl:2356`, definição em `:1797-1800`.

**Cor do sol para a névoa (feita no vertex shader, uma vez por quad).** **[C]**

| Passo | Valor | Ref |
|---|---|---|
| Acumulador | inicia em `vec4(10)` (`.xyz` = 10 e `.w` = 10 — viés + proteção contra divisão por zero) | `:2261`, `:2262` |
| Anel de amostragem | 16 direções, `azimute += 0,4 rad`, elevação `mix(0,1; 0,01; min(1, sunDir.y·10))` (0,6°–5,7°) | `:2263-2264` |
| Fonte | `getSkyLuminance(...)` da LUT de céu | `:2267` |
| Escala | `25,0 × toBuffer(média)` | `:2271-2272` |
| `toBuffer` | `clamp(x/30,6, 0, 65504)` | `:1986-1989` |
| `.w` | `X × SunOcclusionTex(0,0).w` (fade do sol no horizonte) | `:2272` |

Consequência de projeto: **o tom da névoa acompanha o céu do horizonte de graça** (pôr do sol alaranjado, meio-dia azulado), sem nenhum parâmetro de cor. **[C]**

**Upsample bilateral (half → full).** 4 taps num padrão em cruz **rotacionado por fase 2×2 + frame**, com peso de profundidade `exp2(−1e4·|d_full − d_tap|)` (o `1e4` é praticamente um teste de igualdade em NDC); `d_tap` é reconstruído de `w²`. **[C]** — `:2313-2324`.

**Recorte da laje e laço.** O segmento marchado é exatamente `[camera, superfície] ∩ [base, topo]`; se a superfície está antes da laje → `vec4(0,0,0,1)` (nada de névoa). **[C]** — `:2338-2354`.

**Profundidade falsa para o céu.** Se o pixel é `FAR`:
- com `HORIZONPLATE`: `depth = −100 m` quando `dir.y < 0`, senão `mix(−12 000 km, −100 m, saturate(1,1·plate.alpha))`. As constantes `−12000e3`, `−100`, `1,1` estão em `FogLib.glsl:3-5`; uso em `FogUpsample.glsl:2331`. **[C]**
- sem placa: `−12 000 km` (`:2334`).
- com `SKIP_FAR_PLANE` definido: pixel de céu **não recebe névoa** (`vec4(0,0,0,1)`) — `:2303-2309`.

**Saída (premultiplied):** **[C]** — `:2376-2380`

```
rgb  = vis^0,85 · fase · (1 − T) · sunColor.rgb · sunColor.w
     + 0,004 · (1 − T) · sunColor.rgb · saturate((d − 20)·0,05)
a    = T_atmo.g · T
```

- `vis^0,85` **clareia** a visibilidade (gama < 1): névoa em penumbra não fica preta.
- O segundo termo é um **piso ambiente** de 0,004 que entra linearmente dos 20 m aos 40 m. É o único termo não direcional da névoa. **[C]**
- Em pixel de céu, `T_atmo` é a transmitância da atmosfera naquele trecho (LUT), o que escurece a névoa vista contra o céu rasante. **[C]** — `:2368-2375`.
- `alpha` usa só o **canal G** da transmitância atmosférica (`:2380`) — aproximação de "cinza".

### 1.4 Passe 3 — `FogAlphaBlend.glsl` (resolve e composição)

| Item | Comportamento | Ref |
|---|---|---|
| Un-premultiply | `cor = rgb / (1 − a)` | `:1369` |
| "tau" efetivo | `tau = −ln(a) / d`, com `d` = distância até a primeira superfície (limitada ao fim da laje) | `:1368`, `:1355-1358` |
| **Clamp de extinção** | `tau ≤ mix(1e-3, 5,0, 1 − e^{−5e-4·d})` — ou seja, **até 5 m⁻¹** a partir de ~12 km, `1e-3` a 0 m | `:1363-1365` |
| Jitter de resolve | 1 tap de `PoissonDisk48`, índice `(hash + 31·frame) mod 48`, amplitude `0,0075·(1−a)` (≈0,75 % da tela), corrigido pelo aspecto/FOV | `:1379-1384` |
| Peso edge-aware | `smoothstep((1−a_tap)·0,75, (1−a_tap), (1−a_center)·0,6)` — escolhe entre o tap jitterado e o central | `:1388-1390` |
| Composição | `out = bg·T + inscatter`, com `T = exp(−tau·d)` | `:1408`, `:1429-1432` |
| Camadas alfa | `FragmentDepths` (r32ui, float por bit-cast) + permutações `BEHIND_FIRST_LAYER`, `EXPORT_ALPHA_LAYER`, `ON_TOP_OF_ALL` | `:1346-1347`, `:1391-1399`, `:1409-1416` |
| Modo "sem camada" | quando `FragmentDepths == 0`, faz só a mistura com o tap jitterado | `:1402-1406` |

O `31·frame` no índice do Poisson é o que transforma o resolve num **acumulador temporal de 48 fases** (2,4 s a 20 fps, ~0,8 s a 60 fps). Sem TAA própria, é o mecanismo que evita ver o padrão de 4 taps do upsample. **[C]** para o mecanismo, **[I]** para a leitura de "acumulador".

O clamp `5 m⁻¹` é um **anti-ghosting**: impede que uma amostra half-res com profundidade errada escureça uma parede próxima. É um hack de produto, não física. **[C]**/**[I]**

### 1.5 Relação com `Fog.glsl` — resumo

| Pergunta | Resposta |
|---|---|
| Onde está a densidade? | `σ₀` e `k=1/H` no `vec4 fog` de `FogUpsampleParams`; `Fog.glsl` **não** usa densidade (só recorta e marcha sombra) |
| Onde está a cor? | Não existe: `sunColor = 25 × céu do horizonte` + fase HG + piso 0,004 |
| Onde estão as sombras? | `Fog.glsl` (CSM por passo) → média em `vis.rgb`; `FogUpsample` aplica `vis^0,85` |
| Onde está o blend? | `FogAlphaBlend` (`bg·T + inscatter`, com resolve estocástico e clamp de tau) |
| Há cor de névoa configurável? | **Não** — nenhum CVar e nenhum uniform. A V2 §7.4 item 6 está correta |

---

## 2. Sky cache

### 2.1 Produtor — `SkyAtmosphere.glsl`

| Modo | Amostragem | Ref |
|---|---|---|
| `SKY_SCREEN` + `FULL_SKY_UPDATE` | `pixel = fragCoord` (resolução cheia), sem máscara | `SkyAtmosphere.glsl:2781-2784` |
| `SKY_SCREEN` sem `FULL_SKY_UPDATE` | `pixel = fragCoord·4 + max(0, params.offset)`; UV por `(pixel+0,5)/tela` | `:2786-2789` |
| Geometria na frente | `pixOutput = vec4(0)` e `return` (só quando `offset != (−1,−1)`) | `:2796-2800` |
| `MARK_VALID_PIXELS` | `pixOutput.a = 1,0` | `:2801-2803` |

**Correção de leitura da V2 §6/§1.7:** não é "renderiza 1 pixel a cada 4×4 num buffer cheio". O alvo `SkyScreenTex` é **1/4 da tela em cada eixo**; o shader roda em **todos** os pixels desse alvo (1/16 do custo cheio) e cada um amostra uma posição **dentro do bloco 4×4** correspondente, dada por `offset` (0…3). `offset` gira a cada frame → em 16 frames todo pixel de tela recebe uma amostra nova. **[C]** (`:2786`, e o consumo em `SkyCache.glsl:922-924` com `coord/4`).

### 2.2 Compositor — `SkyCache.glsl`

Bindings: `LastSkyCache`, `SkyScreenTex`, `Skybox` (cube), `DepthTex` (só em `DOMINANT_FRAME`) — `:884-889`. UBO `{mat4, vec2, ivec2}` — `SkyCache_Interface.glsl:54-59`.

| Campo | Significado | Evidência |
|---|---|---|
| `mat4` | **view-proj do frame anterior**, aplicada a uma **direção** (`w=0`) | `:929-931` |
| `vec2` | tamanho do `LastSkyCache` (usado para clampar e escalar UV) | `:948` |
| `ivec2` | `offset` corrente; `(−1,−1)` = atualização cheia | `:903-904` |

Fluxo (`:900-951`):

1. **`offset == (−1,−1)`** → cópia direta de `SkyScreenTex` (caminho de `FULL_SKY_UPDATE`), `alpha = 1`. `:904-909`
2. **Cubemap:** `skybox = textureLod(Skybox, −dir, 0)`. Sem `HORIZONPLATE`, **hemisfério superior sempre usa o cubemap** e retorna; com placa, esse atalho é desligado. `:912-919`
3. **`DOMINANT_FRAME`:** se `depth == FAR` **e** `coord % 4 == offset`, copia o pixel fresco de `SkyScreenTex[coord/4]`. `:922-926`
4. **Reprojeção:** `p_prev = mat4_prev · vec4(dir, 0)`; `uv = clipToUV(p.xy / p.w)`; se `uv` fora de [0,1] **ou** `w > 0` (atrás):
   - sem `DOMINANT_FRAME` → `skybox`;
   - com `DOMINANT_FRAME` → busca `SkyScreenTex` deslocado de `0,25·(offset−1)/T`, **divide por alpha** (un-premultiply) e faz `mix(skybox, fresco, alpha)`. `:929-944`
5. **Caso normal:** amostra `LastSkyCache` em `size·uv`, com clamp de meio texel. `:948-949`

**Por que não há paralaxe:** o vetor é `w=0`, então a translação da câmera é anulada; só rotação reprojeta. É exatamente o comportamento desejado para um céu "no infinito". **[C]**/**[I]**

**Custo:** 1 passe fullscreen, ≤ 3 fetches (LastSkyCache **ou** SkyScreenTex+Skybox), sem laço. O gasto real é do produtor (1/16 de tela). **[C]**

### 2.3 Ritmo e modos

| Controle | Efeito | Evidência |
|---|---|---|
| `r_screenSpaceSky` | "Draw high quality sky in screen space every frame. If false, draw once into skybox cubemap." | `renderer.strings.txt:253105` (nome em `:253104`) |
| `r_skyboxUpdateInterval` | "Fraction of a second that has to pass until a next skyupdate occurs" | `renderer.strings.txt:253139` (nome em `:253130`) |
| `r_cubeGenerateLookups` | gera os vetores de convolução do cubemap | `renderer.strings.txt:253128` |

---

## 3. Sun glare e oclusão

### 3.1 A configuração do glare é um asset, não um parágrafo de código

`sunGlare.xml` (4.170 B, dentro do pacote) declara **24 `<Ghost>`**. Campos: `colorR/G/B` (já em unidades de cena, sem exposição), `positionOnAxis`, `scale`, `visibilityDuration`, `flareTex` (índice), `occluderScale`, `occluderPositionOnAxis`, `occluderTex` (índice).

| Grupo | `positionOnAxis` | `scale` | Cor (R,G,B) | `flareTex` | Papel |
|---|---|---|---|---|---|
| Núcleo (7) | 0 | 0,2 → 2,0 (×~1,5 por passo) | 30 000 → 300 (cinza) | 2 | halo concêntrico; brilho cai ~2× por passo |
| Fantasmas internos | 0,45–1,28 | 0,08–0,55 | tintas (roxo/verde/rosa) | 0 | ghosts entre o sol e o centro |
| Fantasmas externos | 1,5–3,2 | 0,3–0,6 | escuras | 0 | cauda do eixo |
| Do lado do sol | −0,2 / −0,4 | 0,5 / 0,7 | escuras | 0 | "pré-ghosts" |

`visibilityDuration` ∈ {0,4; 0,45; 0,8; 1,0} = **tempo de fade** de cada ghost (segundos) — é o que faz o glare "acender" suavemente ao sair de trás de um prédio. **[C]** (`sunGlare.xml:3-31`)

### 3.2 Visibilidade do disco — `SunGlareVisibility.glsl` (1×1)

| Item | Valor | Ref |
|---|---|---|
| Amostras | **64** | `:1061` |
| Padrão | disco de raio `9,0 × raio_do_disco_solar_em_NDC`, corrigido por aspecto | `:1067` |
| Teste | `depth(uv) == FAR` → conta como visível | `:1069` |
| Saída `.z` | fração visível (0…1) | `:1076` |
| Saída `.xy` | **centroide** das amostras visíveis, codificado `((c − sunPos)/0,05 + 1)/2` | `:1078` |

Ou seja: além de "quanto do disco está visível", devolve **para onde o brilho "puxa"** quando metade do sol está atrás de um objeto. Esse deslocamento vira jitter de tela no passe de glare. **[C]**

### 3.3 Desenho — `SunGlare.glsl`

| Item | Valor | Ref |
|---|---|---|
| Normalização cromática da oclusão | `sunOcclusion /= (1,0; 0,85; 0,75)` | `:950` |
| Visibilidade do billboard | `GlareVisibility.z × cor(ghost) × sunOcclusion` | `:954` |
| Meia-largura | `0,35` (NDC) `× Scale` | `:955`, `:964` |
| Jitter de tela | `±5 %` de NDC a partir do centroide (`(G.xy·2−1)·0,05`) | `:952-953`, `:969` |
| `FIXED_ROTATION` | billboard orientado por `cross((1,0,0), sunDir)` — alinhado ao horizonte | `:956-960` |
| Fragmento | `max(0, linear(flareTex) · occluderTex) × glareVisibility` | `:981-983` |
| Linearização | `pow(x, 2.2)` | `SkyAtmosphere.glsl:1283-1286` (mesma função) |

`occluderTex` é uma textura pequena com o **recorte** do que está na frente do sol (silhueta), amostrada por `occluderUv` derivado do mesmo quad — é o que faz o glare ser "comido" pelas bordas do prédio, não só sumir. **[C]** para a amostragem, **[I]** para o papel.

### 3.4 Oclusão solar 1×1 — `SunOcclusion.glsl`

Um thread (compute `local_size 1` ou fragment 1×1) grava `RGBA16F` (`:2089-2093`, `:2103`).

```
sunOcclusion.xyz = smoothstep(0, 0.05, sunDir.y)                 // fade do sol baixo (2,9°)
                 × T_sun(camera→sol)                              // LUT de transmitância
                 × (1 − horizonPlate.a @ mip 2)                   // montanha occlude
                 × exp(−0,3 · OD_nuvem)                            // se não for CLEAR_SKY
sunOcclusion.w   = smoothstep(0, 0.01, sunDir.y)                  // fade fino (0,57°)
```

| Termo | Valor | Ref |
|---|---|---|
| Fade grosso | `smoothstep(0; 0,05; sunDir.y)` | `:2053-2055`, `:2066` |
| Fade fino (`.w`) | `smoothstep(0; 0,01; sunDir.y)` | `:2097` |
| Placa | `1 − texLod(HorizonPlate, uv, **2**)` | `:2063` |
| Nuvem | **500 passos** de densidade; jitter de cone `0,1·(i/N)`; extinção `0,3` | `:2042`, `:2043-2051`, `:2048` |

**É a passagem mais "cara por pixel" do pacote** — 500 avaliações de densidade de nuvem — mas roda em **1 pixel**. **[C]**

Consumidores: `SunGlare` (.xyz), `Fog.glsl:9995` (.xyz), `FogUpsample:2272` (.w como fade), `HorizonPlate` lighting (.xyz). **[C]** — `SunGlare.glsl:949`, `Fog.glsl:9995`, `FogUpsample.glsl:2272`, `SkyAtmosphere.glsl:2321`.

`r_sunOcclusion` **não** liga/desliga esse passe: é "Toggle drawing sun occlusion", um overlay de depuração (`renderer.strings.txt:253628`, nome em `:253627`).

### 3.5 Bloom

O bloom não está nestes shaders: entra no fim da cadeia de pós (`ToneMapping.glsl:1290-1292` na V2). O passe de blur é `BlurDownsample`/`BlurUpsample` (não analisados nesta task). **[C]**/**[?]**

---

## 4. Skybox, IBL e horizonte

### 4.1 Como o céu vira IBL

**Não vira SH.** O IBL é um **cubemap pré-filtrado** consumido por `SkyboxLighting.glsl` num passe fullscreen sobre o G-buffer.

`SkyboxLighting.glsl` (deferred, por pixel):

| Termo | Fórmula | Ref |
|---|---|---|
| Difusa | `mix(LOD6(bentN), LOD6(−bentN), 0,25)` | `:2712` |
| Normal "dobrada" | `mix(N, V, clamp((NdotV·a + b)·ρ, 0, 1))`, `a = 1,02341ρ − 1,51174`, `b = −0,511705ρ + 0,755868` | `:2080-2086` |
| Ambiente do UBO | `params.vec3 · (N.y + 1,5)` (0,5 embaixo → 2,5 em cima) | `:2713` |
| Difusa final | `(1−metal)·AO·albedo·kD·(irrad + ambiente)` | `:2714` |
| Especular | `LOD(sqrt(ρ)·5)(dir dominante)` | `:2717-2718`, `:1850-1852` |
| Direção dominante | `mix(N, R, clamp(1−ρ,0,1)·(sqrt(1−ρ)+ρ))` | `:2074-2078` |
| AO especular | `saturate(pow(NdotV + AO, 2^(−16ρ−1)) − 1 + AO)` | `:2107-2109` |
| Clearcoat | ramo próprio com `F0 = 1` e `mix` por `smoothstep(0,04; NdotV)` | `:2723-2726` |
| Saída | `× params.float` (intensidade/exposição) | `:2733` |

**Cubemap:** 7 mips (LOD 0…6, `:1828`). Difusa = **mip 6** (o último; com base 512² são 8×8 texels por face). Especular = `lod = √ρ · 5`; inverso `ρ = (lod/5)²` (`CubeFilter.glsl:662-665`). Um mapeamento **não físico** (o correto seria ~`ρ^0,5` sobre a variância da BRDF), mas barato — bom exemplo do que **não** copiar cegamente.

### 4.2 Construção — `CubeFilter.glsl` + `cubePreprocess.glsl`

| Mip | Como é gerado | Amostras | Ref |
|---|---|---|---|
| 0 | cópia (`MIP_0`) | — | `CubeFilter.glsl:1769-1771` |
| difusa (6) | cosseno-ponderada, fonte em `LOD = log2(size) − 4` (512→5) | **128** | `:1671-1685` |
| 1–5 | GGX importance sampling, tabela de **32 LODs por amostra** e normalização por mip `[0,0315519; 0,0354952; 0,0419859; 0,0512699; 0,0606061]` | 32 | `:1664-1669`, `:1688-1705` |
| 1–5 (alta qualidade) | GGX + estimativa de mip por amostra | 32 | `:1707-1730` |
| referência/ground truth | GGX sem estimativa | **4096** | `:1735-1758` |

`cubePreprocess` faz o downsample de mip com **kernel gaussiano separável de 7 taps** `[0,0519907; 0,0547121; 0,0564128; 0,0569914; …]` ou **dual filtering** de 5 taps `(4·s0 + 4 cantos)/8`; aplica uma **matriz de rotação** e um multiplicador de brilho por mip; satura em `65504` (máximo de half). **[C]** — `cubePreprocess.glsl:1186`, `:1207-1216`, `:1234`.

Resolução default: `CUBE_RESOLUTION_SQ = 512` (`CubeFilter.glsl:1288`).

### 4.3 SH: existe, mas não é do céu

`SphericalHarmonics.glsl` implementa **9 coeficientes** (`:3`) com a base de Ramamoorthi (`c0..c4 = 0,282095; 0,488603; 1,092548; 0,315392; 0,546274`, `:21-34`), avaliação com as constantes `SH_C1..SH_C5` (`:59-63`) e **`clamp(..., 0, 1)`** no fim (`:69`). Empacotamento: 8 coeficientes em `packSnorm4x8` (2 floats) + o DC cru (1 float) → **3 floats** (`:50-58`).

Consumidores reais (varredura dos 421 `.glsl`): `AlphaOcclusion.glsl`, `AlphaPass.glsl`, `GenerateAlphaOcclusionData.glsl`, `ResolveAlphaOcclusionData.glsl`, `water.glsl`, `PathTrace.glsl`. **Nenhum** shader de céu ou de IBL. O SH ali é a **oclusão alfa** de objetos transparentes/água (`renderer.strings.txt:252840-252846`: "Draws occlusion SH visualization for transparent/water objects", `r_useAlphaOcclusionData`). **[C]**

### 4.4 Horizon plate

**Mapeamento** (`HorizonPlate.glsl:3-6`):

```
uv.x = rotation + 0.5·atan2(x, z)/π          // 0…1 = 2π
uv.y = 0.455 − 2·asin(y)                     // y = direção normalizada
```

A convenção da V2 §6 (`0,455 − 2·asin(y)`) está **correta e exata**. **[C]**

**Iluminação** (`HorizonPlate.glsl:7-13`, chamada em `SkyAtmosphere.glsl:2321`):

```
plateLight = 0,2 · (1,474; 1,8504; 1,91198) · (98 242,786; 69 954,398; 66 475,012)
             · X · max(0, sunDir.y) · SunOcclusionTex(0,0).xyz
horizonPlateLighting = plateLight
                     + 0,4 · LUT_irr / π
                     + 0,05 · MOON_BRIGHTNESS
```

e o termo aplicado é `horizonPlateLighting · a/(1−a)` com `a = 0,5 · linear(plateTex.rgb)` (`SkyAtmosphere.glsl:2596-2597`). O `a/(1−a)` é a **série de múltiplas reflexões** (`a + a² + a³ + …`) de uma camada lambertiana — tratamento de "albedo com re-irradiação infinita". **[C]**/**[I]**

**Recorte e profundidade** (`SkyAtmosphere.glsl:2592-2608`):

| Caso | Comportamento |
|---|---|
| `alpha ≥ 0,95` | placa **substitui** o céu (return imediato) |
| `0 < alpha < 0,95` | `cor += plate·alpha`, `transmitância *= 1−alpha` |
| `dir.y < 0` (abaixo do horizonte) | placa "esparramada": amostra a **linha y=0,1 em mip 5**, misturada com a mesma linha em x=0, com fade `saturate(−dir.y − 0,2)/0,8` |
| LOD | `abs(dir.x) > 0,005 && abs(dir.y) < 0,5` → `lod − 2`, senão `lod 0` (anti-alias anisotrópico barato) |

**Rotação e textura:** `r_horizonPlateRotation` ("1.0 equals 2PI"), `r_horizonPlateTexture` default `Horizons/whiteGround.ktx2`, `r_horizonPlate` liga/desliga — `renderer.strings.txt:253537-253540` (nomes em `:253536`, `:253539`, `:253541`). A placa default é **4096×700** (V2 §7.2). **[C]**

---

## 5. Defaults e faixas

### 5.1 O que existe no binário

O registro de CVars guarda **nome + descrição, sem valor default** (confirmado de novo: `renderer.strings.txt:252845-252945` não traz campo numérico). As descrições de atmosfera são:

| CVar | Descrição literal | Ref |
|---|---|---|
| `r_fog` | Atmospherical Fog Density | `:252869-252870` |
| `r_fogHeight` | Atmospherical Fog Height | `:252867-252868` |
| `r_fogRaymarchStepCount` | Number of raymarch steps per pixel for fog, −1 automatically sets the step count depending on the sys spec | `:252857-252858` |
| `r_cloudDensity` | Defines the cloud density on the sky | `:252941-252942` |
| `r_cloudVariety` | The amount of non-local cloud placements | `:252939-252940` |
| `r_cloudHeight` | The height where the clouds start | `:252927-252928` |
| `r_cloudRange` | The cloud range from start to end | `:252933-252934` |
| `r_cloudCirrusAmount` | Defines the cloud cirrus Amount | `:252929-252930` |
| `r_cloudContrails` | Number of contrails in the high sky | `:252925-252926` |
| `r_cloudOffsetX/Z` | Cloud offset in X/Y axis | `:252921-252924` |
| `r_cloudShadowmap` | Cloud long distance shadows | `:252919-252920` |
| `r_starBrightness` | Star brightness multiplier | `:252923-252924` |
| `r_moonSize` | Moon size multiplier | `:252977-252978` |
| `r_sunOcclusion` | Toggle drawing sun occlusion (debug) | `:253628` (nome em `:253627`) |
| `r_lensFlare` | Lensflare Amount | `:252975-252976` |
| `r_bloomIntensity` | Factor to which the light entering the camera is diffused through lens imperfection | `:252807-252808` |
| `r_vignette` | Amount of vignetting | `:252981-252982` |
| `r_chromaticAberration` | Creates Wavelength aberrations at the screen edges | `:252999-253000` |
| `r_skyboxUpdateInterval` | Fraction of a second that has to pass until a next skyupdate occurs | `:253139` (nome em `:253130`) |
| `r_screenSpaceSky` | Draw high quality sky in screen space every frame. If false, draw once into skybox cubemap | `:253105` (nome em `:253104`) |
| `r_skyBoxUseSunSpot` | Sets the sun position to the brightest spot in the skybox | `:253097` (nome em `:253096`) |
| `r_skyBoxRotation` | The rotation of a custom loaded Skybox in Degrees | `:253107` (nome em `:253098`) |
| `r_skyboxBrightnessCorrection` | The average HDR cubemap brightness, applied after loading. 0 = no correction | `:253141` (nome em `:253140`) |

Nota: o pool de strings do `.dll` **intercala nomes e descrições** fora de ordem (a descrição de um CVar pode estar dezenas de linhas depois do nome). Por isso a coluna de referência cita a linha da **descrição** e, quando discrepante, também a do nome.

**Não existem CVars** para: cor de névoa, base da névoa, tamanho/curva do glare, raio do disco solar, densidade do horizonte plate, "haze". Qualquer um desses no Hestia é **parâmetro nosso**, não paridade.

### 5.2 A única fonte de números: preset embutido

`Enscape.Settings.dll` contém um documento de exemplo (`VisualSettingsPresets`, GUID `3d7429bd-…`, `Version: 4`, 76 campos). **É um preset de demonstração, não o default de fábrica** — mas revela a **escala e a unidade** de cada controle do painel:

| Grupo | Campo (UI) | Valor | Unidade provável |
|---|---|---|---|
| Névoa | `FogHeight` | **70** | % (0…100) |
| Sol | `SunPower` | **80** | % |
| Sol | `ShadowSharpness` | 50 | % |
| Lua/estrelas | `StarsMoonPower` | 100 | % |
| Lua | `MoonSize` | 100 | % |
| Nuvens | `CloudDensity` | 50 | % |
| Nuvens | `CloudVariety` | 50 | % |
| Nuvens | `CloudCirrusAmount` | 50 | % |
| Nuvens | `CloudContrails` | **2** | contagem |
| Nuvens | `CloudX` / `CloudY` | **5000** | metros |
| Vento | `WindIntensity` / `WindDirectionAngle` | 25 / 0 | % / graus |
| Exposição | `AutoExposure` / `ExposureBrightness` | true / 50 | bool / % |
| Tonemap | `TonemapHighlights` / `TonemapShadows` | 0 / 0 | % |
| Cor | `Saturation` / `ColorTemperature` | 100 / **6600** | % / K |
| Cor | `AmbientAmount` | 50 | % |
| Lente | `LensflareIntensity` | 50 | % |
| Lente | `BloomIntensity` | **15** | % |
| Lente | `VignetteIntensity` / `ChromaticAberration` | 30 / 25 | % |
| Lente | `MotionBlur` | 50 | % |
| Horizonte | `HorizonSource` | **"forest"** | enum |
| Horizonte | `HorizonRotation` | 0 | 0…1 (=2π) |
| Skybox | `SkyboxNormalize` / `SkyboxNormalizeBrightness` | true / **2000** | bool / nits |
| Qualidade | `RenderQuality` | 2 (medium) | enum |

Fonte: `Enscape.Settings.dll` (UTF-16, bloco `"VisualSettingsPresets"`), extraído do pacote. **[C]** para os valores; **[I]** para as unidades (deduzidas por faixa e nome).

### 5.3 Faixas que dá para derivar do shader

| Grandeza | Faixa/limite | Evidência |
|---|---|---|
| base da nuvem | 0…**20 000 m** (teto duro `R_t − R_b`) | V2 §7.2, `SkyAtmosphere.glsl:2633-2643` |
| raio angular da lua | `0,016·size` rad; brilho `min(15, 3658·B/size²)` → acima de ~5 vira disco | `SkyAtmosphere.glsl:2736-2741` |
| passos de névoa | inteiro ≥ 1 (o `−1` é resolvido na CPU); 0 causaria divisão por zero | `Fog.glsl:9934` |
| raio de busca do glare | 9× o raio do disco solar, 64 amostras | `SunGlareVisibility.glsl:1067` |
| meia-largura do ghost | `0,35 × Scale` em NDC → ≈17,5 % da largura da tela com `Scale = 1` | `SunGlare.glsl:955`, `:964` |
| jitter do glare | ±5 % de NDC | `SunGlare.glsl:952-953` |
| extinção máx. da névoa no resolve | 5 m⁻¹ | `FogAlphaBlend.glsl:1365` |
| LOD do cubemap | 0…6 | `SkyboxLighting.glsl:1828` |

### 5.4 O que continua sem número

`r_fog` (densidade) **não aparece no painel** do preset e **não tem default no binário**: só `FogHeight`. No Hestia, densidade precisa ser parâmetro próprio com default escolhido por nós (sugestão no Anexo).

---

## 6. Correções à V2

| # | Onde | O que a V2 diz | Correção | Evidência |
|---|---|---|---|---|
| 1 | §1.5, §6 | "renderiza 1 pixel a cada 4×4 (`gl_FragCoord·4 + offset`)" | o alvo é **1/4 de resolução**; todos os pixels dele rodam a cada frame, com **sub-pixel de 4×4 girando** (ciclo de 16 frames). O compositor consome `tex[coord/4]` | `SkyAtmosphere.glsl:2786-2789`; `SkyCache.glsl:922-924` |
| 2 | §6 | "compositor é `SkyCache.glsl` (não decodificado)" | **decodificado**: reprojeção por **direção** (`w=0`, sem paralaxe), fallback para o cubemap, caminho `(−1,−1)` = cópia cheia, `DOMINANT_FRAME` injeta a amostra nova | `SkyCache.glsl:904-949` |
| 3 | §6 | "`gl_FragCoord·4 + offset`, `MARK_VALID_PIXELS` grava `alpha=1`" | correto; acrescentar que pixel com geometria grava `vec4(0)` **só** quando `offset != (−1,−1)`, e que o alfa é des-premultiplicado no compositor | `SkyAtmosphere.glsl:2796-2803`; `SkyCache.glsl:941` |
| 4 | §1.5 | "cor/densidade da névoa desconhecidas" | densidade = `σ₀·e^(−k(h−base))` com integral **analítica**; cor = `25 × céu do horizonte × fase HG(0,5)`; piso 0,004; sombra vem de `Fog.glsl` | `FogUpsample.glsl:2356-2380` |
| 5 | §1.5 | "jitter de blue-noise 8×8" | é **Bayer 8×8 ordenado** (0,32,8,40,…)/64 + offset temporal, não blue noise | `Fog.glsl:1713`, `:9932` |
| 6 | §6 | "IBL: a ordem/forma do SH não está nos shaders" | **não há SH no IBL**: cubemap de 7 mips, difusa = mip 6, especular = `√ρ·5`. O SH existe e serve à **oclusão alfa** | `SkyboxLighting.glsl:1828-1852`, `:2712-2718`; `SphericalHarmonics.glsl:3` |
| 7 | §6 | "`SkyboxLighting` = IBL" | é um passe **deferred fullscreen** sobre o G-buffer (albedo/normal/AO/BRDF LUT), não a geração do cubemap | `SkyboxLighting.glsl:2663-2670` |
| 8 | §1.2 | "chão = `700·max(0, sunDir.y)`" | só no ramo **sem** horizon plate; com placa, o chão é a placa com albedo `0,5`, luz `0,2·sol + 0,4·irr/π + 0,05·lua` e múltipla reflexão `a/(1−a)` | `SkyAtmosphere.glsl:2596-2616`, `HorizonPlate.glsl:9-12` |
| 9 | §1.3 | "Oclusão: `SunOcclusionTex` 1×1 (RGB)" | é **RGB + W**: `.w` = fade fino do sol (`smoothstep(0;0,01;y)`), usado como "sun shutdown" da névoa. E a oclusão **inclui nuvem** (`exp(−0,3·OD)`, 500 passos) e a placa | `SunOcclusion.glsl:2042-2066`, `:2097`; `FogUpsample.glsl:2272` |
| 10 | §7.1 | "lens flare / bloom / vignette 0…1, default 0,1" | a UI é **0…100 %**; o preset traz 50 / **15** / 30 / 25. O mapeamento %→uniform é CPU | §5.2 |
| 11 | §7.2 | `fog_base` "0…500 m, `params.fog.x`" | **não há CVar nem controle** de base; o `params.fog` real é `vec4(σ₀, espessura, base, 1/H)` e a base vem da CPU. Marcar `fog_base` como **parâmetro do Hestia** | `FogUpsample.glsl:2341-2342`; §5.1 |
| 12 | §10 #7 | "`HorizonPlate` convenção vertical `[?]`" | **fechada**: `uv.y = 0,455 − 2·asin(y)` | `HorizonPlate.glsl:5` |
| 13 | §1.8 | "lua anti-solar" | mantém-se; acrescentar que o **disco** não é multiplicado pela oclusão 1×1 (só glare/névoa/placa usam) | `SunGlare.glsl:949`, `Fog.glsl:9995` |
| 14 | §10 #5 | "`CloudShadowAa` ping-pong + jitter" | **fechada**: clamp de 8 vizinhos (min/max) + reprojeção da história com remap radial do UV + `mix` por peso fixo | `CloudShadowAa.glsl:794-804`, `:807-812`, `:821` |
| 15 | §10 #8 | "passe do histograma" | **fechada** (prefetch): 8×8 threads × **128** amostras Hammersley por tile, peso **10**, céu lido do **cubemap** quando `depth==FAR`, splat bilinear em 2 bins + contador no bin 64 | `HistogramPrefetch.glsl:1136-1183` |

---

## 7. Lacunas que restam (e por quê)

| # | Lacuna | Por que não fecha por shader | Como fechar |
|---|---|---|---|
| 1 | **Mapeamento UI% → UBO** (`r_fog`/`r_fogHeight` → `σ₀, H, base, espessura`; `FogHeight 70` → ? m) | a conversão é CPU (`Enscape.Renderer.dll`), não há literal no shader | Ghidra na rotina que monta `FogUpsampleParams`, ou captura com valores conhecidos |
| 2 | Escalar `X` do UBO (multiplica sol da névoa e da placa) | não tem CVar homônimo; candidatos: `SunPower` (80 %) ou `GodraysDensity` (10) | idem |
| 3 | Qual permutação é o default (`SKIP_FAR_PLANE`, `FULL_SKY_UPDATE`, `DOMINANT_FRAME`, `HORIZONPLATE`, `TRACE_ALL_SHADOWS`, `SAMPLE_CONE`) | define de compilação escolhido na CPU | Ghidra / dump `r_vkDumpShadersOnPipelineCreationFailure` |
| 4 | `g_sunPower` / `g_moonPower`: onde entram | não aparecem nos shaders de céu | já registrado na V2 §10 #10 |
| 5 | Posição solar (SPA vs NOAA) | CPU pura (há `sun_pos.dll` no pacote, 31 792 B — sugere rotina própria) | comparar com SPA |
| 6 | God rays (`GodraysDensity = 10`) | **não há shader "godray"** nos 421; provavelmente é o termo da névoa ou um passe em `SunLight.glsl` | decodificar `SunLight.glsl` (359 KB) |
| 7 | `Skybox` (composição) vs `SkyboxShading` (IBL): mesma textura? | `SkyCache` amostra `−dir` e `SkyboxLighting` amostra `+dir`; não dá para decidir só pelo código | Ghidra no `CubemapManager` |
| 8 | Bloom (kernel, mips, threshold) | fora do escopo desta task (`BlurDownsample/Upsample`) | F0.12 |
| 9 | Validação visual | sem Windows/Wine | capturas da matriz da V2 §5.2 |

Fechadas nesta task: V2 §10 #1, #2, #3, #4, #6, #7 integralmente; #5 e #8 no núcleo algorítmico.

---

## 8. Evidências (`arquivo:linha`)

### 8.1 Névoa

| Afirmação | Ref |
|---|---|
| `Fog.glsl` lê depth half-res em `pixel*2` | `Fog.glsl:9892` |
| laje `[base, base+espessura]`, recusa precoce | `Fog.glsl:9910-9917` |
| `stepCount`, jitter Bayer 8×8 + frame | `Fog.glsl:9934`, `:9932`, `:1713` |
| sombra por passo (CSM / cone / colored) | `Fog.glsl:9939-9988` |
| saída = `vec4(vis.rgb, sqrt(d))` × oclusão 1×1 | `Fog.glsl:9995`, `:9997` |
| UBO da névoa: `σ₀, espessura, base, 1/H` | `FogUpsample.glsl:2341-2342`, `:2359`, `:2366` |
| integral analítica de altura | `FogUpsample.glsl:2359-2365` |
| fase dual-lobe (−0,2; 0,7) peso 0,5 | `FogUpsample.glsl:2356` |
| HG normalizada | `FogUpsample.glsl:1797-1800` |
| cor do sol = 25 × céu do horizonte (anel 0,01–0,1 rad, 16 amostras) | `FogUpsample.glsl:2261-2272` |
| `toBuffer` = /30,6 | `FogUpsample.glsl:1986-1989` |
| upsample bilateral 4 taps, peso `exp2(−1e4·Δd)` | `FogUpsample.glsl:2313-2324` |
| profundidade falsa do céu (−100 m / −12 000 km) | `FogUpsample.glsl:2331-2334`; `FogLib.glsl:3-5` |
| `SKIP_FAR_PLANE` = sem névoa no céu | `FogUpsample.glsl:2303-2309` |
| saída premultiplied + piso 0,004 | `FogUpsample.glsl:2376-2380` |
| clamp de extinção `mix(1e-3, 5; …)` | `FogAlphaBlend.glsl:1363-1365` |
| Poisson 48 com `31·frame`, amplitude 0,0075·(1−a) | `FogAlphaBlend.glsl:1379-1384` |
| peso edge-aware 0,6 / 0,75 | `FogAlphaBlend.glsl:1388-1390` |
| composição `bg·T + inscatter` | `FogAlphaBlend.glsl:1408`, `:1429-1432` |

### 8.2 Sky cache

| Afirmação | Ref |
|---|---|
| `offset` = sub-pixel 4×4; `(−1,−1)` = cheio | `SkyAtmosphere.glsl:2781-2789` |
| geometria → `vec4(0)`; `MARK_VALID_PIXELS` → `a=1` | `SkyAtmosphere.glsl:2796-2803` |
| bindings + UBO `{mat4, vec2, ivec2}` | `SkyCache.glsl:884-894`; `SkyCache_Interface.glsl:54-59` |
| `(−1,−1)` → cópia direta | `SkyCache.glsl:904-909` |
| cubemap `−dir`; atalho do hemisfério superior sem placa | `SkyCache.glsl:912-919` |
| `DOMINANT_FRAME`: `depth==FAR && coord%4==offset` | `SkyCache.glsl:922-926` |
| reprojeção `mat4_prev · vec4(dir, 0)` | `SkyCache.glsl:929-931` |
| un-premultiply + `mix(skybox, fresco, a)` | `SkyCache.glsl:938-942` |
| caso normal: `LastSkyCache` em `size·uv` | `SkyCache.glsl:948-949` |

### 8.3 Glare e oclusão

| Afirmação | Ref |
|---|---|
| 24 ghosts com cor/posição/escala/duração | `sunGlare.xml:3-31` |
| 64 amostras, raio 9×, centroide + fração | `SunGlareVisibility.glsl:1061-1078` |
| normalização cromática `/ (1; 0,85; 0,75)` | `SunGlare.glsl:950` |
| meia-largura 0,35, jitter ±5 % | `SunGlare.glsl:952-955`, `:969` |
| `FIXED_ROTATION` (billboard alinhado ao horizonte) | `SunGlare.glsl:956-960` |
| `max(0, linear(flare)·occluder)·vis` | `SunGlare.glsl:981-983` |
| oclusão: `smoothstep(0;0,05;y)·T_sun·(1−plate)·exp(−0,3·OD)` | `SunOcclusion.glsl:2053-2066` |
| 500 passos, cone 0,1, extinção 0,3 | `SunOcclusion.glsl:2042-2051`, `:2048` |
| `.w` = `smoothstep(0;0,01;y)` | `SunOcclusion.glsl:2097` |
| RGBA16F 1×1 | `SunOcclusion.glsl:2089-2093`, `:2103` |

### 8.4 IBL, SH e horizonte

| Afirmação | Ref |
|---|---|
| 7 mips; difusa em LOD 6; especular `√ρ·5` | `SkyboxLighting.glsl:1828-1852` |
| difusa = `mix(L6(bent), L6(−bent), 0,25)` | `SkyboxLighting.glsl:2712` |
| ambiente `params.vec3·(N.y+1,5)` | `SkyboxLighting.glsl:2713` |
| normal dobrada `1,02341ρ−1,51174` / `−0,511705ρ+0,755868` | `SkyboxLighting.glsl:2080-2086` |
| AO especular `pow(NdotV+AO, 2^(−16ρ−1))−1+AO` | `SkyboxLighting.glsl:2107-2109` |
| difusa = 128 amostras, fonte `log2(size)−4` | `CubeFilter.glsl:1671-1685` |
| mips GGX = 32 amostras + normalização por mip | `CubeFilter.glsl:1664-1705` |
| `ρ = (lod/5)²` | `CubeFilter.glsl:662-665` |
| downsample 7-tap / dual filtering, satura 65504 | `cubePreprocess.glsl:1186`, `:1207-1216`, `:1234` |
| SH = 9 coefs, base Ramamoorthi, `clamp(0,1)` | `SphericalHarmonics.glsl:3`, `:21-34`, `:59-78` |
| SH usado só em oclusão alfa / água | `AlphaOcclusion.glsl:68`, `water.glsl:1321`; `renderer.strings.txt:252840-252846` |
| `uv.y = 0,455 − 2·asin(y)` | `HorizonPlate.glsl:5` |
| luz da placa = `0,2·sol·spec·max(0,y)·occ` | `HorizonPlate.glsl:9-12`; `SkyAtmosphere.glsl:2321` |
| placa opaca em `alpha ≥ 0,95`; "esparrama" abaixo do horizonte | `SkyAtmosphere.glsl:2592-2608` |
| `r_horizonPlateRotation` = 1,0 → 2π; textura default | `renderer.strings.txt:253537-253540` (nomes em `:253536`, `:253539`, `:253541`) |

### 8.5 Extras fechados

| Afirmação | Ref |
|---|---|
| `CloudShadowAa`: clamp 8 vizinhos + reprojeção + `mix` fixo | `CloudShadowAa.glsl:794-804`, `:807-812`, `:821` |
| `HistogramPrefetch`: 8×8×128 amostras, peso 10, céu do cubemap | `HistogramPrefetch.glsl:1136-1183` |
| preset embutido (76 campos, `Version 4`) | `Enscape.Settings.dll`, bloco UTF-16 `"VisualSettingsPresets"` |

---

## 9. O que NÃO copiar

1. **Não copiar shader nem trechos.** Este documento descreve comportamento e constantes; os decodificados ficam em `/tmp/opencode/f011/dec/` e `/tmp/opencode/f09/dec/` e **não** entram no repositório.
2. **Não copiar o `sunGlare.xml`.** Os 24 ghosts, cores (30 000!) e escalas são um *look* de produto. No Hestia, gerar o flare proceduralmente com nossos parâmetros; usar a estrutura "N ghosts com posição no eixo + duração de fade" apenas como **ideia de arquitetura**, não como asset.
3. **Não copiar o `a/(1−a)` da placa como física.** É uma aproximação de múltiplas reflexões de uma camada lambertiana; serve como inspiração, não como modelo.
4. **Não copiar o mapeamento `lod = √ρ·5`.** É barato e não físico (o expoente correto é próximo de 1 na variância da BRDF). Se a paridade visual exigir, reproduzir; senão, usar prefilter GGX por variância.
5. **Não copiar os hacks de resolve da névoa** (clamp de extinção a 5 m⁻¹, jitter de Poisson 48 com `31·frame`) como "design". São remendos para o half-res; no Hestia, preferir resolve determinístico + TAA própria, e só adotar se medirmos ganho.
6. **Não copiar a amostragem de "céu do horizonte × 25"** sem medir: é o que dá o tom da névoa no original, mas acopla a névoa ao céu. No Hestia, expor `fog_color` (que o original **não** tem) e usar o céu como default.
7. **Não redistribuir** `solid_full.bin`, `sunGlare.xml`, `Enscape.Settings.dll` nem os `.raw`/`.ktx2`.
8. **Não chamar nada de "Enscape-compatible".** Os nomes de CVar acima são mapa de equivalência interno, não API do Hestia.

---

## Anexo — parâmetros sugeridos para a implementação (decorrentes desta análise)

Valores **nossos**, ancorados no que foi medido (não são defaults do Enscape):

| Parâmetro Hestia | Faixa | Default sugerido | Âncora |
|---|---|---|---|
| `fog_density` (σ₀) | 0…0,02 m⁻¹ | 0,002 | com `H=100 m`, uma visão horizontal na base dá `T≈0,5` a ~350 m |
| `fog_height` (H) | 5…500 m | 100 | UI `FogHeight 70 %` mapeia para "dezenas/centenas de m" |
| `fog_layer_thickness` | 0…2 000 m | 300 | a laje é separada de H no original |
| `fog_base` | −50…500 m | 0 | **não existe no original** |
| `fog_ambient` | 0…0,05 | 0,004 | literal do original (`FogUpsample.glsl:2378`) |
| `fog_phase_weight` | 0…1 | 0,5 | literal (`:2356`) |
| `fog_steps` | 8…128 | 32 | `−1` = auto no original |
| `cloud_od_extinction` | 0,05…1 | 0,3 | literal (`SunOcclusion.glsl:2048`) |
| `cloud_od_steps` | 64…512 | 500 | literal (`:2042`) |
| `sun_disk_radius` | 0,2…1,5° | 0,52° | V2 §1.3 |
| `glare_jitter` | 0…0,1 NDC | 0,05 | literal (`SunGlare.glsl:952`) |
| `glare_half_size` | 0…1 NDC | 0,35 | literal (`:955`) |
| `sky_update_interval` | 0…2 s | 0,5 | CVar existe (`:253139`), valor não |
| `sky_subsample` | 1×1 / 2×2 / 4×4 | 4×4 | `SkyAtmosphere.glsl:2786` |
| `ibl_mips` | 5…8 | 7 | `SkyboxLighting.glsl:1828` |
| `ibl_diffuse_lod` | último mip | 6 | idem |
