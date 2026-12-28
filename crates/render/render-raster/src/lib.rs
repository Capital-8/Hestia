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
//! | 1 | `gbuffer-culling` | culling CPU + GBuffer v3 (6 alvos de cor + profundidade) |
//! | 2 | `shadows-csm` | CSM de 4 cascatas + PCSS (F2.4, `shadow.rs`); no-op só com `shadows.enabled = false` |
//! | 3 | `sky-atmosphere` | céu físico GPU (W20a) no serviço; aqui ficam o gradiente analítico e o disco solar de fallback |
//! | 4 | `direct-lighting-materials` | PBR direto (GGX + Smith + Schlick, F2.3) com a sombra do sol (F2.4) |
//! | 5 | `ambient-ibl-ssao` | GTAO + bilateral 4×4 + upsample (F2.5, `ao.rs`), luz hemisférica SH9 do céu × AO com bent normal, reflexo do céu (Karis, F2.3) com oclusão especular; sem IBL/GI |
//!
//! Os nós de pós (`dof`, `bloom-*`, `sharpen`) são no-op por alias de alvo; `tonemap` e `encode`
//! moram em `render-post`. Nenhum passe fora do grafo é criado: a irradiância 1×1 do céu vai por
//! transferência de fila dentro do próprio nó `sky-atmosphere` (M3).

pub mod alpha;
pub mod alpha_cpu;
pub mod ao;
pub mod ao_cpu;
pub mod area_lights;
pub mod area_lights_cpu;
pub mod area_shadow_cpu;
pub mod brdf;
pub mod contact_shadow;
pub mod contact_shadow_cpu;
pub mod culling;
pub mod ddgi;
pub mod ddgi_cpu;
pub mod edges;
pub mod edges_cpu;
pub mod frame_lights;
pub mod gbuffer;
pub mod gi_trace;
pub mod gi_trace_cpu;
pub mod gpu;
pub mod grass;
pub mod ground_mask;
pub mod highlight;
pub mod highlight_cpu;
pub mod idle_rt;
pub mod ies_cpu;
pub mod ies_lights;
pub mod instanced;
pub mod interior;
pub mod light_shadow_cpu;
pub mod light_tree;
pub mod lights;
pub mod lights_cpu;
pub mod material;
pub mod material_ext;
pub mod material_ext_cpu;
pub mod material_optics;
pub mod material_pbr_ext;
pub mod material_pbr_ext_cpu;
pub mod octahedral;
pub mod params;
pub mod pathtrace;
pub mod pathtrace_cpu;
pub mod pathtrace_tile;
pub mod pipeline;
pub mod pipeline_cache;
pub mod planar;
pub mod planar_cpu;
pub mod readback;
pub mod rt;
pub mod shadow;
pub mod shadow_bias;
pub mod shadow_denoise;
pub mod shadow_denoise_cpu;
pub mod shadow_pcss_cpu;
pub mod shadow_receiver_cpu;
pub mod ssr;
pub mod ssr_cpu;
pub mod texture_bc;
pub mod texture_cpu;
pub mod texture_disk_cache;
pub mod upload;
pub mod veg_disk_cache;
pub mod volumetric;

pub use alpha::{has_transparent_draws, AlphaPipelines, ALPHA_SHADER, ALPHA_SSR_SHADER};
pub use ao::{AoPass, AoRun, AoUniform, AO_FORMAT};
pub use area_shadow_cpu::{area_shadow_visibility, AREA_SHADOW_TAU};
pub use brdf::{alpha_from_roughness, d_ggx, env_brdf_karis, f0_de, f_schlick, v_smith_ggx_correlated};
pub use contact_shadow::{
    light_layer, ContactShadowInputs, ContactShadowPass, ContactShadowRun, ContactShadowUniform, CONTACT_SHADOW_FORMAT, CONTACT_SHADOW_SHADER, SUN_LAYER,
};
pub use contact_shadow_cpu::{contact_visibility, trace_contact, ContactTrace, Projected};
pub use culling::{cull, CullResult, Frustum, Plane};
pub use edges::{EdgesPass, EdgesPrepare, EdgesRun, EdgesUniform, EDGES_FORMAT, EDGES_SHADER};
pub use edges_cpu::{blend_normal, depth_gate_m, depth_weight, edge_active, edge_radius_px, edges_radius_m, is_silhouette, normal_weight, tap_weight};
pub use frame_lights::{
    light_intersects_frustum, select_lights, select_shadow_lights_ranked, FrameLightPacks, FrameLights, LightClass, LightSelection, FRAME_LIGHTS_CAPACITY,
};
pub use gbuffer::{
    ColorTarget, FrameTargets, GBUFFER_ALBEDO_FORMAT, GBUFFER_COLOR_FORMATS, GBUFFER_DEPTH_FORMAT, GBUFFER_EXT_FORMAT, GBUFFER_GEOM_NORMAL_FORMAT,
    GBUFFER_MATERIAL_FORMAT, GBUFFER_NORMAL_ROUGH_FORMAT, GBUFFER_VELOCITY_FORMAT, HDR_FORMAT, LDR_FORMAT, SKY_IRRADIANCE_FORMAT,
};
pub use gpu::{GpuContext, GpuError, GpuInfo};
pub use ies_cpu::{apply_ies, ies_factor, IES_RAD_TO_DEG};
pub use ies_lights::{f32_para_f16_bits, resolve_ies, IesPack, IesWarning, IES_LAYER_NONE};
pub use instanced::{
    select_lod_with_hysteresis, InstanceGpu, InstancedBatch, InstancedDrawList, InstancedRenderer, InstancedWindUniform, GBUFFER_INSTANCED_SHADER,
    SHADOW_INSTANCED_SHADER,
};
pub use light_shadow_cpu::{
    bilateral_shadow_weight, effective_emitter_radius_m, light_penumbra_width_m, light_pixel_culled, light_shadow_filter_radius, light_shadow_samples_for,
    light_visibility as light_shadow_visibility_cpu,
};
pub use lights::{resolve_lights, GpuLight, LightPack, LightWarning, LightsCount, LightsGpu};
pub use lights_cpu::{illuminance_at, light_incident as light_incident_cpu, range_window, spot_factor, LightSample};
pub use material::{
    create_gpu_texture, effective_anti_tiling, effective_normal_scale, is_transparent_material, roughness_from_gloss, stochastic_simplex_taps, texture_uv,
    triplanar_weights, ByteLru, GpuTexture, MaterialEntry, MaterialGpu, MaterialUploadConfig,
};
pub use material_pbr_ext::{
    encode_anisotropy, encode_sheen, encode_unit, scene_uses_pbr_ext, MaterialPbrExtUniform, PbrExtParams, PBR_EXT_BYTES_PER_PIXEL, PBR_EXT_GBUFFER_FORMAT,
    PBR_EXT_GBUFFER_TARGETS, SHEEN_COLOR_GBUFFER_FORMAT,
};
pub use pathtrace::PathTracerDdgiCache;
pub use pipeline::{FrameUniforms, MaterialSet, RasterPipelines, FULLSCREEN_VERTICES};
pub use planar::{PlanarPass, PlanarRenderParams, PlanarUniform, PLANAR_SHADER};
pub use planar_cpu::{detect_planar_mirror, is_planar_mirror_material, reflect_point, reflection_matrix, PlanarMirror};
pub use shadow::{
    build_shadow_frame, light_tan, merge_staggered_shadow_frame, staggered_cascade_mask, staggered_cascade_mask_guarded, ShadowFrame, ShadowMap,
    ShadowPassUniform, SHADOW_DEPTH_FORMAT, SHADOW_STAGGER_MAX_NDC_SHIFT,
};
pub use shadow_bias::{csm_depth_bias_m, csm_normal_offset_m, csm_plane_gap_m, sun_termination};
pub use shadow_denoise::{
    ShadowDenoise, ShadowDenoiseInputs, ShadowDenoiseOutputs, ShadowDenoiseParams, ShadowDenoiseUniform, SHADOW_DENOISE_FORMAT, SHADOW_DENOISE_SHADER,
};
pub use shadow_denoise_cpu::{denoise_frame, temporal_pixel, ShadowDenoiseFrame};
pub use shadow_pcss_cpu::{
    blocker_tap_weight, pcss_blocker_steps, pcss_filter_steps, pcss_penumbra_m, pcss_penumbra_texels, sun_angular_tan, temporal_rotation_rad,
};
pub use shadow_receiver_cpu::{cascade_visibility as cascade_visibility_cpu, geom_facing, ReceiverParams};
pub use ssr::{SsrFrameParams, SsrPass, SsrUniform, SSR_COMPOSITE_SHADER, SSR_SHADER};
pub use ssr_cpu::{
    scene_has_reflective_materials, ssr_back_fade, ssr_cone_mip, ssr_edge_fade, ssr_roughness_weight, ssr_trace_dimensions, ssr_trace_dimensions_with_downscale,
};
pub use texture_bc::{bc_compress_enabled, compress_mip_chain, is_bc_compatible_size};
pub use texture_cpu::{decode_jpeg_rgba8, decode_png_rgba8, decode_webp_rgba8, mip_chain, CpuImage, MipKind, TextureCache, TextureError};
pub use texture_disk_cache::{CachedMipChain, CachedMipLevel, CachedTexFormat, TextureDiskCache};
pub use upload::{srgb_hex_to_linear, srgb_to_linear, GpuMesh, MaterialDraw, MeshUploader, SceneUpload, UploadedEntity, Vertex};
pub use veg_disk_cache::{decode_veg_mesh, encode_veg_mesh, veg_cache_key, CachedVegMesh, VegDiskCache, VEG_CACHE_MAGIC, VEG_CACHE_VERSION};

/// Especificação declarada de um nó: identificador e texturas lidas/escritas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PassSpec {
    pub id: &'static str,
    pub reads: &'static [&'static str],
    pub writes: &'static [&'static str],
}

/// Os nove nós de `stages.scene`, na ordem de `render-frame-graph.json` (gerados do JSON; F2.0).
pub const SCENE_STAGE: [PassSpec; 9] = [
    PassSpec {
        id: "gbuffer-culling",
        reads: &[],
        writes: &[
            "gbuffer.albedo",
            "gbuffer.normalRough",
            "gbuffer.material",
            "gbuffer.ext",
            "gbuffer.geomNormal",
            "gbuffer.velocity",
            "gbuffer.depth",
        ],
    },
    PassSpec {
        id: "shadows-csm",
        reads: &["gbuffer.depth"],
        writes: &["shadow.csm"],
    },
    PassSpec {
        id: "shadows-rt",
        reads: &["gbuffer.depth", "gbuffer.geomNormal", "bvh.scene"],
        writes: &["shadow.rt"],
    },
    PassSpec {
        id: "sky-atmosphere",
        reads: &[],
        writes: &["sky.color", "sky.transmittance", "sky.inscatter", "sky.irradiance"],
    },
    PassSpec {
        id: "direct-lighting-materials",
        reads: &[
            "gbuffer.albedo",
            "gbuffer.normalRough",
            "gbuffer.material",
            "gbuffer.ext",
            "gbuffer.depth",
            "shadow.csm",
            "shadow.rt",
            "sky.irradiance",
        ],
        writes: &["hdr.direct"],
    },
    PassSpec {
        id: "gi-trace",
        reads: &[
            "gbuffer.normalRough",
            "gbuffer.geomNormal",
            "gbuffer.depth",
            "hdr.history",
            "sky.color",
            "bvh.scene",
            "radiance.cache",
        ],
        writes: &["gi.diffuse.raw", "gi.specular.raw"],
    },
    PassSpec {
        id: "gi-denoise",
        reads: &[
            "gi.diffuse.raw",
            "gi.specular.raw",
            "gbuffer.normalRough",
            "gbuffer.depth",
            "gbuffer.velocity",
            "gi.history",
        ],
        writes: &["gi.diffuse", "gi.specular"],
    },
    PassSpec {
        id: "ambient-ibl-ssao",
        reads: &[
            "gbuffer.albedo",
            "gbuffer.normalRough",
            "gbuffer.material",
            "gbuffer.ext",
            "gbuffer.depth",
            "sky.color",
            "gi.diffuse",
            "gi.specular",
        ],
        writes: &["hdr.ambient"],
    },
    PassSpec {
        id: "alpha-pass",
        reads: &["hdr.ambient", "gbuffer.depth", "sky.color", "shadow.csm"],
        writes: &["hdr.alpha"],
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stage_de_cena_tem_nove_nos_sem_repeticao() {
        assert_eq!(SCENE_STAGE.len(), 9);
        for pair in SCENE_STAGE.windows(2) {
            assert_ne!(pair[0].id, pair[1].id);
        }
        assert_eq!(SCENE_STAGE[0].id, "gbuffer-culling");
        assert_eq!(SCENE_STAGE[7].id, "ambient-ibl-ssao");
        assert_eq!(SCENE_STAGE[8].id, "alpha-pass");
    }
}
