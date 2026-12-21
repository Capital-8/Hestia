//! Decisão de reaproveitamento entre quadros de vídeo (`G-render-captura`).
//!
//! Mantém o reaproveitamento de BVH/texturas, cache de luz indireta (DDGI) e nuvens quando a
//! câmera se move pouco entre quadros consecutivos, com detecção explícita de corte de cena,
//! rotação brusca, movimento do Sol e alteração de geometria (`scene_hash`) para cair em
//! recálculo completo sem artefatos.

use render_core::scene::SceneHash;
use render_core::Camera;

/// Deslocamento máximo da câmera (m) para reaproveitar o cache de luz indireta entre quadros.
pub const VIDEO_REUSE_MAX_POS_DELTA_M: f32 = 0.35;
/// Rotação angular máxima (rad, ~5°) do eixo de visão para reaproveitar DDGI/nuvens.
pub const VIDEO_REUSE_MAX_ANGLE_DELTA_RAD: f32 = 0.087;
/// Cosseno mínimo entre direções solares consecutivas (~2,5°) para manter o cache de nuvens/GI.
pub const VIDEO_REUSE_SUN_MIN_DOT: f32 = 0.999;
/// Deslocamento de corte de câmera (m) — acima disso é tratado como troca de plano.
pub const VIDEO_CUT_POS_DELTA_M: f32 = 2.0;
/// Rotação de corte de câmera (rad, ~25°) — acima disso reinicia acumulação temporal.
pub const VIDEO_CUT_ANGLE_DELTA_RAD: f32 = 0.436;

/// Assinatura imutável do estado relevante de um quadro de vídeo.
#[derive(Debug, Clone, PartialEq)]
pub struct VideoFrameSignature {
    pub width: u32,
    pub height: u32,
    pub scene_hash: SceneHash,
    pub camera_pos: [f32; 3],
    pub camera_dir: [f32; 3],
    pub camera_fov_y: f32,
    pub sun_dir: [f32; 3],
    pub fast_plan: bool,
    /// Indica vegetação/gramado animados por vento neste quadro (não invalida caches estáticos).
    pub has_moving_vegetation: bool,
}

impl VideoFrameSignature {
    /// Constrói a assinatura a partir da câmera, direção solar e hash da cena.
    #[must_use]
    pub fn from_camera(
        width: u32,
        height: u32,
        scene_hash: SceneHash,
        camera: &Camera,
        sun_dir: [f32; 3],
        fast_plan: bool,
    ) -> Self {
        let dx = camera.target.x - camera.position.x;
        let dy = camera.target.y - camera.position.y;
        let dz = camera.target.z - camera.position.z;
        let len = (dx * dx + dy * dy + dz * dz).sqrt();
        let camera_dir = if len > 1e-6 && len.is_finite() {
            [dx / len, dy / len, dz / len]
        } else {
            [0.0, 1.0, 0.0]
        };
        let slen = (sun_dir[0] * sun_dir[0] + sun_dir[1] * sun_dir[1] + sun_dir[2] * sun_dir[2]).sqrt();
        let sun_unit = if slen > 1e-6 && slen.is_finite() {
            [sun_dir[0] / slen, sun_dir[1] / slen, sun_dir[2] / slen]
        } else {
            [0.0, 0.0, 1.0]
        };
        Self {
            width,
            height,
            scene_hash,
            camera_pos: [camera.position.x, camera.position.y, camera.position.z],
            camera_dir,
            camera_fov_y: camera.fov_y,
            sun_dir: sun_unit,
            fast_plan,
            has_moving_vegetation: false,
        }
    }

    /// Marca se há vegetação/gramado animado por vento neste quadro.
    #[must_use]
    pub const fn with_moving_vegetation(mut self, moving: bool) -> Self {
        self.has_moving_vegetation = moving;
        self
    }
}

/// Resultado da comparação entre o quadro anterior e o quadro atual.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VideoReuseDecision {
    /// Pode manter BVH, TLAS e texturas já residentes na GPU.
    pub reuse_scene_gpu: bool,
    /// Pode reaproveitar o cache de nuvens pré-computado.
    pub reuse_clouds: bool,
    /// Pode reaproveitar o cache de luz indireta (DDGI) sem refazer aquecimento.
    pub reuse_ddgi_cache: bool,
    /// Indica corte de cena / salto brusco (o denoiser temporal deve limpar o histórico).
    pub is_scene_cut: bool,
    /// Indica que o TLAS dinâmico de vegetação deve ser atualizado in-place neste quadro.
    pub update_dynamic_tlas: bool,
    /// Deslocamento linear da câmera em metros.
    pub pos_delta_m: f32,
    /// Rotação angular da direção de visão em radianos.
    pub angle_delta_rad: f32,
}

impl VideoReuseDecision {
    /// Decisão conservadora de primeiro quadro ou fallback total.
    #[must_use]
    pub const fn full_rebuild() -> Self {
        Self {
            reuse_scene_gpu: false,
            reuse_clouds: false,
            reuse_ddgi_cache: false,
            is_scene_cut: true,
            update_dynamic_tlas: false,
            pos_delta_m: f32::INFINITY,
            angle_delta_rad: std::f32::consts::PI,
        }
    }
}

#[inline]
fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Calcula quantas amostras traçar neste quadro de vídeo considerando o reaproveitamento temporal.
///
/// - No primeiro quadro, após corte de cena ou sem histórico aquecido (`warmup_done < 2`), mantém
///   todas as amostras pedidas (`base_samples`).
/// - Em movimento suave (`reuse_clouds && reuse_ddgi_cache`), reduz amostras (~−45% a −50%) porque
///   o acúmulo temporal combina quadros consecutivos estáveis.
/// - Em movimento moderado (sem corte, `pos_delta_m < 1.0`), reduz ~−25%.
#[must_use]
pub fn adaptive_video_frame_samples(base_samples: u32, reuse: VideoReuseDecision, temporal_enabled: bool, warmup_done: u32) -> u32 {
    let base = base_samples.max(1);
    if !temporal_enabled || base <= 1 || reuse.is_scene_cut || warmup_done < 2 {
        return base;
    }
    if reuse.reuse_clouds && reuse.reuse_ddgi_cache {
        ((base + 1) / 2).max(1)
    } else if reuse.pos_delta_m < 1.0 {
        (base.saturating_mul(3)).div_ceil(4).max(1)
    } else {
        base
    }
}

/// Decide o que pode ser reaproveitado do quadro anterior sem introduzir viés ou fantasmas.
#[must_use]
pub fn decide_video_frame_reuse(prev: Option<&VideoFrameSignature>, cur: &VideoFrameSignature) -> VideoReuseDecision {
    let Some(prev) = prev else {
        return VideoReuseDecision::full_rebuild();
    };

    let same_scene = prev.scene_hash == cur.scene_hash;
    let same_res = prev.width == cur.width && prev.height == cur.height;
    let dx = cur.camera_pos[0] - prev.camera_pos[0];
    let dy = cur.camera_pos[1] - prev.camera_pos[1];
    let dz = cur.camera_pos[2] - prev.camera_pos[2];
    let pos_delta_m = (dx * dx + dy * dy + dz * dz).sqrt();
    let angle_delta_rad = dot3(prev.camera_dir, cur.camera_dir).clamp(-1.0, 1.0).acos();
    let sun_dot = dot3(prev.sun_dir, cur.sun_dir).clamp(-1.0, 1.0);
    let sun_stable = sun_dot >= VIDEO_REUSE_SUN_MIN_DOT;
    let fov_stable = (prev.camera_fov_y - cur.camera_fov_y).abs() <= 1e-3;

    let is_scene_cut = !same_scene
        || !same_res
        || !sun_stable
        || !fov_stable
        || pos_delta_m > VIDEO_CUT_POS_DELTA_M
        || angle_delta_rad > VIDEO_CUT_ANGLE_DELTA_RAD
        || prev.fast_plan != cur.fast_plan;

    let small_motion = pos_delta_m <= VIDEO_REUSE_MAX_POS_DELTA_M && angle_delta_rad <= VIDEO_REUSE_MAX_ANGLE_DELTA_RAD;
    let reuse_scene_gpu = same_scene;
    let reuse_clouds = same_scene && sun_stable && !is_scene_cut;
    let reuse_ddgi_cache = same_scene && same_res && sun_stable && small_motion && prev.fast_plan == cur.fast_plan;

    // Vegetação animada atualiza apenas o TLAS dinâmico in-place; nunca invalida BVH estático,
    // nuvens, cache de luz indireta nem dispara corte de cena.
    VideoReuseDecision {
        reuse_scene_gpu,
        reuse_clouds,
        reuse_ddgi_cache,
        is_scene_cut,
        update_dynamic_tlas: cur.has_moving_vegetation,
        pos_delta_m,
        angle_delta_rad,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::Vec3;

    fn hash_a() -> SceneHash {
        SceneHash::sha256("aa".repeat(32))
    }

    fn hash_b() -> SceneHash {
        SceneHash::sha256("bb".repeat(32))
    }

    fn cam(pos: [f32; 3], target: [f32; 3]) -> Camera {
        Camera {
            projection: render_core::Projection::Perspective,
            position: Vec3 {
                x: pos[0],
                y: pos[1],
                z: pos[2],
            },
            target: Vec3 {
                x: target[0],
                y: target[1],
                z: target[2],
            },
            up: Vec3 { x: 0.0, y: 0.0, z: 1.0 },
            fov_y: 0.9,
            ortho_height: 0.0,
            near: 0.1,
            far: 200.0,
        }
    }

    #[test]
    fn primeiro_quadro_reconstroi_tudo() {
        let cur = VideoFrameSignature::from_camera(1920, 1080, hash_a(), &cam([0.0, -5.0, 1.6], [0.0, 0.0, 1.5]), [0.4, 0.2, 0.9], false);
        let d = decide_video_frame_reuse(None, &cur);
        assert!(!d.reuse_scene_gpu);
        assert!(!d.reuse_clouds);
        assert!(!d.reuse_ddgi_cache);
        assert!(d.is_scene_cut);
    }

    #[test]
    fn movimento_suave_reaproveita_gpu_nuvens_e_ddgi() {
        let prev = VideoFrameSignature::from_camera(1920, 1080, hash_a(), &cam([0.0, -5.0, 1.6], [0.0, 0.0, 1.5]), [0.4, 0.2, 0.9], false);
        let cur = VideoFrameSignature::from_camera(1920, 1080, hash_a(), &cam([0.1, -4.95, 1.6], [0.05, 0.0, 1.5]), [0.4, 0.2, 0.9], false);
        let d = decide_video_frame_reuse(Some(&prev), &cur);
        assert!(d.reuse_scene_gpu);
        assert!(d.reuse_clouds);
        assert!(d.reuse_ddgi_cache);
        assert!(!d.is_scene_cut);
    }

    #[test]
    fn movimento_grande_ou_sol_invalida_ddgi_com_fallback() {
        let prev = VideoFrameSignature::from_camera(1920, 1080, hash_a(), &cam([0.0, -5.0, 1.6], [0.0, 0.0, 1.5]), [0.4, 0.2, 0.9], false);
        // Movimento de 1,0 m: mantém BVH/nuvens, mas invalida cache DDGI.
        let moved = VideoFrameSignature::from_camera(1920, 1080, hash_a(), &cam([1.0, -5.0, 1.6], [1.0, 0.0, 1.5]), [0.4, 0.2, 0.9], false);
        let dm = decide_video_frame_reuse(Some(&prev), &moved);
        assert!(dm.reuse_scene_gpu);
        assert!(dm.reuse_clouds);
        assert!(!dm.reuse_ddgi_cache);
        assert!(!dm.is_scene_cut);

        // Sol mudou de posição: invalida nuvens e DDGI e marca corte temporal.
        let sun = VideoFrameSignature::from_camera(1920, 1080, hash_a(), &cam([0.0, -5.0, 1.6], [0.0, 0.0, 1.5]), [0.8, 0.2, 0.5], false);
        let ds = decide_video_frame_reuse(Some(&prev), &sun);
        assert!(ds.reuse_scene_gpu);
        assert!(!ds.reuse_clouds);
        assert!(!ds.reuse_ddgi_cache);
        assert!(ds.is_scene_cut);

        // Cena alterada: invalida tudo.
        let diff = VideoFrameSignature::from_camera(1920, 1080, hash_b(), &cam([0.0, -5.0, 1.6], [0.0, 0.0, 1.5]), [0.4, 0.2, 0.9], false);
        let dd = decide_video_frame_reuse(Some(&prev), &diff);
        assert!(!dd.reuse_scene_gpu);
        assert!(!dd.reuse_clouds);
        assert!(!dd.reuse_ddgi_cache);
        assert!(dd.is_scene_cut);
    }

    #[test]
    fn amostras_adaptativas_de_video_reduzem_so_em_movimento_suave_com_historico() {
        let suave = VideoReuseDecision {
            reuse_scene_gpu: true,
            reuse_clouds: true,
            reuse_ddgi_cache: true,
            is_scene_cut: false,
            update_dynamic_tlas: false,
            pos_delta_m: 0.08,
            angle_delta_rad: 0.01,
        };
        let corte = VideoReuseDecision::full_rebuild();
        assert_eq!(adaptive_video_frame_samples(2, suave, true, 0), 2);
        assert_eq!(adaptive_video_frame_samples(2, corte, true, 10), 2);
        assert_eq!(adaptive_video_frame_samples(2, suave, false, 10), 2);
        assert_eq!(adaptive_video_frame_samples(2, suave, true, 3), 1);
        assert_eq!(adaptive_video_frame_samples(16, suave, true, 3), 8);
        let moderado = VideoReuseDecision {
            reuse_ddgi_cache: false,
            pos_delta_m: 0.6,
            ..suave
        };
        assert_eq!(adaptive_video_frame_samples(16, moderado, true, 3), 12);
    }

    #[test]
    fn vegetacao_em_movimento_preserva_caches_e_pede_tlas_dinamico() {
        let prev = VideoFrameSignature::from_camera(1920, 1080, hash_a(), &cam([0.0, -5.0, 1.6], [0.0, 0.0, 1.5]), [0.4, 0.2, 0.9], false)
            .with_moving_vegetation(true);
        let cur = VideoFrameSignature::from_camera(1920, 1080, hash_a(), &cam([0.05, -5.0, 1.6], [0.05, 0.0, 1.5]), [0.4, 0.2, 0.9], false)
            .with_moving_vegetation(true);
        let d = decide_video_frame_reuse(Some(&prev), &cur);
        assert!(d.reuse_scene_gpu);
        assert!(d.reuse_clouds);
        assert!(d.reuse_ddgi_cache);
        assert!(!d.is_scene_cut);
        assert!(d.update_dynamic_tlas);
    }
}
