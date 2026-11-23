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

O chão **continua existindo** fora da visão primária: CSM (`upload.entities`), BVH da sombra RT (`scene_triangles`),
AO e GI (leem o GBuffer final, onde o piso ocupa o pixel) não passam por `fs_ground`. Sem vão nas bordas: o
descarte só acontece onde o projeto já escreveu profundidade naquele pixel.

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
