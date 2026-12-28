//! Núcleo do renderizador Hestia.
//!
//! Concentra dados, matemática, cena, settings e hashing. Por contrato
//! (`ARQUITETURA-RUST §2.2`/§2.3) não conhece GPU, socket nem arquivo, e não depende de
//! nenhum outro crate do workspace.
//!
//! Mapa dos módulos:
//! - [`math`] — `Vec3`/`Mat4` em ordem de colunas (`CONTRATO-CENA §2.5`);
//! - [`niveis`] — nível de qualidade por máquina e orçamento de cada degrau (ficha r07);
//! - [`camera`] — perspectiva, reverse-Z, FOV por eixo e jitter de TAA (`§3.7`);
//! - [`scene`] — tipos de `§3`, delta de `§4` e o espelho tipado da cena;
//! - [`settings`] — `RenderSettings` de `SCHEMAS §1`, camelCase↔snake_case na borda;
//! - [`hash`] — BLAKE3/SHA-256 e JSON canônico (`§5`);
//! - [`validate`] — validação sem clamp (`§7.2`);
//! - [`limits`] — limites anunciados (`§7.1`);
//! - [`cache`] — cache de malha por hash com refcount/LRU (`§3.3`);
//! - [`delta`] — aplicação atômica de `SceneDelta` sobre `baseRevision` exata (`§4`);
//! - [`bvh`] — BVH2 em CPU (build por SAH) e interseção de referência (`SPEC-GI-RT-SOMBRAS §3.2`);
//! - [`ies`] — parser IESNA LM-63 com perfil normalizado (`SPEC-ILUMINACAO-ARTIFICIAL §8.7`);
//! - [`paralelo`] — divisão de trabalho de CPU em threads com resultado determinístico;
//! - [`exr`] — escritor OpenEXR scanline `f32` linear (`SPEC-COLOR-MANAGEMENT §7.2`).

pub mod bvh;
pub mod cache;
pub mod camera;
pub mod delta;
pub mod diagnostico_geometria;
pub mod exr;
pub mod hash;
pub mod ies;
pub mod limits;
pub mod math;
pub mod montagem_paralela;
pub mod niveis;
pub mod paralelo;
pub mod params;
pub mod parede_malha;
pub mod quality;
pub mod scene;
mod scene_binario;
pub mod settings;
pub mod validate;
pub mod vegetation;
pub mod wind;

pub use bvh::{Aabb, Bvh, BvhError, BvhNode, Hit, LEAF_MAX_TRIANGLES, SAH_BINS};
pub use cache::MeshCache;
pub use camera::{taa_grid_jitter, taa_grid_jitter_ndc, Camera, CameraBasis, Projection};
pub use delta::{apply_delta_atomic, apply_delta_atomic_with_warnings, DeltaError};
pub use diagnostico_geometria::{diagnosticar_cena, diagnosticar_entidade, DiagnosticoEntidade, DiagnosticoGeometria};
pub use hash::{
    blake3_bytes, blake3_hex, blake3_tagged, canonical_json, canonical_number, file_hash, mesh_hash, scene_hash, scene_manifest, settings_hash, sha256_hex,
    texture_hash,
};
pub use limits::{Backend, Limits};
pub use math::{Mat4, Vec3};
pub use montagem_paralela::{preparar_entidades_paralelo, preparar_entidades_particionado, EntidadePreparada};
pub use niveis::{
    escolher_nivel, orcamento, perfil_de_info, resolver_nivel, EscolhaNivelMaquina, ModoGi, NivelQualidade, OrcamentoNivel, PerfilMaquina, TipoGpu,
};
pub use parede_malha::{gerar_parede_reta, gerar_paredes_retas, MalhaParede, ParedeRetaSpec, VaoRetangular};
pub use quality::{AoPlan, QualityPlan, ShadowPlan, Tier};
pub use scene::{
    AlphaMode, BinaryAttribute, BinaryLayout, ColorSpace, DeltaOp, LightKind, MaterialOverride, MaterialTexture, MeshArrays, MeshBinary, MeshGroup, MeshParts,
    PlaneFallback, SceneDelta, SceneEntity, SceneHash, SceneLight, SceneMaterial, SceneMesh, SceneMirror, SceneSnapshot, SceneTexture, SceneUnits, Terrain,
    TextureMapping, TextureSlot, Topology, Visibility, VisibilityMode,
};
pub use settings::{
    Atmosphere, CaptureQuality, Clouds, EdgesSettings, Exposure, Fog, Grade, Ground, GroundMode, HorizonPlate, PreviewQuality, Quality, QualityLevel,
    RenderSettings, Shadows, SharpnessSettings, Sky, SkyMode, Skybox, Sun, TextureQuality, Wind,
};
pub use validate::{
    has_valid_blake3, is_safe_texture_uri, validate_delta, validate_delta_bytes, validate_mesh_binary, validate_snapshot, validate_snapshot_bytes,
    verify_mesh_hash, Issue, IssueCode, SceneWarning, TexturePolicy, ValidationReport, WarningCode,
};
pub use vegetation::{
    collect_lod_map, foliage_params_from_override, grass_params_from_override, is_vegetation_asset_kind, is_vegetation_entity_kind,
    parse_vegetation_instance_meta, parse_vegetation_lod_refs, wind_params_from_scene, FoliageParams, GrassParams, VegetationInstanceMeta, VegetationLodRefs,
    WindParams, GRASS_HEIGHT_MAX_M, GRASS_HEIGHT_MIN_M, GRASS_MAX_SLOPE_COS,
};
