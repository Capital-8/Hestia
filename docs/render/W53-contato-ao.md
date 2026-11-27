# W53 — sombras de contato e AO mais finos

**Data:** 2026-11-26 · **Frente:** render/W53-contato-ao · **Contrato:** aditivo (só a imagem muda).

## 1. O que entra

| Peça | Onde | O que faz |
|---|---|---|
| Traço de contato | `render-raster/src/contact_shadow.rs`, `shaders/contact_shadow.wgsl` | Compute de tela cheia que grava uma visibilidade `[0,1]` por pixel e por luz numa textura array `R32Float`. Camada 0 = sol; camada `1 + i` = luz `i` do `FrameLights`. |
| Espelho CPU | `render-raster/src/contact_shadow_cpu.rs` | Mesma ordem de operações do WGSL; cena de caixas analítica para os testes literais. |
| GTAO mais fino | `shaders/ao.wgsl`, `params.rs` | Raio 1,0 → 0,5 m e multi-bounce de Jimenez no fim do `fs_gtao` (luminância linear do albedo). |

O traço é curto (0,3 m), com 10 passos (faixa pedida: 8–12), só nas primeiras 4 luzes pontuais/spot
(ordem de importância de `frame_lights.rs`). A composição pretendida no `fs_direct` é
`min(CSM/RT, contato)`: o contato só escurece onde a sombra larga deixou passar (rodapé, objeto sobre
a mesa, móvel encostado na parede).

## 2. Ligação (coordenador)

Como os demais passes novos, este módulo não toca `PASS_ORDER`, `render-frame-graph.json`,
`pipeline.rs` nem `screen.wgsl`. A ligação é uma por vez:

1. No nó `shadows-rt` (depois do GBuffer, antes de `direct-lighting-materials`):
   `ContactShadowPass::new(&mut gpu)`, `prepare(&mut gpu, w, h, lights_count, sun_dir, depth_ab)` e
   `record(&mut encoder, &ContactShadowInputs { frame: &frame_uniform, depth, geom_normal, lights_count, lights })`.
2. No `fs_direct`: binding novo (textura `texture_2d_array<f32>`) e
   `visibility *= textureLoad(contact_shadow, coord, 0, 0).r` no termo do sol;
   `shadow *= textureLoad(contact_shadow, coord, i32(light_layer(i)), 0).r` no laço das luzes.
   Sem a ligação, a imagem é a de hoje (o passe não roda).

O uniform é `ContactShadowUniform` (64 B) e a saída tem `1 + CONTACT_SHADOW_MAX_LIGHTS` = 5 camadas,
sempre alocadas (só as `layers` ativas são desenhadas).

## 3. Números e custo

Constantes em `params.rs` com `// spec: ficha W53 §Objetivo`: distância 0,3 m, 10 passos,
espessura 0,02 m + 0,005·z, viés de normal 0,002 m, fade a partir de 80 % do traço, 4 luzes.
Estimativa: 5 camadas × 10 taps por pixel; orçamento da ficha ≤ 0,8 ms a 1280×720 (medido pelo
coordenador na janela de GPU).

## 4. Testes (CPU, sem GPU)

- `ao_cpu::gtao_multi_bounce`: literais de Jimenez (albedo 0,5 e visibilidade 0,5 → 0,6809625;
  albedo 1,0 → 0,8979; extremos 0 e 1) e monotonia/conservação.
- `contact_shadow_cpu`: cena de caixas (piso colado à caixa → 0; piso longe → 1; topo da caixa → 1;
  `n·l ≤ 0` → 1), fade de 0,27 m → 0,5, saída de tela → 1 e espessura a 40 m.
- `tests/shader_validate.rs`: naga do `contact_shadow` (um compute, `ContactShadowParams` = 64 B) e
  das constantes espelhadas; o `ao.wgsl` continua validando no mesmo teste.
