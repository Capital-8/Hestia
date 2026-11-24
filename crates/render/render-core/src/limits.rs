//! Limites anunciados em `hello.render.limits` (`CONTRATO-CENA §7.1`).
//!
//! Limite é **anunciado e aplicado**; não existe clamp silencioso. A única exceção declarada é a
//! dimensão de textura no web, que sofre downscale **anunciado** (`§7.1.1`) — modelada em
//! [`crate::validate::TexturePolicy`], não aqui.

use crate::params::{
    DELTA_MAX_BYTES_DESKTOP, DELTA_MAX_BYTES_WEB, ID_MAX_CHARS, LIGHTS_MAX_DESKTOP, LIGHTS_MAX_WEB, MESH_MAX_GROUPS, MESH_MAX_VERTICES_DESKTOP,
    MESH_MAX_VERTICES_WEB, NAME_MAX_CHARS, SCENE_MAX_ENTITIES_DESKTOP, SCENE_MAX_ENTITIES_WEB, SCENE_MAX_MATERIALS_DESKTOP, SCENE_MAX_MATERIALS_WEB,
    SCENE_MAX_MESHES_DESKTOP, SCENE_MAX_MESHES_WEB, SCENE_MAX_TEXTURES_DESKTOP, SCENE_MAX_TEXTURES_WEB, SCENE_MAX_TRIANGLES_DESKTOP, SCENE_MAX_TRIANGLES_WEB,
    SNAPSHOT_MAX_BYTES_DESKTOP, SNAPSHOT_MAX_BYTES_WEB, TEXTURE_MAX_DIM_DESKTOP, TEXTURE_MAX_DIM_WEB,
};

/// Backend alvo do limite (desktop/sidecar × web/WASM).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Backend {
    Desktop,
    Web,
}

/// Conjunto de limites de uma sessão. `max_texture_dim` já é o **efetivo** do backend
/// (`min(8.192, maxTextureDimension2D)` no desktop; `min(teto do preset, 4.096, maxTextureDimension2D)`
/// no web) — quem descobre o teto da GPU passa o valor efetivo, não a constante.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Limits {
    pub backend: Backend,
    pub max_entities: u32,
    pub max_triangles: u32,
    pub max_vertices_per_mesh: u32,
    pub max_meshes: u32,
    pub max_materials: u32,
    pub max_textures: u32,
    /// Luzes por snapshot (`CONTRATO-CENA §7.1`, 1.3). Acima disso = `unsupported_feature`.
    pub max_lights: u32,
    pub max_groups: u32,
    pub max_texture_dim: u32,
    pub max_snapshot_bytes: u64,
    pub max_delta_bytes: u64,
    pub name_max_chars: usize,
    pub id_max_chars: usize,
}

impl Limits {
    /// Limites do desktop/sidecar (`CONTRATO-CENA §7.1`).
    #[must_use]
    pub const fn desktop() -> Self {
        Self {
            backend: Backend::Desktop,
            max_entities: SCENE_MAX_ENTITIES_DESKTOP,
            max_triangles: SCENE_MAX_TRIANGLES_DESKTOP,
            max_vertices_per_mesh: MESH_MAX_VERTICES_DESKTOP,
            max_meshes: SCENE_MAX_MESHES_DESKTOP,
            max_materials: SCENE_MAX_MATERIALS_DESKTOP,
            max_textures: SCENE_MAX_TEXTURES_DESKTOP,
            max_lights: LIGHTS_MAX_DESKTOP,
            max_groups: MESH_MAX_GROUPS,
            max_texture_dim: TEXTURE_MAX_DIM_DESKTOP,
            max_snapshot_bytes: SNAPSHOT_MAX_BYTES_DESKTOP,
            max_delta_bytes: DELTA_MAX_BYTES_DESKTOP,
            name_max_chars: NAME_MAX_CHARS,
            id_max_chars: ID_MAX_CHARS,
        }
    }

    /// Limites do web v1 (`CONTRATO-CENA §7.1`).
    #[must_use]
    pub const fn web() -> Self {
        Self {
            backend: Backend::Web,
            max_entities: SCENE_MAX_ENTITIES_WEB,
            max_triangles: SCENE_MAX_TRIANGLES_WEB,
            max_vertices_per_mesh: MESH_MAX_VERTICES_WEB,
            max_meshes: SCENE_MAX_MESHES_WEB,
            max_materials: SCENE_MAX_MATERIALS_WEB,
            max_textures: SCENE_MAX_TEXTURES_WEB,
            max_lights: LIGHTS_MAX_WEB,
            max_groups: MESH_MAX_GROUPS,
            max_texture_dim: TEXTURE_MAX_DIM_WEB,
            max_snapshot_bytes: SNAPSHOT_MAX_BYTES_WEB,
            max_delta_bytes: DELTA_MAX_BYTES_WEB,
            name_max_chars: NAME_MAX_CHARS,
            id_max_chars: ID_MAX_CHARS,
        }
    }

    #[must_use]
    pub const fn for_backend(backend: Backend) -> Self {
        match backend {
            Backend::Desktop => Self::desktop(),
            Backend::Web => Self::web(),
        }
    }

    /// Efetivo de textura com o teto do preset (`SCHEMAS §1.1`): o menor vence, nunca o maior.
    #[must_use]
    pub const fn effective_texture_dim(self, preset_cap: Option<u32>) -> u32 {
        match preset_cap {
            Some(cap) if cap < self.max_texture_dim => cap,
            _ => self.max_texture_dim,
        }
    }

    /// Limite de lado de saída deste backend (`SCHEMAS §2.3`).
    #[must_use]
    pub const fn output_max_side(self) -> u32 {
        crate::settings::output_max_side(matches!(self.backend, Backend::Web))
    }
}

impl Default for Limits {
    fn default() -> Self {
        Self::desktop()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn web_e_mais_restritivo_que_desktop() {
        let d = Limits::desktop();
        let w = Limits::web();
        assert!(w.max_entities < d.max_entities);
        assert!(w.max_texture_dim < d.max_texture_dim);
        assert!(w.max_snapshot_bytes < d.max_snapshot_bytes);
        assert_eq!(w.effective_texture_dim(Some(2_048)), 2_048);
        assert_eq!(d.effective_texture_dim(Some(9_999)), d.max_texture_dim);
    }
}
