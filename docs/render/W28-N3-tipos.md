# W28-N3 — densidade Nubis e tipos de nuvem (estrato, cúmulo, cúmulo-nimbo)

**Data:** 2026-11-25 · **Ficha:** W28-N3 · **Spec:** `SPEC-ATMOSFERA-V2.md` §2.5, §4.1–§4.2, §6, §7
**Depende de:** W28-N1 (texturas de ruído) e W28-N2 (luz com oitavas). **Estado:** módulo isolado;
ligação, GPU e tempo por quadro: coordenador.

## Causa encontrada
A densidade vinha de um fBm de value noise (`noise2`/`noise3`) com 6 células por domínio: as
superfícies lisas davam as "bolhas deformadas" e a cobertura era um único campo misturado por
`variety`, sem tipo. O volume 128³ da N1 existia mas não era amostrado.

## O que mudou
- `clouds_cpu.rs` / `clouds.wgsl`: mapa de clima 2D com **tipo** (R), **cobertura** (G) e
  **precipitação** (B): 5 células de 2,9 km (manchas de 1–3 km), contraste 2,5 (o histograma
  precisa abrir; com 1,3 só ~1 % do volume virava nuvem).
- **Perfil por tipo** (§4.2): `variety` = 0 estrato (platô em `h` 0,06–0,08), 0,5 cúmulo (base
  0,2, topo 0,7), 1 cúmulo-nimbo (0,1–1,0); o canal de tipo do weather desloca em ±0,3.
- **Forma** = `clamp(forma128³ · 1,25)` no remap de cobertura de §4.1; o ganho 1,25 calibra a média
  do volume (0,396 → ~0,5) para "density = cobertura" continuar valendo.
- **Erosão** da borda pela textura 32³ com deslocamento do curl 2D; força 0,25 na base e 0,55 no
  topo (topo arredondado, base lisa): `(r − k)/(1 − k)`, `k = força · (1 − detalhe) · (1 − r)`.
- **Precipitação** adensa a base em até 60 % (base escura do cúmulo-nimbo).
- `CloudNoiseFields` + `production_fields()` (`OnceLock`): GPU e CPU amostram **os mesmos** bytes,
  gerados uma única vez por processo.
- `clouds.rs`: pipeline com o grupo 2 (`CloudNoise`) no layout e `set_bind_group(2, …)` nos dois
  computes; `CLOUDS_WGSL` concatena `cloud_noise.wgsl` antes de `clouds.wgsl`.
- Cache por direção, blocos e orçamento por quadro **não mudaram**. `ratio = 0` corta antes do
  detalhe/curl (a maioria dos passos da marcha de luz).

## Testes de CPU (literais)
Densidade 0 ⇒ `density_at = 0` em 1 024 pontos e sombra 1; perfis: estrato 1 em 0,07 e 0 em 0 e
0,13, cúmulo 1 em 0,3 e 0 em 0 e 0,7, cúmulo-nimbo 1 em 0,6 e 0 em 0,1 e 1,0; `type_kind(0,5; 0)=0,2`
e `(0,5; 1)=0,8`; erosão `erode(0,5; 0; 0) = 0,4285714`, `(0,5; 0; 1) = 0,3103448`, `(0,2; 0; 0)=0`,
miolo intacto; zerar o detalhe só reduz a densidade; FNV determinístico (3×) e vento muda o domínio;
`weather` em [0,1] com salto < 0,1 em 25 m; média da forma 0,396 (ganho → 0,48–0,52); naga do módulo
concatenado (grupo 2 e as funções `type_kind`/`erode_coverage`/`detail_at`).

## Janela de GPU
1. `cargo test -p render-atmosphere --test clouds_gpu -- --ignored --test-threads=1`.
2. `examples/frame_bench` (1080p, `balanced`) com as nuvens em 0 e em 0,4: alvo ≤ 2 ms extras por
   quadro durante a regeneração por blocos (9 blocos de 64² + 4 de 32² por quadro).
3. Olhar a imagem: base reta e topo arredondado no cúmulo, estrato achatado, bigorna quando
   `variety → 1`, bordas erodidas sem bolhas de célula única. A cor depende da N2 (já mesclada).
