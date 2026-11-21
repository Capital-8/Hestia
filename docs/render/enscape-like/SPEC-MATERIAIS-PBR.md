# SPEC-MATERIAIS-PBR — materiais, PBR e GBuffer do Enscape, para reimplementação original

**Task:** F0.12 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Produto analisado:** Enscape 4.21.0.1088 (pacote `solid_full.bin`, codec de `SHADER-CODEC.md`)
**Método:** leitura estática de **61 arquivos decodificados nesta task** (de um total de 421 `.glsl` + 9 `.inl/.rgen/.rint/.h` = 430 no pacote) com o codec `+0x0A` da F0.9, sem Ghidra, mais `renderer.strings.txt` (CVars) e o contrato de cena do Hestia. Nenhum código de produção foi alterado; nenhum shader foi copiado.
**Escopo:** caminho completo material → textura → GBuffer → iluminação PBR → passes alfa/transparentes, com constantes e layout de bits, suficiente para implementar em Rust/WGSL.

> **Convenção de citação.** `arquivo:linha` refere-se à **linha do texto decodificado**. Os arquivos de trabalho desta task estão em `/tmp/opencode/f012/dec/` (extraídos de `/tmp/opencode/enscape/solid_full.bin` com o algoritmo de `SHADER-CODEC.md` §4.4; script `extract_mat.py`). O dump é pré-processado (includes expandidos, `#line` preservado) e os identificadores são `EX_<hash>`; os nomes usados aqui (`albedo`, `roughness`, `f0`, …) são **nossos**, inferidos por assinatura, tipo e uso.
> **Confiança:** **[C]** confirmado no código/asset · **[I]** inferido (justificado) · **[?]** desconhecido.

---

## Resumo executivo

1. **O GBuffer é "packed-u32", não um conjunto de floats.** Três alvos `r32ui` obrigatórios — albedo, normal+mistura, normal geométrica — mais profundidade. Material ID, object ID, cor média do material e velocidade são alvos **opcionais** por `#define` (`FillGBuffer.glsl:3912-3961`). Total obrigatório: **12 B/px** + depth. **[C]**
2. **Word "albedo"** = `RGBA8` de cor em **sRGB** nos 24 bits baixos + **dois campos de 4 bits** (specular e "metal/IOR") nos 8 bits altos (`GBufferEncoding.glsl:282-294`). A conversão para linear acontece **no passe de iluminação** (`LightsTiledShading.glsl:5731`), não na escrita — economia de banda deliberada. **[C]**
3. **Word "normal"** = normal octaédrica em **11+11 bits** + roughness em **8 bits** + tipo de material em **2 bits** (`GBufferEncoding.glsl:159-172`), com **dither de ±½ ULP** para matar banding (`GBufferEncoding.glsl:214-227`). **[C]**
4. **Word "normal geométrica"** = octaédrica 11+11 + campo de 7 bits (magnitude de movimento/cobertura) + 1 bit de origem + tipo de material 2 bits (`GBufferEncoding.glsl:173-185`). A iluminação usa essa normal para deslocar raios de sombra; a normal sombreada vem do mapa. **[C]**
5. **Roughness é perceptual (0…1) em 8 bits; α = r² é derivado no consumo** (`AlphaPass.glsl:365-371`, `GBufferEncoding.glsl:252-266`). O **mapa** de roughness é lido de forma **contraditória**: `.r` direto no GBuffer (`FillGBuffer.glsl:4243`) e `1 − .r` (glossiness) no passe alfa (`AlphaPass.glsl:5163-5164`). É a maior inconsistência encontrada; **não copiar** — adotar glTF (roughness direto). **[C]** para o código, **[I]** para a intenção.
6. **BRDF = GGX height-correlated + Smith + Schlick**, difusa tipo Lambert modulada por Fresnel (termo "FD90"), e **fator 1/π aplicado uma única vez no fim do loop de luzes** (`LightsTiledShading.glsl:5690`). `D = α/(NdotH²(α−1)+1)²` sem 1/π; `V = 0.5/(λV+λH)` já inclui 1/4. **[C]**
7. **F0 dielétrico = `0.08·specular`** (specular default 0.5 → F0 = 0.04), com curva estendida até 0.16 quando `specular > 0.5` (`BRDFlib.glsl:207`, `Gi.glsl:5746-5748`). Metálico faz `mix(F0_dielétrico, albedo, metal)` e zera a difusa (`LightsTiledShading.glsl:5690`). **[C]**
8. **IBL = split-sum com LUT de 3 canais** (escala especular, bias especular e **termo difuso de Fresnel − 0.5**), eixo X = `NdotV²`, eixo Y = roughness; o cubemap tem **7 mips** com `mip = sqrt(r)·5` e o mip 6 é a irradiância (`BrdfLut.glsl:1526-1542`, `BRDFlib.glsl:25-32`, `:92-95`). **[C]**
9. **Cinco slots de textura por material**: `albedo`, `normal` (com height no alfa), `roughness` (canal R), `mask` (alpha/cutout) e `custom`; mais **matriz UV 2×3 por slot** e um modo **world-space** planar/box (`ModelTexturingConstants.glsl:4-14`, `ModelTexturing.glsl:261-292`, `:211-237`). Texturas são bindless (`texture2D[]` + sampler único) com streaming por mip (`BindlessTexturing.glsl:144-168`). **[C]**
10. **O material é um registro de 28 bytes** com 4 palavras `packUnorm4x8`, um `uvec2` (emissivo em half3 **ou** parâmetros de grama), cor média + bucket de classificação e um campo não identificado. **Não há altura, AO, clearcoat nem espessura como campos próprios** — o que existe é tipo de material (5 valores), um bit de "vidro fosco" e a escala de displacement. **[C]**
11. **Transparência não passa pelo GBuffer.** Vidro e água são sombreados num passe *forward* com **camadas de profundidade (até 4)**, refração em espaço de tela com Snell, aberração cromática de 3 % e composição "under" de trás para frente (`AlphaPass.glsl:5310-5330`, `:5645-5649`, `AlphaCompositePass.glsl:3052-3080`). **[C]**
12. **Clearcoat é um brilho aditivo separado**: passe próprio que lê o GBuffer, filtra por `MATERIAL_CLEARCOAT`, usa **F0 = 0.04 e roughness = 0.005** (constantes em `BRDFlib.glsl:225` e `:221`) e soma especular sobre a cena já composta (`AlphaClearCoat.glsl:3228-3299`). Não é uma segunda camada de BRDF no material. **[C]**
13. **Displacement é parallax occlusion mapping** no espaço UV, até 256 iterações (variante quadtree com mips), lendo a **altura do canal alfa do mapa de normal**, escala `0.25 × material.z` (`Displacement.glsl:1-4`, `FillGBuffer.glsl:3702-3710`). **[C]**
14. **Custo assimétrico**: material é barato (2 words + 5 lookups bindless), mas o passe alfa com blur de refração custa **16 taps (default) / 48 taps (HQ)** por pixel-camada (`AlphaPass.glsl:5455-5460`) e o POM pode chegar a 256 iterações com até 12 mips (`Displacement.glsl:5-70`). **[C]**

---

## 1. GBuffer

### 1.1 Alvos e formatos

O GBuffer é escrito em **MRT de inteiros sem sinal**, com duas variantes de escrita: `imageStore` (compute/`gBufferImageStore`) ou `layout(location=N) out` (MRT clássico).

| Alvo | Formato declarado | Conteúdo | Obrigatório | Evidência |
|---|---|---|---|---|
| `GBufferAlbedo` / `gBufferAlbedo` | `r32ui` | cor + specular(4b) + metal/IOR(4b) | sim | `FillGBuffer.glsl:3912`, `:3929` |
| `GBufferNormals` / `gBufferNormalWS` | `r32ui` | normal octaédrica + roughness + tipo | sim | `FillGBuffer.glsl:3913`, `:3930` |
| `GBuffeNormalsGeometric` / `gBufferNormalGeometricWS` | `r32ui` | normal geométrica + movimento + tipo | sim | `FillGBuffer.glsl:3914`, `:3931` |
| `GBufferMaterialIndex` | `r32ui` | índice em `Materials[]` | opcional (`STORE_MATERIAL_ID`) | `FillGBuffer.glsl:3915-3917` |
| `GBufferObjectIndex` | `r32ui` | hash de 24 bits do instance id | opcional (`STORE_OBJECT_ID`) | `FillGBuffer.glsl:3919-3921` |
| `GBufferAvgMaterialColor` | `vec4` (8-bit) | cor média para GI aproximada | opcional (`STORE_AVG_MATERIAL_COLOR`) | `FillGBuffer.glsl:3923-3925` |
| `gBufferVelocityUV` | `vec2` (RG16F) | velocidade em UV | opcional (`VELOCITY`) | `FillGBuffer.glsl:3957-3961`, `:4443` |
| profundidade | depth buffer | reverse-Z (`DEPTHBUFFER_FAR_PLANE = 0`) | sim | `AlphaPass.glsl:124-136` |

- O `uimage2D` com `layout(r32ui)` prova o formato `R32_UINT` (`FillGBuffer.glsl:3912-3924`); do outro lado, os consumidores leem esses alvos como `usampler2D` (`LightsTiledShading.glsl:5469-5477`).
- `DepthNormals` é um alvo **empacotado**: `x` = bits da profundidade (`uintBitsToFloat`), `y` = word de normal+roughness (`LightsTiledShading.glsl:5722-5726`). Na prática `R32G32_UINT` (ou duas `R32_UINT` irmãs). **[I]** para o formato exato, **[C]** para o uso.
- `gBufferMaterialIndex` indexa `Materials[]` (`FillGBuffer.glsl:4344`), que é `std430` (`FillGBuffer.glsl:3565-3570`).
- **Object ID** é `hash24(instance + 1)`, com `hash24(x) = ((x ^ x>>12) * 0xec4bf5) & 0xFFFFFF` aninhado duas vezes (`GBufferEncoding.glsl:21-27`, uso em `FillGBuffer.glsl:4331`). Existe para o layer "object ID" da captura em camadas.
- **Cor média do material** é a albedo sem textura (ou a média da textura, se `AVG_TEXTURE_COLOR`), usada como *fallback* em GI barata (`FillGBuffer.glsl:4343-4353`).

### 1.2 Word A — albedo + dois campos de 4 bits

Empacotamento (`GBufferEncoding.glsl:282-288`):

```
lo24  = round(255 · saturate(albedo.rgb))            // 3 × 8 bits, sRGB
b24..27 = round(15 · saturate(specular))             // canal G da palavra de offset 8 (§4.1)
b28..31 = round(15 · saturate(metalOrIor))           // canal R da palavra de offset 8
```

Decodificação (`GBufferEncoding.glsl:289-294`): `albedo = unpackUnorm4x8(word).xyz`, `extras = ((word>>24)&15, (word>>28)&15)/15`.

- **A albedo é armazenada em sRGB**, não linear: o passe de iluminação faz `pow(2.2)` (`LightsTiledShading.glsl:5731`) e o passe alfa idem (`AlphaPass.glsl:5171`, `:1819-1826`). A conversão é **γ 2.2 pura**, não a EOTF sRGB por partes. **[C]**
- A quantização 4+4 bits dá passos de 1/15 ≈ 0.067 em `specular` e em `metal/IOR` — grosseiro, mas suficiente porque `F0` só varia 0…0.16 na prática (§2.1). **[I]**
- `extras.y` tem **dupla leitura**: no deferred vale como *metalness* (`difusa × (1−y)`, `F0 = mix(0.08·spec, albedo, y)` — `LightsTiledShading.glsl:5690`, `BRDFlib.glsl:205-212`) e no passe alfa vale como *IOR normalizado* (`ior = max(0.4, x)·2.5` — `AlphaPass.glsl:5179`). Como vidro nunca entra no GBuffer e metal nunca entra no passe alfa, um único slider serve aos dois — é um atalho de autoria, não um modelo físico. **[C]** para as duas fórmulas, **[I]** para a coexistência.
- Em `LIGHTVIEW`/`WHITEMODE`/`ARTMODE` os extras são **forçados** a `(0.5, 0.0)` e a roughness a `0.8` (`FillGBuffer.glsl:4266-4268`; constantes em `AlphaPass.glsl:165-166`).

### 1.3 Word B — normal + roughness + tipo

```
b0..1   = tipo de material (0..3)                    // 2 bits
b2..9   = round(255 · roughness)                      // 8 bits, perceptual
b10..20 = round(2047 · oct.y)
b21..31 = round(2047 · oct.x)
```

- `oct` = codificação octaédrica **projetiva** (`p = n.xy/(|nx|+|ny|+|nz|)`, com dobra do hemisfério negativo — `GBufferEncoding.glsl:130-135`), decodificada por `v = (px,py,1−|px|−|py|)`, com reflexão quando `v.z<0` (`GBufferEncoding.glsl:114-129`).
- **Dither de quantização:** se `fwidth(normal) > 1e-6` (superfície com normal variando), soma-se `(rand−0.5)/2048` às coordenadas octaédricas antes de quantizar (`GBufferEncoding.glsl:214-227`). Isso é exatamente ±½ ULP de 11 bits e elimina banding em normais suaves. **Vale copiar a ideia** (é a única "esperteza" do layout que se paga).
- A roughness é **perceptual**: `α = r²` é calculado no consumo (`AlphaPass.glsl:368-370`), e `r` tem piso de `2e-4` (`AlphaPass.glsl:362`).
- O tipo de material é **lido do byte A da palavra de offset 8** (a mesma que carrega `metal/IOR`, `specular` e o mix de textura), mascarado com `~128` e **clampado a 0..3** (`GBufferEncoding.glsl:278-281`). Logo `MATERIAL_GLASS = 4` **nunca aparece no GBuffer** (é clampado a `SUBSURFACE = 3`); vidro existe só no passe alfa. **[C]**
- `LIGHTVIEW` troca a normal por `(luz, 0)` e força `MATERIAL_CLEARCOAT → STANDARD` (`FillGBuffer.glsl:4266-4276`).

### 1.4 Word C — normal geométrica + movimento/cobertura

```
b0..1   = tipo de material
b2..8   = round(126 · motion)                         // 7 bits; 127 = sentinela "1.0 exato"
b9      = origem do valor sub-1 (0 = animação, 1 = LOD de cluster)
b10..20 = round(2047 · octGeom.y)
b21..31 = round(2047 · octGeom.x)
```

- A normal geométrica **não** é a normal do vértice: é reconstruída por `cross(dFdx(posView), dFdy(posView))`, isto é a normal **facetada** do triângulo (`FillGBuffer.glsl:4259`, gravada em `:4309`). Vantagem: faces planas ganham *bias* de sombra correto mesmo com normais suavizadas no vértice. Ela serve de referência para *shadow rays* (`LightsTiledShading.glsl:5722-5729`). **[C]**
- O campo de 7 bits é **magnitude de movimento** (animação de vegetação) e, quando o bit 9 está ligado, **cobertura dither de LOD de cluster**. Evidência: `GBufferMaterialTypeDebug.glsl:1287-1294` mapeia "modo 4 = movement magnitude" a esse campo, e `FillGBuffer.glsl:4306-4309` faz `max(animação, ditherLod)`.
- Um flag da **palavra de offset 12** (`word12.g > 0`) **força** o campo a 127 = 1.0 (`FillGBuffer.glsl:3733`/`:3745` empacotam em `.y`; `FillGBuffer.glsl:4300` lê; `GBufferEncoding.glsl:178` aplica). Efeito: material estático reporta movimento 1.0. **[C]** para o mecanismo, **[?]** para o nome semântico do flag.
- Decodificação com dois significados (`GBufferEncoding.glsl:196-205`): `a = flag && v<1 ? v : 0` (LOD), `b = !flag && v<1 ? v : 0` (movimento).
- Detalhe fino: a escala de escrita é **126** e a de leitura **1/127** (`GBufferEncoding.glsl:177`, `:200`), sobrando `127` como sentinela de 1.0 exato. Sem isso não haveria como distinguir "1.0" de "0.992". **[C]**

### 1.5 Profundidade, velocidade e "quem lê o quê"

- **Profundidade**: passe Z separado (`FillGBufferZ.glsl`) escreve só depth com **alpha dither estocástico** para geometria mascarada (`FillGBufferZ.glsl:1815-1859`): `if (visibility < rand) discard`, com `return` antecipado quando `visibility == 1` (opaco). O passe principal usa **reverse-Z** e deriva a normal de face por `cross(dFdx, dFdy)`.
- **Velocidade**: `velocityUV = 0.5·(clipAtual.xy/w + jitter − clipAnterior.xy/w)` em UV de tela, com a matriz do frame anterior vindo do UBO `GBufferParams` (`FillGBuffer.glsl:4443`, `GBuffer_Interface.glsl:53-67`). Note que a jitter da TAA é **somada** para estabilizar o vetor.
- **`GBuffer_Interface.glsl` não descreve o GBuffer**: apesar do nome, declara o UBO `GBufferParams` (`mat4` view-proj anterior + 4 `vec4` de vento + `vec2` jitter + 3 floats de grama/LOD bias + 1 float). É um erro de nomenclatura do original, útil para não nos confundirmos. **[C]**
- Consumidores: iluminação tiled lê `DepthNormals.x/.y` + `AlbedoTex` + `GeometricNormals` (`LightsTiledShading.glsl:5469-5477`, `:5722-5731`); GI/RT leem os mesmos words (`Gi.glsl:4576-4614`); o debug de tipo de material lê só `GBufferNormal` (`GBufferMaterialTypeDebug.glsl:1254-1296`).

### 1.6 O que **não** está no GBuffer

Emissivo, opacidade de blend, clearcoat e espessura de subsurface **não** têm canal — e o *IOR efetivo* usado na refração de vidro também não é lido do GBuffer (o campo de 4 bits existe, mas vidro nunca escreve o GBuffer). Emissivo é um passe aditivo separado (§6), opacidade vive no passe alfa com camadas, clearcoat é recomposto por um passe dedicado (§5.4) e a espessura vem da profundidade da camada seguinte. Essa é a decisão de arquitetura mais importante a **não** copiar cegamente (§10).

---

## 2. BRDF / PBR

### 2.1 Convenções de entrada

| Grandeza | Fórmula | Evidência |
|---|---|---|
| roughness perceptual | `r = clamp(textura.r ou padrão, 0…1)` | `FillGBuffer.glsl:4243` |
| α (GGX) | `α = r²` | `AlphaPass.glsl:368-371` |
| piso de roughness | `r ≥ 2e-4` | `AlphaPass.glsl:362` |
| F0 dielétrico | `F0 = 0.08·specular`, com `specular` default `0.5` ⇒ **0.04** | `BRDFlib.glsl:207`, `:211` |
| F0 estendido | `specular ≤ 0.5 → 0.08·s`; `specular > 0.5 → 0.16·(1.5·s − 0.5)` (máx. 0.16) | `Gi.glsl:5746-5748` |
| F0 metálico | `mix(F0_diel, albedo, metal)` | `BRDFlib.glsl:205-212` |
| metal = 1 | F0 = albedo; difusa multiplicada por `1−metal` | `LightsTiledShading.glsl:5690` |
| clearcoat | F0 fixo **0.9** para o "metal" e F0 de superfície a partir de `0.08·spec` | `BRDFlib.glsl:226-237` |

Nota importante: **não existe `specularColor`** como no glTF. O "specular" é um escalar 0…1 que escala 0.08 (e satura em 0.16), e o **tint de reflexão** é a palavra 1 do material (`tex1.rgb`, §4), que no passe alfa também tinge a transmissão (`AlphaPass.glsl:5202`).

### 2.2 Termos do BRDF (todos em `BRDFlib.glsl`)

- **Atenção à convenção:** o struct do BRDF guarda `roughness = r²`, não `r` (`AlphaPass.glsl:5201`). Chamemos `α = r²` esse valor; o código então eleva ao quadrado de novo (`β = α²`) e usa `β` nas fórmulas.
- **D — GGX/Trowbridge-Reitz**, sem 1/π: `β = α²`, `f = NdotH²·(β−1) + 1`, `D = β / f²` (`BRDFlib.glsl:152-160`). Isto é `α²/((NdotH²(α²−1)+1)²)`, ou seja **π×** o `D_GGX` normalizado de Filament — coerente com o 1/π único no fim. Variante `CLAMP_GGX` usa `β = max(1e-5, α²)` (`:151-156`).
- **V — Smith height-correlated** (já inclui o 1/4 do denominador):
  `λV = NdotL·√((−NdotV·β+NdotV)·NdotV + β)`, `λH = NdotV·√((−NdotL·β+NdotL)·NdotL + β)`, `V = 0.5/(λV+λH)` (`BRDFlib.glsl:161-167`).
- **F — Schlick**: `F = F0 + (1−F0)·(1−NdotH)^5` com `pow5(x)=x⁴·x` (`BRDFlib.glsl:120-135`, `AlphaPass.glsl:255-259`).
- **Especular completo**: `spec = D · V · F`, anulado quando `NdotL == 0` (`BRDFlib.glsl:238-244`).
- **Difusa**: Lambert modulada por Fresnel de "FD90":
  `p = √r`, `FD90 = 0.5 + p + p·NdotH`, `Fd = F(1,FD90,NdotV)·F(1,FD90,NdotL)/1.03571` (`BRDFlib.glsl:136-143`). O `/1.03571` é normalização de energia empírica. **[I]** — a forma canônica é `FD90 = 0.5 + 2·r·NdotH²` (Burley); o original usa `√r` e `NdotH` linear. **[I]**
- **Aplicação final** (uma única vez, no fim do loop):
  `L += luz · ( albedo·(1−metal)·occlusão·Fd + spec ) · (1/π)` (`LightsTiledShading.glsl:5690`). Ou seja o 1/π ausente de D é compensado aqui — **não** dividir duas vezes. **[C]**
- **Compensação de multiscatter** (aplicada quando há termo difuso extra): `M = exp(−1.8·(1 − mix(0.9, albedo, √specular))·(1/NdotL + 1/NdotV))`, depois `spec' = mix(M·spec, F·T, F)` e `dif' = dif·(1−F)·M` (`BRDFlib.glsl:428-441`). O `0.9` é o "branco de referência" do modelo e o `1.8` é ajuste empírico. **[C]** para as equações, **[I]** para a intenção.

### 2.3 IBL (ambiente)

- **LUT split-sum de 3 canais** gerada por Monte Carlo com **128 amostras GGX** e acumulação multi-passe (`BrdfLut.glsl:1556-1568`, `:1526-1542`):
  - X de lookup = `NdotV²` (`BrdfLut.glsl:1576`) — gasta resolução perto do rasante;
  - Y de lookup = roughness perceptual;
  - R = escala especular `∫ G_vis`, G = bias `∫ (1−VoH)^5·G_vis`, B = **termo difuso de Fresnel − 0.5** (`BrdfLut.glsl:1528-1542`).
- **Uso** (`BRDFlib.glsl:399-407`): `t = LUT(sqrt(NdotV), sqrt(r))`, `a = mix(t.x, t.y, F0)`, `b = t.z + 0.5`, depois `a/den`, `b/den` com `den = (1−F0)·b + a`. É uma forma de conservação de energia que acopla especular e difusa — **diferente** do split-sum clássico de duas saídas. **[C]** para as equações, **[I]** para o nome "multi-scatter compensation".
- **Mapeamento roughness → mip**: `mip = sqrt(r)·(N−1)` com `N = 6` (`BRDFlib.glsl:3`, `:25-32`), isto é **cubemap de 7 mips**, e **irradiância difusa = mip 6** (`BRDFlib.glsl:92-95`). O prefilter é GGX importance-sampled por mip, com variante cosseno para o difuso (`CubeFilter.glsl:1687-1760`, `:1763-1772`).
- Espelho "puro" usa `roughness < 0.25` (`MIRROR_ROUGHNESS_THRESHOLD`, `AlphaPass.glsl:189`) para acionar reflexão traçada em vez de IBL (`AlphaPass.glsl:5561-5568`).

### 2.4 Normal mapping

- O mapa de normal é **RGB de 3 canais com Z autorado**, decodificado como `n = c·255/127 − 128/127` (≈ `2c−1` com leve *overshoot* em 0) e **`z = |z|`** (`ModelTexturing.glsl:653-657`, `:658-664`).
- O frame tangente é **derivado em espaço de tela** (`dFdx/dFdy` de posição e UV — *cotangent frame*), não dos atributos do vértice (`AlphaPass.glsl:5122-5126`); tangentes de vértice existem apenas para o POM (`FillGBuffer.glsl:3683-3700`).
- O parâmetro `normalScale` do Hestia **não tem equivalente exato**: o original escala a normal apenas indiretamente (via matriz UV). Se precisarmos de força de normal, é adição nossa. **[C]** para a ausência, **[I]** para a consequência.
- **Roughness derivada da normal filtrada (LEAN/Toksvig)**: o comprimento do vetor de normal decodificado (que encolhe sob mip) vira roughness extra — `r' = √(r² + 1/(2k))` com `a = |n|²`, `k = (3|n| − |n|·a)/(1−a)` (`FillGBuffer.glsl:4255`, `BRDFlib.glsl:271-281`). É a correção de *specular aliasing* do material e vale reimplementar.

### 2.5 Anti-aliasing de especular

Há uma função de "roughness de compensação por NdotL/NdotV" usada só em caminhos de ray tracing: `saturate((NdotV+NdotL)^(2^(−16r−1)) − 1 + NdotL)` (`BRDFlib.glsl:282-285`). É o clássico *specular AA* por variação de normal (equivalente ao Toksvig/LEAN). **[I]** para o nome, **[C]** para a fórmula.

### 2.6 Luzes de área — LTC

- O especular de luzes retangulares/lineares/discos/esferas usa **Linearly Transformed Cosines** com duas LUTs 2D de **64×64** (`LtcMat`, `LtcAmp`) e parametrização `coords = (roughness, √(1−μ))·63/64 + 0.5/64` (`AreaLightIntegrationLtc.glsl:54-58`, `:66-71`).
- Assets correspondentes no pacote: `ltc_mat64.dds`, `ltc_amp64.dds` (+ versões `fp16`, `INVENTARIO.md` §2). `LTC_USE_SPHERIC_APPROX = 1` liga a aproximação esférica (`AreaLightIntegrationLtc.glsl:3`).
- Para o Hestia, isso é F6 (qualidade alta): a LUT é pequena (64×64×2) e pode ser **gerada por código nosso** a partir do artigo original (Heitz et al., 2016). Não é necessária para a v1.

---

## 3. Texturas e filtragem

### 3.1 Slots

`ModelTexturingConstants.glsl:4-14`:

| Slot | Índice | Uso confirmado |
|---|---:|---|
| `TEX_SLOT_ALBEDO` | 0 | cor base, **misturada** com a cor do material pelo fator da palavra de offset 8 (byte B) (`FillGBuffer.glsl:4191-4196`) |
| `TEX_SLOT_NORMAL` | 1 | normal RGB + **altura no alfa** (usada pelo POM) (`FillGBuffer.glsl:4246-4263`, `Displacement.glsl:12-17`) |
| `TEX_SLOT_ROUGHNESS` | 2 | **canal R** = roughness no GBuffer, **gloss** no alfa (inconsistência do original; ver §9 L4) (`FillGBuffer.glsl:4243`) |
| `TEX_SLOT_MASK` | 3 | **canal R** = máscara de alpha/cutout (`AlphaPass.glsl:5169`) |
| `TEX_SLOT_CUSTOM` | 4 | textura custom (usada no slot de "cor custom" em variantes de material) (`ModelTexturing.glsl:317-324`) |

- `NO_TEXTURE_FLAG = 0xFFFFFFFF` (`ModelTexturingConstants.glsl:3`); o handle vive em `TextureHandles[]` = **5 uints por material** (`ModelTexturing.glsl:717-724`).
- **Não há slots dedicados a AO, metal, emissivo, height ou espessura.** Emissivo usa o índice do slot 0 (a albedo) com mix próprio (`EmissiveDrawIndirect.glsl:3320-3326`). AO não existe no modelo. **[C]**

### 3.2 UV: duas transformações + world-space

- Cada material guarda **30 floats** = 5 slots × 6 (`mat3x2`), mais **1 uint** com 2 bits por slot para o modo world-space (`ModelTexturingConstants.glsl:11-13`, `ModelTexturing.glsl:261-267`, `:250-260`).
- `uv' = M(2×3) · (uv,1)` — escala/rotação/translação por slot. Se `tex4.x == 0` (`PER_SLOT_TRANSFORMATION`), cada slot aplica a **sua** matriz; senão, a matriz do slot 0 vale para todos (`ModelTexturing.glsl:183-190`, `:293-308`).
- **Modos world-space** (`ModelTexturing.glsl:208-237`): `0 = none`, `1 = planar (x, −z)`, `2 = box` (escolhe o plano pelo maior componente da normal e usa `(z,y)`, `(x,−z)` ou `(x,y)`). O modo box do original **não** faz blend triplanar — é projeção dura por eixo dominante, com costura visível. **[C]**

### 3.3 Bindless, sampler e streaming de mips

- Um único sampler para todas as texturas: `sampler2D(SceneTextures[nonuniformEXT(id)], SceneTextureSampler)` (`BindlessTexturing.glsl:168`).
- Amostragem normal usa `texture()`/`textureLod()` com **LOD calculado** (`textureQueryLod`) para reportar pedidos de mip (`BindlessTexturing.glsl:236-262`).
- Streaming: `1 + residentBaseMipLevel` desloca o LOD real e `mipFade` injeta viés para *fade-in* (`BindlessTexturing.glsl:192-204`, `:248-253`); há um CVar de viés global (`r_textureLodBias`, `renderer.strings.txt:253094`) e um debug que colore o GBuffer pelo estado de streaming (`r_textureStreamingMipDebug`, `:253677`).
- **Pedido de mip por triângulo** (compute): densidade de texels = tamanho em mundo × resolução da textura, anisotropia = `log2(1/max(|N·V|,1e-3))` limitada, e `atomicMin` por textura (`CullTriangleMipRequestEstimation.glsl:1297-1332`). É feedback de tela → mip. Em WGSL isso traduz direto: `atomicMin` sobre `atomic<u32>` em *storage buffer* é suportado.
- **Filtragem**: além do trilinear do sampler, existem dois filtros bicúbicos prontos — Catmull-Rom 9 taps (`BindlessTexturing.glsl:19-47`) e B-spline/Catmull-Rom 4 taps (`:57-77`) — usados em passes específicos (panorama/upscale). O material em si **usa trilinear + anisotrópico do sampler**, não bicúbico. **[C]**

### 3.4 Formatos e espaço de cor

- Formatos de origem: `.ktx2` (KTX2/BasisU, `moonTexture.ktx2`, `grassNormal.ktx2`, …) e `.png` no manifesto; o sampler é único e as texturas vão para um array bindless de formato escolhido pelo loader (`install.xml`, `INVENTARIO.md` §2).
- Cor: as texturas de albedo são tratadas como **sRGB e linearizadas com γ 2.2** no shader (`AlphaPass.glsl:1819-1826`), não na amostragem (o sampler não é `SRGB`), o que permite guardar o **albedo já codificado** no GBuffer (§1.2).
- Normal e máscara: lineares, sem conversão.
- **Limite prático**: bindless por array de `texture2D` exige que todas as entradas compartilhem formato/dimensão de array (Vulkan/`GL_EXT_nonuniform_qualifier`); o original contorna com `TEXTURE_CLASSIFICATION_BUCKETS` e cor média quando a textura não cabe (`FillGBuffer.glsl:3717-3724`).

---

## 4. Parâmetros de material

### 4.1 Registro real (`Materials[]`, `std430`, 28 bytes)

Estrutura em `FillGBuffer.glsl:481-489` (mesma em `AlphaPass.glsl:481-489`):

| Offset | Tipo | Conteúdo decodificado | Evidência |
|---:|---|---|---|
| 0 | `uint` | **albedo** `packUnorm4x8`: RGB = cor sRGB, A = opacidade base (usada no passe alfa) | `AlphaPass.glsl:5149`, `:5153` |
| 4 | `uint` | **palavra 1**: RGB = *tint* de albedo **e** de reflexão; G = flag "força movimento 1.0"; A = **roughness padrão** | `FillGBuffer.glsl:4178`, `:4300`, `:4243`, `AlphaPass.glsl:5202` |
| 8 | `uint` | **palavra 2**: R = `metal/IOR` normalizado; G = `specular` 0…1; B = fator de mistura cor↔textura; A = **tipo de material** (+`0x80` = vidro fosco) | `FillGBuffer.glsl:4179`, `:4310`, `AlphaPass.glsl:5129-5131` |
| 12 | `uint` | **palavra 3**: R = modo de transformação UV (0 = por slot, 1 = uniforme); G = flag booleano (força movimento = 1.0, §1.4); B = **escala de displacement**; A = flag que desliga o mix de textura da albedo | `FillGBuffer.glsl:3646`, `:3704`, `:4430`, `AlphaPass.glsl:5157` |
| 16 | `uvec2` | **emissivo em 3 half** (`unpackHalf2x16(x).xy`, `unpackHalf2x16(y).x`) **ou** (`u16 tipo de grama`, `half parâmetro de grama`) — união por variante | `EmissiveDrawIndirect.glsl:3359`, `FillGBuffer.glsl:3663-3666` |
| 20 | `uint` | **cor média** `packUnorm4x8`: RGB = média; **A = bucket de classificação de textura (0…10)** | `FillGBuffer.glsl:3719`, `:4322` |
| 24 | `uint` | campo ainda não identificado (não lido nos shaders decodificados) | `FillGBuffer.glsl:488` **[?]** |

Tipo de material (`FillGBuffer.glsl:171-175`): `0 STANDARD`, `1 GROUND_GRASS`, `2 CLEARCOAT`, `3 SUBSURFACE`, `4 GLASS`. Bit 7 do byte (valor 128) marca "vidro fosco / refração difusa" e **só é lido no passe alfa** (`AlphaPass.glsl:5127-5132`).

**Não existe `alphaCutoff` por material.** O limiar do teste de cutout é a **visibilidade por instância** (byte alto de `transformVisibility`, `/255`, com 1.0 quando 0 — `FillGBuffer.glsl:559-567`), usada como multiplicador do alpha: `visibility·pow(mask.r,|N·V|) < dither` (`FillGBuffer.glsl:4430-4433`). Ou seja, o material não escolhe "0.5"; a instância é que carrega a opacidade. **[C]**

### 4.2 Defaults observados

| Parâmetro | Default | Evidência |
|---|---|---|
| `specular` | 0.5 (⇒ F0 = 0.04) | `BRDFlib.glsl:207` + `0.08·0.5` |
| `roughness` (quando sem mapa e sem padrão) | 0.8 nos modos de visualização | `AlphaPass.glsl:165-166` |
| `alphaCutoff` | **não existe** (o limiar é a visibilidade por instância, default 1.0) | `FillGBuffer.glsl:559-567`, `:4430-4433` |
| `metal/IOR` | 0.0 (⇒ IOR = 1.0, sem refração; metal 0) | `AlphaPass.glsl:5179` |
| escala de displacement | `0.25 × material.z` | `Displacement.glsl:1`, `FillGBuffer.glsl:3704` |
| IOR máximo | 2.5 | `AlphaPass.glsl:2461` |
| F0 de clearcoat | 0.04 | `BRDFlib.glsl:225` (`0.9` do "metal" em `:224`) |
| roughness de clearcoat | 0.005 | `BRDFlib.glsl:221` |
| `MASK_OUT_THRESHOLD_FACTOR` | 1.0 | `FillGBuffer.glsl:2930-2932` |

### 4.3 Mapa para o `Material` do Hestia

Contrato atual: `docs/render/CONTRATO-CENA.md:51`, `:284-297` (`id`, `name`, `color` sRGB, `gloss`, `opacity`, `metalness`, `alphaMode`, `doubleSided`, `normalScale`, `textures[{slot}]`, `textureMapping`).

| Hestia | Enscape equivalente | Situação |
|---|---|---|
| `color` (sRGB) | palavra 0 RGB + palavra 1 RGB (tint) | **2 campos** no original; Hestia tem 1. Colapsar em `color` e tratar textura como multiplicador é mais simples e suficiente — mas perde a mistura `mix()` do original (`FillGBuffer.glsl:4191-4196`). **[I]** |
| `gloss` ⇒ `roughness = 1−gloss` | roughness perceptual (palavra 1.A) | **OK**, mas o original guarda *roughness*, não gloss. Manter a conversão no host. |
| `opacity` | palavra 0.A × máscara | **OK** |
| `metalness` | palavra 2.R | **OK** (`metal` no deferred; IOR no vidro) |
| `alphaMode` (`opaque`/`blend`, `mask` v2) | tipo de material + presença da textura de máscara + visibilidade por instância | `alphaCutoff` é **adição nossa** (0.5 é o padrão glTF) — o original não tem o campo |
| `normalScale` | não existe | **adição nossa** |
| `doubleSided` | `gl_FrontFacing` + `sign(determinant)` | equivalente |
| `textures[slot]` = `color`/`normal`/`roughness` | slots 0/1/2 | **faltam** `emissive` (v2 do contrato), `height` (para POM) e `mask`/`ao` |
| `textureMapping` (metros, graus, repeat) | `mat3x2` por slot + modo world-space | **OK** e mais simples; falta o modo world-space (box/planar) |
| — | `specular` escalar (0…1) | **falta** no Hestia; default 0.5 reproduz F0 = 0.04 |
| — | IOR (vidro) | **falta**; precisa para vidro (§5.3) |
| — | tipo de material (clearcoat/subsurface/glass/grass) | **falta**; pode virar enum em v2 |
| — | `emissiveStrength` | **falta** (`r_emissive` liga o efeito, `renderer.strings.txt:253068`) |

**Resumo do que falta no Hestia:** `alphaCutoff`, `emissive` + `emissiveStrength`, `ior`, `specular`, `height` (POM), `transmission`/`thickness`, e um discriminador de *shading model* (standard/clearcoat/subsurface/glass). Nada disso é urgente para a v1 (raster PBR opaco), mas **vidro realista exige `ior` + `transmission`**.

---

## 5. Alpha, translucidez, vidro, clearcoat e displacement

### 5.1 Modos de alpha — como o original decide

Não há enum de `alphaMode` no shader; a decisão é **geométrica e por passe**:

1. **Cutout/máscara**: se existe textura de máscara, o fragmento é descartado quando
   `visibility · pow(mask.r, |N·V|) < dither(x,y) · MASK_OUT_THRESHOLD_FACTOR`
   (`FillGBuffer.glsl:4430-4433`, `ModelTexturing.glsl:677-690`). O expoente `|N·V|` engrossa a silhueta em ângulos rasantes (compensação de aliasing de folhagem). **[C]**
   - O dither é Bayer/`fract(52.98·fract(...))` sobre `gl_FragCoord` (`GBufferEncoding.glsl:72-79`), com semente extra por Z quando `r_opacityDitherZSeed` (`FillGBuffer.glsl:4418-4419`).
   - Em `ARTMODE` o limiar é fixo em 0.15 (`FillGBuffer.glsl:4422-4424`).
2. **Blend**: material classificado pelo host/loader como transparente (tipicamente `opacidade < 1` ou tipo `GLASS`) vai para o passe alfa (§6), que mantém **até 4 camadas por pixel** **[I]** (`MAX_DEPTHVALUES 4`, `AlphaPass.glsl:168`; CVar `r_alphaMaxLayerCount`, `renderer.strings.txt:252973`).
3. **Opaque**: tudo o mais.
4. `visibility` = byte alto do atributo `transformVisibility` (`/255`, com 1.0 quando 0), ou seja **opacidade por instância** para *fade*/LOD (`FillGBuffer.glsl:556-567`).

### 5.2 Passe alfa: refração, camadas e composição

- **Refração analítica em espaço de tela**: `refract` para dentro com `1/IOR`, avança por uma espessura limitada e `refract` para fora com `IOR`; o deslocamento em tela é limitado a **±6 px** e a espessura a `min(0.02, 3e-5/(|dFdx pos|+|dFdy pos|))` (`AlphaPass.glsl:5310-5330`).
- **Aberração cromática**: `EX_17848552187944504132 = 0.03` desloca R e B em sentidos opostos ao longo do vetor de refração (`AlphaPass.glsl:2462`, `:5612-5616`).
- **Refração difusa para superfícies rugosas**: Poisson disk com **16 taps** (default) ou **48 taps** (HQ), pesos `exp(100·min(0, depth_sample − depth_center))` — desfoque **consciente de profundidade** (`AlphaPass.glsl:5420-5470`, `:5455-5460`).
- **Composição**: itera da camada mais profunda para a mais rasa aplicando `C = camada + C_bg · tint · (1−α)` (`AlphaCompositePass.glsl:3052-3080`). É composição "under" clássica com camadas fixas — **não** é OIT exato, e a ordem entre camadas é aproximada pela profundidade de cada camada.
- **Energia "que sobra" do tint**: com `d = 1 − tint` e `w = |d|²/3`, o passe (a) multiplica o alpha da camada por `1−w` e (b) soma `w · tint · L_difusa · (1−T)` — ou seja, quanto menos branco o tint, mais luz difusa o vidro devolve (`AlphaPass.glsl:5645-5649`).
- **Transmissão** = `envBRDF(F0, r, NdotV) · min(1, 6·specular)`, e a especular direta é multiplicada por ela (`AlphaPass.glsl:5103-5106`, `:5565`).

### 5.3 Vidro

- `type = GLASS` **e** `bit7 = 0` ⇒ refração nítida; `bit7 = 1` ⇒ refração desfocada mesmo com roughness baixa (`AlphaPass.glsl:5130-5131`, `:5625-5628`).
- IOR efetivo = `max(0.4, palavra2.R) · 2.5` ∈ [1.0, 2.5] (`AlphaPass.glsl:5179`).
- F0 do vidro = `0.08·specular` (0.04 com default), e a **cor de reflexão/transmissão** vem de `palavra1.rgb` (`AlphaPass.glsl:5202`).
- Reflexo: `reflect(-V,N)` amostrando o resultado especular traçado ou o cubemap (`AlphaPass.glsl:5625-5628`).

### 5.4 Clearcoat

Dois mecanismos convivem:

1. **No material**: `F0 = mix(0.08·spec, 0.9, metal)` — para clearcoat o "metal" empurra F0 para 0.9 (`BRDFlib.glsl:226-237`).
2. **Passe dedicado de brilho** (`AlphaClearCoat.glsl:3228-3299`): lê o GBuffer, só aceita `MATERIAL_CLEARCOAT`, reconstrói a normal geométrica, amostra o especular traçado (ou o céu), aplica **Fresnel com F0 = 0.04 e roughness = 0.005** (constantes em `BRDFlib.glsl:225` e `:221`) e **soma** ao buffer da cena: `C += F(NdotV) · reflexo`. Não há segunda camada de BRDF no material; é um *gloss overlay*. **[C]**
   - O CVar `r_alphaClearCoat` escolhe entre esse passe e o "clearcoat estocástico no GI" (`renderer.strings.txt:252959-252960`).

### 5.5 Subsurface / translucidez

- Tipo `SUBSURFACE` (3): em luzes, o especular é **zerado em faces traseiras** (`LightsTiledShading.glsl:5670-5673`) e a difusa usa *wrap* `(2+NdotL)/3` mesclado com `max(NdotL,0)` (`BRDFlib.glsl:312-316`, `Gi.glsl:5736-5737`).
- Transmissão dependente de espessura: `T = 1 − exp(ln(1−t)/max(NdotV,ε))` (`BRDFlib.glsl:472-475`) — o mesmo `1−exp(ln(1−a)/x)` aparece em `Gi.glsl:5734`.
- Tipo `GROUND_GRASS` (1) tem caminho próprio (grama): especular multiplicado por `mix(0.01, 0.7, 0.5+0.5·N·L)` (`BRDFlib.glsl:468-471`), `GRASS_METALLIC_FACTOR = 0.0` (`AlphaPass.glsl:188`), albedo modulado por AO de grama e variação HSV (`FillGBuffer.glsl:4235-4241`), além de animação de vento no vértice (`FillGBuffer.glsl:3670-3676`).
- Espessura de folhagem em RT: `0.001…0.03 m` (grama `0.005…0.03`, subsurface `0.03…0.5`) (`Gi.glsl:5815-5822`).

### 5.6 Displacement (parallax occlusion mapping)

- Altura = **canal A do mapa de normal** (`Displacement.glsl:12-17` lê `.a` via `TEX_SLOT_NORMAL`).
- Escala = `DISP_AMOUNT_SCALE (0.25) × material.z` (`Displacement.glsl:1`, `FillGBuffer.glsl:3704`), corrigida pelo comprimento dos eixos tangentes (`FillGBuffer.glsl:3698-3700`).
- Duas variantes: 16 passos lineares + refinamento por interpolação (`Displacement.glsl:5-25`); quadtree hierárquica sobre mips com até **256 iterações** e **12 mips** (`Displacement.glsl:26-70`, `:3-4`).
- O deslocamento é aplicado ao **UV** (não à posição): `uv += M⁻¹·(p2 − p1)` (`FillGBuffer.glsl:4402-4410`), e o frame tangente vem dos atributos do vértice, não das derivadas.
- CVar de produto: `r_displacement` — "Enable parallax occlusion for bump-mapped surfaces" (`renderer.strings.txt:253187-253188`).

### 5.7 Água

- Constantes (`WaterCommon.glsl:1-12`): `1/1.33` (IOR), absorção `0.02033`, `0.001`, `0.05`, `0.66`, alcance `2000`, escalas de UV `(1/30, 1/50)`, `(1/12, 1/20)`, `1/4`.
- Cor por Beer-Lambert: `T = exp(−(a + b/max(0.4,|espessura|)) · waterColor)` (`WaterCommon.glsl:14-27`) — espessura = diferença entre a profundidade da água e a geometria atrás (`water.glsl:4409-4411`).
- Reflexo = Fresnel · (especular GGX com mistura de roughness 0.005 vs. roughness do material, peso 0.95) + céu (`water.glsl:4199`); normais animadas por duas camadas; cáusticas por textura projetada (`water.glsl:4326-4334`).
- CVars: `r_water`, `r_waterFallbackLayer` ("draw always water as last alpha layer"), `r_waterCaustics` (`renderer.strings.txt:253056`, `:252951-252952`).

---

## 6. Passes e ordem

| # | Passe | Lê | Escreve | Evidência |
|---:|---|---|---|---|
| 1 | Culling (frustum/oclusão/cluster) | BVH, depth pyramid | listas de draw | `INVENTARIO.md:465` |
| 2 | `FillGBufferZ` (preZ, depth-only, dither) | geometria opaca | depth | `FillGBufferZ.glsl:1815-1859` |
| 3 | `FillGBuffer` (opaco) | materiais, texturas bindless | albedo/normal/geom (+IDs) | `FillGBuffer.glsl:4360-4460` |
| 4 | `FillStaticVelocities` | geometria estática | buffer de velocidade | `FillStaticVelocities.glsl:1009-1021` |
| 5 | Shadow maps (CSM) + SIGMA denoise | geometria (cutout + POM) | shadowmaps | `ShadowMapShader.glsl:2289`, `SunShadowMultiply.glsl` |
| 6 | Iluminação tiled (luzes artificiais) | GBuffer | buffer de luz (HDR) | `LightsTiledShading.glsl:5722-5740` |
| 7 | GI + ReSTIR (+PSF) | GBuffer, BVH | difusa/especular indiretos | `Gi.glsl`, `ReSTIR*.glsl` |
| 8 | Céu (`SkyAtmosphere`) → `SkyCubeMap`/`SkyCache` | LUTs de atmosfera | cubemap / tela | `SkyAtmosphere.glsl` |
| 9 | `CubeFilter` (prefilter GGX + irradiância) | `SkyCubeMap` | 7 mips | `CubeFilter.glsl:1763-1772` |
| 10 | `EmissiveDrawIndirect` (aditivo) | materiais | `lightingBuffer` + máscara | `EmissiveDrawIndirect.glsl:3316-3460` |
| 11 | `BrdfLut` (uma vez, 128 spp) | — | LUT RGBA | `BrdfLut.glsl:1556-1580` |
| 12 | Passe alfa/água (camadas) | GBuffer depth, materiais | camadas de cor/depth + `CurrentSceneBuffer` | `AlphaPass.glsl:5510-5675`, `water.glsl:4373-4486` |
| 13 | `AlphaClearCoat` (aditivo) | GBuffer + especular | `CurrentSceneBuffer` | `AlphaClearCoat.glsl:3228-3299` |
| 14 | `AlphaCompositePass` | camadas + fundo | cena composta | `AlphaCompositePass.glsl:3052-3080` |
| 15 | SSAO → DOF → MotionBlur → TAA → denoise/upscale | cena | cena | `INVENTARIO.md:465` |
| 16 | Tonemap → composite → blit sRGB | cena HDR | saída | `ToneMapping.glsl`, `Composite.glsl`, `LinearToSrgbBlit.glsl` |

**Dependências que importam para material:**

- O passe alfa **precisa** do depth do GBuffer (para achar a camada e a espessura atrás) e do especular já calculado (opcional: `WATER_REFLECTION_MODE_SPECULAR_COMPOSITE`, `water.glsl:4241-4253`).
- Clearcoat depende do passe alfa (para compor depois dele) e do resultado especular.
- POM modifica o UV **no passe que desenha**, então aparece em GBuffer, shadow map e passe alfa — daí a consistência de UV entre Z-prepass e GBuffer ser obrigatória.
- `AlphaWriteDepth` e `AlphaCopyPass` são variantes do alfa para depth/reflexão (`AlphaWriteDepth.glsl:4061-4127`, `AlphaCopyPass.glsl:841-867`).

**Custos relativos (evidência direta, não medida):**

| Item | Custo no shader | Evidência |
|---|---|---|
| GBuffer opaco | 3 `imageStore` u32 + até 5 amostras bindless | `FillGBuffer.glsl:4335-4353` |
| Depth prepass com dither | 1 amostra + hash | `FillGBufferZ.glsl:1845-1858` |
| Passe alfa (refração) | 16/48 taps de Poisson por camada | `AlphaPass.glsl:5455-5460` |
| POM | 16 passos + refine, ou ≤256 iterações com mips | `Displacement.glsl:7-70` |
| GI | 64 (default) / 128 (HQ) interseções | `Gi.glsl:5790-5809` |
| Shadow PCF | 4 taps (default) / 8 (HQ) | `BRDFlib.glsl:334-353` |
| BrdfLut | 128 amostras, offline/uma vez | `BrdfLut.glsl:1556-1560` |

**Qualidade por preset:** `QUALITY_DEFAULT = 0`, `QUALITY_HQ = 1`, `QUALITY_HQ_CAPTURING = 2` (`AlphaPass.glsl:158-160`). O modo muda taps de PCF, taps de refração, número de interseções de GI e o agrupamento de luzes; `sys_spec` (0…3, `renderer.strings.txt:254134`) muda recursos de *colored shadows* e o uso de textura de albedo/Fresnel em GI (`:253495-253513`). CVars de material: `r_forceMaterialType`, `r_alphaForceHighPerformancePass`, `r_alphaClearCoat`, `r_alphaMaxLayerCount`, `r_gBufferImageStore`, `r_gBufferMaterialDebug`, `r_textureStreamingMipDebug`, `r_opacityDitherZSeed` (`renderer.strings.txt:253681`, `:252963-252973`, `:253007-253013`).

---

## 7. Mapa Enscape → Hestia

### 7.1 O que já existe

| Existe | Onde | Observação |
|---|---|---|
| Contrato de material com `color`/`gloss`/`opacity`/`metalness`/`alphaMode`/`textures` | `docs/render/CONTRATO-CENA.md:51`, `:284-297` | mais limpo que o registro de 28 bytes do original |
| Convenção de cor sRGB → linear no ingest | `CONTRATO-CENA.md:109-113` | o original lineariza **no shader**, não no ingest |
| Slots `color`/`normal`/`roughness` | `CONTRATO-CENA.md:291` | faltam `emissive`/`height`/`mask` |
| Arquitetura de crates com `render-raster` (GBuffer, PBR direto, CSM) | `docs/render/ARQUITETURA-RUST.md:123` | **planejado**, ainda sem código |
| `hestia-renderer` (processo separado, espelho de cena) | `crates/hestia-renderer/README.md:1-8` | **não desenha ainda**; materiais são `Value` JSON |

### 7.2 O que falta (ordem de dependência)

1. **Layout de GBuffer decidido e implementado** (§8.1) — bloqueia todo o resto.
2. **`MaterialGpu`** (`std430`) + tabela de texturas + transformação UV por slot.
3. **Passes**: preZ → GBuffer → CSM → PBR direto → IBL → tonemap (a F2 do plano).
4. **`alphaCutoff`** no contrato + caminho de cutout (indispensável para vegetação).
5. **Emissivo** (v2 do contrato): sem ele, fachadas noturnas não funcionam.
6. **Vidro**: `ior` + `transmission` + passe transparente ordenado (não necessariamente camadas).
7. **Displacement/height** (opcional): caro, ganho visual restrito a pisos/paredes.
8. **Clearcoat/subsurface** (opcional): sem campo no contrato; pode virar enum de *shading model*.

### 7.3 O que **não** deve ser copiado

Ver §10.

---

## 8. Proposta de implementação original (Rust/WGSL)

### 8.1 GBuffer proposto (12 B/px + depth, legível e sem bit-twiddling)

O original paga 12 B/px com três palavras empacotadas de 32 bits. Proponho **o mesmo orçamento**, com alvos tipados que o `wgpu` valida e que qualquer pessoa lê:

| Alvo | Formato `wgpu` | Conteúdo | Bytes |
|---|---|---|---:|
| `g0_albedo` | `Rgba8Unorm` | `rgb` = albedo **codificado em sRGB**; **todo consumidor decodifica com a EOTF sRGB exata** (não `pow(2.2)`) e faz o produto de tint **em linear** (`SPEC-COLOR-MANAGEMENT §7.2/§7.3`; C09), `a` = cobertura de cutout/blend | 4 |
| `g1_normal` | `Rg16Snorm` | normal octaédrica 16+16 (≈ 1/32767, 5 bits melhor que o original) | 4 |
| `g2_pbr` | `Rgba8Unorm` | `r` = roughness, `g` = metalness, `b` = IOR normalizado [1…2.5]→[0…1], `a` = **shading model** (0..4) + bit de flags | 4 |
| `depth` | `Depth32Float` (reverse-Z) | profundidade | 4 |
| `velocity` (opcional) | `Rg16Float` | velocidade em UV | 4 |
| `g3_ids` (opcional, debug/captura) | `R32Uint` | `materialId` (24b) + `objectId` (8b) | 4 |

Vantagens sobre o original: nenhum decodificador de bits, nada de dither de quantização (16 bits bastam) e nenhuma *storage texture* de inteiros (no `wgpu` elas exigem `StorageTextureAccess` e têm lista de formatos menor que a de um *render target* comum). Desvantagem: `Rg16Snorm` não carrega roughness junto — `g2` resolve, ao custo de 4 B/px que o original economizava.

> **Decisão de cor (C09).** O working space é **linear-sRGB D65**; a cor de material (`#rrggbb`) é sRGB e é
> decodificada na ingestão para toda a matemática de luz. O GBuffer guarda albedo **sRGB-encoded** por banda, mas
> **não** é um domínio de shading: cada consumidor aplica a EOTF exata e multiplica tint/textura em linear. Um patch
> de cinza 18 % e uma textura sRGB devem produzir o mesmo resultado no preview e no still. Detalhe em
> `SPEC-COLOR-MANAGEMENT.md §7.2/§7.3`; a regra de contrato está em `CONTRATO-CENA.md §2.4`.

**Variante econômica (8 B/px)** se a banda apertar: `g0_albedo` (`Rgba8Unorm`) + **um** `R32Uint` no esquema do original (normal 11+11, roughness 8, modelo 2). Aí voltamos a precisar do decodificador — é o trade-off explícito: 12 B/px legível × 8 B/px empacotado. **Medir antes de decidir**; num alvo 1080p a diferença é ~8 MB por alvo de GBuffer.

### 8.2 `MaterialGpu` (std430, 240 B, alinhado a 16)

```text
struct MaterialGpu {
    base_color:      vec4,   // sRGB→linear no ingest; a = opacidade
    emissive:        vec4,   // rgb linear; a = intensidade
    pbr:             vec4,   // r = roughness, g = metalness, b = ior, a = specular(0.5)
    params:          vec4,   // r = alpha_cutoff, g = normal_scale, b = displacement_scale, a = transmission
    uv_xform:        [vec4; 8], // 4 slots × 2 vec4: (m00,m01,m10,m11) e (t0,t1,0,0)
    tex:             [u32; 8],  // índices bindless; 0xFFFFFFFF = ausente
    model_and_flags: u32,       // enum ShadingModel | flags (double_sided, alpha_mode, ws_mode)
}
```

- `uv_xform` por slot: `(m00, m01, m10, m11)` e `(t0, t1, 0, 0)` em 2 `vec4` (4 slots = 128 B). 240 B × 4096 materiais ≈ 1 MB — irrelevante.
- Texturas: **um** array bindless (`binding_array<texture_2d<f32>>` em WGSL via `wgpu`'s `binding_array`, hoje disponível em `wgpu` 25+/WebGPU com `textureBindingArray`), ou, no caminho conservador, 4 texturas por material em array de texturas com índice. Se bindless não estiver disponível no backend do navegador, agrupar por material (uma *bind group* por material) e ordenar draws por material — o Hestia tem menos materiais por cena que o Enscape, então isso é viável.
- **Unidades**: roughness perceptual [0,1]; α = r² no shader; sem `gloss`.

### 8.3 Pipeline da v2 (mínimo honesto)

```
1  shadow pass (CSM, cutout só se material tem alpha_cutoff)
2  depth prepass (opcional; habilita POM e economiza overdraw)
3  gbuffer pass  → g0/g1/g2 + depth
4  forward PBR   (dirigido por tile/cluster; 1 luz direcional + N pontos)
5  IBL           (cubemap pré-filtrado 6 mips em tempo de projeto + LUT DFG 128×128 gerada por nós)
6  transparent pass (sorted back-to-front, sem camadas: blend simples)
7  sky + fog
8  tonemap (ACES) + sRGB
```

- A LUT DFG deve ser **gerada por código nosso** (128×128, 128 amostras GGX) na inicialização — 2 canais (escala/bias) bastam; o terceiro canal do original (difusa de Fresnel) é uma otimização de conservação de energia que **não** vale a complexidade na v1. **[I]**
- Formato de IBL: 6 mips GGX (não 7), `mip = r·(N−1)` (mapeamento linear, mais previsível que `sqrt(r)`), e um `mipN` de irradiância separado (`SphericalHarmonics` de 9 coeficientes é mais barato que cubemap — o original já tem `SphericalHarmonics.glsl:1-30`).

### 8.4 Ordem de trabalho sugerida

| Etapa | Entrega | Verificação |
|---|---|---|
| M1 | `MaterialGpu` + upload + `gbuffer` com albedo/normal/roughness | esfera de teste com checker sRGB e roughness em 5 degraus |
| M2 | PBR direto (D/V/F + difusa) + LUT DFG própria | comparar com `filament`/`Khronos` em 3 IORs |
| M3 | cutout + `alphaCutoff` | folhagem sem halo, silhueta estável em rasante |
| M4 | emissivo aditivo | fachada noturna |
| M5 | transparente ordenado + `ior` | vidro com refração de tela (1 tap) |
| M6 | POM (só se houver `height`) | medição de custo antes/depois |

---

## 9. Confiança e lacunas

| # | Lacuna | Impacto | Como fechar |
|---|---|---|---|
| L1 | Semântica exata do flag `word12.g` (força movimento 1.0) | baixo | não afeta Hestia (não temos animação de grama) |
| L2 | Offset 24 do registro de material não lido | baixo | pode ser LOD/bias ou id de textura; não é usado nos shaders decodificados |
| L3 | Formato real das texturas de cena (BC7? ASTC? RGBA8?) | médio | não está no shader; depende do loader (C++) — o Hestia escolhe o seu |
| L4 | Roughness: `.r` (GBuffer) vs `1−.r` (alfa) | **alto** | decisão nossa: adotar `.r` = roughness (glTF) |
| L5 | `metal` vs `IOR` no mesmo campo de 4 bits | médio | decisão nossa: campos separados (§8.2) |
| L6 | Unidade radiométrica da luz (o 1/π está só no fim) | médio | conferir no `LightLib`/`SunLight.glsl` (fora do escopo desta task) |
| L7 | Espessura de vidro depende do passe alfa em camadas | médio | na v1, usar espessura constante por material |
| L8 | Ordem exata dos passes no executable | médio | inferida de nomes/recursos (`INVENTARIO.md` L3) |
| L9 | Qualidade por preset (`sys_spec` → recursos) | baixo | tabela de taps já extraída; mapeamento 1:1 não é necessário |

---

## 10. O que NÃO copiar

1. **Não copiar o empacotamento de 11/11/8/2 bits** dos dois words de normal. É uma economia de banda de 2008 que custa decodificador, dither, dois caminhos de leitura (`EX_3193652666448697839` vs `EX_6255172576392924711`) e bugs de quantização (§1.3).
2. **Não copiar o campo único `metal|IOR`.** Um slider que significa metalness para opaco e índice de refração para vidro é uma armadilha de manutenção (§1.2, §5.3).
3. **Não copiar a dupla leitura do mapa de roughness** (`.r` no GBuffer, `1−.r` no alfa). Escolher uma convenção e documentá-la (§2.1, L4).
4. **Não copiar `EX_<hash>`-style packing de emissivo em união com parâmetros de grama** (§4.1, offset 16). Ter campos separados.
5. **Não copiar o clearcoat como passe aditivo pós-composição.** Um segundo lobe no próprio BRDF (ou um *shading model* dedicado) é mais previsível e não exige ler o GBuffer duas vezes.
6. **Não copiar as 4 camadas alfa com composição "under" aproximada.** Um passe transparente ordenado por objeto + `weighted-blended OIT` (ou ordenação por material) resolve 95 % dos casos com uma fração da complexidade. Só ir a camadas se o produto exigir "vidro atrás de vidro" correto.
7. **Não copiar a aberração cromática de 3 % na refração** nem o blur de 48 taps por padrão: é um efeito de *look* caro que o nosso contrato pode expor como opção de pós.
8. **Não copiar a grade de 30 floats de transformação UV por material** (5 slots × 6) nem o modo `box` sem blend triplanar. Nosso `textureMapping` em metros/graus é mais simples e determinístico.
9. **Não copiar a LUT de 3 canais** (nem o eixo X = `NdotV²`), e **não** reutilizar a LUT, o cubemap prefiltered ou as texturas `.dds`/`.ktx2` do pacote (são assets proprietários).
10. **Não copiar as curvas empíricas** (`1.03571`, o `FD90` com `√r`, o `1.8` do multiscatter) sem entender: são ajustes de aparência do produto alheio, não física. Preferir as referências públicas (Filament, Burley, Lagarde) e calibrar com o nosso olho.

---

## Apêndice A — reprodução

```bash
# 1) decodificar os shaders desta task (codec de SHADER-CODEC.md §4.4)
python3 /tmp/opencode/f09/extract_mat.py       # grava /tmp/opencode/f012/dec/*.glsl
# 2) conferir uma linha citada
sed -n '4308,4310p' /tmp/opencode/f012/dec/FillGBuffer.glsl
# 3) CVars de material
grep -nxE 'r_(alpha|texture|displacement|emissive|water|forceMaterialType|opacity)[A-Za-z]*' \
  /tmp/opencode/enscape/renderer.strings.txt | head -40
```

Arquivos decodificados e usados aqui: `FillGBuffer`, `FillGBufferZ`, `GBufferEncoding`, `GBuffer_Interface`, `GBufferMaterialTypeDebug`, `DrawRenderables`, `ModelVertexFetch(+_Interface)`, `ModelTexturing`, `ModelTexturingConstants`, `ModelEntityData_Interface`, `BindlessTexturing`, `TextureFiltering`, `TexturingDecl`, `MaterialTextureCount`, `Displacement`, `AlphaPass`, `AlphaCommon`, `AlphaClearCoat(+Pass_Interface)`, `AlphaCompositePass`, `AlphaCopyPass`, `AlphaWriteDepth`, `AlphaOcclusion`, `water`, `WaterCommon`, `BRDFlib`, `BrdfLut(+_Interface)`, `AreaLightIntegration(+Ltc/ClosestPoint)`, `SunShadowMultiplyTranslucency`, `EmissiveDrawIndirect`, `ShadowMapShader`, `LightsTiledShading`, `Gi`, `PathTrace`, `CubeFilter`, `HeightmapGenNormalmap`, `HeightmapCopyNormalmap`, `Vegetation`, `FillStaticVelocities`, `ShaderLib`, `Color`, `DepthMacros`, `BindingPoints`.

## Apêndice B — tabela de constantes

| Constante | Valor | Significado | Evidência |
|---|---:|---|---|
| `DISP_AMOUNT_SCALE` | 0.25 | escala global do POM | `Displacement.glsl:1` |
| `DISP_MAX_ITER` | 256 | iterações máx. da variante quadtree | `Displacement.glsl:3` |
| `DISP_MAX_MIP` | 12.0 | mips usados no POM | `Displacement.glsl:4` |
| `MAX_DEPTHVALUES` | 4 | camadas alfa por pixel | `AlphaPass.glsl:168` |
| `MAX_INDEX_OF_REFRACTION` | 2.5 | IOR máximo | `AlphaPass.glsl:2461` |
| aberração cromática | 0.03 | deslocamento relativo R/B | `AlphaPass.glsl:2462` |
| `MIRROR_ROUGHNESS_THRESHOLD` | 0.25 | limiar para reflexão traçada | `AlphaPass.glsl:189` |
| `GRASS_METALLIC_FACTOR` | 0.0 | grama nunca é metálica | `AlphaPass.glsl:188` |
| `WHITE_MODE_ALBEDO` | 0.8 | albedo no white mode | `AlphaPass.glsl:164` |
| clearcoat F0 | 0.04 | Fresnel do passe de clearcoat | `BRDFlib.glsl:225` |
| clearcoat roughness | 0.005 | roughness fixa do brilho | `BRDFlib.glsl:221` |
| clearcoat F0 metálico | 0.9 | F0 quando clearcoat + metal | `BRDFlib.glsl:224` |
| `RESTIR_BRDF_CLAMP_ROUGHNESS` | 0.00316227766 | clamp interno de ReSTIR | `BRDFlib.glsl:8` |
| `MASK_OUT_THRESHOLD_FACTOR` | 1.0 | multiplicador do limiar de cutout | `FillGBuffer.glsl:2930-2932` |
| `IOS_MASK_VALUE_EPSILON` | 0.05 | correção de máscara em iOS | `ModelTexturing.glsl:192-194` |
| `M_1_PI` | 0.318309886 | usado no fim do loop de luzes | `AlphaPass.glsl:153` |
| IOR da água | 1/1.33 | índice relativo | `WaterCommon.glsl:1` |
| absorção da água | 0.02033 | coeficiente de Beer-Lambert | `WaterCommon.glsl:2` |
| `TEX_TRANSFORMATIONS_SIZE` | 30 | floats de UV por material (5×6) | `ModelTexturingConstants.glsl:11` |
| `TEX_SLOT_COUNT` | 5 | slots por material | `ModelTexturingConstants.glsl:9` |
