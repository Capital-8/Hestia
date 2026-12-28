//! Oráculo e utilitários puros em CPU da grade de sondas DDGI (`ddgi.rs`, W37).
//!
//! Mantém o dimensionamento automático da grade 16×16×8, a codificação octaédrica com borda
//! espelhada, a distribuição esférica de Fibonacci com rotação aleatória determinística, o peso de
//! Chebyshev e o fade na borda do volume — espelhos exatos dos shaders `ddgi_*.wgsl`.

use std::f32::consts::TAU;

use crate::params::{
    DDGI_ATLAS_COLS, DDGI_BACKFACE_THRESHOLD, DDGI_BOUNCE_WARMUP_PASSES, DDGI_DEPTH_TILE, DDGI_EXTERNAL_PROBE_SKY_MIN, DDGI_GRID_X, DDGI_GRID_Y, DDGI_GRID_Z,
    DDGI_INTERIOR_EYE_HEIGHT_M, DDGI_INTERIOR_SPACING_XY_M, DDGI_INTERIOR_SPACING_Z_M, DDGI_IRRAD_TILE, DDGI_MAX_SPACING_M, DDGI_MIN_SPACING_M,
    DDGI_MULTIBOUNCE_GAIN, DDGI_PROBE_SIDE_EPS, DDGI_RELOCATE_MAX_FRAC, DDGI_VOLUME_PAD_XY_M, DDGI_VOLUME_PAD_Z_M,
};

/// Grade cartesiana 3D de sondas em espaço de mundo (Z-up).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DdgiGrid {
    pub origin: [f32; 3],
    pub spacing: [f32; 3],
    pub counts: [u32; 3],
}

impl DdgiGrid {
    /// Total de sondas na grade (`2048` com `16×16×8`).
    #[must_use]
    pub const fn total_probes(&self) -> u32 {
        self.counts[0] * self.counts[1] * self.counts[2]
    }

    /// Ajusta a grade automaticamente ao AABB da cena e à posição da câmera.
    ///
    /// Cenas pequenas e médias (≤ 52,5 m em XY e ≤ 24,5 m em Z já com folga) ficam inteiras
    /// dentro da grade com sondas fixas em mundo (zero cintilação ao andar). Cenas enormes travam
    /// o passo em [`DDGI_MAX_SPACING_M`] e ancoram a grade em múltiplos do passo ao redor da câmera.
    #[must_use]
    pub fn from_scene(bounds: ([f32; 3], [f32; 3]), camera_pos: [f32; 3]) -> Self {
        let counts = [DDGI_GRID_X, DDGI_GRID_Y, DDGI_GRID_Z];
        let valid_bounds = (0..3).all(|c| bounds.0[c].is_finite() && bounds.1[c].is_finite() && bounds.1[c] > bounds.0[c]);
        // spec: ficha W64 §volume — folga vertical de pelo menos um passo nas duas pontas (a face de
        // topo/fundo da cena nunca fica na última camada de sondas). Como o passo é
        // (extensão + 2·folga)/passos, `folga ≥ passo` tem ponto fixo exato `folga = extensão/(passos−2)`.
        let z_spans = (counts[2] - 1) as f32;
        let pad_z = if valid_bounds {
            DDGI_VOLUME_PAD_Z_M.max((bounds.1[2] - bounds.0[2]) / (z_spans - 2.0).max(1.0))
        } else {
            DDGI_VOLUME_PAD_Z_M
        };
        let pads = [DDGI_VOLUME_PAD_XY_M, DDGI_VOLUME_PAD_XY_M, pad_z];

        let mut spacing = [DDGI_MIN_SPACING_M; 3];
        let mut origin = [0.0_f32; 3];
        if valid_bounds {
            for axis in 0..3 {
                let lo = bounds.0[axis] - pads[axis];
                let hi = bounds.1[axis] + pads[axis];
                let extent = (hi - lo).max(0.1);
                let spans = (counts[axis] - 1) as f32;
                let step = (extent / spans).clamp(DDGI_MIN_SPACING_M, DDGI_MAX_SPACING_M);
                spacing[axis] = step;
                let grid_extent = spans * step;
                if extent <= spans * DDGI_MAX_SPACING_M + 1e-4 {
                    let center = 0.5 * (lo + hi);
                    origin[axis] = center - 0.5 * grid_extent;
                } else {
                    let raw_origin = camera_pos[axis] - 0.5 * grid_extent;
                    // Desloca em meio passo para fachadas em coordenadas inteiras não coincidirem com planos de sondas.
                    origin[axis] = ((raw_origin / step).round() + 0.5) * step;
                }
            }
        } else {
            for axis in 0..3 {
                let step = 1.5;
                spacing[axis] = step;
                let grid_extent = (counts[axis] - 1) as f32 * step;
                origin[axis] = ((camera_pos[axis] - 0.5 * grid_extent) / step).round() * step;
            }
        }
        Self { origin, spacing, counts }
    }

    /// Grade para a câmera dada: a da cena inteira (`from_scene`) e, com a câmera dentro de um volume fechado, os eixos
    /// em que a cena inteira deixaria as sondas espaçadas demais passam a uma grade fina ao redor da câmera.
    ///
    /// As sondas da grade fina ficam numa malha fixa em mundo (múltiplos do passo): o mesmo ponto recebe a mesma sonda
    /// qualquer que tenha sido o caminho da câmera até ali.
    #[must_use]
    pub fn for_camera(bounds: ([f32; 3], [f32; 3]), camera_pos: [f32; 3], enclosed: bool) -> Self {
        let mut grid = Self::from_scene(bounds, camera_pos);
        if !enclosed {
            return grid;
        }
        for axis in 0..3 {
            let fine = if axis == 2 { DDGI_INTERIOR_SPACING_Z_M } else { DDGI_INTERIOR_SPACING_XY_M };
            if grid.spacing[axis] <= fine {
                continue;
            }
            grid.spacing[axis] = fine;
            grid.origin[axis] = if axis == 2 {
                ((camera_pos[2] - DDGI_INTERIOR_EYE_HEIGHT_M) / fine + 0.5).floor() * fine - 0.5 * fine
            } else {
                let half = 0.5 * (grid.counts[axis] - 1) as f32 * fine;
                ((camera_pos[axis] - half - 0.5 * fine) / (2.0 * fine)).round() * 2.0 * fine + 0.5 * fine
            };
        }
        grid
    }

    /// Posição base `(x, y, z)` da sonda `index` no mundo.
    #[must_use]
    pub fn probe_position(&self, index: u32) -> [f32; 3] {
        let gx = self.counts[0];
        let gy = self.counts[1];
        let pz = index / (gx * gy);
        let rem = index - pz * gx * gy;
        let py = rem / gx;
        let px = rem - py * gx;
        [
            self.origin[0] + px as f32 * self.spacing[0],
            self.origin[1] + py as f32 * self.spacing[1],
            self.origin[2] + pz as f32 * self.spacing[2],
        ]
    }
}

/// Peso do histórico da irradiância de uma sonda que já recebeu `prev_count` passadas (teto `cap`).
#[must_use]
pub fn probe_history_weight(prev_count: f32, cap: f32) -> f32 {
    let weight = if prev_count < DDGI_BOUNCE_WARMUP_PASSES {
        (prev_count / (prev_count + 1.0)).min(0.35)
    } else {
        let counted = prev_count - DDGI_BOUNCE_WARMUP_PASSES;
        counted / (counted + 1.0)
    };
    weight.min(cap)
}

/// Escolha estratificada de luzes proporcional à contribuição sem sombra: devolve `(índice, fator)`; a soma de
/// `fator × contribuição` é um estimador sem viés da soma completa. Espelho do laço de `ddgi_trace.wgsl`.
#[must_use]
pub fn select_probe_lights(weights: &[f32], samples: u32, u: f32) -> Vec<(usize, f32)> {
    let total: f32 = weights.iter().sum();
    let lit = weights.iter().filter(|w| **w > 0.0).count() as u32;
    if total <= 0.0 {
        return Vec::new();
    }
    if lit <= samples {
        return (0..weights.len()).filter(|i| weights[*i] > 0.0).map(|i| (i, 1.0)).collect();
    }
    let step = total / samples as f32;
    let mut next = u * step;
    let mut taken = 0_u32;
    let mut acc = 0.0_f32;
    let mut out = Vec::new();
    for (i, &w) in weights.iter().enumerate() {
        acc += w;
        let mut hits = 0_u32;
        while taken < samples && next < acc {
            hits += 1;
            taken += 1;
            next += step;
        }
        if hits > 0 {
            out.push((i, hits as f32 * step / w));
        }
    }
    out
}

fn sign_not_zero(v: f32) -> f32 {
    if v >= 0.0 {
        1.0
    } else {
        -1.0
    }
}

/// Direção unitária → coordenada octaédrica em `[-1, 1]²`.
#[must_use]
pub fn oct_encode(dir: [f32; 3]) -> [f32; 2] {
    let sum = (dir[0].abs() + dir[1].abs() + dir[2].abs()).max(1e-8);
    let mut ox = dir[0] / sum;
    let mut oy = dir[1] / sum;
    if dir[2] < 0.0 {
        let nx = (1.0 - oy.abs()) * sign_not_zero(ox);
        let ny = (1.0 - ox.abs()) * sign_not_zero(oy);
        ox = nx;
        oy = ny;
    }
    [ox, oy]
}

/// Coordenada octaédrica em `[-1, 1]²` → direção unitária.
#[must_use]
pub fn oct_decode(e: [f32; 2]) -> [f32; 3] {
    let mut x = e[0];
    let mut y = e[1];
    let z = 1.0 - x.abs() - y.abs();
    if z < 0.0 {
        let nx = (1.0 - y.abs()) * sign_not_zero(x);
        let ny = (1.0 - x.abs()) * sign_not_zero(y);
        x = nx;
        y = ny;
    }
    let len = (x * x + y * y + z * z).sqrt().max(1e-8);
    [x / len, y / len, z / len]
}

/// UV no atlas de irradiância ou profundidade para `probe_index` e direção unitária `dir`.
#[must_use]
pub fn probe_atlas_uv(probe_index: u32, dir: [f32; 3], inner_size: u32, tile_size: u32, cols: u32, rows: u32) -> [f32; 2] {
    let oct = oct_encode(dir);
    let col = probe_index % cols;
    let row = probe_index / cols;
    let u_in_tile = 1.0 + (oct[0] * 0.5 + 0.5) * inner_size as f32;
    let v_in_tile = 1.0 + (oct[1] * 0.5 + 0.5) * inner_size as f32;
    let atlas_w = (cols * tile_size) as f32;
    let atlas_h = (rows * tile_size) as f32;
    [
        (col as f32 * tile_size as f32 + u_in_tile) / atlas_w,
        (row as f32 * tile_size as f32 + v_in_tile) / atlas_h,
    ]
}

/// `i`-ésima direção da espiral esférica de Fibonacci para `count` raios (uniforme na esfera).
#[must_use]
pub fn spherical_fibonacci(index: u32, count: u32) -> [f32; 3] {
    let n = count.max(1) as f32;
    let phi_golden = 0.618_034;
    let phi = TAU * ((index as f32 * phi_golden).fract());
    let z = 1.0 - (2.0 * index as f32 + 1.0) / n;
    let r = (1.0 - z * z).max(0.0).sqrt();
    let (s, c) = phi.sin_cos();
    [c * r, s * r, z]
}

fn hash_unit(seed: u32) -> f32 {
    let mut x = seed;
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    x as f32 * (1.0 / 4_294_967_296.0)
}

/// Quatérnio de rotação uniforme em `SO(3)` determinístico pela semente do quadro (Shoemake).
#[must_use]
pub fn random_rotation_quat(seed: u32) -> [f32; 4] {
    let u1 = hash_unit(seed.wrapping_mul(3).wrapping_add(1));
    let u2 = TAU * hash_unit(seed.wrapping_mul(3).wrapping_add(2));
    let u3 = TAU * hash_unit(seed.wrapping_mul(3).wrapping_add(3));
    let sq1 = (1.0 - u1).max(0.0).sqrt();
    let sq2 = u1.max(0.0).sqrt();
    [sq1 * u2.sin(), sq1 * u2.cos(), sq2 * u3.sin(), sq2 * u3.cos()]
}

/// Aplica rotação de quatérnio `(x, y, z, w)` sobre `v`.
#[must_use]
pub fn rotate_by_quat(v: [f32; 3], q: [f32; 4]) -> [f32; 3] {
    let qv = [q[0], q[1], q[2]];
    let qw = q[3];
    let uv = [qv[1] * v[2] - qv[2] * v[1], qv[2] * v[0] - qv[0] * v[2], qv[0] * v[1] - qv[1] * v[0]];
    let uuv = [qv[1] * uv[2] - qv[2] * uv[1], qv[2] * uv[0] - qv[0] * uv[2], qv[0] * uv[1] - qv[1] * uv[0]];
    [
        v[0] + 2.0 * (qw * uv[0] + uuv[0]),
        v[1] + 2.0 * (qw * uv[1] + uuv[1]),
        v[2] + 2.0 * (qw * uv[2] + uuv[2]),
    ]
}

/// Teste unilateral de Chebyshev (DDGI §3.2): bloqueia vazamento através de paredes entre o ponto e a sonda.
#[must_use]
pub fn chebyshev_weight(mean_dist: f32, mean_dist2: f32, dist_to_probe: f32) -> f32 {
    if dist_to_probe <= mean_dist {
        return 1.0;
    }
    let variance = (mean_dist2 - mean_dist * mean_dist).max(1e-5);
    let delta = dist_to_probe - mean_dist;
    let cheb = variance / (variance + delta * delta);
    (cheb * cheb * cheb).clamp(0.0, 1.0)
}

/// Peso suave de frente (evita que sondas atrás da superfície contribuam, sem corte duro).
#[must_use]
pub fn smooth_backface_weight(dir_to_probe: [f32; 3], surface_normal: [f32; 3]) -> f32 {
    let dot = dir_to_probe[0] * surface_normal[0] + dir_to_probe[1] * surface_normal[1] + dir_to_probe[2] * surface_normal[2];
    let t = (dot * 0.5 + 0.5).clamp(0.0, 1.0);
    t * t + 0.02
}

/// Mistura suave (0 fora do volume → 1 dentro) para evitar costura na fronteira da grade.
#[must_use]
pub fn grid_fade(grid: &DdgiGrid, world_pos: [f32; 3]) -> f32 {
    let mut weight = 1.0_f32;
    for (pos, (origin, (spacing, count))) in world_pos.iter().zip(grid.origin.iter().zip(grid.spacing.iter().zip(grid.counts.iter()))) {
        let local = (pos - origin) / spacing;
        let max_coord = (count - 1) as f32;
        if local <= 0.0 || local >= max_coord {
            return 0.0;
        }
        let dist_edge = local.min(max_coord - local).clamp(0.0, 1.0);
        weight = weight.min(dist_edge);
    }
    weight
}

/// Ganho efetivo do multi-rebote respeitando conservação de energia (`albedo * gain < 1`).
#[must_use]
pub const fn multibounce_effective_gain(albedo: f32) -> f32 {
    albedo * DDGI_MULTIBOUNCE_GAIN
}

/// Sonda de entrada do espelho da composição (`ddgi_composite.wgsl::eval_ddgi`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ProbeSample {
    /// Posição de mundo da sonda (base da grade + deslocamento de realocação).
    pub position: [f32; 3],
    /// Irradiância linear `E/π` (já fora da curva γ).
    pub irradiance: [f32; 3],
    /// Momentos `E[d], E[d²]` do atlas de profundidade na direção da amostra.
    pub depth_moments: [f32; 2],
    /// Alfa do atlas de profundidade na direção da amostra: visibilidade do céu da sonda (ficha W70).
    /// Decide se a sonda é externa (ficha W73 rodada 2, [`external_probe_blocked`]).
    pub sky_visibility: f32,
    /// `probe_offsets.w > 0.5` no shader (só fica `false` a sonda presa que não conseguiu escapar).
    pub active: bool,
}

/// Sonda **externa barrada** (ficha W73 rodada 2): vê céu em mais de [`DDGI_EXTERNAL_PROBE_SKY_MIN`] da esfera e a
/// face entre ela e o ponto a barra (`dist > E[d]`). O Chebyshev deixa uma cauda `cheb³` mesmo para o ponto atrás de
/// uma face fina (telhado, parede, laje), e a luz de céu/sol é centenas de vezes a do interior: onde as sondas internas
/// são rejeitadas (quina parede/telhado, pé da parede) a média normalizada ficava toda com a cauda da sonda de fora
/// (faixa clara). Essa sonda tem peso zero e não entra no piso de emergência.
#[must_use]
pub fn external_probe_blocked(dist_to_probe: f32, mean_dist: f32, sky_visibility: f32) -> bool {
    dist_to_probe > mean_dist && sky_visibility > DDGI_EXTERNAL_PROBE_SKY_MIN
}

// spec: ficha W37 §composição — piso de variância do teste de Chebyshev (0,012), igual ao WGSL.
const COMPOSITE_CHEBYSHEV_VARIANCE_FLOOR: f32 = 0.012;
// spec: ficha W37 §composição — suavização das sondas com pouco peso (0,12), igual ao WGSL.
const COMPOSITE_CRUSH: f32 = 0.12;
// spec: ficha W37 §composição — peso abaixo do qual a sonda não entra na soma (1e-5), igual ao WGSL.
const COMPOSITE_WEIGHT_EPS: f32 = 1e-5;

fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Peso de lado da sonda (ficha W73): espelho de `ddgi_probe_side` do `ddgi_composite.wgsl`.
///
/// `side_cos` é `dot(direção ao ponto → sonda, normal geométrica)`: `≥ +EPS` é a sonda na frente da face (peso 1),
/// `≤ −EPS` é a sonda atrás (peso 0). A W64/W70 usava `(cos + 0,15)/0,20`, que aceitava a sonda atrás da parede até
/// ~8,6° e deixava o céu externo vazar pela quina parede/piso e parede/telhado. O `smoothstep` mantém a transição
/// suave na tangente.
#[must_use]
pub fn probe_side_weight(side_cos: f32) -> f32 {
    let t = ((side_cos + DDGI_PROBE_SIDE_EPS) / (2.0 * DDGI_PROBE_SIDE_EPS)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Espelho da composição de 8 sondas do `ddgi_composite.wgsl` (sem GPU).
///
/// `probes` vêm na ordem `i = x + 2y + 4z` da célula que contém `sample_pos` (já com o viés do
/// shader). Aplica peso trilinear, janela de frente (`plane_gate`), peso de costas, Chebyshev,
/// `crush` e normalização. Quando o peso final de todas some, usa a média das sondas **de frente**
/// (sem o Chebyshev, a luz rebatida do lado de dentro da laje); sem nenhuma, devolve `sky_fallback`
/// (o preenchimento SH de céu) em vez de preto — é a regra que impede a face de baixo de apagar.
///
/// Atalho com o céu aberto (`sky_visibility = 1`, o mesmo de [`sky_fallback`] sem oclusão): é o
/// caminho externo e o que os testes de W37/W64 exercitam.
#[must_use]
pub fn composite_irradiance(
    sample_pos: [f32; 3],
    normal: [f32; 3],
    geom_normal: [f32; 3],
    grid: &DdgiGrid,
    probes: &[ProbeSample; 8],
    sky_fallback: [f32; 3],
) -> [f32; 3] {
    composite_irradiance_sky(sample_pos, normal, geom_normal, grid, probes, sky_fallback, 1.0)
}

/// Como [`composite_irradiance`], com a visibilidade do céu do frame no piso de preenchimento.
///
/// Ficha W66: o preenchimento SH de céu entrava **sem oclusão** em todo pixel sem sonda válida; num
/// interior fechado isso vira luz ambiente constante (véu). `sky_visibility` (1 no exterior, 0,12
/// num cômodo fechado) multiplica só esse piso — as sondas já vêm ocluídas pela geometria.
#[must_use]
pub fn composite_irradiance_sky(
    sample_pos: [f32; 3],
    normal: [f32; 3],
    geom_normal: [f32; 3],
    grid: &DdgiGrid,
    probes: &[ProbeSample; 8],
    sky_fallback: [f32; 3],
    sky_visibility: f32,
) -> [f32; 3] {
    let rel: [f32; 3] = std::array::from_fn(|axis| (sample_pos[axis] - grid.origin[axis]) / grid.spacing[axis]);
    let base: [i32; 3] = std::array::from_fn(|axis| (rel[axis].floor() as i32).clamp(0, grid.counts[axis] as i32 - 2));
    let alpha: [f32; 3] = std::array::from_fn(|axis| (rel[axis] - base[axis] as f32).clamp(0.0, 1.0));
    let mut sum = [0.0_f32; 3];
    let mut sum_w = 0.0_f32;
    let mut front_sum = [0.0_f32; 3];
    let mut front_w = 0.0_f32;
    for (i, probe) in probes.iter().enumerate() {
        if !probe.active {
            continue;
        }
        let off = [(i & 1) as u32, ((i >> 1) & 1) as u32, ((i >> 2) & 1) as u32];
        let trilinear = (0..3).map(|axis| if off[axis] == 1 { alpha[axis] } else { 1.0 - alpha[axis] }).product::<f32>();
        let to_probe = [
            probe.position[0] - sample_pos[0],
            probe.position[1] - sample_pos[1],
            probe.position[2] - sample_pos[2],
        ];
        let dist = dot3(to_probe, to_probe).sqrt().max(1e-4);
        let dir_to_probe = [to_probe[0] / dist, to_probe[1] / dist, to_probe[2] / dist];
        // W73: sonda do outro lado da face não contribui (a janela de +0,15 da W64 aceitava até ~8,6° atrás).
        let plane_gate = probe_side_weight(dot3(dir_to_probe, geom_normal));
        let smooth_back = (dot3(dir_to_probe, normal) * 0.5 + 0.5).max(0.0);
        let gate = smooth_back * smooth_back * plane_gate;
        let mut w = gate;
        let external_blocked = external_probe_blocked(dist, probe.depth_moments[0], probe.sky_visibility);
        let front_weight = if external_blocked { 0.0 } else { gate * trilinear };
        if front_weight > 1e-6 {
            for (axis, channel) in front_sum.iter_mut().enumerate() {
                *channel += probe.irradiance[axis] * front_weight;
            }
            front_w += front_weight;
        }
        if external_blocked {
            continue;
        }
        if dist > probe.depth_moments[0] {
            let variance = (probe.depth_moments[1] - probe.depth_moments[0] * probe.depth_moments[0]).max(COMPOSITE_CHEBYSHEV_VARIANCE_FLOOR);
            let delta = dist - probe.depth_moments[0];
            let cheb = variance / (variance + delta * delta);
            w *= cheb * cheb * cheb;
        }
        if w < COMPOSITE_CRUSH {
            w *= w / COMPOSITE_CRUSH;
        }
        w *= trilinear;
        if w <= COMPOSITE_WEIGHT_EPS {
            continue;
        }
        for (axis, channel) in sum.iter_mut().enumerate() {
            *channel += probe.irradiance[axis] * w;
        }
        sum_w += w;
    }
    if sum_w <= 1e-6 {
        if front_w > 1e-6 {
            return [front_sum[0] / front_w, front_sum[1] / front_w, front_sum[2] / front_w];
        }
        let visibility = sky_visibility.clamp(0.0, 1.0);
        return [sky_fallback[0] * visibility, sky_fallback[1] * visibility, sky_fallback[2] * visibility];
    }
    [sum[0] / sum_w, sum[1] / sum_w, sum[2] / sum_w]
}

/// Visibilidade do céu de **uma sonda** (ficha W70): fração das direções amostradas que escapam para o
/// céu sem acertar geometria. Espelha a contagem do `cs_ddgi_depth` (`rad_dist.w = DDGI_MAX_DIST_M` no
/// miss de céu) e é gravada no alfa do atlas de profundidade.
///
/// A fração é uniforme na esfera (as direções de Fibonacci são uniformes), então não depende da normal:
/// uma sonda perto da janela vê o céu por ela em algumas direções e uma sonda no fundo do cômodo quase
/// nenhuma. É a visibilidade que a W66 tentava aproximar com um único fator de 12 % para o frame todo.
#[must_use]
pub fn probe_sky_visibility(sky_rays: u32, total_rays: u32) -> f32 {
    if total_rays == 0 {
        return 0.0;
    }
    (sky_rays.min(total_rays) as f32 / total_rays as f32).clamp(0.0, 1.0)
}

/// Visibilidade do céu **por pixel** (fichas W70/W73): média das oito sondas da célula com o mesmo peso geométrico
/// da composição — trilinear × lado × Chebyshev × `crush` — e o mesmo descarte de sonda inativa. A W70 usava só o
/// trilinear, então uma sonda externa que via céu contaminava a visibilidade de um pixel interno mesmo quando o
/// Chebyshev já a tinha rejeitado para a irradiância (ficha W73). `None` quando nenhuma sonda contribui: aí o
/// chamador usa o fator do frame (`frame.lighting.y`), o piso de segurança da W66 para pixels sem sondas.
#[must_use]
pub fn interpolate_probe_sky(probe_visibility: &[f32; 8], weights: &[f32; 8], active: &[bool; 8]) -> Option<f32> {
    let mut sum = 0.0_f32;
    let mut weight = 0.0_f32;
    for i in 0..8 {
        if !active[i] {
            continue;
        }
        let w = weights[i].max(0.0);
        sum += probe_visibility[i].clamp(0.0, 1.0) * w;
        weight += w;
    }
    (weight > 1e-6).then(|| (sum / weight).clamp(0.0, 1.0))
}

/// Resultado da realocação de uma sonda presa em geometria (`ddgi_update.wgsl`, thread 0 do tile).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ProbeRelocation {
    /// Deslocamento somado à posição base da sonda (m).
    pub offset: [f32; 3],
    /// `false` só quando a sonda não conseguiu atravessar a face de costas mais próxima.
    pub active: bool,
}

/// Espelho da realocação de sonda do `ddgi_update.wgsl`.
///
/// `rays` são os acertos do traço no formato `[dir.x, dir.y, dir.z, d]`, com `d < 0` para face de
/// costas (`d = -0,2 · distância`) como em `ddgi_trace.wgsl`. A sonda com mais de
/// [`DDGI_BACKFACE_THRESHOLD`] de costas anda na direção da face de costas mais próxima o suficiente
/// para **atravessá-la** (`distância + min_front`) — o espaço livre fica do outro lado; o passo é
/// limitado a ±[`DDGI_RELOCATE_MAX_FRAC`] do espaçamento. Se o limite do passo não chega a atravessar
/// a face, a sonda continua inativa (aí não há substituta confiável).
#[must_use]
pub fn relocate_probe(rays: &[[f32; 4]], spacing: [f32; 3]) -> ProbeRelocation {
    let count = rays.len().max(1) as f32;
    let mut back_count = 0_u32;
    let mut closest_back_t = f32::INFINITY;
    let mut closest_back_dir = [0.0_f32; 3];
    let mut closest_front_t = f32::INFINITY;
    let mut closest_front_dir = [0.0_f32; 3];
    for ray in rays {
        let d = ray[3];
        if d < 0.0 {
            back_count += 1;
            let bt = -d * 5.0;
            if bt < closest_back_t {
                closest_back_t = bt;
                closest_back_dir = [ray[0], ray[1], ray[2]];
            }
        } else if d < closest_front_t {
            closest_front_t = d;
            closest_front_dir = [ray[0], ray[1], ray[2]];
        }
    }
    let min_step = spacing[0].min(spacing[1]).min(spacing[2]);
    let min_front = (min_step * 0.45).clamp(0.28, 0.55);
    let limit: [f32; 3] = std::array::from_fn(|axis| spacing[axis] * DDGI_RELOCATE_MAX_FRAC);
    let back_frac = back_count as f32 / count;
    let mut offset = [0.0_f32; 3];
    let mut crossed = back_frac <= DDGI_BACKFACE_THRESHOLD;
    if back_frac > DDGI_BACKFACE_THRESHOLD {
        let step = closest_back_t + min_front;
        offset = [closest_back_dir[0] * step, closest_back_dir[1] * step, closest_back_dir[2] * step];
        for axis in 0..3 {
            offset[axis] = offset[axis].clamp(-limit[axis], limit[axis]);
        }
        crossed = dot3(offset, closest_back_dir) >= closest_back_t + 1e-3;
    } else if closest_front_t < min_front && back_count == 0 {
        let step = (min_front - closest_front_t).min(min_step * 0.25);
        offset = [-closest_front_dir[0] * step, -closest_front_dir[1] * step, -closest_front_dir[2] * step];
        for axis in 0..3 {
            offset[axis] = offset[axis].clamp(-limit[axis], limit[axis]);
        }
    }
    ProbeRelocation { offset, active: crossed }
}

/// Dimensões nominais dos atlas de irradiância e profundidade na GPU.
#[must_use]
pub const fn atlas_dimensions() -> ([u32; 2], [u32; 2]) {
    let rows = (DDGI_GRID_X * DDGI_GRID_Y * DDGI_GRID_Z) / DDGI_ATLAS_COLS;
    (
        [DDGI_ATLAS_COLS * DDGI_IRRAD_TILE, rows * DDGI_IRRAD_TILE],
        [DDGI_ATLAS_COLS * DDGI_DEPTH_TILE, rows * DDGI_DEPTH_TILE],
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::{DDGI_DEPTH_INNER, DDGI_IRRAD_INNER};

    #[test]
    fn camera_dentro_de_casa_num_lote_grande_ganha_sondas_finas_em_malha_fixa() {
        let lote = ([-4.9, -12.5, -2.2], [24.9, 42.0, 7.25]);
        let fora = DdgiGrid::for_camera(lote, [9.9, 16.9, 1.6], false);
        assert_eq!(fora, DdgiGrid::from_scene(lote, [9.9, 16.9, 1.6]), "exterior não muda");
        assert!(fora.spacing[1] > 3.0, "{:?}", fora.spacing);

        let a = DdgiGrid::for_camera(lote, [9.9, 16.9, 1.6], true);
        assert_eq!(a.spacing, [DDGI_INTERIOR_SPACING_XY_M, DDGI_INTERIOR_SPACING_XY_M, DDGI_INTERIOR_SPACING_Z_M]);
        assert!(grid_fade(&a, [9.9, 16.9, 1.6]) > 0.99);
        assert!(a.origin[2] < 0.0, "camada mais baixa abaixo do piso: {:?}", a.origin);
        let b = DdgiGrid::for_camera(lote, [4.3, 21.2, 1.7], true);
        for eixo in 0..3 {
            let passos = (b.origin[eixo] - a.origin[eixo]) / a.spacing[eixo];
            assert!((passos - passos.round()).abs() < 1e-4, "eixo {eixo}: malha fixa em mundo");
        }

        // Cômodo pequeno: a grade da cena inteira já é fina e fica como está.
        let sala = ([0.0, 0.0, 0.0], [6.0, 6.0, 3.0]);
        assert_eq!(DdgiGrid::for_camera(sala, [3.0, 1.0, 1.6], true), DdgiGrid::from_scene(sala, [3.0, 1.0, 1.6]));
    }

    #[test]
    fn grade_se_ajusta_ao_interior_praca_e_cidade() {
        // Interior 6×6×3 m: deve usar passos compactos entre min e 0,8 m cobrindo toda a sala.
        let room = DdgiGrid::from_scene(([0.0, 0.0, 0.0], [6.0, 6.0, 3.0]), [3.0, 1.0, 1.6]);
        assert!(room.spacing[0] >= DDGI_MIN_SPACING_M && room.spacing[0] <= 0.8, "{:?}", room.spacing);
        assert!(room.spacing[2] >= DDGI_MIN_SPACING_M && room.spacing[2] <= 0.9, "{:?}", room.spacing);
        assert!(grid_fade(&room, [3.0, 3.0, 1.5]) > 0.99);

        // Praça 20×20×8 m: fixa em mundo (independe da câmera andar um pouco).
        let a = DdgiGrid::from_scene(([-10.0, -10.0, 0.0], [10.0, 10.0, 8.0]), [0.0, -8.0, 2.0]);
        let b = DdgiGrid::from_scene(([-10.0, -10.0, 0.0], [10.0, 10.0, 8.0]), [4.0, -3.0, 2.5]);
        assert_eq!(a, b, "grade fixa em cena média elimina cintilação ao caminhar");

        // Cena gigante 200×200×40 m: trava passo máximo e ancora na câmera por múltiplo do passo.
        let huge = DdgiGrid::from_scene(([-100.0, -100.0, 0.0], [100.0, 100.0, 40.0]), [12.3, -45.7, 1.8]);
        assert_eq!(huge.spacing[0], DDGI_MAX_SPACING_M);
        assert_eq!(huge.spacing[1], DDGI_MAX_SPACING_M);
        assert!(grid_fade(&huge, [12.3, -45.7, 1.8]) > 0.99);
        assert_eq!(atlas_dimensions(), ([512, 256], [1024, 512]));
        assert_eq!(DDGI_IRRAD_INNER + 2, DDGI_IRRAD_TILE);
        assert_eq!(DDGI_DEPTH_INNER + 2, DDGI_DEPTH_TILE);
    }

    #[test]
    fn chebyshev_bloqueia_sonda_atras_de_parede_de_15cm() {
        // Sonda a 1,5 m do pixel, com parede de 15 cm interposta a 0,30 m da sonda.
        let mean = 0.30_f32;
        let mean2 = mean * mean;
        let w = chebyshev_weight(mean, mean2, 1.50);
        assert!(w < 0.01, "chebyshev vazou através da parede: w = {w}");
        // Sem parede interposta (dist <= mean): peso total 1.
        assert_eq!(chebyshev_weight(1.80, 1.80 * 1.80, 1.50), 1.0);
    }

    #[test]
    fn octaedrica_e_fibonacci_tem_direcoes_unitarias_e_uniformes() {
        let d = 1.0 / 3.0_f32.sqrt();
        for dir in [[1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0, -1.0], [d, -d, d]] {
            let back = oct_decode(oct_encode(dir));
            for c in 0..3 {
                assert!((back[c] - dir[c]).abs() < 1e-5, "{dir:?} -> {back:?}");
            }
        }
        let q = random_rotation_quat(42);
        let mut mean = [0.0_f32; 3];
        let count = 128;
        for i in 0..count {
            let dir = rotate_by_quat(spherical_fibonacci(i, count), q);
            let len = (dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]).sqrt();
            assert!((len - 1.0).abs() < 1e-4, "direção não unitária: {len}");
            for c in 0..3 {
                mean[c] += dir[c] / count as f32;
            }
        }
        assert!(mean[0].hypot(mean[1]).hypot(mean[2]) < 0.1, "média esférica enviesada: {mean:?}");
    }

    #[test]
    fn volume_cobre_o_telhado_da_cena1_com_folga_vertical() {
        // cena1 (dono, 27/11/2026): AABB opaco do projeto, z de −0,19 (piso) a 3,673 (cumeeira).
        // Passo vertical = (3,673 + 1,0 − (−0,19 − 1,0)) / 7 = 5,863 / 7 = 0,837571… (literal).
        let grid = DdgiGrid::from_scene(([2.35, 0.49, -0.19], [9.87, 5.31, 3.673]), [6.0, 3.0, 1.5]);
        assert!((grid.spacing[2] - 0.837_571).abs() < 1e-4, "{:?}", grid.spacing);
        let z_lo = grid.origin[2];
        let z_hi = z_lo + 7.0 * grid.spacing[2];
        // Folga mínima de um passo vertical nas duas pontas: nenhuma face de topo/fundo fica no
        // plano da última camada de sondas (o teto em 2,70–3,67 tem sonda viva abaixo e acima).
        assert!(z_lo <= -0.19 - 0.837, "sem folga abaixo da cena: {z_lo}");
        assert!(z_hi >= 3.673 + 0.837, "sem folga acima do telhado: {z_hi}");
        assert!((z_lo - -1.19).abs() < 1e-4, "{z_lo}");
        assert!((z_hi - 4.673).abs() < 1e-3, "{z_hi}");

        // Prédio de 12 m: a folga fixa de 1 m não daria um passo; o ponto fixo dá 12/5 = 2,4 m por
        // ponta (passo vertical de 2,4 m), então topo e base ficam uma camada inteira dentro do volume.
        let tall = DdgiGrid::from_scene(([0.0, 0.0, 0.0], [10.0, 10.0, 12.0]), [5.0, 5.0, 1.5]);
        assert!((tall.spacing[2] - 2.4).abs() < 1e-4, "{:?}", tall.spacing);
        assert!((tall.origin[2] - -2.4).abs() < 1e-4, "{:?}", tall.origin);
        assert!((tall.origin[2] + 7.0 * tall.spacing[2] - 14.4).abs() < 1e-3);
    }

    #[test]
    fn sonda_dentro_da_laje_e_realocada_para_fora() {
        // Grade da cena1: passo menor 0,588127 → min_front = max(0,588127·0,45; 0,28) = 0,28.
        let spacing = [0.767_728, 0.588_127, 0.837_612];
        // Sonda a 1,3 cm da face de costas mais próxima (camada de cima da laje do telhado):
        // como no `ddgi_trace.wgsl`, d = −0,2·distância ⇒ d = −0,0026.
        let rays = [[0.0, 0.0, 1.0, -0.0026], [0.0, 0.0, -1.0, -0.2], [1.0, 0.0, 0.0, 200.0], [0.0, 1.0, 0.0, 200.0]];
        let moved = relocate_probe(&rays, spacing);
        // offset z = distância + min_front = 0,013 + 0,28 = 0,293; limite z = 0,837612·0,45 = 0,376925.
        assert!((moved.offset[2] - 0.293).abs() < 1e-4, "{:?}", moved.offset);
        assert_eq!(moved.offset[0], 0.0);
        assert!(moved.active, "sonda realocada para fora da laje deve voltar a valer");
        // Base da camada 2,998 + 0,293 = 3,291: acima do topo da cobertura (3,011 no ponto medido).
        assert!(2.998 + moved.offset[2] > 3.011);

        // Sólido mais grosso que o limite do passo (60 cm): não atravessa e continua inativa.
        let thick = [[0.0, 0.0, 1.0, -0.12], [0.0, 0.0, -1.0, -0.2], [1.0, 0.0, 0.0, 200.0], [0.0, 1.0, 0.0, 200.0]];
        let stuck = relocate_probe(&thick, spacing);
        assert!((stuck.offset[2] - 0.376_925).abs() < 1e-4, "{:?}", stuck.offset);
        assert!(!stuck.active);
    }

    #[test]
    fn amostra_sob_a_laje_recebe_luz_do_piso() {
        // Célula 2×2×2 de 1 m: ponto em (0,5; 0,5; 0,5) sob a laje (normal e face para baixo).
        // Camada de cima inativa (sonda dentro da laje); camada de baixo é o piso iluminado.
        let grid = DdgiGrid {
            origin: [0.0, 0.0, 0.0],
            spacing: [1.0, 1.0, 1.0],
            counts: [2, 2, 2],
        };
        let lit_floor = [0.4, 0.4, 0.4];
        let mut probes = [ProbeSample {
            position: [0.0, 0.0, 0.0],
            irradiance: lit_floor,
            depth_moments: [10.0, 100.0],
            sky_visibility: 0.0,
            active: true,
        }; 8];
        for (i, probe) in probes.iter_mut().enumerate() {
            let off = [(i & 1) as f32, ((i >> 1) & 1) as f32, ((i >> 2) & 1) as f32];
            probe.position = off;
            if off[2] > 0.5 {
                probe.active = false;
                probe.irradiance = [0.0, 0.0, 0.0];
                probe.depth_moments = [0.2, 0.04];
            }
        }
        let point = [0.5, 0.5, 0.5];
        let normal = [0.0, 0.0, -1.0];
        let fallback = [0.02, 0.03, 0.05];
        let irr = composite_irradiance(point, normal, normal, &grid, &probes, fallback);
        // As quatro sondas do piso (E/π = 0,4) normalizam para exatamente 0,4.
        for axis in 0..3 {
            assert!((irr[axis] - 0.4).abs() < 1e-5, "amostra sob a laje apagou: {irr:?}");
        }

        // Sondas do piso ativas, mas com o Chebyshev rejeitando todas (momentos curtos: dist > E[d]):
        // o piso de emergência das sondas de frente devolve a luz rebatida do piso, não preto.
        for probe in &mut probes[..4] {
            probe.depth_moments = [0.05, 0.0025];
        }
        let rescued = composite_irradiance(point, normal, normal, &grid, &probes, fallback);
        for axis in 0..3 {
            assert!((rescued[axis] - 0.4).abs() < 1e-5, "Chebyshev não pode apagar o piso: {rescued:?}");
        }

        // Célula inteira inativa: devolve o preenchimento SH de céu, nunca preto.
        for probe in &mut probes {
            probe.active = false;
            probe.irradiance = [0.0, 0.0, 0.0];
        }
        assert_eq!(composite_irradiance(point, normal, normal, &grid, &probes, fallback), fallback);
    }

    /// W66: o piso de céu só entra ponderado pela visibilidade do céu. Num interior fechado
    /// (0,12) ele não vira luz ambiente constante; no exterior (1) o resultado é bit a bit o de
    /// antes (o atalho `composite_irradiance`).
    #[test]
    fn piso_de_ceu_respeita_a_visibilidade_do_ceu() {
        let grid = DdgiGrid {
            origin: [0.0, 0.0, 0.0],
            spacing: [1.0, 1.0, 1.0],
            counts: [2, 2, 2],
        };
        let probes = [ProbeSample {
            position: [0.0, 0.0, 0.0],
            irradiance: [0.0, 0.0, 0.0],
            depth_moments: [10.0, 100.0],
            sky_visibility: 0.0,
            active: false,
        }; 8];
        let point = [0.5, 0.5, 0.5];
        let normal = [0.0, 0.0, 1.0];
        let fallback = [1.0, 2.0, 4.0];
        // Literais: 1,0·0,12; 2,0·0,12; 4,0·0,12.
        let interior = composite_irradiance_sky(point, normal, normal, &grid, &probes, fallback, 0.12);
        assert!((interior[0] - 0.12).abs() < 1e-6, "{interior:?}");
        assert!((interior[1] - 0.24).abs() < 1e-6, "{interior:?}");
        assert!((interior[2] - 0.48).abs() < 1e-6, "{interior:?}");
        // Sem visibilidade de céu (pixel totalmente tapado): nenhum preenchimento.
        assert_eq!(composite_irradiance_sky(point, normal, normal, &grid, &probes, fallback, 0.0), [0.0, 0.0, 0.0]);
        // Exterior: o atalho sem visibilidade devolve o piso inteiro (comportamento anterior).
        assert_eq!(composite_irradiance_sky(point, normal, normal, &grid, &probes, fallback, 1.0), fallback);
        assert_eq!(composite_irradiance(point, normal, normal, &grid, &probes, fallback), fallback);
    }

    /// W70: a visibilidade do céu de uma sonda é a fração de direções que escapam sem geometria.
    #[test]
    fn visibilidade_do_ceu_por_sonda_tem_literais() {
        assert_eq!(probe_sky_visibility(0, 128), 0.0);
        // Literal: 32/128 = 0,25.
        assert!((probe_sky_visibility(32, 128) - 0.25).abs() < 1e-6);
        assert_eq!(probe_sky_visibility(128, 128), 1.0);
        assert_eq!(probe_sky_visibility(5, 0), 0.0, "sonda sem raios não vê céu");
        assert_eq!(probe_sky_visibility(300, 128), 1.0, "contagem acima do total satura em 1");
    }

    /// W70: a visibilidade por pixel interpola as oito sondas da célula e ignora as inativas; sem
    /// nenhuma sonda ativa devolve `None` para o chamador cair no fator do frame.
    #[test]
    fn visibilidade_do_ceu_por_pixel_interpola_as_oito_sondas() {
        let mut visibility = [0.0_f32; 8];
        let mut trilinear = [0.0_f32; 8];
        let mut active = [true; 8];
        visibility[0] = 0.2;
        visibility[1] = 0.4;
        trilinear[0] = 0.5;
        trilinear[1] = 0.5;
        // Literal: (0,2·0,5 + 0,4·0,5)/(0,5 + 0,5) = 0,3.
        let both = interpolate_probe_sky(&visibility, &trilinear, &active).expect("duas sondas ativas");
        assert!((both - 0.3).abs() < 1e-6, "{both}");
        // Sonda 1 inativa: só a sonda 0 pesa ⇒ 0,2.
        active[1] = false;
        let only_first = interpolate_probe_sky(&visibility, &trilinear, &active).expect("uma sonda ativa");
        assert!((only_first - 0.2).abs() < 1e-6, "{only_first}");
        // Peso zero em todas: nenhuma contribuição ⇒ `None` (fator do frame).
        trilinear = [0.0; 8];
        assert_eq!(interpolate_probe_sky(&visibility, &trilinear, &active), None);
        // Visibilidade fora da faixa é limitada antes de ponderar: (1,0 + 0,0)/(0,5 + 0,5) = 0,5.
        visibility[0] = 2.0;
        visibility[1] = -1.0;
        active[1] = true;
        trilinear = [0.5, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
        let clamped = interpolate_probe_sky(&visibility, &trilinear, &active).expect("duas ativas");
        assert!((clamped - 0.5).abs() < 1e-6, "{clamped}");
    }

    /// W73: o peso de lado é 0 para a sonda atrás da face. Literais do smoothstep: −EPS ⇒ 0, 0 ⇒ 0,5, +EPS ⇒ 1.
    #[test]
    fn peso_de_lado_da_sonda_tem_os_literais() {
        assert_eq!(probe_side_weight(-1.0), 0.0);
        assert_eq!(probe_side_weight(-0.006), 0.0);
        assert!((probe_side_weight(0.0) - 0.5).abs() < 1e-6, "{}", probe_side_weight(0.0));
        assert!((probe_side_weight(0.005) - 1.0).abs() < 1e-6, "{}", probe_side_weight(0.005));
        assert_eq!(probe_side_weight(1.0), 1.0);
    }

    /// W73: uma sonda do outro lado da parede, em ângulo rasante (dot = −0,1), não contribui para o ponto interno.
    /// A janela antiga `(cos + 0,15)/0,20` dava-lhe ~0,16 de peso e o piso de emergência devolvia a irradiância dela.
    #[test]
    fn sonda_do_outro_lado_da_parede_nao_contribui() {
        let grid = DdgiGrid {
            origin: [0.0, 0.0, 0.0],
            spacing: [1.0, 1.0, 1.0],
            counts: [2, 2, 2],
        };
        // Ponto na face interna da parede (normal +x); a sonda está atrás (x = −0,1) e quase tangente (y = 0,995):
        // dist = 1,0 e cos = −0,1. Momentos folgados (dist ≤ E[d]) isolam o teste de lado.
        let mut probes = [ProbeSample {
            position: [-0.1, 0.995, 0.0],
            irradiance: [1.0, 0.0, 0.0],
            depth_moments: [1.0, 1.0],
            sky_visibility: 0.0,
            active: true,
        }; 8];
        for probe in &mut probes[1..] {
            probe.active = false;
        }
        let point = [0.0, 0.0, 0.0];
        let normal = [1.0, 0.0, 0.0];
        let fallback = [0.02, 0.03, 0.05];
        let irr = composite_irradiance_sky(point, normal, normal, &grid, &probes, fallback, 0.12);
        // Literais: 0,02·0,12 = 0,0024; 0,03·0,12 = 0,0036; 0,05·0,12 = 0,006.
        assert!((irr[0] - 0.0024).abs() < 1e-6, "{irr:?}");
        assert!((irr[1] - 0.0036).abs() < 1e-6, "{irr:?}");
        assert!((irr[2] - 0.006).abs() < 1e-6, "{irr:?}");
        // E o peso de lado calculado para esse arranjo é exatamente 0.
        let dist = (0.1_f32 * 0.1 + 0.995 * 0.995).sqrt();
        assert_eq!(probe_side_weight(-0.1 / dist), 0.0);
    }

    /// W73: a visibilidade do céu por pixel usa o mesmo peso da irradiância. A sonda externa que vê céu (1,0) mas
    /// ficou atrás da parede (peso 0) não contamina o pixel interno; só a sonda interna (0,2) conta.
    #[test]
    fn visibilidade_do_ceu_ignora_sonda_com_peso_zero() {
        let visibility = [1.0_f32, 0.2, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
        let weights = [0.0_f32, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
        let active = [true; 8];
        let pixel = interpolate_probe_sky(&visibility, &weights, &active).expect("sonda interna ativa");
        assert!((pixel - 0.2).abs() < 1e-6, "{pixel}");
    }

    /// W73 (rodada 2 + fix g-027-fix): fronteira de `external_probe_blocked` com literais —
    /// estritamente acima de 0,1 de céu e estritamente além da profundidade média.
    #[test]
    fn sonda_externa_barrada_tem_fronteira_com_literais() {
        assert!(!external_probe_blocked(1.0, 0.5, 0.1), "0,1 exato ainda é sonda interna");
        assert!(external_probe_blocked(1.0, 0.5, 0.11));
        assert!(!external_probe_blocked(0.4, 0.5, 0.9), "ponto antes da face: não barrada");
        assert!(!external_probe_blocked(0.5, 0.5, 0.9), "distância igual à média: não barrada");
        assert!(external_probe_blocked(0.51, 0.5, 0.9));
    }

    /// Sondas externas sob beiral/varanda veem ~15–22% de céu aberto; quando barradas pela parede
    /// (`dist > mean_dist`), não podem vazar luz quente para dentro do canto parede-parede.
    #[test]
    fn sonda_externa_sob_beiral_nao_vaza_no_canto_interno() {
        let grid = DdgiGrid {
            origin: [0.0, 0.0, 0.0],
            spacing: [1.0, 1.0, 1.0],
            counts: [2, 2, 2],
        };
        let inactive = ProbeSample {
            position: [0.0, 0.0, 0.0],
            irradiance: [0.0, 0.0, 0.0],
            depth_moments: [10.0, 100.0],
            sky_visibility: 0.0,
            active: false,
        };
        let mut probes = [inactive; 8];
        // Interna no canto: vê só 2 % de céu e luz rebatida baixa.
        probes[0] = ProbeSample {
            position: [0.8, 0.5, 0.5],
            irradiance: [0.2, 0.2, 0.2],
            depth_moments: [0.2, 0.041],
            sky_visibility: 0.02,
            active: true,
        };
        // Externa sob beiral do telhado: vê 18 % de céu, irradiância 100× maior e está atrás da parede (`dist = 0,75 > 0,40`).
        probes[1] = ProbeSample {
            position: [0.9, 0.2, 0.9],
            irradiance: [20.0, 20.0, 20.0],
            depth_moments: [0.4, 0.161],
            sky_visibility: 0.18,
            active: true,
        };
        let point = [0.5, 0.5, 0.5];
        let normal = [0.0, -1.0, 0.0];
        let irr = composite_irradiance(point, normal, normal, &grid, &probes, [0.02, 0.03, 0.05]);
        for channel in irr {
            assert!((channel - 0.2).abs() < 1e-5, "sonda sob beiral vazou no canto: {irr:?}");
        }
    }

    /// W73 (rodada 2): quina parede/telhado do dono. A única sonda interna da célula é quase toda rejeitada pelo
    /// Chebyshev (peso 1,57e-4) e a sonda de fora do telhado (céu 0,5, irradiância 100× a do interior) tem a cauda
    /// `cheb³` (4,3e-4): normalizada, a média ficava ~7 (faixa clara). Barrada e externa, ela pesa zero: o pixel fica
    /// com a luz interna (0,1). Com visibilidade de céu 0,2 (sonda interna) o comportamento anterior é preservado.
    #[test]
    fn sonda_externa_barrada_nao_domina_a_media_da_quina() {
        let grid = DdgiGrid {
            origin: [0.0, 0.0, 0.0],
            spacing: [1.0, 1.0, 1.0],
            counts: [2, 2, 2],
        };
        let inactive = ProbeSample {
            position: [0.0, 0.0, 0.0],
            irradiance: [0.0, 0.0, 0.0],
            depth_moments: [10.0, 100.0],
            sky_visibility: 0.0,
            active: false,
        };
        let mut probes = [inactive; 8];
        // Interna: a 0,3 m à frente da face, E[d] = 0,1 (barrada pelo cone) ⇒ cheb = 0,012/(0,012+0,04) ⇒ w = 1,57e-4.
        probes[0] = ProbeSample {
            position: [0.8, 0.5, 0.5],
            irradiance: [0.1, 0.1, 0.1],
            depth_moments: [0.1, 0.0101],
            sky_visibility: 0.0,
            active: true,
        };
        // Externa: acima do telhado, a 0,566 m, E[d] = 0,4 ⇒ w = 4,3e-4; vê 50 % de céu.
        probes[1] = ProbeSample {
            position: [0.9, 0.5, 0.9],
            irradiance: [10.0, 10.0, 10.0],
            depth_moments: [0.4, 0.1601],
            sky_visibility: 0.5,
            active: true,
        };
        let point = [0.5, 0.5, 0.5];
        let normal = [1.0, 0.0, 0.0];
        let fallback = [0.02, 0.03, 0.05];
        let fixed = composite_irradiance(point, normal, normal, &grid, &probes, fallback);
        for channel in fixed {
            assert!((channel - 0.1).abs() < 1e-5, "a sonda externa barrada vazou: {fixed:?}");
        }
        // Mesma geometria com a sonda de fora contando como interna (céu 0,05): a cauda dela volta a dominar.
        probes[1].sky_visibility = 0.05;
        let old = composite_irradiance(point, normal, normal, &grid, &probes, fallback);
        assert!(old[0] > 5.0, "o caminho de sonda interna mudou: {old:?}");
        // Sem sonda interna viva, a externa barrada também não é piso de emergência: sai o preenchimento de céu.
        probes[1].sky_visibility = 0.5;
        probes[0].active = false;
        let rescued = composite_irradiance(point, normal, normal, &grid, &probes, fallback);
        assert_eq!(rescued, fallback, "a sonda externa barrada virou piso de emergência");
    }

    #[test]
    fn multibounce_conserva_energia_abaixo_de_um() {
        assert!(multibounce_effective_gain(1.0) < 1.0);
        // Com DDGI_MULTIBOUNCE_GAIN = 0,90 (calibre W37 iteração 3 para interiores), albedo 0,8 rende 0,72 < 0,75.
        assert!(multibounce_effective_gain(0.8) < 0.75);
    }

    /// 80 luzes com contribuições muito diferentes: a média dos sorteios converge para a soma completa.
    #[test]
    fn sorteio_de_80_luzes_converge_para_a_soma_completa() {
        let values: Vec<f32> = (0..80)
            .map(|i| {
                if i % 9 == 0 {
                    0.0
                } else {
                    0.05 + ((i * 37) % 17) as f32 * if i == 41 { 8.0 } else { 0.1 }
                }
            })
            .collect();
        let full: f32 = values.iter().sum();
        let runs = 4000;
        let mean: f32 = (0..runs)
            .map(|k| {
                let u = (k as f32 + 0.5) / runs as f32;
                // Peso diferente da contribuição (a sombra não entra no peso): o estimador continua sem viés.
                let picks = select_probe_lights(&values, 4, u);
                picks.iter().map(|&(i, f)| f * values[i] * if i % 2 == 0 { 0.5 } else { 1.0 }).sum::<f32>()
            })
            .sum::<f32>()
            / runs as f32;
        let expected: f32 = values.iter().enumerate().map(|(i, v)| v * if i % 2 == 0 { 0.5 } else { 1.0 }).sum();
        assert!((mean - expected).abs() < 0.01 * full, "{mean} x {expected}");
        assert_eq!(select_probe_lights(&[0.0, 2.0, 1.0], 4, 0.3), vec![(1, 1.0), (2, 1.0)]);
    }
}
