# Chão do mundo: máscara por profundidade (F2.8)

Problema: o plano do chão (`ground.mode = plane`, ou o plano de fallback de `project`) brigava em
profundidade (z-fighting) com pisos, lajes e decks do projeto. O rebaixamento de 1 cm
(`GROUND_DEPTH_OFFSET_M`, `render-service/src/ground.rs`) não basta com câmera longe nem com o jitter do TAA.

## Como funciona

1. **Passe do projeto** (`gbuffer-culling`): tudo menos a entidade `hestia.ground` entra no GBuffer, como antes.
2. **Cópia de profundidade**: `gbuffer.depth` vai para `gbuffer.depth.project` (`copy_texture_to_texture`, 4 B/px).
3. **Passe do chão** (mesmo nó do grafo; sem passe novo em `render-frame-graph.json`): `LoadOp::Load` em todos os
   anexos e na profundidade, pipeline `fs_ground` (`render-raster/src/shaders/gbuffer.wgsl`).
   O fragmento do chão:
   - lê a profundidade do projeto no próprio pixel (`textureLoad`) e reconstrói o ponto de mundo `P`
     (`inv_view_proj` sem jitter, igual a `screen.wgsl::world_from_depth`);
   - mede a **distância vertical** de `P` ao plano do chão (`|dot(P − chão, n)|`; vale também em ângulo rasante,
     onde a diferença de profundidade em linha de visão cresce);
   - se `profundidade > 0` (há projeto no pixel) e a distância é menor que a tolerância, faz `discard`.

Consequências (decisão por pixel, sem recortar geometria nem calcular polígonos de planta):

| Situação no pixel | Resultado |
|---|---|
| projeto coplanar (`|Δ| < tolerância`): piso, laje, deck, terreno | chão descartado, aparece o projeto |
| projeto acima do chão (porão, aterro) | o teste de profundidade já esconde o chão |
| projeto abaixo do chão (piso abaixo do nível, `|Δ| ≥ tolerância`) | chão cobre o piso (correto) |
| sem projeto (`profundidade = 0`) | chão desenhado |

O chão **continua existindo** como **receptor** fora da visão primária: está no GBuffer onde é a superfície
visível, recebe a CSM/RT do projeto e entra no AO/GI como superfície. Ele **não é oclusor** (W26b): não entra no
CSM, no BVH da sombra RT nem no AABB das cascatas (`ground::casts_shadow`), e o GTAO ignora um vizinho do chão
quando o receptor está a menos de 2 cm dele (`ground_mask::ignores_ground_occluder`, marca `ext.a = 1` no GBuffer).
Sem vão nas bordas: o descarte só acontece onde o projeto já escreveu profundidade naquele pixel.

## O brilho do chão no pós (W26c)

A diferença de 3/255 que sobrava depois do W26b **não era iluminação nem AO**: era o **bloom**. Desde a ligação
do bloom no grafo (`fd53d1e5`), o primeiro downsample recebe a cor HDR inteira e, com `threshold = 0` (decisão da
spec, sem bright-pass), o plano do chão — enorme e claro — somava um *veiling glare* de ~3/255 por cima do piso/laje
coplanar (e da rampa a 1 cm, que ficava mais clara que sem chão). O CSM e o AO do W26b não podiam corrigir isso.

Correção (W26c), no primeiro nível do bloom (`render-post::bloom`):

| Pixel do fundo | Peso no bloom |
|---|---:|
| céu (profundidade `0`) | 0,15 (`SPEC-POST-AA-LENTE §2.5`) |
| chão sintético (`ext.a = 1`: `plane` ou fallback de `project`) | 0 (auxiliar de visibilidade, não radiação do projeto) |
| projeto (piso, laje, terreno real) | 1 |

O frame graph passa `gbuffer.depth` e `gbuffer.ext` ao bloom (`BloomInputs`); sem eles (módulo isolado) a
atenuação fica desligada. `bloom_cpu::background_weight` espelha a regra e o teste de CPU
`chao_sintetico_fora_do_bloom_nao_lava_o_piso_coplanar` mostra o vazamento > 2/255 sem a regra e ≤ 2/255 com ela.
Os limites da cascata também ganharam teste de CPU: `ground::union_caster_bounds` devolve o mesmo AABB com e sem
o chão (`limites_da_cascata_sao_os_mesmos_com_e_sem_o_chao_sintetico`).

## Oclusão (W26b)

O chão sintético é um auxiliar de **visibilidade**, não geometria física. Oclusores ficam restritos ao projeto:

| Entrada de iluminação | Tratamento do chão |
|---|---|
| CSM (`shadows-csm`) e AABB das cascatas | fora (não desenhado no mapa; volume só do projeto) |
| BVH da sombra RT e da sombra das luzes | fora (`scene_triangles` só com a cena) |
| GTAO/AO (`ao.wgsl`) | vizinho do chão ignorado para receptor a `|Δz| < 2 cm` (mesmo critério da máscara) |
| Bloom (`render-post::bloom`, W26c) | fora do primeiro downsample (`BLOOM_SYNTHETIC_GROUND_WEIGHT = 0`; céu a 0,15) |
| Receptor (sombra de contato, AO do próprio chão) | mantido (o chão está no GBuffer e recebe a sombra do projeto) |

Assim, um ponto do projeto 1 cm abaixo do chão tem visibilidade do sol e AO **idênticos** aos do mesmo quadro sem
chão (testes de CPU em `ground_mask.rs` e `ground.rs`).

## Constantes (`render-raster/src/params.rs`, todas com `// spec:`)

| Constante | Valor | Papel |
|---|---:|---|
| `GROUND_MASK_ENABLED` | `true` | liga a máscara; `false` volta ao chão no passe do projeto (só o 1 cm) |
| `GROUND_MASK_TOLERANCE_M` | 0,02 m | piso da tolerância (vai ao shader em `depth_ab.z`; 0 desliga o descarte) |
| `GROUND_MASK_DEPTH_STEPS` | 8 | a tolerância é `max(2 cm, 8 · passo)` (`depth_ab.w`) |
| `GROUND_MASK_RECON_REL_ERROR` | 4e-6 | erro relativo da reconstrução por metro (espelhado em `gbuffer.wgsl`) |

`passo` = 1 ULP `f32` do reverse-Z convertido em metros (`z²·(far−near)/(near·far)`) mais `z · 4e-6`. Com `near = 0,1`
e `far = 1000`, a 300 m o passo vale ~1,2 mm e a tolerância fica nos 2 cm; ela só cresce com câmera muito distante
(a 15 km com `far = 20 km` chega a ~0,5 m). O rebaixamento de 1 cm continua como segunda proteção.

A lógica pura está em `render-raster/src/ground_mask.rs` (testada em CPU); o WGSL é validado na CPU por
`render-raster/tests/shader_validate.rs` (naga, sem dispositivo).

## Testes

- CPU: `cargo test -p render-raster --lib ground_mask` e `--test shader_validate`.
- GPU (`#[ignore]`, só na validação de qualidade): `render-service/tests/piso_sobre_chao.rs`
  (`-- --ignored --test-threads=1`): várias distâncias e `far` grande com TAA ligado/desligado, terreno `project`
  com `entityId` (rampa cruzando a cota do chão), borda de laje contra referência sem máscara, piso a milímetros do chão.

## Desvio

`DV-78` em `DESVIOS.md`: a spec F2.8 diz que o terreno entra no GBuffer "como entidade comum"; o plano sintético passou
a ter passe próprio (o terreno da cena, `terrain.entityId`, segue como entidade comum).
