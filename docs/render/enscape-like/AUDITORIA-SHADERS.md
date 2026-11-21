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

Das **40** constantes auditadas: **34 OK**, **5 DIVERGE** (todas por referência; em uma delas a linha citada
contém outro valor), **1 NÃO ENCONTRADO** (esperado: FOV não é constante de shader) e **0 NÃO CITADA** — todas as 40
são citadas por pelo menos uma spec. O codec e o inventário de 430 arquivos se **reproduzem exatamente**; as
contagens de `QUALITY_MODE` das specs, não (50/87 contra 54/96 reais — D2 corrigido na F0.37).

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
| A9 | Dimensões das LUTs | `256`, `64`, `32`, `128`, `16` | `AtmosphereLib.glsl:183-190` (256×64 T, 256×128×32 S, 64×16 E) | `SPEC-ATMOSFERA-V2` §3 | OK |
| A10 | Limiares de τ da sombra de nuvem | `float[](0.5, 10.2, 40.0, 80.0)` | `AtmosphereLib.glsl:138` | `SPEC-ATMOSFERA-V2` §2.6 | OK |

### 2.2 Materiais / PBR (5)

| # | Constante | Valor no shader | `arquivo:linha` | Documento + seção | Status |
|---:|---|---|---|---|---|
| M1 | Fator `F0 = 0.08·specular` | `0.08` | `BRDFlib.glsl:207` (e `:211`) | `SPEC-MATERIAIS-PBR` §2.1, §2.2 | OK |
| M2 | `F0` dielétrico padrão (specular 0.5) | `0.04` | `AlphaCommon.glsl:228` | `SPEC-MATERIAIS-PBR` §2.1 | OK |
| M3 | Piso de roughness | `2e-4` | `AlphaPass.glsl:362` | `SPEC-MATERIAIS-PBR` §2.1 | **DIVERGE** — spec cita `:363-364`; o `max()` está em `:362` |
| M4 | `α = r²` | `r * r` | `AlphaPass.glsl:368-370` | `SPEC-MATERIAIS-PBR` §2.1, §2.2 | OK |
| M5 | `F0`/roughness de clearcoat | `0.9` / `0.04` / `0.005` | `BRDFlib.glsl:224-225` (`0.005` em `:221`, sob `AREA_LIGHT_MODE`) | `SPEC-MATERIAIS-PBR` §2.2 (tabela), §5.4 | **DIVERGE** — a tabela cita `AlphaPass.glsl:165` (que vale `0.8`) e §5.4 cita `:3228-3299` (o `main()`), não as constantes (ver §5, D3) |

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
| P2 | `NUM_DOF_SAMPLES` | `49` | `DofCommon.glsl:17` | `SPEC-POST-AA-LENTE` §3.5 | OK |
| P3 | Dither de 8 bits | `floor(c*256 + n) * (1/255)` | `ToneMapping.glsl:1164` | `SPEC-POST-AA-LENTE` §6.1 (tabela do tonemap) | OK |
| P4 | Escala interna do ACES (Hill) | `2.0` | `ToneMapping.glsl:1187` | `SPEC-COLOR-MANAGEMENT` §4.1 | OK |
| P5 | `M_in` sRGB→ACEScg (Hill) | `0.59719 … 0.83777` | `ToneMapping.glsl:1171-1174` | `SPEC-COLOR-MANAGEMENT` §4.1 | OK |
| P6 | `BB_SIGMA` do TAA | `1.0` | `TemporalAA.glsl:1481` | `SPEC-POST-AA-LENTE` §5.2 (passo 6) | OK |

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
| Q2 | Contagem de arquivos/diretivas `QUALITY_MODE` | **54 arquivos / 96 diretivas** | `grep -rlE '#if.*QUALITY_MODE'` / `grep -rhE` | `SPEC-QUALIDADE-PRESETS` §1.4 (dizia "50 arquivos … 87 diretivas") | **CORRIGIDO (F0.37)** — era DIVERGE (D2); a spec agora traz 54/96 |
| Q3 | Limiar de roughness do GI | `0.4` (HQ) / `0.3` (DEFAULT) | `Gi.glsl:2569` / `:2572` | `SPEC-QUALIDADE-PRESETS` §1.4 | OK |

---

## 3. Citações de arquivos: as specs apontam para arquivos que existem?

Extração mecânica de todos os tokens `Algo.glsl|.inl|.rgen|.rint|.h` nos 10 documentos-alvo:

| Documento | Arquivos distintos citados |
|---|---:|
| `SPEC-ATMOSFERA-V2` | 18 |
| `SPEC-ATMOSFERA-V2-COMPLEMENTO` | 25 |
| `SPEC-MATERIAIS-PBR` | 33 |
| `SPEC-GI-RT-SOMBRAS` | 56 |
| `SPEC-POST-AA-LENTE` | 49 |
| `SPEC-TERRENO-VEGETACAO-AGUA` | 20 |
| `SPEC-CAMERA-LENTE` | 38 |
| `SPEC-COLOR-MANAGEMENT` | 28 |
| `SPEC-QUALIDADE-PRESETS` | 14 |
| `SPEC-CPU-MAPPINGS` | 8 |
| **Total de ocorrências / distintos** | **1 338 / 175** |

Dos **175** nomes distintos, **170 existem** em `shaders/`. Os 5 restantes não são citações literais quebradas:

| Token | Onde | O que é |
|---|---|---|
| `Arquivo.glsl` | metadados/convenção de `SPEC-CAMERA-LENTE:12`, `SPEC-COLOR-MANAGEMENT:10` | placeholder de convenção (`Arquivo.glsl:linha`), não um arquivo |
| `Bloom.glsl` | `SPEC-POST-AA-LENTE:17` | **negação explícita** ("não existe `Bloom.glsl`") |
| `_Interface.glsl` | `SPEC-GI-RT-SOMBRAS:817,852` | sufixo genérico de família de arquivos |
| `LightCommon.inl` | `SPEC-GI-RT-SOMBRAS:852` | abreviação de `ReSTIRLightCommon.inl` (existe) |
| `tonemapping_pars_fragment.glsl` | `SPEC-COLOR-MANAGEMENT:191` | arquivo do **three.js** em `node_modules`, não do Enscape |

**Resultado:** 0 citações literais apontam para shader inexistente. Os 4 primeiros casos são forma de escrita, não
erro factual; o quinto é referência cruzada externa e está corretamente qualificada no texto.

---

## 4. Contagens que as specs usam como argumento

| Alegação | Onde | Medido nos artefatos | Status |
|---|---|---|---|
| **430** shaders, sendo 421 `.glsl` + 3 `.inl` + 3 `.rgen` + 2 `.h` + 1 `.rint` | `SHADER-CODEC` §Resumo | 430 = 421+3+3+2+1 | OK |
| "421 `.glsl` + **7** `.inl/.rgen/.rint/.h`" | `SPEC-MATERIAIS-PBR:5` | 421 + **9** = 430 | **DIVERGE** (D6) |
| **50 arquivos / 87 diretivas** `#if.*QUALITY_MODE` | `SPEC-QUALIDADE-PRESETS:33,94` | **54 arquivos / 96 diretivas** | **CORRIGIDO (F0.37)** — antes **DIVERGE** (D2); a spec hoje diz 54/96 |
| `QUALITY_MODE` = 0/1/2, definido em `AlphaClearCoat.glsl:208-210` | `SPEC-QUALIDADE-PRESETS:33` | idêntico | OK |
| Taps PCSS 8 (HQ) / 4 (default) em `SunShadow.glsl:885/897` | `SPEC-QUALIDADE-PRESETS:33,437` | `:885` = 8, `:897` = 4 | OK |
| Mesmos 8/4 em `SkyAtmosphere.glsl:967-984`, `Fog.glsl:971-984`, `ShadowMapShader.glsl:1038-1051`, `SkyboxLighting.glsl:2159-2172`, `SunLight.glsl:1084-1097` | `SPEC-QUALIDADE-PRESETS:85` | conferidos: `#if QUALITY_MODE > DEFAULT` → 8, `#else` → 4 em todos | OK |
| `MAX_INTERSECTIONS` 32/64 (DEFAULT) e 128 (HQ) | `SPEC-QUALIDADE-PRESETS:87-88`, `SPEC-CPU-MAPPINGS:251` | 4 valores: `32` (`:5790`, panorama), `128` (`:5793`), `32` (`:5804`, difuso), `64` (`:5809`); 7 ocorrências no arquivo | OK |
| GI: limiar 0.3 → 0.4 e iterações 2 → 8 | `SPEC-QUALIDADE-PRESETS:86,89` | `Gi.glsl:2572/2569`; `Gi.glsl:3617/3614` e `PathTrace.glsl:13045/13042` | OK |
| Rejeição aleatória só em DEFAULT | `SPEC-CPU-MAPPINGS:251` | `Gi.glsl:6150-6156` | OK |
| 4 cascatas CSM | `SPEC-GI-RT-SOMBRAS:81` | `SunLightConfig.glsl:3` = `4` (o mesmo define aparece em 20 dumps, por inclusão) | OK |
| Sombra de nuvem: 100 passos, 4 limiares de τ | `SPEC-ATMOSFERA-V2` §2.6 | `CloudShadow.glsl:1912` = `100.0`; `AtmosphereLib.glsl:138` = `0.5, 10.2, 40, 80` | OK |
| Marcha de nuvem 120/80 passos | `SPEC-ATMOSFERA-V2` §2.5 | `SkyAtmosphere.glsl:1474` = `120.0`, `:1478` = `80.0` | OK |
| Auto-exposição: 64 bins, `0.03`, `0.556`, percentis 0.4/0.995, `1.2`, `1.5`, +4 stops | `SPEC-ATMOSFERA-V2` §5.2; `SPEC-COLOR-MANAGEMENT` §1 | `AutoExposure.glsl:664`, `:662`, `:663`, `:814`, `:815`, `:650`, `:657`, `:818` | OK |
| `NUM_DOF_SAMPLES 49` | `SPEC-POST-AA-LENTE` §Resumo | `DofCommon.glsl:17` | OK |

**Leitura:** o núcleo numérico das specs está correto. As duas contagens erradas (D2 e D6) são as únicas
divergências de *quantidade*, e ambas por subcontagem. *(D2 corrigido na F0.37; D6 segue pendente na
`SPEC-MATERIAIS-PBR`.)*

---

## 5. Divergências com impacto

### D1 — `R_t` citado em `AtmosphereLib.glsl:141`, que contém `6380.0`

- **Onde:** `SPEC-ATMOSFERA-V2` §2.1 (linha 140: "`R_t` … `:141`, `:284`") e §Resumo item 1 ("`AtmosphereLib.glsl:280-294`").
- **Fato:** `:141` é `const float <id> = 6380.0;` — constante **definida e sem uso** no dump (aparece só nas
  definições replicadas em `CloudShadow`, `FogUpsample`, `SkyAtmosphere`). O valor `6420.0` está em `:284`, dentro do
  inicializador do modelo de Bruneton.
- **Impacto:** baixo para o valor (a spec acerta 6420 km), **médio para a leitura**: quem abrir `:141` vê 6380 e pode
  concluir "topo = 20 km" ou corrigir a altura da camada errada. Nenhuma decisão de implementação muda, porque §2.1
  também cita `:284`.
- **Correção sugerida (não aplicada):** trocar a referência para `:284` apenas; se 6380 for relevante, documentá-lo à
  parte como "constante não usada".

### D2 — `QUALITY_MODE`: 50 arquivos / 87 diretivas contra 54 / 96

- **Status (F0.37):** **CORRIGIDO** — `SPEC-QUALIDADE-PRESETS` §Resumo item 3, §1.1 e §1.4 agora publicam
  **54 arquivos / 96 diretivas** com a decomposição (76 + 10 + 5 + 2 + 3), reproduzível com os greps abaixo.

- **Onde:** `SPEC-QUALIDADE-PRESETS` §1.4 (linha 94) e Resumo executivo item 3 (linha 33). `SPEC-CPU-MAPPINGS` §3.4
  cita a mesma evidência **sem** a contagem, então nada a corrigir lá.
- **Fato:** `grep -rlE '#if.*QUALITY_MODE'` → **54** arquivos; `grep -rhE` → **96** linhas. O comando que a spec diz
  ter usado (`grep '#if.*QUALITY_MODE'`) **não** devolve 87 — devolve 96. Note que 76 das 96 diretivas são da forma
  `#if defined(QUALITY_MODE) && QUALITY_MODE > QUALITY_DEFAULT` e apenas 19 são `#if QUALITY_MODE` literal.
- **Impacto:** médio. O número é usado para dimensionar o trabalho de *permutation* por preset (§7, tabela 432) e a
  estimativa de matriz de compilação. Subestima em ~10 % as diretivas e ~8 % os arquivos. Não muda nenhum valor
  físico, mas muda orçamento de shader variants.
- **Correção sugerida:** substituir por "54 arquivos, 96 diretivas (76 com `defined(...) && > DEFAULT`, 10 `> DEFAULT`,
  5 `== HQ_CAPTURING`, 2 `== DEFAULT`, 3 outras)".

### D3 — Clearcoat: a tabela cita `AlphaPass.glsl:165` (que vale `0.8`) e §5.4 cita o `main()`

- **Onde:** `SPEC-MATERIAIS-PBR` §2.2 tabela (linhas 246-247) e §5.4 + Resumo item 12.
- **Fato:** `AlphaPass.glsl:165` é `const float <id> = 0.8;` (albedo do white mode). Os valores do clearcoat estão em
  `BRDFlib.glsl:224` (`0.9`), `:225` (`0.04`) e `:221` (`0.005`, sob `AREA_LIGHT_MODE`), replicados no include de
  `AlphaClearCoat.glsl:1323-1327`. A faixa `:3228-3299`, citada no Resumo e em §5.4, é o `main()` do passe — onde os
  valores são **usados**, não definidos.
- **Impacto:** **alto para quem reimplementa**. A tabela manda ler `0.04` em `AlphaPass.glsl:165` e o arquivo diz
  `0.8`; é o único caso desta auditoria em que a referência aponta para um **valor diferente**, não só para outra
  linha. A conclusão da spec (clearcoat aditivo, F0 0.04, roughness 0.005) continua **correta** — só a âncora está
  errada.
- **Correção sugerida:** `F0`/roughness de clearcoat → `BRDFlib.glsl:221,224,225`; `:3228-3299` só para o passe.

### D4 — Piso de roughness em `AlphaPass.glsl:363-364`

- **Onde:** `SPEC-MATERIAIS-PBR` §2.1 (linha 124) e §1.3.
- **Fato:** o `return max(roughness, 2e-4)` está em `:362`; `:363` é `}`, `:364` é o início da função `sqrt`.
- **Impacto:** baixo (off-by-one). O valor e a função são inequívocos.
- **Correção sugerida:** `:362`.

### D5 — `30.6` lido em `:1294`, mas a multiplicação está em `:1295`

- **Onde:** `SPEC-COLOR-MANAGEMENT` §3.2 (linha 148) e tabela §4.1 (linha 175).
- **Fato:** `:1294` chama a função de clamp (`EX_2203302589521065044`); `:1295` é `<const 30.6> * c`. A definição da
  constante em `Color.glsl:3` / `ToneMapping.glsl:636` / `Fog.glsl:1377` está correta.
- **Impacto:** baixo, mas essa tabela é o "âncora" de calibração de exposição — um off-by-one ali obriga a reabrir o
  dump para saber onde entra a escala.
- **Correção sugerida:** `:1295` para a multiplicação; manter `:1294` só para o clamp.

### D6 — Inventário: "421 + 7" não fecha com 430

- **Status (F0.37):** **PENDENTE** — `SPEC-MATERIAIS-PBR:5` ainda diz "421 `.glsl` + 7"; o arquivo está sob a F0.36
  nesta rodada, então a correção ("421 + 9 = 430") fica para ela. Confirmado no dump: 421 `.glsl` + 3 `.inl` +
  3 `.rgen` + 2 `.h` + 1 `.rint` = **430**.

- **Onde:** `SPEC-MATERIAIS-PBR:5` ("de um total de 421 `.glsl` + 7 `.inl/.rgen/.rint/.h`").
- **Fato:** os não-`.glsl` são **9** (3 `.inl`, 3 `.rgen`, 2 `.h`, 1 `.rint`), como o `SHADER-CODEC` já registra.
  `421 + 7 = 428`.
- **Impacto:** baixo (inventário). Pode fazer uma checagem de completude falhar por 2 arquivos.
- **Correção sugerida:** "421 `.glsl` + 9 `.inl/.rgen/.rint/.h` = 430".

### D7 — Numeração lógica × física na mesma família de arquivos

- **Onde:** `SPEC-GI-RT-SOMBRAS` §Convenção (linhas 12-14) declara usar a **linha lógica** do `#line`;
  `SPEC-QUALIDADE-PRESETS`, `SPEC-CAMERA-LENTE`, `SPEC-MATERIAIS-PBR` e `SPEC-COLOR-MANAGEMENT` usam a **linha
  física** do dump (e não declaram isso).
- **Fato:** em `SunShadow.glsl`, `:7` (lógica) = `LIGHT_RADIUS_FIXED` em `:1792` físico; `:51` (lógica) =
  `GATHER4_BLOCKER_SEARCH` em `:1826` físico; `:99-101` (lógica) = `SAMPLE_ARRAY`/`MAX_SAMPLES` em `:1877-1878` físico.
  Já `:885`/`:897` (taps) e `:884-897` são **físicas**. Os dois sistemas aparecem em documentos diferentes para o mesmo
  arquivo, e ambos os números "existem" no arquivo — só descrevem linhas diferentes.
- **Impacto:** **médio-alto para reprodutibilidade**. Um auditor que faça `sed -n '7p' SunShadow.glsl` vê uma entrada
  da Poisson disk e pode concluir que a spec está errada, quando o valor existe em `:1792`. É exatamente o tipo de
  falso negativo que esta task devia eliminar.
- **Correção sugerida:** padronizar **linha física** em todas as specs (é o que `grep -n` devolve e o que um auditor
  reproduz sem conhecer o `#line`), ou, se a numeração lógica for mantida, anotar `(lógica)` em cada citação e
  fornecer a física ao lado.

### Não é divergência: FOV (C2)

`SPEC-CAMERA-LENTE` §3.1 **não** afirma que exista constante de FOV no shader; declara que o FOV é ângulo vindo do
host (`FovAngle` + `r_fovType`) e que o shader só consome a matriz. O grep confirma: não há `FOV`/`fov` numérico em
`shaders/`; o que existe é `CameraData` e CVar. Portanto o **NÃO ENCONTRADO** é o resultado correto e **reforça** a
spec, não a contradiz.

---

## 6. Conclusão: as evidências são reproduzíveis?

**Sim, com ressalvas localizadas — 85 % das referências são reproduzíveis linha a linha sem ajuste.**

Números:

- **Artefatos:** 430/430 arquivos, 20 033 107/20 033 107 bytes, 0 bytes não-imprimíveis, 3/3 SHA-256 de amostra
  idênticos ao `MANIFEST`. Codec do `SHADER-CODEC` §4.4 **reproduzido**.
- **Citações de arquivo:** 1 338 ocorrências, 175 nomes distintos, **170 existem**; as 5 restantes são
  placeholder/negação/abreviação/referência externa — **0 links quebrados reais**.
- **Constantes:** **34 OK**, **5 DIVERGE** (referência; só D3 aponta para um valor diferente), **1 NÃO ENCONTRADO
  (esperado)**. Nenhum **valor afirmado** pelas specs divergiu: Rayleigh, Mie, raios 6360/6420, ozônio, μ_min, 30.6,
  LUTs, F0/roughness/IOR, cascatas, PCSS 8/4, `MAX_INTERSECTIONS` 32/64/128, bloom 0.15, DOF 49, ACES, dither, água
  0.02033/1.33/7.6/−0.6 e reverse-Z estão todos presentes e corretos nos bytes atuais.
- **Contagens:** 2 de 14 alegações quantitativas estão subestimadas (D2: 50/87 → 54/96 — **corrigido na F0.37**;
  D6: 428 → 430 — pendente na `SPEC-MATERIAIS-PBR`). O resto
  (430, 421, 4 cascatas, 100 passos, 64 bins, 49 taps, 8/4 taps) confere.

**O que isso significa para as decisões:** nenhuma escolha de *design* do Hestia muda por causa desta auditoria. As
5 divergências são de **referência** (linha errada, contagem desatualizada), não de modelo. O risco real é
operacional: alguém que reimplemente clearcoat (D3) ou PCSS (D7) olhando a linha citada **não encontra o número** e
pode descartar uma evidência válida. Corrigir D1–D7 é trabalho de edição de texto (≈ 12 linhas em 4 documentos),
sem reextração e sem novo dump.

**Veredito:** **reproduzível** para valores e para o codec; **parcialmente reproduzível** para `arquivo:linha`
(34/40 exatos; dos 6 restantes, 5 se confirmam buscando o valor e 1 — FOV — é ausência esperada, não erro).
Recomenda-se padronizar a numeração física (D7) antes de congelar as specs como normativas.
