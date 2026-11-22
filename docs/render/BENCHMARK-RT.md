# BENCHMARK-RT: SWRT (BVH2 em compute) — spike F4.1/F4.2

Ferramenta: `crates/render/render-raster/examples/rt_bench.rs` (`cargo run --release -p render-raster --example rt_bench`).
Código: `render-raster/src/rt/` (`bvh_gpu.rs`, `rt_traverse.wgsl`, `scene_gen.rs`). Travessia conforme `SPEC-GI-RT-SOMBRAS §3.2`.

**Máquina local = RX 580.** Adaptador medido: `AMD Radeon RX 580 2048SP (RADV POLARIS10)`, Vulkan, driver radv (GPU discreta real, não llvmpipe).
Tempo = parede de `submit` + espera da GPU (sem timestamp queries), mediana de 10 repetições após 2 de aquecimento; o upload dos raios e a leitura ficam fora.

## Cena
Cidade sintética determinística: 130×130 caixas (passo 10 m, base 6 m, alturas 5–60 m) + piso = **202 802 triângulos**, BVH2 SAH de 67 339 nós, altura 28 (pilha local de 64).
Câmera pinhole a 220 m de altura olhando o centro; sol (az. 135°, elev. 45°).

| Item | Valor |
|---|---|
| Build CPU do BVH (200 k tri, release) | 179,7 ms |
| Upload (nós 64 B + tris 48 B, ordem das folhas) | 14 044 192 B (13,39 MiB) |

## Rays/s (RX 580)
| Carga | Raios | Mediana | Mrays/s |
|---|---:|---:|---:|
| (a) primários coerentes 1920×1080, closest-hit | 2 073 600 | 17,61 ms | 117,8 |
| (b) sombras do sol, any-hit, 1 por pixel com impacto | 1 242 868 | 6,80 ms | 182,8 |
| (c) difusos incoerentes (hemisfério, origem no chão, alcance 200 m), closest-hit | 1 242 868 | 28,57 ms | 43,5 |

Média de 30,4 nós visitados por raio primário (máx. 186) em 960×540.

## Metas derivadas para a E8 (orçamento de 16,7 ms, só RT, RX 580)
Cálculo: Mrays/s × 16,7 ms, dividido por 2,07 M pixels (1080p) — valores **sem** denoise, sem sombreamento do hit e com a GPU toda dedicada ao RT; na prática dividir o orçamento com raster/pós (ex.: ~50 % para RT).
| Carga | Raios em 16,7 ms | por pixel 1080p | por pixel 540p (meia res.) |
|---|---:|---:|---:|
| Sombras do sol (any-hit) | ~3,05 M | ~1,5 | ~5,9 |
| Difusos incoerentes | ~0,73 M | ~0,35 | ~1,4 |
| Primários closest-hit | ~1,97 M | ~0,95 | ~3,8 |

Leitura: 1 raio de sombra por pixel em 1080p cabe (~6,8 ms); GI difusa exige resolução reduzida (1/4 a 1/2) e 1 raio/pixel de saída, mais denoise temporal. A cena é pessimista (canyons densos, 200 k triângulos); a de projeto típica deve ser mais leve.
Limitações do spike: sem `TIMESTAMP_QUERY` (tempo de parede), sem otimização de pilha/ordenação de raios, sem folhas compactas; não representa custo de sombreamento nem de denoise.
