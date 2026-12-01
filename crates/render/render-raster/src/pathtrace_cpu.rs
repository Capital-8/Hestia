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
}
