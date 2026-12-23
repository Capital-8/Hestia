//! Nuvens volumétricas independentes do frame graph (W14b) com cache por direção (W25a).
//!
//! As nuvens são renderizadas num mapa equiretangular do hemisfério superior (`Rgba32Float`,
//! 1536×384) por blocos ao longo de vários quadros (~2 ms/quadro), e a composição amostra por
//! direção do pixel com filtro bilinear e contorno periódico no azimute. A textura anterior continua
//! valendo até a nova ficar pronta (duplo buffer); a chave de cache ([`crate::clouds_cache`]) só muda
//! com sol/nuvens/vento/qualidade. A sombra no chão é um mapa 2D de 256² sobre ±2 km em torno da
//! câmera (nunca um escalar único). A referência é [`crate::clouds_cpu`] (mesma matemática,
//! testada com literais).
//!
//! Saídas: `radiance` (RGB em cd/m² linear, alfa 1) e `transmittance` (o escalar repetido nos três
//! canais) no mapa do hemisfério; `shadow` (256², transmitância do sol no chão). Quem liga compõe
//! `céu · transmitância + radiância`.
//!
//! W28-N1: a criação também prepara as texturas de ruído `CloudNoise` — forma 128³, detalhe 32³ e
//! curl 128², periódicas. W41: os volumes vêm do cache em disco (`cloud_noise_cache`) ou de uma
//! thread, fora do caminho do primeiro quadro da prévia.
//!
//! W28-N3: a densidade passou ao modelo Nubis — mapa de clima 2D (cobertura, tipo e precipitação),
//! perfil vertical por tipo (estrato/cúmulo/cúmulo-nimbo), forma = remap da textura 128³ pela
//! cobertura e erosão das bordas pela textura 32³ distorcida pelo curl (grupo de bindings 2).
//!
//! W28-N4: o vento vira deslocamento em metros (`20 · força · segundos`, segundos desde 00:00 do
//! projeto) somado ao offset do weather e, em domínios da forma, ao ruído 3D. A ligação assa o vento
//! no cache por direção, reprojeta o mapa entre rebases (paralaxe) e mantém a sombra no mesmo offset.
//!
//! W61: vento por camada (cúmulos na superfície, topo da laje a 1,5× e cirros a 2,5× com a direção
//! girada +25°), clima com uma segunda escala de dezenas de km (ruído por hash em coordenadas de
//! mundo, deslocamento aditivo de média zero na cobertura) e forma 128³ com uma segunda oitava
//! (escala/rotação diferentes) usada como *domain warp*, além do ciclo de vida da cobertura
//! (nascimento e dissipação no tempo). Cache de direção, sombra e prévia usam as mesmas funções; as
//! nuvens vivas reprojetam pelo vento dos cúmulos (camada dominante).
//!
//! Desvios declarados: laje **horizontal local** (mundo Z-up); `weather`/`cirrus` são ruído fBm
//! **procedural com semente fixa** (§8.1); `contrails` (§4.5) fica como parâmetro desligado; a
//! translação da câmera é ignorada no cache de direção (o Sol/vento não mudam); a fórmula de §4.1
//! troca o afinamento `mix(max(0,1−2·w.r),1,h)` por um **ganho de precipitação** na base (o canal
//! R do weather virou o tipo; a escuridão da base vem do canal de precipitação, como no Nubis).

use std::num::NonZeroU64;

use bytemuck::{Pod, Zeroable};

use crate::cloud_noise::CloudNoise;
use crate::cloud_noise_cpu::CloudNoiseFields;
use crate::clouds_cache::{
    blocks, cache_is_current, cache_key, merge_row_blocks, CloudCacheFeatures, CloudCacheKey, CLOUD_CACHE_ACCUM_SAMPLES, CLOUD_CACHE_BLOCK, CLOUD_CACHE_BLOCKS_PER_FRAME,
    CLOUD_CACHE_HEIGHT, CLOUD_CACHE_WIDTH, CLOUD_MAX_UNIFORMS_PER_FRAME, CLOUD_SHADOW_BLOCK, CLOUD_SHADOW_BLOCKS_PER_FRAME, CLOUD_SHADOW_SIZE, CLOUD_UNIFORM_STRIDE,
};
use crate::clouds_cpu::{CloudLighting, CloudsParams};

/// Shader das nuvens (pontos de entrada `cs_clouds` e `cs_cloud_shadow`).
///
/// W28-N3: o WGSL de amostragem do ruído (`cloud_noise.wgsl`, grupo 2) é concatenado antes do
/// corpo das nuvens — o `wgsl` não tem `include` e o naga precisa ver um módulo só.
pub const CLOUDS_WGSL: &str = concat!(
    include_str!("shaders/cloud_noise.wgsl"),
    "\n",
    include_str!("shaders/clouds.wgsl"),
    "\n",
    include_str!("shaders/clouds_layers.wgsl")
);
/// Formato das texturas do cache e do mapa de sombra (`Rgba32Float`, sem canal de pixel no protocolo).
pub const CLOUD_CACHE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba32Float;

/// Extensão do mapa 2D da sombra no chão: ±2 km em torno da câmera (constante única no raster, para
/// o `screen.wgsl` e o compute lerem o mesmo valor).
pub use render_raster::params::CLOUD_SHADOW_EXTENT_M;

/// Altitude da lâmina de cirros do céu em camadas (km); espelho de `LY_CIRRUS_H_M` em `clouds_layers.wgsl`.
// fonte: calibração visual 0.2.9 — cirros típicos de latitudes médias (9–10 km).
pub const LAYERS_CIRRUS_ALTITUDE_KM: f32 = 9.5;

// ---------------------------------------------------------------------------------------------
// Distância, horizonte e cache — ficha W25a
// ---------------------------------------------------------------------------------------------

// spec: SPEC-ATMOSFERA-V2 §4.3 + W31 — alcance de 30 km traz bancos distantes para o horizonte.
pub const CLOUD_MAX_DISTANCE_M: f32 = 30_000.0;
// spec: SPEC-ATMOSFERA-V2 §2.5 — fade do horizonte: sin(3°) = 0,052335956.
pub const CLOUD_HORIZON_FADE_SIN: f32 = 0.052_335_956;
// fonte: calibração visual W31 (2026-11-25) — perspectiva aérea das nuvens distantes (m⁻¹):
// dissolve nuvens a 15–30 km suavemente sem tingir de azul os bancos médios.
pub const CLOUD_AERIAL_EXTINCTION: f32 = 0.000_018;

// ---------------------------------------------------------------------------------------------
// Densidade e perfil vertical — SPEC-ATMOSFERA-V2 §4.1/§4.2
// ---------------------------------------------------------------------------------------------

// spec: SPEC-ATMOSFERA-V2 §4.1 + calibração W31 (2026-11-25) — densidade base calibrada (0,105 m⁻¹)
// para manter miolo volumoso com degradação longa e suave nas bordas desfiadas.
pub const CLOUD_DENSITY_BASE: f32 = 0.105;
// spec: SPEC-ATMOSFERA-V2 §4.1 — escala do weather: 0,7·xz/10 000 m (1 texel ≈ 27,9 m).
pub const CLOUD_WEATHER_SCALE: f32 = 0.000_07;
// spec: SPEC-ATMOSFERA-V2 §4.1 — domínio do ruído 3D: mundo/(1,5·thickness).
pub const CLOUD_NOISE_DOMAIN: f32 = 1.5;
// spec: SPEC-ATMOSFERA-V2 §4.1 + calibração W31 (2026-11-25) — limiar do ruído na cobertura (0,62)
// para quebrar saias externas em fiapos mantendo boa definição de detalhe.
pub const CLOUD_COVERAGE_NOISE: f32 = 0.62;
// spec: SPEC-ATMOSFERA-V2 §4.1 — cobertura mínima para amostrar (0,01).
pub const CLOUD_COVERAGE_MIN: f32 = 0.01;
// spec: SPEC-ATMOSFERA-V2 §4.1 + calibração W31 (2026-11-25) — fator 3,3 do remap da cobertura.
pub const CLOUD_COVERAGE_GAIN: f32 = 3.3;
// fonte: calibração visual W31 (2026-11-25) — expoente convexo da borda (`pow(eroded, 1,28)`):
// cria degradê longo e ralo nas extremidades sem apagar os fiapos finos.
pub const CLOUD_EDGE_POWER: f32 = 1.28;
// spec: SPEC-ATMOSFERA-V2 §4.1 — denominador 1,000001 do remap da cobertura.
pub const CLOUD_COVERAGE_EPSILON: f32 = 1.000_001;
// spec: SPEC-ATMOSFERA-V2 §4.1 + calibração W31 (2026-11-25) — o limiar sobe 0,35·h com a altura,
// permitindo que os topos dos cúmulos cresçam até o platô do perfil vertical.
pub const CLOUD_COVERAGE_HEIGHT: f32 = 0.35;
// fonte: calibração visual W31 (2026-11-26) — fator de escala de `density` no limiar do fBm
// (`1 - 1,62·density`): centra cobertura em ~20,5 % (faixa 18..24 %) com a evolução temporal ativa.
pub const CLOUD_DENSITY_SCALE: f32 = 1.62;

// ---------------------------------------------------------------------------------------------
// Mapa de clima e tipos — W28-N3 (modelo Nubis, `SPEC-ATMOSFERA-V2 §4.1`–§4.2)
// ---------------------------------------------------------------------------------------------

// fonte: calibração visual W31 (2026-11-25) — 18,5 células por domínio do weather para espalhar
// bancos e aglomerados por todo o céu sem amontoar blocos rígidos.
pub const CLOUD_WEATHER_FREQ: f32 = 18.5;
// fonte: ficha W28-N3 + calibração visual W31 — 3 oitavas no fBm do weather mantêm σ ≈ 0,18 e
// transições suaves (< 0,1 em 25 m).
pub const CLOUD_WEATHER_OCTAVES: u32 = 3;
// fonte: ficha W28-N3 + calibração visual W31 (2026-11-25) — contraste suave 1,70 alonga a transição
// entre nuvem e céu limpo (bordas ralas e espalhadas em vez de blocos densos).
pub const CLOUD_WEATHER_CONTRAST: f32 = 1.70;
// fonte: ficha W28-N3 — o tipo local desloca a mistura global de `variety` em ±0,3 (o canal de tipo
// do weather em [0,1] vira uma vizinhança de ±0,15 × 2 em torno de 0,5).
pub const CLOUD_TYPE_DRIFT: f32 = 0.6;
// fonte: medição em CPU de 2026-11-25 — a média do canal R do volume de forma 128³ é 0,396; o
// ganho 1,25 normaliza a forma para ~0,5 sem saturar o miolo em 1,0.
pub const CLOUD_SHAPE_GAIN: f32 = 1.25;
// fonte: calibração visual W31 (2026-11-25) — erosão dos canais Worley G/B/A da forma 128³ sobre R:
// quebra massas extensas em floretes e partes ralas.
pub const CLOUD_SHAPE_WORLEY_EROSION: f32 = 0.30;
// fonte: ficha W28-N3 + calibração visual W31 (2026-11-25) — detalhe 32³ repete 11,2× por domínio.
pub const CLOUD_DETAIL_SCALE: f32 = 11.2;
// fonte: ficha W28-N3 — pesos do fBm dos canais Worley do detalhe (8/4/2 células); somam 1,0.
pub const CLOUD_DETAIL_WEIGHTS: [f32; 3] = [0.625, 0.25, 0.125];
// fonte: ficha W28-N3 + calibração visual W31 (2026-11-25) — o curl 2D repete 3,8× por domínio.
pub const CLOUD_CURL_SCALE: f32 = 3.8;
// fonte: calibração visual W31 (2026-11-25) — amplitude do curl 0,120 desfia bordas em filamentos.
pub const CLOUD_CURL_STRENGTH: f32 = 0.120;
// fonte: calibração visual W31 (2026-11-25) — erosão base (0,22) / topo (0,64) com borda linear (1−r):
// degrada suavemente a densidade na borda para desfiar sem morder o miolo.
pub const CLOUD_EROSION_BASE: f32 = 0.22;
pub const CLOUD_EROSION_TOP: f32 = 0.64;
// fonte: ficha W28-N3 — a precipitação do mapa de clima adensa a base em até 60 % (base escura do
// cúmulo-nimbo), sumindo no topo por (1−h).
pub const CLOUD_PRECIP_GAIN: f32 = 0.6;

// ---------------------------------------------------------------------------------------------
// Iluminação — SPEC-ATMOSFERA-V2 §2.5/§4.3
// ---------------------------------------------------------------------------------------------

// spec: SPEC-ATMOSFERA-V2 §2.5 — Beer–Lambert da nuvem, neutro: exp(−τ) (gotas extinguem igual nos três canais).
// fonte: conferência em GPU de 2026-11-25 — os coeficientes por canal da spec (0,8/0,1/0,002) deixavam nuvem fina
// rosada e nuvem espessa azul-petróleo; a extinção efetiva de 0,1 virava um "múltiplo embutido". Agora a extinção é
// a física e o espalhamento múltiplo vem das oitavas (abaixo).
pub const CLOUD_SUN_ATTENUATION: [f32; 3] = [1.0, 1.0, 1.0];
// fonte: conferência em GPU de 2026-11-25 — os coeficientes por canal da spec (0,8/0,1/0,002 e ganho 2/0,8/0,4) deixavam
// nuvem fina rosada e nuvem espessa azul-petróleo (o azul atravessava); o espalhamento em gotas é neutro: um valor só.
pub const CLOUD_SUN_GAIN: [f32; 3] = [1.0, 1.0, 1.0];
// spec: SPEC-ATMOSFERA-V2 §2.5 — powder: exp(−80·dC).
pub const CLOUD_POWDER_DENSITY: f32 = 80.0;
// fonte: Schneider/Nubis (SIGGRAPH 2015) — força do powder (escurecimento da borda fina iluminada de frente).
pub const CLOUD_POWDER_STRENGTH: f32 = 0.5;
// fonte: Schneider/Nubis (SIGGRAPH 2015) — piso do powder: a borda fina escurece, nunca apaga.
pub const CLOUD_POWDER_FLOOR: f32 = 0.5;
// spec: SPEC-ATMOSFERA-V2 §2.2 — fase HG dual-lobe com g = −0,2 (lobe traseiro).
pub const CLOUD_PHASE_G_BACK: f32 = -0.2;
// spec: SPEC-ATMOSFERA-V2 §2.2 — fase HG dual-lobe com g = 0,8 (lobe frontal).
pub const CLOUD_PHASE_G_FORWARD: f32 = 0.8;
// spec: SPEC-ATMOSFERA-V2 §2.2 — peso 0,7 do lobe frontal.
pub const CLOUD_PHASE_WEIGHT: f32 = 0.7;
// fonte: conferência em GPU de 2026-11-25 — os coeficientes por canal da spec (0,8/0,1/0,002 e ganho 2/0,8/0,4) deixavam
// nuvem fina rosada e nuvem espessa azul-petróleo (o azul atravessava); o espalhamento em gotas é neutro: um valor só.
pub const CLOUD_PHASE_CHANNEL: [f32; 3] = [1.0, 1.0, 1.0];
// fonte: Wrenninge (SIGGRAPH 2013/2015) — oitavas de espalhamento múltiplo somadas (Nubis/Hillaire).
pub const CLOUD_MS_OCTAVES: u32 = 4;
// fonte: Wrenninge (SIGGRAPH 2013/2015) — a^i: atenuação da extinção por oitava.
pub const CLOUD_MS_EXTINCTION: f32 = 0.5;
// fonte: Wrenninge (SIGGRAPH 2013/2015) — b^i: atenuação do espalhamento por oitava.
pub const CLOUD_MS_SCATTERING: f32 = 0.5;
// fonte: Wrenninge (SIGGRAPH 2013/2015) — c^i: atenuação da excentricidade da fase por oitava.
pub const CLOUD_MS_ECCENTRICITY: f32 = 0.5;
// spec: SPEC-ATMOSFERA-V2 §2.5 + calibração W31 — ambiente = 0,23·LUT_irr (equilíbrio p10/brancura).
pub const CLOUD_AMBIENT: f32 = 0.23;
// spec: SPEC-ATMOSFERA-V2 §2.5 — perfil do ambiente: 0,8 + 1,5·max(0, h−0,1).
pub const CLOUD_AMBIENT_BASE: f32 = 0.8;
pub const CLOUD_AMBIENT_GAIN: f32 = 1.5;
pub const CLOUD_AMBIENT_BIAS: f32 = 0.1;
// spec: SPEC-ATMOSFERA-V2 §2.5 + calibração W31 — passo inicial da marcha de luz exponencial (8,5 m).
pub const CLOUD_LIGHT_STEP_M: f32 = 8.5;
// fonte: calibração visual W31 (2026-11-25) — fator geométrico da marcha de luz (1,50× por passo).
pub const CLOUD_LIGHT_STEP_GROWTH: f32 = 1.50;
// fonte: calibração visual W31 (2026-11-25) — teto de passos na marcha de luz exponencial (8 cobre ~1 km).
pub const CLOUD_LIGHT_MAX_STEPS: u32 = 8;
// spec: SPEC-ATMOSFERA-V2 §2.5 — passos da marcha de luz no preset `high` (12).
pub const CLOUD_LIGHT_STEPS: u32 = 12;
// fonte: W28-N2b (2026-11-25) — acima desta altura relativa o τ do sol também é limitado pela coluna
// vertical até o topo: no rasante a laje plana escurecia o topo inteiro (τ ≈ 3,3 no topo e dezenas
// no miolo); a face superior convexa da nuvem deixa a luz sair. Abaixo da metade a coluna vertical
// é longa e o limite não age.
pub const CLOUD_LIGHT_VERTICAL_FROM_H: f32 = 0.5;
// fonte: W28-N2b (2026-11-25) — a correção de rasante só entra com o sol abaixo de 30° (`sun.z < 0.5`)
// e é plena a ~17° (`sin`); acima disso o modelo de camada horizontal calibrado (fluxo no plano e
// marcha de luz na diagonal) vale e o meio-dia fica intacto. Gate do τ vertical e do fluxo do sol.
pub const CLOUD_LOW_SUN_MAX_SIN: f32 = 0.5;
pub const CLOUD_LOW_SUN_FULL_SIN: f32 = 0.3;
// spec: SPEC-ATMOSFERA-V2 §8.4 — passos da marcha de nuvem no preset `high` (96).
pub const CLOUD_MARCH_STEPS: u32 = 96;
// spec: SPEC-ATMOSFERA-V2 §2.5 — early out da transmitância (0,001).
pub const CLOUD_TRANSMITTANCE_EARLY: f32 = 0.001;

// ---------------------------------------------------------------------------------------------
// Sombra de nuvem — SPEC-ATMOSFERA-V2 §2.6
// ---------------------------------------------------------------------------------------------

// spec: SPEC-ATMOSFERA-V2 §2.6 — passos da integração da sombra de nuvem (100).
pub const CLOUD_SHADOW_STEPS: u32 = 100;
// spec: SPEC-ATMOSFERA-V2 §2.6/§7.2 — força da sombra (`cloud_shadow_strength`, default 1).
pub const CLOUD_SHADOW_STRENGTH: f32 = 1.0;

// ---------------------------------------------------------------------------------------------
// Cirros — SPEC-ATMOSFERA-V2 §4.4
// ---------------------------------------------------------------------------------------------

// spec: SPEC-ATMOSFERA-V2 §4.4 + calibração W31 (2026-11-25) — cirros translúcidos e estriados
// em vez de manchas opacas no zênite.
pub const CIRRUS_GAIN_LOW: f32 = 0.12;
pub const CIRRUS_GAIN_HIGH: f32 = 0.07;
// spec: SPEC-ATMOSFERA-V2 §4.4 + calibração W31 — limiares localizados para preservar zênite azul profundo.
pub const CIRRUS_THRESHOLD_LOW: f32 = 0.36;
pub const CIRRUS_THRESHOLD_HIGH: f32 = 0.46;
// spec: SPEC-ATMOSFERA-V2 §4.4 — τ fixo da iluminação dos cirros (0,002).
pub const CIRRUS_LIGHT_TAU: f32 = 0.002;
// spec: SPEC-ATMOSFERA-V2 §4.4 + calibração W31 — extinção suave dos cirros (1,0) para manter zênite profundo.
pub const CIRRUS_EXTINCTION: f32 = 1.0;
// spec: SPEC-ATMOSFERA-V2 §4.4 — 0,8·dir/(|dir.z| + 0,02) e 3e−4 do offset.
pub const CIRRUS_UV_SCALE: f32 = 0.8;
pub const CIRRUS_HORIZON_EPS: f32 = 0.02;
pub const CIRRUS_OFFSET_SCALE: f32 = 0.000_3;
// spec: SPEC-ATMOSFERA-V2 §4.4 — ruído das camadas: 0,03/0,02 · (uv + 0,03/0,005 · offset).
pub const CIRRUS_NOISE_LOW: f32 = 0.03;
pub const CIRRUS_NOISE_HIGH: f32 = 0.02;
pub const CIRRUS_NOISE_OFFSET_LOW: f32 = 0.03;
pub const CIRRUS_NOISE_OFFSET_HIGH: f32 = 0.005;
// spec: SPEC-ATMOSFERA-V2 §4.4 — textura dos cirros amostrada em 0,5·uv (R) e 0,4·uv (G).
pub const CIRRUS_TEX_LOW: f32 = 0.5;
pub const CIRRUS_TEX_HIGH: f32 = 0.4;

// ---------------------------------------------------------------------------------------------
// Surrogates procedurais dos assets (decisões da W14b; `SPEC §8.1`)
// ---------------------------------------------------------------------------------------------

// ficha W14b §4.1/§4.4 — contraste do surrogate procedural dos cirros.
pub const CLOUD_NOISE_CONTRAST: f32 = 2.5;
// ficha W14b §4.4 + W31 — frequência, 4 oitavas e estiramento estriado dos cirros.
pub const CIRRUS_NOISE_FREQ: f32 = 128.0;
pub const CIRRUS_OCTAVES: u32 = 4;
// ficha W14b §4.4 + W31 — frequência fina das estrias dos cirros (16×).
pub const CIRRUS_TEX_FREQ: f32 = 16.0;
// fonte: calibração visual W31 (2026-11-25) — distorção anisotrópica e rotação ~25° dos cirros
// para gerar filamentos finos ao vento em vez de manchas circulares.
pub const CIRRUS_WARP_FREQ: f32 = 3.0;
pub const CIRRUS_WARP_STRENGTH: f32 = 0.18;
pub const CIRRUS_STRETCH: f32 = 5.5;
pub const CIRRUS_NOISE_STRETCH: f32 = 2.5;
pub const CIRRUS_ROT_COS: f32 = 0.906_307_8;
pub const CIRRUS_ROT_SIN: f32 = 0.422_618_3;
// ficha W14b §8.1 — sementes fixas do ruído (determinismo; nada de tempo/aleatoriedade).
pub const CLOUD_SEED_WEATHER_R: u32 = 1337;
pub const CLOUD_SEED_WEATHER_G: u32 = 7331;
pub const CLOUD_SEED_WEATHER_B: u32 = 31337;
pub const CLOUD_SEED_CIRRUS: u32 = 4242;
pub const CLOUD_SEED_CIRRUS_TEX: u32 = 5150;
// ficha W14b §4.1 — vento: 0..1 do contrato mapeia 0..20 m/s de velocidade do campo (W28-N4: o
// deslocamento é `20 · força · segundos` metros, com `segundos` desde 00:00 do projeto).
pub const CLOUD_WIND_SPEED_MAX: f32 = 20.0;
// fonte: ficha W31 (2026-11-26) — evolução contínua de forma com o relógio (gás/fumaça determinístico).
pub const CLOUD_EVOLVE_SHAPE_Z_RATE: f32 = 0.000_25;
// fonte: ficha W31 (2026-11-26) — evolução temporal do detalhe 32³ e curl 128².
pub const CLOUD_EVOLVE_DETAIL_RATE: f32 = 0.000_65;
// fonte: ficha W31 (2026-11-26) — evolução temporal da onda secundária de cobertura no weather.
pub const CLOUD_EVOLVE_WEATHER_RATE: f32 = 0.000_55;
// fonte: ficha W31 (2026-11-26) — peso da onda secundária de cobertura no mapa de clima.
pub const CLOUD_EVOLVE_WEATHER_MIX: f32 = 0.24;

// ---------------------------------------------------------------------------------------------
// W61 — vento por camada, clima macro e evolução (2026-11-27)
// ---------------------------------------------------------------------------------------------

// fonte: ficha W61 (2026-11-27) — altocúmulos e o topo da laje andam 1,5× o vento de superfície.
pub const CLOUD_WIND_ALTOCUMULUS_SCALE: f32 = 1.5;
// fonte: ficha W61 (2026-11-27) — cirros andam 2,5× o vento de superfície.
pub const CLOUD_WIND_CIRRUS_SCALE: f32 = 2.5;
// fonte: calibração W61 (rodada 2, 2026-11-27) — cisalhamento vertical máximo dentro da laje (em
// domínios): meio tile (~600 m na espessura padrão). Sem o limite, o vento acumulado do time-lapse
// (~260 km) descorrelacionava o clima ao longo da espessura e o céu virava uma camada contínua.
pub const CLOUD_WIND_SHEAR_MAX_DOMAIN: f32 = 0.5;
// fonte: ficha W61 (2026-11-27) — a direção dos cirros é girada +25° em relação ao vento de superfície.
pub const CLOUD_WIND_CIRRUS_ROT_DEG: f32 = 25.0;
// fonte: tabela trigonométrica — cos 25° = 0,90630779 e sin 25° = 0,42261826.
pub const CLOUD_WIND_CIRRUS_ROT_COS: f32 = 0.906_307_8;
pub const CLOUD_WIND_CIRRUS_ROT_SIN: f32 = 0.422_618_3;

// fonte: ficha W61 (2026-11-27) — segunda escala do clima: célula a cada 45 km (1/45 000 m) com uma
// oitava de ~20 km; o mapa de 18,5 células não se repete no alcance visível de 30 km.
pub const CLOUD_MACRO_SCALE: f32 = 0.000_022_222_2;
// fonte: ficha W61 — a segunda oitava do clima é 2,2× mais frequente (~20 km) e entra com peso 0,35.
pub const CLOUD_MACRO_SECOND_SCALE: f32 = 2.2;
pub const CLOUD_MACRO_SECOND_WEIGHT: f32 = 0.35;
// fonte: W61 — deslocamento fixo da segunda oitava para ela não coincidir com a primeira.
pub const CLOUD_MACRO_SHIFT_X: f32 = 11.3;
pub const CLOUD_MACRO_SHIFT_Y: f32 = -7.7;
// fonte: calibração W61 (rodada 2, 2026-11-27) — a macro escala desloca a cobertura em ±0,06
// (média zero): modula em torno da cobertura do usuário sem saturar o céu.
pub const CLOUD_MACRO_GAIN: f32 = 0.06;
// fonte: ficha W61 — semente fixa do ruído macro (determinismo).
pub const CLOUD_SEED_MACRO: u32 = 90210;

// fonte: ficha W61 (2026-11-27) — nascimento/dissipação: a cobertura local desloca ±0,12 (média
// zero) em células de ~4 km ao longo do tempo simulado (`t · 0,00042`).
pub const CLOUD_EVOLVE_LIFE_SCALE: f32 = 0.000_25;
pub const CLOUD_EVOLVE_LIFE_RATE: f32 = 0.000_42;
pub const CLOUD_EVOLVE_LIFE_GAIN: f32 = 0.12;
pub const CLOUD_EVOLVE_LIFE_Y_DRIFT: f32 = 0.61;
// fonte: ficha W61 — semente fixa do ciclo de vida (determinismo).
pub const CLOUD_SEED_LIFE: u32 = 60613;

// fonte: ficha W61 (rodada 2) — segunda oitava da forma 128³ em escala 0,47, girada 37° e deslocada
// 0,31 no eixo Z; ela **desloca** o domínio (domain warp de ±0,08) em vez de ser misturada ao valor
// (misturar achatava o contraste da forma e cobria o céu).
pub const CLOUD_SHAPE_OCTAVE_SCALE: f32 = 0.47;
// fonte: tabela trigonométrica — cos 37° = 0,79863551 e sin 37° = 0,60181502.
pub const CLOUD_SHAPE_OCTAVE_ROT_COS: f32 = 0.798_635_5;
pub const CLOUD_SHAPE_OCTAVE_ROT_SIN: f32 = 0.601_815;
pub const CLOUD_SHAPE_OCTAVE_WARP: f32 = 0.16;
pub const CLOUD_SHAPE_OCTAVE_Z: f32 = 0.31;

// Variedade de regimes e nuvens finas/esfumaçadas (determinístico, escala grande sem repetição).
pub const CLOUD_SEED_REGIME: u32 = 0x7b93_1d2f;
pub const CLOUD_SEED_WISP: u32 = 0x4c2a_8e51;
pub const CLOUD_REGIME_SCALE: f32 = 1.0 / 4_500.0;
pub const CLOUD_REGIME_WARP_SCALE: f32 = 1.0 / 9_500.0;
pub const CLOUD_REGIME_WARP_M: f32 = 1_500.0;
pub const CLOUD_FRAY_SCALE: f32 = 1.0 / 2_400.0;
pub const CLOUD_WISP_SPREAD_SMOKY: f32 = 0.26;
pub const CLOUD_WISP_SPREAD_STRATO: f32 = 0.10;
pub const CLOUD_WISP_SIGMA_LACY: f32 = 0.24;
pub const CLOUD_WISP_SIGMA_STRATO: f32 = 0.085;
pub const CLOUD_WISP_SIGMA_SMOKY: f32 = 0.016;
pub const CLOUD_WISP_EROSION_EXTRA: f32 = 0.28;
pub const CLOUD_WISP_CURL_EXTRA: f32 = 0.72;
pub const CLOUD_WISP_LOW_RHO_LIGHT_CUTOFF: f32 = 0.018;
pub const CLOUD_WISP_LOW_RHO_LIGHT_STEPS: u32 = 5;

/// Uniforme de um bloco (240 B), espelho de `CloudsFrame` em `clouds.wgsl`.
///
/// `march` guarda `(passos, passos de luz, semente, 0)`, `block` o bloco
/// `(origem_x, origem_y, largura, altura)`, `cache` `(largura_do_cache, altura, distância_máxima,
/// sin 3°)` e `shadow` `(centro_x, centro_y, extensão_m, lado_em_texels)` do mapa de sombra.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct CloudsUniform {
    /// Origem do raio da marcha (mundo Z-up; o cache é só de direção, então fica na origem).
    pub camera_pos: [f32; 4],
    /// Direção do sol normalizada (mundo, Z-up); `w` = 0.
    pub sun_dir: [f32; 4],
    /// Irradiância solar que chega às nuvens (RGB): perpendicular ao feixe com o sol baixo e de
    /// plano horizontal acima de 30°; `w` = 0.
    pub sun_light: [f32; 4],
    /// Irradiância difusa do céu na **base** da laje (RGB); `w` = 0.
    pub sky_light: [f32; 4],
    /// Irradiância difusa do céu no **topo** da laje (RGB); `w` = 0.
    pub sky_light_top: [f32; 4],
    /// Irradiância refletida pelo chão (albedo × sol direto + céu no solo, RGB); `w` = 0.
    pub ground_light: [f32; 4],
    /// `(base_m, espessura_m, densidade, variedade)`.
    pub cloud: [f32; 4],
    /// `(offset_x, offset_z, vento_x, vento_z)` — os dois primeiros em m (weather) e os dois
    /// últimos em domínios da forma (`vento_m ÷ (1,5·espessura)`).
    pub cloud_offset: [f32; 4],
    /// `(cirros, evolucao_s, 0, 0)` — `contrails` não é desenhado nesta frente.
    pub cirrus: [f32; 4],
    /// `(passos, passos de luz, semente, 0)`.
    pub march: [u32; 4],
    /// `(origem_x, origem_y, largura, altura)` do bloco que este dispatch cobre.
    pub block: [u32; 4],
    /// `(largura, altura, distância_máxima_m, sin 3°)` do cache.
    pub cache: [f32; 4],
    /// `(centro_x, centro_y, extensão_m, lado_em_texels)` do mapa de sombra.
    pub shadow: [f32; 4],
    /// W61: `(extra_x_m, extra_y_m, extra_x_domínio, extra_y_domínio)` do **topo** da laje
    /// (altocúmulos, 1,5× o vento de superfície), somado ao `cloud_offset` conforme a altura `h`.
    pub cloud_offset_top: [f32; 4],
    /// W61: `(extra_x_m, extra_y_m, wispiness, 0)` dos **cirros** (2,5× o vento de superfície e direção
    /// girada +25°), somado ao `cloud_offset` do mapa de clima deles; `.z` carrega a mistura
    /// efetiva de regimes/nuvens finas em `[0, 1]` (`0` = céu legado bit a bit).
    pub cloud_offset_cirrus: [f32; 4],
}

impl CloudsUniform {
    /// Monta o uniforme a partir dos parâmetros de nuvem e da iluminação.
    ///
    /// O cache é só de direção: a origem do raio fica em `(0, 0, 0)` e a translação da câmera é
    /// ignorada. Use os `with_*` para escolher bloco, tamanho do cache, passos e mapa de sombra.
    #[must_use]
    pub fn new(params: &CloudsParams, lighting: &CloudLighting) -> Self {
        let sun = crate::clouds_cpu::normalize3(lighting.sun_direction);
        // W61: o vento de superfície (m) é reconstruído do domínio (`wind_offset` já é
        // vento ÷ (1,5·espessura)); as camadas de cima são deslocamentos **extras** aditivos.
        let domain = (params.thickness * CLOUD_NOISE_DOMAIN).max(1.0);
        let wind_m = [params.wind_offset[0] * domain, params.wind_offset[1] * domain];
        let top_m = crate::clouds_cpu::top_layer_wind_m(wind_m);
        let cirrus_m = crate::clouds_cpu::cirrus_layer_wind_m(wind_m);
        // O extra do topo entra limitado a meio domínio: o vento acumulado do time-lapse é de
        // centenas de km e, sem o limite, cisalharia o clima ao longo da espessura (céu contínuo).
        let cap_m = domain * CLOUD_WIND_SHEAR_MAX_DOMAIN;
        let top_extra = [(top_m[0] - wind_m[0]).clamp(-cap_m, cap_m), (top_m[1] - wind_m[1]).clamp(-cap_m, cap_m)];
        let cirrus_extra = [cirrus_m[0] - wind_m[0], cirrus_m[1] - wind_m[1]];
        // 0.2.9: céu em camadas — modo, altocúmulos e razão do sol na altitude dos cirros (os `w` livres).
        let layered = params.layers.enabled;
        let high_ratio = if layered {
            let mid_km = f64::from((params.base_height + 0.5 * params.thickness).max(0.0)) / 1000.0;
            let mu_s = f64::from(sun[2]);
            let high = crate::bruneton_cpu::direct_illuminance(f64::from(LAYERS_CIRRUS_ALTITUDE_KM), mu_s);
            let low = crate::bruneton_cpu::direct_illuminance(mid_km, mu_s);
            [0, 1, 2].map(|c| if low[c] > 1e-9 { (high[c] / low[c]).clamp(1.0, 6.0) as f32 } else { 1.0 })
        } else {
            [0.0; 3]
        };
        Self {
            camera_pos: [0.0, 0.0, 0.0, 1.0],
            sun_dir: [sun[0], sun[1], sun[2], 0.0],
            sun_light: [
                lighting.sun_irradiance[0],
                lighting.sun_irradiance[1],
                lighting.sun_irradiance[2],
                high_ratio[0],
            ],
            sky_light: [
                lighting.sky_irradiance[0],
                lighting.sky_irradiance[1],
                lighting.sky_irradiance[2],
                high_ratio[1],
            ],
            sky_light_top: [
                lighting.sky_irradiance_top[0],
                lighting.sky_irradiance_top[1],
                lighting.sky_irradiance_top[2],
                high_ratio[2],
            ],
            ground_light: [lighting.ground_irradiance[0], lighting.ground_irradiance[1], lighting.ground_irradiance[2], 0.0],
            cloud: [params.base_height, params.thickness, params.density, params.variety],
            cloud_offset: [params.offset[0], params.offset[1], params.wind_offset[0], params.wind_offset[1]],
            cirrus: [params.cirrus, params.evolution, if layered { 1.0 } else { 0.0 }, params.layers.altocumulus],
            march: [CLOUD_MARCH_STEPS, CLOUD_LIGHT_STEPS, 0, 0],
            block: [0, 0, CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT],
            cache: [
                CLOUD_CACHE_WIDTH as f32,
                CLOUD_CACHE_HEIGHT as f32,
                CLOUD_MAX_DISTANCE_M,
                CLOUD_HORIZON_FADE_SIN,
            ],
            shadow: [0.0, 0.0, CLOUD_SHADOW_EXTENT_M, CLOUD_SHADOW_SIZE as f32],
            cloud_offset_top: [top_extra[0], top_extra[1], top_extra[0] / domain, top_extra[1] / domain],
            cloud_offset_cirrus: [
                cirrus_extra[0],
                cirrus_extra[1],
                render_core::settings::effective_wispiness_value(params.variety, None),
                0.0,
            ],
        }
    }

    /// Define a intensidade efetiva do campo multi-regime e nuvens finas/esfumaçadas em `[0, 1]`.
    #[must_use]
    pub const fn with_wispiness(mut self, wispiness: f32) -> Self {
        let w = if wispiness < 0.0 {
            0.0
        } else if wispiness > 1.0 {
            1.0
        } else {
            wispiness
        };
        self.cloud_offset_cirrus[2] = w;
        self
    }

    /// Ângulo de um texel/pixel em rad (filtro de detalhe por distância do céu em camadas, 0.2.9).
    #[must_use]
    pub const fn with_footprint(mut self, radians: f32) -> Self {
        self.ground_light[3] = radians;
        self
    }

    /// Troca a semente do jitter (determinismo explícito).
    #[must_use]
    pub const fn with_seed(mut self, seed: u32) -> Self {
        self.march[2] = seed;
        self
    }

    /// Define os passos da marcha de nuvem e de luz.
    #[must_use]
    pub const fn with_march(mut self, steps: u32, light_steps: u32) -> Self {
        self.march[0] = steps;
        self.march[1] = light_steps;
        self
    }

    /// Escolhe o bloco `(origem, tamanho)` que o dispatch cobre.
    #[must_use]
    pub const fn with_block(mut self, origin: [u32; 2], size: [u32; 2]) -> Self {
        self.block = [origin[0], origin[1], size[0], size[1]];
        self
    }

    /// Escolhe o tamanho do mapa equiretangular.
    #[must_use]
    pub const fn with_cache(mut self, width: u32, height: u32) -> Self {
        self.cache[0] = width as f32;
        self.cache[1] = height as f32;
        // 0.2.9: ângulo de um texel do mapa octaédrico do hemisfério (√(2π)/largura).
        self.ground_light[3] = 2.506_628 / (if width == 0 { 1.0 } else { width as f32 });
        self
    }

    /// Escolhe o centro, a extensão e o lado do mapa 2D da sombra.
    #[must_use]
    pub const fn with_shadow(mut self, center: [f32; 2], extent: f32, size: u32) -> Self {
        self.shadow = [center[0], center[1], extent, size as f32];
        self
    }
}

/// Uniforme das nuvens vivas da prévia (W49), espelho de `LiveFrame` em `clouds.wgsl`.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub struct LiveCloudsUniform {
    pub inv_view_proj: [[f32; 4]; 4],
    pub prev_view_proj: [[f32; 4]; 4],
    pub camera_pos: [f32; 4],
    pub prev_camera_pos: [f32; 4],
    /// xy = vento do quadro (m), z = altura média da laje (m), w = 1 refaz tudo.
    pub wind_delta: [f32; 4],
    /// x = índice do quadro, y/z = tamanho do alvo.
    pub params: [u32; 4],
}

/// Alvo pingue-pongue das nuvens vivas (radiância + transmitância) em ¼ da resolução da prévia.
struct LiveSet {
    _radiance: wgpu::Texture,
    radiance_view: wgpu::TextureView,
    _transmittance: wgpu::Texture,
    transmittance_view: wgpu::TextureView,
}

struct LiveTargets {
    width: u32,
    height: u32,
    sets: [LiveSet; 2],
    /// `binds[i]` escreve em `sets[i]` e lê o histórico de `sets[1 - i]`.
    binds: [wgpu::BindGroup; 2],
    /// `still_binds[live_idx][cache_idx]` escreve em `sets[live_idx]` e lê o cache octaédrico convergido `self.sets[cache_idx]`.
    still_binds: [[wgpu::BindGroup; 2]; 2],
    current: usize,
}

/// O que o passe fez neste quadro (vai para o relatório, nunca para o protocolo).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CloudCacheRun {
    /// Blocos do cache de nuvens gravados neste quadro.
    pub cloud_blocks: u32,
    /// Blocos do mapa de sombra gravados neste quadro.
    pub shadow_blocks: u32,
    /// A nova geração ficou pronta neste quadro (o cache corrente passou a ser o novo).
    pub completed: bool,
    /// A chave mudou e a geração recomeçou (a textura anterior segue valendo).
    pub restarted: bool,
}

impl CloudCacheRun {
    /// Nenhum trabalho pendente (cache pronto e chave estável).
    #[must_use]
    pub const fn idle() -> Self {
        Self {
            cloud_blocks: 0,
            shadow_blocks: 0,
            completed: false,
            restarted: false,
        }
    }
}

/// Um conjunto de texturas (duplo buffer): raio do cache, transmitância e mapa de sombra.
struct CacheSet {
    _radiance: wgpu::Texture,
    radiance_view: wgpu::TextureView,
    _transmittance: wgpu::Texture,
    transmittance_view: wgpu::TextureView,
    _shadow: wgpu::Texture,
    shadow_view: wgpu::TextureView,
    /// Escreve no conjunto (0,1,2) e lê acumulação anterior do scratch (3,4).
    to_set_bind: wgpu::BindGroup,
    /// Escreve acumulação no scratch (0,1) + sombra do conjunto (2) e lê o conjunto (3,4).
    to_scratch_bind: wgpu::BindGroup,
}

/// Passe de nuvens (W25a): uniforme com offsets dinâmicos, pipelines de compute e o duplo buffer
/// do cache de direção + mapa de sombra com acumulação temporal multi-amostra (W31).
pub struct CloudsGpu {
    device: wgpu::Device,
    cache_width: u32,
    cache_height: u32,
    shadow_size: u32,
    uniform: wgpu::Buffer,
    frame_bind: wgpu::BindGroup,
    clouds_pipeline: wgpu::ComputePipeline,
    shadow_pipeline: wgpu::ComputePipeline,
    sets: [CacheSet; 2],
    _scratch_radiance: wgpu::Texture,
    _scratch_transmittance: wgpu::Texture,
    cloud_blocks: Vec<[u32; 4]>,
    /// Captura: `true` nos blocos do cache que a câmera vê (marcha completa); `false` nos demais (marcha reduzida, só
    /// para o ambiente/reflexos). `None` = todos completos (prévia e demais usos).
    cloud_block_visible: Option<Vec<bool>>,
    shadow_blocks: Vec<[u32; 4]>,
    noise: CloudNoise,
    key: Option<CloudCacheKey>,
    current: usize,
    next: usize,
    cloud_next: usize,
    shadow_next: usize,
    accum_pass: u32,
    /// Passadas de acumulação da geração em andamento (W42: 1 no time-lapse, `CLOUD_CACHE_ACCUM_SAMPLES` no resto).
    job_accum: u32,
    /// Mapas que a geração em andamento está assando (captura pode pular sombra ou radiação).
    job_features: CloudCacheFeatures,
    has_completed_once: bool,
    job_active: bool,
    /// W49: nuvens vivas da prévia (pipeline, uniforme, layouts e alvos de tela).
    outputs_layout: wgpu::BindGroupLayout,
    live_pipeline: wgpu::ComputePipeline,
    live_uniform: wgpu::Buffer,
    live_bind: wgpu::BindGroup,
    live_dummy_shadow: wgpu::TextureView,
    live: Option<LiveTargets>,
    shadow_live_next: usize,
}

impl CloudsGpu {
    /// Cria o duplo buffer, o uniforme dinâmico e os dois pipelines de compute.
    ///
    /// Gera o ruído em CPU na chamada (custo de boot ~1,8 s). Produção usa [`Self::from_fields`]
    /// com os campos carregados do cache/thread (W41); esta porta fica para ferramentas e testes.
    ///
    /// # Panics
    /// Se algum dos lados for zero.
    #[must_use]
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, cache_width: u32, cache_height: u32, shadow_size: u32) -> Self {
        Self::build(device, queue, cache_width, cache_height, shadow_size, CloudNoise::new(device, queue), None)
    }

    /// Igual a [`Self::new`], mas com os volumes de ruído já prontos (W41: cache em disco ou
    /// geração assíncrona fora do caminho do primeiro quadro).
    ///
    /// # Panics
    /// Se algum dos lados for zero.
    #[must_use]
    pub fn from_fields(device: &wgpu::Device, queue: &wgpu::Queue, cache_width: u32, cache_height: u32, shadow_size: u32, fields: &CloudNoiseFields) -> Self {
        Self::from_fields_cached(device, queue, cache_width, cache_height, shadow_size, fields, None)
    }

    /// Igual a [`Self::from_fields`], reaproveitando o cache de pipelines do Vulkan (W43) quando o
    /// dispositivo o oferece. Também é a porta usada pela montagem em segundo plano (W43), que roda
    /// numa thread com o `device`/`queue` clonados.
    ///
    /// # Panics
    /// Se algum dos lados for zero.
    #[must_use]
    pub fn from_fields_cached(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        cache_width: u32,
        cache_height: u32,
        shadow_size: u32,
        fields: &CloudNoiseFields,
        cache: Option<&wgpu::PipelineCache>,
    ) -> Self {
        Self::build(
            device,
            queue,
            cache_width,
            cache_height,
            shadow_size,
            CloudNoise::from_fields(device, queue, fields),
            cache,
        )
    }

    fn build(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        cache_width: u32,
        cache_height: u32,
        shadow_size: u32,
        noise: CloudNoise,
        cache: Option<&wgpu::PipelineCache>,
    ) -> Self {
        assert!(cache_width > 0 && cache_height > 0 && shadow_size > 0, "CloudsGpu: mapa vazio");
        let compute = wgpu::ShaderStages::COMPUTE;
        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.clouds.frame"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: true,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<CloudsUniform>() as u64),
                },
                count: None,
            }],
        });
        // W28-N3: forma/detalhe/curl prontos (cache em disco/thread na W41) e ligados no grupo 2
        // (o 0 é o quadro e o 1 as saídas); a densidade amostra os três em cada passo da marcha.
        let storage = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format: CLOUD_CACHE_FORMAT,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let readonly_tex = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let outputs_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.clouds.outputs"),
            entries: &[storage(0), storage(1), storage(2), readonly_tex(3), readonly_tex(4)],
        });
        let texture = |label: &str, w: u32, h: u32| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: CLOUD_CACHE_FORMAT,
                usage: wgpu::TextureUsages::STORAGE_BINDING
                    | wgpu::TextureUsages::TEXTURE_BINDING
                    | wgpu::TextureUsages::COPY_SRC
                    | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
            })
        };
        let uniform_size = std::mem::size_of::<CloudsUniform>() as u64;
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.clouds.uniform"),
            size: CLOUD_UNIFORM_STRIDE * CLOUD_MAX_UNIFORMS_PER_FRAME as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame_bind = {
            let size = NonZeroU64::new(uniform_size).expect("uniforme não vazio");
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.clouds.frame"),
                layout: &frame_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                        buffer: &uniform,
                        offset: 0,
                        size: Some(size),
                    }),
                }],
            })
        };
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.clouds.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&outputs_layout), Some(noise.bind_group_layout())],
            immediate_size: 0,
        });
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.clouds"),
            source: wgpu::ShaderSource::Wgsl(CLOUDS_WGSL.into()),
        });
        let pipeline = |label: &str, entry: &str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(&pipeline_layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache,
            })
        };
        let clouds_pipeline = pipeline("hestia.clouds.cache", "cs_clouds");
        let shadow_pipeline = pipeline("hestia.clouds.shadow", "cs_cloud_shadow");
        // W49: nuvens vivas (grupo 3 = `LiveFrame`).
        let live_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.clouds.live.frame"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<LiveCloudsUniform>() as u64),
                },
                count: None,
            }],
        });
        let live_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.clouds.live.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&outputs_layout), Some(noise.bind_group_layout()), Some(&live_layout)],
            immediate_size: 0,
        });
        let live_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.clouds.live"),
            layout: Some(&live_pipeline_layout),
            module: &module,
            entry_point: Some("cs_clouds_live"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            // O shader mais pesado: sem o cache era recompilado a cada abertura (~2,5 s de pausa no RADV).
            cache,
        });
        let live_uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.clouds.live.uniform"),
            size: std::mem::size_of::<LiveCloudsUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let live_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.clouds.live.frame"),
            layout: &live_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: live_uniform.as_entire_binding(),
            }],
        });
        let live_dummy_shadow = texture("hestia.clouds.live.dummy-shadow", 1, 1).create_view(&wgpu::TextureViewDescriptor::default());

        let scratch_radiance = texture("hestia.clouds.scratch.radiance", cache_width, cache_height);
        let scratch_transmittance = texture("hestia.clouds.scratch.transmittance", cache_width, cache_height);
        let scratch_radiance_view = scratch_radiance.create_view(&wgpu::TextureViewDescriptor::default());
        let scratch_transmittance_view = scratch_transmittance.create_view(&wgpu::TextureViewDescriptor::default());
        let bind_io = |out_r: &wgpu::TextureView, out_t: &wgpu::TextureView, out_s: &wgpu::TextureView, in_r: &wgpu::TextureView, in_t: &wgpu::TextureView| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.clouds.outputs"),
                layout: &outputs_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(out_r),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(out_t),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(out_s),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(in_r),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(in_t),
                    },
                ],
            })
        };
        let make_set = |index: usize| {
            let radiance = texture(&format!("hestia.clouds.radiance.{index}"), cache_width, cache_height);
            let transmittance = texture(&format!("hestia.clouds.transmittance.{index}"), cache_width, cache_height);
            let shadow = texture(&format!("hestia.clouds.shadow.{index}"), shadow_size, shadow_size);
            let radiance_view = radiance.create_view(&wgpu::TextureViewDescriptor::default());
            let transmittance_view = transmittance.create_view(&wgpu::TextureViewDescriptor::default());
            let shadow_view = shadow.create_view(&wgpu::TextureViewDescriptor::default());
            let to_set_bind = bind_io(
                &radiance_view,
                &transmittance_view,
                &shadow_view,
                &scratch_radiance_view,
                &scratch_transmittance_view,
            );
            let to_scratch_bind = bind_io(
                &scratch_radiance_view,
                &scratch_transmittance_view,
                &shadow_view,
                &radiance_view,
                &transmittance_view,
            );
            CacheSet {
                _radiance: radiance,
                radiance_view,
                _transmittance: transmittance,
                transmittance_view,
                _shadow: shadow,
                shadow_view,
                to_set_bind,
                to_scratch_bind,
            }
        };
        let sets = [make_set(0), make_set(1)];
        // Estado inicial neutro: radiância 0, transmitância 1 e sem sombra (1,0) nas duas metades + scratch.
        for set in &sets {
            write_map(queue, &set._radiance, cache_width, cache_height, 0.0);
            write_map(queue, &set._transmittance, cache_width, cache_height, 1.0);
            write_map(queue, &set._shadow, shadow_size, shadow_size, 1.0);
        }
        write_map(queue, &scratch_radiance, cache_width, cache_height, 0.0);
        write_map(queue, &scratch_transmittance, cache_width, cache_height, 1.0);
        // W28-N1/W41: forma/detalhe/curl prontos antes da criação (cache em disco ou thread).
        Self {
            device: device.clone(),
            cache_width,
            cache_height,
            shadow_size,
            uniform,
            frame_bind,
            clouds_pipeline,
            shadow_pipeline,
            sets,
            _scratch_radiance: scratch_radiance,
            _scratch_transmittance: scratch_transmittance,
            cloud_blocks: blocks(cache_width, cache_height, CLOUD_CACHE_BLOCK),
            cloud_block_visible: None,
            shadow_blocks: blocks(shadow_size, shadow_size, CLOUD_SHADOW_BLOCK),
            noise,
            key: None,
            current: 0,
            next: 1,
            cloud_next: 0,
            shadow_next: 0,
            accum_pass: 0,
            job_accum: CLOUD_CACHE_ACCUM_SAMPLES,
            job_features: CloudCacheFeatures::ALL,
            has_completed_once: false,
            job_active: false,
            outputs_layout,
            live_pipeline,
            live_uniform,
            live_bind,
            live_dummy_shadow,
            live: None,
            shadow_live_next: 0,
        }
    }

    /// W49: garante os alvos das nuvens vivas no tamanho pedido (recria ao mudar). Devolve `true`
    /// quando foram (re)criados — o chamador refaz o quadro inteiro.
    pub fn ensure_live(&mut self, queue: &wgpu::Queue, width: u32, height: u32) -> bool {
        self.ensure_live_sized(queue, width, height, false)
    }

    /// Como [`Self::ensure_live`]; com `exact` o alvo tem exatamente o tamanho pedido (captura do céu em
    /// camadas: 1 texel por pixel do bloco).
    pub fn ensure_live_sized(&mut self, queue: &wgpu::Queue, width: u32, height: u32, exact: bool) -> bool {
        let (width, height) = (width.max(1), height.max(1));
        if exact && self.live.as_ref().is_some_and(|live| live.width == width && live.height == height) {
            return false;
        }
        if exact {
            self.live = None;
        }
        // Não encolhe: a prévia alterna meia/cheia resolução durante a interação e recriar o alvo
        // refazia todos os texels de uma vez (travada no início de cada arrasto). A composição lê
        // por posição na tela, então um alvo maior serve para qualquer resolução menor.
        if self.live.as_ref().is_some_and(|live| live.width >= width && live.height >= height) {
            return false;
        }
        let device = &self.device;
        let make = |index: usize| {
            let tex = |label: String| {
                device.create_texture(&wgpu::TextureDescriptor {
                    label: Some(&label),
                    size: wgpu::Extent3d {
                        width,
                        height,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    format: CLOUD_CACHE_FORMAT,
                    usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
                    view_formats: &[],
                })
            };
            let radiance = tex(format!("hestia.clouds.live.radiance.{index}"));
            let transmittance = tex(format!("hestia.clouds.live.transmittance.{index}"));
            write_map(queue, &radiance, width, height, 0.0);
            write_map(queue, &transmittance, width, height, 1.0);
            LiveSet {
                radiance_view: radiance.create_view(&wgpu::TextureViewDescriptor::default()),
                _radiance: radiance,
                transmittance_view: transmittance.create_view(&wgpu::TextureViewDescriptor::default()),
                _transmittance: transmittance,
            }
        };
        let sets = [make(0), make(1)];
        let bind = |out: &LiveSet, hist: &LiveSet| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.clouds.live.io"),
                layout: &self.outputs_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&out.radiance_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&out.transmittance_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&self.live_dummy_shadow),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&hist.radiance_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(&hist.transmittance_view),
                    },
                ],
            })
        };
        let binds = [bind(&sets[0], &sets[1]), bind(&sets[1], &sets[0])];
        let bind_still = |out: &LiveSet, cache: &CacheSet| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.clouds.live.still_cache"),
                layout: &self.outputs_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&out.radiance_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(&out.transmittance_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&self.live_dummy_shadow),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&cache.radiance_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(&cache.transmittance_view),
                    },
                ],
            })
        };
        let still_binds = [
            [bind_still(&sets[0], &self.sets[0]), bind_still(&sets[0], &self.sets[1])],
            [bind_still(&sets[1], &self.sets[0]), bind_still(&sets[1], &self.sets[1])],
        ];
        self.live = Some(LiveTargets {
            width,
            height,
            sets,
            binds,
            still_binds,
            current: 0,
        });
        true
    }

    /// W49: um quadro das nuvens vivas (1/16 dos texels traçados, o resto reprojetado).
    pub fn encode_live(&mut self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, frame: &CloudsUniform, live_frame: &LiveCloudsUniform) {
        let Some(live) = self.live.as_mut() else {
            return;
        };
        let next = 1 - live.current;
        let mut raw = vec![0u8; CLOUD_UNIFORM_STRIDE as usize];
        raw[..std::mem::size_of::<CloudsUniform>()].copy_from_slice(bytemuck::bytes_of(frame));
        queue.write_buffer(&self.uniform, 0, &raw);
        let mut value = *live_frame;
        value.params[1] = live.width;
        value.params[2] = live.height;
        let allow_cache = (value.params[3] & 0x10000) == 0;
        let still_use_cache = allow_cache && (value.params[3] & 0x400) != 0 && self.has_completed_once;
        if still_use_cache {
            value.params[3] |= 0x2000;
        }
        queue.write_buffer(&self.live_uniform, 0, bytemuck::bytes_of(&value));
        let bind_group = if still_use_cache {
            &live.still_binds[next][self.current]
        } else {
            &live.binds[next]
        };
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("clouds-live"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.live_pipeline);
            pass.set_bind_group(0, &self.frame_bind, &[0]);
            pass.set_bind_group(1, bind_group, &[]);
            pass.set_bind_group(2, self.noise.bind_group(), &[]);
            pass.set_bind_group(3, &self.live_bind, &[]);
            pass.dispatch_workgroups(live.width.div_ceil(8), live.height.div_ceil(8), 1);
        }
        live.current = next;
    }

    /// W49: views do quadro vivo corrente (radiância, transmitância).
    #[must_use]
    pub fn live_views(&self) -> Option<(&wgpu::TextureView, &wgpu::TextureView)> {
        self.live.as_ref().map(|live| {
            let set = &live.sets[live.current];
            (&set.radiance_view, &set.transmittance_view)
        })
    }

    /// W49: refaz `blocks` blocos do mapa de sombra do conjunto corrente por quadro (em rodízio),
    /// para a sombra no chão acompanhar as nuvens vivas sem o cache de direção.
    pub fn encode_shadow_live(&mut self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, frame: &CloudsUniform, blocks: usize) {
        if self.shadow_blocks.is_empty() || blocks == 0 {
            return;
        }
        let blocks = blocks.min(CLOUD_SHADOW_BLOCKS_PER_FRAME as usize);
        let stride = CLOUD_UNIFORM_STRIDE as usize;
        let size = std::mem::size_of::<CloudsUniform>();
        let mut raw = vec![0u8; stride * blocks];
        let mut batch = Vec::with_capacity(blocks);
        for index in 0..blocks {
            let block = self.shadow_blocks[(self.shadow_live_next + index) % self.shadow_blocks.len()];
            let mut value = *frame;
            value.block = block;
            raw[index * stride..index * stride + size].copy_from_slice(bytemuck::bytes_of(&value));
            batch.push(block);
        }
        self.shadow_live_next = (self.shadow_live_next + blocks) % self.shadow_blocks.len();
        // Usa a 2ª metade do buffer de uniformes para não colidir com o quadro vivo (offset 0).
        let base = CLOUD_CACHE_BLOCKS_PER_FRAME as usize;
        queue.write_buffer(&self.uniform, (base * stride) as u64, &raw);
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("clouds-shadow-live"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.shadow_pipeline);
        pass.set_bind_group(1, &self.sets[self.current].to_set_bind, &[]);
        pass.set_bind_group(2, self.noise.bind_group(), &[]);
        for (index, block) in batch.iter().enumerate() {
            pass.set_bind_group(0, &self.frame_bind, &[((base + index) * stride) as u32]);
            pass.dispatch_workgroups(block[2].div_ceil(8), block[3].div_ceil(8), 1);
        }
    }

    /// Bytes de GPU do cache (dois conjuntos + scratch de acumulação), do mapa de sombra e do ruído 3D/2D.
    #[must_use]
    pub const fn texture_bytes(cache_width: u32, cache_height: u32, shadow_size: u32) -> u64 {
        let texel = 16_u64;
        let cache_pair = 2 * cache_width as u64 * cache_height as u64 * texel;
        let one_set = cache_pair + shadow_size as u64 * shadow_size as u64 * texel;
        2 * one_set + cache_pair + CloudNoise::texture_bytes()
    }

    /// Tamanho do cache `(largura, altura)`.
    #[must_use]
    pub const fn cache_size(&self) -> (u32, u32) {
        (self.cache_width, self.cache_height)
    }

    /// Lado do mapa de sombra.
    #[must_use]
    pub const fn shadow_size(&self) -> u32 {
        self.shadow_size
    }

    /// `true` quando o cache corrente já recebeu uma geração completa.
    #[must_use]
    pub const fn ready(&self) -> bool {
        self.key.is_some() && !self.job_active
    }

    /// O cache corrente é uma geração COMPLETA feita com esta chave e este número de passadas? `ready` só diz que não há
    /// geração em curso: com a hora do dia (ou as nuvens) mudada depois, o cache pronto é do estado ANTIGO.
    #[must_use]
    pub fn is_current_for(&self, key: CloudCacheKey, accum_samples: u32) -> bool {
        self.is_current_for_features(key, accum_samples, CloudCacheFeatures::ALL)
    }

    /// Como [`Self::is_current_for`], exigindo também que os mapas assados sejam os pedidos.
    #[must_use]
    pub fn is_current_for_features(&self, key: CloudCacheKey, accum_samples: u32, features: CloudCacheFeatures) -> bool {
        cache_is_current(self.key, self.job_accum, self.job_features, self.job_active, key, accum_samples, features)
    }

    /// `true` depois que o cache fechou ao menos uma geração convergida inteira (evita mostrar bloco
    /// parcialmente convergido ou neutro).
    #[must_use]
    pub const fn has_completed_once(&self) -> bool {
        self.has_completed_once
    }

    /// Chave atualmente associada ao cache octaédrico de nuvens (permite evitar reuso obsoleto).
    #[must_use]
    pub const fn cache_key(&self) -> Option<CloudCacheKey> {
        self.key
    }

    /// Hash da máscara de blocos visíveis corrente (ou `0` quando todos usam marcha cheia).
    #[must_use]
    pub fn visible_mask_hash(&self) -> u64 {
        crate::cloud_cache_disk::visible_mask_hash(self.cloud_block_visible.as_deref())
    }

    /// Carrega um cache de nuvens já assado do disco direto para o conjunto corrente.
    pub fn load_disk_cache(
        &mut self,
        queue: &wgpu::Queue,
        key: CloudCacheKey,
        accum_samples: u32,
        features: CloudCacheFeatures,
        payload: &crate::cloud_cache_disk::CloudCacheDiskPayload,
    ) {
        let set = &self.sets[self.current];
        let write_tex = |tex: &wgpu::Texture, w: u32, h: u32, data: &[u8]| {
            queue.write_texture(
                tex.as_image_copy(),
                data,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(w * 16),
                    rows_per_image: Some(h),
                },
                wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
            );
        };
        write_tex(&set._radiance, self.cache_width, self.cache_height, &payload.radiance);
        write_tex(&set._transmittance, self.cache_width, self.cache_height, &payload.transmittance);
        write_tex(&set._shadow, self.shadow_size, self.shadow_size, &payload.shadow);
        self.key = Some(key);
        self.job_accum = accum_samples;
        self.job_features = features;
        self.job_active = false;
        self.has_completed_once = true;
        self.cloud_next = self.cloud_blocks.len();
        self.shadow_next = self.shadow_blocks.len();
        self.accum_pass = 0;
    }

    /// Lê as três texturas do cache corrente (`radiance`, `transmittance`, `shadow`) para gravação em disco.
    pub fn readback_disk_cache(&self, queue: &wgpu::Queue) -> Result<crate::cloud_cache_disk::CloudCacheDiskPayload, String> {
        let read_tex = |tex: &wgpu::Texture, w: u32, h: u32| -> Result<Vec<u8>, String> {
            let unpadded = w.saturating_mul(16);
            let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
            let padded = unpadded.div_ceil(align).saturating_mul(align);
            let size = u64::from(padded).saturating_mul(u64::from(h));
            let staging = self.device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("hestia.clouds.disk-readback"),
                size,
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
            let mut encoder = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("hestia.clouds.disk-readback.enc"),
            });
            encoder.copy_texture_to_buffer(
                tex.as_image_copy(),
                wgpu::TexelCopyBufferInfo {
                    buffer: &staging,
                    layout: wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(padded),
                        rows_per_image: Some(h),
                    },
                },
                wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
            );
            queue.submit(Some(encoder.finish()));
            let slice = staging.slice(..);
            let (tx, rx) = std::sync::mpsc::channel();
            slice.map_async(wgpu::MapMode::Read, move |res| {
                let _ = tx.send(res);
            });
            let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
            rx.recv()
                .map_err(|e| format!("canal de readback das nuvens: {e}"))?
                .map_err(|e| format!("map_async das nuvens: {e}"))?;
            let mapped = slice
                .get_mapped_range()
                .map_err(|e| format!("get_mapped_range das nuvens: {e}"))?;
            let mut out = vec![0u8; (unpadded as usize).saturating_mul(h as usize)];
            for row in 0..h as usize {
                let src = &mapped[row * padded as usize..row * padded as usize + unpadded as usize];
                let dst = &mut out[row * unpadded as usize..(row + 1) * unpadded as usize];
                dst.copy_from_slice(src);
            }
            drop(mapped);
            staging.unmap();
            Ok(out)
        };
        let set = &self.sets[self.current];
        Ok(crate::cloud_cache_disk::CloudCacheDiskPayload {
            radiance: read_tex(&set._radiance, self.cache_width, self.cache_height)?,
            transmittance: read_tex(&set._transmittance, self.cache_width, self.cache_height)?,
            shadow: read_tex(&set._shadow, self.shadow_size, self.shadow_size)?,
        })
    }

    /// Aborta a geração em andamento mantendo intacto `sets[self.current]` enquanto controles mudam.
    pub fn cancel_pending(&mut self) {
        if self.job_active {
            self.job_active = false;
            self.key = None;
            self.cloud_next = 0;
            self.shadow_next = 0;
            self.accum_pass = 0;
        }
    }

    /// View da radiância corrente (a anterior segue valendo enquanto a nova não fica pronta).
    #[must_use]
    pub fn radiance_view(&self) -> &wgpu::TextureView {
        &self.sets[self.current].radiance_view
    }

    /// View da transmitância corrente.
    #[must_use]
    pub fn transmittance_view(&self) -> &wgpu::TextureView {
        &self.sets[self.current].transmittance_view
    }

    /// View do mapa de sombra corrente.
    #[must_use]
    pub fn shadow_view(&self) -> &wgpu::TextureView {
        &self.sets[self.current].shadow_view
    }

    /// Textura de radiância corrente (leitura de GPU/testes).
    #[must_use]
    pub fn radiance_texture(&self) -> &wgpu::Texture {
        &self.sets[self.current]._radiance
    }

    /// Textura de transmitância corrente.
    #[must_use]
    pub fn transmittance_texture(&self) -> &wgpu::Texture {
        &self.sets[self.current]._transmittance
    }

    /// Textura do mapa de sombra corrente.
    #[must_use]
    pub fn shadow_texture(&self) -> &wgpu::Texture {
        &self.sets[self.current]._shadow
    }

    /// Ruído 3D/2D das nuvens (forma, detalhe, curl) — gerado uma vez na criação (W28-N1).
    #[must_use]
    pub const fn cloud_noise(&self) -> &CloudNoise {
        &self.noise
    }

    /// Captura: marca quais blocos do cache a câmera vê (`visible(retângulo_do_bloco)`). Os demais usam marcha reduzida
    /// na próxima geração. `None` restaura a marcha completa em todos os blocos (prévia).
    pub fn set_visible_cloud_blocks(&mut self, visible: Option<&dyn Fn([u32; 4]) -> bool>) {
        self.cloud_block_visible = visible.map(|f| self.cloud_blocks.iter().map(|block| f(*block)).collect());
    }

    /// Quantos blocos do cache a próxima geração marcha por completo (`None`: todos).
    #[must_use]
    pub fn visible_cloud_block_count(&self) -> Option<usize> {
        self.cloud_block_visible.as_ref().map(|mask| mask.iter().filter(|v| **v).count())
    }

    /// Renderiza a próxima leva de blocos (nuvens em múltiplas passadas de acumulação + sombra) e,
    /// quando todas as passadas convergem, troca o cache corrente. Devolve o que rodou neste quadro.
    pub fn encode(&mut self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, frame: &CloudsUniform, key: CloudCacheKey) -> CloudCacheRun {
        self.encode_with_budget_features_accum(
            queue,
            encoder,
            frame,
            key,
            CLOUD_CACHE_BLOCKS_PER_FRAME,
            CLOUD_SHADOW_BLOCKS_PER_FRAME,
            CLOUD_CACHE_ACCUM_SAMPLES,
            CloudCacheFeatures::ALL,
        )
    }

    /// Igual a [`Self::encode`], assando só os mapas pedidos por `features`. Os mapas pulados não
    /// executam nenhum dispatch; o quadro fecha quando os pedidos convergem.
    pub fn encode_with_features(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        frame: &CloudsUniform,
        key: CloudCacheKey,
        features: CloudCacheFeatures,
    ) -> CloudCacheRun {
        self.encode_with_budget_features_accum(
            queue,
            encoder,
            frame,
            key,
            CLOUD_CACHE_BLOCKS_PER_FRAME,
            CLOUD_SHADOW_BLOCKS_PER_FRAME,
            CLOUD_CACHE_ACCUM_SAMPLES,
            features,
        )
    }

    /// Igual a [`Self::encode`], mas permite limitar quantos blocos de nuvem e sombra são
    /// despachados neste quadro. Com `(0, 0)`, pausa o trabalho sem perder o progresso atual.
    pub fn encode_with_budget(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        frame: &CloudsUniform,
        key: CloudCacheKey,
        cloud_blocks_per_frame: u32,
        shadow_blocks_per_frame: u32,
    ) -> CloudCacheRun {
        self.encode_with_budget_accum(
            queue,
            encoder,
            frame,
            key,
            cloud_blocks_per_frame,
            shadow_blocks_per_frame,
            CLOUD_CACHE_ACCUM_SAMPLES,
        )
    }

    /// Igual a [`Self::encode_with_budget`], escolhendo quantas passadas de acumulação a geração usa
    /// (W42: `1` enquanto a hora é arrastada, para o cache acompanhar o time-lapse; o valor faz parte
    /// da identidade da geração — trocar reinicia).
    #[allow(clippy::too_many_arguments)]
    pub fn encode_with_budget_accum(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        frame: &CloudsUniform,
        key: CloudCacheKey,
        cloud_blocks_per_frame: u32,
        shadow_blocks_per_frame: u32,
        accum_samples: u32,
    ) -> CloudCacheRun {
        self.encode_with_budget_features_accum(
            queue,
            encoder,
            frame,
            key,
            cloud_blocks_per_frame,
            shadow_blocks_per_frame,
            accum_samples,
            CloudCacheFeatures::ALL,
        )
    }

    /// Como [`Self::encode_with_budget_accum`], com os mapas de [`CloudCacheFeatures`]. Pular a
    /// radiação ou a sombra não altera os texels do outro mapa (bit a bit iguais).
    #[allow(clippy::too_many_lines, clippy::too_many_arguments)]
    pub fn encode_with_budget_features_accum(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        frame: &CloudsUniform,
        key: CloudCacheKey,
        cloud_blocks_per_frame: u32,
        shadow_blocks_per_frame: u32,
        accum_samples: u32,
        features: CloudCacheFeatures,
    ) -> CloudCacheRun {
        let accum_samples = accum_samples.clamp(1, CLOUD_CACHE_ACCUM_SAMPLES.max(1));
        if !features.busy() {
            return CloudCacheRun::idle();
        }
        let cloud_budget = if features.radiance {
            (cloud_blocks_per_frame as usize).min(CLOUD_CACHE_BLOCKS_PER_FRAME as usize)
        } else {
            0
        };
        let shadow_budget = if features.shadow {
            (shadow_blocks_per_frame as usize).min(CLOUD_SHADOW_BLOCKS_PER_FRAME as usize)
        } else {
            0
        };
        if cloud_budget == 0 && shadow_budget == 0 {
            return CloudCacheRun::idle();
        }
        let mut restarted = false;
        if self.key != Some(key) || self.job_accum != accum_samples || self.job_features != features {
            restarted = self.key.is_some() || self.has_completed_once;
            self.key = Some(key);
            self.job_accum = accum_samples;
            self.job_features = features;
            self.next = 1 - self.current;
            self.cloud_next = if features.radiance { 0 } else { self.cloud_blocks.len() };
            self.shadow_next = if features.shadow { 0 } else { self.shadow_blocks.len() };
            self.accum_pass = 0;
            self.job_active = true;
        }
        if !self.job_active {
            return CloudCacheRun::idle();
        }
        // Só o mapa direcional tem várias passadas de acumulação; a sombra é uma passada só.
        let accum_total = if features.radiance { self.job_accum.max(1) } else { 1 };
        let accum_pass = self.accum_pass;
        let cloud_end = if features.radiance {
            (self.cloud_next + cloud_budget).min(self.cloud_blocks.len())
        } else {
            self.cloud_next
        };
        let shadow_end = if features.shadow && accum_pass == 0 {
            (self.shadow_next + shadow_budget).min(self.shadow_blocks.len())
        } else {
            self.shadow_next
        };
        let batch_start = self.cloud_next;
        let cloud_batch = self.cloud_blocks[self.cloud_next..cloud_end].to_vec();
        let shadow_batch = self.shadow_blocks[self.shadow_next..shadow_end].to_vec();
        self.cloud_next = cloud_end;
        self.shadow_next = shadow_end;

        let stride = CLOUD_UNIFORM_STRIDE as usize;
        let mut raw = vec![0u8; stride * CLOUD_MAX_UNIFORMS_PER_FRAME];
        let uniform_size = std::mem::size_of::<CloudsUniform>();
        let packed_accum = (accum_pass & 0xffff) | ((accum_total & 0xffff) << 16);
        let mask = self.cloud_block_visible.as_ref();
        let cloud_rects = merge_row_blocks(&cloud_batch, |offset| mask.is_none_or(|m| m.get(batch_start + offset).copied().unwrap_or(true)));
        let shadow_rects = merge_row_blocks(&shadow_batch, |_| true);
        let mut count = 0;
        for &(block, visible) in &cloud_rects {
            let mut value = *frame;
            value.block = block;
            value.march[3] = packed_accum;
            if !visible {
                // Bloco fora do quadro: só alimenta o ambiente e os reflexos; marcha reduzida (≈ 1/6 do custo).
                value.march[0] = (value.march[0] / CLOUD_HIDDEN_STEP_DIVISOR).max(CLOUD_HIDDEN_MIN_STEPS);
                value.march[1] = (value.march[1] / CLOUD_HIDDEN_LIGHT_DIVISOR).max(CLOUD_HIDDEN_MIN_LIGHT_STEPS);
            }
            raw[count * stride..count * stride + uniform_size].copy_from_slice(bytemuck::bytes_of(&value));
            count += 1;
        }
        let shadow_base = count;
        for &(block, _) in &shadow_rects {
            let mut value = *frame;
            value.block = block;
            value.march[3] = packed_accum;
            raw[count * stride..count * stride + uniform_size].copy_from_slice(bytemuck::bytes_of(&value));
            count += 1;
        }
        if count > 0 {
            queue.write_buffer(&self.uniform, 0, &raw[..count * stride]);
            let write_to_set = (accum_total - 1 - accum_pass).is_multiple_of(2);
            let bind = if write_to_set {
                &self.sets[self.next].to_set_bind
            } else {
                &self.sets[self.next].to_scratch_bind
            };
            if !cloud_batch.is_empty() {
                let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some("clouds-cache"),
                    timestamp_writes: None,
                });
                pass.set_pipeline(&self.clouds_pipeline);
                pass.set_bind_group(1, bind, &[]);
                pass.set_bind_group(2, self.noise.bind_group(), &[]);
                for (index, (block, _)) in cloud_rects.iter().enumerate() {
                    pass.set_bind_group(0, &self.frame_bind, &[(index as u32) * CLOUD_UNIFORM_STRIDE as u32]);
                    pass.dispatch_workgroups(block[2].div_ceil(8), block[3].div_ceil(8), 1);
                }
            }
            if !shadow_batch.is_empty() {
                let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some("clouds-shadow-map"),
                    timestamp_writes: None,
                });
                pass.set_pipeline(&self.shadow_pipeline);
                pass.set_bind_group(1, bind, &[]);
                pass.set_bind_group(2, self.noise.bind_group(), &[]);
                for (index, (block, _)) in shadow_rects.iter().enumerate() {
                    let offset = ((shadow_base + index) as u32) * CLOUD_UNIFORM_STRIDE as u32;
                    pass.set_bind_group(0, &self.frame_bind, &[offset]);
                    pass.dispatch_workgroups(block[2].div_ceil(8), block[3].div_ceil(8), 1);
                }
            }
        }

        let mut completed = false;
        if self.cloud_next >= self.cloud_blocks.len() {
            if self.accum_pass + 1 < accum_total {
                self.accum_pass += 1;
                self.cloud_next = if features.radiance { 0 } else { self.cloud_blocks.len() };
            } else if self.shadow_next >= self.shadow_blocks.len() {
                self.current = self.next;
                self.job_active = false;
                self.has_completed_once = true;
                completed = true;
            }
        }
        CloudCacheRun {
            cloud_blocks: cloud_batch.len() as u32,
            shadow_blocks: shadow_batch.len() as u32,
            completed,
            restarted,
        }
    }

    /// Grava o uniforme do quadro (sem bloco; `encode` sobrescreve `block` por dispatch).
    ///
    /// Mantido para depuração: `encode` monta os uniforms com offsets dinâmicos e não depende desta
    /// escrita. O chamador de produção usa só [`Self::encode`].
    pub fn set_frame(&self, queue: &wgpu::Queue, frame: &CloudsUniform) {
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(frame));
    }

    /// Device interno (depuração/testes).
    #[must_use]
    pub const fn device(&self) -> &wgpu::Device {
        &self.device
    }
}

/// Captura: divisor dos passos da marcha principal nos blocos do cache fora do quadro (ambiente/reflexos).
pub const CLOUD_HIDDEN_STEP_DIVISOR: u32 = 3;
/// Captura: mínimo de passos da marcha principal nos blocos fora do quadro.
pub const CLOUD_HIDDEN_MIN_STEPS: u32 = 32;
/// Captura: divisor dos passos da marcha de luz nos blocos fora do quadro.
pub const CLOUD_HIDDEN_LIGHT_DIVISOR: u32 = 2;
/// Captura: mínimo de passos da marcha de luz nos blocos fora do quadro.
pub const CLOUD_HIDDEN_MIN_LIGHT_STEPS: u32 = 6;

/// Preenche uma textura `Rgba32Float` com `value` nos quatro canais (estado neutro do cache).
fn write_map(queue: &wgpu::Queue, texture: &wgpu::Texture, width: u32, height: u32, value: f32) {
    let mut bytes = vec![0u8; width as usize * height as usize * 16];
    let literal = value.to_le_bytes();
    for chunk in bytes.chunks_exact_mut(16) {
        for channel in 0..4 {
            chunk[channel * 4..channel * 4 + 4].copy_from_slice(&literal);
        }
    }
    queue.write_texture(
        texture.as_image_copy(),
        &bytes,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(width * 16),
            rows_per_image: Some(height),
        },
        wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
    );
}

/// Atalho de produção: a chave de cache para os parâmetros e a qualidade do quadro.
#[must_use]
pub fn production_key(params: &CloudsParams, lighting: &CloudLighting, steps: u32, light_steps: u32, shadow_center: [f32; 2]) -> CloudCacheKey {
    cache_key(params, lighting, steps, light_steps, shadow_center)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clouds() -> CloudsParams {
        CloudsParams {
            base_height: 1200.0,
            thickness: 800.0,
            density: 0.7,
            variety: 0.4,
            cirrus: 0.4,
            contrails: 0,
            offset: [150.0, -300.0],
            wind_offset: [0.05, -0.02],
            evolution: 0.0,
            layers: crate::clouds_cpu::SkyLayers::default(),
        }
    }

    fn lighting() -> CloudLighting {
        CloudLighting {
            sun_direction: [0.2, 0.15, 0.97],
            sun_irradiance: [150.0, 180.0, 210.0],
            sky_irradiance: [20.0, 30.0, 50.0],
            sky_irradiance_top: [16.0, 24.0, 40.0],
            ground_irradiance: [10.0, 12.0, 13.0],
        }
    }

    /// 0.2.9: o modo em camadas, os altocúmulos e a razão do sol nos cirros viajam nos `w`/`z` livres (tamanho intacto).
    #[test]
    fn modo_em_camadas_ocupa_so_campos_livres_do_uniforme() {
        let legado = CloudsUniform::new(&clouds(), &lighting());
        assert_eq!(legado.cirrus[2], 0.0);
        assert_eq!(legado.cirrus[3], 0.0);
        assert_eq!(legado.sun_light[3], 0.0);
        let mut params = clouds();
        params.layers = crate::clouds_cpu::SkyLayers {
            enabled: true,
            altocumulus: 0.4,
        };
        let camadas = CloudsUniform::new(&params, &lighting());
        assert_eq!(camadas.cirrus[2], 1.0);
        assert_eq!(camadas.cirrus[3], 0.4);
        // Na altitude dos cirros o sol é mais forte que na laje baixa (menos atmosfera no caminho).
        for c in 0..3 {
            let razao = [camadas.sun_light[3], camadas.sky_light[3], camadas.sky_light_top[3]][c];
            assert!((1.0..=6.0).contains(&razao), "razão {c} = {razao}");
        }
        // O resto do uniforme é idêntico ao do céu de antes.
        assert_eq!(camadas.cloud, legado.cloud);
        assert_eq!(camadas.cloud_offset, legado.cloud_offset);
        assert_eq!(std::mem::size_of::<CloudsUniform>(), 240);
        let pixel = camadas.with_cache(1024, 1024).with_footprint(0.001);
        assert_eq!(pixel.ground_light[3], 0.001);
    }

    /// O uniforme é `repr(C)` de 240 B: 15 membros `vec4` sem padding extra. O `span` e os offsets
    /// são conferidos também pelo naga em `tests/clouds_naga.rs`.
    #[test]
    fn uniforme_tem_240_bytes_e_quinze_membros() {
        assert_eq!(std::mem::size_of::<CloudsUniform>(), 240);
        let frame = CloudsUniform::new(&clouds(), &lighting());
        assert_eq!(frame.cache[0], 1024.0);
        assert_eq!(frame.cache[1], 1024.0);
        assert_eq!(frame.cache[2], 30_000.0);
        assert_eq!(frame.cache[3], 0.052_335_956);
        assert_eq!(frame.shadow[2], 4000.0);
        assert_eq!(frame.shadow[3], 256.0);
        // W61: domínio 1,5·800 = 1 200 m; vento [0,05; −0,02] domínios = [60; −24] m.
        // Topo 1,5× ⇒ extra [30; −12] m = [0,025; −0,01] domínio.
        assert!((frame.cloud_offset_top[0] - 30.0).abs() < 1e-5);
        assert!((frame.cloud_offset_top[1] + 12.0).abs() < 1e-5);
        assert!((frame.cloud_offset_top[2] - 0.025).abs() < 1e-6);
        assert!((frame.cloud_offset_top[3] + 0.01).abs() < 1e-6);
        // Cirros 2,5× e +25°: [150; −60] m girados ⇒ [161,30327; 9,014277] m, menos o de superfície.
        assert!((frame.cloud_offset_cirrus[0] - 101.303_27).abs() < 1e-3, "{:?}", frame.cloud_offset_cirrus);
        assert!((frame.cloud_offset_cirrus[1] - 33.014_28).abs() < 1e-3, "{:?}", frame.cloud_offset_cirrus);
        let block = frame.with_block([64, 128], [64, 64]).with_march(48, 8);
        assert_eq!(block.block, [64, 128, 64, 64]);
        assert_eq!(block.march, [48, 8, 0, 0]);
        let key = production_key(&clouds(), &lighting(), 48, 8, [0.0, 0.0]);
        assert_ne!(key.value(), 0);
    }

    #[test]
    fn with_wispiness_ocupa_slot_livre_sem_mudar_240_bytes() {
        assert_eq!(std::mem::size_of::<CloudsUniform>(), 240);
        let base = CloudsUniform::new(&clouds(), &lighting());
        assert_eq!(base.cloud_offset_cirrus[2], render_core::settings::effective_wispiness_value(0.4, None));
        let off = base.with_wispiness(0.0);
        assert_eq!(off.cloud_offset_cirrus[2], 0.0);
        let clamped = base.with_wispiness(2.5);
        assert_eq!(clamped.cloud_offset_cirrus[2], 1.0);
        assert_eq!(off.cloud_offset_cirrus[3], 0.0);
    }
}
