//! Espelho em CPU do foco automático ([`crate::autofocus`]): lê o pixel central da profundidade
//! bruta reverse-Z e devolve a distância de foco linear com os mesmos literais do WGSL.
//!
//! É oráculo dos testes unitários e do teste de GPU ignorado; não entra no caminho de render.

use crate::autofocus::{AUTOFOCUS_DENOM_EPS, AUTOFOCUS_FALLBACK_M, AUTOFOCUS_FAR_M, AUTOFOCUS_MAX_M, AUTOFOCUS_MIN_M};

/// Profundidade linear de um texel bruto reverse-Z, com o foco padrão quando não há geometria.
#[must_use]
pub fn focus_from_raw(depth_ab: [f32; 2], raw: f32) -> f32 {
    let mut focus = AUTOFOCUS_FALLBACK_M;
    let denominator = raw - depth_ab[1];
    if raw > 0.0 && denominator.abs() >= AUTOFOCUS_DENOM_EPS {
        let linear = -depth_ab[0] / denominator;
        if linear > 0.0 && linear < AUTOFOCUS_FAR_M {
            focus = linear;
        }
    }
    focus.clamp(AUTOFOCUS_MIN_M, AUTOFOCUS_MAX_M)
}

/// Foco automático de um frame: profundidade do pixel central (`width/2`, `height/2`, divisão
/// inteira como no WGSL). `depth` é a profundidade bruta reverse-Z, linha a linha.
///
/// # Panics
/// Se `depth` não cobrir exatamente `width × height` (frame vazio é erro de quem chama).
#[must_use]
pub fn focus_from_frame(depth_ab: [f32; 2], depth: &[f32], width: u32, height: u32) -> f32 {
    let width = width.max(1);
    let height = height.max(1);
    assert_eq!(depth.len(), (width * height) as usize, "depth: {width}×{height}");
    let x = width / 2;
    let y = height / 2;
    focus_from_raw(depth_ab, depth[(y * width + x) as usize])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn foco_automatico_do_centro_usa_valores_literais() {
        // depth_ab = (−0,1; 0): raw 0,05 ⇒ z = 2,0 m; raw 0,01 ⇒ 10,0 m; raw 0,2 ⇒ 0,5 m.
        let ab = [-0.1_f32, 0.0];
        assert!((focus_from_raw(ab, 0.05) - 2.0).abs() < 1e-6);
        assert!((focus_from_raw(ab, 0.01) - 10.0).abs() < 1e-6);
        assert!((focus_from_raw(ab, 0.2) - 0.5).abs() < 1e-6);
        // Céu (raw 0) e denominador nulo caem no foco padrão de 10 m.
        assert_eq!(focus_from_raw(ab, 0.0), 10.0);
        assert_eq!(focus_from_raw(ab, f32::NAN), 10.0);
        // Faixa física da lente: 0,1 m a 1000 m (sem extrapolar o far).
        assert!((focus_from_raw(ab, 0.5) - 0.2).abs() < 1e-6);
        // raw 5e-5 ⇒ z = 0,1/5e-5 = 2000 m, limitado a 1000 m.
        assert_eq!(focus_from_raw(ab, 5.0e-5), 1000.0);
        // raw 100 com a = −1 ⇒ z = 0,01 m, limitado a 0,1 m.
        assert_eq!(focus_from_raw([-1.0, 0.0], 100.0), 0.1);
        // Abaixo do épsilon do denominador não há geometria confiável: foco padrão.
        assert_eq!(focus_from_raw(ab, 1.0e-9), 10.0);
    }

    #[test]
    fn pixel_central_e_a_divisao_inteira_do_wgsl() {
        // Frame 4×2 com valores 0,1…0,7: o centro é (x, y) = (2, 1), índice 6.
        let depth: Vec<f32> = (0..8).map(|i| 0.1 + i as f32 * 0.1).collect();
        let focus = focus_from_frame([-1.0, 0.0], &depth, 4, 2);
        // raw 0,7 ⇒ z = 1/0,7 = 1,4285715.
        assert!((focus - 1.428_571_5).abs() < 1e-6, "focus = {focus}");
    }

    #[test]
    fn formato_e_uso_do_alvo_de_foco_sao_aceitos_pelo_wgpu() {
        // `R32Float` é o único formato de canal único com storage write no WebGPU core e aceita
        // `TEXTURE_BINDING`/`COPY_SRC`; não tem aspecto de profundidade (nunca é `write_texture`).
        assert_eq!(crate::autofocus::AUTOFOCUS_FORMAT, wgpu::TextureFormat::R32Float);
        assert!(!crate::autofocus::AUTOFOCUS_FORMAT.has_depth_aspect());
        assert_eq!(crate::autofocus::AUTOFOCUS_FORMAT.block_copy_size(Some(wgpu::TextureAspect::All)), Some(4));
        let usage = crate::autofocus::AUTOFOCUS_USAGE;
        assert!(usage.contains(wgpu::TextureUsages::STORAGE_BINDING));
        assert!(usage.contains(wgpu::TextureUsages::TEXTURE_BINDING));
        assert!(usage.contains(wgpu::TextureUsages::COPY_SRC));
        assert!(!usage.contains(wgpu::TextureUsages::RENDER_ATTACHMENT));
        assert!(!usage.contains(wgpu::TextureUsages::COPY_DST), "profundidade nunca sobe por write_texture");
    }
}
