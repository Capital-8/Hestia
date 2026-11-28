//! Espelho CPU do arredondamento de arestas (ficha W69: `edges.rs` + `shaders/edges.wgsl`).
//!
//! O passe lê a normal geométrica (`gbuffer.geomNormal`), a normal de sombreamento
//! (`gbuffer.normalRough`) e a profundidade reverse-Z do GBuffer. Para cada pixel ele amostra um
//! anel de 8 direções no raio do chanfro — convertido de metros para pixels pela profundidade
//! linear e pela focal em pixels. Uma amostra só entra quando a descontinuidade de normal indica
//! uma aresta viva e a diferença de profundidade fica dentro do gate do próprio chanfro; acima
//! disso é silhueta/outro objeto e não entra (sem halo). A normal de sombreamento final é a média
//! ponderada das normais da vizinhança aceitas, o que curva a iluminação sem tocar na geometria.
//!
//! As funções abaixo são puras e a mesma ordem de operações está no WGSL; os valores dos testes são
//! literais (calculados à mão), nunca derivados do código testado.

use crate::params::{
    EDGES_BLEND_STRENGTH, EDGES_DEPTH_FADE_START, EDGES_DEPTH_RADIUS_FACTOR, EDGES_DEPTH_RELATIVE_EPS, EDGES_MIN_RADIUS_PX, EDGES_NORMAL_FULL_DN,
    EDGES_NORMAL_MIN_DN, EDGES_RADIUS_MAX_PX, EDGES_RADIUS_MM_MAX, EDGES_TAPS, EDGES_WEIGHT_EPS,
};

/// Decisão pura da ligação (ficha W69, rodada 2): a passada só curva normais quando
/// `quality.edges.enabled` e o raio é finito e positivo. Devolve o raio em **metros** (a faixa do
/// contrato é `0…30` mm; acima disso o pass limita defensivamente). `None` = desligado: o grafo
/// aponta o grupo 1 binding 8 para a normal do GBuffer e não roda o compute (imagem idêntica).
#[must_use]
pub fn edges_radius_m(quality: &render_core::settings::Quality) -> Option<f32> {
    if !quality.edges_enabled() {
        return None;
    }
    let radius_mm = quality.edges_radius_mm();
    if !radius_mm.is_finite() || radius_mm <= 0.0 {
        return None;
    }
    Some((radius_mm.min(f64::from(EDGES_RADIUS_MM_MAX))) as f32 * 0.001)
}

/// `smoothstep` de WGSL/GLSL (Hermite), com o mesmo tratamento de intervalo nulo.
#[must_use]
pub fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let span = edge1 - edge0;
    if span.abs() <= f32::EPSILON {
        return if x < edge0 { 0.0 } else { 1.0 };
    }
    let t = ((x - edge0) / span).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Raio do chanfro em pixels: `raio_m · focal_px / profundidade_linear`, limitado a
/// [`EDGES_RADIUS_MAX_PX`]. Profundidade inválida/zero devolve 0 (pixel de céu não tem aresta).
#[must_use]
pub fn edge_radius_px(radius_m: f32, linear_depth: f32, focal_px: f32) -> f32 {
    if !radius_m.is_finite() || !linear_depth.is_finite() || !focal_px.is_finite() || radius_m <= 0.0 || linear_depth <= 0.0 || focal_px <= 0.0 {
        return 0.0;
    }
    (radius_m * focal_px / linear_depth).clamp(0.0, EDGES_RADIUS_MAX_PX)
}

/// `true` quando o raio tem footprint de tela suficiente (`>= 0,5 px`); abaixo disso o shader
/// copia a normal sem amostrar o anel.
#[must_use]
pub fn edge_active(radius_px: f32) -> bool {
    radius_px.is_finite() && radius_px >= EDGES_MIN_RADIUS_PX
}

/// Gate de profundidade do chanfro (m): o raio precisa cruzar a aresta, então a diferença aceita é
/// proporcional ao próprio raio; a folga relativa cobre superfícies rasantes e não cresce o halo.
#[must_use]
pub fn depth_gate_m(radius_m: f32, linear_depth: f32) -> f32 {
    if !radius_m.is_finite() || !linear_depth.is_finite() || radius_m <= 0.0 || linear_depth <= 0.0 {
        return 0.0;
    }
    (EDGES_DEPTH_RADIUS_FACTOR * radius_m).max(linear_depth * EDGES_DEPTH_RELATIVE_EPS)
}

/// Peso pela diferença de profundidade: 1 na mesma superfície, 0 a partir do gate. `neighbor_depth`
/// é a profundidade linear positiva; `<= 0` é céu e nunca entra.
#[must_use]
pub fn depth_weight(center_depth: f32, neighbor_depth: f32, gate_m: f32) -> f32 {
    if !center_depth.is_finite() || !neighbor_depth.is_finite() || neighbor_depth <= 0.0 || gate_m <= 0.0 {
        return 0.0;
    }
    let delta = (neighbor_depth - center_depth).abs();
    1.0 - smoothstep(EDGES_DEPTH_FADE_START * gate_m, gate_m, delta)
}

/// Limiar de silhueta: fundo (profundidade `<= 0`) ou diferença acima do gate é outro objeto; a
/// aresta só é arredondada quando as duas faces estão dentro do mesmo chanfro.
#[must_use]
pub fn is_silhouette(center_depth: f32, neighbor_depth: f32, gate_m: f32) -> bool {
    if !neighbor_depth.is_finite() || neighbor_depth <= 0.0 || gate_m <= 0.0 {
        return true;
    }
    (neighbor_depth - center_depth).abs() > gate_m
}

/// Peso pela descontinuidade da normal **geométrica**: `dn = 1 − n0·n1`; plano não pesa e aresta
/// acima de ~45° satura em 1.
#[must_use]
pub fn normal_weight(center_geom: [f32; 3], neighbor_geom: [f32; 3]) -> f32 {
    let dot = center_geom[0] * neighbor_geom[0] + center_geom[1] * neighbor_geom[1] + center_geom[2] * neighbor_geom[2];
    let dn = 1.0 - dot;
    smoothstep(EDGES_NORMAL_MIN_DN, EDGES_NORMAL_FULL_DN, dn)
}

/// Peso de uma amostra do anel: a normal diz que há aresta e a profundidade diz que é a mesma
/// superfície. Silhueta devolve 0 (não entra na média).
#[must_use]
pub fn tap_weight(radius_m: f32, center_depth: f32, neighbor_depth: f32, center_geom: [f32; 3], neighbor_geom: [f32; 3]) -> f32 {
    let gate = depth_gate_m(radius_m, center_depth);
    if is_silhouette(center_depth, neighbor_depth, gate) {
        return 0.0;
    }
    normal_weight(center_geom, neighbor_geom) * depth_weight(center_depth, neighbor_depth, gate)
}

fn normalize(v: [f32; 3]) -> [f32; 3] {
    let length = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if length <= f32::EPSILON {
        [0.0, 0.0, 1.0]
    } else {
        [v[0] / length, v[1] / length, v[2] / length]
    }
}

/// Mistura a normal de sombreamento do centro com as amostras aceitas do anel. Devolve a normal
/// curvada e a confiança (`soma dos pesos / EDGES_TAPS`); sem amostras, copia o centro.
#[must_use]
pub fn blend_normal(center: [f32; 3], samples: &[([f32; 3], f32)]) -> ([f32; 3], f32) {
    let mut sum_w = 0.0_f32;
    let mut sum_n = [0.0_f32; 3];
    for (normal, weight) in samples {
        if !weight.is_finite() || *weight <= 0.0 {
            continue;
        }
        sum_w += *weight;
        sum_n[0] += normal[0] * *weight;
        sum_n[1] += normal[1] * *weight;
        sum_n[2] += normal[2] * *weight;
    }
    if sum_w <= EDGES_WEIGHT_EPS {
        return (normalize(center), 0.0);
    }
    let mean = normalize(sum_n);
    let strength = EDGES_BLEND_STRENGTH.clamp(0.0, 1.0);
    let bent = normalize([
        center[0] * (1.0 - strength) + mean[0] * strength,
        center[1] * (1.0 - strength) + mean[1] * strength,
        center[2] * (1.0 - strength) + mean[2] * strength,
    ]);
    (bent, (sum_w / EDGES_TAPS as f32).clamp(0.0, 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f32, b: f32) -> bool {
        (a - b).abs() < 1e-4
    }

    fn close3(a: [f32; 3], b: [f32; 3]) -> bool {
        close(a[0], b[0]) && close(a[1], b[1]) && close(a[2], b[2])
    }

    #[test]
    fn raio_em_pixels_vem_da_profundidade_e_satura_no_teto() {
        // 5 mm a 2 m com focal de 500 px: 0,005 · 500 / 2 = 1,25 px.
        assert!(close(edge_radius_px(0.005, 2.0, 500.0), 1.25));
        // 5 mm a 0,5 m: 0,005 · 500 / 0,5 = 5 px.
        assert!(close(edge_radius_px(0.005, 0.5, 500.0), 5.0));
        // 30 mm a 0,4 m: 0,030 · 500 / 0,4 = 37,5 px, saturado no teto de 24 px.
        assert!(close(edge_radius_px(0.030, 0.4, 500.0), 24.0));
        // Céu, raio zero ou entrada inválida não têm footprint.
        assert_eq!(edge_radius_px(0.005, 0.0, 500.0), 0.0);
        assert_eq!(edge_radius_px(0.0, 2.0, 500.0), 0.0);
        assert_eq!(edge_radius_px(0.005, -1.0, 500.0), 0.0);
        assert_eq!(edge_radius_px(f32::NAN, 2.0, 500.0), 0.0);
        // Meio pixel é o piso do footprint; abaixo dele o passe copia a normal.
        assert!(!edge_active(0.49));
        assert!(edge_active(0.5));
        assert!(edge_active(1.25));
    }

    #[test]
    fn gate_de_profundidade_cresce_com_o_raio_e_com_a_folga_rasante() {
        // max(4 · 0,005 = 0,02; 2 · 0,005 = 0,01) = 0,02 m.
        assert!(close(depth_gate_m(0.005, 2.0), 0.02));
        // max(0,02; 10 · 0,005 = 0,05) = 0,05 m a 10 m (folga relativa domina).
        assert!(close(depth_gate_m(0.005, 10.0), 0.05));
        // max(0,02; 0,5 · 0,005 = 0,0025) = 0,02 m: perto, o raio domina.
        assert!(close(depth_gate_m(0.005, 0.5), 0.02));
    }

    #[test]
    fn peso_por_descontinuidade_de_profundidade_tem_smoothstep_literal() {
        // Gate de 0,02 m: mesma profundidade pesa 1; 0,015 m (3/4 do gate) pesa 0,5; o gate zera.
        assert!(close(depth_weight(2.0, 2.0, 0.02), 1.0));
        assert!(close(depth_weight(2.0, 2.01, 0.02), 1.0));
        assert!(close(depth_weight(2.0, 2.015, 0.02), 0.5));
        assert!(close(depth_weight(2.0, 2.02, 0.02), 0.0));
        // Fundo (céu) nunca entra.
        assert_eq!(depth_weight(2.0, 0.0, 0.02), 0.0);
    }

    #[test]
    fn limiar_de_silhueta_rejeita_fundo_e_salto_maior_que_o_gate() {
        assert!(is_silhouette(2.0, 0.0, 0.02));
        assert!(is_silhouette(2.0, 2.03, 0.02));
        assert!(!is_silhouette(2.0, 2.02, 0.02));
        assert!(!is_silhouette(2.0, 1.98, 0.02));
    }

    #[test]
    fn peso_pela_normal_geometrica_zera_no_plano_e_satura_na_aresta_viva() {
        assert_eq!(normal_weight([0.0, 0.0, 1.0], [0.0, 0.0, 1.0]), 0.0);
        // 90°: dn = 1 − 0 = 1, saturado em 1.
        assert!(close(normal_weight([0.0, 0.0, 1.0], [1.0, 0.0, 0.0]), 1.0));
        // 30°: dn = 1 − 0,8660254 = 0,1339746; smoothstep(0,015192; 0,292893; x) = 0,39236.
        assert!(close(normal_weight([0.0, 0.0, 1.0], [0.5, 0.0, 0.866_025_4]), 0.392_36));
        // Eixo oposto (180°): dn = 2, também satura.
        assert!(close(normal_weight([0.0, 0.0, 1.0], [0.0, 0.0, -1.0]), 1.0));
    }

    #[test]
    fn amostra_na_silhueta_nao_entra_na_mistura() {
        let center = [0.0, 0.0, 1.0];
        let flat = [0.0, 0.0, 1.0];
        let turned = [1.0, 0.0, 0.0];
        // 2 m para 2,5 m é um salto de 0,5 m > gate de 0,02 m: silhueta, peso 0.
        assert_eq!(tap_weight(0.005, 2.0, 2.5, center, turned), 0.0);
        // Mesma superfície com normal virada: 90° e Δz = 0 ⇒ peso 1.
        assert!(close(tap_weight(0.005, 2.0, 2.0, center, turned), 1.0));
        // Mesma profundidade e normal plana: não há aresta.
        assert_eq!(tap_weight(0.005, 2.0, 2.0, center, flat), 0.0);
    }

    #[test]
    #[allow(clippy::approx_constant)] // 0,7071068 é o literal da bissetriz 45°/45° do contrato, não π.
    fn mistura_metade_a_metade_de_duas_faces_fica_na_bissetriz() {
        let center = [0.0, 0.0, 1.0];
        let other = [1.0, 0.0, 0.0];
        let samples = [
            (other, 1.0),
            (other, 1.0),
            (other, 1.0),
            (other, 1.0),
            (center, 1.0),
            (center, 1.0),
            (center, 1.0),
            (center, 1.0),
        ];
        let (bent, confidence) = blend_normal(center, &samples);
        // Média (0,5; 0; 0,5) normalizada = (0,7071068; 0; 0,7071068); 8 pesos de 8 ⇒ confiança 1.
        assert!(close3(bent, [0.707_106_8, 0.0, 0.707_106_8]));
        assert!(close(confidence, 1.0));
    }

    #[test]
    fn uma_amostra_em_oito_curva_pouco_a_normal() {
        let center = [0.0, 0.0, 1.0];
        let other = [1.0, 0.0, 0.0];
        let mut samples = vec![(center, 1.0); 7];
        samples.push((other, 1.0));
        let (bent, confidence) = blend_normal(center, &samples);
        // Soma (1; 0; 7) / 8 normalizada = (0,1414214; 0; 0,9899495).
        assert!(close3(bent, [0.141_421_4, 0.0, 0.989_949_5]));
        assert!(close(confidence, 1.0));
    }

    #[test]
    fn sem_amostras_copia_a_normal_e_zera_a_confianca() {
        let center = [0.0, 0.6, 0.8];
        let (bent, confidence) = blend_normal(center, &[]);
        assert_eq!(bent, center);
        assert_eq!(confidence, 0.0);
    }

    #[test]
    fn ligacao_so_roda_com_arestas_ligadas_e_raio_positivo() {
        use render_core::settings::{EdgesSettings, Quality};
        // Ausente no projeto/fio = desligado (imagem de hoje; o binding usa a normal do GBuffer).
        assert_eq!(edges_radius_m(&Quality::default()), None);
        // 8 mm ligado ⇒ 0,008 m.
        let on = Quality {
            edges: Some(EdgesSettings { enabled: true, radius_mm: 8.0 }),
            ..Quality::default()
        };
        assert_eq!(edges_radius_m(&on), Some(0.008));
        // Desligado mesmo com raio válido não curva nada.
        let off = Quality {
            edges: Some(EdgesSettings {
                enabled: false,
                radius_mm: 8.0,
            }),
            ..Quality::default()
        };
        assert_eq!(edges_radius_m(&off), None);
        // Raio zero: sem footprint, não roda.
        let zero = Quality {
            edges: Some(EdgesSettings { enabled: true, radius_mm: 0.0 }),
            ..Quality::default()
        };
        assert_eq!(edges_radius_m(&zero), None);
        // Acima do teto do contrato o pass limita em 30 mm = 0,03 m.
        let high = Quality {
            edges: Some(EdgesSettings {
                enabled: true,
                radius_mm: 45.0,
            }),
            ..Quality::default()
        };
        // 30 mm em metros tem representação f32 um pouco acima de 0,03 (0,030000001).
        assert!(close(edges_radius_m(&high).expect("ligado"), 0.03));
    }
}
