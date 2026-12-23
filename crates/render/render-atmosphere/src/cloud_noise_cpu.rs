//! Geração em CPU do ruído das nuvens (W28-N1) — a mesma matemática do `clouds.wgsl` futuro.
//!
//! Três campos **periódicos** (o período é 1,0 em coordenadas normalizadas; `textureSampleLevel`
//! com `address_mode = repeat` não deixa costura), determinísticos (semente fixa, sem tempo, sem
//! `HashMap` iterado):
//!
//! | Textura | Dimensões | Canais |
//! |---|---|---|
//! | forma | `SHAPE_SIZE³` | R = Perlin-Worley; G, B, A = Worley em `SHAPE_FREQUENCIES` |
//! | detalhe | `DETAIL_SIZE³` | R, G, B = Worley em `DETAIL_FREQUENCIES`; A = 1 (neutro) |
//! | curl | `CURL_SIZE²` | RG = curl 2D de um potencial Perlin, normalizado em [−1, 1] |
//!
//! O Perlin é ruído de gradiente com retícula **periódica** (período em células é potência de dois e
//! dobra por oitava); o Worley é o F1 de uma retícula periódica de pontos de feature derivados do
//! hash de célula. A textura guarda `1 − saturate(F1)`: 1 no ponto de feature, 0 longe dele. O
//! Perlin-Worley é o Perlin (expandido por [`PERLIN_CONTRAST`]) **erodido** pelo Worley em fBm de
//! três oitavas (8, 16 e 32 células): `R = perlin · (0,6 + 0,4 · worley)`. O Perlin dá as massas
//! conectadas e o Worley fino quebra a superfície em bordas de "couve-flor", sem as células
//! redondas de uma frequência só (ideia da técnica Schneider/Guerrilla "Nubis", implementada aqui).
//!
//! **Custo de geração** (perfil `dev` do workspace já compila este crate com `opt-level = 3`):
//! a forma 128³, o detalhe 32³ e o curl 128² juntos custam ~1,8 s e ~8 MiB de dados (pico de
//! ~13 MB de processo) numa máquina de 7,7 GB de RAM (medido em 2026-11-25). É custo de boot, uma
//! vez por `CloudsGpu`, nunca de quadro.
//!
//! A ficha W28-N3 liga as três texturas à densidade: [`CloudNoiseFields`] reúne os volumes na
//! resolução de produção e [`production_fields`] os gera **uma vez por processo** (`OnceLock`),
//! compartilhados pelo `CloudNoise` da GPU e pela referência em CPU (`clouds_cpu`). A média do
//! canal R da forma medida na geração de produção é 0,396 (percentis 5/50/95 %: 0,133/0,392/0,671).

use std::sync::OnceLock;

use crate::clouds_cpu::hash_u32;

// ---------------------------------------------------------------------------------------------
// Constantes (ficha W28-N1)
// ---------------------------------------------------------------------------------------------

// fonte: ficha W28-N1 — lado da textura de forma (128³, Rgba8Unorm).
pub const SHAPE_SIZE: u32 = 128;
// fonte: ficha W28-N1 — lado da textura de detalhe (32³, Rgba8Unorm).
pub const DETAIL_SIZE: u32 = 32;
// fonte: ficha W28-N1 — lado da textura de curl (128², Rg8Snorm).
pub const CURL_SIZE: u32 = 128;

// fonte: ficha W28-N1 — Worley de frequências crescentes da forma (células por domínio periódico).
pub const SHAPE_FREQUENCIES: [u32; 3] = [8, 16, 32];
// fonte: ficha W28-N1 — oitavas do Worley que compõem o Perlin-Worley do canal R (mais fino que
// o G/B/A; é o que quebra as células redondas em bordas de couve-flor).
pub const SHAPE_WORLEY_WEIGHTS: [f32; 3] = [1.0, 0.5, 0.25];
// fonte: ficha W28-N1 — soma dos pesos acima (normalização do fBm de Worley).
pub const SHAPE_WORLEY_NORM: f32 = 1.75;
// fonte: conferência visual de 2026-11-25 — contraste do Perlin no canal R: sem expandir a faixa
// (2,4), o fBm fica em 0,20–0,80 e as células do Worley dominam (o revisor de imagem via "bolhas").
pub const PERLIN_CONTRAST: f32 = 2.4;
// fonte: conferência visual de 2026-11-25 — piso da erosão do Worley no canal R (0,6) e ganho (0,4):
// R = perlin · (0,6 + 0,4 · worley), massas conectadas com borda irregular e detalhe fino.
pub const WORLEY_EROSION_BASE: f32 = 0.6;
pub const WORLEY_EROSION_GAIN: f32 = 0.4;
// fonte: ficha W28-N1 — Worley de três frequências do detalhe; 8 células em 32 texels = 4 texels/célula.
pub const DETAIL_FREQUENCIES: [u32; 3] = [2, 4, 8];

// fonte: ficha W28-N1 — oitavas do fBm do Perlin (a primeira usa o período base).
pub const PERLIN_OCTAVES: u32 = 4;
// fonte: ficha W28-N1 — período da primeira oitava do Perlin (4 células por domínio).
pub const PERLIN_BASE_PERIOD: u32 = 4;

// fonte: ficha W28-N1 — sementes fixas (determinismo; nada de tempo nem aleatoriedade).
pub const SHAPE_SEED: u32 = 2718;
pub const DETAIL_SEED: u32 = 3141;
pub const CURL_SEED: u32 = 1618;
// fonte: ficha W28-N1 — deslocamento das sementes por canal (Worley independente por frequência).
const CHANNEL_SEED_B: u32 = 0x5bd1_e995;
const CHANNEL_SEED_A: u32 = 0x9e37_79b9;

// fonte: ficha W28-N1 — passo da diferença central do curl (1/256 do domínio periódico).
pub const CURL_EPSILON: f32 = 0.003_906_25;
// fonte: ficha W28-N1 — fatia z do campo Perlin 3D usada como potencial 2D do curl.
pub const CURL_SLICE_Z: f32 = 0.375;

// ---------------------------------------------------------------------------------------------
// Hash e retícula
// ---------------------------------------------------------------------------------------------

fn unit(hash: u32) -> f32 {
    (hash as f32) * (1.0 / 4_294_967_296.0)
}

fn hash_cell(cell: [i32; 3], seed: u32) -> u32 {
    let x = (cell[0] as u32).wrapping_mul(0x9e37_79b1);
    let y = (cell[1] as u32).wrapping_mul(0x85eb_ca77);
    let z = (cell[2] as u32).wrapping_mul(0xc2b2_ae3d);
    hash_u32(x ^ y ^ z ^ seed.wrapping_mul(0x27d4_eb2f))
}

fn wrap_cell(value: i32, frequency: u32) -> i32 {
    if frequency.is_power_of_two() {
        value & (frequency as i32 - 1)
    } else {
        value.rem_euclid(frequency as i32)
    }
}

/// Ponto de feature da célula `(x, y, z)` da retícula periódica `frequency` (em unidades de célula).
#[must_use]
pub fn feature_point(cell: [i32; 3], frequency: u32, seed: u32) -> [f32; 3] {
    let wrapped = [wrap_cell(cell[0], frequency), wrap_cell(cell[1], frequency), wrap_cell(cell[2], frequency)];
    [
        unit(hash_cell(wrapped, seed ^ 0x9e37_79b1)),
        unit(hash_cell(wrapped, seed ^ 0x85eb_ca77)),
        unit(hash_cell(wrapped, seed ^ 0xc2b2_ae3d)),
    ]
}

/// Pontos de feature da retícula `frequency` (ordem `(z·f + y)·f + x`, sempre a célula canônica).
fn build_points(frequency: u32, seed: u32) -> Vec<[f32; 3]> {
    let side = frequency as usize;
    let mut points = vec![[0.0_f32; 3]; side * side * side];
    for z in 0..side {
        for y in 0..side {
            for x in 0..side {
                points[(z * side + y) * side + x] = feature_point([x as i32, y as i32, z as i32], frequency, seed);
            }
        }
    }
    points
}

// ---------------------------------------------------------------------------------------------
// Perlin periódico
// ---------------------------------------------------------------------------------------------

fn fade(t: f32) -> f32 {
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

fn gradient(hash: u32, x: f32, y: f32, z: f32) -> f32 {
    let h = hash & 15;
    let u = if h < 8 { x } else { y };
    let v = if h < 4 {
        y
    } else if h == 12 || h == 14 {
        x
    } else {
        z
    };
    (if h & 1 == 0 { u } else { -u }) + (if h & 2 == 0 { v } else { -v })
}

fn perlin_octave(p: [f32; 3], period: u32, seed: u32) -> f32 {
    let scale = period as f32;
    let q = [p[0] * scale, p[1] * scale, p[2] * scale];
    let base = [q[0].floor(), q[1].floor(), q[2].floor()];
    let cell = [base[0] as i32, base[1] as i32, base[2] as i32];
    let f = [q[0] - base[0], q[1] - base[1], q[2] - base[2]];
    let u = fade(f[0]);
    let v = fade(f[1]);
    let w = fade(f[2]);
    let wx = [wrap_cell(cell[0], period), wrap_cell(cell[0] + 1, period)];
    let wy = [wrap_cell(cell[1], period), wrap_cell(cell[1] + 1, period)];
    let wz = [wrap_cell(cell[2], period), wrap_cell(cell[2] + 1, period)];
    let mut corner = [0.0_f32; 8];
    for (index, slot) in corner.iter_mut().enumerate() {
        let offset = [index & 1, (index >> 1) & 1, (index >> 2) & 1];
        let lattice = [wx[offset[0]], wy[offset[1]], wz[offset[2]]];
        let h = hash_cell(lattice, seed);
        *slot = gradient(h, f[0] - offset[0] as f32, f[1] - offset[1] as f32, f[2] - offset[2] as f32);
    }
    let x00 = corner[0] + (corner[1] - corner[0]) * u;
    let x10 = corner[2] + (corner[3] - corner[2]) * u;
    let x01 = corner[4] + (corner[5] - corner[4]) * u;
    let x11 = corner[6] + (corner[7] - corner[6]) * u;
    let y0 = x00 + (x10 - x00) * v;
    let y1 = x01 + (x11 - x01) * v;
    y0 + (y1 - y0) * w
}

/// fBm de Perlin periódico em `[0, 1]` (4 oitavas; período 1,0 no domínio normalizado).
#[must_use]
pub fn perlin01(p: [f32; 3], seed: u32) -> f32 {
    let mut sum = 0.0;
    let mut amplitude = 1.0;
    let mut norm = 0.0;
    let mut period = PERLIN_BASE_PERIOD;
    for octave in 0..PERLIN_OCTAVES {
        let octave_seed = seed.wrapping_add(octave.wrapping_mul(1013));
        let value = perlin_octave(p, period, octave_seed).clamp(-1.0, 1.0);
        sum += amplitude * (0.5 + 0.5 * value);
        norm += amplitude;
        amplitude *= 0.5;
        period *= 2;
    }
    (sum / norm).clamp(0.0, 1.0)
}

// ---------------------------------------------------------------------------------------------
// Worley periódico
// ---------------------------------------------------------------------------------------------

/// Distância F1 (ao ponto de feature mais próximo) numa retícula periódica explícita.
///
/// `points` está na ordem `(z·f + y)·f + x`; a distância sai em unidades de célula. É a função que
/// [`worley_f1`] usa por dentro e que o teste de literal monta à mão (uma célula, um ponto).
pub fn nearest_periodic(p: [f32; 3], frequency: u32, points: &[[f32; 3]]) -> f32 {
    let scale = frequency as f32;
    let side = frequency as usize;
    let q = [p[0] * scale, p[1] * scale, p[2] * scale];
    let base = [q[0].floor() as i32, q[1].floor() as i32, q[2].floor() as i32];
    let wx = [
        wrap_cell(base[0] - 1, frequency),
        wrap_cell(base[0], frequency),
        wrap_cell(base[0] + 1, frequency),
    ];
    let wy = [
        wrap_cell(base[1] - 1, frequency),
        wrap_cell(base[1], frequency),
        wrap_cell(base[1] + 1, frequency),
    ];
    let wz = [
        wrap_cell(base[2] - 1, frequency),
        wrap_cell(base[2], frequency),
        wrap_cell(base[2] + 1, frequency),
    ];
    let mut best = f32::MAX;
    for (dz, wz) in wz.iter().enumerate() {
        for (dy, wy) in wy.iter().enumerate() {
            for (dx, wx) in wx.iter().enumerate() {
                let cell = [base[0] + dx as i32 - 1, base[1] + dy as i32 - 1, base[2] + dz as i32 - 1];
                let index = ((*wz as usize * side + *wy as usize) * side) + *wx as usize;
                let point = points[index];
                let px = cell[0] as f32 + point[0];
                let py = cell[1] as f32 + point[1];
                let pz = cell[2] as f32 + point[2];
                let distance = (q[0] - px) * (q[0] - px) + (q[1] - py) * (q[1] - py) + (q[2] - pz) * (q[2] - pz);
                best = best.min(distance);
            }
        }
    }
    best.sqrt()
}

/// Distância F1 da retícula periódica `frequency` com a semente dada.
#[must_use]
pub fn worley_f1(p: [f32; 3], frequency: u32, seed: u32) -> f32 {
    nearest_periodic(p, frequency, &build_points(frequency, seed))
}

/// Canal de Worley em `[0, 1]`: 1 no ponto de feature, 0 a partir de uma célula de distância.
#[must_use]
pub fn worley01(p: [f32; 3], frequency: u32, seed: u32) -> f32 {
    1.0 - worley_f1(p, frequency, seed).clamp(0.0, 1.0)
}

/// fBm de Worley (três oitavas em [`SHAPE_FREQUENCIES`]) em `[0, 1]`: a estrutura celular fina e
/// irregular usada no canal R, sem células de um tamanho só (que dariam "bolhas").
#[must_use]
pub fn worley_fbm01(p: [f32; 3], seed: u32) -> f32 {
    let grids: [Vec<[f32; 3]>; 3] = [
        build_points(SHAPE_FREQUENCIES[0], seed),
        build_points(SHAPE_FREQUENCIES[1], seed ^ CHANNEL_SEED_B),
        build_points(SHAPE_FREQUENCIES[2], seed ^ CHANNEL_SEED_A),
    ];
    let mut sum = 0.0;
    for (index, grid) in grids.iter().enumerate() {
        let value = 1.0 - nearest_periodic(p, SHAPE_FREQUENCIES[index], grid).clamp(0.0, 1.0);
        sum += SHAPE_WORLEY_WEIGHTS[index] * value;
    }
    (sum / SHAPE_WORLEY_NORM).clamp(0.0, 1.0)
}

/// R = Perlin-Worley: o Perlin (com contraste em [`PERLIN_CONTRAST`]) dá as massas grandes e o
/// fBm de Worley erode a superfície (`perlin · (0,6 + 0,4 · worley)`), como os "floretes" de uma
/// couve-flor — sem o padrão de bolhas de uma célula só.
#[must_use]
pub fn perlin_worley(p: [f32; 3], seed: u32) -> f32 {
    let perlin = ((perlin01(p, seed) - 0.5) * PERLIN_CONTRAST + 0.5).clamp(0.0, 1.0);
    let worley = worley_fbm01(p, seed);
    (perlin * (WORLEY_EROSION_BASE + WORLEY_EROSION_GAIN * worley)).clamp(0.0, 1.0)
}

// ---------------------------------------------------------------------------------------------
// Curl 2D
// ---------------------------------------------------------------------------------------------

fn potential(p: [f32; 2], seed: u32) -> f32 {
    perlin01([p[0], p[1], CURL_SLICE_Z], seed)
}

/// Curl bruto de um potencial Perlin 2D: `(∂ψ/∂y, −∂ψ/∂x)` por diferença central periódica.
#[must_use]
pub fn curl_at(p: [f32; 2], seed: u32) -> [f32; 2] {
    let e = CURL_EPSILON;
    let dx = (potential([p[0] + e, p[1]], seed) - potential([p[0] - e, p[1]], seed)) / (2.0 * e);
    let dy = (potential([p[0], p[1] + e], seed) - potential([p[0], p[1] - e], seed)) / (2.0 * e);
    [dy, -dx]
}

// ---------------------------------------------------------------------------------------------
// Geração das texturas
// ---------------------------------------------------------------------------------------------

fn to_unorm(value: f32) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

fn to_snorm(value: f32) -> u8 {
    ((value.clamp(-1.0, 1.0) * 127.0).round() as i8) as u8
}

/// Preenche o volume fatia a fatia (eixo z), em paralelo onde há threads. Cada fatia só depende do seu
/// índice, então o resultado é o mesmo do laço em série.
fn por_fatia(data: &mut [u8], bytes_por_fatia: usize, preencher: impl Fn(usize, &mut [u8]) + Sync) {
    #[cfg(not(target_arch = "wasm32"))]
    {
        let threads = std::thread::available_parallelism().map_or(1, std::num::NonZeroUsize::get);
        let fatias = data.len() / bytes_por_fatia;
        let por_thread = fatias.div_ceil(threads).max(1);
        let preencher = &preencher;
        std::thread::scope(|escopo| {
            for (t, bloco) in data.chunks_mut(por_thread * bytes_por_fatia).enumerate() {
                escopo.spawn(move || {
                    for (i, fatia) in bloco.chunks_mut(bytes_por_fatia).enumerate() {
                        preencher(t * por_thread + i, fatia);
                    }
                });
            }
        });
    }
    #[cfg(target_arch = "wasm32")]
    for (z, fatia) in data.chunks_mut(bytes_por_fatia).enumerate() {
        preencher(z, fatia);
    }
}

/// Forma `size³` em `Rgba8Unorm`: R = Perlin-Worley, G/B/A = Worley em [`SHAPE_FREQUENCIES`].
///
/// A geração é uma passada só (sem estado entre chamadas) e é a mais cara do módulo: os três
/// volumes juntos custam ~1,8 s no perfil do workspace (medido em 2026-11-25), uma vez por
/// `CloudsGpu`. O custo de boot está documentado no topo do módulo.
///
/// # Panics
/// Se `size` for zero.
#[must_use]
pub fn generate_shape(size: u32, seed: u32) -> Vec<u8> {
    assert!(size > 0, "generate_shape: textura vazia");
    let points: [Vec<[f32; 3]>; 3] = [
        build_points(SHAPE_FREQUENCIES[0], seed),
        build_points(SHAPE_FREQUENCIES[1], seed ^ CHANNEL_SEED_B),
        build_points(SHAPE_FREQUENCIES[2], seed ^ CHANNEL_SEED_A),
    ];
    let frequencies = SHAPE_FREQUENCIES;
    let mut data = vec![0u8; (size as usize).pow(3) * 4];
    let inverse = 1.0 / size as f32;
    por_fatia(&mut data, (size as usize).pow(2) * 4, |z, fatia| {
        let z = z as u32;
        for y in 0..size {
            for x in 0..size {
                let p = [(x as f32 + 0.5) * inverse, (y as f32 + 0.5) * inverse, (z as f32 + 0.5) * inverse];
                let perlin = ((perlin01(p, seed) - 0.5) * PERLIN_CONTRAST + 0.5).clamp(0.0, 1.0);
                let w0 = 1.0 - nearest_periodic(p, frequencies[0], &points[0]).clamp(0.0, 1.0);
                let w1 = 1.0 - nearest_periodic(p, frequencies[1], &points[1]).clamp(0.0, 1.0);
                let w2 = 1.0 - nearest_periodic(p, frequencies[2], &points[2]).clamp(0.0, 1.0);
                let detail = (SHAPE_WORLEY_WEIGHTS[0] * w0 + SHAPE_WORLEY_WEIGHTS[1] * w1 + SHAPE_WORLEY_WEIGHTS[2] * w2) / SHAPE_WORLEY_NORM;
                let red = (perlin * (WORLEY_EROSION_BASE + WORLEY_EROSION_GAIN * detail)).clamp(0.0, 1.0);
                let index = (y as usize * size as usize + x as usize) * 4;
                fatia[index] = to_unorm(red);
                fatia[index + 1] = to_unorm(w0);
                fatia[index + 2] = to_unorm(w1);
                fatia[index + 3] = to_unorm(w2);
            }
        }
    });
    data
}

/// Detalhe `size³` em `Rgba8Unorm`: R/G/B = Worley em [`DETAIL_FREQUENCIES`]; A = 1.
///
/// # Panics
/// Se `size` for zero.
#[must_use]
pub fn generate_detail(size: u32, seed: u32) -> Vec<u8> {
    assert!(size > 0, "generate_detail: textura vazia");
    let points: [Vec<[f32; 3]>; 3] = [
        build_points(DETAIL_FREQUENCIES[0], seed),
        build_points(DETAIL_FREQUENCIES[1], seed ^ CHANNEL_SEED_B),
        build_points(DETAIL_FREQUENCIES[2], seed ^ CHANNEL_SEED_A),
    ];
    let frequencies = DETAIL_FREQUENCIES;
    let mut data = vec![0u8; (size as usize).pow(3) * 4];
    let inverse = 1.0 / size as f32;
    por_fatia(&mut data, (size as usize).pow(2) * 4, |z, fatia| {
        let z = z as u32;
        for y in 0..size {
            for x in 0..size {
                let p = [(x as f32 + 0.5) * inverse, (y as f32 + 0.5) * inverse, (z as f32 + 0.5) * inverse];
                let index = (y as usize * size as usize + x as usize) * 4;
                for channel in 0..3 {
                    let value = 1.0 - nearest_periodic(p, frequencies[channel], &points[channel]).clamp(0.0, 1.0);
                    fatia[index + channel] = to_unorm(value);
                }
                fatia[index + 3] = 255;
            }
        }
    });
    data
}

/// Curl `size²` em `Rg8Snorm`, normalizado pelo maior módulo (usa toda a faixa [−1, 1]).
///
/// # Panics
/// Se `size` for zero.
#[must_use]
pub fn generate_curl(size: u32, seed: u32) -> Vec<u8> {
    assert!(size > 0, "generate_curl: textura vazia");
    let mut raw = vec![[0.0_f32; 2]; (size as usize).pow(2)];
    let inverse = 1.0 / size as f32;
    let mut peak = 0.0_f32;
    for y in 0..size {
        for x in 0..size {
            let p = [(x as f32 + 0.5) * inverse, (y as f32 + 0.5) * inverse];
            let value = curl_at(p, seed);
            peak = peak.max(value[0].abs()).max(value[1].abs());
            raw[y as usize * size as usize + x as usize] = value;
        }
    }
    let gain = if peak > 0.0 { 1.0 / peak } else { 0.0 };
    let mut data = vec![0u8; (size as usize).pow(2) * 2];
    for (index, value) in raw.iter().enumerate() {
        data[index * 2] = to_snorm(value[0] * gain);
        data[index * 2 + 1] = to_snorm(value[1] * gain);
    }
    data
}

// ---------------------------------------------------------------------------------------------
// Campos de produção compartilhados (uma geração por processo)
// ---------------------------------------------------------------------------------------------

/// Os três volumes de ruído na resolução de produção, prontos para amostragem trilinear.
///
/// `shape` é `SHAPE_SIZE³` `Rgba8Unorm` (8 388 608 B), `detail` é `DETAIL_SIZE³` `Rgba8Unorm`
/// (131 072 B) e `curl` é `CURL_SIZE²` `Rg8Snorm` (32 768 B): 8 552 448 B no total — os mesmos
/// bytes que [`crate::CloudNoise::texture_bytes`] contabiliza na VRAM.
pub struct CloudNoiseFields {
    /// Volume da forma (R = Perlin-Worley; G/B/A = Worley).
    pub shape: Vec<u8>,
    /// Volume do detalhe (R/G/B = Worley; A = 1).
    pub detail: Vec<u8>,
    /// Curl 2D em `Rg8Snorm`.
    pub curl: Vec<u8>,
}

impl CloudNoiseFields {
    /// Gera os três volumes na resolução de produção (custo de boot, ~1,8 s).
    #[must_use]
    pub fn generate() -> Self {
        Self {
            shape: generate_shape(SHAPE_SIZE, SHAPE_SEED),
            detail: generate_detail(DETAIL_SIZE, DETAIL_SEED),
            curl: generate_curl(CURL_SIZE, CURL_SEED),
        }
    }

    /// Amostra trilinear da forma em `p` (período 1,0), como o `sample_cloud_shape` do WGSL.
    #[must_use]
    pub fn sample_shape(&self, p: [f32; 3]) -> [f32; 4] {
        sample_shape(&self.shape, SHAPE_SIZE, p)
    }

    /// Amostra trilinear do detalhe em `p` (período 1,0), como o `sample_cloud_detail` do WGSL.
    #[must_use]
    pub fn sample_detail(&self, p: [f32; 3]) -> [f32; 4] {
        sample_detail(&self.detail, DETAIL_SIZE, p)
    }

    /// Amostra bilinear do curl em `p` (período 1,0), como o `sample_cloud_curl` do WGSL.
    #[must_use]
    pub fn sample_curl(&self, p: [f32; 2]) -> [f32; 2] {
        sample_curl(&self.curl, CURL_SIZE, p)
    }

    /// Bytes dos três volumes (o mesmo número de [`crate::CloudNoise::texture_bytes`]).
    #[must_use]
    pub fn bytes(&self) -> usize {
        self.shape.len() + self.detail.len() + self.curl.len()
    }
}

static PRODUCTION: OnceLock<CloudNoiseFields> = OnceLock::new();

/// Os volumes de produção, gerados na primeira chamada e compartilhados pelo resto do processo.
///
/// A GPU (`CloudNoise::new`) e a referência em CPU (`clouds_cpu::density_at`) leem **os mesmos**
/// bytes: o oráculo da CPU não pode divergir da textura que a GPU amostra.
#[must_use]
pub fn production_fields() -> &'static CloudNoiseFields {
    PRODUCTION.get_or_init(CloudNoiseFields::generate)
}

// ---------------------------------------------------------------------------------------------
// Amostragem trilinear periódica (referência de CPU para o `textureSampleLevel` do WGSL)
// ---------------------------------------------------------------------------------------------

fn wrap_texel(value: i32, size: u32) -> usize {
    value.rem_euclid(size as i32) as usize
}

fn texel(data: &[u8], size: u32, x: usize, y: usize, z: usize, channels: usize) -> [f32; 4] {
    let index = ((z * size as usize + y) * size as usize + x) * channels;
    let scale = 1.0 / 255.0;
    let read = |channel: usize| if channel < channels { data[index + channel] as f32 * scale } else { 1.0 };
    [read(0), read(1), read(2), read(3)]
}

/// Amostra trilinear de um volume `Rgba8Unorm` com contorno periódico nos três eixos.
#[must_use]
pub fn sample_shape(data: &[u8], size: u32, p: [f32; 3]) -> [f32; 4] {
    sample_unorm3(data, size, 4, p)
}

/// Amostra trilinear do detalhe `Rgba8Unorm` com contorno periódico nos três eixos.
#[must_use]
pub fn sample_detail(data: &[u8], size: u32, p: [f32; 3]) -> [f32; 4] {
    sample_unorm3(data, size, 4, p)
}

fn sample_unorm3(data: &[u8], size: u32, channels: usize, p: [f32; 3]) -> [f32; 4] {
    assert!(size > 0 && !data.is_empty(), "sample_unorm3: textura vazia");
    let scale = size as f32;
    let x = p[0] * scale - 0.5;
    let y = p[1] * scale - 0.5;
    let z = p[2] * scale - 0.5;
    let base = [x.floor(), y.floor(), z.floor()];
    let f = [x - base[0], y - base[1], z - base[2]];
    let i = [base[0] as i32, base[1] as i32, base[2] as i32];
    let mut out = [0.0_f32; 4];
    for dz in 0..2 {
        for dy in 0..2 {
            for dx in 0..2 {
                let sx = wrap_texel(i[0] + dx, size);
                let sy = wrap_texel(i[1] + dy, size);
                let sz = wrap_texel(i[2] + dz, size);
                let corner = texel(data, size, sx, sy, sz, channels);
                let wx = if dx == 0 { 1.0 - f[0] } else { f[0] };
                let wy = if dy == 0 { 1.0 - f[1] } else { f[1] };
                let wz = if dz == 0 { 1.0 - f[2] } else { f[2] };
                let weight = wx * wy * wz;
                for (channel, value) in out.iter_mut().enumerate() {
                    *value += corner[channel] * weight;
                }
            }
        }
    }
    out.map(|value| value.clamp(0.0, 1.0))
}

/// Amostra bilinear do curl `Rg8Snorm` com contorno periódico nos dois eixos.
#[must_use]
pub fn sample_curl(data: &[u8], size: u32, p: [f32; 2]) -> [f32; 2] {
    assert!(size > 0 && !data.is_empty(), "sample_curl: textura vazia");
    let scale = size as f32;
    let x = p[0] * scale - 0.5;
    let y = p[1] * scale - 0.5;
    let base = [x.floor(), y.floor()];
    let f = [x - base[0], y - base[1]];
    let i = [base[0] as i32, base[1] as i32];
    let read = |xi: i32, yi: i32| -> [f32; 2] {
        let sx = wrap_texel(xi, size);
        let sy = wrap_texel(yi, size);
        let index = (sy * size as usize + sx) * 2;
        let decode = |byte: u8| (byte as i8) as f32 / 127.0;
        [decode(data[index]), decode(data[index + 1])]
    };
    let c00 = read(i[0], i[1]);
    let c10 = read(i[0] + 1, i[1]);
    let c01 = read(i[0], i[1] + 1);
    let c11 = read(i[0] + 1, i[1] + 1);
    let mut out = [0.0_f32; 2];
    for (channel, value) in out.iter_mut().enumerate() {
        let top = c00[channel] + (c10[channel] - c00[channel]) * f[0];
        let bottom = c01[channel] + (c11[channel] - c01[channel]) * f[0];
        *value = (top + (bottom - top) * f[1]).clamp(-1.0, 1.0);
    }
    out
}

/// FNV-1a 64 de um bloco de bytes (hash de determinismo dos testes).
#[must_use]
pub fn hash_bytes(data: &[u8]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for byte in data {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOL: f32 = 1e-5;

    fn close(a: f32, b: f32) -> bool {
        (a - b).abs() <= TOL
    }

    /// Caso montado à mão: uma única célula periódica (f = 1) com o ponto de feature no centro
    /// `(0,5; 0,5; 0,5)`. A distância de `(0,6; 0,1; 0,2)` é `sqrt(0,26) = 0,5099020…`
    /// (0,1² + 0,4² + 0,3² = 0,01 + 0,16 + 0,09); as imagens periódicas da célula ficam mais longe.
    /// O valor é literal, calculado à mão.
    #[test]
    fn worley_usa_a_distancia_literal_ao_ponto_mais_proximo() {
        let points = [[0.5_f32, 0.5, 0.5]];
        let distance = nearest_periodic([0.6, 0.1, 0.2], 1, &points);
        assert!((distance - 0.509_902).abs() < 1e-6, "distância F1 = {distance}");
    }

    /// O campo é periódico de período 1,0: o valor em `p` e em `p + 1` (nos três eixos) coincide.
    /// Vale para o Perlin, o Worley, o Perlin-Worley, o curl e para a amostra das texturas geradas.
    #[test]
    fn campos_sao_periodicos_em_um() {
        let p = [0.137_f32, 0.421, 0.883];
        let q = [p[0] + 1.0, p[1] + 1.0, p[2] + 1.0];
        assert!(close(perlin01(p, SHAPE_SEED), perlin01(q, SHAPE_SEED)));
        for frequency in SHAPE_FREQUENCIES {
            assert!(
                close(worley_f1(p, frequency, SHAPE_SEED), worley_f1(q, frequency, SHAPE_SEED)),
                "Worley f={frequency}"
            );
        }
        assert!(close(perlin_worley(p, SHAPE_SEED), perlin_worley(q, SHAPE_SEED)));

        let c = [0.237_f32, 0.641];
        let shifted = [c[0] + 1.0, c[1] + 1.0];
        let a = curl_at(c, CURL_SEED);
        let b = curl_at(shifted, CURL_SEED);
        assert!(close(a[0], b[0]) && close(a[1], b[1]), "curl {a:?} != {b:?}");

        let shape = generate_shape(8, SHAPE_SEED);
        let s0 = sample_shape(&shape, 8, p);
        let s1 = sample_shape(&shape, 8, q);
        for channel in 0..4 {
            assert!(close(s0[channel], s1[channel]), "forma canal {channel}: {} != {}", s0[channel], s1[channel]);
        }
        let curl = generate_curl(16, CURL_SEED);
        let t0 = sample_curl(&curl, 16, c);
        let t1 = sample_curl(&curl, 16, shifted);
        assert!(close(t0[0], t1[0]) && close(t0[1], t1[1]), "amostra do curl {t0:?} != {t1:?}");
    }

    /// Faixas: todo canal normalizado fica em [0, 1] e o curl gerado fica em [−1, 1].
    #[test]
    fn valores_ficam_nas_faixas_declaradas() {
        let mut positions = Vec::new();
        for z in 0..6 {
            for y in 0..6 {
                for x in 0..6 {
                    positions.push([0.08 + 0.14 * x as f32, 0.11 + 0.13 * y as f32, 0.07 + 0.15 * z as f32]);
                }
            }
        }
        for p in &positions {
            let perlin = perlin01(*p, SHAPE_SEED);
            assert!((0.0..=1.0).contains(&perlin), "Perlin fora de [0,1]: {perlin}");
            let worley = worley01(*p, SHAPE_FREQUENCIES[0], SHAPE_SEED);
            assert!((0.0..=1.0).contains(&worley), "Worley fora de [0,1]: {worley}");
            let pw = perlin_worley(*p, SHAPE_SEED);
            assert!((0.0..=1.0).contains(&pw), "Perlin-Worley fora de [0,1]: {pw}");
        }
        let shape = generate_shape(8, SHAPE_SEED);
        for p in &positions {
            for channel in sample_shape(&shape, 8, *p) {
                assert!((0.0..=1.0).contains(&channel), "canal da forma fora de [0,1]: {channel}");
            }
        }
        let detail = generate_detail(8, DETAIL_SEED);
        for p in &positions {
            for channel in sample_detail(&detail, 8, *p) {
                assert!((0.0..=1.0).contains(&channel), "canal do detalhe fora de [0,1]: {channel}");
            }
        }
        let curl = generate_curl(16, CURL_SEED);
        for p in &positions {
            let value = sample_curl(&curl, 16, [p[0], p[1]]);
            assert!((-1.0..=1.0).contains(&value[0]), "curl x fora de [−1,1]: {}", value[0]);
            assert!((-1.0..=1.0).contains(&value[1]), "curl y fora de [−1,1]: {}", value[1]);
        }
    }

    /// Três execuções iguais dão o mesmo hash (FNV dos bytes); trocar a semente muda a textura.
    #[test]
    fn tres_execucoes_dao_o_mesmo_hash_e_a_semente_muda() {
        let a = hash_bytes(&generate_shape(8, SHAPE_SEED));
        let b = hash_bytes(&generate_shape(8, SHAPE_SEED));
        let c = hash_bytes(&generate_shape(8, SHAPE_SEED));
        assert_eq!(a, b);
        assert_eq!(b, c);
        assert_ne!(a, hash_bytes(&generate_shape(8, SHAPE_SEED ^ 1)));

        let detail_a = hash_bytes(&generate_detail(8, DETAIL_SEED));
        let detail_b = hash_bytes(&generate_detail(8, DETAIL_SEED));
        assert_eq!(detail_a, detail_b);
        assert_ne!(detail_a, hash_bytes(&generate_detail(8, DETAIL_SEED ^ 1)));

        let curl_a = hash_bytes(&generate_curl(16, CURL_SEED));
        let curl_b = hash_bytes(&generate_curl(16, CURL_SEED));
        assert_eq!(curl_a, curl_b);
        assert_ne!(curl_a, hash_bytes(&generate_curl(16, CURL_SEED ^ 1)));
    }

    /// As texturas de produção têm o tamanho que os formatos do wgpu exigem (bytes exatos).
    #[test]
    fn texturas_de_producao_tem_o_tamanho_dos_formatos() {
        assert_eq!(SHAPE_SIZE, 128);
        assert_eq!(DETAIL_SIZE, 32);
        assert_eq!(CURL_SIZE, 128);
        assert_eq!(generate_shape(SHAPE_SIZE, SHAPE_SEED).len(), 128 * 128 * 128 * 4);
        assert_eq!(generate_detail(DETAIL_SIZE, DETAIL_SEED).len(), 32 * 32 * 32 * 4);
        assert_eq!(generate_curl(CURL_SIZE, CURL_SEED).len(), 128 * 128 * 2);
    }

    /// Os campos compartilhados são gerados uma única vez (`OnceLock`) e somam os mesmos bytes das
    /// três texturas da GPU (8 552 448).
    #[test]
    fn campos_de_producao_sao_unicos_e_somam_os_bytes_das_texturas() {
        let fields = production_fields();
        assert_eq!(fields.bytes(), 8_552_448);
        assert_eq!(fields.bytes(), 8_388_608 + 131_072 + 32_768);
        assert!(std::ptr::eq(production_fields(), fields), "gerou os campos duas vezes");
        // A amostra trilinear periódica coincide com a textura: p e p + 1 dão o mesmo valor.
        let probe = [0.137_f32, 0.421, 0.883];
        let a = fields.sample_shape(probe);
        let b = fields.sample_shape([probe[0] + 1.0, probe[1] + 1.0, probe[2] + 1.0]);
        assert!((a[0] - b[0]).abs() < 1e-5, "forma não periódica: {a:?} vs {b:?}");
    }
}
