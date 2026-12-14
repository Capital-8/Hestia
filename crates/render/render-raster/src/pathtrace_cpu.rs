//! Funções puras de CPU e constantes para o traceador de caminhos progressivo (`G-pathtrace`).
//!
//! Sem GPU ou E/S: geração de semente PCG32, sub-pixel Halton, amostragem cosseno de hemisfério,
//! amostragem por importância GGX microfacet, roleta russa, média progressiva e supressão de
//! vagalumes preservando cromaticidade.

use core::f32::consts::PI;

/// Número máximo de vértices no traceador de caminhos (primário + 2 rebotes indiretos).
// spec: ficha G-pathtrace (2026-11-28) — 3 vértices (hit primário + 2 rebotes multi-bounce para ~110–140 ms/spp a 720p na RX 580).
pub const PATHTRACE_MAX_BOUNCES: u32 = 3;
/// Rebote mínimo para iniciar Russian Roulette.
// spec: ficha G-pathtrace (2026-11-28) — mantém ao menos o primeiro rebote indireto completo.
pub const PATHTRACE_RR_MIN_BOUNCE: u32 = 1;
/// Teto de sobrevivência da roleta russa (evita caminhos infinitos ou instáveis).
// spec: PBRT v4 §14 — piso/teto padrão da roleta russa sem viés.
pub const PATHTRACE_RR_MAX_PROB: f32 = 0.95;
/// Piso de sobrevivência da roleta russa.
// spec: ficha G-pathtrace (2026-11-28) — evita divisão por probabilidade minúscula.
pub const PATHTRACE_RR_MIN_PROB: f32 = 0.05;
/// Teto suave de radiância indireta por rebote para suprimir vagalumes sem escurecer luz direta.
// spec: ficha G-pathtrace (2026-11-28) — teto suave em rebotes indiretos (>= 1).
pub const PATHTRACE_INDIRECT_CLAMP: f32 = 4.0;
/// Passo R2 (Kronecker áureo plástico 2D) para amostragem quase-Aleatória estratificada por quadro.
// spec: Roberts (2018) R2 low-discrepancy sequence — convergência O(1/N) sem agrupamentos.
pub const PATHTRACE_R2_ALPHA: [f32; 2] = [0.754_877_7, 0.569_840_3];
// spec: ficha G-pathtrace (2026-11-28) — clamp suave de luminância por caminho antes da média.
pub const PATHTRACE_FIREFLY_CLAMP: f32 = 24.0;
/// Tamanho do grupo de trabalho 2D do compute de path tracing.
// spec: ficha G-pathtrace (2026-11-28) — bloco 8×8 padrão em compute RDNA/GCN.
pub const PATHTRACE_WORKGROUP_SIZE: u32 = 8;
/// Tangente do semi-ângulo solar (`tan(0.53° / 2)` ≈ `0.004625`) para sombras suaves solares.
// spec: ficha G-sombras / IAU — diâmetro angular aparente do Sol (~0,53°).
pub const PATHTRACE_SUN_ANGULAR_TAN: f32 = 0.004_625_2;
/// Piso numérico de rugosidade perceptual no GGX secundário para evitar divisão por zero.
// spec: SPEC-MATERIAIS-PBR §2.1 — piso seguro de rugosidade no path tracing.
pub const PATHTRACE_ROUGHNESS_FLOOR: f32 = 0.025;
/// Alcance máximo dos raios do BVH no path tracer (m).
// spec: SPEC-GI-RT-SOMBRAS §3 — mesmo alcance do BVH de cena usado pelo DDGI (`DDGI_MAX_DIST_M`).
pub const PATHTRACE_MAX_DIST_M: f32 = 200.0;
/// Altura do plano de chão sintético (m).
// spec: F2.8 / `DDGI_GROUND_Z_M` — plano infinito auxiliar 1 cm abaixo de `z = 0`.
pub const PATHTRACE_GROUND_Z_M: f32 = -0.01;
/// Limite de luzes pontuais/spot avaliadas por NEE em cada vértice do caminho.
// spec: ficha G-pathtrace (2026-11-28) — espelho de `DDGI_MAX_POINT_LIGHTS` (32 luzes mais relevantes).
pub const PATHTRACE_MAX_POINT_LIGHTS: u32 = 32;
/// Limite de luzes de área avaliadas por NEE em cada vértice do caminho.
// spec: ficha G-pathtrace (2026-11-28) — espelho de `DDGI_MAX_AREA_LIGHTS`.
pub const PATHTRACE_MAX_AREA_LIGHTS: u32 = 8;
/// Bit de `PathTraceUniform.flags.w`: cena contém vidro/transparência no BVH do path tracer.
pub const PATHTRACE_FLAG_HAS_GLASS: u32 = 1;
/// Bit de `PathTraceUniform.flags.w`: mapa octaédrico Nishita/IBL ligado no slot `@group(2) @binding(9)`.
pub const PATHTRACE_FLAG_HAS_SKY_OCT: u32 = 2;
/// Bit de `PathTraceUniform.flags.w`: alvos dimensionados exatamente no bloco (`sub-frustum` 64×64).
pub const PATHTRACE_FLAG_SUB_FRUSTUM_TILE: u32 = 4;
/// Bit de `PathTraceUniform.flags.w`: saída antecipada por pixel já convergido (`m2_luma` Welford).
pub const PATHTRACE_FLAG_ADAPTIVE_STOP: u32 = 8;
/// Bit de `PathTraceUniform.flags.w`: buffer de portais de janela ativo para amostragem por importância (MIS).
pub const PATHTRACE_FLAG_HAS_PORTALS: u32 = 16;
/// Número máximo de portais de abertura enviados ao traceador de caminhos por captura.
pub const PATHTRACE_MAX_PORTALS: usize = 16;
/// Número máximo de passos Halton subpixel com GBuffer rasterizado antes de reusar o GBuffer em blocos com arestas.
pub const CAPTURE_AA_SUBPIXEL_BATCHES: u32 = 4;

/// Portal retangular de janela/claraboia para amostragem por importância em interiores (`64` bytes, alinhamento std140).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub struct PtPortal {
    /// `xyz` = centro geométrico em mundo (m); `w` = área (m²).
    pub center_area: [f32; 4],
    /// `xyz` = semi-eixo U; `w` = `|u_half|`.
    pub u_half: [f32; 4],
    /// `xyz` = semi-eixo V; `w` = `|v_half|`.
    pub v_half: [f32; 4],
    /// `xyz` = normal unitária do plano da abertura; `w` = reservado.
    pub normal_pad: [f32; 4],
}

impl Default for PtPortal {
    fn default() -> Self {
        Self {
            center_area: [0.0; 4],
            u_half: [0.0; 4],
            v_half: [0.0; 4],
            normal_pad: [0.0, 0.0, 1.0, 0.0],
        }
    }
}

/// Bloco uniforme de até [`PATHTRACE_MAX_PORTALS`] portais de abertura (`1040` bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub struct PtPortalsUniform {
    pub counts: [u32; 4],
    pub portals: [PtPortal; PATHTRACE_MAX_PORTALS],
}

impl Default for PtPortalsUniform {
    fn default() -> Self {
        Self {
            counts: [0; 4],
            portals: [PtPortal::default(); PATHTRACE_MAX_PORTALS],
        }
    }
}

/// Escala o tamanho do lote na captura adaptativa: respeita exatamente `min_sky_spp` no lote 0 e `4 spp`
/// durante as posições subpixel de AA, e depois acelera para lotes grandes de até `32 spp` para evitar
/// múltiplos readbacks síncronos sem alterar a meta estatística final.
#[must_use]
pub fn capture_batch_spp(
    max_spp: u32,
    min_sky_spp: u32,
    min_spp: u32,
    samples_done: u32,
    needs_aa: bool,
    batch_idx: u32,
    aa_batches: u32,
) -> u32 {
    if samples_done >= max_spp {
        return 0;
    }
    let rem = max_spp - samples_done;
    if batch_idx == 0 {
        return min_sky_spp.min(rem).max(1);
    }
    if needs_aa && batch_idx < aa_batches {
        return 4_u32.min(rem).max(1);
    }
    if !needs_aa && samples_done < min_spp {
        return (min_spp - samples_done).min(rem).max(1);
    }
    rem.min(16).max(1)
}

/// Extrai até [`PATHTRACE_MAX_PORTALS`] retângulos de abertura agrupando triângulos de vidro/transparência
/// coplanares e adjacentes da cena para guiar raios indiretos em interiores sem alterar a iluminação.
#[must_use]
pub fn extract_window_portals(positions: &[[f32; 3]], indices: &[u32], surfaces: &[crate::rt::GpuTriSurface]) -> Vec<PtPortal> {
    #[derive(Clone, Copy)]
    struct GlassTri {
        min_b: [f32; 3],
        max_b: [f32; 3],
        centroid: [f32; 3],
        normal: [f32; 3],
        verts: [[f32; 3]; 3],
    }

    let tri_count = (indices.len() / 3).min(surfaces.len());
    let mut gtris: Vec<GlassTri> = Vec::new();
    for ti in 0..tri_count {
        if surfaces[ti].emissive_flags[3] <= 1.5 {
            continue;
        }
        let i0 = indices[ti * 3] as usize;
        let i1 = indices[ti * 3 + 1] as usize;
        let i2 = indices[ti * 3 + 2] as usize;
        if i0 >= positions.len() || i1 >= positions.len() || i2 >= positions.len() {
            continue;
        }
        let p0 = positions[i0];
        let p1 = positions[i1];
        let p2 = positions[i2];
        let e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        let e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        let cr = [
            e1[1] * e2[2] - e1[2] * e2[1],
            e1[2] * e2[0] - e1[0] * e2[2],
            e1[0] * e2[1] - e1[1] * e2[0],
        ];
        let area2 = (cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2]).sqrt();
        if area2 < 0.02 {
            continue;
        }
        let inv = 1.0 / area2;
        let normal = [cr[0] * inv, cr[1] * inv, cr[2] * inv];
        let centroid = [
            (p0[0] + p1[0] + p2[0]) / 3.0,
            (p0[1] + p1[1] + p2[1]) / 3.0,
            (p0[2] + p1[2] + p2[2]) / 3.0,
        ];
        let min_b = [
            p0[0].min(p1[0]).min(p2[0]),
            p0[1].min(p1[1]).min(p2[1]),
            p0[2].min(p1[2]).min(p2[2]),
        ];
        let max_b = [
            p0[0].max(p1[0]).max(p2[0]),
            p0[1].max(p1[1]).max(p2[1]),
            p0[2].max(p1[2]).max(p2[2]),
        ];
        gtris.push(GlassTri {
            min_b,
            max_b,
            centroid,
            normal,
            verts: [p0, p1, p2],
        });
        if gtris.len() >= 2_048 {
            break;
        }
    }
    if gtris.is_empty() {
        return Vec::new();
    }

    let mut visited = vec![false; gtris.len()];
    let mut candidates: Vec<PtPortal> = Vec::new();
    let mut queue = Vec::new();
    let margin = 0.25_f32;
    for seed in 0..gtris.len() {
        if visited[seed] {
            continue;
        }
        visited[seed] = true;
        let n0 = gtris[seed].normal;
        let c0 = gtris[seed].centroid;
        let mut cluster = vec![seed];
        queue.clear();
        queue.push(seed);
        while let Some(cur) = queue.pop() {
            let a = gtris[cur];
            for cand in 0..gtris.len() {
                if visited[cand] {
                    continue;
                }
                let b = gtris[cand];
                let cos_n = n0[0] * b.normal[0] + n0[1] * b.normal[1] + n0[2] * b.normal[2];
                if cos_n.abs() < 0.985 {
                    continue;
                }
                let plane_d = (b.centroid[0] - c0[0]) * n0[0]
                    + (b.centroid[1] - c0[1]) * n0[1]
                    + (b.centroid[2] - c0[2]) * n0[2];
                if plane_d.abs() > 0.12 {
                    continue;
                }
                if a.max_b[0] + margin < b.min_b[0]
                    || a.min_b[0] - margin > b.max_b[0]
                    || a.max_b[1] + margin < b.min_b[1]
                    || a.min_b[1] - margin > b.max_b[1]
                    || a.max_b[2] + margin < b.min_b[2]
                    || a.min_b[2] - margin > b.max_b[2]
                {
                    continue;
                }
                visited[cand] = true;
                cluster.push(cand);
                queue.push(cand);
            }
        }

        let ref_up = if n0[2].abs() < 0.9 { [0.0, 0.0, 1.0] } else { [1.0, 0.0, 0.0] };
        let u_axis = normalize3([
            ref_up[1] * n0[2] - ref_up[2] * n0[1],
            ref_up[2] * n0[0] - ref_up[0] * n0[2],
            ref_up[0] * n0[1] - ref_up[1] * n0[0],
        ]);
        let v_axis = normalize3([
            n0[1] * u_axis[2] - n0[2] * u_axis[1],
            n0[2] * u_axis[0] - n0[0] * u_axis[2],
            n0[0] * u_axis[1] - n0[1] * u_axis[0],
        ]);
        let mut u_min = f32::INFINITY;
        let mut u_max = f32::NEG_INFINITY;
        let mut v_min = f32::INFINITY;
        let mut v_max = f32::NEG_INFINITY;
        let mut w_sum = 0.0_f32;
        let mut vert_n = 0_usize;
        for &idx in &cluster {
            for v in gtris[idx].verts {
                let du = v[0] * u_axis[0] + v[1] * u_axis[1] + v[2] * u_axis[2];
                let dv = v[0] * v_axis[0] + v[1] * v_axis[1] + v[2] * v_axis[2];
                let dw = v[0] * n0[0] + v[1] * n0[1] + v[2] * n0[2];
                u_min = u_min.min(du);
                u_max = u_max.max(du);
                v_min = v_min.min(dv);
                v_max = v_max.max(dv);
                w_sum += dw;
                vert_n += 1;
            }
        }
        let hu = (u_max - u_min) * 0.5;
        let hv = (v_max - v_min) * 0.5;
        if hu < 0.08 || hv < 0.08 || vert_n == 0 {
            continue;
        }
        let area = 4.0 * hu * hv;
        if area < 0.04 {
            continue;
        }
        let u_mid = (u_min + u_max) * 0.5;
        let v_mid = (v_min + v_max) * 0.5;
        let w_mid = w_sum / (vert_n as f32);
        let center = [
            u_axis[0] * u_mid + v_axis[0] * v_mid + n0[0] * w_mid,
            u_axis[1] * u_mid + v_axis[1] * v_mid + n0[1] * w_mid,
            u_axis[2] * u_mid + v_axis[2] * v_mid + n0[2] * w_mid,
        ];
        // Mescla vidro duplo praticamente coincidente (< 25 cm entre centros coplanares).
        let duplicate = candidates.iter().any(|existing| {
            let dc = [
                existing.center_area[0] - center[0],
                existing.center_area[1] - center[1],
                existing.center_area[2] - center[2],
            ];
            let dist2 = dc[0] * dc[0] + dc[1] * dc[1] + dc[2] * dc[2];
            let cn = (existing.normal_pad[0] * n0[0] + existing.normal_pad[1] * n0[1] + existing.normal_pad[2] * n0[2]).abs();
            dist2 < 0.0625 && cn > 0.985 && (existing.center_area[3] - area).abs() < existing.center_area[3] * 0.35
        });
        if duplicate {
            continue;
        }
        candidates.push(PtPortal {
            center_area: [center[0], center[1], center[2], area],
            u_half: [u_axis[0] * hu, u_axis[1] * hu, u_axis[2] * hu, hu],
            v_half: [v_axis[0] * hv, v_axis[1] * hv, v_axis[2] * hv, hv],
            normal_pad: [n0[0], n0[1], n0[2], 0.0],
        });
    }
    candidates.sort_by(|a, b| b.center_area[3].total_cmp(&a.center_area[3]));
    candidates.truncate(PATHTRACE_MAX_PORTALS);
    candidates
}

/// Hash determinístico PCG32 sobre `u32`.
#[must_use]
pub const fn pcg_hash(input: u32) -> u32 {
    let state = input.wrapping_mul(747_796_405).wrapping_add(2_891_336_453);
    let word = ((state >> ((state >> 28).wrapping_add(4))) ^ state).wrapping_mul(277_803_737);
    (word >> 22) ^ word
}

/// Próximo número pseudo-aleatório uniforme em `[0, 1)`.
#[must_use]
pub fn rand_f32(state: &mut u32) -> f32 {
    *state = pcg_hash(*state ^ 0x9e37_79b9);
    (*state as f32) * (1.0 / 4_294_967_296.0)
}

/// Sequência de Halton unidimensional para `index` (>= 0) na base `base`.
#[must_use]
pub fn halton_1d(mut index: u32, base: u32) -> f32 {
    if base < 2 {
        return 0.0;
    }
    let mut f = 1.0_f32;
    let mut r = 0.0_f32;
    let base_f = base as f32;
    while index > 0 {
        f /= base_f;
        r += f * ((index % base) as f32);
        index /= base;
    }
    r
}

/// Deslocamento sub-pixel Halton (bases 2 e 3) centrado em `[-0.5, 0.5]²`.
#[must_use]
pub fn halton_jitter_subpixel(sample_idx: u32) -> [f32; 2] {
    let i = sample_idx.saturating_add(1);
    [halton_1d(i, 2) - 0.5, halton_1d(i, 3) - 0.5]
}

/// Gera base ortonormal determinística `(tangent, bitangent)` ao redor da normal unitária `n`.
#[must_use]
pub fn ortho_basis(n: [f32; 3]) -> ([f32; 3], [f32; 3]) {
    let sign = if n[2] >= 0.0 { 1.0 } else { -1.0 };
    let a = -1.0 / (sign + n[2]);
    let b = n[0] * n[1] * a;
    let t = [1.0 + sign * n[0] * n[0] * a, sign * b, -sign * n[0]];
    let bt = [b, sign + n[1] * n[1] * a, -n[1]];
    (t, bt)
}

/// Amostra cosseno-ponderada do hemisfério em torno da normal `n`; devolve `(dir, pdf)`.
#[must_use]
pub fn cosine_hemisphere_sample(u1: f32, u2: f32, n: [f32; 3]) -> ([f32; 3], f32) {
    let u1 = u1.clamp(0.0, 0.999_999);
    let r = u1.sqrt();
    let phi = 2.0 * PI * u2;
    let x = r * phi.cos();
    let y = r * phi.sin();
    let z = (1.0 - u1).max(0.0).sqrt();
    let (t, bt) = ortho_basis(n);
    let dir = normalize3([
        t[0] * x + bt[0] * y + n[0] * z,
        t[1] * x + bt[1] * y + n[1] * z,
        t[2] * x + bt[2] * y + n[2] * z,
    ]);
    let pdf = z / PI;
    (dir, pdf)
}

/// Amostra o meio-vetor `H` da distribuição GGX isotrópica com `alpha = roughness²`.
#[must_use]
pub fn ggx_sample_halfvector(u1: f32, u2: f32, alpha: f32, n: [f32; 3]) -> [f32; 3] {
    let a = alpha.max(1e-4);
    let u1 = u1.clamp(0.0, 0.999_999);
    let phi = 2.0 * PI * u2;
    let cos_theta = ((1.0 - u1) / (1.0 + (a * a - 1.0) * u1)).max(0.0).sqrt();
    let sin_theta = (1.0 - cos_theta * cos_theta).max(0.0).sqrt();
    let (t, bt) = ortho_basis(n);
    let x = sin_theta * phi.cos();
    let y = sin_theta * phi.sin();
    normalize3([
        t[0] * x + bt[0] * y + n[0] * cos_theta,
        t[1] * x + bt[1] * y + n[1] * cos_theta,
        t[2] * x + bt[2] * y + n[2] * cos_theta,
    ])
}

/// Peso progressivo da média aritmética exata no acumulador (`1 / (sample_idx + 1)`).
#[must_use]
pub fn progressive_blend_weight(sample_idx: u32) -> f32 {
    1.0 / (sample_idx.saturating_add(1) as f32)
}

/// Probabilidade de sobrevivência da roleta russa para `throughput` no rebote `bounce`.
/// Devolve `None` quando o caminho termina (`rand_u >= prob`).
#[must_use]
pub fn russian_roulette_survival(throughput: [f32; 3], bounce: u32, rand_u: f32) -> Option<f32> {
    if bounce < PATHTRACE_RR_MIN_BOUNCE {
        return Some(1.0);
    }
    let max_c = throughput[0].max(throughput[1]).max(throughput[2]);
    let prob = max_c.clamp(PATHTRACE_RR_MIN_PROB, PATHTRACE_RR_MAX_PROB);
    if rand_u > prob {
        None
    } else {
        Some(prob)
    }
}

/// Limita luminância extrema por amostra preservando a razão RGB (sem embranquecer luzes quentes).
#[must_use]
pub fn clamp_firefly_preserve_hue(rad: [f32; 3], max_comp: f32) -> [f32; 3] {
    if max_comp <= 0.0 || !max_comp.is_finite() {
        return rad;
    }
    let peak = rad[0].max(rad[1]).max(rad[2]);
    if peak <= max_comp || !peak.is_finite() {
        return [rad[0].max(0.0), rad[1].max(0.0), rad[2].max(0.0)];
    }
    let scale = max_comp / peak;
    [rad[0].max(0.0) * scale, rad[1].max(0.0) * scale, rad[2].max(0.0) * scale]
}

/// Fator sem viés da reamostragem ponderada (Weighted Reservoir Sampling) para NEE de múltiplas luzes.
#[must_use]
pub fn reservoir_nee_scale(total_weight: f32, selected_weight: f32) -> f32 {
    if total_weight <= 0.0 || selected_weight <= 0.0 || !total_weight.is_finite() || !selected_weight.is_finite() {
        return 0.0;
    }
    total_weight / selected_weight
}

/// Intensidade do denoiser espaço-temporal SVGF aplicada após o path tracer progressivo:
/// forte em poucas amostras (`2 s`) para eliminar ruído residual em janelas/interiores e decrescente
/// conforme as amostras se acumulam até convergir sem borramento.
#[must_use]
pub fn pathtrace_denoise_strength(samples: u32, still: bool) -> f32 {
    if still {
        return (0.45 / (1.0 + (samples as f32) / 32.0)).clamp(0.15, 0.45);
    }
    (0.82 / (1.0 + (samples as f32) / 140.0)).clamp(0.28, 0.82)
}

/// `F0` dielétrico/metálico padrão do PBR de Hestia.
#[must_use]
pub fn surface_f0(albedo: [f32; 3], metalness: f32, specular: f32) -> [f32; 3] {
    let diel = 0.08 * specular;
    [
        diel * (1.0 - metalness) + albedo[0] * metalness,
        diel * (1.0 - metalness) + albedo[1] * metalness,
        diel * (1.0 - metalness) + albedo[2] * metalness,
    ]
}

/// Limite de caminhos primários por submissão compute no path tracing para evitar TDR da GPU e manter cancelamento ágil (`G-027-final`).
// spec: G-027-final — orçamento ≤ ~524k caminhos/dispatch (~150–300 ms em GPU média a 4K).
pub const PATHTRACE_MAX_PATHS_PER_SUBMIT: u64 = 524_288;

/// Plano de fatiamento em faixas horizontais de um quadro do path tracer (`offset_x, offset_y, w, h`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PathTraceTilePlan {
    pub spp: u32,
    pub tiles: Vec<[u32; 4]>,
}

/// Divide `(width × height)` em faixas alinhadas ao grupo de trabalho (`PATHTRACE_WORKGROUP_SIZE = 8`)
/// garantindo que cada submissão à GPU fique abaixo de [`PATHTRACE_MAX_PATHS_PER_SUBMIT`].
#[must_use]
pub fn pathtrace_capture_dispatch_plan(width: u32, height: u32, still: bool) -> PathTraceTilePlan {
    let w = width.max(1);
    let h = height.max(1);
    let spp = if !still {
        1
    } else if u64::from(w) * u64::from(h) <= 1_048_576 {
        // spec: G-027-final — até ~1 MP usa 2 spp por passo; acima disso (1080p/4K) 1 spp mantém tiles curtos.
        2
    } else {
        1
    };
    let row_paths = u64::from(w).saturating_mul(u64::from(spp)).max(1);
    let total_paths = row_paths.saturating_mul(u64::from(h));
    if total_paths <= PATHTRACE_MAX_PATHS_PER_SUBMIT {
        return PathTraceTilePlan {
            spp,
            tiles: vec![[0, 0, w, h]],
        };
    }
    let max_rows = (PATHTRACE_MAX_PATHS_PER_SUBMIT / row_paths) as u32;
    let rows_per_tile = (max_rows / PATHTRACE_WORKGROUP_SIZE)
        .saturating_mul(PATHTRACE_WORKGROUP_SIZE)
        .max(PATHTRACE_WORKGROUP_SIZE);
    let mut tiles = Vec::new();
    let mut y = 0_u32;
    while y < h {
        let th = (h - y).min(rows_per_tile);
        tiles.push([0, y, w, th]);
        y = y.saturating_add(th);
    }
    PathTraceTilePlan { spp, tiles }
}

fn normalize3(v: [f32; 3]) -> [f32; 3] {
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if len > 1e-12 {
        [v[0] / len, v[1] / len, v[2] / len]
    } else {
        [0.0, 0.0, 1.0]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn halton_subpixel_fica_dentro_do_pixel_e_e_deterministico() {
        for idx in 0..64 {
            let [jx, jy] = halton_jitter_subpixel(idx);
            assert!((-0.5..=0.5).contains(&jx), "jx fora de [-0.5, 0.5]: {jx}");
            assert!((-0.5..=0.5).contains(&jy), "jy fora de [-0.5, 0.5]: {jy}");
        }
        assert_ne!(halton_jitter_subpixel(0), halton_jitter_subpixel(1));
    }

    #[test]
    fn amostragem_cosseno_respeita_hemisferio_e_pdf() {
        let n = [0.0, 0.0, 1.0];
        let (d, pdf) = cosine_hemisphere_sample(0.25, 0.4, n);
        let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        assert!((len - 1.0).abs() < 1e-5);
        assert!(d[2] > 0.0);
        assert!((pdf - d[2] / PI).abs() < 1e-5);
    }

    #[test]
    fn ggx_halfvector_converge_para_normal_com_roughness_baixa() {
        let n = [0.0, 1.0, 0.0];
        let h = ggx_sample_halfvector(0.5, 0.2, 0.001, n);
        assert!(h[1] > 0.999, "microfaceta quasi-espelhada deve apontar perto de N: {h:?}");
    }

    #[test]
    fn media_progressiva_converge_monotonamente() {
        assert!((progressive_blend_weight(0) - 1.0).abs() < 1e-6);
        assert!((progressive_blend_weight(1) - 0.5).abs() < 1e-6);
        assert!((progressive_blend_weight(9) - 0.1).abs() < 1e-6);
        let mut avg = 0.0_f32;
        for i in 0..100_u32 {
            let w = progressive_blend_weight(i);
            avg = avg * (1.0 - w) + 42.0 * w;
        }
        assert!((avg - 42.0).abs() < 1e-4);
    }

    #[test]
    fn roleta_russa_preserva_primeiro_rebote_e_corta_vazios() {
        assert_eq!(russian_roulette_survival([0.01, 0.01, 0.01], 0, 0.99), Some(1.0));
        assert_eq!(russian_roulette_survival([0.02, 0.02, 0.02], 1, 0.99), None);
        assert_eq!(russian_roulette_survival([0.8, 0.8, 0.8], 1, 0.5), Some(0.8));
    }

    #[test]
    fn clamp_firefly_preserva_matiz() {
        let warm = clamp_firefly_preserve_hue([48.0, 24.0, 12.0], PATHTRACE_FIREFLY_CLAMP);
        assert!((warm[0] - 24.0).abs() < 1e-5);
        assert!((warm[1] - 12.0).abs() < 1e-5);
        assert!((warm[2] - 6.0).abs() < 1e-5);
    }

    #[test]
    fn reservoir_nee_conserva_media_esperada() {
        assert_eq!(reservoir_nee_scale(0.0, 1.0), 0.0);
        assert_eq!(reservoir_nee_scale(5.0, 0.0), 0.0);
        assert!((reservoir_nee_scale(10.0, 2.5) - 4.0).abs() < 1e-6);
        assert!(pathtrace_denoise_strength(8, false) > pathtrace_denoise_strength(96, false));
        assert!(pathtrace_denoise_strength(0, true) < pathtrace_denoise_strength(0, false));
    }

    #[test]
    fn fatiamento_pathtrace_cobre_resolucao_sem_sobreposicao_e_respeita_teto() {
        let small = pathtrace_capture_dispatch_plan(640, 480, false);
        assert_eq!(small.spp, 1);
        assert_eq!(small.tiles, vec![[0, 0, 640, 480]]);

        for (w, h, still) in [(1280, 720, true), (1920, 1080, true), (3840, 2160, true), (3840, 2160, false)] {
            let plan = pathtrace_capture_dispatch_plan(w, h, still);
            assert!(plan.tiles.len() > 1, "{w}x{h} still={still} deve fatiar");
            let mut next_y = 0_u32;
            for &[tx, ty, tw, th] in &plan.tiles {
                assert_eq!(tx, 0);
                assert_eq!(ty, next_y);
                assert_eq!(tw, w);
                assert!(th > 0);
                next_y += th;
                if next_y < h {
                    assert_eq!(th % PATHTRACE_WORKGROUP_SIZE, 0);
                }
                let paths = u64::from(tw) * u64::from(th) * u64::from(plan.spp);
                assert!(paths <= PATHTRACE_MAX_PATHS_PER_SUBMIT, "{w}x{h}: paths={paths}");
            }
            assert_eq!(next_y, h);
        }
    }

    #[test]
    fn portais_agrupam_vidro_coplanar_e_escalonam_lotes_pos_aa() {
        assert_eq!(std::mem::size_of::<PtPortal>(), 64);
        assert_eq!(std::mem::size_of::<PtPortalsUniform>(), 1040);

        let positions = vec![
            [0.0, 0.0, 1.0],
            [2.0, 0.0, 1.0],
            [2.0, 0.0, 2.5],
            [0.0, 0.0, 2.5],
        ];
        let indices = vec![0, 1, 2, 0, 2, 3];
        let glass = crate::rt::GpuTriSurface {
            albedo_metal: [0.9, 0.95, 1.0, 0.1],
            emissive_flags: [0.0, 0.0, 0.0, 7.5],
            normal_pad: [0.0, 1.0, 0.0, 0.05],
        };
        let portals = extract_window_portals(&positions, &indices, &[glass, glass]);
        assert_eq!(portals.len(), 1);
        assert!((portals[0].center_area[3] - 3.0).abs() < 1e-4, "area={}", portals[0].center_area[3]);
        assert!((portals[0].center_area[0] - 1.0).abs() < 1e-4);
        assert!((portals[0].center_area[2] - 1.75).abs() < 1e-4);

        // Escala de lotes pós-AA: respeita 4 spp nos 4 passos Halton e acelera para até 16 spp depois.
        assert_eq!(capture_batch_spp(103, 4, 16, 0, true, 0, CAPTURE_AA_SUBPIXEL_BATCHES), 4);
        assert_eq!(capture_batch_spp(103, 4, 16, 8, true, 2, CAPTURE_AA_SUBPIXEL_BATCHES), 4);
        assert_eq!(capture_batch_spp(103, 4, 16, 16, true, 4, CAPTURE_AA_SUBPIXEL_BATCHES), 16);
        assert_eq!(capture_batch_spp(103, 4, 16, 96, true, 9, CAPTURE_AA_SUBPIXEL_BATCHES), 7);
        assert_eq!(capture_batch_spp(103, 4, 16, 4, false, 1, CAPTURE_AA_SUBPIXEL_BATCHES), 12);
    }
}
