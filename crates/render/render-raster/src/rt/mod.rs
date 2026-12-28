//! Ray tracing por software (SWRT) em compute: upload do BVH2 da CPU e travessia em WGSL.
//!
//! F4.1/F4.2 (`ROADMAP-V1 E7`): BVH em compute e travessia. F4.3: passe `shadows-rt` (sombra do sol por
//! raio, `shadow_pass.rs`) ligado ao frame graph sem mudar `PASS_ORDER` nem `render-frame-graph.json`.
//! W19a: `light_shadow.rs` estende o mesmo nó com a sombra das luzes pontual e spot (máscara por luz).
//! W22a: `area_shadow.rs` acrescenta a sombra das luzes de área (N amostras sobre o emissor).

pub mod area_shadow;
pub mod bvh_gpu;
pub mod light_shadow;
pub mod scene_gen;
pub mod scene_tlas;
pub mod shadow_pass;
pub mod tlas;
mod veg_ray_mesh;
#[cfg(test)]
mod veg_ray_mesh_tests;
pub mod world;

pub use area_shadow::{
    assign_area_shadow_layers, select_area_shadow_lights, RtAreaShadowInputs, RtAreaShadowParams, RtAreaShadowPass, AREA_SHADOW_MASK_NONE,
    RT_AREA_SHADOW_FORMAT,
};
pub use bvh_gpu::{upload_tri_surfaces, GpuBvh, GpuHit, GpuNode, GpuRay, GpuTri, RayBatch, RtError, RtTraverser, TraceMode, MISS_PRIM};
pub use light_shadow::{RtLightShadowInputs, RtLightShadowParams, RtLightShadowPass, RT_LIGHT_SHADOW_FORMAT};
pub use scene_tlas::{SceneTlasCache, SceneTlasHit, SceneTlasUpdateStats};
pub use shadow_pass::{cone_cos_for_light_tan, sun_cone_directions, sun_cos_max, RtShadowInputs, RtShadowParams, RtShadowPass, RT_SHADOW_FORMAT};
pub use tlas::{build_tlas_cpu, build_tlas_cpu_cached, tlas_intersect_cpu, TlasBlasCache, TlasCpuData, TlasGpu, TlasInstanceGpu, TlasParamsGpu, TriAlphaUv};
pub use world::{
    scene_opaque_tri_surfaces, scene_opaque_triangles, scene_pathtrace_triangles_and_surfaces, scene_tri_surfaces, scene_triangles, GpuTriSurface,
    MediaTextura, MediasTexturas, WorldSurfaces, WorldTriCache, WorldTriangles,
};
