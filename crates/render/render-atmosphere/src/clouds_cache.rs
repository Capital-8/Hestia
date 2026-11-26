//! Cache das nuvens por direção (W25a).
//!
//! As nuvens são renderizadas num mapa **equiretangular do hemisfério superior** (1536×384) por
//! blocos ao longo de vários quadros, e a composição amostra por direção do pixel com filtro
//! bilinear (sem costura no azimute 0/2π). A textura anterior continua valendo até a nova ficar
//! pronta; a translação da câmera é ignorada (o Sol, o vento e o domínio das nuvens ficam parados
//! em relação ao mundo). O mapa 2D da sombra no chão (256², ±2 km em torno da câmera) usa a mesma
//! ideia de cache e de blocos, mas é recalculado quando a câmera cruza a célula de 256 m.
//!
//! Este módulo é puro (sem `wgpu`): mapeamento direção↔texel, chave de cache estável, ordem dos
//! blocos, filtro bilinear com contorno periódico no azimute e o fade do horizonte. O WGSL
//! (`shaders/clouds.wgsl`) e o `atmosphere_sky_compose.wgsl` repetem exatamente estas contas; os
//! testes de CPU fixam os literais das duas pontas.

use crate::clouds::{CLOUD_HORIZON_FADE_SIN, CLOUD_MAX_DISTANCE_M};
use crate::clouds_cpu::{normalize3, CloudLighting, CloudsParams};

/// Largura do mapa equiretangular do hemisfério (texels) — `ficha W25a` + calibração W31.
// fonte: ficha W31 (2026-11-25) — 2048×512 dá ~0,175°/texel no azimute e mais nitidez nas bordas.
pub const CLOUD_CACHE_WIDTH: u32 = 2048;
/// Altura do mapa equiretangular: 0 rad no horizonte, π/2 no zênite — `ficha W25a` + warp W31.
// fonte: ficha W31 (2026-11-25) — 512 texels verticais com warp quadrático concentrado no horizonte.
pub const CLOUD_CACHE_HEIGHT: u32 = 512;
/// Lado do bloco do cache (texels). 32×8 = 256 blocos.
pub const CLOUD_CACHE_BLOCK: u32 = 64;
/// Blocos do cache de nuvens por quadro (256/16 = 16 quadros).
// fonte: ficha W31 (2026-11-25) — 16 blocos de 64² por quadro fecham os 256 blocos em 16 quadros.
pub const CLOUD_CACHE_BLOCKS_PER_FRAME: u32 = 16;
/// Passadas de acumulação temporal por geração do cache (4 amostras estratificadas = zero pontilhado).
// fonte: ficha W31 (2026-11-25) — 4 passadas × 16 quadros fecham em 64 quadros sem ruído cinza.
pub const CLOUD_CACHE_ACCUM_SAMPLES: u32 = 4;
/// Lado do mapa 2D da sombra no chão (texels).
pub const CLOUD_SHADOW_SIZE: u32 = 256;
/// Lado do bloco do mapa de sombra. 8×8 = 64 blocos.
pub const CLOUD_SHADOW_BLOCK: u32 = 32;
/// Blocos do mapa de sombra por quadro (64/4 = 16 quadros, igual ao cache de nuvens).
pub const CLOUD_SHADOW_BLOCKS_PER_FRAME: u32 = 4;
/// Alinhamento do uniforme dinâmico (limite mínimo do wgpu para `UNIFORM`).
pub const CLOUD_UNIFORM_STRIDE: u64 = 256;
/// Centralização do mapa de sombra: a câmera é encaixada numa grade de 256 m (cache estável).
pub const CLOUD_SHADOW_CENTER_SNAP_M: f32 = 256.0;
/// Maior número de uniformes gravados num quadro (blocos de nuvem + blocos de sombra).
pub const CLOUD_MAX_UNIFORMS_PER_FRAME: usize = (CLOUD_CACHE_BLOCKS_PER_FRAME + CLOUD_SHADOW_BLOCKS_PER_FRAME) as usize;

const TAU: f32 = 6.283_185_5;

/// Converte uma direção normalizada em `(u, v)` equiretangular do hemisfério superior.
///
/// `u` dá a volta completa no azimute (`0` em −π e `1` em +π, com contorno periódico) e `v` usa
/// `sqrt(clamp(dir.z, 0, 1))` para concentrar texels perto do horizonte (onde ficam a maioria das
/// nuvens). Direções abaixo do horizonte caem no horizonte (`v = 0`).
#[must_use]
pub fn direction_to_uv(dir: [f32; 3]) -> [f32; 2] {
    let dir = normalize3(dir);
    let azimuth = dir[1].atan2(dir[0]);
    let mut u = azimuth / TAU + 0.5;
    if u >= 1.0 {
        u -= 1.0;
    }
    if u < 0.0 {
        u += 1.0;
    }
    let v = dir[2].clamp(0.0, 1.0).sqrt();
    [u, v]
}

/// Inversa de [`direction_to_uv`].
#[must_use]
pub fn uv_to_direction(uv: [f32; 2]) -> [f32; 3] {
    let azimuth = (uv[0] - 0.5) * TAU;
    let v = uv[1].clamp(0.0, 1.0);
    let sin_el = v * v;
    let cos_el = (1.0 - sin_el * sin_el).max(0.0).sqrt();
    let (sin_az, cos_az) = azimuth.sin_cos();
    [cos_el * cos_az, cos_el * sin_az, sin_el]
}

/// Direção do centro do texel `(x, y)` de um mapa `width × height`.
#[must_use]
pub fn texel_to_direction(texel: [u32; 2], width: u32, height: u32) -> [f32; 3] {
    let uv = [(texel[0] as f32 + 0.5) / width.max(1) as f32, (texel[1] as f32 + 0.5) / height.max(1) as f32];
    uv_to_direction(uv)
}

/// Texel que contém a direção `dir` (contorno periódico no azimute).
#[must_use]
pub fn direction_to_texel(dir: [f32; 3], width: u32, height: u32) -> [u32; 2] {
    let uv = direction_to_uv(dir);
    let x = ((uv[0] * width as f32) as u32).min(width.saturating_sub(1));
    let y = ((uv[1] * height as f32) as u32).min(height.saturating_sub(1));
    [x, y]
}

/// Fade do horizonte: `smoothstep(0, sin 3°, dir.z)`. Abaixo de ~3° a nuvem se dissolve no céu.
#[must_use]
pub fn horizon_fade(dir: [f32; 3]) -> f32 {
    let t = (dir[2] / CLOUD_HORIZON_FADE_SIN).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

// spec: SPEC-ATMOSFERA-V2 §4.1 — o mapa de clima é um plano horizontal: deslocar o domínio em `d`
// metros equivale a andar `d` na laje; a direção de onde o mesmo ponto é visto muda por paralaxe.
/// Tangente máxima da elevação usada na reprojeção (tan 80°): evita girar o mapa no zênite, onde o
/// raio encontra a laje muito perto do olho.
pub const CLOUD_REPROJECT_MAX_TAN: f32 = 5.671_281_5;

/// Reprojeção planar 3D do cache de direção para um deslocamento horizontal `shift_m` (metros, mundo
/// Z-up), com a laje a `layer_m` acima do olho (W28-N4 + W31).
///
/// Projeta o raio no plano horizontal `z = layer_m` (limitado a `CLOUD_MAX_DISTANCE_M` no rasante),
/// soma `shift_m` atenuado perto do horizonte (`smoothstep(0, 0.08, dir.z)`) e converte o ponto
/// anterior de volta em `(u, v)`. Funciona em qualquer direção (lateral e radial). Espelho de
/// `cloud_uv` no WGSL.
#[must_use]
pub fn reproject_uv(uv: [f32; 2], shift_m: [f32; 2], layer_m: f32) -> [f32; 2] {
    if shift_m[0] * shift_m[0] + shift_m[1] * shift_m[1] <= 1e-8 {
        return uv;
    }
    let azimuth = (uv[0] - 0.5) * TAU;
    let v = uv[1].clamp(0.0, 1.0);
    let sin_el = v * v;
    let t = (sin_el / 0.08).clamp(0.0, 1.0);
    let horizon_w = t * t * (3.0 - 2.0 * t);
    let eff = [shift_m[0] * horizon_w, shift_m[1] * horizon_w];
    if eff[0] * eff[0] + eff[1] * eff[1] <= 1e-10 {
        return uv;
    }
    let cos_el = (1.0 - sin_el * sin_el).max(0.0).sqrt();
    let (sin_az, cos_az) = azimuth.sin_cos();
    let layer = layer_m.max(1.0);
    let r_slab = layer * cos_el / sin_el.max(0.02);
    let dist_xy = r_slab.min(CLOUD_MAX_DISTANCE_M);
    let z_coord = if r_slab > CLOUD_MAX_DISTANCE_M {
        dist_xy * sin_el / cos_el.max(1e-4)
    } else {
        layer
    };
    let p_old = [dist_xy * cos_az + eff[0], dist_xy * sin_az + eff[1], z_coord];
    direction_to_uv(p_old)
}

/// Distância máxima usada pela marcha (m) — espelho de `CLOUD_MAX_DISTANCE_M` no WGSL.
#[must_use]
pub const fn max_distance_m() -> f32 {
    CLOUD_MAX_DISTANCE_M
}

/// Amostra bilinear do mapa com **contorno periódico em `u`** e borda fixa em `v` (mesma conta do
/// `sample_cloud` do `atmosphere_sky_compose.wgsl`).
#[must_use]
pub fn sample_bilinear(map: &[[f32; 3]], width: u32, height: u32, uv: [f32; 2]) -> [f32; 3] {
    if width == 0 || height == 0 || map.is_empty() {
        return [0.0; 3];
    }
    let w = i64::from(width);
    let h = i64::from(height);
    let x = uv[0] * width as f32 - 0.5;
    let y = uv[1].clamp(0.0, 1.0) * height as f32 - 0.5;
    let x0 = x.floor();
    let y0 = y.floor();
    let fx = x - x0;
    let fy = y - y0;
    let x0 = (x0 as i64).rem_euclid(w);
    let y0 = (y0 as i64).clamp(0, h - 1);
    let x1 = (x0 + 1).rem_euclid(w);
    let y1 = (y0 + 1).clamp(0, h - 1);
    let at = |x: i64, y: i64| -> [f32; 3] { map[(y * w + x) as usize] };
    let top = [0, 1, 2].map(|c| at(x0, y0)[c] + (at(x1, y0)[c] - at(x0, y0)[c]) * fx);
    let bottom = [0, 1, 2].map(|c| at(x0, y1)[c] + (at(x1, y1)[c] - at(x0, y1)[c]) * fx);
    [0, 1, 2].map(|c| top[c] + (bottom[c] - top[c]) * fy)
}

/// Coordenada `(u, v)` de um ponto do chão no mapa de sombra centrado em `center` com `extent` (m).
#[must_use]
pub fn shadow_uv(world: [f32; 3], center: [f32; 2], extent: f32) -> [f32; 2] {
    let extent = extent.max(1.0);
    [(world[0] - center[0]) / extent + 0.5, (world[1] - center[1]) / extent + 0.5]
}

/// Centro do mapa de sombra: a câmera encaixada na grade de 256 m (chave de cache estável).
#[must_use]
pub fn shadow_center(camera: [f32; 3]) -> [f32; 2] {
    let snap = |value: f32| (value / CLOUD_SHADOW_CENTER_SNAP_M).round() * CLOUD_SHADOW_CENTER_SNAP_M;
    [snap(camera[0]), snap(camera[1])]
}

/// Ordem determinística dos blocos `[x, y, largura, altura]` (linha-maior, bordas recortadas).
#[must_use]
pub fn blocks(width: u32, height: u32, block: u32) -> Vec<[u32; 4]> {
    let block = block.max(1);
    let mut out = Vec::new();
    let mut y = 0;
    while y < height {
        let bh = block.min(height - y);
        let mut x = 0;
        while x < width {
            let bw = block.min(width - x);
            out.push([x, y, bw, bh]);
            x += block;
        }
        y += block;
    }
    out
}

/// Quadros necessários para percorrer `total` blocos a `per_frame` por quadro.
#[must_use]
pub const fn frames_to_complete(total: u32, per_frame: u32) -> u32 {
    if per_frame == 0 {
        return u32::MAX;
    }
    total.div_ceil(per_frame)
}

/// Chave estável do cache: sol, nuvens, vento, qualidade e centro do mapa de sombra.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CloudCacheKey(u64);

impl CloudCacheKey {
    /// Valor de 64 bits (depuração/testes).
    #[must_use]
    pub const fn value(self) -> u64 {
        self.0
    }
}

fn mix(hash: &mut u64, value: f32) {
    for byte in value.to_bits().to_le_bytes() {
        *hash = (*hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
    }
}

/// Chave do cache das nuvens: muda só quando sol, nuvens, vento, qualidade ou o centro do mapa de
/// sombra mudam. A translação da câmera (fora da grade de 256 m) **não** entra na chave.
#[must_use]
pub fn cache_key(params: &CloudsParams, lighting: &CloudLighting, steps: u32, light_steps: u32, shadow_center: [f32; 2]) -> CloudCacheKey {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    let sun = normalize3(lighting.sun_direction);
    for value in sun {
        mix(&mut hash, value);
    }
    for value in lighting.sun_irradiance {
        mix(&mut hash, value);
    }
    for value in lighting.sky_irradiance {
        mix(&mut hash, value);
    }
    for value in lighting.sky_irradiance_top {
        mix(&mut hash, value);
    }
    for value in lighting.ground_irradiance {
        mix(&mut hash, value);
    }
    for value in [
        params.base_height,
        params.thickness,
        params.density,
        params.variety,
        params.cirrus,
        params.offset[0],
        params.offset[1],
        params.wind_offset[0],
        params.wind_offset[1],
        steps as f32,
        light_steps as f32,
        shadow_center[0],
        shadow_center[1],
    ] {
        mix(&mut hash, value);
    }
    CloudCacheKey(hash)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clouds::CLOUD_SHADOW_EXTENT_M;

    fn params(density: f32) -> CloudsParams {
        CloudsParams {
            base_height: 1200.0,
            thickness: 800.0,
            density,
            variety: 0.5,
            cirrus: 0.0,
            contrails: 0,
            offset: [0.0, 0.0],
            wind_offset: [0.0, 0.0],
        }
    }

    fn lighting() -> CloudLighting {
        CloudLighting {
            sun_direction: [0.0, 0.0, 1.0],
            sun_irradiance: [150.0, 180.0, 210.0],
            sky_irradiance: [20.0, 30.0, 50.0],
            sky_irradiance_top: [16.0, 24.0, 40.0],
            ground_irradiance: [10.0, 12.0, 13.0],
        }
    }

    /// Direções cardinais com literais de `u`/`v`: +X no meio do mapa, +Y em 3/4, +Z no topo.
    #[test]
    fn direcao_para_uv_bate_com_os_literais_das_direcoes_cardinais() {
        assert_eq!(direction_to_uv([0.0, 0.0, 1.0]), [0.5, 1.0]);
        assert_eq!(direction_to_uv([1.0, 0.0, 0.0]), [0.5, 0.0]);
        assert!((direction_to_uv([0.0, 1.0, 0.0])[0] - 0.75).abs() < 1e-6);
        assert!((direction_to_uv([0.0, -1.0, 0.0])[0] - 0.25).abs() < 1e-6);
        // −X é o azimute π: uv = (1, 0) ou (0, 0) depois do contorno periódico.
        assert_eq!(direction_to_uv([-1.0, 0.0, 0.0]), [0.0, 0.0]);
    }

    /// Texel → direção com literais calculados à mão (W=8, H=4; texel (0,0)).
    /// W31: `v = sqrt(dir.z)` ⇒ `sin(el) = 0,125² = 0,015625` e `cos(el) = 0,99987792`.
    #[test]
    fn texel_para_direcao_bate_com_os_literais() {
        let dir = texel_to_direction([0, 0], 8, 4);
        // u = 0,5/8 = 0,0625 → az = −2,7488936 rad; v = 0,5/4 = 0,125 → sin_el = 0,015625.
        let expected = [-0.923_766_7, -0.382_636_7, 0.015_625];
        for (actual, literal) in dir.iter().zip(expected) {
            assert!((actual - literal).abs() < 1e-5, "direção {dir:?} vs {expected:?}");
        }
        // Ida e volta direção→texel.
        assert_eq!(direction_to_texel(dir, 8, 4), [0, 0]);
        // Zênite cai na última linha e no meio do azimute.
        assert_eq!(direction_to_texel([0.0, 0.0, 1.0], 8, 4), [4, 3]);
    }

    /// A amostra em `u` perto de 0 e perto de 1 coincide: o contorno periódico não deixa costura.
    #[test]
    fn amostra_bilinear_nao_tem_costura_no_azimute() {
        const WIDTH: u32 = 8;
        const HEIGHT: u32 = 1;
        let map: Vec<[f32; 3]> = (0..WIDTH)
            .map(|i| {
                let value = (TAU * (i as f32 + 0.5) / WIDTH as f32).cos();
                [value, value, value]
            })
            .collect();
        let before = sample_bilinear(&map, WIDTH, HEIGHT, [0.999_9, 0.5]);
        let after = sample_bilinear(&map, WIDTH, HEIGHT, [0.000_1, 0.5]);
        assert!((before[0] - after[0]).abs() < 1e-3, "{before:?} vs {after:?}");
        // No meio (u = 0) a interpolação usa os texels 7 e 0: ambos valem cos(0,3927) = 0,92388.
        let middle = sample_bilinear(&map, WIDTH, HEIGHT, [0.0, 0.5]);
        assert!((middle[0] - 0.923_880).abs() < 1e-3, "{middle:?}");
    }

    /// 2048×512 com blocos de 64² dá 32×8 = 256 blocos; 16 por quadro fecham em 16 quadros (W31).
    #[test]
    fn numero_de_blocos_por_quadro_bate_com_os_literais() {
        let clouds = blocks(CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT, CLOUD_CACHE_BLOCK);
        assert_eq!(clouds.len(), 256);
        assert_eq!(clouds[0], [0, 0, 64, 64]);
        assert_eq!(clouds[255], [1984, 448, 64, 64]);
        assert_eq!(frames_to_complete(clouds.len() as u32, CLOUD_CACHE_BLOCKS_PER_FRAME), 16);
        let shadows = blocks(CLOUD_SHADOW_SIZE, CLOUD_SHADOW_SIZE, CLOUD_SHADOW_BLOCK);
        assert_eq!(shadows.len(), 64);
        assert_eq!(frames_to_complete(shadows.len() as u32, CLOUD_SHADOW_BLOCKS_PER_FRAME), 16);
        assert_eq!(CLOUD_MAX_UNIFORMS_PER_FRAME, 20);
        assert!(CLOUD_UNIFORM_STRIDE >= std::mem::size_of::<crate::clouds::CloudsUniform>() as u64);
    }

    /// A chave muda com sol/nuvens/vento/qualidade e fica estável com a câmera na mesma célula.
    #[test]
    fn chave_de_cache_e_estavel_e_sensivel_ao_que_importa() {
        let base = params(0.4);
        let light = lighting();
        let key = cache_key(&base, &light, 96, 12, [0.0, 0.0]);
        assert_ne!(key.value(), 0);
        assert_eq!(key, cache_key(&base, &light, 96, 12, [0.0, 0.0]));
        assert_eq!(key, cache_key(&base, &light, 96, 12, [0.0, 0.0]));
        assert_ne!(key, cache_key(&params(0.5), &light, 96, 12, [0.0, 0.0]));
        let mut wind = base;
        wind.wind_offset = [10.0, 0.0];
        assert_ne!(key, cache_key(&wind, &light, 96, 12, [0.0, 0.0]));
        assert_ne!(key, cache_key(&base, &light, 48, 12, [0.0, 0.0]));
        let mut sun = light;
        sun.sun_direction = [0.1, 0.0, 0.99];
        assert_ne!(key, cache_key(&base, &sun, 96, 12, [0.0, 0.0]));
        // Centro do mapa de sombra: 256 m de salto muda, andar 100 m na mesma célula não.
        assert_eq!(shadow_center([100.0, -100.0, 1.7]), [0.0, 0.0]);
        assert_eq!(shadow_center([210.0, 0.0, 1.7]), [256.0, 0.0]);
        assert_ne!(key, cache_key(&base, &light, 96, 12, [256.0, 0.0]));
    }

    /// Fade do horizonte e projeção do mapa de sombra com literais (W31: alcance 30 km).
    #[test]
    fn fade_do_horizonte_e_projecao_da_sombra_batem_com_os_literais() {
        assert_eq!(horizon_fade([1.0, 0.0, 0.0]), 0.0);
        assert!((horizon_fade([0.0, 0.0, 0.026_167_98]) - 0.5).abs() < 1e-6);
        assert_eq!(horizon_fade([0.0, 0.0, 1.0]), 1.0);
        assert_eq!(max_distance_m(), 30_000.0);
        assert_eq!(shadow_uv([0.0, 0.0, 0.0], [0.0, 0.0], CLOUD_SHADOW_EXTENT_M), [0.5, 0.5]);
        assert_eq!(shadow_uv([2000.0, -2000.0, 0.0], [0.0, 0.0], CLOUD_SHADOW_EXTENT_M), [1.0, 0.0]);
        assert_eq!(shadow_uv([0.0, 2000.0, 0.0], [0.0, 0.0], CLOUD_SHADOW_EXTENT_M), [0.5, 1.0]);
    }

    /// W28-N4 + reprojeção planar 3D W31: em `u = 0,5` e `v = 0,5` (`sin_el = 0,25`, `cos_el = sqrt(15)/4`),
    /// a laje a 1 600 m fica a `r_xy = 6 196,7734 m`; 160 m em `+y` dão `u = 0,5041085` e `v ≈ 0,49992`,
    /// e 160 m radiais em `+x` aproximam a nuvem do horizonte (`v = 0,4940516`).
    #[test]
    fn reprojecao_do_cache_bate_com_os_literais() {
        let shifted = reproject_uv([0.5, 0.5], [0.0, 160.0], 1600.0);
        assert!((shifted[0] - 0.504_108_5).abs() < 1e-5, "{shifted:?}");
        assert!((shifted[1] - 0.499_921_9).abs() < 1e-5, "{shifted:?}");
        // Radial (+x): desliza na direção da vista sem girar o azimute.
        let radial = reproject_uv([0.5, 0.5], [160.0, 0.0], 1600.0);
        assert!((radial[0] - 0.5).abs() < 1e-6, "{radial:?}");
        assert!((radial[1] - 0.494_051_6).abs() < 1e-5, "{radial:?}");
        // Horizonte exato: ancorado pela atenuação smoothstep(0, 0.08, dir.z).
        let horizon = reproject_uv([0.5, 0.0], [0.0, 160.0], 1600.0);
        assert_eq!(horizon, [0.5, 0.0]);
        // Contorno periódico: u = 0 e u = 1 são o mesmo azimute (±π) e dão a mesma amostra.
        let left = reproject_uv([0.0, 0.5], [0.0, 160.0], 1600.0);
        let right = reproject_uv([1.0, 0.5], [0.0, 160.0], 1600.0);
        assert!((left[0] - right[0]).abs() < 1e-6, "{left:?} vs {right:?}");
        assert!((left[1] - right[1]).abs() < 1e-6, "{left:?} vs {right:?}");
        // Deslocamento nulo é identidade.
        assert_eq!(reproject_uv([0.37, 0.8], [0.0, 0.0], 1600.0), [0.37, 0.8]);
    }

    /// W32: uma geração completa do cache leva 64 quadros (16 blocos/quadro sobre 256 blocos =
    /// 16 quadros/passada × 4 passadas de acumulação). É o orçamento que a prévia contínua e o
    /// preparo da captura precisam cobrir.
    #[test]
    fn uma_geracao_do_cache_leva_64_quadros() {
        let blocks = (CLOUD_CACHE_WIDTH / CLOUD_CACHE_BLOCK) * (CLOUD_CACHE_HEIGHT / CLOUD_CACHE_BLOCK);
        assert_eq!(blocks, 256);
        let frames_per_pass = blocks.div_ceil(CLOUD_CACHE_BLOCKS_PER_FRAME);
        assert_eq!(frames_per_pass, 16);
        assert_eq!(frames_per_pass * CLOUD_CACHE_ACCUM_SAMPLES, 64);
    }
}
