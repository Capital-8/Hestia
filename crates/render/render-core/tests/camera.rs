//! Câmera: unproject/reverse-Z/FOV/jitter — `T-V1-033` a `T-V1-036`.
//!
//! Fixture: `tests/render/fixtures/camera.json` (pose do `CONTRATO-CENA §3.7`, fovY 60°).
//! Tolerâncias: 1e-5 para unproject/reprojeção (T-V1-033), 1e-6 para `tanX = tanY·aspect`
//! (T-V1-034), média do jitter exata a 1e-6 (T-V1-035) e erro **relativo** de 1e-4 na
//! reconstrução de profundidade (fecha a lacuna L-05 por faixa near/far).

use render_core::camera::{taa_grid_jitter, Camera};
use render_core::math::Vec3;
use render_core::params::{CAMERA_FOV_AXIS_V1, CAMERA_FOV_Y_DEFAULT, DEPTH_RELATIVE_EPSILON, TAA_JITTER_SAMPLES};

const CAMERA_JSON: &str = include_str!("../../../../tests/render/fixtures/camera.json");
const ASPECT: f32 = 16.0 / 9.0;

fn fixture_camera() -> Camera {
    serde_json::from_str(CAMERA_JSON).expect("camera.json decodifica nos tipos de CONTRATO-CENA §3.7")
}

#[test]
fn t_v1_033_unproject_e_profundidade_nos_extremos() {
    let camera = fixture_camera();
    let projection = camera.projection_matrix(ASPECT, true).expect("projeção perspectiva válida");
    let inverse = projection.inverse().expect("projeção invertível");

    for (x, y) in [(-0.95, -0.9), (-0.3, 0.4), (0.0, 0.0), (0.6, -0.2), (0.99, 0.95)] {
        for ndc_z in [1.0_f32, 0.75, 0.5, 0.25, 0.0] {
            let ndc = Vec3::new(x, y, ndc_z);
            let clip = inverse.mul_vec4([ndc.x, ndc.y, ndc.z, 1.0]);
            assert!(clip[3].abs() > f32::EPSILON);
            let view_pos = Vec3::new(clip[0] / clip[3], clip[1] / clip[3], clip[2] / clip[3]);

            // A função pública precisa concordar com a inversa explícita (P⁻¹ · ndc).
            let via_api = camera.unproject_ndc(ndc, ASPECT, true).expect("unproject");
            assert!(via_api.approx_eq(view_pos, 1e-5), "unproject difere: {via_api:?} × {view_pos:?}");

            let round_trip = camera.project_view_to_ndc(view_pos, ASPECT, true).expect("reprojeção");
            assert!(round_trip.approx_eq(ndc, 1e-5), "reprojeção {round_trip:?} ≠ {ndc:?}");
        }
    }

    // reverse-Z [0,1]: d=1 no near, d=0 no far.
    let near_depth = -camera.view_z_from_ndc(1.0, true);
    let far_depth = -camera.view_z_from_ndc(0.0, true);
    assert!((near_depth - camera.near).abs() < 1e-4, "near = {near_depth}");
    assert!((far_depth - camera.far).abs() < 1e-2, "far = {far_depth}");
}

#[test]
fn t_v1_034_fov_por_eixo_e_default_vertical() {
    let camera = fixture_camera();
    let tan_y = camera.tan_half_fov_y();
    let tan_x = camera.tan_half_fov_x(ASPECT);
    assert!((tan_x - tan_y * ASPECT).abs() < 1e-6, "tanX = tanY·aspect: {tan_x} × {}", tan_y * ASPECT);

    // 60° vertical não é 60° horizontal em 16:9.
    let vertical = camera.fov_y_deg();
    let horizontal = camera.fov_x_deg(ASPECT);
    assert!((vertical - 60.0).abs() < 1e-4, "fovY da fixture = {vertical}");
    assert!((horizontal - 60.0).abs() > 1.0, "fovX deveria diferir de 60°: {horizontal}");

    // O default não muda com o eixo: o único escalar do fio é vertical.
    assert!((Camera::default().fov_y - CAMERA_FOV_Y_DEFAULT).abs() < f32::EPSILON);
    assert_eq!(Camera::fov_axis(), CAMERA_FOV_AXIS_V1);
    assert_eq!(CAMERA_FOV_AXIS_V1, "vertical");
}

#[test]
fn t_v1_035_media_dos_jitters_e_a_projecao_base() {
    let camera = fixture_camera();
    let base = camera.projection_matrix(ASPECT, true).expect("projeção base");

    let mut sum = [0.0_f64; 16];
    let mut changed = 0;
    for index in 0..TAA_JITTER_SAMPLES as u32 {
        let jitter = taa_grid_jitter(index);
        let jittered = camera.jittered_projection_matrix(ASPECT, jitter, true).expect("projeção jitterizada");
        if jittered != base {
            changed += 1;
        }
        for (slot, value) in sum.iter_mut().zip(jittered.0) {
            *slot += f64::from(value);
        }
    }
    assert!(changed > 0, "o jitter precisa deslocar a projeção");
    let samples = TAA_JITTER_SAMPLES as f64;
    for (index, value) in sum.iter().enumerate() {
        let mean = value / samples;
        assert!((mean - f64::from(base.0[index])).abs() < 1e-6, "média[{index}] = {mean} ≠ {}", base.0[index]);
    }

    // Reprodução/picking usam a versão não jitterizada: `jittered(0)` nunca é a base por acidente.
    let view_pos = Vec3::new(1.0, -2.0, -6.0);
    let unjittered = camera.project_view_to_ndc(view_pos, ASPECT, true).expect("projeção");
    let jittered = camera.jittered_projection_matrix(ASPECT, taa_grid_jitter(3), true).expect("projeção jitter");
    let clip = jittered.mul_vec4([view_pos.x, view_pos.y, view_pos.z, 1.0]);
    let jittered_ndc = Vec3::new(clip[0] / clip[3], clip[1] / clip[3], clip[2] / clip[3]);
    assert!(!jittered_ndc.approx_eq(unjittered, 1e-7));
}

#[test]
fn t_v1_036_reverse_z_e_monotonico_e_codificacao_declarada() {
    let camera = fixture_camera();

    // Épsilon por faixa (L-05): absoluto derivado do far, 1e-4 relativo no far.
    let tolerance = camera.depth_tolerance() as f32;
    assert!((tolerance - 0.1).abs() < 1e-6, "tolerância de 1000 m = {tolerance}");

    // Reverse-Z: d=1 → −near, d=0 → −far.
    assert!((camera.view_z_from_ndc(1.0, true) + camera.near).abs() < 1e-4);
    assert!((camera.view_z_from_ndc(0.0, true) + camera.far).abs() <= tolerance);

    // Não-reverse, declarada pelo chamador: d=0 → −near, d=1 → −far.
    assert!((camera.view_z_from_ndc(0.0, false) + camera.near).abs() < 1e-4);
    assert!((camera.view_z_from_ndc(1.0, false) + camera.far).abs() <= tolerance);

    // Reconstrução monotônica em 0,1…1000 m (L-05: erro relativo, não épsilon global).
    assert!((DEPTH_RELATIVE_EPSILON - 1e-4).abs() < f64::EPSILON);
    let mut previous = 0.0_f32;
    for step in 0..=200 {
        let t = step as f32 / 200.0;
        let distance = camera.near + (camera.far - camera.near) * t;
        let ndc = camera.ndc_from_view_z(-distance, true);
        let reconstructed = camera.linear_depth_from_ndc(ndc, true);
        let absolute = (reconstructed - distance).abs();
        let relative = absolute / distance;
        assert!(
            absolute <= tolerance + 1e-4,
            "profundidade {distance} m reconstruiu {reconstructed} (erro {absolute} m)"
        );
        if distance <= 100.0 {
            assert!(
                relative < DEPTH_RELATIVE_EPSILON as f32,
                "perto do near o erro relativo {relative} excede 1e-4 em {distance} m"
            );
        }
        assert!(reconstructed >= previous - 1e-4, "reconstrução não monotônica em {distance} m");
        previous = reconstructed;
    }

    // A câmera default não aceita pose degenerada.
    let mut broken = camera;
    broken.target = broken.position;
    assert!(broken.validate().is_err());
    assert!(camera.validate().is_ok());
}
