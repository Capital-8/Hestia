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

/// Largura do mapa octaédrico do hemisfério superior (texels) — W31.
// fonte: ficha W31 (2026-11-26) — 1024×1024 octaédrico hemisférico elimina polo/anel circular no zênite.
pub const CLOUD_CACHE_WIDTH: u32 = 1024;
/// Altura do mapa octaédrico do hemisfério superior (texels) — W31.
// fonte: ficha W31 (2026-11-26) — mesma contagem de texels (256 blocos de 64² = 64 quadros).
pub const CLOUD_CACHE_HEIGHT: u32 = 1024;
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

/// Converte uma direção normalizada em `(u, v)` octaédrico do hemisfério superior.
///
/// Sem singularidade nem compressão no zênite (`[0, 0, 1] → (0,5, 0,5)`) e sem costura no azimute:
/// os quatro cantos do mapa mapeiam as direções cardeais do horizonte e todas as bordas ficam em
/// `dir.z = 0` (onde `horizon_fade` zera). Direções abaixo do horizonte são projetadas em `z = 0`.
#[must_use]
pub fn direction_to_uv(dir: [f32; 3]) -> [f32; 2] {
    let dir = normalize3(dir);
    let z = dir[2].max(0.0);
    let sum = (dir[0].abs() + dir[1].abs() + z).max(1e-6);
    let ox = dir[0] / sum;
    let oy = dir[1] / sum;
    [(0.5 * (ox + oy) + 0.5).clamp(0.0, 1.0), (0.5 * (ox - oy) + 0.5).clamp(0.0, 1.0)]
}

/// Inversa de [`direction_to_uv`] no hemisfério superior.
#[must_use]
pub fn uv_to_direction(uv: [f32; 2]) -> [f32; 3] {
    let a = uv[0].clamp(0.0, 1.0) * 2.0 - 1.0;
    let b = uv[1].clamp(0.0, 1.0) * 2.0 - 1.0;
    let ox = 0.5 * (a + b);
    let oy = 0.5 * (a - b);
    let oz = (1.0 - ox.abs() - oy.abs()).max(0.0);
    normalize3([ox, oy, oz])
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

/// Captura: o bloco `rect = (x, y, largura, altura)` do cache aparece no quadro? Amostra uma grade de direções do bloco
/// (ampliado em `margin_texels`, para o filtro bilinear da composição e o antisserrilhado) e pergunta a `in_frame` se a
/// direção cai dentro do quadro. `frustum_texels` são texels do cache alcançados por direções
/// dentro do quadro (cantos, bordas, centro): cobrem o caso de um quadro menor que o bloco, onde a grade não acerta.
#[must_use]
pub fn cloud_block_sees(rect: [u32; 4], width: u32, height: u32, margin_texels: u32, in_frame: &dyn Fn([f32; 3]) -> bool, frustum_texels: &[[u32; 2]]) -> bool {
    let x0 = rect[0].saturating_sub(margin_texels);
    let y0 = rect[1].saturating_sub(margin_texels);
    let x1 = (rect[0] + rect[2] + margin_texels).min(width);
    let y1 = (rect[1] + rect[3] + margin_texels).min(height);
    if frustum_texels.iter().any(|t| t[0] >= x0 && t[0] < x1 && t[1] >= y0 && t[1] < y1) {
        return true;
    }
    const GRID: u32 = 12;
    for j in 0..=GRID {
        for i in 0..=GRID {
            let tx = (x0 + (x1 - x0).saturating_sub(1) * i / GRID).min(width.saturating_sub(1));
            let ty = (y0 + (y1 - y0).saturating_sub(1) * j / GRID).min(height.saturating_sub(1));
            if in_frame(texel_to_direction([tx, ty], width, height)) {
                return true;
            }
        }
    }
    false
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
/// anterior de volta em `(u, v)` octaédrico (sem padrão circular nem singularidade no zênite).
/// Espelho de `cloud_uv` no WGSL.
#[must_use]
pub fn reproject_uv(uv: [f32; 2], shift_m: [f32; 2], layer_m: f32) -> [f32; 2] {
    if shift_m[0] * shift_m[0] + shift_m[1] * shift_m[1] <= 1e-8 {
        return uv;
    }
    let dir = uv_to_direction(uv);
    let z = dir[2].clamp(0.0, 1.0);
    let t = (z / 0.08).clamp(0.0, 1.0);
    let horizon_w = t * t * (3.0 - 2.0 * t);
    let eff = [shift_m[0] * horizon_w, shift_m[1] * horizon_w];
    if eff[0] * eff[0] + eff[1] * eff[1] <= 1e-10 {
        return uv;
    }
    let h_len = dir[0].hypot(dir[1]);
    let layer = layer_m.max(1.0);
    let r_slab = layer * h_len / z.max(0.02);
    let dist_xy = r_slab.min(CLOUD_MAX_DISTANCE_M);
    let z_coord = if r_slab > CLOUD_MAX_DISTANCE_M {
        dist_xy * z / h_len.max(1e-4)
    } else {
        layer
    };
    let (ux, uy) = if h_len > 1e-5 { (dir[0] / h_len, dir[1] / h_len) } else { (0.0, 0.0) };
    let p_old = [ux * dist_xy + eff[0], uy * dist_xy + eff[1], z_coord];
    direction_to_uv(p_old)
}

/// Distância máxima usada pela marcha (m) — espelho de `CLOUD_MAX_DISTANCE_M` no WGSL.
#[must_use]
pub const fn max_distance_m() -> f32 {
    CLOUD_MAX_DISTANCE_M
}

/// Amostra bilinear do mapa octaédrico com bordas fixas em `u` e `v` (todas as bordas do mapa são
/// o horizonte em `z = 0`, sem costura interna de azimute). Espelho de `sample_cloud`.
#[must_use]
pub fn sample_bilinear(map: &[[f32; 3]], width: u32, height: u32, uv: [f32; 2]) -> [f32; 3] {
    if width == 0 || height == 0 || map.is_empty() {
        return [0.0; 3];
    }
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

fn canonical_zero(value: f32) -> f32 {
    if value == 0.0 {
        0.0
    } else {
        value
    }
}

/// Centro do mapa de sombra: a câmera encaixada na grade de 256 m (chave de cache estável).
#[must_use]
pub fn shadow_center(camera: [f32; 3]) -> [f32; 2] {
    let snap = |value: f32| canonical_zero((value / CLOUD_SHADOW_CENTER_SNAP_M).round() * CLOUD_SHADOW_CENTER_SNAP_M);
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

/// Junta blocos vizinhos na mesma linha com o mesmo sinal (marcha completa ou reduzida) num retângulo só.
///
/// Cada bloco era um despacho próprio e, gravando na mesma textura, a GPU os executava um de cada vez com
/// ~4 mil invocações — bem abaixo do que ela comporta. O shader calcula cada texel por `block.xy + id`,
/// então o retângulo maior produz exatamente os mesmos valores.
#[must_use]
pub fn merge_row_blocks(blocks: &[[u32; 4]], full: impl Fn(usize) -> bool) -> Vec<([u32; 4], bool)> {
    let mut out: Vec<([u32; 4], bool)> = Vec::with_capacity(blocks.len());
    for (index, &[x, y, w, h]) in blocks.iter().enumerate() {
        let flag = full(index);
        match out.last_mut() {
            Some((rect, last)) if *last == flag && rect[1] == y && rect[3] == h && rect[0] + rect[2] == x => rect[2] += w,
            _ => out.push(([x, y, w, h], flag)),
        }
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
    /// Constrói a chave a partir de um inteiro de 64 bits (cache em disco/testes).
    #[must_use]
    pub const fn from_raw(value: u64) -> Self {
        Self(value)
    }

    /// Valor de 64 bits (depuração/testes).
    #[must_use]
    pub const fn value(self) -> u64 {
        self.0
    }
}

fn mix(hash: &mut u64, value: f32) {
    for byte in canonical_zero(value).to_bits().to_le_bytes() {
        *hash = (*hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
    }
}

/// O que a geração do cache precisa assar: mapa de radiação/transmitância (ambiente e reflexos)
/// e/ou mapa 2D da sombra. Capturas que não usam um deles pulam os blocos correspondentes sem
/// mudar a imagem; a identidade da geração inclui estes interruptores.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CloudCacheFeatures {
    /// Blocos do mapa direcional (radiância/transmitância).
    pub radiance: bool,
    /// Blocos do mapa 2D da sombra.
    pub shadow: bool,
}

impl CloudCacheFeatures {
    /// Os dois mapas (comportamento padrão da prévia e da captura completa).
    pub const ALL: Self = Self { radiance: true, shadow: true };
    /// Nenhum mapa necessário.
    pub const NONE: Self = Self {
        radiance: false,
        shadow: false,
    };

    /// `true` quando ao menos um mapa precisa ser gerado.
    #[must_use]
    pub const fn busy(self) -> bool {
        self.radiance || self.shadow
    }
}

impl Default for CloudCacheFeatures {
    fn default() -> Self {
        Self::ALL
    }
}

fn mix_tag(hash: &mut u64, tag: u32) {
    for byte in tag.to_le_bytes() {
        *hash = (*hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
    }
}

fn cache_key_hash(params: &CloudsParams, lighting: &CloudLighting, steps: u32, light_steps: u32, shadow_center: [f32; 2]) -> u64 {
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
        params.evolution,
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
    // 0.2.9: o céu em camadas muda a chave; desligado não mistura nada (chaves de antes intactas).
    if params.layers.enabled {
        mix(&mut hash, 1.0);
        mix(&mut hash, params.layers.altocumulus);
    }
    hash
}

/// Chave do cache das nuvens: muda só quando sol, nuvens, vento, qualidade ou o centro do mapa de
/// sombra mudam. A translação da câmera (fora da grade de 256 m) **não** entra na chave.
#[must_use]
pub fn cache_key(params: &CloudsParams, lighting: &CloudLighting, steps: u32, light_steps: u32, shadow_center: [f32; 2]) -> CloudCacheKey {
    cache_key_with_features(params, lighting, steps, light_steps, shadow_center, CloudCacheFeatures::ALL)
}

/// Como [`cache_key`], distinguindo as gerações que pulam um mapa: com os dois mapas ligados a
/// chave é exatamente a histórica; com um deles desligado um marcador entra no hash.
#[must_use]
pub fn cache_key_with_features(
    params: &CloudsParams,
    lighting: &CloudLighting,
    steps: u32,
    light_steps: u32,
    shadow_center: [f32; 2],
    features: CloudCacheFeatures,
) -> CloudCacheKey {
    let wisp = render_core::settings::effective_wispiness_value(params.variety, None);
    cache_key_with_features_and_wispiness(params, lighting, steps, light_steps, shadow_center, features, wisp)
}

/// Como [`cache_key_with_features`], incluindo explicitamente o fator `wispiness` (`0` não mistura
/// nada extra, preservando a chave legada; `> 0` diferencia gerações no cache em memória e disco).
#[must_use]
pub fn cache_key_with_features_and_wispiness(
    params: &CloudsParams,
    lighting: &CloudLighting,
    steps: u32,
    light_steps: u32,
    shadow_center: [f32; 2],
    features: CloudCacheFeatures,
    wispiness: f32,
) -> CloudCacheKey {
    let mut hash = cache_key_hash(params, lighting, steps, light_steps, shadow_center);
    if !features.radiance {
        mix_tag(&mut hash, 0x5241_4400);
    }
    if !features.shadow {
        mix_tag(&mut hash, 0x5348_4400);
    }
    let w = wispiness.clamp(0.0, 1.0);
    if w > 0.0 {
        mix_tag(&mut hash, 0x5749_5350);
        mix(&mut hash, w);
    }
    CloudCacheKey(hash)
}

/// Decisão pura "cache atual": a geração guardada tem a chave pedida, o número de passadas pedido,
/// os mesmos mapas e não há trabalho em andamento. Separada de `CloudsGpu` para ser testável sem GPU.
#[must_use]
pub fn cache_is_current(
    cache_key: Option<CloudCacheKey>,
    cache_accum: u32,
    cache_features: CloudCacheFeatures,
    job_active: bool,
    wanted_key: CloudCacheKey,
    wanted_accum: u32,
    wanted_features: CloudCacheFeatures,
) -> bool {
    let wanted_accum = wanted_accum.clamp(1, CLOUD_CACHE_ACCUM_SAMPLES.max(1));
    cache_key == Some(wanted_key) && cache_accum == wanted_accum && cache_features == wanted_features && !job_active
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocos_fundidos_cobrem_os_mesmos_texels_sem_misturar_marchas() {
        let todos = blocks(256, 128, 64);
        let fundidos = merge_row_blocks(&todos, |i| i != 1);
        assert_eq!(
            fundidos,
            vec![
                ([0, 0, 64, 64], true),
                ([64, 0, 64, 64], false),
                ([128, 0, 128, 64], true),
                ([0, 64, 256, 64], true)
            ]
        );
    }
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
            evolution: 0.0,
            layers: crate::clouds_cpu::SkyLayers::default(),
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

    /// Direções cardinais no octaédrico hemisférico: `+Z` no centro `(0,5, 0,5)` e os quatro pontos
    /// cardeais do horizonte nos cantos.
    #[test]
    fn direcao_para_uv_bate_com_os_literais_das_direcoes_cardinais() {
        assert_eq!(direction_to_uv([0.0, 0.0, 1.0]), [0.5, 0.5]);
        assert_eq!(direction_to_uv([1.0, 0.0, 0.0]), [1.0, 1.0]);
        assert_eq!(direction_to_uv([-1.0, 0.0, 0.0]), [0.0, 0.0]);
        assert_eq!(direction_to_uv([0.0, 1.0, 0.0]), [1.0, 0.0]);
        assert_eq!(direction_to_uv([0.0, -1.0, 0.0]), [0.0, 1.0]);
    }

    /// Texel → direção no octaédrico hemisférico (W=8, H=8; texel (0,0) ⇒ uv = (0,0625; 0,0625)).
    /// `a = b = -0,875` ⇒ `ox = -0,875, oy = 0, oz = 0,125` ⇒ `normalize = (-7/sqrt(50), 0, 1/sqrt(50))`.
    #[test]
    fn texel_para_direcao_bate_com_os_literais() {
        let dir = texel_to_direction([0, 0], 8, 8);
        let expected = [-0.989_949_5, 0.0, 0.141_421_36];
        for (actual, literal) in dir.iter().zip(expected) {
            assert!((actual - literal).abs() < 1e-5, "direção {dir:?} vs {expected:?}");
        }
        // Ida e volta direção→texel.
        assert_eq!(direction_to_texel(dir, 8, 8), [0, 0]);
        // Zênite cai no centro geométrico do mapa octaédrico.
        assert_eq!(direction_to_texel([0.0, 0.0, 1.0], 8, 8), [4, 4]);
    }

    /// No octaédrico hemisférico o azimute ±π é diagonal interna contínua e o zênite (0,5; 0,5) é
    /// perfeitamente isotrópico e bilinear sem descontinuidade polar.
    #[test]
    fn amostra_bilinear_nao_tem_costura_no_azimute() {
        const SIDE: u32 = 8;
        let map: Vec<[f32; 3]> = (0..SIDE)
            .flat_map(|y| {
                (0..SIDE).map(move |x| {
                    let dir = texel_to_direction([x, y], SIDE, SIDE);
                    [dir[0], dir[1], dir[2]]
                })
            })
            .collect();
        // Transição pelo azimute ±π (`dir = [-1, 0, 0.3]`): lado +y vs −y na direção do oeste.
        let north_west = sample_bilinear(&map, SIDE, SIDE, direction_to_uv(normalize3([-1.0, 0.001, 0.3])));
        let south_west = sample_bilinear(&map, SIDE, SIDE, direction_to_uv(normalize3([-1.0, -0.001, 0.3])));
        for c in 0..3 {
            assert!((north_west[c] - south_west[c]).abs() < 1e-2, "{north_west:?} vs {south_west:?}");
        }
        // Centro exato (zênite): amostra simétrica média os 4 texels centrais ⇒ `z ≈ 0,98`.
        let zenith = sample_bilinear(&map, SIDE, SIDE, [0.5, 0.5]);
        assert!(zenith[0].abs() < 1e-5 && zenith[1].abs() < 1e-5 && zenith[2] > 0.95, "{zenith:?}");
    }

    /// 1024×1024 com blocos de 64² dá 16×16 = 256 blocos; 16 por quadro fecham em 16 quadros (W31).
    #[test]
    fn numero_de_blocos_por_quadro_bate_com_os_literais() {
        let clouds = blocks(CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT, CLOUD_CACHE_BLOCK);
        assert_eq!(clouds.len(), 256);
        assert_eq!(clouds[0], [0, 0, 64, 64]);
        assert_eq!(clouds[255], [960, 960, 64, 64]);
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

    /// W28-N4 + reprojeção planar 3D no octaédrico hemisférico (W31):
    /// - no zênite `[0,5; 0,5]`, laje a 1 600 m, `shift = [0, 160]` ⇒ `ox = 0, oy = 1/11`, `uv = (0,5454546; 0,4545454)`;
    /// - em `dir = normalize([1, 0, 0,5])` (`uv = [5/6, 5/6]`), ponto na laje `(3200, 0, 1600)`:
    ///   - lateral `+320 m` em `y` ⇒ `ox = 3200/5120 = 0,625`, `oy = 320/5120 = 0,0625` ⇒ `[0,84375; 0,78125]`;
    ///   - radial `+320 m` em `x` ⇒ `ox = 3520/5120 = 0,6875`, `oy = 0` ⇒ `[0,84375; 0,84375]`.
    #[test]
    fn reprojecao_do_cache_bate_com_os_literais() {
        let zenith = reproject_uv([0.5, 0.5], [0.0, 160.0], 1600.0);
        assert!((zenith[0] - 0.545_454_6).abs() < 1e-5, "{zenith:?}");
        assert!((zenith[1] - 0.454_545_4).abs() < 1e-5, "{zenith:?}");
        let mid = direction_to_uv(normalize3([1.0, 0.0, 0.5]));
        let sideways = reproject_uv(mid, [0.0, 320.0], 1600.0);
        assert!((sideways[0] - 0.843_75).abs() < 1e-5, "{sideways:?}");
        assert!((sideways[1] - 0.781_25).abs() < 1e-5, "{sideways:?}");
        let radial = reproject_uv(mid, [320.0, 0.0], 1600.0);
        assert!((radial[0] - 0.843_75).abs() < 1e-5, "{radial:?}");
        assert!((radial[1] - 0.843_75).abs() < 1e-5, "{radial:?}");
        // Horizonte exato (+X ⇒ [1, 1]): ancorado pela atenuação smoothstep(0, 0.08, dir.z).
        assert_eq!(reproject_uv([1.0, 1.0], [0.0, 160.0], 1600.0), [1.0, 1.0]);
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

    /// 0.2.9: o céu em camadas muda a chave do cache (e a quantidade de altocúmulos também); desligado, a chave
    /// é a de antes (o hash é calculado sem os campos novos).
    #[test]
    fn camadas_mudam_a_chave_e_desligadas_nao_mudam() {
        let l = lighting();
        let off = params(0.4);
        let mut on = off;
        on.layers = crate::clouds_cpu::SkyLayers {
            enabled: true,
            altocumulus: 0.2,
        };
        let mut on2 = on;
        on2.layers.altocumulus = 0.6;
        let k = |p: &CloudsParams| cache_key(p, &l, 48, 8, [0.0, 0.0]);
        assert_ne!(k(&off), k(&on));
        assert_ne!(k(&on), k(&on2));
        let mut desligado_com_alto = off;
        desligado_com_alto.layers.altocumulus = 0.9;
        assert_eq!(k(&off), k(&desligado_com_alto), "altocúmulos sem o modo em camadas não entram na chave");
    }

    #[test]
    fn features_desligadas_mudam_a_chave_e_padrao_mantem_a_historica() {
        let p = params(0.4);
        let l = lighting();
        let all = cache_key(&p, &l, 48, 8, [0.0, 0.0]);
        let sem_sombra = cache_key_with_features(&p, &l, 48, 8, [0.0, 0.0], CloudCacheFeatures { radiance: true, shadow: false });
        let sem_radiancia = cache_key_with_features(&p, &l, 48, 8, [0.0, 0.0], CloudCacheFeatures { radiance: false, shadow: true });
        assert_eq!(all, cache_key_with_features(&p, &l, 48, 8, [0.0, 0.0], CloudCacheFeatures::ALL));
        assert_ne!(all, sem_sombra);
        assert_ne!(all, sem_radiancia);
        assert_ne!(sem_sombra, sem_radiancia);
    }

    #[test]
    fn decisao_de_cache_atual_e_pura_e_exige_chave_passadas_mapas_e_ociosidade() {
        let p = params(0.4);
        let l = lighting();
        let key = cache_key(&p, &l, 48, 8, [0.0, 0.0]);
        let other = cache_key(&params(0.5), &l, 48, 8, [0.0, 0.0]);
        assert!(cache_is_current(Some(key), 4, CloudCacheFeatures::ALL, false, key, 4, CloudCacheFeatures::ALL));
        assert!(!cache_is_current(None, 4, CloudCacheFeatures::ALL, false, key, 4, CloudCacheFeatures::ALL));
        assert!(!cache_is_current(
            Some(other),
            4,
            CloudCacheFeatures::ALL,
            false,
            key,
            4,
            CloudCacheFeatures::ALL
        ));
        assert!(!cache_is_current(Some(key), 2, CloudCacheFeatures::ALL, false, key, 4, CloudCacheFeatures::ALL));
        assert!(!cache_is_current(Some(key), 4, CloudCacheFeatures::ALL, true, key, 4, CloudCacheFeatures::ALL));
        assert!(!cache_is_current(
            Some(key),
            4,
            CloudCacheFeatures { radiance: true, shadow: false },
            false,
            key,
            4,
            CloudCacheFeatures::ALL
        ));
    }

    #[test]
    fn cada_campo_relevante_do_parametro_e_da_luz_muda_a_chave() {
        let base = params(0.4);
        let light = lighting();
        let key = cache_key(&base, &light, 96, 12, [0.0, 0.0]);
        let mut p = base;
        p.base_height += 1.0;
        assert_ne!(key, cache_key(&p, &light, 96, 12, [0.0, 0.0]));
        let mut p = base;
        p.thickness += 1.0;
        assert_ne!(key, cache_key(&p, &light, 96, 12, [0.0, 0.0]));
        let mut p = base;
        p.variety += 0.01;
        assert_ne!(key, cache_key(&p, &light, 96, 12, [0.0, 0.0]));
        let mut p = base;
        p.cirrus += 0.01;
        assert_ne!(key, cache_key(&p, &light, 96, 12, [0.0, 0.0]));
        let mut p = base;
        p.evolution += 1.0;
        assert_ne!(key, cache_key(&p, &light, 96, 12, [0.0, 0.0]));
        let mut p = base;
        p.offset[0] += 1.0;
        assert_ne!(key, cache_key(&p, &light, 96, 12, [0.0, 0.0]));
        let mut p = base;
        p.wind_offset[1] += 0.01;
        assert_ne!(key, cache_key(&p, &light, 96, 12, [0.0, 0.0]));
        let mut l = light;
        l.sun_irradiance[0] += 1.0;
        assert_ne!(key, cache_key(&base, &l, 96, 12, [0.0, 0.0]));
        let mut l = light;
        l.sky_irradiance[1] += 1.0;
        assert_ne!(key, cache_key(&base, &l, 96, 12, [0.0, 0.0]));
        let mut l = light;
        l.sky_irradiance_top[2] += 1.0;
        assert_ne!(key, cache_key(&base, &l, 96, 12, [0.0, 0.0]));
        let mut l = light;
        l.ground_irradiance[0] += 1.0;
        assert_ne!(key, cache_key(&base, &l, 96, 12, [0.0, 0.0]));
        assert_ne!(key, cache_key(&base, &light, 96, 8, [0.0, 0.0]));
    }

    #[test]
    fn shadow_center_canoniza_zero_negativo() {
        let neg = shadow_center([-0.1, -0.1, 1.6]);
        let pos = shadow_center([0.1, 0.1, 1.6]);
        assert_eq!(neg[0].to_bits(), 0.0_f32.to_bits());
        assert_eq!(neg[1].to_bits(), 0.0_f32.to_bits());
        assert_eq!(neg[0].to_bits(), pos[0].to_bits());
        let p = params(0.4);
        let l = lighting();
        assert_eq!(cache_key(&p, &l, 48, 8, neg), cache_key(&p, &l, 48, 8, pos));
    }

    #[test]
    fn bloco_visivel_so_quando_a_direcao_cai_no_quadro() {
        // Câmera olhando para o zênite com ±20°: só os blocos do centro do mapa octaédrico aparecem.
        let project = |d: [f32; 3]| d[2] > 0.94;
        let frustum: Vec<[u32; 2]> = vec![direction_to_texel([0.0, 0.0, 1.0], CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT)];
        let blocks = blocks(CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT, CLOUD_CACHE_BLOCK);
        let visible = blocks
            .iter()
            .filter(|b| cloud_block_sees(**b, CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT, 0, &project, &frustum))
            .count();
        assert!(visible >= 1 && visible < blocks.len() / 4, "visíveis: {visible} de {}", blocks.len());
        // Fora do quadro e sem texels do quadro: nada aparece.
        let atras = |_: [f32; 3]| false;
        assert!(!blocks
            .iter()
            .any(|b| cloud_block_sees(*b, CLOUD_CACHE_WIDTH, CLOUD_CACHE_HEIGHT, 0, &atras, &[])));
    }

    #[test]
    fn wispiness_muda_chave_e_zero_preserva_chave_legada() {
        let mut p = params(0.4);
        let l = lighting();
        let k_zero = cache_key_with_features_and_wispiness(&p, &l, 48, 8, [0.0, 0.0], CloudCacheFeatures::ALL, 0.0);
        let k_half = cache_key_with_features_and_wispiness(&p, &l, 48, 8, [0.0, 0.0], CloudCacheFeatures::ALL, 0.5);
        let k_high = cache_key_with_features_and_wispiness(&p, &l, 48, 8, [0.0, 0.0], CloudCacheFeatures::ALL, 0.8);
        assert_ne!(k_zero, k_half);
        assert_ne!(k_half, k_high);
        p.variety = 0.0;
        assert_eq!(
            cache_key(&p, &l, 48, 8, [0.0, 0.0]),
            cache_key_with_features_and_wispiness(&p, &l, 48, 8, [0.0, 0.0], CloudCacheFeatures::ALL, 0.0)
        );
    }
}
