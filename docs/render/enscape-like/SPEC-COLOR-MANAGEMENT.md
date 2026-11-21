# SPEC — Color management ponta a ponta (Enscape → Hestia)

**Task:** F0.18 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Escopo:** consolidar o pipeline de cor do Enscape (entrada de textura → GBuffer → HDR → tonemap → arquivo/preview),
apontar inconsistências internas e definir o pipeline do Hestia sem herdar os defeitos.
**Nada de código de produção foi criado ou alterado.** Este documento é a única saída.

Convenções de citação:

- `Arquivo.glsl:linha` — shaders decodificados em `/tmp/opencode/f09/all/` (430 arquivos).
- `strings:linha` — `/tmp/opencode/enscape/renderer.strings.txt`.
- `[C]` confirmado no código; `[I]` inferência (nome de recurso, ordem de passes, consistência de domínio); `[?]` desconhecido.
- Documentos irmãos citados: `SPEC-MATERIAIS-PBR`, `SPEC-POST-AA-LENTE`, `SPEC-ATMOSFERA-V2`, `SPEC-CENA-E-CAPTURA`, `BENCHMARK` (todos nesta pasta ou em `docs/render/`).

---

## Resumo executivo

1. **Três domínios encadeados, nenhum deles "linear-sRGB canônico".** O Enscape usa (a) **8 bits codificados em sRGB** para albedo e tint (inclusive **dentro do GBuffer**), (b) **linear em unidades de buffer** = radiância física ÷ **30,6** para toda a cena HDR, e (c) **display [0,1]** depois do ACES. A ponte (a)→(b) é **`pow(2.2)`**, não a EOTF sRGB por partes (`LightsTiledShading.glsl:5731`, `AlphaPass.glsl:5171`, `Color.glsl:49-64`).
2. **A EOTF "exata" existe no engine, é usada em um único lugar — e tem o joelho trocado.** `Color.glsl:65-70` implementa o decode sRGB piecewise, mas usa **0,0031308** (o limiar do *encode*) em vez de **0,04045**: para valores codificados entre 0,0031 e 0,0404 o resultado é até **3,9× mais claro** que o correto, com descontinuidade no limiar. Ela só é chamada pelo passe de sol global (`sunglobal.glsl:1876`), enquanto o raster usa `pow(2.2)` (`LightsTiledShading.glsl:5731`). O mesmo texel de albedo, três valores diferentes.
3. **O buffer HDR é `RGBA16F` com teto 65504.** `LightBuffer` é declarado `rgba16f` (`LightsTiledShading.glsl:5464`) e a acumulação satura em meia-precisão (`:5769`); o céu satura no mesmo teto (`SkyAtmosphere.glsl:2814`); o composite faz `min(1e9, clamp(±65504))` (`Composite.glsl:1625,1628`) — o `1e9` é inócuo e o teto real é 65504. **[C]**/**[I]**
4. **A escala 30,6 é uma calibração arbitrária, aplicada em cinco lugares.** `Color.glsl:3`; escrita do céu (`SkyAtmosphere.glsl:2814`), escrita do sol (`SunLight.glsl:2393,2557`), leitura no tonemap (`ToneMapping.glsl:1294`), histograma de exposição (`HistogramPrefetch.glsl:1161,1165`). O motivo do 30,6 **não está no código** → [?].
5. **Exposição = 1/(1,2·2^EV)**, com EV tirado de um histograma de **64 bins em `log2(L)·0,03+0,556`** (faixa 33,3 stops, 0,52 stop/bin) sobre `luminância(cena·30,6)`, percentis **40 % / 99,5 %**, +4 stops noturno, adaptação em log2 com `a^3,75` ao escurecer e teto de 1,5 (`HistogramPrefetch.glsl:1136-1170`; `AutoExposure.glsl:814-854`).
6. **A ordem do tonemap é fixa e não é a ordem "física"** (`ToneMapping.glsl:1263-1327`): aberração → bloom → **×30,6** → XYZ → compressão de croma → exposição → vinheta → sombras/highlights → ACES (Hill, **×2,0**, com `saturate`) → HSV (tint + saturação) → **sRGB** → auto-contraste → dither 8 bits.
7. **O encode sRGB acontece dentro do tonemap**, não no blit. `LinearToSrgbBlit` serve os frames **lineares** do caminho estéreo (`SrgbResultLeft/Right`, `FrameL/FrameR` — `strings:246481-246482`); não há evidência de dupla codificação no caminho normal, mas a combinação `KEEP_LINEAR_COLOR_SPACE` + blit **é** um risco latente (§6, I13).
8. **Saída de arquivo:** PNG 8 bits com perfil **ICC sRGB** (`sRGB2014.icc`, `loadSRGBIccProfile` — `strings:251517,252232`), EXR separado e opcional para HDR bruto (`r_screenshotRawHdr` — `strings:252889`), camadas em EXR por padrão (`strings:252897`).
9. **"Vídeo BT.709/2020" não existe como encode no shader.** O único shader de cor de vídeo é um **decode YUV→RGB BT.709 *limited range*** (`VideoColorConversionApprox.glsl:955-958`), usado para texturas de vídeo em materiais; não há ramo BT.2020. O encode de vídeo é CPU (FFmpeg/swscale — `strings:252030-252042`).
10. **O produto de cores é feito em espaço codificado**: `mix(colorA_sRGB, textura_sRGB · tint_sRGB, blend)` (`FillGBuffer.glsl:4177-4179,4192`). É exato **apenas** porque o decode é `pow(2.2)` — trocar para o decode sRGB canônico quebra o produto (§2.2, I3).
11. **Há dois tonemaps no mesmo frame**: ACES para o deferred e **Reinhard (`x/(1+x)`) + `saturate`** para os objetos forward auxiliares (`DrawRenderables.glsl:2110-2113`).
12. **Hestia v1 hoje não tem pipeline de cor explícito**: three.js/WebGL2 com `ColorManagement` ligado, working space **linear-sRGB**, texturas de cor em `SRGB8_ALPHA8` (decode por hardware, EOTF exata), `NoToneMapping` e `outputColorSpace = SRGBColorSpace` (`node_modules/three/src/renderers/WebGLRenderer.js:246,276`; `webgl/WebGLTextures.js:214`; `math/ColorManagement.js:21,23`).
13. **Recomendação:** manter **linear-sRGB D65** como espaço de trabalho, definir **1.0 = 1 cd/m²** (sem o `/30,6`), HDR `RGBA16F`, **uma** exposição, **um** ACES (Hill, mesmas matrizes), **um** encode sRGB exato, dither só na quantização para 8 bits, PNG+ICC e EXR linear sem clamp.

---

### Mapa mental dos domínios

```
TEXTURA (8b)            GBuffer (32b uint)           CENA HDR (RGBA16F)              DISPLAY (8b)
────────────            ─────────────────           ─────────────────              ─────────────
albedo: sRGB  ──sample──► word0.rgb (sRGB) ──pow2.2──►  radiance_buffer  ──×30.6──►  físico
normal: linear          normal oct 11b              = físico / 30.6                 │
rough:  linear          rough 8b                    (sol, céu, IBL, emissivo, GI)   │
mask:   linear          metal/spec 4+4b                       │                     │
                                                              ├─ bloom (mesmo domínio)
                                                              ├─ TAA (mesmo domínio, opcional comprime)
                                                              ▼
                                              exposição → ACES → sRGB → auto-contraste → dither
                                                                                          │
                                                                    PNG+ICC / EXR / vídeo / preview
```

Legenda: `pow2.2` = `Color.glsl:49-53`; `×30.6` = `Color.glsl:3` + `ToneMapping.glsl:1294`.

---

## 1. Entrada de textura

### 1.1 Slots e tratamento por slot

O material tem **5 slots fixos** (`FillGBuffer.glsl:2906-2911`):

| Slot | Índice | Conteúdo | Espaço na amostragem | Decodificação | Evidência |
|---|---|---|---|---|---|
| `TEX_SLOT_ALBEDO` | 0 | cor (RGB) + eventual alpha | **sRGB codificado** | `pow(rgb, 2.2)` no consumo | `:2906`; `LightsTiledShading.glsl:5731` |
| `TEX_SLOT_NORMAL` | 1 | normal map | **linear (dados)** | `xyz·255/127 − 128/127`, `z=abs(z)`, normaliza | `FillGBuffer.glsl:3403-3405`; `:3398-3400` |
| `TEX_SLOT_ROUGHNESS` | 2 | roughness (canal R) | **linear (dados)** | nenhuma; `α = r²` no consumo | `FillGBuffer.glsl:3366-3371`; `:2908` |
| `TEX_SLOT_MASK` | 3 | máscara/alpha | **linear (dados)** | nenhuma; `pow(mask, x)` para dither de opacidade | `FillGBuffer.glsl:3381-3392` |
| `TEX_SLOT_CUSTOM` | 4 | livre (ex.: detalhe/grama) | **linear (dados)** | nenhuma | `:2910` |

- **Nenhum sampler é `sRGB`.** A amostragem é `texture()`/`textureLod()` puro (`FillGBuffer.glsl:3327-3350`) e a conversão é explícita no shader. Isso é deliberado **[I]**: permite guardar o albedo **já codificado** no GBuffer e pagar o decode uma vez no passe de luz — e é o que torna o produto de I3 viável (§2.2).
- **Normal map: convenção +Z (OpenGL/glTF).** `EX_6474478735598235059` faz `z = abs(z)` (`FillGBuffer.glsl:3398-3400`), forçando o hemisfério positivo. O mapeamento `255/127 − 128/127` mapeia 0→−1,008, 128→0, 255→+1,0 (assimetria de 0,8 % no lado negativo) **[C]**.
- **Roughness é perceptual no armazenamento** e vira `α = r²` só no BRDF (`SPEC-MATERIAIS-PBR:100`, `AlphaPass.glsl:368-371`). Nenhuma curva gama é aplicada.
- **Cuidado: o mesmo mapa de roughness é lido como roughness (`.r`) no GBuffer e como glossiness (`1 − .r`) no passe alfa** (`FillGBuffer.glsl:4243` vs `AlphaPass.glsl:5163-5164`). Não é cor, mas é o mesmo tipo de erro de contrato entre passes e afeta o brilho especular — e portanto o HDR (§6, I16).

### 1.2 Mips, streaming e filtragem

- A escolha de mip é a do sampler com **LOD bias** opcional e correção de **mip fade** do streaming: `texture(..., params.lodBias + mipFade)` (`FillGBuffer.glsl:3345-3350`), com `residentBaseMipLevel`/`mipFade` vindos de `sceneTextureMipInfos` (`:510-517`).
- **Os mips de albedo são gerados sobre bytes codificados em sRGB**, não sobre luz. Filtragem e downsampling em espaço gama escurecem detalhes finos e saturam médias. **[C]** para o armazenamento UNORM, **[I]** para a geração de mips (o processo é offline, fora do dump). O pipeline KTX2/basis que acompanha o produto tem `m_mip_srgb` e `KTX2 sRGB transfer func` (`strings:228138,228168`), o que **sugere** geração ciente de sRGB — não confirma que o Enscape ligue o flag.
- O material usa **trilinear + anisotrópico do sampler**, não os filtros bicúbicos prontos (`SPEC-MATERIAIS-PBR:205`).
- **Exportação de textura combinada** (`TextureExportConversion.glsl:670-700`) copia canais crus para `rgba8` — sem transferência, sem gama. Albedo exportado continua sRGB; normal/roughness continuam dados.

### 1.3 Texturas de vídeo

- `VideoColorConversionApprox.glsl` converte Y/UV → RGB com matriz **BT.709 limited range** e offsets fixos `(−16/255, −128/255, −128/255)` (`:955-958`).
- Ela **não** aplica transferência: a saída é o RGB **codificado** do vídeo, que depois entra no slot de albedo e recebe `pow(2.2)` (`DrawRenderables.glsl:2088`). Ou seja, o caminho de vídeo **depende** da aproximação 2,2 para ficar correto.
- `color_primaries`, `color_trc`, `color_space` e `color_range` são **logados** pelo demuxer (`strings:249219-249227`), mas não há ramo no shader que os use **→ vídeo BT.2020 seria decodificado como BT.709** **[C]** para a ausência de ramo, **[I]** para a consequência.

---

## 2. Material e GBuffer

### 2.1 Registro de material (28 bytes)

- 4 palavras `packUnorm4x8` + `uvec2` + cor média + bucket: `SPEC-MATERIAIS-PBR:24`; leitura em `AlphaPass.glsl:5149-5153`.
- **word0** = cor base (RGB sRGB + alpha) — `FillGBuffer.glsl:4177`.
- **word1** = **segunda cor** (RGB sRGB + blend) — `:4178`; é o "tint" da textura.
- **word2** = `x` metal/IOR, `y` specular (→ F0), `z` blend de cor, `w` opacidade — ver `SPEC-MATERIAIS-PBR:226-232`; uso em `AlphaPass.glsl:5155-5176`.
- **emissivo** = `half3` (unpack `unpackHalf2x16`) — `EmissiveDrawIndirect.glsl:3359`. `half` = até **65504**, portanto o emissivo é o único canal genuinamente HDR do material.

### 2.2 Albedo: sRGB de ponta a ponta até o GBuffer

```
albedo_sRGB = mix(word0.rgb, textura_albedo.rgb * word1.rgb, blend)   // tudo sRGB
GBuffer.word0.lo24 = round(255 · saturate(albedo_sRGB))               // 8 bits
```

Evidência: `FillGBuffer.glsl:4179-4192` (produto e mix), `:1466-1471` (`packUnorm4x8`, que **satura** em [0,1]).

Três consequências diretas:

1. **Albedo > 1 é impossível** no GBuffer (saturação do `packUnorm`). Cor HDR só entra por emissivo.
2. **O produto tint × textura é feito em espaço codificado** — e isso **só é exato porque o decode é `pow(2.2)`**, já que `(a·b)^2,2 = a^2,2·b^2,2`. Ou seja: **I1 e I3 estão acoplados**. Com o decode sRGB canônico (o que o Hestia usa por hardware), o produto passa a errar muito: para dois encodes de 0,2 (produto 0,04), o decode canônico cai no trecho linear (`0,04/12,92`) e dá `0,00310` contra o valor correto `0,00110` (**+182 %**). Com `pow(2.2)` o produto dá `0,00084` (−23 %). Em 0,5×0,5 (produto 0,25): `pow(2.2)` → `0,04737` (+3,4 %); sRGB canônico → `0,05088` (+11,1 %); correto `0,04581`. **[C]** (aritmética verificada).
3. **A cor média do material** (usada como fallback de GI) é uma **média em espaço codificado** (`FillGBuffer.glsl:4343-4353`). Média não comuta com transferência: `enc(média) ≠ média(enc)`. Aqui o viés existe independentemente de I1. **[C]** para o cálculo, **[I]** para o impacto (GI barata de superfícies escuras fica clara demais).

### 2.3 F0 e especular

- `F0_dielétrico = 0.08 · specular`, default `specular = 0,5` ⇒ `F0 = 0,04` (`BRDFlib.glsl:207,211`; `SPEC-MATERIAIS-PBR:125`).
- Metálico: `F0 = mix(F0_diel, albedo_linear, metal)` e difusa `× (1 − metal)` (`LightsTiledShading.glsl:5690`). **Aqui o albedo já foi `pow(2.2)`** — ou seja, F0 metálico é linear, coerente.
- `specular` e `metal` têm **4 bits cada** (`FillGBuffer.glsl:1468-1470`), passo 1/15 ≈ 0,067.

### 2.4 Emissivo

- `lightingBuffer = tint_linear · emissive_half3` (`EmissiveDrawIndirect.glsl:3459-3460`), somado ao buffer de luz **já em unidades de buffer** (sem `/30,6` local) **[I]**.
- Se o emissivo vem de textura (slot de albedo reutilizado), o tint é `pow(mix(1, tex, blend), 2.2)` (`:3454-3456`) — coerente com o resto.
- Um `EmissiveMask` separado (screen-space, `Gi.glsl:4314,6288`) alimenta o MIS do ReSTIR.

---

## 3. Iluminação e domínio HDR

### 3.1 O buffer

| Item | Valor | Evidência |
|---|---|---|
| Formato do light buffer | `rgba16f` | `LightsTiledShading.glsl:5464` |
| Acumulação | `clampToMaxHalfFloat(soma)` ⇒ teto 65504 | `:5769` |
| Saída do composite | `min(1e9, sanitize(v))`, `sanitize` = NaN→0 e clamp ±65504 | `Composite.glsl:1625,1628`; `Color.glsl:83-94` |
| Alvo da cena | recurso `HdrScene`/`HdrSceneTarget` | `strings:246561,247221` |
| GI: radiance out | `rgba16f` | `Gi.glsl:4364` |
| GI: buffers de denoise | `rgba32f` | `ReblurTransform.glsl:697-698` |

**Formato do `HdrSceneTarget` não está declarado em shader** — `RGBA16F` é **[I]** forte (teto 65504 no composite, requisito HDR e o TAA opera no mesmo buffer sem conversão de transferência — `TemporalAA.glsl:1560`).

### 3.2 A escala 30,6

- `const float EX_459252203544729681 = 30.6` — `Color.glsl:3`, replicado em cada TU que o usa (`SkyAtmosphere.glsl:1239`, `Fog.glsl:1377`, `SunLight.glsl:2122`, …).
- **Escrita** (físico → buffer): `clamp(L/30,6, 0, 65504)` — céu `SkyAtmosphere.glsl:2814`; sol `SunLight.glsl:2393,2557`; `sunglobal.glsl:1878`.
- **Leitura** (buffer → físico): `L·30,6` — `ToneMapping.glsl:1294` chama `EX_2203302589521065044`, cuja definição multiplica por 30,6 (`:728-738`; constante em `:636`).
- **Histograma de exposição**: construído sobre `luminância(cena·30,6)` — `HistogramPrefetch.glsl:1161,1165`.
- Consequência: **toda a cadeia de exposição e tonemap é invariante a um fator global**, desde que 30,6 apareça nas duas pontas. Ele é uma constante de calibração, não uma unidade física. O valor 30,6 não tem derivação no código **[?]**.

### 3.3 Física declarada vs. buffer

- O céu calcula em **cd/m²** (radiância × 683, integral fotópica) — `SPEC-ATMOSFERA-V2:23,64,149-151` (`AtmosphereLib.glsl:295-296`).
- Logo, no buffer: `1 unidade ≈ 30,6 cd/m²`. Um céu de meio-dia (~5 000–9 000 cd/m²) fica em **160–290** unidades (`SPEC-ATMOSFERA-V2:737`).
- O sol no disco é escrito com pico ~3 268 unidades (`SPEC-ATMOSFERA-V2:738`).

### 3.4 Bloom e GI no mesmo domínio

- O bloom é construído **antes** da exposição, direto do `HdrScene` (`BlurDownsample.glsl` → `BlurUpsample.glsl`), com média de Karis (compressão `c/(1+luma·k)`, `k=1e-4` — `Color.glsl:144-156`; uso em `BlurDownsample.glsl:997-1010`).
- **O céu é atenuado em 15 % no downsample** — `pixoutput.xyz *= 0.15` quando `depth == FAR` (`BlurDownsample.glsl:946-955`). Isso é um *hack* de autoria: o céu contribui menos para o glare do que sua radiância sugere.
- GI escreve radiance em `rgba16f` e o ReSTIR combina em `rgba16f` (`RestirLightsCombine.glsl:1179`) — mesmo domínio do light buffer **[I]**.

---

## 4. Tonemap

### 4.1 Cadeia exata (`ToneMapping.glsl`, fragment principal 1279-1326)

| # | Etapa | Fórmula | Linha |
|---|---|---|---|
| 0 | Entrada | `Scene` (HDR, unidades de buffer, `textureLod(...,0)`) | `:1281` |
| 1 | Aberração (opcional) | 5 taps radiais, pesos `(0,4;0;0)…(0;0;0,4)` via `.zyx`, soma 1 por canal | `:1263-1281` |
| 2 | Bloom (opcional) | `c ← c·(1−k) + Bloom`, `k = params.bloomIntensity` | `:1290-1292` |
| 3 | Escala | `c ← c · 30,6` (sem clamp aqui) | `:1294` (chamada; produto em `:728-738`) |
| 4 | Para XYZ | `XYZ = M_sRGB→XYZ · c` (D65: 0,4124564… ) | `:1295`; `Color.glsl:134-138` |
| 5 | Compressão de croma | `XYZ.xy ← XYZ.xy · (0,6 + 0,4·smoothstep(−0,15; 0,2; XYZ.xy))` | `:1296` |
| 6 | Volta | `c = M_XYZ→sRGB · XYZ` | `:1297`; `Color.glsl:139-143` |
| 7 | Exposição | `c ← exposure · c` (`exposure = exposureLevels.x` ou override) | `:1298`; `:1208-1212` |
| 8 | Vinheta (opcional) | `c ← c · (1 − smoothstep(inner, outer, \|2(uv−½)·aspecto\|))` | `:1299-1302`; `:1190-1194` |
| 9 | Sombras/highlights (se **não** `AUTO_CONTRAST`) | `g = mix(c, luma(c), 0,75)`; `r = 1 − s·0,7·(1−e^{−3g})² + h·3,5·e^{−30g}`; `c ← c·max(r,0)` | `:1196-1205`; `:1304-1306` |
| 10 | ACES (Hill) | `v = 2,0·c`; `v = M_in·v`; `f(v) = (v(v+0,0245786)−0,000090537)/(v(0,983729v+0,432951)+0,238081)`; `c = saturate(M_out·f(v))` | `:1171-1189` |
| 11 | HSV (tint + saturação) | `c' = mix(c, c·tint.rgb, tint.w)`; `S ← saturate(sat·S)`; volta a RGB | `:1309`; `Color.glsl:218-225` |
| 12 | sRGB (se **não** `KEEP_LINEAR_COLOR_SPACE`) | curva exata (12,92 / 0,0031308 / 1,055 / 2,4) | `:1310-1312`; `Color.glsl:71-82` |
| 13 | Auto-contraste (se `AUTO_CONTRAST`) | remapeia por luminância entre os percentis, em valores **já codificados** | `:1314-1321` |
| 14 | Dither | `floor(c·256 + n)·(1/255)`, `n ∈ [−1,1]³` por hash de pixel | `:1159-1169` |

Notas de precisão:

- **`M_in` é a matriz sRGB→ACEScg** de Hill (0,59719 / 0,35458 / 0,04823 na primeira coluna) e `M_out` a inversa publicada (`:1171-1178`). O fit é o **RRT+ODT** de Hill, não o "ACES filmic" do three.js.
- **Correção:** o `ACESFilmicToneMapping` do three.js **é** este mesmo fit (mesmas matrizes, mesmo `RRTAndODTFit`); o que muda é só a escala de entrada — `exposure/0,6` em vez de `×2,0` (`node_modules/three/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js:35-78`). É a ponte mais barata para validar números entre Hestia-v1.5 e Enscape: `toneMappingExposure = 1,2`.
- **O `×2,0` está dentro do ACES** (`:1187`), depois da exposição. Não é um segundo exposure; é parte do fit (equivale a um offset de +1 stop no ombro).
- **`saturate` no fim do ACES corta tudo acima de 1,0** (`:1187`) — não há rolloff além do branco; o "ombro" termina em clip duro por canal.
- **O HSV é aplicado em domínio de display [0,1]**, depois do ACES: tint multiplicativo e saturação não são reversíveis e não têm relação com um white balance físico.
- **Sombras/highlights e auto-contraste são mutuamente exclusivos em tempo de compilação** (`:1304` vs `:1314`). Com `AUTO_CONTRAST`, os CVars `r_tonemapShadows`/`r_tonemapHighlights` (`strings:252863,252865`) não fazem nada.
- **`.x` = highlights, `.y` = shadows** em `params.EX_12584231345215276203` (`:1201` usa `.y` com 0,7; `:1203` usa `.x` com 3,5) — coerente com os nomes dos CVars.
- **A compressão de croma usa limiares absolutos** (`−0,15…0,2`) em XYZ **pré-exposição**: ela só atua em pixels muito escuros (`X` ou `Y` < 0,2 unidades ≈ 6 cd/m²). Portanto o efeito **muda com a hora do dia** e com a intensidade da cena. **[C]** para a fórmula, **[I]** para o efeito percebido.
- **A ordem é "física → grade → display"**, mas com a exposição *depois* da compressão de croma. Ou seja: a compressão não é protegida pela exposição.

### 4.2 Auto-exposição

| Item | Valor | Linha |
|---|---|---|
| Bins | 64; `u = log2(L)·0,03 + 0,556` | `HistogramPrefetch.glsl:634-643,1172` |
| Faixa | `2^−18,5 … 2^14,8` (33,3 stops, 0,52 stop/bin) | idem |
| Amostragem | 128 amostras por pixel (sequência de 128 pontos; se é blue noise é **[I]**) + peso 10 | `:1136,1149-1151` |
| Luminância | `dot((0,299;0,587;0,114), cena·30,6)` | `:1161,1165`; `Color.glsl:111-115` |
| Percentis | 40 % e 99,5 %, média ponderada entre eles | `AutoExposure.glsl:814-816` |
| EV | `log2(L̄) + 3,0` (o `100/12,5` = +3) | `:817`; `AutoExposureCommon.glsl:8-10` |
| Boost noturno | `+4·smoothstep(2, −1, EV)` | `:818` |
| Exposição | `1/(1,2·2^EV)`, teto **1,5** | `:830`; `AutoExposureCommon.glsl:15-18,24` |
| Adaptação | `mix` em `log2(exposição)`; `a ← a^3,75` quando o alvo escurece | `:823-830` |
| Manual | `EV = log2(B²·100/(p·q))` ⇒ mesma `1/(1,2·2^EV)`; `B` = brilho-alvo, `p`/`q` = parâmetros de câmera **[I]** para os papéis | `:845`; `AutoExposureCommon.glsl:4-6,15-18` |
| Saídas | `ExposureLevelsTex` (RGBA32F) e `LinearExposureTex` (R16F = `0,5/exposição`) | `:853-854` |

- A exposição é **toda em log2** e o clamp de 1,5 é **no multiplicador**: cenas que pediriam exposição > 1,5 ficam limitadas a 1,5 (mais escuras que o alvo) — é um limite de segurança para cenas muito escuras.
- `LinearExposureTex = 0,5/exposição` é consumido só pelo caminho `TONEMAP_SAMPLES` do TAA (`TemporalAA.glsl:1501`).

### 4.3 O que o tonemap **não** faz

- **Não tem LUT 3D/1D**, não tem curvas por canal, não tem `look` (`SPEC-POST-AA-LENTE:338`).
- **Não corrige gamut**: nenhum `clamp` de cromaticidade para sRGB; o `saturate` do ACES é por canal.
- **Não faz white balance adaptativo**: o tint é um `vec4` autorado por parâmetro, não derivado da cena (`:1309`).
- **Não faz dither em HDR** — o dither é o último passo, depois do encode sRGB e do auto-contraste.

---

## 5. Saída

### 5.1 Arquivo

| Saída | Formato/transferência | Evidência |
|---|---|---|
| Still colorido | **PNG 8 bits, valores sRGB**, chunk `iCCP` com `sRGB2014.icc` | `strings:251517,252232`; `SPEC-CENA-E-CAPTURA:47,340` (`INVENTARIO.md` idem) |
| Still HDR | **EXR** separado, "raw HDR information" | `strings:252889`; `SPEC-CENA-E-CAPTURA:350-357` |
| Camadas (material/object/depth) | **EXR por padrão**; PNG só se forçado | `strings:252897`; `SPEC-CENA-E-CAPTURA:333-339` |
| Panorama | faces com `CubeFxaa`, depois `PanoramaStitch`/`PanoramaNormalize`; formato final **[?]** | `SPEC-CENA-E-CAPTURA:476` |
| Vídeo | FFmpeg (`sws_*`), fora do shader | `strings:252030-252042` |

- **PNG:** 8 bits + ICC **sRGB**, ou seja, o arquivo não carrega a matriz de câmera nem o `30,6` — ele é a imagem de display. O ICC é redundante com o chunk `sRGB` do PNG, mas garante interpretação em softwares antigos **[C]** para as strings, **[I]** para o motivo.
- **EXR:** é o buffer **antes** do tonemap **[I]** (o CVar diz "raw HDR information" e existe um arquivo separado do PNG). **Pergunta aberta:** o EXR é gravado em unidades de buffer (`/30,6`) ou multiplicado de volta por 30,6? **→ [?]** — é a lacuna mais importante de saída (§8, L3).
- O EXR usa `Imf_2_2::RgbaOutputFile` (`strings:270005-270006`), isto é **half** por padrão (`RgbaOutputFile` sem `RgbaChannels` float explícito) **[I]**.

### 5.2 Preview e caminho linear

- O tonemap grava **já em sRGB** (passo 12). O resultado vai para `AfterTonemapping` (`strings:246422`) e daí para a apresentação.
- `LinearToSrgbBlit.glsl:865-877` é um passe `texelFetch` + encode sRGB, aplicado a `LinearInput`. Os recursos vizinhos são `SrgbResultLeft/Right`, `FrameL/FrameR`, `HDROutput` (`strings:246471-246482`) ⇒ é o **caminho estéreo/HMD**, que trabalha em linear.
- Portanto: **um encode por caminho, não dois** **[I] forte**. O risco fica por conta de `KEEP_LINEAR_COLOR_SPACE` (`ToneMapping.glsl:1310`, `DrawRenderables.glsl:2111`): se o mesmo destino passar pelo blit *e* pelo tonemap com encode, há dupla codificação. Não há evidência de que aconteça; o define existe justamente para evitá-lo.

### 5.3 Objetos forward auxiliares

- `DrawRenderables.glsl:2110-2113` aplica **Reinhard** (`x/(1+x)`, `Color.glsl:45-48`) à contribuição direta, **`saturate`** e depois **`pow(1/2.2)`** — não a curva sRGB exata nem o ACES.
- Esses objetos (seleção, gizmos, decalques auxiliares) são compostos sobre a imagem já tonemapeada. Resultado: **dois tonemaps e duas transferências no mesmo frame** (§6, I4).

---

## 6. Inconsistências e riscos

| # | Inconsistência | Evidência | Severidade | Efeito |
|---|---|---|---|---|
| **I1** | Material decodifica com **`pow(2.2)`**, saída codifica com **sRGB piecewise** | `LightsTiledShading.glsl:5731` vs `Color.glsl:71-82` | **alta (sistêmica)** | Erro dependente do nível: ≈ **1,3 %** em 0,18; **1,6 %** em 0,5; **−73 %** em 0,04 (3,7× mais escuro). Sombras e texturas escuras ficam subexpostas. |
| **I2** | A EOTF sRGB existe (`Color.glsl:65-70`) mas só é usada no passe de sol global | `sunglobal.glsl:1876` vs `LightsTiledShading.glsl:5731` | alta | O **mesmo** texel de albedo tem dois (três, contando I17) valores lineares dependendo de quem o lê; GI/RT e raster divergem. |
| **I3** | Produto **tint × textura em espaço codificado**, cuja exatidão depende do `pow(2.2)` (ver §2.2) | `FillGBuffer.glsl:4179,4192` | alta (acoplada a I1) | Corrigir I1 sem mover o produto para linear **introduz erro maior** (+182 % em 0,2; +11 % em 0,5). Hoje, com 2.2, o erro vem do decode, não do produto. |
| **I4** | **Dois tonemaps por frame**: ACES no deferred, Reinhard no forward auxiliar | `ToneMapping.glsl:1185-1189` vs `DrawRenderables.glsl:2110` | média | Auxiliares não casam de cor com a cena; em captura, gizmos/overlays podem destoar. |
| **I5** | TAA comprime o HDR (`c/(1+Lk)`) e "descomprime" (`c/(1−Lk)`) com luma recalculada | `TemporalAA.glsl:1514-1530,1683`; `Color.glsl:145-156` | média | Round-trip **não é inverso exato**: perde energia nos realces; o resultado depende do `k = 70·exposição`. |
| **I6** | `AUTO_CONTRAST` **desliga** sombras/highlights | `ToneMapping.glsl:1304` vs `:1314` | média (produto) | Sliders de UI sem efeito no modo automático. |
| **I7** | Auto-contraste usa **Narkowicz** para achar a janela e **ACES Hill** para renderizar | `:1314-1321`; `Color.glsl:6-32` | média | A janela `[0,1; 0,9]` é calculada numa curva que não é a aplicada ⇒ contraste efetivo desvia do pretendido. |
| **I8** | Auto-contraste opera em valores **já codificados em sRGB** e depois o dither quantiza | `:1311` → `:1314` → `:1161` | baixa/média | Ganho não linear; pode estourar 1,0 e ser cortado pelo framebuffer. |
| **I9** | Dither é **±1 LSB** (`n ∈ [−1,1]` × 1/255), não ±½ LSB, e `floor` permite 257 níveis | `:1159-1169` | baixa | Ruído ~2× maior que o necessário; último código pode passar de 1,0. |
| **I10** | Compressão de croma com limiar **absoluto pré-exposição** | `:1296` | baixa/média | Dessaturação de sombras varia com hora do dia/exposição. |
| **I11** | Normal map força `z = abs(z)` (convenção **+Z/OpenGL**) e usa escala 255/127 | `FillGBuffer.glsl:3398-3403` | baixa (layout) | Normal maps DirectX (Y-down) ficam com Y invertido se não houver flip no import. |
| **I12** | Vídeo **sempre BT.709 limited**, metadados só logados | `VideoColorConversionApprox.glsl:955-958`; `strings:249219-249227` | média | Conteúdo BT.2020/full-range sai com matriz e nível errados. |
| **I13** | `KEEP_LINEAR_COLOR_SPACE` + `LinearToSrgbBlit` = encode duplo **se** aplicados ao mesmo destino | `ToneMapping.glsl:1310-1312`; `LinearToSrgbBlit.glsl:876` | latente | Imagem "lavada"; hoje não há evidência de uso conjunto. |
| **I14** | `SPEC-POST-AA-LENTE:328,824` descreve o termo de sombra com **raiz** (`√(1−e^{−3g})`); o código **eleva ao quadrado** `(1−e^{−3g})²` (a função `EX_8684338226774033990` é `x*x`, `ToneMapping.glsl:231-234`) | `ToneMapping.glsl:1201` | doc | Correção de documentação; o `√` não existe. |
| **I15** | `saturate` dentro do ACES + HSV depois | `:1187,1309` | baixa | Realces > 1 perdem matiz antes da saturação; não há como recuperar. |
| **I16** | Roughness lida como **roughness** no GBuffer e como **glossiness (`1−r`)** no passe alfa | `FillGBuffer.glsl:4243` vs `AlphaPass.glsl:5163-5164` | média | Objetos opacos e transparentes do mesmo material têm brilho especular oposto; com o mesmo roughness nominal, o vidro fica polido onde o sólido é fosco. |
| **I17** | A função de decode sRGB usa o **limiar do encode** (`0,0031308`) em vez de `0,04045` | `Color.glsl:65-70` | média | Para 10/255…16/255 (0,04…0,063) o valor já coincide; para 1/255…10/255 (0,004…0,04) o decode é **1,1×–3,9×** claro demais, com salto em 0,0032. Banding/“leite” nas sombras — só no caminho `sunglobal`. |

Observações que **não** são inconsistências (verificadas e coerentes):

- O bloom é somado **no mesmo domínio** em que é gerado (pré-×30,6) e depois escalado junto — não há dupla exposição do bloom **[C]** (`ToneMapping.glsl:1290-1298`).
- A exposição é aplicada **uma única vez** no caminho deferred **[C]** (`:1298`); o `TONEMAP_SAMPLES` do TAA aplica uma compressão diferente, não a exposição de display (§I5).
- O céu é escrito em `/30,6` e lido em `×30,6` — fecha **[C]** (`SkyAtmosphere.glsl:2814` ↔ `ToneMapping.glsl:1294`).

---

## 7. Mapa Hestia

### 7.1 Estado atual (v1, three.js/WebGL2)

| Etapa | Como está hoje | Evidência |
|---|---|---|
| Entrada de cor | `THREE.Color` em `#rrggbb` sRGB → **linear-sRGB na ingestão** (`ColorManagement.enabled = true`, working space `LinearSRGBColorSpace`) | `node_modules/three/src/math/ColorManagement.js:21,23`; `CONTRATO-CENA.md:109` |
| Texturas | cor em `SRGBColorSpace`, normal/roughness em `NoColorSpace`; em WebGL2 o three sobe como **`SRGB8_ALPHA8`** (decode por hardware, EOTF exata) | `packages/render/src/model3d/texturas3d.ts:233`; `node_modules/three/src/renderers/webgl/WebGLTextures.js:214` |
| Material | `MeshStandardMaterial` (F0 ≈ 0,04 dielétrico, metalness/roughness lineares); normal map declarado **DirectX (Y para baixo)** | `packages/render/src/model3d/materiais3d.ts:127-135`; `texturas3d.ts:10` |
| Iluminação | `HemisphereLight` + `DirectionalLight` com intensidades arbitrárias (2,2 / 2,4); sem unidade física | `packages/render/src/familia/visualizador.ts:97-98` |
| Tonemap | **nenhum** (`NoToneMapping` default); clip duro em 1,0 | `node_modules/three/src/renderers/WebGLRenderer.js:246` |
| Exposição | **nenhuma** no viewport; `ACESFilmicToneMapping` + `exposure 1,05` **só** no preview de material | `apps/web/src/ui/dialogs/materials/cenaMaterial3d.ts:19-20` |
| Saída | canvas com `outputColorSpace = SRGBColorSpace` (encode exato no shader); miniatura **JPEG** via `toDataURL` | `WebGLRenderer.js:276`; `apps/web/src/editor/miniatura.ts:34,39` |
| Arquivo | **não existe** PNG/EXR/ICC no renderer | — |

Ou seja: a v1 já está **correta em espaço de trabalho e em decode de textura** (melhor que o Enscape nesse ponto), mas **sem HDR, exposição, tonemap, bloom e arquivo**. O `ACESFilmicToneMapping` do three é o **mesmo fit de Hill** do Enscape (mesmas `ACESInputMat`/`ACESOutputMat` e o mesmo `RRTAndODTFit`), com uma única diferença de escala: `color *= toneMappingExposure / 0,6` em vez de `×2,0` (`node_modules/three/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js:35-78`). Para reproduzir o Enscape, `toneMappingExposure = 2,0 × 0,6 = 1,2`.

### 7.2 Contrato de cor proposto (normativo para o Hestia)

1. **Espaço de trabalho:** linear-sRGB, **D65**, `f32` na CPU e no shader. Nada de ACEScg, XYZ ou Rec.2020 como working space (ACEScg entra só dentro do tonemap, como matriz).
2. **Unidade:** `1.0 = 1 cd/m²`. **Sem** o divisor 30,6. Se um dia for necessário importar um EXR do Enscape, converter com `×30,6` **na importação**, nunca no shader.
3. **HDR:** alvo `Rgba16Float` (teto 65504, como o original). Albedo/GBuffer em `Rgba8Unorm` **com encode sRGB na escrita**, como o original — mas **decodificado com a EOTF exata** e **produto de tint feito em linear** (§7.3, passo 2).
4. **Texturas:** um único ponto de decode — view/sampler `*_SRGB` no wgpu (`Rgba8UnormSrgb`) ou `srgb_to_linear()` exato. **Proibido** `pow(2.2)` em material. Normal/roughness/mask são dados: sampler linear.
5. **Exposição:** aplicada **uma vez**, no início do passe de tonemap, como multiplicador escalar (`1/(1,2·2^EV)` se copiarmos a calibração do original, ou `2^−EV` puro se adotarmos EV fotográfico). **Nunca** em TAA, bloom ou GI.
6. **Tonemap:** ACES Hill com as **mesmas** `M_in`/`M_out` e o mesmo fit (`ToneMapping.glsl:1171-1189`), com `toneMapScale` explícito no uniform (o `2,0` do original vira um parâmetro documentado, não um literal escondido). Em three, `ACESFilmicToneMapping` já é esse fit — basta `toneMappingExposure = 1,2` para casar a escala (`tonemapping_pars_fragment.glsl.js:56`).
7. **Encode sRGB:** **exatamente um**, no último passe antes da quantização (present ou encode de arquivo). Se houver TAA/upscale, o buffer intermediário fica **linear**.
8. **Dither:** imediatamente antes do `unorm8`, amplitude **½ LSB** triangular, com hash determinístico por pixel e seed de frame (`BENCHMARK:216`).
9. **PNG:** 8 bits + `iCCP` com `sRGB2014.icc` (copiar o perfil é opcional; um ICC sRGB canônico serve). **EXR:** `f32` (não `half`), **sem clamp**, **sem gama**, com atributo `chromaticities` = Rec.709/D65, gravado **antes** do tonemap e com a exposição **aplicada** (documentar no `case.json`).
10. **Preview:** o header do shm já carrega `colorSpace u8 (srgb|linear)` (`ARQUITETURA-RUST.md:289`) — o apresentador **não pode** re-encodar. Se o sidecar manda `srgb`, o canvas só copia.
11. **Vídeo:** BT.709 limited como default declarado; se entrar BT.2020, escolher a matriz pelos metadados (`color_primaries`/`color_trc`), não por heurística.
12. **Normal map:** declarar a convenção no contrato (Hestia hoje diz **DirectX Y-down**, `texturas3d.ts:10`; o Enscape usa **+Z/OpenGL**, `FillGBuffer.glsl:3398-3400`) e converter **no import**, com teste de esfera.

### 7.3 Onde cada transformação entra no Hestia (alvo)

| # | Passe | Módulo/crate alvo | O que faz em cor | Gate |
|---|---|---|---|---|
| 1 | Import de textura | host/`render-raster` upload | sRGB→linear **na amostragem** (`*_SRGB`); mips gerados em **linear** (ou geração sRGB-aware, como `m_mip_srgb`) | patch 18 % cinza, 10/255 e 128/255 |
| 2 | GBuffer write | `render-raster` | decode exato de word0/word1 → produto **em linear** → re-encode sRGB 1× no alvo `Rgba8Unorm` | dois 0,5-sRGB devem dar `0,04581` linear (não `0,25`) |
| 3 | Material | `render-raster` | F0 = 0,08·spec (ou metalness/roughness do contrato); emissivo **linear HDR** em `f16`, sem clamp | esfera metal 0/0,5/1 |
| 4 | Luz direta + IBL | `render-raster`/`render-atmosphere` | radiance em **cd/m²** direto no `Rgba16Float` (sem `/30,6`) | pico do disco solar; `inf` proibido |
| 5 | GI + AO | `render-raster` | radiance linear, `Rgba16Float` | energia de 1 bounce |
| 6 | Bloom | `render-post` | downsample Karis + upsample tent; escolher **um** domínio e documentar: pré-exposição (fiel ao original) ou pós-exposição (estável sob auto-exposição) | energia total ≈ cena |
| 7 | Exposição | `render-post` | histograma log2 (64 bins) sobre luminância linear; `EV` + adaptação | `EV` convergido em ≤ 60 frames |
| 8 | Tonemap | `render-post` | ACES Hill + `toneMapScale` + vinheta + S/H + auto-contraste opcional (um ou outro) | ΔE2000 vs referência |
| 9 | Grade | `render-post` | tint/saturação **em linear antes do ACES** (correção em relação ao original, que faz depois) | patch de cor |
| 10 | Encode | `render-post` | sRGB exato 1× → dither ½ LSB → `u8` | round-trip 8 bits |
| 11 | Arquivo | `render-post` | PNG+ICC; EXR `f32` linear | ΔE do PNG; EXR com pico > 1,0 |
| 12 | Preview | `render-service`/shm | respeitar `colorSpace` do header | nenhum encode duplo |

**v1 (mínimo para não regredir):** o three já entrega os passos 1 e 3 corretamente (decode sRGB por hardware, material linear, encode na apresentação). Não há GBuffer na v1 (forward). Falta apenas **fixar em teste** que o decode é o exato e **documentar** que `NoToneMapping` clipa tudo acima de 1,0.
**v1.5 (ainda em three/WebGL2):** render target `HalfFloatType`, exposição manual, ACES Hill próprio num `ShaderPass`, bloom simples, dither, PNG com ICC.
**v2 (wgpu/`render-post`):** cadeia completa, histograma, auto-exposição, EXR, camadas.

### 7.4 Testes mínimos (numéricos, sem referência do Enscape)

| # | Teste | Esperado |
|---|---|---|
| T1 | Encode sRGB de 0,18 linear | `0,46136` (118/255) |
| T2 | Decode exato de 0,4613 | `0,17995` |
| T3 | Decode `pow(2.2)` de 0,4613 | `0,18229` (**+1,3 %** — se o Hestia der isso, está com a fórmula errada) |
| T4 | Decode de 0,04 (10/255) | `0,003096`; `pow2.2` daria `0,000840` (3,7×) |
| T5 | Produto de dois encodes 0,5 (produto 0,25): `pow2.2` vs sRGB canônico vs correto | `0,04737` (+3,4 %), `0,05088` (+11,1 %), correto `0,04581` |
| T5b | Idem com 0,2 (produto 0,04) | `pow2.2` `0,00084` (−23 %), sRGB canônico `0,00310` (**+182 %**), correto `0,00110` |
| T5c | Decode do `Color.glsl:65-70` em 1/255…10/255 | 1,1×–3,9× acima do canônico, com salto em 0,0032 (I17) |
| T6 | Round-trip 8 bits com dither | erro ≤ ½ LSB, média ≈ 0 |
| T7 | ACES de 0,18 com `scale=2` | valor de referência fixo (golden), documentar o número |
| T8 | EXR: pico do sol | > 1,0 e ≤ 65504, sem `inf`/`NaN` |
| T9 | ΔE2000 do patch de 18 % entre PNG Hestia e PNG de referência | ≤ 1,0 (meta); P95 ≤ 2,0 (`BENCHMARK:240`) |
| T10 | Determinismo do PNG (hash) | 3 execuções → 1 hash (`BENCHMARK:216`) |

---

## 8. Confiança e lacunas

**Alta confiança [C]:**

- Ordem e fórmulas do tonemap (`ToneMapping.glsl:1159-1327`), incluindo ACES Hill, `×2,0`, matrizes, HSV, sRGB, auto-contraste, dither.
- `30,6` como divisor na escrita e multiplicador na leitura; histograma sobre `cena·30,6`.
- `pow(2.2)` no consumo do albedo em raster/alfa e decode sRGB (com o joelho trocado, I17) em `sunglobal`.
- Slots de textura, ausência de sampler sRGB, decode de normal map, máscara.
- Produto tint×textura em espaço codificado.
- `RGBA16F` do light buffer e teto 65504.
- Auto-exposição: bins, percentis, EV, boost, adaptação, clamp.
- PNG com ICC sRGB; EXR via OpenEXR.
- Hestia v1: `SRGB8_ALPHA8`, working space linear-sRGB, `NoToneMapping`, `SRGBColorSpace`, JPEG.

**Inferência [I]:**

- Formato exato do `HdrSceneTarget` (RGBA16F).
- Que o EXR é o buffer pré-tonemap e que o blit não roda no caminho normal.
- Que o bloom/upsample usa a **mesma** `k` que a atenuação `(1−k)` do tonemap.
- Que o sol/luzes são pré-divididos por 30,6 no upload (nenhum `/30,6` no `LightsTiledShading`).
- Que os mips de albedo são gerados em espaço gama (o flag `m_mip_srgb` existe no compressor, uso desconhecido).

**Lacunas [?]:**

| # | Lacuna | Como fechar |
|---|---|---|
| L1 | Origem/semântica do **30,6** | executar o renderer com `r_exposureBrightness` fixo e medir; ou achar a constante no CPU |
| L2 | `HdrSceneTarget` e destino do tonemap (8 bits? 10?) | dump de recursos em runtime / API de captura |
| L3 | EXR: unidade (buffer ou físico) e `half` vs `float` | abrir um `.exr` de `r_screenshotRawHdr` e ler o `pixelType` |
| L4 | Quando `AUTO_CONTRAST`, `KEEP_LINEAR_COLOR_SPACE`, `TONEMAP_SAMPLES`, `ABERRATION`, `DITHERING` são ligados | tabela preset→define (não está no dump) |
| L5 | Se existe LUT/grade fora dos shaders (asset/CPU) | inspecionar assets do produto; não há shader de LUT |
| L6 | Encode de vídeo: matriz/primárias realmente usadas | instrumentar o `sws_getContext` ou ler o metadata do arquivo gerado |
| L7 | Se o ICC é aplicado ao PNG de camadas | captura de teste com `identify -verbose` |
| L8 | Se `HDROutput` (display HDR) troca o encode | não há `#ifdef` correspondente nos shaders |

---

## 9. O que NÃO copiar

1. **`pow(2.2)` como decode de sRGB.** Use o decode canônico (three já faz por hardware, `SRGB8_ALPHA8`). A diferença é 1,3 % em médios e 3,7× em sombras. E **não copie o decode do `Color.glsl:65-70`**: ele usa o limiar do encode (I17).
2. **Multiplicar tint × textura em espaço codificado** (`FillGBuffer.glsl:4179`). Aqui está a armadilha: **funciona hoje** só porque o decode é `pow(2.2)`; no dia em que o decode canônico entrar (e ele deve entrar), o produto passa a errar **+182 %** em 0,2. Decodifique os dois, multiplique em linear, re-encode uma vez.
3. **O divisor 30,6.** É uma calibração sem derivação documentada; adotar `1.0 = 1 cd/m²` é mais simples e não muda nada visualmente, desde que a exposição seja ajustada.
4. **Dois tonemaps (ACES + Reinhard) no mesmo frame.** Um tonemap para tudo; auxiliares entram no mesmo buffer HDR.
5. **Compressão de croma com limiar absoluto pré-exposição** (`ToneMapping.glsl:1296`). Se quisermos dessaturar realces, faça em cromaticidade normalizada (`xy/Y`) ou depois da exposição.
6. **Grade (tint/saturação) depois do ACES.** Aplique em linear antes do tonemap; depois do ACES só se for um "look" intencional e documentado.
7. **Auto-contraste que desliga sombras/highlights e usa outra curva para calcular a janela.** Um único caminho de contraste, com a mesma curva.
8. **Dither de ±1 LSB com `floor`.** Use ±½ LSB triangular.
9. **Bloom com atenuação fixa do céu (0,15).** Se o céu for muito brilhante, resolva na radiância do céu, não no bloom.
10. **TAA que comprime/descomprime o HDR sem prova de inversibilidade.** Se precisar de estabilidade, acumule em log ou em um domínio comprovadamente invertível.
11. **Vídeo BT.709 hardcoded.** Leia os metadados.
12. **Cores de material como 4+4 bits** (specular/metal). O Hestia pode usar `f16`/`u8` com muito mais precisão no mesmo orçamento de banda em GBuffer próprio.
13. **`z = abs(z)` no normal map** sem declarar a convenção. Declare a convenção no contrato e converta no import.
14. **A dependência de `KEEP_LINEAR_COLOR_SPACE`** para evitar dupla codificação. Faça o encode em **um** lugar só, por construção do frame graph.
15. **A leitura de roughness como `r` num passe e `1−r` noutro** (`FillGBuffer.glsl:4243` vs `AlphaPass.glsl:5163-5164`). Um mapa, uma semântica (glTF: roughness direto).

---

### Referências cruzadas

- `SPEC-MATERIAIS-PBR:§1.2` (layout do GBuffer), `:§2.1` (F0), `:24` (registro de 28 bytes).
- `SPEC-POST-AA-LENTE:§6.1` (tabela do tonemap — corrigir I14), `:§2` (bloom), `:§5` (TAA).
- `SPEC-ATMOSFERA-V2:§5` (tonemap/exposição), `:23,64,149-151,737-738` (física e escala 30,6).
- `SPEC-CENA-E-CAPTURA:§2.4` (PNG/ICC/EXR), `:§2.5` (encoders).
- `BENCHMARK:§3.2` (determinismo), `:§4.1` (ΔE2000, histograma), `:486` (risco R10 — OETF).
- `ARQUITETURA-RUST:§3` (`render-post`), `:289` (header do shm com `colorSpace`).
- `CONTRATO-CENA:§2.4` (cores e texturas).
