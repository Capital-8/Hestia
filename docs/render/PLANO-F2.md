# Plano F2 — imagem base crível: GBuffer v2, PBR, texturas, sombras, GTAO, exposição e tonemap

**Fase:** F2 (E5 do `ROADMAP-V1`) · **Dono:** coordenador · **Pré-requisito:** gate F1 fechado (suíte, teste manual,
`GATE-F1.md`).
**Revisão:** 2026-11-21 — reescrito. Mudanças em relação à versão anterior:

| Antes | Agora | Por quê |
|---|---|---|
| GBuffer sem velocidade e sem normal geométrica | **GBuffer v2** com velocidade e normal geométrica | TAA e denoise temporal (E7/E8) exigem; retrofit depois obriga a refazer o raster |
| Tabela de presets própria (2×1024, 3×2048; PCF em draft/medium) | **`SCHEMAS §3.2` é a fonte única**: 4 cascatas em todos os presets, PCSS 4+4 → 8+8, 1024² → 4096² | o plano contradizia o normativo (`D-PRESET-RECONCILIA`) |
| ACES "fitted" sem dizer qual; código usa Narkowicz | **ACES Hill** (RRT+ODT) com `toneMapScale` explícito | `DV-15`, `SPEC-COLOR §7.2`, `SPEC-POST §9`; Narkowicz era `DV-57` |
| Um material por malha, texturas ignoradas | **Vários materiais por malha, texturas amostradas, `double_sided`, alpha mask** | sem isso modelos reais (paredes com acabamentos) não renderizam; `DV-56/58/59` |
| Auto-exposição "opcional, desligada" | **Auto-exposição por histograma na F2** | `Exposure::default().auto = true` e interior depende dela |
| Sem passos para os raios secundários | **Frame graph ampliado no F2.0** | o fluxo do Enscape tem GI/TAA/alpha; ver `ROADMAP-V1` |

**Referências de comportamento:** `enscape-like/SPEC-MATERIAIS-PBR`, `SPEC-GI-RT-SOMBRAS §1/§6.1/§7.3`,
`SPEC-QUALIDADE-PRESETS`, `SPEC-COLOR-MANAGEMENT`, `SPEC-POST-AA-LENTE §6/§9`, `BENCHMARK §4/§5/§7`.
**Regra:** nada de código, shader, LUT ou asset do Enscape. As specs descrevem **o que se vê**; layout, shaders e
nomes são nossos. Todo número não estrutural em `params.rs` leva `// spec: <DOC §seção>` (check 4 do CI).

## 1. Meta da fase

Sair do "Lambert branco" para uma imagem **estável e crível em exterior**: materiais PBR com texturas, sombras
direcionais em cascata, ambiente com oclusão, exposição automática e tonemap ACES Hill, presets de qualidade
funcionando, e uma base (GBuffer, frame graph) que **não precisa ser refeita** para GI, TAA e luzes.

**Aceite:** cena de referência estável; p95 ≤ 16,7 ms em 1080p na RX 580 (cena leve); SSIM ≥ 0,98 contra o golden
interno; 3/3 hashes; sem UI na imagem; `hello.features` só anuncia o que o renderer cumpre; **checkpoint visual 1**
aprovado pelo dono.

## 2. Decisões de implementação (nossas)

### 2.1 GBuffer v2

| Alvo | Formato | Conteúdo | B/px |
|---|---|---|---:|
| `gbuffer.albedo` | `Rgba8UnormSrgb` | albedo (sRGB codificado; decode EOTF exata no consumo, tint em linear); `a` = cobertura | 4 |
| `gbuffer.normalRough` | `Rgba16Float` | `xyz` = normal de mundo sombreada; `w` = roughness perceptual | 8 |
| `gbuffer.material` | `Rgba8Unorm` | `r` metalness, `g` specular (F0), `b` shading model (0 standard … 4 vidro), `a` flags | 4 |
| `gbuffer.geomNormal` | `Rg16Float` | normal geométrica facetada, octaédrica (`Rg16Snorm` exige feature opcional do wgpu) | 4 |
| `gbuffer.velocity` | `Rg16Float` | velocidade em UV (`½·(clip_atual − clip_anterior)`, com jitter) | 4 |
| `depth` | `Depth32Float` | reverse-Z (já existe) | 4 |
| `gbuffer.ids` *(reservado)* | `R32Uint` | índice de material (12 b) + entidade (20 b); entra na E8 se o denoise precisar | (4) |

- **28 B/px** (1080p ≈ 58 MB; 4K ≈ 232 MB). O limite padrão do wgpu é **32 B por amostra** de color attachment:
  os 5 alvos de cor somam 24 B (28 B com `ids`) — **conferir no card** com `max_color_attachment_bytes_per_sample`.
- Posição de mundo reconstruída por `inv_view_proj` + profundidade (nunca MRT de posição).
- A normal geométrica serve ao bias de sombra e ao deslocamento dos raios (E4/E5), como no Enscape.
- Uniform de frame ganha `prev_view_proj` e `jitter` (zero até a E7).
- Emissivo é passe aditivo separado, fora do GBuffer (E9 liga; F2 reserva).

### 2.2 Materiais e texturas

- `MaterialGpu` em **storage buffer** (`color`, `roughness`, `metalness`, `specular`, `opacity`, `normalScale`,
  flags `double_sided`/`alphaMode`, índices de textura, transformada UV). Roughness = **glTF direto** (`1 − gloss`
  no host); α = r²; piso `2e-4`.
- **Um draw por grupo de índices** com o índice de material (fecha `DV-56`); decidir no card entre `first_instance`,
  uniform dinâmico e `immediates`.
- **Texturas amostradas** (fecha `DV-59`): decode PNG/JPEG no sidecar, mips gerados **em linear** (cor sRGB via view
  `*Srgb`; normal e roughness lineares), `textureMapping` em metros → UV, `repeat`. Desktop: avaliar
  `binding_array` vs bind group por material **medindo na RX 580**; web não é requisito (congelado).
- Normal map: convenção declarada no contrato (+Z/OpenGL) e conversão no import; frame tangente por derivadas de tela
  (como o Enscape) ou por atributos se houver; `normalScale` é adição nossa.
- **Roughness filtrada pela normal** (LEAN/Toksvig) contra aliasing especular — única "esperteza" que vale copiar.
- `double_sided` honra o flag (fecha `DV-58`); `alphaMode = mask` faz `discard` com dither determinístico.
- Cache de malha/textura com **LRU e orçamento** (fecha `DV-67`).

### 2.3 Iluminação direta

- Cook-Torrance: **GGX** (D), **Smith height-correlated** (V), **Schlick** (F); `F0 = mix(0,08·specular, albedo,
  metalness)`; difusa `albedo·(1 − metalness)`; **1/π aplicado uma única vez**.
- Sol de `settings.atmosphere` (`sunDir`, cor, intensidade); luz de preenchimento hemisférica provisória até a E6.
- Compensação de multiscatter só se o golden exigir (decisão no card).

### 2.4 Sombras (CSM + PCSS) — `SCHEMAS §3.2`

| Preset | Cascatas | Resolução | PCSS (bloqueador + filtro) | Orçamento |
|---|---:|---|---|---|
| `draft` | 4 | 1024² | 4 + 4 | |
| `medium` | 4 | 1024² | 8 + 8 | |
| `high` | 4 | 2048² | 8 + 8 | ≤ 1,5 ms |
| `ultra` | 4 | 2048² | 8 + 8 | |
| `capture` | 4 | 4096² | 8 + 8 | still |

- Divisão prática (λ ≈ 0,75, `SPEC-GI §7.3`, ajustável por medição), **encaixe de texel** (snapping) e faixa de
  profundidade ajustada; cascatas fora do frustum não renderizam.
- Bias **no shader** (constante + slope-scaled) e pelo normal geométrico; sem acne em parede fina; sem peter-panning
  grosseiro. Máscara alfa no passe de sombra.
- **Blend determinístico entre duas cascatas** na borda (o Enscape usa seleção estocástica porque tem TAA; nós só teremos
  TAA na E7).
- Ruído do PCSS com **hash por pixel fixo** (sem dependência de frame), para manter 3/3 hash; o padrão estruturado
  some quando o TAA chegar.
- `shadows.enabled = false` pula o passe; `shadows.sharpness` = força da sombra (`r_sunShadowSharpness`).
  `quality.shadows` e `shadows.quality` existem **ambos** no `SCHEMAS §1.1` com o mesmo domínio: **a precedência é
  decidida e registrada no F2.0** antes de ligar o preset.

### 2.5 Ambiente e oclusão (provisório até a E6/E8)

- **GTAO** em meia resolução (4 passos × 8 direções) + bilateral 4×4 + upsample 2×2 (`SPEC-GI §6.1`); **bent normal**.
- IBL **provisória**: irradiância hemisférica (SH de 9 coeficientes) do gradiente analítico atual; trocada pela IBL de
  Bruneton na E6 e acompanhada de GI na E8. **AO nunca fica "off"** (o `SCHEMAS` mantém IBL+GTAO em todos os presets);
  só a resolução e as direções variam por preset (calibrar por medição).

### 2.6 Exposição, tonemap e cor

- **Exposição:** manual `1/(1,2·2^EV)` (`DV-16`) e **auto-exposição por histograma** (64 bins em `log2(L)`, percentis
  40 %/99,5 %, adaptação em log2, teto do multiplicador) em passe compute `exposure`. **No still:** auto desligada ou EV
  congelado e registrado em `exposureEv` (`D-EXPOSICAO-STILL`).
- **Tonemap = ACES Hill** (RRT+ODT, mesmas matrizes de entrada/saída), `toneMapScale` explícito no uniform
  (default 2,0; `SPEC-COLOR §7.2 item 6`). Substitui o Narkowicz (`DV-57`).
- **Grade (tint/saturação) em linear, antes do ACES** (correção em relação ao original); vinheta e curva
  sombras/highlights no tonemap; **um** encode sRGB exato; dither triangular de ½ LSB.
- Sem bloom/DOF na F2 (E10), mas o passe `tonemap` já recebe HDR linear.

### 2.7 Presets e settings

Um módulo puro em `render-core` (testável sem GPU) deriva de `RenderSettings` um `QualityPlan` (cascatas, resolução,
taps, direções de AO, teto de textura). Presets seguem `SCHEMAS §3.2`; `previewQuality` é separado de `capture`.
`quality.denoise` continua `unsupported_feature` até a E8. O que o renderer ainda **ignora** de `atmosphere.*`
(nuvens, névoa, grade avançada) fica documentado como no-op, não como feature.

### 2.8 Terreno e contexto

`ground.mode`: `project` (malha do terreno), `plane` (plano neutro com `color`/`roughness`) e `none`. Terreno entra no
GBuffer como entidade comum; sem grama/água (`DV-01`).

## 3. Cards

| Card | Escopo | Depende | Dono | Teste / entrega visual |
|---|---|---|---|---|
| **F2.0** Contratos de passe | ampliar `render-frame-graph.json` (ver `ROADMAP-V1`), checks do CI, `PASS_ORDER`, docs; decidir precedência `quality.shadows`×`shadows.quality`; passes novos nascem no-op declarados | F1 | coord. | `check-render-contracts --strict` verde; ordem igual ao JSON |
| **F2.1** GBuffer v2 | alvos da §2.1, `prev_view_proj`/`jitter` no uniform, limites de wgpu, redimensionamento | F2.0 | coord. | unidade de layout; normais/velocidade golden; PNG de cada alvo |
| **F2.2** Materiais e texturas | `MaterialGpu`, draw por grupo, texturas+mips lineares, normal map, `double_sided`, alpha mask, LRU | F2.1 | coord. (núcleo) + MIMO (decode/mips) | esfera de checker sRGB e 5 degraus de roughness; parede de 2 materiais; 1 bit de material muda o pixel |
| **F2.3** PBR direto | GGX/Smith/Schlick, F0, metalness, emissivo reservado, roughness filtrada | F2.2 | coord. | esfera metal 0/0,5/1; white furnace ≤ 1; PNG |
| **F2.4** CSM + PCSS | §2.4, snapping, bias, blend, presets | F2.1 | coord. | parede fina sem acne; IoU de máscara ≥ 0,85 (quando houver referência); PNG com sombra longa |
| **F2.5** Ambiente + GTAO | §2.5 | F2.3 | coord. | canto fechado sem vazamento de luz; PNG |
| **F2.6** Exposição + ACES Hill | §2.6, histograma compute, grade em linear, dither | F2.3 | coord. | T1–T8 de `SPEC-COLOR §7.4`; EV converge ≤ 60 frames; 3/3 hash |
| **F2.7** Presets + painel | `QualityPlan`, seções Sombras/Materiais/Terreno/Câmera, `hello.features` honesto | F2.4/F2.6 | MIMO | painel reflete `settings`; aplicar preset muda só o previsto |
| **F2.8** Terreno | `project`/`plane`/`none` | F2.1 | MIMO | plano neutro aparece; `none` não desenha piso |
| **F2.9** Navegação estável | inércia e limites de órbita/voo, colisão simples com o piso; F5 preserva modo e velocidade | F2.6 | MIMO | sem tremor a 30 Hz; teste de câmera |
| **F2.10** Medição, golden e checkpoint | `--measure` na cena leve/pesada, goldens S1–S5, relatório `BENCHMARK §4.4` | F2.1–F2.9 | MIMO + coord. | p95 ≤ 16,7 ms; SSIM ≥ 0,98; 3/3 hash; **checkpoint visual 1** |

## 4. Ordem de execução

1. **F2.0** → **F2.1** (a base que não pode ser refeita). F2.0 concluído em 2026-11-21 (grafo de 18 passes).
2. **F2.4 sombras logo depois do F2.1** (decisão de 2026-11-21: maior salto visual pelo menor custo; só depende do GBuffer;
   o dono quer ver melhora cedo). *Em paralelo (lateral):* decode/mips de textura e `QualityPlan`.
3. **F2.2 → F2.3** materiais, texturas e PBR (a imagem deixa de ser Lambert) e **F2.6** exposição/tonemap — arquivos distintos.
4. **F2.5** ambiente/AO.
5. **F2.7/F2.8/F2.9** (painel, terreno, navegação), sem tocar no caminho quente.
6. **F2.10**: medição, goldens e **checkpoint visual 1**. Só depois a E6 começa.

No máximo **2 subagentes pesados** ao mesmo tempo; benchmark e suíte rodam sozinhos (sem app aberto).

## 5. Débitos de `DESVIOS.md` que esta fase fecha

| DV | Fecha em |
|---|---|
| `DV-50` (CSM no-op) | F2.4 |
| `DV-52` (Lambert) | F2.3 |
| `DV-53` (ambiente simples) | F2.5 (parcial; IBL real na E6, GI na E8) |
| `DV-55` (aliasing de alvos HDR) | F2.0/F2.1 (revisar com os alvos novos) |
| `DV-56` (um material por malha) | F2.2 |
| `DV-57` (tonemap reduzido) | F2.6 |
| `DV-58` (`double_sided` ignorado) | F2.2 |
| `DV-59` (texturas ignoradas) | F2.2 |
| `DV-67` (cache sem evicção) | F2.2 |

## 6. Orçamento de passes (1080p, RX 580 — `BENCHMARK §5.4`)

| Passe | ms |
|---|---|
| GBuffer + culling | ≤ 2,0 |
| Sombras (CSM 4 cascatas) | ≤ 1,5 |
| Luz direta + materiais | ≤ 2,5 |
| Ambiente / GTAO | ≤ 3,0 |
| Céu | ≤ 6,0 em `high` (E6) |
| Pós (exposição + tonemap) | ≤ 1,0 |
| UI / composição / submit | ≤ 0,7 |
| **Total preview (exterior, sem GI)** | **≤ 16,7** |

> O orçamento acima vale para a prévia **sem GI**. Com GI (E8) o custo sobe: a meta é definida **por medição** na E8 e
> o `BENCHMARK §5.1/§5.4` é recalibrado nessa etapa; em movimento a qualidade cai e a imagem refina ao parar.

## 7. Riscos

- **Limites do wgpu:** bytes por amostra de color attachment (32), formatos renderizáveis, `binding_array` — conferir no
  F2.1/F2.2 e registrar.
- **Orçamento em GPU fraca:** CSM 4×4096 cabe só em `capture`; `draft`/`medium` precisam ser jogáveis na RX 580.
- **Determinismo:** PCSS com ruído usa hash por pixel fixo; confirmar 3/3 hash em cada cena.
- **Golden instável:** o ambiente provisório muda na E6/E8; o golden da F2 é **interno e por fase**, atualizado só com
  bump documentado em `tests/render/reference/CHANGELOG`.
- **Texturas:** a cena de referência não tem texturas; criar cenas de teste com checker e com materiais múltiplos.
- **Escopo do host:** `hello.features` hoje anuncia `material.metalness`/`material.alpha`/`terrain.plane`; o F2.7 só
  mantém o que passou em teste (`FEATURES-PENDENTES §4`: flag é promessa do renderer).
