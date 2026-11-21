//! Rasterização do renderizador Hestia.
//!
//! Detém `GpuContext`, pipelines, GBuffer, uploads e culling. Não conhece o serviço, o
//! protocolo nem a atmosfera (`ARQUITETURA-RUST §2.2`/§2.4). As features `desktop` (padrão)
//! e `web` só mudam limites de GPU, nunca o contrato.
//!
//! ## Nós do frame graph que este crate executa
//!
//! A F1 entrega o raster mínimo na **ordem canônica** de `docs/render/render-frame-graph.json`.
//! O serviço é o dono do grafo completo (`ARQUITETURA-RUST §2.4` regra 5); aqui vivem os cinco nós
//! da etapa `stages.scene` e suas dependências declaradas, sem remover nem reordenar nada:
//!
//! | # | Nó | Implementação F1 |
//! |---:|---|---|
//! | 1 | `gbuffer-culling` | culling CPU + GBuffer cor/normal/profundidade |
//! | 2 | `shadows-csm` | **no-op declarado** (CSM real é F2) |
//! | 3 | `sky-atmosphere` | gradiente analítico + disco solar, sem LUT |
//! | 4 | `direct-lighting-materials` | um directional Lambert, sem BRDF final |
//! | 5 | `ambient-ibl-ssao` | ambiente hemisférico constante, sem IBL/SSAO |
//!
//! Os nós de pós (`dof`, `bloom-*`, `sharpen`) são no-op por alias de alvo; `tonemap` e `encode`
//! moram em `render-post`. Nenhum passe fora do grafo é criado: a irradiância 1×1 do céu vai por
//! transferência de fila dentro do próprio nó `sky-atmosphere` (M3).

pub mod culling;
pub mod gbuffer;
pub mod gpu;
pub mod params;
pub mod pipeline;
pub mod upload;

pub use culling::{cull, CullResult, Frustum, Plane};
pub use gbuffer::{
    ColorTarget, FrameTargets, GBUFFER_COLOR_FORMAT, GBUFFER_DEPTH_FORMAT, GBUFFER_NORMAL_FORMAT, HDR_FORMAT, LDR_FORMAT, SKY_IRRADIANCE_FORMAT,
};
pub use gpu::{GpuContext, GpuError, GpuInfo};
pub use pipeline::{FrameUniforms, RasterPipelines, FULLSCREEN_VERTICES};
pub use upload::{srgb_hex_to_linear, srgb_to_linear, GpuMesh, MeshUploader, SceneUpload, UploadedEntity, Vertex};

/// Especificação declarada de um nó: identificador e texturas lidas/escritas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PassSpec {
    pub id: &'static str,
    pub reads: &'static [&'static str],
    pub writes: &'static [&'static str],
}

/// Os cinco nós de `stages.scene`, na ordem de `render-frame-graph.json`.
pub const SCENE_STAGE: [PassSpec; 5] = [
    PassSpec {
        id: "gbuffer-culling",
        reads: &[],
        writes: &["gbuffer.color", "gbuffer.normal", "gbuffer.depth"],
    },
    PassSpec {
        id: "shadows-csm",
        reads: &["gbuffer.depth"],
        writes: &["shadow.csm"],
    },
    PassSpec {
        id: "sky-atmosphere",
        reads: &[],
        writes: &["sky.color", "sky.transmittance", "sky.inscatter", "sky.irradiance"],
    },
    PassSpec {
        id: "direct-lighting-materials",
        reads: &["gbuffer.color", "gbuffer.normal", "gbuffer.depth", "shadow.csm", "sky.irradiance"],
        writes: &["hdr.direct"],
    },
    PassSpec {
        id: "ambient-ibl-ssao",
        reads: &["gbuffer.color", "gbuffer.normal", "gbuffer.depth", "sky.color"],
        writes: &["hdr.ambient"],
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stage_de_cena_tem_cinco_nos_sem_repeticao() {
        assert_eq!(SCENE_STAGE.len(), 5);
        for pair in SCENE_STAGE.windows(2) {
            assert_ne!(pair[0].id, pair[1].id);
        }
        assert_eq!(SCENE_STAGE[0].id, "gbuffer-culling");
        assert_eq!(SCENE_STAGE[4].id, "ambient-ibl-ssao");
    }
}
