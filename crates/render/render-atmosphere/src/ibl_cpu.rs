//! Referência em CPU do IBL do céu (W15c).
//!
//! Mesma matemática do WGSL (`shaders/ibl.wgsl`), pura e determinística: mapa octaédrico do céu,
//! pré-filtro GGX por mip (`mip = sqrt(r)·5`), mip 6 = irradiância difusa por convolução cosseno e a
//! LUT de BRDF do split-sum. Sem tempo e sem aleatoriedade: o jitter por texel vem de um hash com
//! semente fixa ([`crate::ibl::IBL_SEED`]) e a sequência é Hammersley de baixa discrepância.
//!
//! Convenções: direções **unitárias** no mundo Z-up, radiância linear (cd/m² na ligação), `α = r²`
//! (regra do material), `A`/`B` da LUT no eixo x = `NdotV²` e y = rugosidade
//! (`SPEC-MATERIAIS-PBR §2.3`). É o oráculo dos testes literais e do teste de GPU `#[ignore]`.

use render_raster::brdf::v_smith_ggx_correlated;
use render_raster::octahedral::{oct_decode, oct_encode};

use crate::clouds_cache::direction_to_uv;
use crate::ibl::{GGX_MIP_MAX, IBL_SAMPLE_COUNT, IBL_SEED, PREFILTER_MIPS};

/// Mapa de radiância do céu em octaedro: `size²` texels com a direção do centro de cada um.
#[derive(Debug, Clone, PartialEq)]
pub struct SkyMap {
    size: u32,
    texels: Vec<[f32; 3]>,
}

impl SkyMap {
    /// Mapa a partir dos texels em ordem de linha (`y·size + x`).
    ///
    /// # Panics
    /// Se `size` for zero ou o número de texels não for `size²`.
    #[must_use]
    pub fn new(size: u32, texels: Vec<[f32; 3]>) -> Self {
        assert!(size > 0, "SkyMap: resolução zero");
        assert_eq!(texels.len(), (size * size) as usize, "SkyMap: {} texels para {size}²", texels.len());
        Self { size, texels }
    }

    /// Mapa uniforme de radiância `radiance` em todas as direções.
    #[must_use]
    pub fn uniform(size: u32, radiance: [f32; 3]) -> Self {
        Self {
            size,
            texels: vec![radiance; (size * size) as usize],
        }
    }

    /// Mapa cujo texel `(x, y)` vale `radiance(direção do centro do texel)`.
    #[must_use]
    pub fn from_direction_fn(size: u32, radiance: impl Fn([f32; 3]) -> [f32; 3]) -> Self {
        let mut texels = Vec::with_capacity((size * size) as usize);
        for y in 0..size {
            for x in 0..size {
                texels.push(radiance(direction_of_texel(x, y, size)));
            }
        }
        Self { size, texels }
    }

    /// Resolução do mapa (texels por lado).
    #[must_use]
    pub const fn size(&self) -> u32 {
        self.size
    }

    /// Texels em ordem de linha.
    #[must_use]
    pub fn texels(&self) -> &[[f32; 3]] {
        &self.texels
    }

    /// Texel `(x, y)`.
    #[must_use]
    pub fn texel(&self, x: u32, y: u32) -> [f32; 3] {
        self.texels[(y * self.size + x) as usize]
    }

    /// Amostragem bilinear com clamp de borda, espelho do `textureSampleLevel(..., 0.0)` do WGSL.
    #[must_use]
    pub fn sample(&self, dir: [f32; 3]) -> [f32; 3] {
        let uv = dir_to_uv(dir);
        let size = self.size as f32;
        let fx = uv[0] * size - 0.5;
        let fy = uv[1] * size - 0.5;
        let (x0, y0) = (fx.floor(), fy.floor());
        let (tx, ty) = (fx - x0, fy - y0);
        let (x0, y0) = (x0 as i64, y0 as i64);
        let c00 = self.texel_clamped(x0, y0);
        let c10 = self.texel_clamped(x0 + 1, y0);
        let c01 = self.texel_clamped(x0, y0 + 1);
        let c11 = self.texel_clamped(x0 + 1, y0 + 1);
        let mut out = [0.0; 3];
        for (channel, value) in out.iter_mut().enumerate() {
            let low = c00[channel] + (c10[channel] - c00[channel]) * tx;
            let high = c01[channel] + (c11[channel] - c01[channel]) * tx;
            *value = low + (high - low) * ty;
        }
        out
    }

    fn texel_clamped(&self, x: i64, y: i64) -> [f32; 3] {
        let max = i64::from(self.size) - 1;
        self.texel(x.clamp(0, max) as u32, y.clamp(0, max) as u32)
    }
}

/// Configuração do pré-filtro. `enabled = false` equivale a 0 amostras (cópia do céu).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IblSettings {
    /// Liga o pré-filtro; desligado, cada mip reproduz o céu (efeito zero).
    pub enabled: bool,
    /// Amostras por texel (0 = cópia; default 128, `SPEC-MATERIAIS-PBR §2.3`).
    pub sample_count: u32,
    /// Semente fixa do jitter (determinismo).
    pub seed: u32,
}

impl Default for IblSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            sample_count: IBL_SAMPLE_COUNT,
            seed: IBL_SEED,
        }
    }
}

impl IblSettings {
    /// Pré-filtro desligado: todas as saídas iguais à entrada.
    #[must_use]
    pub const fn disabled() -> Self {
        Self {
            enabled: false,
            sample_count: IBL_SAMPLE_COUNT,
            seed: IBL_SEED,
        }
    }

    /// Amostras efetivas do pré-filtro (0 quando desligado).
    #[must_use]
    pub const fn effective_samples(&self) -> u32 {
        if self.enabled {
            self.sample_count
        } else {
            0
        }
    }
}

/// Dimensão do mip `mip` de uma cadeia com base `base` (`base >> mip`, mínimo 1).
#[must_use]
pub fn mip_size(base: u32, mip: u32) -> u32 {
    base.checked_shr(mip).unwrap_or(0).max(1)
}

/// Rugosidade perceptual do mip: `r = (mip/5)²` (inversa de `mip = sqrt(r)·5`); mip 6 = 1.
#[must_use]
pub fn roughness_for_mip(mip: u32) -> f32 {
    if mip >= GGX_MIP_MAX {
        return 1.0;
    }
    let sqrt_r = mip as f32 / GGX_MIP_MAX as f32;
    sqrt_r * sqrt_r
}

/// Mip que o passe ambiente amostra para uma rugosidade: `round(sqrt(r)·5)` em `0..=5`.
///
/// Rugosidade não finita ou ≤ 0 cai no mip 0 (espelho); > 1 satura no mip 5.
#[must_use]
pub fn mip_from_roughness(roughness: f32) -> u32 {
    if !roughness.is_finite() || roughness <= 0.0 {
        return 0;
    }
    let sqrt_r = roughness.min(1.0).sqrt();
    let mip = (sqrt_r * GGX_MIP_MAX as f32 + 0.5).floor();
    (mip as u32).min(GGX_MIP_MAX)
}

/// Direção (unitária) do centro do texel `(x, y)` de um mapa `size²`.
#[must_use]
pub fn direction_of_texel(x: u32, y: u32, size: u32) -> [f32; 3] {
    let uv = [(x as f32 + 0.5) / size as f32, (y as f32 + 0.5) / size as f32];
    uv_to_dir(uv)
}

/// `uv` em `[0,1]²` → direção unitária (octaedro, convenção de `render_raster::octahedral`).
#[must_use]
pub fn uv_to_dir(uv: [f32; 2]) -> [f32; 3] {
    oct_decode([uv[0] * 2.0 - 1.0, uv[1] * 2.0 - 1.0])
}

/// Direção unitária → `uv` em `[0,1]²`.
#[must_use]
pub fn dir_to_uv(dir: [f32; 3]) -> [f32; 2] {
    let encoded = oct_encode(dir);
    [encoded[0] * 0.5 + 0.5, encoded[1] * 0.5 + 0.5]
}

/// Mapa do **cache de direção** das nuvens (W54) na convenção octaédrica hemisférica de
/// [`crate::clouds_cache`]: radiância RGB e transmitância por direção, mais a escala
/// radiância→working space e o fade de abertura. É o que o `cs_prefilter` amostra para compor
/// `céu · transmitância + radiância · escala` em cada direção do pré-filtro (mip 6 incluso).
///
/// Sem nuvens o chamador passa `None` (o caminho de hoje, bit a bit). Com `fade = 0` a composição
/// devolve o céu intacto; com `fade = 1` é a composição plena do céu.
#[derive(Debug, Clone, PartialEq)]
pub struct CloudIblMap {
    width: u32,
    height: u32,
    radiance: Vec<[f32; 3]>,
    transmittance: Vec<f32>,
    /// Escala radiância física (cd/m²) → working space (`SKY_RADIANCE_TO_WORKING`).
    pub scale: f32,
    /// Fade de abertura das nuvens em `[0, 1]` (0 = céu limpo).
    pub fade: f32,
}

impl CloudIblMap {
    /// Mapa a partir dos texels em ordem de linha (`y·width + x`).
    ///
    /// # Panics
    /// Se `width`/`height` forem zero ou os vetores não tiverem `width·height` texels.
    #[must_use]
    pub fn new(width: u32, height: u32, radiance: Vec<[f32; 3]>, transmittance: Vec<f32>, scale: f32, fade: f32) -> Self {
        assert!(width > 0 && height > 0, "CloudIblMap: resolução zero");
        assert_eq!(
            radiance.len(),
            (width * height) as usize,
            "CloudIblMap: radiância com {} texels para {width}×{height}",
            radiance.len()
        );
        assert_eq!(
            transmittance.len(),
            (width * height) as usize,
            "CloudIblMap: transmitância com {} texels para {width}×{height}",
            transmittance.len()
        );
        Self {
            width,
            height,
            radiance,
            transmittance,
            scale,
            fade,
        }
    }

    /// Mapa uniforme (facilita os testes literais).
    #[must_use]
    pub fn uniform(width: u32, height: u32, radiance: [f32; 3], transmittance: f32, scale: f32, fade: f32) -> Self {
        let count = (width * height) as usize;
        Self::new(width, height, vec![radiance; count], vec![transmittance; count], scale, fade)
    }

    /// Resolução do mapa `(largura, altura)`.
    #[must_use]
    pub const fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    /// Amostra bilinear `(radiância, transmitância)` na direção `dir` (espelho de `sample_cloud` do
    /// WGSL: `direction_to_uv` + bilinear com borda fixa).
    #[must_use]
    pub fn sample(&self, dir: [f32; 3]) -> ([f32; 3], f32) {
        let uv = direction_to_uv(dir);
        (
            sample_rgb(&self.radiance, self.width, self.height, uv),
            sample_scalar(&self.transmittance, self.width, self.height, uv),
        )
    }

    /// Compõe `céu · transmitância + radiância · escala`, com o fade de abertura:
    /// `mix(céu, céu·T + L·escala, fade)`. `fade = 0` devolve `sky` exatamente.
    #[must_use]
    pub fn compose(&self, sky: [f32; 3], dir: [f32; 3]) -> [f32; 3] {
        let (radiance, transmittance) = self.sample(dir);
        let fade = self.fade.clamp(0.0, 1.0);
        [0, 1, 2].map(|channel| {
            let lit = sky[channel] * transmittance + radiance[channel] * self.scale;
            sky[channel] + (lit - sky[channel]) * fade
        })
    }
}

/// Células do bilinear com borda fixa (mesma conta de `clouds_cache::sample_bilinear`).
fn bilinear_cells(width: u32, height: u32, uv: [f32; 2]) -> (u32, u32, u32, u32, f32, f32) {
    let w = i64::from(width);
    let h = i64::from(height);
    let x = uv[0].clamp(0.0, 1.0) * width as f32 - 0.5;
    let y = uv[1].clamp(0.0, 1.0) * height as f32 - 0.5;
    let x0f = x.floor();
    let y0f = y.floor();
    let fx = x - x0f;
    let fy = y - y0f;
    let x0 = (x0f as i64).clamp(0, w - 1);
    let y0 = (y0f as i64).clamp(0, h - 1);
    let x1 = (x0 + 1).clamp(0, w - 1);
    let y1 = (y0 + 1).clamp(0, h - 1);
    (x0 as u32, y0 as u32, x1 as u32, y1 as u32, fx, fy)
}

fn sample_rgb(map: &[[f32; 3]], width: u32, height: u32, uv: [f32; 2]) -> [f32; 3] {
    if width == 0 || height == 0 || map.is_empty() {
        return [0.0; 3];
    }
    let (x0, y0, x1, y1, fx, fy) = bilinear_cells(width, height, uv);
    let at = |x: u32, y: u32| map[(y * width + x) as usize];
    let top = [0, 1, 2].map(|channel| at(x0, y0)[channel] + (at(x1, y0)[channel] - at(x0, y0)[channel]) * fx);
    let bottom = [0, 1, 2].map(|channel| at(x0, y1)[channel] + (at(x1, y1)[channel] - at(x0, y1)[channel]) * fx);
    [0, 1, 2].map(|channel| top[channel] + (bottom[channel] - top[channel]) * fy)
}

fn sample_scalar(map: &[f32], width: u32, height: u32, uv: [f32; 2]) -> f32 {
    if width == 0 || height == 0 || map.is_empty() {
        return 0.0;
    }
    let (x0, y0, x1, y1, fx, fy) = bilinear_cells(width, height, uv);
    let at = |x: u32, y: u32| map[(y * width + x) as usize];
    let top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * fx;
    let bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * fx;
    top + (bottom - top) * fy
}

/// Amostra um texel do mip `mip`: GGX importance-sampled (mips 0..5) ou cosseno (mip 6).
///
/// Com `sample_count = 0` devolve a amostra do céu na direção do texel (efeito zero).
#[must_use]
pub fn prefilter_texel(sky: &SkyMap, mip: u32, x: u32, y: u32, settings: &IblSettings) -> [f32; 3] {
    prefilter_texel_composed(sky, None, mip, x, y, settings)
}

/// Igual a [`prefilter_texel`], mas compõe cada amostra com o cache de nuvens (W54):
/// `céu(direção) · transmitância + radiância · escala`. `clouds = None` mantém a matemática de hoje.
#[must_use]
pub fn prefilter_texel_composed(sky: &SkyMap, clouds: Option<&CloudIblMap>, mip: u32, x: u32, y: u32, settings: &IblSettings) -> [f32; 3] {
    let size = mip_size(sky.size, mip);
    let direction = direction_of_texel(x, y, size);
    let sample_at = |dir: [f32; 3]| match clouds {
        Some(map) => map.compose(sky.sample(dir), dir),
        None => sky.sample(dir),
    };
    let samples = settings.effective_samples();
    if samples == 0 {
        return sample_at(direction);
    }
    let jitter = jitter_for(settings.seed, mip, x, y);
    if mip > GGX_MIP_MAX {
        let mut sum = [0.0; 3];
        for index in 0..samples {
            let xi = hammersley(index, samples, jitter);
            let sample = sample_at(importance_sample_cosine(xi, direction));
            for (accumulated, value) in sum.iter_mut().zip(sample) {
                *accumulated += value;
            }
        }
        return sum.map(|value| value / samples as f32);
    }
    let roughness = roughness_for_mip(mip);
    let alpha = roughness * roughness;
    let mut sum = [0.0; 3];
    let mut weight = 0.0;
    for index in 0..samples {
        let xi = hammersley(index, samples, jitter);
        let half = importance_sample_ggx(xi, direction, alpha);
        let n_dot_h = dot(direction, half);
        let light = [
            2.0 * n_dot_h * half[0] - direction[0],
            2.0 * n_dot_h * half[1] - direction[1],
            2.0 * n_dot_h * half[2] - direction[2],
        ];
        let n_dot_l = dot(direction, light).max(0.0);
        if n_dot_l > 0.0 {
            let sample = sample_at(light);
            for (accumulated, value) in sum.iter_mut().zip(sample) {
                *accumulated += value * n_dot_l;
            }
            weight += n_dot_l;
        }
    }
    if weight > 0.0 {
        sum.map(|value| value / weight)
    } else {
        [0.0; 3]
    }
}

/// Um mip completo (`mip_size`² texels em ordem de linha).
#[must_use]
pub fn prefilter_mip(sky: &SkyMap, mip: u32, settings: &IblSettings) -> Vec<[f32; 3]> {
    prefilter_mip_composed(sky, None, mip, settings)
}

/// Igual a [`prefilter_mip`], compondo cada amostra com o cache de nuvens (W54).
#[must_use]
pub fn prefilter_mip_composed(sky: &SkyMap, clouds: Option<&CloudIblMap>, mip: u32, settings: &IblSettings) -> Vec<[f32; 3]> {
    let size = mip_size(sky.size, mip);
    let mut level = Vec::with_capacity((size * size) as usize);
    for y in 0..size {
        for x in 0..size {
            level.push(prefilter_texel_composed(sky, clouds, mip, x, y, settings));
        }
    }
    level
}

/// Cadeia completa de [`PREFILTER_MIPS`] mips (índice = mip) a partir do mapa do céu.
#[must_use]
pub fn prefilter_chain(sky: &SkyMap, settings: &IblSettings) -> Vec<Vec<[f32; 3]>> {
    prefilter_chain_composed(sky, None, settings)
}

/// Igual a [`prefilter_chain`], compondo o céu com as nuvens em todas as direções amostradas (W54).
#[must_use]
pub fn prefilter_chain_composed(sky: &SkyMap, clouds: Option<&CloudIblMap>, settings: &IblSettings) -> Vec<Vec<[f32; 3]>> {
    (0..PREFILTER_MIPS).map(|mip| prefilter_mip_composed(sky, clouds, mip, settings)).collect()
}

/// Texel da LUT de BRDF: `(A, B)` do split-sum para `NdotV² = (x+0,5)/size` e rugosidade `(y+0,5)/size`.
#[must_use]
pub fn brdf_lut_texel(x: u32, y: u32, size: u32) -> [f32; 2] {
    let dims = size as f32;
    let n_dot_v_sq = (x as f32 + 0.5) / dims;
    let n_dot_v = n_dot_v_sq.sqrt();
    let roughness = (y as f32 + 0.5) / dims;
    let alpha = roughness * roughness;
    let view = [(1.0 - n_dot_v_sq).max(0.0).sqrt(), 0.0, n_dot_v];
    let normal = [0.0, 0.0, 1.0];
    let mut sum_a = 0.0;
    let mut sum_b = 0.0;
    for index in 0..IBL_SAMPLE_COUNT {
        let xi = hammersley(index, IBL_SAMPLE_COUNT, [0.0, 0.0]);
        let half = importance_sample_ggx(xi, normal, alpha);
        let v_dot_h = dot(view, half).max(0.0);
        let light = [
            2.0 * v_dot_h * half[0] - view[0],
            2.0 * v_dot_h * half[1] - view[1],
            2.0 * v_dot_h * half[2] - view[2],
        ];
        let n_dot_l = light[2].max(0.0);
        if n_dot_l > 0.0 {
            let n_dot_h = half[2].max(1e-6);
            let g_vis = 4.0 * n_dot_l * v_smith_ggx_correlated(n_dot_l, n_dot_v, alpha) * v_dot_h / n_dot_h;
            let fc = pow5(1.0 - v_dot_h);
            sum_a += (1.0 - fc) * g_vis;
            sum_b += fc * g_vis;
        }
    }
    [sum_a / IBL_SAMPLE_COUNT as f32, sum_b / IBL_SAMPLE_COUNT as f32]
}

/// LUT de BRDF completa `size²` em ordem de linha (`(A, B)` por texel).
#[must_use]
pub fn brdf_lut(size: u32) -> Vec<[f32; 2]> {
    let mut lut = Vec::with_capacity((size * size) as usize);
    for y in 0..size {
        for x in 0..size {
            lut.push(brdf_lut_texel(x, y, size));
        }
    }
    lut
}

/// Termo especular ambiente da ligação: `mapa(mip(r)) · (F0·A + B)` (`W15-ibl.md`).
///
/// `chain` é a cadeia pré-filtrada de [`prefilter_chain`] (base = `base_size`), `lut` a LUT de
/// [`brdf_lut`] e `size` o lado da LUT. `sample(dir)` é a amostra bilinear do mip escolhido por
/// [`mip_from_roughness`], como o `textureSampleLevel` do `fs_ambient`.
#[must_use]
#[allow(clippy::too_many_arguments)] // espelho 1:1 dos parâmetros do `fs_ambient` (W15/W21)
pub fn ibl_specular_cpu(
    chain: &[Vec<[f32; 3]>],
    base_size: u32,
    lut: &[[f32; 2]],
    lut_size: u32,
    f0: f32,
    roughness: f32,
    n_dot_v: f32,
    dir: [f32; 3],
) -> [f32; 3] {
    let mip = mip_from_roughness(roughness);
    let size = mip_size(base_size, mip);
    let map = SkyMap {
        size,
        texels: chain[mip as usize].clone(),
    };
    let radiance = map.sample(dir);
    let (a, b) = sample_lut(lut, lut_size, n_dot_v.clamp(0.0, 1.0).powi(2), roughness);
    [0, 1, 2].map(|channel| radiance[channel] * (f0 * a + b))
}

/// Bilinear clampado da LUT de BRDF em `(u, v)` normalizados (espelho de `textureSampleLevel`).
fn sample_lut(lut: &[[f32; 2]], size: u32, u: f32, v: f32) -> (f32, f32) {
    let max = size as f32 - 1.0;
    let x = (u * size as f32 - 0.5).clamp(0.0, max);
    let y = (v * size as f32 - 0.5).clamp(0.0, max);
    let (x0, y0) = (x.floor(), y.floor());
    let (tx, ty) = (x - x0, y - y0);
    let (x0, y0) = (x0 as u32, y0 as u32);
    let (x1, y1) = ((x0 + 1).min(size - 1), (y0 + 1).min(size - 1));
    let texel = |x: u32, y: u32| lut[(y * size + x) as usize];
    let interpolate = |channel: usize| {
        let low = texel(x0, y0)[channel] + (texel(x1, y0)[channel] - texel(x0, y0)[channel]) * tx;
        let high = texel(x0, y1)[channel] + (texel(x1, y1)[channel] - texel(x0, y1)[channel]) * tx;
        low + (high - low) * ty
    };
    (interpolate(0), interpolate(1))
}

/// Hash FNV-1a (64 bits) da cadeia inteira, para os testes de determinismo.
#[must_use]
pub fn hash_chain(chain: &[Vec<[f32; 3]>]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for level in chain {
        for texel in level {
            for value in texel {
                for byte in value.to_bits().to_le_bytes() {
                    hash ^= u64::from(byte);
                    hash = hash.wrapping_mul(0x0100_0000_01b3);
                }
            }
        }
    }
    hash
}

/// Luminância linear Rec. 709 de um RGB.
#[must_use]
pub fn luminance(rgb: [f32; 3]) -> f32 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

// ---------------------------------------------------------------------------------------------
// Helpers da mesma matemática do WGSL
// ---------------------------------------------------------------------------------------------

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn fract(value: f32) -> f32 {
    value - value.floor()
}

fn pow5(value: f32) -> f32 {
    let squared = value * value;
    squared * squared * value
}

fn hash_u32(x: u32) -> u32 {
    let mut value = x;
    value ^= value >> 16;
    value = value.wrapping_mul(0x7feb_352d);
    value ^= value >> 15;
    value = value.wrapping_mul(0x846c_a68b);
    value ^= value >> 16;
    value
}

fn hash01(seed: u32) -> f32 {
    (hash_u32(seed) as f32) * (1.0 / 4_294_967_296.0)
}

/// Jitter de Cranley-Patterson por texel e mip (semente fixa; idêntico no WGSL).
fn jitter_for(seed: u32, mip: u32, x: u32, y: u32) -> [f32; 2] {
    let key = seed ^ x.wrapping_mul(0x9e37_79b9) ^ y.wrapping_mul(0x85eb_ca6b) ^ mip.wrapping_mul(0xc2b2_ae3d);
    [hash01(key), hash01(key ^ 0x27d4_eb2f)]
}

fn radical_inverse_vdc(bits: u32) -> f32 {
    let mut value = bits;
    value = value.rotate_right(16);
    value = ((value & 0x5555_5555) << 1) | ((value & 0xaaaa_aaaa) >> 1);
    value = ((value & 0x3333_3333) << 2) | ((value & 0xcccc_cccc) >> 2);
    value = ((value & 0x0f0f_0f0f) << 4) | ((value & 0xf0f0_f0f0) >> 4);
    value = ((value & 0x00ff_00ff) << 8) | ((value & 0xff00_ff00) >> 8);
    (value as f32) * 2.328_306_4e-10
}

fn hammersley(index: u32, count: u32, jitter: [f32; 2]) -> [f32; 2] {
    let base = [index as f32 / count as f32, radical_inverse_vdc(index)];
    [fract(base[0] + jitter[0]), fract(base[1] + jitter[1])]
}

/// Base ortonormal em torno de `n` (mesmo `up` do importance sampling de referência).
fn tangent_to_world(v: [f32; 3], n: [f32; 3]) -> [f32; 3] {
    let up = if n[2].abs() < 0.999 { [0.0, 0.0, 1.0] } else { [1.0, 0.0, 0.0] };
    let t = cross(up, n);
    let length = dot(t, t).sqrt();
    let t = [t[0] / length, t[1] / length, t[2] / length];
    let b = cross(n, t);
    [
        v[0] * t[0] + v[1] * b[0] + v[2] * n[0],
        v[0] * t[1] + v[1] * b[1] + v[2] * n[1],
        v[0] * t[2] + v[1] * b[2] + v[2] * n[2],
    ]
}

fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

fn importance_sample_ggx(xi: [f32; 2], n: [f32; 3], alpha: f32) -> [f32; 3] {
    let a2 = alpha * alpha;
    let phi = 2.0 * std::f32::consts::PI * xi[0];
    let cos_theta = ((1.0 - xi[1]) / (1.0 + (a2 - 1.0) * xi[1])).max(0.0).sqrt();
    let sin_theta = (1.0 - cos_theta * cos_theta).max(0.0).sqrt();
    tangent_to_world([sin_theta * phi.cos(), sin_theta * phi.sin(), cos_theta], n)
}

fn importance_sample_cosine(xi: [f32; 2], n: [f32; 3]) -> [f32; 3] {
    let phi = 2.0 * std::f32::consts::PI * xi[0];
    let cos_theta = (1.0 - xi[1]).max(0.0).sqrt();
    let sin_theta = xi[1].max(0.0).sqrt();
    tangent_to_world([sin_theta * phi.cos(), sin_theta * phi.sin(), cos_theta], n)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ibl::BRDF_LUT_SIZE;

    fn close(actual: f32, expected: f32, tolerance: f32) {
        assert!((actual - expected).abs() <= tolerance, "{actual} ≠ {expected} (±{tolerance})");
    }

    fn level_close(actual: [f32; 3], expected: [f32; 3], tolerance: f32, context: &str) {
        for (channel, value) in actual.iter().zip(expected) {
            assert!((channel - value).abs() <= tolerance, "{context}: {actual:?} ≠ {expected:?} (±{tolerance})");
        }
    }

    #[test]
    fn ceu_uniforme_da_o_mesmo_valor_em_todos_os_mips() {
        // Céu uniforme de radiância L ⇒ todos os mips = L (média ponderada de uma constante).
        let radiance = [3.0, 0.75, 0.25];
        let sky = SkyMap::uniform(32, radiance);
        let chain = prefilter_chain(&sky, &IblSettings::default());
        assert_eq!(chain.len(), PREFILTER_MIPS as usize);
        for (mip, level) in chain.iter().enumerate() {
            let size = mip_size(32, mip as u32);
            assert_eq!(level.len(), (size * size) as usize, "mip {mip}");
            for texel in level {
                level_close(*texel, radiance, 1e-5, &format!("mip {mip}"));
            }
        }
    }

    #[test]
    fn ibl_desligado_copia_a_entrada_em_todos_os_mips() {
        let sky = SkyMap::from_direction_fn(8, |dir| [0.25 + 0.5 * dir[2].max(0.0), 0.5, 1.0]);
        let chain = prefilter_chain(&sky, &IblSettings::disabled());
        // Mip 0 devolve exatamente o céu de entrada (efeito zero).
        for (index, texel) in chain[0].iter().enumerate() {
            level_close(*texel, sky.texels()[index], 1e-6, &format!("texel {index}"));
        }
        // Os mips seguintes reamostram a mesma função do céu, sem pré-filtro.
        for (mip, level) in chain.iter().enumerate().skip(1) {
            let size = mip_size(8, mip as u32);
            for (index, texel) in level.iter().enumerate() {
                let (x, y) = (index as u32 % size, index as u32 / size);
                let expected = sky.sample(direction_of_texel(x, y, size));
                level_close(*texel, expected, 1e-6, &format!("mip {mip} texel {index}"));
            }
        }
    }

    #[test]
    fn radiância_pre_filtrada_fica_entre_o_minimo_e_o_maximo_do_ceu() {
        // Céu de dois tons (1 e 4): a média ponderada nunca sai de [1, 4] (limite de convexidade).
        let sky = SkyMap::from_direction_fn(32, |dir| if dir[2] > 0.5 { [4.0, 4.0, 4.0] } else { [1.0, 1.0, 1.0] });
        for (mip, level) in prefilter_chain(&sky, &IblSettings::default()).iter().enumerate() {
            for texel in level {
                for channel in texel {
                    assert!(*channel >= 1.0 - 1e-6 && *channel <= 4.0 + 1e-6, "mip {mip}: {texel:?} fora de [1, 4]");
                }
            }
        }
    }

    #[test]
    fn contraste_cai_com_a_rugosidade_ate_a_irradiancia_uniforme() {
        let sky = SkyMap::from_direction_fn(32, |dir| if dir[2] > 0.5 { [4.0, 4.0, 4.0] } else { [1.0, 1.0, 1.0] });
        let chain = prefilter_chain(&sky, &IblSettings::default());
        let contrast: Vec<f32> = chain
            .iter()
            .map(|level| {
                let luminances: Vec<f32> = level.iter().map(|texel| luminance(*texel)).collect();
                let max = luminances.iter().copied().fold(f32::NEG_INFINITY, f32::max);
                let min = luminances.iter().copied().fold(f32::INFINITY, f32::min);
                max - min
            })
            .collect();
        // Literais: mip 0 resolve os dois tons (4 − 1) e o mip 6 é 1×1 (contraste 0).
        close(contrast[0], 3.0, 1e-4);
        close(contrast[6], 0.0, 0.0);
        for mip in 1..contrast.len() {
            assert!(
                contrast[mip] <= contrast[mip - 1] + 1e-4,
                "contraste subiu do mip {} ({}) para o mip {mip} ({})",
                mip - 1,
                contrast[mip - 1],
                contrast[mip]
            );
        }
    }

    #[test]
    fn mapeamento_de_rugosidade_para_mip_usa_os_literais_da_spec() {
        // SPEC-MATERIAIS-PBR §2.3: mip = sqrt(r)·5 (7 mips, mip 6 = irradiância).
        close(roughness_for_mip(0), 0.0, 0.0);
        close(roughness_for_mip(1), 0.04, 1e-7);
        close(roughness_for_mip(4), 0.64, 1e-6);
        close(roughness_for_mip(5), 1.0, 0.0);
        close(roughness_for_mip(6), 1.0, 0.0);
        assert_eq!(mip_from_roughness(0.0), 0);
        assert_eq!(mip_from_roughness(0.04), 1);
        assert_eq!(mip_from_roughness(0.25), 3);
        assert_eq!(mip_from_roughness(1.0), 5);
    }

    #[test]
    fn lut_de_brdf_bate_com_os_literais_e_conserva_energia() {
        // Literais calculados fora do código testado (integração de referência em dupla precisão).
        // NdotV = 1, rugosidade ~0 ⇒ espelho branco: A = 1, B = 0.
        let mirror = brdf_lut_texel(63, 0, BRDF_LUT_SIZE);
        close(mirror[0], 1.0, 1e-3);
        close(mirror[1], 0.0, 1e-3);
        // (x = 63, y = 32): NdotV² = 0,9921875 e rugosidade = 0,5078125 ⇒ (0,913959; 0,000037).
        let mid = brdf_lut_texel(63, 32, BRDF_LUT_SIZE);
        close(mid[0], 0.913_959, 2e-3);
        close(mid[1], 0.000_037, 2e-3);
        // (x = 63, y = 63): rugosidade ~1 ⇒ A = 0,318871.
        close(brdf_lut_texel(63, 63, BRDF_LUT_SIZE)[0], 0.318_871, 2e-3);
        // (x = 0, y = 63): rasante (NdotV ≈ 0,088) ⇒ (0,744830; 0,027707).
        let grazing = brdf_lut_texel(0, 63, BRDF_LUT_SIZE);
        close(grazing[0], 0.744_830, 2e-3);
        close(grazing[1], 0.027_707, 2e-3);
        // Conservação: A e B em [0,1] e A + B ≤ 1 (o split-sum não cria energia).
        for y in [0, 16, 32, 48, 63] {
            for x in [0, 16, 32, 48, 63] {
                let texel = brdf_lut_texel(x, y, BRDF_LUT_SIZE);
                assert!(
                    (0.0..=1.0).contains(&texel[0]) && (0.0..=1.0).contains(&texel[1]),
                    "({x},{y}) = {texel:?} fora de [0,1]"
                );
                assert!(texel[0] + texel[1] <= 1.0 + 1e-4, "({x},{y}) soma {:?} > 1", texel[0] + texel[1]);
            }
        }
    }

    #[test]
    fn lut_de_brdf_cresce_com_ndotv_e_cai_com_a_rugosidade() {
        let a = |x: u32, y: u32| brdf_lut_texel(x, y, BRDF_LUT_SIZE)[0];
        // Com rugosidade fixa (y = 32), A cresce do rasante ao normal (0,6855 → 0,9140).
        assert!(a(0, 32) < a(16, 32) && a(16, 32) < a(32, 32) && a(32, 32) < a(63, 32));
        // Com NdotV fixo (x = 63), A cai com a rugosidade (1,0000 → 0,3189).
        assert!(a(63, 0) > a(63, 16) && a(63, 16) > a(63, 32) && a(63, 32) > a(63, 48) && a(63, 48) > a(63, 63));
    }

    #[test]
    fn tres_execucoes_do_mesmo_caso_dao_o_mesmo_hash_e_a_semente_muda() {
        let sky = SkyMap::from_direction_fn(16, |dir| [0.2 + 0.8 * dir[0].abs(), 0.4 + 0.5 * dir[2].max(0.0), 0.6]);
        let settings = IblSettings::default();
        let mut hashes = [0_u64; 3];
        for hash in &mut hashes {
            *hash = hash_chain(&prefilter_chain(&sky, &settings));
        }
        assert_eq!(hashes[0], hashes[1]);
        assert_eq!(hashes[1], hashes[2]);
        assert_ne!(hashes[0], 0);
        let other = IblSettings {
            seed: settings.seed ^ 0x00c0_ffee,
            ..settings
        };
        assert_ne!(hashes[0], hash_chain(&prefilter_chain(&sky, &other)), "a semente não mudou o jitter");
    }

    #[test]
    fn ligacao_especular_usa_o_mip_da_rugosidade_e_a_lut() {
        // Céu uniforme L = 3 em todos os mips; espelho (r = 0, N·V = 1) ⇒ LUT (1; 0) ⇒ L·F0.
        let sky = SkyMap::uniform(32, [3.0, 3.0, 3.0]);
        let chain = prefilter_chain(&sky, &IblSettings::default());
        let lut = brdf_lut(BRDF_LUT_SIZE);
        let mirror = ibl_specular_cpu(&chain, 32, &lut, BRDF_LUT_SIZE, 0.04, 0.0, 1.0, [0.0, 0.0, 1.0]);
        close(mirror[0], 0.12, 2e-3);
        // Rugosidade 1 (mip 5) também é L (céu uniforme); F0 = 1 ⇒ A + B = 0,318871 em (63,63).
        let rough = ibl_specular_cpu(&chain, 32, &lut, BRDF_LUT_SIZE, 1.0, 1.0, 1.0, [0.0, 0.0, 1.0]);
        close(rough[0], 3.0 * 0.318_871, 3e-3);
        // A direção não muda um céu uniforme; a rugosidade muda o mip (round(√r·5)).
        assert_eq!(mip_from_roughness(0.0), 0);
        assert_eq!(mip_from_roughness(1.0), 5);
    }

    #[test]
    fn amostra_do_cache_de_nuvens_bate_com_os_literais_do_octaedro_hemisferico() {
        // 2×2 em ordem de linha: radiância (1, 2 / 3, 4) e transmitância (0,1; 0,2 / 0,3; 0,4).
        let radiance = vec![[1.0, 0.0, 0.0], [2.0, 0.0, 0.0], [3.0, 0.0, 0.0], [4.0, 0.0, 0.0]];
        let transmittance = vec![0.1, 0.2, 0.3, 0.4];
        let map = CloudIblMap::new(2, 2, radiance, transmittance, 1.0, 1.0);
        // +X cai no canto (1,1) do mapa hemisférico (uv = 1,1) ⇒ (4; 0,4).
        let (east, tr_east) = map.sample([1.0, 0.0, 0.0]);
        close(east[0], 4.0, 1e-6);
        close(tr_east, 0.4, 1e-6);
        // Zênite (0,5; 0,5) fica no centro dos quatro texels ⇒ (2,5; 0,25).
        let (zenith, tr_zenith) = map.sample([0.0, 0.0, 1.0]);
        close(zenith[0], 2.5, 1e-6);
        close(tr_zenith, 0.25, 1e-6);
        // +Y cai em (uv = 1,0), entre as linhas: (2 + 4)/2 = 3 e (0,2 + 0,4)/2 = 0,3.
        let (north, tr_north) = map.sample([0.0, 1.0, 0.0]);
        close(north[0], 3.0, 1e-6);
        close(tr_north, 0.3, 1e-6);
    }

    #[test]
    fn composicao_ceu_nuvem_bate_com_os_literais_do_pre_filtro() {
        // Céu uniforme 4; nuvem uniforme L = (0,5; 0,25; 0,125) com T = 0,5 e escala 1.
        let sky = SkyMap::uniform(8, [4.0, 4.0, 4.0]);
        let clouds = CloudIblMap::uniform(2, 2, [0.5, 0.25, 0.125], 0.5, 1.0, 1.0);
        let chain = prefilter_chain_composed(&sky, Some(&clouds), &IblSettings::default());
        // 4·0,5 + 0,5 = 2,5; 4·0,5 + 0,25 = 2,25; 4·0,5 + 0,125 = 2,125.
        for (mip, level) in chain.iter().enumerate() {
            for texel in level {
                level_close(*texel, [2.5, 2.25, 2.125], 1e-5, &format!("mip {mip}"));
            }
        }
        // Fade 0,5: mix(4, 4·0,5 + L, 0,5) = (3,25; 3,125; 3,0625).
        let half = CloudIblMap::uniform(2, 2, [0.5, 0.25, 0.125], 0.5, 1.0, 0.5);
        let half_chain = prefilter_chain_composed(&sky, Some(&half), &IblSettings::default());
        for level in &half_chain {
            for texel in level {
                level_close(*texel, [3.25, 3.125, 3.0625], 1e-5, "fade 0,5");
            }
        }
    }

    #[test]
    fn sem_nuvens_ou_com_fade_zero_a_cadeia_e_identica_a_de_hoje() {
        let sky = SkyMap::from_direction_fn(8, |dir| [0.25 + 0.5 * dir[2].max(0.0), 0.5 + 0.25 * dir[0].abs(), 1.0]);
        let base = prefilter_chain(&sky, &IblSettings::default());
        assert_eq!(
            prefilter_chain_composed(&sky, None, &IblSettings::default()),
            base,
            "None precisa ser o caminho de hoje"
        );
        let hidden = CloudIblMap::uniform(4, 4, [9.0, 8.0, 7.0], 0.25, 1.0, 0.0);
        assert_eq!(
            prefilter_chain_composed(&sky, Some(&hidden), &IblSettings::default()),
            base,
            "fade 0 devolve o céu intacto"
        );
        // Sem nuvem no mapa (L = 0, T = 1) a composição também é exatamente o céu.
        let empty = CloudIblMap::uniform(4, 4, [0.0, 0.0, 0.0], 1.0, 1.0, 1.0);
        assert_eq!(prefilter_chain_composed(&sky, Some(&empty), &IblSettings::default()), base);
    }

    #[test]
    fn borda_numerica_nao_produz_nan_nem_divide_por_zero() {
        // Céu preto: média ponderada exatamente zero (nada de 0/0).
        let black = SkyMap::uniform(8, [0.0, 0.0, 0.0]);
        for mip in 0..PREFILTER_MIPS {
            for texel in prefilter_mip(&black, mip, &IblSettings::default()) {
                assert_eq!(texel, [0.0, 0.0, 0.0], "mip {mip}");
            }
        }
        // Polo −Z do octaedro cai no canto (1,1) e volta finito.
        let pole = oct_decode([1.0, 1.0]);
        assert!(pole.iter().all(|value| value.is_finite()));
        assert!(uv_to_dir([0.0, 0.0]).iter().all(|value| value.is_finite()));
        assert!(uv_to_dir([1.0, 1.0]).iter().all(|value| value.is_finite()));
        // Rugosidade fora do domínio (NaN, negativa, > 1) não escapa do mapeamento de mip.
        assert_eq!(mip_from_roughness(f32::NAN), 0);
        assert_eq!(mip_from_roughness(-1.0), 0);
        assert_eq!(mip_from_roughness(4.0), 5);
    }
}
