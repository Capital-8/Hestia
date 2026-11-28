# W74 — veio da madeira em painel fino e véu branco junto à janela

## Sintoma

`mat_carvalho_claro` (`basica:Wood022`, escala 1,2 m) na estante (painéis de 18 mm) e no armário: veio
gigante, com listras onduladas tipo zebra, sem leitura de madeira; em painel fino a projeção parecia
pegar a espessura. Interior de dia: véu/brilho branco forte na parede ao lado da janela.

## Causa

1. A projeção planar (`gbuffer.wgsl::material_uv` / `material.rs::texture_uv`) escolhia o plano pelo
   eixo dominante da normal (correto), mas dentro do plano usava sempre a ordem histórica dos eixos
   (`+X → (y,z)`, `+Y → (x,z)`, `+Z → (x,y)`). Numa face vertical de normal X o veio (U) caía no eixo
   Y (profundidade, 0,4 m), e não no comprimento (Z, 1,8 m): só um terço do ladrilho de 1,2 m
   aparecia, com as linhas do veio atravessadas — a "zebra".
2. O exportador de blocos (`sceneExport.ts`) descartava as UVs da geometria de família: um material
   `uvSource: mesh` caía no fator de cor (`texture_fallback`) em vez de usar a UV própria.
3. O bloom usava limiar 0 (`BLOOM_THRESHOLD_DEFAULT`): todo pixel entrava na pirâmide, inclusive as
   paredes difusas. Perto da janela o halo do céu somava 10 % do HDR sobre a parede — o véu branco.
4. O volumétrico W58 entrava no interior com a densidade cheia do setting (0,012/m no padrão).

## Mudanças

- **Veio no maior lado (`material.rs`, `gbuffer.wgsl`, `alpha*.wgsl`, `planar.wgsl`, `upload.rs`)**:
  `MaterialGpu` ganhou `extents` (AABB de mundo da malha, 128 B no total). O plano continua vindo da
  normal (a espessura nunca entra no par U/V), mas `U` recebe o eixo de maior extensão **dentro do
  plano** e `V` o outro. Uma tábua de 0,018 × 0,4 × 1,8 m projeta `U = z / 1,2 = 1,5` e
  `V = y / 1,2 = 0,3333` na face grande. Extensões iguais/desconhecidas (0) preservam a ordem
  histórica, então nada muda onde não há AABB.
- **UV da malha (`sceneExport.ts`)**: as malhas de família levam `uvs` ao contrato (e ao hash). Com
  `uvSource: mesh` (textura embutida do bloco, `CONTRATO-CENA §2.4`) a UV da malha vence a projeção;
  `textureMapping` segue sem valer nesse caminho. Material de projeto/catálogo continua `world`
  (planar em metros com a escala física), como o contrato manda — não forçamos `mesh` em bloco com
  textura de catálogo, porque a UV normalizada por painel perderia a escala de 1,2 m.
- **Bloom (`post_plan.rs`)**: limiar de realce em luminância **exposta** (`BLOOM_HIGHLIGHT_LEVEL =
  1,0`) convertido para o HDR pré-exposição por `1,2·2^EV` (`EXPOSURE_CALIBRATION`,
  `SPEC-POST-AA-LENTE §9.3`): 1,2 no exterior com EV 0 e 27,1529 no interior fechado de dia
  (W66/W70, teto aplicado de 4,5 EV). `knee` = metade do limiar e, no interior, peso à metade
  (`BLOOM_INDOOR_INTENSITY_FACTOR = 0,5`). Paredes difusas ficam fora; céu, sol e emissivos entram.
- **Volumétrico (`volumetric.rs`)**: `density_for_coverage` reduz a densidade indoor à metade
  (`VOLUMETRIC_INDOOR_FACTOR = 0,5`; 0,012 → 0,006 no padrão) e mantém 0,15 fora de casa.
- A névoa de distância do `screen.wgsl` já é multiplicada pela visibilidade de céu do frame (12 % no
  interior fechado, W66/W70) e não foi alterada.

## Testes (valores literais)

- `material::tests::w74_painel_fino_*`: painel 0,018×0,4×1,8 m, escala 1,2 → `u = 1,5`, `v = 1/3`
  na face +X; ponto na espessura (`y = 0,018`) não muda `u`.
- `material::tests::w74_prateleira_*`: prateleira 1,8×0,4×0,018 → face +Z com `u = x/1,2 = 1,5`.
- `material::tests::w74_uv_da_malha_*`: `uvSource = mesh` → `mapping.w = 1`; `world` → 0.
- `upload::tests::w74_extensoes_*`: extensões do AABB (`0,018`, `0,4`, `1,8`) com origem deslocada.
- `post_plan::tests::w74_bloom_*`: exterior limiar 1,2 / knee 0,6 / peso 0,1; interior limiar
  27,1529 / knee 13,57645 / peso 0,05; parede 20 com peso 0, céu 300 com peso 1 e realce quente
  32,808 na rampa.
- `volumetric::tests::w74_cobertura_*`: 0,012 indoor → 0,006; outdoor → 0,0018.
- `apps/web/src/plugins/sceneExport.*.test.ts`: as UVs de família chegam ao contrato e ao hash.

## Validação na GPU (coordenador)

Na cena de interior de dia, perto da janela: a parede ao lado não deve lavar, o céu/janela continua
estourado com halo sutil, e os feixes do W58 seguem visíveis (mais discretos). Na estante/armário:
veio contínuo no comprimento dos painéis, uma tábua a cada 1,2 m, sem listras atravessadas; blocos
com textura embutida continuam amostrando a UV autoral do glTF.

## Riscos

- O limiar do bloom depende do EV aplicado; no modo automático exterior usamos o EV do settings (0,
  salvo ajuste), conservador (menos bloom que o teto de auto-exposição).
- `extents` vem do AABB do mundo: painéis alinhados aos eixos são exatos; painéis a 45° caem na
  triplanar (já era o caminho para normais não ortogonais).
