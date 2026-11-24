# W15c — IBL do céu (`render-atmosphere`)

**Data:** 2026-11-24 · **Ficha:** W15c · **Spec:** `SPEC-ATMOSFERA-V2` §6, `SPEC-MATERIAIS-PBR` §2.3
**Estado:** módulo isolado; **não ligado** ao frame graph. Ligação e janela de GPU: coordenador.

## Arquivos
- `crates/render/render-atmosphere/src/ibl.rs` — constantes (cada uma com `// spec:`/`// ficha`),
  `IblParams` (16 B, espelho de `IblParams` no WGSL), `IblGpu` (`new`, `set_settings`, `encode`) e as views.
- `crates/render/render-atmosphere/src/ibl_cpu.rs` — referência em CPU (mesma matemática): `SkyMap`
  (octaedro), pré-filtro GGX/cosseno por mip, `brdf_lut`, hash FNV e `IblSettings`.
- `crates/render/render-atmosphere/src/shaders/ibl.wgsl` — compute `cs_prefilter` e `cs_brdf_lut`.
- `tests/ibl_naga.rs` — parse/validação naga, pontos de entrada, `IblParams`, formatos de storage e
  literais do WGSL contra `ibl.rs` (portão de CPU).
- `tests/ibl_gpu.rs` — GPU contra a CPU (mips 0 e 6, LUT), `#[ignore]`: só na janela de qualidade.

## Entradas e saídas
- Entrada (`IblInputs::sky`): captura do céu `Rgba16Float` mip 0, na convenção octaédrica de
  `render_raster::octahedral` (mesma do `gbuffer.wgsl`). O chamador produz a captura (céu atual).
- Saídas de `IblGpu`: `prefiltered` (`Rgba16Float`, 128², 7 mips; mip 0 = espelho, mips 1–5 GGX,
  mip 6 = irradiância difusa) e `brdf_lut` (`Rgba16Float`, 64²; escala A no R, bias B no G, canais
  livres em 0 e 1). As duas saídas são `Rgba16Float` porque é o formato de meia precisão com
  `STORAGE_BINDING` garantido no wgpu básico (`Rg16Float` não tem storage — o device recusava a
  textura com "StorageBinding are not allowed on a texture of type Rg16Float", janela de GPU T2).
- Consumo no passe ambiente: `mip = round(sqrt(r)·5)`, `L = mapa(mip) · (F0·A + B)`.

## Modelo
Pré-filtro por importância de GGX (`alpha = r²`, `r = (mip/5)²`) com `V = N`, peso `NdotL`, média
ponderada; mip 6 é a média de amostras cosseno (irradiância/π). Amostragem Hammersley de baixa
discrepância com jitter de Cranley–Patterson por texel (`seed` fixa `0x48455354`), 128 amostras.
LUT de BRDF do split-sum com Smith height-correlated (mesmo `V` de `render_raster::brdf`) e
`G_vis = 4·NdotL·V·VdotH/NdotH`; eixo x = `NdotV²`, eixo y = rugosidade.

## Decisões em aberto (3 linhas)
1. O octaedro foi preferido ao cubo (já é a convenção do crate e cabe o hemisfério inteiro num mapa).
2. Saída em meia precisão (`Rgba16Float` nas duas): a radiância é linear/HDR e 16F poupa banda;
   o teste de GPU usa 5e-3. A LUT ganhou o alpha em 1 (e B em 0) só por causa do formato.
3. A LUT tem só A e B; o 3º canal do Enscape (Fresnel difuso − 0,5) fica para a ligação do ambiente.

## Testes de CPU (literais)
Céu uniforme `(3, 0,75; 0,25)` ⇒ todos os mips iguais (±1e-5); desligado ⇒ mip 0 igual à entrada
(±1e-6) e os demais reamostram a mesma função; céu de dois tons (1 e 4) ⇒ tudo em `[1, 4]`;
contraste mip 0 = 3,0 e mip 6 = 0,0, nunca sobe; `mip = sqrt(r)·5` (r = 0,04 ⇒ mip 1; 0,25 ⇒ 3;
1 ⇒ 5); LUT `(63,0) = (1; 0)`, `(63,32) = (0,913959; 0,000037)`, `(63,63) = 0,318871`,
`(0,63) = (0,744830; 0,027707)`, `A+B ≤ 1`; A cresce com NdotV e cai com a rugosidade; 3 execuções
com o mesmo hash (semente trocada muda); céu preto = 0 exato, NaN/negativo/`>1` não escapam do mip.

## Riscos / janela
GPU escrita e não executada (fila do portão); 16F e math rápida do driver absorvidas pela tolerância
da janela. Bordas do octaedro perdem 1 texel no bilinear (documentado). Nenhum arquivo do grafo,
`render-core`, `render-service`, `render-raster`, `render-post` ou `scripts/` foi tocado.
2026-11-24 (W18b): a LUT passou de `Rg16Float` para `Rgba16Float` (storage garantido no wgpu básico);
o teste de GPU lê 8 B por texel e os mesmos literais. O coordenador reexecuta na janela.
