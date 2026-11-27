//! Matemática pura e regras de seleção do SSR em CPU (`w51-reflexos`, espelho de `ssr.wgsl`).

use render_core::scene::{SceneEntity, SceneMaterial, SceneSnapshot};

use crate::material::{is_transparent_material, roughness_from_gloss};
use crate::params::{SSR_COLOR_MIPS, SSR_EDGE_FADE, SSR_MAX_ROUGHNESS, SSR_ROUGH_FADE_START};

/// Peso de fade por rugosidade `[0, 1]`: `1` abaixo de `SSR_ROUGH_FADE_START` e `0` em `SSR_MAX_ROUGHNESS`.
#[must_use]
pub fn ssr_roughness_weight(roughness: f32) -> f32 {
    if !roughness.is_finite() || roughness >= SSR_MAX_ROUGHNESS {
        return 0.0;
    }
    if roughness <= SSR_ROUGH_FADE_START {
        return 1.0;
    }
    let span = (SSR_MAX_ROUGHNESS - SSR_ROUGH_FADE_START).max(1e-5);
    let t = ((roughness - SSR_ROUGH_FADE_START) / span).clamp(0.0, 1.0);
    1.0 - t * t * (3.0 - 2.0 * t)
}

/// Fade suave nas bordas da tela para `uv` em `[0, 1]²`.
#[must_use]
pub fn ssr_edge_fade(uv: [f32; 2]) -> f32 {
    let margin = SSR_EDGE_FADE.max(1e-4);
    let min_dist = uv[0].min(1.0 - uv[0]).min(uv[1]).min(1.0 - uv[1]);
    if min_dist <= 0.0 {
        return 0.0;
    }
    let t = (min_dist / margin).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Atenuação quando o raio refletido aponta para trás (em direção à câmera, onde a cena não está atrás da câmera).
#[must_use]
pub fn ssr_back_fade(view_dot_refl: f32) -> f32 {
    // `view` aponta para a câmera: `dot(view, refl) > 0,65` significa raio quase paralelo à câmera vindo atrás dela.
    if !view_dot_refl.is_finite() || view_dot_refl >= 0.85 {
        return 0.0;
    }
    if view_dot_refl <= 0.45 {
        return 1.0;
    }
    let t = ((0.85 - view_dot_refl) / 0.40).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Nível de mip da pirâmide de cor HDR em função da rugosidade e distância do acerto (`contact hardening`).
#[must_use]
pub fn ssr_cone_mip(roughness: f32, hit_dist_m: f32) -> f32 {
    let r = roughness.clamp(0.0, 1.0);
    let max_mip = (SSR_COLOR_MIPS.saturating_sub(1)) as f32;
    let dist_scale = (0.35 + 0.12 * hit_dist_m.max(0.0)).clamp(0.35, 1.8);
    (r.sqrt() * max_mip * dist_scale).clamp(0.0, max_mip)
}

/// Dimensões e fator de escala do traço SSR com divisor explícito (W60: 4 no nível 1).
#[must_use]
pub fn ssr_trace_dimensions_with_downscale(width: u32, height: u32, downscale: u32) -> (u32, u32, u32) {
    let w = width.max(1);
    let h = height.max(1);
    let scale = downscale.max(1);
    if scale == 1 {
        (w, h, 1)
    } else {
        (w.div_ceil(scale), h.div_ceil(scale), scale)
    }
}

/// Dimensões e fator de escala do traço SSR: meia resolução na prévia (`full_res = false`), cheia na captura.
#[must_use]
pub fn ssr_trace_dimensions(width: u32, height: u32, full_res: bool) -> (u32, u32, u32) {
    ssr_trace_dimensions_with_downscale(width, height, if full_res { 1 } else { 2 })
}

fn entity_fallback_material<'a>(scene: &'a SceneSnapshot, entity: &SceneEntity) -> Option<&'a SceneMaterial> {
    let by_id = entity.material_ids.first().and_then(|id| scene.materials.iter().find(|m| m.id == *id));
    let group_id = entity
        .mesh
        .as_ref()
        .and_then(|mesh| mesh.groups.first())
        .and_then(|group| group.material_id.as_deref());
    by_id.or_else(|| group_id.and_then(|id| scene.materials.iter().find(|m| m.id == *id)))
}

fn material_is_reflective_or_glass(scene: &SceneSnapshot, mat: &SceneMaterial) -> bool {
    let ov = scene.overrides.get(&mat.id);
    let opacity = ov.and_then(|o| o.opacity).unwrap_or(mat.opacity);
    if is_transparent_material(mat.alpha_mode, opacity) {
        return true;
    }
    let gloss = ov.and_then(|o| o.gloss).unwrap_or(mat.gloss);
    let roughness = roughness_from_gloss(gloss);
    roughness <= SSR_MAX_ROUGHNESS || mat.clearcoat > 0.05
}

/// Retorna `true` se há alguma entidade visível em `visible_ids` com material brilhante/metálico ou vidro.
/// Cenas puramente foscas pulam todo o passe SSR com custo zero.
#[must_use]
pub fn scene_has_reflective_materials(scene: &SceneSnapshot, visible_ids: &[&str]) -> bool {
    for entity in &scene.entities {
        if !entity.visible || !visible_ids.iter().any(|&id| id == entity.id) {
            continue;
        }
        let fallback = entity_fallback_material(scene, entity);
        if fallback.is_some_and(|m| material_is_reflective_or_glass(scene, m)) {
            return true;
        }
        if let Some(mesh) = entity.mesh.as_ref() {
            for group in &mesh.groups {
                let mat = group
                    .material_id
                    .as_deref()
                    .and_then(|id| scene.materials.iter().find(|m| m.id == id))
                    .or(fallback);
                if mat.is_some_and(|m| material_is_reflective_or_glass(scene, m)) {
                    return true;
                }
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn peso_da_rugosidade_e_monotonico_e_zera_acima_do_limite() {
        assert_eq!(ssr_roughness_weight(0.05), 1.0);
        assert_eq!(ssr_roughness_weight(SSR_ROUGH_FADE_START), 1.0);
        let mid = ssr_roughness_weight(0.45);
        assert!(mid > 0.0 && mid < 1.0, "mid={mid}");
        assert_eq!(ssr_roughness_weight(SSR_MAX_ROUGHNESS), 0.0);
        assert_eq!(ssr_roughness_weight(0.95), 0.0);
    }

    #[test]
    fn fade_de_borda_e_tras_da_camera_sao_suaves() {
        assert_eq!(ssr_edge_fade([0.5, 0.5]), 1.0);
        assert_eq!(ssr_edge_fade([0.0, 0.5]), 0.0);
        assert!(ssr_edge_fade([0.04, 0.5]) > 0.0 && ssr_edge_fade([0.04, 0.5]) < 1.0);

        assert_eq!(ssr_back_fade(-0.5), 1.0);
        assert_eq!(ssr_back_fade(0.95), 0.0);
        assert!(ssr_back_fade(0.65) > 0.0 && ssr_back_fade(0.65) < 1.0);
    }

    #[test]
    fn resolucao_do_ssr_e_meia_na_previa_e_cheia_na_captura() {
        assert_eq!(ssr_trace_dimensions(1280, 720, false), (640, 360, 2));
        assert_eq!(ssr_trace_dimensions(1280, 720, true), (1280, 720, 1));
        // W60: nível 1 da prévia em ¼ por eixo (arredonda para cima, nunca zero).
        assert_eq!(ssr_trace_dimensions_with_downscale(1280, 720, 4), (320, 180, 4));
        assert_eq!(ssr_trace_dimensions_with_downscale(1, 1, 4), (1, 1, 4));
    }

    #[test]
    fn cone_mip_cresce_com_rugosidade_e_distancia() {
        let sharp_near = ssr_cone_mip(0.04, 0.5);
        let rough_near = ssr_cone_mip(0.45, 0.5);
        let rough_far = ssr_cone_mip(0.45, 10.0);
        assert!(rough_near > sharp_near);
        assert!(rough_far >= rough_near);
    }
}
