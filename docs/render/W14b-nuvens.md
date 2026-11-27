# W14b — nuvens volumétricas (`render-atmosphere`)

**Data:** 2026-11-24 · **Ficha:** W14b · **Spec:** `SPEC-ATMOSFERA-V2.md` §2.5, §2.6, §4, §7
**Estado:** módulo isolado; **não ligado** ao frame graph. Ligação e janela de GPU: coordenador.

## Arquivos
- `crates/render/render-atmosphere/src/clouds.rs` — constantes (cada uma com `// spec:`/`// ficha`),
  `CloudsUniform` (224 B, espelho de `CloudsFrame`), `CloudsGpu` (`new`, `set_frame`, `encode`,
  `outputs`) e as views de saída.
- `crates/render/render-atmosphere/src/clouds_cpu.rs` — referência em CPU (mesma matemática):
  densidade §4.1–§4.2, marcha/iluminação §4.3, cirros §4.4, sombra §2.6, `RayResult`.
- `crates/render/render-atmosphere/src/shaders/clouds.wgsl` — compute `cs_clouds` e `cs_cloud_shadow`.
- `tests/clouds_naga.rs` — parse/validação por `wgpu::naga`, pontos de entrada, tamanho do uniform e
  literais do WGSL contra `clouds.rs` (roda no portão de CPU).
- `tests/clouds_gpu.rs` — GPU 4×4 contra a CPU (Δ relativo ≤ 35 %, transmissão/sombra ≤ 0,02),
  `#[ignore]`: só na janela de qualidade.

## Entradas (`CloudsUniform::new` → `set_frame`)
- `inv_view_proj`, `camera_pos` (m, Z-up), `screen`.
- `sun_dir` normalizada + `sun_light`/`sky_light` = irradiâncias no meio da laje;
  `CloudLighting::from_settings` usa `bruneton_cpu::direct_irradiance` (sol baixo escurece/avermelha)
  e `multiplo::irradiancia_indireta` (ambiente).
- `CloudsParams::from_settings(settings, time_seconds)` lê `Clouds` e `Wind` do contrato
  (`density`, `variety`, `cirrus`, `contrails`, `baseHeight`, `thickness`, `offsetX/Z`; o vento
  desloca o domínio de ruído). `offsetX/Z` são as duas direções **horizontais** (x, y) no mundo Z-up.
  **W28-N4:** o vento anda `20 · força · segundos` m (força 1 = 20 m/s) e entra no `offset` em
  metros (mapa de clima) e no domínio da forma em `vento ÷ (1,5·thickness)`; `seconds` é o tempo do
  projeto (`time_of_day × 3600`, desde 00:00 da data). A sombra usa o mesmo offset.
- `march = (passos, passos de luz, semente, 0)`; `with_seed` e `with_shadow_point` ajustam o resto.

## Saídas (`CloudsGpu::outputs`)
- `radiance` (`Rgba32Float`, `w×h`): RGB em **cd/m² linear**, alfa 1.
- `transmittance` (`Rgba32Float`, `w×h`): escalar repetido nos três canais, em [0, 1].
- `shadow` (`Rgba32Float`, `1×1`): sombra de nuvem no chão no ponto `shadow_point`, em [0, 1].
- Composição pelo consumidor: `L = céu_GPU · transmittance + radiance` (sem encode sRGB aqui).

## Modelo (resumo)
Densidade `0,12·mix(max(0,1−2·w.r),1,h)·pow(5·saturate((cov−0,6n)/(1−0,6n)),1−h)` com
`cov`/`perfil(h, w.r)` de §4.1–§4.2; marcha com jitter de 1 passo e *early out* em 0,001; luz
`T_nuvem(τ)·powder·fase(−0,2; 0,8; peso 0,7; μ por canal)·sol + 0,2·LUT_irr·perfil + 15e−8·tinta`;
cirros em duas camadas 2D; sombra `exp(−Σρ·ds)` ao longo do sol.

**W28-N3 (2026-11-25):** a densidade passou ao modelo Nubis — mapa de clima 2D (tipo, cobertura
e precipitação) com manchas de 1–3 km, perfil por tipo (estrato/cúmulo/cúmulo-nimbo), forma pelo
volume Perlin-Worley 128³ (ganho 1,25) e erosão pelo detalhe 32³ com curl; a base escura vem do
ganho de precipitação (o canal R do weather virou o tipo). Detalhes em `W28-N3-tipos.md`.

**W28-N5 (2026-11-25):** `atmosphere.clouds.auto = true` (aditivo; ausente = false) passa a modular
`density`/`variety`/`cirrus` pela hora, data e latitude em `climate::effective_clouds_for`; com o campo
desligado os valores manuais e o `settingsHash` continuam exatamente os de antes. A regra e os literais
estão em `W28-clima.md`.

**W61 (2026-11-27):** vento por camada — cúmulos na superfície, topo da laje a 1,5×
(`CLOUD_WIND_ALTOCUMULUS_SCALE`, cisalhamento na espessura limitado a meio domínio por
`CLOUD_WIND_SHEAR_MAX_DOMAIN`) e cirros a 2,5× girados +25° (`CLOUD_WIND_CIRRUS_SCALE`,
`CLOUD_WIND_CIRRUS_ROT_*`); o `CloudsUniform` ganhou `cloud_offset_top` e `cloud_offset_cirrus`
(extras aditivos, 240 B). O clima ganhou uma segunda escala de dezenas de km (hash em coordenadas
de mundo, `CLOUD_MACRO_*`) e o ciclo de vida `(x, y, t·taxa)` (`CLOUD_EVOLVE_LIFE_*`), ambos como
**deslocamento aditivo de média zero** da cobertura; a forma 128³ é amostrada com uma segunda
oitava (escala 0,47 e +37°, `CLOUD_SHAPE_OCTAVE_*`) usada como *domain warp*. Cache de direção,
sombra e prévia compartilham as funções; as nuvens vivas reprojetam pelo vento dos cúmulos.

**W61 rodada 2 (2026-11-27):** a primeira rodada cobriu o céu inteiro e criou um padrão de tecido.
Causas e correções: (a) a macro e o ciclo de vida **multiplicavam** a cobertura e saturavam o céu —
agora deslocam a cobertura bruta em ±0,06/±0,12, de média zero; (b) misturar a segunda oitava da
forma achatava o contraste (ratio positivo no céu todo) — agora ela só desloca o domínio (warp de
±0,08), preservando os floretes de couve-flor; (c) o cisalhamento vertical do vento usava o vento
**acumulado** do time-lapse (~260 km), descorrelacionando o clima ao longo da espessura e criando a
camada contínua — agora é limitado a meio domínio (~600 m). O ruído do clima é suave (≤0,02 por
100 m) e a cobertura do hemisfério ao meio-dia com densidade 0,4 fica em 22,9 % (15–30 %).

## Decisões em aberto (3 linhas)
1. Laje **horizontal local** em vez de casca esférica: o céu esférico é do `sky_gpu`; nuvens locais
   ficam coerentes com offsets de até ±20 km do contrato e com ray marching barato.
2. `weather`/`cirrus`/`cloudShape` são fBm procedural com sementes fixas (§8.1); nada de assets.
3. `contrails` é lido e **não desenhado** nesta frente (parâmetro desligado, §4.5).

## Testes de CPU (literais)
Densidade 0 ⇒ `transmittance = 1` e `radiance = 0`; perfil/densidade 0 fora de `[base, base+esp]`;
transmitância monótona com a densidade; sombra ∈ [0,1] e = 1 sem nuvem; 3 execuções com o mesmo
hash (FNV dos bits) e semente diferente muda; sol baixo (17,25 h) escurece e avermelha (razão R/B);
fase dual-lobe em μ=1 = `(2,519953; 0,238013; 0,113772)`; `sun_attenuation(1) =
(0,89865793; 0,72386994; 0,3992008)`; cirros 0 ⇒ τ 0.

## Riscos / janela
GPU ainda não executada (fila do portão); tolerância de 35 % absorve math rápida do driver. O custo
de 96×12 amostras por pixel precisa ser medido em GPU. Nenhum arquivo do grafo, `render-core`,
`render-service`, `render-raster`, `render-post` ou `scripts/` foi tocado.
