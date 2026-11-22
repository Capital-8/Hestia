//! Ray tracing por software (SWRT) em compute: upload do BVH2 da CPU e travessia em WGSL.
//!
//! F4.1/F4.2 (`ROADMAP-V1 E7`): só ferramenta, testes e medição. O RT **não** está ligado ao frame
//! graph (`PASS_ORDER` e `render-frame-graph.json` ficam intactos).

pub mod bvh_gpu;
pub mod scene_gen;

pub use bvh_gpu::{GpuBvh, GpuHit, GpuNode, GpuRay, GpuTri, RayBatch, RtError, RtTraverser, TraceMode, MISS_PRIM};
