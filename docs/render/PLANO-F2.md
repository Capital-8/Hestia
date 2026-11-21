# Plano F2 — raster PBR, sombras e tonemap

**Fase:** F2 · **Dono:** COORD/RENDER · **Pré-requisito:** gate F1 fechado (F1.18b/F1.19)
**Referências de comportamento:** `enscape-like/SPEC-MATERIAIS-PBR.md`,
`enscape-like/SPEC-GI-RT-SOMBRAS.md`, `enscape-like/SPEC-QUALIDADE-PRESETS.md`,
`enscape-like/SPEC-COLOR-MANAGEMENT.md`, `BENCHMARK §4/§5.4`.
**Regra:** nada de código, shader, LUT ou asset do Enscape. As specs descrevem **o que se vê**; o
layout, os shaders e os nomes abaixo são nossos.

## 1. Meta da fase

Sair do “Lambert branco” da F1 para uma imagem estável e crível: materiais com BRDF, sombras
direcionais em cascata, ambiente hemisférico coerente, exposição e tonemap ACES, presets de
qualidade. **Aceite:** cena de referência estável, p95 ≤ 16,7 ms em 1080p na GPU de referência,
SSIM ≥ 0,98 contra o golden interno, 3/3 hashes iguais, sem UI na imagem.

## 2. Decisões de implementação (nossas)

### 2.1 GBuffer (substitui o da F1)

| Alvo | Formato | Conteúdo |
|---|---|---|
| `gbuffer.albedo` | `RGBA8UnormSrgb` | albedo linear codificado em sRGB; `a` = 1 (opacos) |
| `gbuffer.normalRough` | `RGBA16Float` | `xyz` = normal de mundo; `w` = roughness perceptual |
| `gbuffer.material` | `RGBA8Unorm` | `r` = metalness, `g` = specular (F0), `b` = tipo (0 standard, 1 clearcoat, 2 subsurface, 3 emissive), `a` = máscara de alpha |
| `depth` | `D32Float` reverse-Z | já existe (`DEPTH_CLEAR_REVERSE_Z`) |

- Posição de mundo reconstruída no passe de luz por `inv_view_proj` + profundidade (nunca por MRT
  extra). Normal geométrica por `dFdx/dFdy` da posição para o bias de sombra.
- Cutout: `alphaMode = mask` faz `discard` no GBuffer com dither determinístico (sem TAA na F2).
- Sem empacotamento de 4 bits da referência: `RGBA16Float` custa 8 B/px e cabe no orçamento de 2 ms.

### 2.2 Iluminação direta

- BRDF Cook-Torrance: GGX (D), Smith-Schlick (G), Schlick (F); `alpha = roughness²`, piso `2e-4`.
- `F0 = mix(0.08 · specular, albedo, metalness)`; difusa `albedo · (1 − metalness)`.
- Normal map opcional (`normalScale`); sem textura, normal do vértice normalizada.
- Sol do settings (`sunDir`, `sunColor`, `sunIntensity`) e uma luz de preenchimento hemisférica.
- Emissivo como passe aditivo separado (não no GBuffer), como na referência.

### 2.3 Sombras (CSM)

- 4 cascatas, `2048²` cada (presets menores em `draft/medium`), depth-only `D32Float`.
- Split prático (`λ = 0,8`) + estabilização por **texel snapping** e depth range ajustado.
- PCF 8 taps (high) / 4 taps (medium) / 1 tap (draft); PCSS (blocker search) só em `ultra/capture`.
- Bias normal + slope-scaled; sem acne em paredes finas; sem peter-panning grosseiro.
- Cascatas fora do frustum não são renderizadas; orçamento ≤ 1,5 ms em `high`.

### 2.4 Ambiente (aproximação F2)

- Irradiância hemisférica + oclusão: `ambient = skyIrradiance · AO`, com AO por GTAO barato
  (½ resolução, 8 direções) ou SSAO por profundidade; bent normal aproximada.
- A atmosfera física (Bruneton, nuvens, HDRI) é **F3**; aqui o céu continua o gradiente analítico,
  mas a cor dele alimenta o ambiente.

### 2.5 Exposição e tonemap

- Exposição EV vinda do settings (painel “Câmera e exposição”, F2) com auto-exposição opcional
  desligada por padrão.
- ACES fitted (RRT+ODT) no `render-post`; `encode` sRGB com dither determinístico.
- Sem bloom/DOF na F2 (F4), mas o passe `tonemap` já recebe o HDR linear.

### 2.6 Presets (`SPEC-QUALIDADE-PRESETS`)

| Preset | Cascatas | Sombra | AO | Samples still |
|---|---|---|---|---|
| `draft` | 2 × 1024 | PCF 1 tap | off | 32 |
| `medium` | 3 × 2048 | PCF 4 taps | ½ res | 64 |
| `high` | 4 × 2048 | PCF 8 taps | ½ res | 128 |
| `ultra` | 4 × 4096 | PCSS | full | 256 |
| `capture` | 4 × 4096 | PCSS | full | 256 (ainda 1 raster na F2; acumulação na F4) |

O preset de **prévia** continua separado (`quality.preview`); `capture` vale para still.

### 2.7 Terreno e contexto

- `settings.ground.mode`: `project` (malha do terreno), `plane` (plano neutro
  `planeFallback.color/roughness`) e `none`.
- Terreno entra no GBuffer como qualquer entidade; sem grama/água (v2, `DV-01`).

## 3. Cards

| Card | Escopo | Depende | Dono sugerido | Teste |
|---|---|---|---|---|
| **F2.1** GBuffer v2 + upload de material | MRT, material index, cutout, normais | F1 | DS-F | unidade de layout + golden de normais |
| **F2.2** PBR direto | GGX/Smith/Schlick, F0/metalness, normal map, emissivo | F2.1 | DS-F | golden de esfera/parede; 1 bit muda material ⇒ muda pixel |
| **F2.3** CSM + PCF/PCSS | 4 cascatas, snapping, bias, seleção por profundidade | F2.1 | DS-F | sombra em parede fina; IoU de máscara ≥ 0,85 (quando houver ref.) |
| **F2.4** Ambiente + AO | hemisfério, GTAO, bent normal | F2.1/F2.2 | DS-F | golden de canto fechado; sem vazamento de luz |
| **F2.5** Exposição + ACES | EV, ACES fitted, dither | F2.2 | DS-F | curva de tonemap unitária (0→0, 1→~0,8); 3/3 determinístico |
| **F2.6** Presets + painel | mapeamento da tabela, seções Sombras/Materiais/Terreno/Câmera | F2.3/F2.5 | MIMO | painel reflete `settings`; aplicar preset muda só o previsto |
| **F2.7** Terreno | `project`/`plane`/`none` no renderer | F2.1 | MIMO | plano neutro aparece; `none` não desenha piso |
| **F2.8** Navegação estável | inércia/limites de órbita e voo, colisão simples com o piso | F2.5 | DS-F | sem jitter em 30 Hz; F5 preserva modo/velocidade |
| **F2.9** Medição + golden | rodar harness `--measure` na cena leve/pesada; golden interno | F2.1–F2.8 | MIMO | p95 ≤ 16,7 ms; SSIM ≥ 0,98; 3/3 hashes |

## 4. Ordem de execução

1. **F2.1 → F2.2** (a imagem deixa de ser Lambert; já dá para revisar visualmente).
2. **F2.3** sombras (maior impacto visual) em paralelo com **F2.5** exposição/ACES (arquivos distintos).
3. **F2.4** ambiente/AO.
4. **F2.6/F2.7** painel/presets/terreno (paralelo, sem tocar no hot path).
5. **F2.8** navegação.
6. **F2.9** medição, golden e parecer; gate F2.

## 5. Riscos

- **Orçamento em GPU fraca:** CSM 4×4096 estoura em iGPU; o preset `draft/medium` precisa ser jogável.
- **Determinismo:** PCSS com ruído exige semente fixa; sem TAA, o ruído aparece — usar PCF em `high`.
- **Golden instável:** iluminação ambiente sem atmosfera física muda quando a F3 chega; o golden do F2
  é **interno e por fase**, atualizado só com bump documentado.
- **Texturas:** a cena de referência não tem textura em F2; o sampler entra, mas o ganho visual vem
  no F3/F4.
