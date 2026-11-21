//! Câmera perspectiva de `CONTRATO-CENA §3.7` e reverse-Z de `SPEC-CAMERA-LENTE §4.3`.
//!
//! Sem GPU: verifica a matriz que o frame graph usa (`view_projection`) e a codificação de
//! profundidade declarada (`d = 1` no near, `d = 0` no far).

use render_core::{Camera, Vec3};

fn camera() -> Camera {
    Camera::look_at(Vec3::new(0.0, -10.0, 1.6), Vec3::new(0.0, 5.0, 5.0), Vec3::new(0.0, 0.0, 1.0))
}

#[test]
fn reverse_z_mapeia_near_para_um_e_far_para_zero() {
    let camera = camera();
    let aspect = 16.0 / 9.0;
    let projection = camera.projection_matrix(aspect, true).expect("projeção válida");
    let view = camera.view_matrix().expect("view");
    // A `view_projection` é mundo→clip; aqui o ponto já está em espaço de visão, então usamos P.
    let project = |view_pos: Vec3| {
        let clip = projection.mul_vec4([view_pos.x, view_pos.y, view_pos.z, 1.0]);
        clip[2] / clip[3]
    };
    // O ponto precisa estar no eixo: `view_space(posição + forward·distância)`.
    let forward = (camera.target - camera.position).try_normalized().expect("frente");
    let origin = camera.position;
    let near = view.transform_point(origin + forward * camera.near);
    let far = view.transform_point(origin + forward * camera.far);
    assert!((project(near) - 1.0).abs() < 1e-4, "near → d = {}", project(near));
    assert!(project(far).abs() < 1e-4, "far → d = {}", project(far));
    assert!((camera.view_z_from_ndc(1.0, true) + camera.near).abs() < 1e-5);
    assert!((camera.view_z_from_ndc(0.0, true) + camera.far).abs() < 1e-2);
}

#[test]
fn fov_vertical_deriva_o_horizontal_pelo_aspect() {
    let camera = camera();
    let aspect = 16.0 / 9.0;
    assert!((camera.tan_half_fov_x(aspect) - camera.tan_half_fov_y() * aspect).abs() < 1e-6);
    assert!(camera.fov_x_deg(aspect) > camera.fov_y_deg());
    assert!((camera.fov_y_deg() - 60.0).abs() < 1e-3, "default de §3.7 = 60°");
}

#[test]
fn projecao_leva_borda_do_fov_horizontal_para_ndc_um() {
    let camera = camera();
    let aspect = 16.0 / 9.0;
    let tan_x = camera.tan_half_fov_x(aspect);
    let ndc = camera
        .project_view_to_ndc(Vec3::new(tan_x * camera.near, 0.0, -camera.near), aspect, true)
        .expect("projeta");
    assert!((ndc.x - 1.0).abs() < 1e-4, "borda direita em x = {}", ndc.x);
}

#[test]
fn unproject_de_ndc_centro_devolve_ponto_no_eixo_da_camera() {
    let camera = camera();
    let aspect = 16.0 / 9.0;
    let view_pos = camera.unproject_ndc(Vec3::new(0.0, 0.0, 0.5), aspect, true).expect("unproject");
    assert!(view_pos.x.abs() < 1e-4, "x = {}", view_pos.x);
    assert!(view_pos.y.abs() < 1e-4, "y = {}", view_pos.y);
    assert!(view_pos.z < 0.0, "frente em −Z, z = {}", view_pos.z);
}
