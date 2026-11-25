//! Máscara do chão do mundo por profundidade (F2.8): lógica **pura** espelhada em `gbuffer.wgsl`.
//!
//! O chão é desenhado num segundo passe do GBuffer, depois do projeto. O fragmento do chão lê a
//! profundidade do projeto (cópia feita entre os dois passes), reconstrói o ponto de mundo do projeto
//! naquele pixel e mede a **distância vertical** até o plano do chão; abaixo da tolerância o fragmento
//! é descartado e a visão primária mostra o piso/laje/terreno coplanar. Ver `docs/render/PISO-MASCARA.md`.
//!
//! W26b: o chão sintético é **auxiliar de visibilidade**, não oclusor. Além de sair do CSM/BVH
//! (`ground::casts_shadow`), ele é marcado no GBuffer (`ext.a = 1`) e o GTAO ignora um vizinho do
//! chão quando o receptor está a menos de 2 cm dele (`ignores_ground_occluder`), mesmo critério da
//! máscara: sem isso o plano a 1 cm escurecia o piso/terreno coplanar.
//!
//! Tudo aqui tem espelho no shader (`fs_ground`); os testes de CPU fixam os valores e o teste de
//! validação do WGSL confere que as constantes espelhadas continuam iguais.

use crate::params::{GROUND_MASK_DEPTH_STEPS, GROUND_MASK_RECON_REL_ERROR, GROUND_MASK_TOLERANCE_M};

/// Profundidade reverse-Z (`1` no near, `0` no far) de um ponto à distância de vista `z_view` (m).
#[must_use]
pub fn reverse_z_depth(near: f32, far: f32, z_view: f32) -> f32 {
    near * (far - z_view) / (z_view * (far - near))
}

/// Distância de vista (m) de uma profundidade reverse-Z: inverso de [`reverse_z_depth`].
#[must_use]
pub fn view_distance(near: f32, far: f32, depth: f32) -> f32 {
    near * far / (near + depth * (far - near))
}

/// Menor passo representável (1 ULP `f32`) acima de `value`, igual ao `bitcast<f32>(bitcast<u32>(d) + 1u) − d` do shader.
#[must_use]
pub fn next_ulp(value: f32) -> f32 {
    f32::from_bits(value.to_bits() + 1) - value
}

/// Passo de profundidade em metros na distância `z_view`: 1 ULP do reverse-Z convertido para
/// distância de vista (`|dz/dd| = z²·(far−near)/(near·far)`) mais o erro relativo da reconstrução.
#[must_use]
pub fn depth_step_m(near: f32, far: f32, z_view: f32) -> f32 {
    let depth = reverse_z_depth(near, far, z_view);
    let quantization = next_ulp(depth) * z_view * z_view * (far - near) / (near * far);
    quantization + z_view * GROUND_MASK_RECON_REL_ERROR
}

/// Mesma conta de [`depth_step_m`] pelos coeficientes `(a, b)` de `z = a/(d−b)` que o shader recebe
/// (`Camera::depth_reconstruction`): `|dz/dd| = |a|/(d−b)²`.
#[must_use]
pub fn depth_step_m_from_ab(a: f32, b: f32, depth: f32) -> f32 {
    let denominator = depth - b;
    let z_view = (-a / denominator).abs();
    next_ulp(depth) * a.abs() / (denominator * denominator) + z_view * GROUND_MASK_RECON_REL_ERROR
}

/// Tolerância (m) da máscara na distância `z_view`: `max(GROUND_MASK_TOLERANCE_M, N · passo)`.
/// `base_m` e `steps` são os valores que o uniform leva ao shader (constantes de `params.rs`).
#[must_use]
pub fn tolerance_m(near: f32, far: f32, z_view: f32, base_m: f32, steps: f32) -> f32 {
    base_m.max(steps * depth_step_m(near, far, z_view))
}

/// [`tolerance_m`] com as constantes padrão da spec.
#[must_use]
pub fn default_tolerance_m(near: f32, far: f32, z_view: f32) -> f32 {
    tolerance_m(near, far, z_view, GROUND_MASK_TOLERANCE_M, GROUND_MASK_DEPTH_STEPS)
}

/// Decisão da máscara para um fragmento do chão: `true` = descartar.
///
/// - `project_depth`: profundidade reverse-Z do projeto no pixel (`0` = nada desenhado ali);
/// - `vertical_separation_m`: distância vertical assinada do ponto do projeto ao plano do chão
///   (positivo = projeto acima do chão), já medida no mundo.
///
/// Projeto bem acima do chão nunca chega aqui (o teste de profundidade já o esconde); projeto bem abaixo
/// (piso abaixo do nível) cobre `|Δ| ≥ tolerância` e o chão continua à frente.
#[must_use]
pub fn masks_ground(project_depth: f32, vertical_separation_m: f32, tolerance_m: f32) -> bool {
    project_depth > 0.0 && vertical_separation_m.abs() < tolerance_m
}

/// A oclusão de um vizinho do chão sintético deve ser ignorada para o receptor? (W26b)
///
/// Mesmo critério da máscara de visão: quando o receptor está a menos de `tolerance_m` (2 cm) da
/// cota do vizinho do chão, o chão não conta como oclusor — ele é auxiliar de visibilidade e não
/// pode escurecer o piso/terreno coplanar (AO/GTAO). Fora da tolerância (receptor acima de 2 cm do
/// chão) ele continua ocluindo normalmente. O shader espelha em `ao.wgsl::ignores_ground_occluder`
/// (a tolerância vem do uniform `frame.depth_ab.z`).
#[must_use]
pub fn ignores_ground_occluder(neighbor_is_ground: bool, vertical_dz_m: f32, tolerance_m: f32) -> bool {
    neighbor_is_ground && vertical_dz_m.abs() < tolerance_m
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::{Camera, Vec3};

    const NEAR: f32 = 0.1;
    const FAR: f32 = 1000.0;

    fn close(a: f32, b: f32, rel: f32) -> bool {
        (a - b).abs() <= rel * b.abs().max(f32::MIN_POSITIVE)
    }

    #[test]
    fn profundidade_reverse_z_vale_1_no_near_e_0_no_far() {
        assert!(close(reverse_z_depth(NEAR, FAR, NEAR), 1.0, 1e-5));
        assert!(reverse_z_depth(NEAR, FAR, FAR).abs() < 1e-6);
        // z = 300 m: 0,1 · 700 / (300 · 999,9) = 2,3337e-4.
        assert!(close(reverse_z_depth(NEAR, FAR, 300.0), 2.333_7e-4, 1e-3));
    }

    #[test]
    fn distancia_de_vista_inverte_a_profundidade() {
        for z in [0.5_f32, 6.0, 25.0, 90.0, 300.0, 900.0] {
            let back = view_distance(NEAR, FAR, reverse_z_depth(NEAR, FAR, z));
            assert!(close(back, z, 1e-3), "z = {z}: voltou {back}");
        }
    }

    #[test]
    fn passo_de_profundidade_a_300_m_e_da_ordem_de_um_milimetro() {
        // 1 ULP de d = 2,33e-4 é 2⁻³⁶ = 1,455e-11 → 1,455e-11 · z² · (far−near)/(near·far) = 1,31e-5 m;
        // a reconstrução soma 300 · 4e-6 = 1,2e-3 m.
        let step = depth_step_m(NEAR, FAR, 300.0);
        assert!((step - 1.213e-3).abs() < 2e-5, "passo a 300 m = {step}");
        // Só a quantização (sem a parcela relativa) é de dezenas de micrometros.
        let quantization = step - 300.0 * GROUND_MASK_RECON_REL_ERROR;
        assert!((quantization - 1.31e-5).abs() < 3e-6, "quantização a 300 m = {quantization}");
    }

    #[test]
    fn passo_pelos_coeficientes_a_b_do_shader_casa_com_a_forma_por_near_far() {
        let camera = Camera {
            near: NEAR,
            far: FAR,
            ..Camera::look_at(Vec3::new(0.0, -10.0, 1.6), Vec3::new(0.0, 0.0, 1.6), Vec3::new(0.0, 0.0, 1.0))
        };
        let (a, b) = camera.depth_reconstruction(true);
        for z in [1.0_f32, 6.0, 25.0, 90.0, 300.0, 900.0] {
            let depth = reverse_z_depth(NEAR, FAR, z);
            let by_near_far = depth_step_m(NEAR, FAR, z);
            let by_ab = depth_step_m_from_ab(a, b, depth);
            assert!(close(by_ab, by_near_far, 0.05), "z = {z}: ab {by_ab} ≠ near/far {by_near_far}");
            // O shader reconstrói a distância de vista com (a, b): precisa devolver o mesmo z.
            assert!(close((-a / (depth - b)).abs(), z, 1e-3), "z = {z}: reconstrução por (a, b) divergiu");
        }
    }

    #[test]
    fn tolerancia_perto_e_o_piso_de_2_cm() {
        for z in [0.5_f32, 6.0, 25.0, 90.0, 300.0] {
            assert_eq!(default_tolerance_m(NEAR, FAR, z), 0.02, "z = {z}");
        }
    }

    #[test]
    fn tolerancia_com_camera_distante_cresce_acima_de_2_cm() {
        // far = 20 km, câmera a 15 km: 8 · (quantização + 15000 · 4e-6 = 0,06) passa de 2 cm.
        let tolerance = default_tolerance_m(0.1, 20_000.0, 15_000.0);
        assert!(tolerance > 0.4 && tolerance < 0.6, "tolerância a 15 km = {tolerance}");
        // Monotônica: mais longe, nunca menor.
        let mut previous = 0.0;
        for z in [1.0_f32, 100.0, 1_000.0, 5_000.0, 15_000.0, 19_000.0] {
            let value = default_tolerance_m(0.1, 20_000.0, z);
            assert!(value >= previous, "z = {z}: {value} < {previous}");
            previous = value;
        }
    }

    #[test]
    fn tolerancia_acompanha_near_minusculo_com_far_enorme() {
        // near 1 mm e far 1e6 m: a quantização do reverse-Z a 500 km domina e a tolerância sai dos 2 cm.
        let tolerance = default_tolerance_m(0.001, 1.0e6, 5.0e5);
        assert!(tolerance > 1.0, "tolerância a 500 km = {tolerance}");
    }

    #[test]
    fn constantes_padrao_sao_2_cm_8_passos() {
        assert_eq!(GROUND_MASK_TOLERANCE_M, 0.02);
        assert_eq!(GROUND_MASK_DEPTH_STEPS, 8.0);
        assert_eq!(tolerance_m(NEAR, FAR, 10.0, 0.05, 8.0), 0.05, "base maior vence");
        assert_eq!(tolerance_m(NEAR, FAR, 10.0, 0.0, 0.0), 0.0, "tolerância 0 desliga a máscara");
    }

    #[test]
    fn mascara_descarta_o_chao_so_quando_o_projeto_esta_a_menos_de_2_cm() {
        let tolerance = 0.02;
        // Piso coplanar: o topo do piso em z = 0 e o chão em z = −0,01 (1 cm de diferença): descarta.
        assert!(masks_ground(0.3, 0.01, tolerance));
        // Exatamente coplanar.
        assert!(masks_ground(0.3, 0.0, tolerance));
        // Projeto um pouco abaixo do chão (1,5 cm): ainda descarta (|Δ| < 2 cm).
        assert!(masks_ground(0.3, -0.015, tolerance));
        // No limite (2 cm) o chão volta: a comparação é estrita.
        assert!(!masks_ground(0.3, 0.02, tolerance));
        assert!(!masks_ground(0.3, -0.02, tolerance));
    }

    #[test]
    fn mascara_mantem_o_chao_sobre_piso_abaixo_do_nivel_e_sem_projeto() {
        let tolerance = 0.02;
        // Piso 30 cm abaixo do nível: o chão cobre o piso (comportamento correto).
        assert!(!masks_ground(0.3, -0.30, tolerance));
        // Aterro/porão 50 cm acima: o teste de profundidade já esconde o chão; a máscara não age.
        assert!(!masks_ground(0.3, 0.50, tolerance));
        // Nada do projeto no pixel (profundidade 0 = far): chão desenhado, mesmo com Δ calculado nulo.
        assert!(!masks_ground(0.0, 0.0, tolerance));
    }

    #[test]
    fn passo_representavel_cresce_com_a_magnitude() {
        assert_eq!(next_ulp(1.0), f32::EPSILON);
        assert_eq!(next_ulp(0.5), f32::EPSILON / 2.0);
        assert!(next_ulp(2.333_7e-4) < next_ulp(0.9));
    }

    #[test]
    fn oclusor_do_chao_e_ignorado_so_para_receptor_coplanar() {
        let tolerance = 0.02;
        // Ponto do projeto 1 cm abaixo do chão (−0,02 contra −0,01): Δz = −0,01 ⇒ ignora.
        assert!(ignores_ground_occluder(true, -0.01, tolerance));
        // Piso 1 cm acima do chão (z = 0 contra −0,01): Δz = +0,01 ⇒ ignora.
        assert!(ignores_ground_occluder(true, 0.01, tolerance));
        // Exatamente na cota do chão: ignora.
        assert!(ignores_ground_occluder(true, 0.0, tolerance));
        // No limite (2 cm) o chão volta a ocluir: a comparação é estrita.
        assert!(!ignores_ground_occluder(true, 0.02, tolerance));
        assert!(!ignores_ground_occluder(true, -0.02, tolerance));
        // Vizinho do projeto nunca é o chão; sem máscara (tolerância 0) o chão também não é ignorado.
        assert!(!ignores_ground_occluder(false, 0.0, tolerance));
        assert!(!ignores_ground_occluder(true, 0.0, 0.0));
    }

    #[test]
    fn ao_do_ponto_coplanar_e_identico_ao_de_sem_chao() {
        // Fatia do GTAO vista de frente (gamma = 0): sem chão, céu aberto dos dois lados ⇒ AO = 1,0.
        let sem_chao = crate::ao_cpu::slice_visibility(0.0, -1.0, -1.0);
        assert_eq!(sem_chao, 1.0);
        // Vizinho do chão 0,5 m adiante e 1 cm acima do receptor: cos do horizonte = 0,01/0,5 = 0,02.
        // Sem a regra, o chão escurece a fatia (AO < 1).
        let cos_horizonte = 0.02_f32;
        let com_chao_sem_regra = crate::ao_cpu::slice_visibility(0.0, cos_horizonte, -1.0);
        assert!(com_chao_sem_regra < 1.0, "o chão como oclusor escurece: {com_chao_sem_regra}");
        // Regra W26b: Δz = 0,01 < 0,02 ⇒ o vizinho do chão deixa de ser oclusor (céu aberto).
        let ignorado = ignores_ground_occluder(true, -0.01, GROUND_MASK_TOLERANCE_M);
        assert!(ignorado);
        let cos_com_regra = if ignorado { -1.0 } else { cos_horizonte };
        assert_eq!(crate::ao_cpu::slice_visibility(0.0, cos_com_regra, -1.0), sem_chao);
    }
}
