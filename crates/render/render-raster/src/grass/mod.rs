//! Gramado 3D procedural em GPU sobre materiais com `grassEnabled`.
//!
//! - só faces voltadas para cima (inclinação ≤ 45°) hospedam grama;
//! - os demais triângulos (piscinas, pisos, lajes, paredes, móveis) recortam tufos e fecham os da borda;
//! - cada instância é um tufo de várias folhas (em pé e deitadas), numa malha regular sorteada no plano do mundo,
//!   mais densa perto da câmera e chegando na cor do solo ao longe;
//! - a captura usa os mesmos tufos, em triângulos, para o traçador de caminhos.

mod cache;
mod field;
mod math;
mod normals;
mod pass;
mod tuft;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_cobertura;

pub use cache::GrassFieldCache;
pub use field::{generate_grass_blades, GrassBladeGpu};
pub use normals::{canopy_normal, smooth_ground};
pub use pass::{GrassGpuState, GrassPass, GrassUniformGpu};
pub use tuft::{append_grass_capture_geometry, append_grass_capture_geometry_with_wind, tuft_triangles};

/// Raio máximo do gramado 3D ao redor da câmera (m).
pub const GRASS_MAX_RADIUS_M: f32 = 32.0;
/// Início da passagem suave do tufo (altura e cor) para a textura do solo (m).
pub const GRASS_FADE_START_M: f32 = 16.0;
/// Teto de tufos vivos na GPU.
pub const MAX_GRASS_BLADES_GPU: usize = 240_000;
/// Tom do gramado sobre a cor do material (menos lavado e mais saturado), aplicado às folhas e ao chão.
pub const GRASS_TONE: [f32; 3] = [0.62, 0.70, 0.48];
/// Cor do chão sob a grama (fração do tom): a sombra entre as folhas; ao longe os tufos chegam nela.
pub const GRASS_GROUND_SHADE: f32 = 0.60;
/// Espaçamento dos tufos mais próximos com `density = 1.0` (m).
const GRASS_SPACING_M: f32 = 0.06;
/// Lado do bloco de geração e de corte por visibilidade (m).
const GRASS_CHUNK_M: f32 = 2.0;
/// Passo da grade espacial 2D de exclusão (m).
const OBSTACLE_CELL_M: f32 = 0.25;
/// Folga horizontal de paredes e bordas de obstáculos (m) e variação orgânica do recorte (m).
const OBSTACLE_WALL_MARGIN_M: f32 = 0.02;
const OBSTACLE_JITTER_M: f32 = 0.01;
/// Translucidez foliar das folhas no GBuffer e no BVH.
const GRASS_FOLIAGE_SUBSURFACE: f32 = 0.35;
/// Deslocamento da câmera antes de remontar o campo (m).
const GRASS_REBUILD_MOVE_M: f32 = 2.0;

pub const GRASS_SHADER: &str = include_str!("../shaders/grass.wgsl");

/// Fator RGB da cor do chão de um material: tom e sombra do gramado quando ele hospeda grama, senão 1.
#[must_use]
pub fn grass_ground_shade(scene: &render_core::scene::SceneSnapshot, material_id: &str) -> [f32; 3] {
    if render_core::grass_params_from_override(scene.overrides.get(material_id)).is_some() {
        GRASS_TONE.map(|c| c * GRASS_GROUND_SHADE)
    } else {
        [1.0; 3]
    }
}
