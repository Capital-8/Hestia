# AUDITORIA-SHADERS — 40 constantes e citações contra os shaders reextraídos

> **Task:** F0.32 (auditoria de evidências)
> **Data:** 2026-11-21
> **Branch:** `feat/render-enscape-like`
> **Artefatos auditados:** `/run/media/dennylson/HD_1TB/enscape-artifacts/` — `shaders/` (430 arquivos, 20 033 107 B),
> `strings/renderer.strings.txt`, `strings/settings-ascii.txt`, `MANIFEST.md`
> **Documentos auditados:** `SPEC-ATMOSFERA-V2` (+ `-COMPLEMENTO`), `SPEC-MATERIAIS-PBR`, `SPEC-GI-RT-SOMBRAS`,
> `SPEC-POST-AA-LENTE`, `SPEC-TERRENO-VEGETACAO-AGUA`, `SPEC-CAMERA-LENTE`, `SPEC-COLOR-MANAGEMENT`,
> `SPEC-QUALIDADE-PRESETS`, `SPEC-CPU-MAPPINGS`, `SHADER-CODEC`
> **Escopo:** conferir valor ↔ `arquivo:linha` ↔ documento. Nenhum shader foi copiado; nenhum documento ou código foi
> alterado. Este é o único arquivo criado.

**Convenções desta auditoria**

- `arquivo:linha` é sempre a **linha física** do arquivo em `shaders/` (a que o `grep -n` devolve), salvo quando a
  coluna diz `(lógica)`, que é a linha do `#line` do shader original.
- Valores em notação decimal do próprio shader (ponto, não vírgula).
- Status: **OK** (valor e referência conferem) · **DIVERGE** (valor confere, referência/linha não) ·
  **NÃO ENCONTRADO** (o grep não acha o valor/constante) · **NÃO CITADA** (existe no shader, nenhuma spec a cita).

---

## 0. Resultado em uma linha

Das **40** constantes auditadas: **34 OK**, **5 DIVERGE** (todas por referência de linha, **nenhuma por valor**),
**1 NÃO ENCONTRADO** (esperado: FOV não é constante de shader). O codec e o inventário de 430 arquivos se
**reproduzem exatamente**; as contagens de `QUALITY_MODE` das specs, não (50/87 contra 54/96 reais).

---

## 1. Integridade dos artefatos (pré-requisito)

| Verificação | Esperado (`MANIFEST.md` / `SHADER-CODEC.md`) | Medido agora | Status |
|---|---|---|---|
| Arquivos em `shaders/` | 430 | 430 | OK |
| Por extensão | `.glsl` 421 · `.inl` 3 · `.rgen` 3 · `.h` 2 · `.rint` 1 | 421 / 3 / 3 / 2 / 1 | OK |
| Bytes decodificados | 20 033 107 | 20 033 107 | OK |
| Bytes não-imprimíveis após `+0x0A` | 0 arquivos | 0 arquivos | OK |
| Início do texto | `#line 1 1` (pré-processado) | `#line 1 1` | OK |
| SHA-256 de amostra | `AtmosphereLib.glsl` `331308f8…d054d7e`; `SkyAtmosphere.glsl` `cccb68fb…4ee5dff`; `ToneMapping.glsl` `240db2c8…902a321e` | idênticos, byte a byte | OK |
| Prefixo `CR` no arquivo extraído | ausente (já removido na extração) | ausente em 430/430 | OK |

**Conclusão parcial:** a reextração F0.25 é fiel ao `MANIFEST` e ao codec do `SHADER-CODEC` §4.4. Não há sinal de
payload corrompido, truncado ou reordenado. Qualquer divergência abaixo é de **documentação**, não de artefato.

---

## 2. As 40 constantes

### 2.1 Atmosfera (10)

| # | Constante | Valor no shader | `arquivo:linha` | Documento + seção | Status |
|---:|---|---|---|---|---|
| A1 | Raio do planeta `R_b` | `6360.0` | `AtmosphereLib.glsl:140` (e `:283`) | `SPEC-ATMOSFERA-V2` §2.1, §1.2 | OK |
| A2 | Topo da atmosfera `R_t` | `6420.0` | `AtmosphereLib.glsl:284` | `SPEC-ATMOSFERA-V2` §2.1 | **DIVERGE** — a spec também cita `:141`, mas `:141` é `6380.0` |
| A3 | `β_R` Rayleigh | `vec3(0.005802, 0.013558, 0.033100)` | `AtmosphereLib.glsl:286` | `SPEC-ATMOSFERA-V2` §2.1, §1.9 | OK |
| A4 | `β_M,sca` | `vec3(0.003996, 0.003996, 0.003996)` | `AtmosphereLib.glsl:288` | `SPEC-ATMOSFERA-V2` §2.1 | OK |
| A5 | `β_M,ext` | `vec3(0.004440, 0.004440, 0.004440)` | `AtmosphereLib.glsl:289` | `SPEC-ATMOSFERA-V2` §2.1 | OK |
| A6 | `g_M` | `0.800000` | `AtmosphereLib.glsl:290` | `SPEC-ATMOSFERA-V2` §2.1 | OK |
| A7 | `μ_s,min` | `-0.207912` | `AtmosphereLib.glsl:294` | `SPEC-ATMOSFERA-V2` §2.1 | OK |
| A8 | Escala HDR (física→buffer) | `30.6` | `Fog.glsl:1377`; `ToneMapping.glsl:636` | `SPEC-ATMOSFERA-V2` §2.1; `SPEC-COLOR-MANAGEMENT` §3.2 | **DIVERGE** — valor certo, mas a leitura `c · 30.6` está em `:1295`; `:1294` é a chamada de clamp (ver §5, D5) |
| A9 | Dimensões das LUTs | `256`, `64`, `32` | `AtmosphereLib.glsl:183-185` | `SPEC-ATMOSFERA-V2` §3 | OK |
| A10 | Limiares de τ da sombra de nuvem | `float[](0.5, 10.2, 40.0, 80.0)` | `AtmosphereLib.glsl:138` | `SPEC-ATMOSFERA-V2` §2.5 | OK |

### 2.2 Materiais / PBR (5)

| # | Constante | Valor no shader | `arquivo:linha` | Documento + seção | Status |
|---:|---|---|---|---|---|
| M1 | Fator `F0 = 0.08·specular` | `0.08` | `BRDFlib.glsl:207` (e `:211`) | `SPEC-MATERIAIS-PBR` §2.1, §2.2 | OK |
| M2 | `F0` dielétrico padrão (specular 0.5) | `0.04` | `AlphaCommon.glsl:228` | `SPEC-MATERIAIS-PBR` §2.1 | OK |
| M3 | Piso de roughness | `2e-4` | `AlphaPass.glsl:362` | `SPEC-MATERIAIS-PBR` §2.1 | **DIVERGE** — spec cita `:363-364`; o `max()` está em `:362` |
| M4 | `α = r²` | `r * r` | `AlphaPass.glsl:368-370` | `SPEC-MATERIAIS-PBR` §2.1, §2.2 | OK |
| M5 | Clearcoat: `roughness 0.005` / `F0 0.04` | `0.005` / `0.04` | `AlphaClearCoat.glsl:1323` / `:1327` (repetidos em `:1805`/`:1809`) | `SPEC-MATERIAIS-PBR` §5.4 | **DIVERGE** — spec cita `:3228-3299` (é o `main()`, não as constantes) |

### 2.3 GI / sombras (9)

| # | Constante | Valor no shader | `arquivo:linha` | Documento + seção | Status |
|---:|---|---|---|---|---|
| G1 | `NUM_CASCADES` | `4` | `SunLightConfig.glsl:3` | `SPEC-GI-RT-SOMBRAS` §1.1 | OK |
| G2 | Taps PCSS (HQ) | `8` (+ `MAX_SAMPLES 16`) | `SunShadow.glsl:885` (bloco em `:884-894`) | `SPEC-GI-RT-SOMBRAS` §1.3; `SPEC-QUALIDADE-PRESETS` §1.4 | OK |
| G3 | Taps PCSS (DEFAULT) | `4` | `SunShadow.glsl:897` (`:895-902`) | idem | OK |
| G4 | `LIGHT_RADIUS_FIXED` | `2.0` | `SunShadow.glsl:1791-1792` (lógica `:7`) | `SPEC-GI-RT-SOMBRAS` §1.3 | OK (valor); numeração lógica (ver §5, D7) |
| G5 | Raio máximo de penumbra | `0.1·extent.xy / lightSize.xy` | `SunShadow.glsl:1805` (lógica `:19`) | `SPEC-GI-RT-SOMBRAS` §1.3 | OK (valor); numeração lógica |
| G6 | Jitter do receptor | `3.0 / textureSize` (≈ ±3 texels) | `SunShadow.glsl:1822` (lógica `:47`) | `SPEC-GI-RT-SOMBRAS` §1.3 | OK (valor); numeração lógica |
| G7 | `MAX_INTERSECTIONS` (HQ) | `128` | `Gi.glsl:5793` | `SPEC-QUALIDADE-PRESETS` §1.4; `SPEC-CPU-MAPPINGS` §3.4 | OK |
| G8 | `MAX_INTERSECTIONS` (DEFAULT) | `64` especular / `32` difuso | `Gi.glsl:5809` / `:5804` (e `:5790` em panorama) | idem | OK |
| G9 | Rejeição aleatória só em DEFAULT | `#if QUALITY_MODE == QUALITY_DEFAULT` | `Gi.glsl:6150-6156` | `SPEC-QUALIDADE-PRESETS` §1.4; `SPEC-CPU-MAPPINGS` §3.4 | OK |

### 2.4 Pós-processamento (6)

| # | Constante | Valor no shader | `arquivo:linha` | Documento + seção | Status |
|---:|---|---|---|---|---|
| P1 | Atenuação do céu no downsample do bloom | `0.15` | `BlurDownsample.glsl:952` | `SPEC-POST-AA-LENTE` §2.1, §2.2 | OK |
| P2 | `NUM_DOF_SAMPLES` | `49` | `DofCommon.glsl:17` | `SPEC-POST-AA-LENTE` §3 (`Resumo` item 2) | OK |
| P3 | Dither de 8 bits | `floor(c*256 + n) * (1/255)` | `ToneMapping.glsl:1164` | `SPEC-POST-AA-LENTE` §4 (tabela do tonemap) | OK |
| P4 | Escala interna do ACES (Hill) | `2.0` | `ToneMapping.glsl:1187` | `SPEC-COLOR-MANAGEMENT` §3.3 | OK |
| P5 | `M_in` sRGB→ACEScg (Hill) | `0.59719 … 0.83777` | `ToneMapping.glsl:1171-1174` | `SPEC-COLOR-MANAGEMENT` §3.3 | OK |
| P6 | `BB_SIGMA` do TAA | `1.0` | `TemporalAA.glsl:1481` | `SPEC-POST-AA-LENTE` §5 (passo 6) | OK |

### 2.5 Água (5)

| # | Constante | Valor no shader | `arquivo:linha` | Documento + seção | Status |
|---:|---|---|---|---|---|
| W1 | IOR da água | `1.0/1.33` | `WaterCommon.glsl:1` (idem `water.glsl:2526`) | `SPEC-TERRENO-VEGETACAO-AGUA` §2.2 | OK |
| W2 | `F0` da água | `0.02033` | `WaterCommon.glsl:2` (idem `water.glsl:2527`) | `SPEC-TERRENO-VEGETACAO-AGUA` §2.2 | OK |
| W3 | Normalização das caustics | `7.6` | `water.glsl:4324` | `SPEC-TERRENO-VEGETACAO-AGUA` §2.7 | OK |
| W4 | Fase HG da água | `-0.6` | `water.glsl:4319` | `SPEC-TERRENO-VEGETACAO-AGUA` §2.6 | OK |
| W5 | Atenuação por profundidade | `exp2(-0.6 * I * depth)` | `water.glsl:4336` | `SPEC-TERRENO-VEGETACAO-AGUA` §2.7 | OK |

### 2.6 Câmera (2)

| # | Constante | Valor no shader | `arquivo:linha` | Documento + seção | Status |
|---:|---|---|---|---|---|
| C1 | `DEPTHBUFFER_FAR_PLANE` (reverse-Z) | `0.0` | `AlphaClearCoat.glsl:175` | `SPEC-CAMERA-LENTE` §3.4, §4.3 | OK |
| C2 | FOV como constante numérica no shader | — | — | `SPEC-CAMERA-LENTE` §3.1 (declara que o FOV vem do host) | **NÃO ENCONTRADO** — não existe constante de FOV em `shaders/`; o FOV está em `CameraData`/CVar, como a spec já afirma |

### 2.7 Qualidade / presets (3)

| # | Constante | Valor no shader | `arquivo:linha` | Documento + seção | Status |
|---:|---|---|---|---|---|
| Q1 | Enum de `QUALITY_MODE` | `QUALITY_DEFAULT 0`, `QUALITY_HQ 1`, `QUALITY_HQ_CAPTURING 2` | `AlphaClearCoat.glsl:208-210` | `SPEC-QUALIDADE-PRESETS` §1.1, §1.2, §1.4 | OK |
| Q2 | Contagem de arquivos/diretivas `QUALITY_MODE` | **54 arquivos / 96 diretivas** | `grep -rlE '#if.*QUALITY_MODE'` / `grep -rhE` | `SPEC-QUALIDADE-PRESETS` §1.4 ("50 arquivos … 87 diretivas") | **DIVERGE** — ver §5, D2 |
| Q3 | Limiar de roughness do GI | `0.4` (HQ) / `0.3` (DEFAULT) | `Gi.glsl:2569` / `:2572` | `SPEC-QUALIDADE-PRESETS` §1.4 | OK |
