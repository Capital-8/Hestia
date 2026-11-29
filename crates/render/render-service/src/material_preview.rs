//! Prévia fiel das esferas PBR de material em cena fixa "estúdio" (`G-materiais-vivo`).
//!
//! - [`build_studio_sphere_scene`]: cena autocontida (esfera UV `r = 0,5 m`, chão neutro, luz de
//!   destaque e céu suave) para renderizar esferas `96 px` (grade) e `256 px` (editor) pelo mesmo
//!   [`FrameGraph`] PBR do app;
//! - [`MaterialPreviewQueue`]: fila de baixa prioridade que pausa imediatamente quando a câmera
//!   está em movimento, prioriza `256 px` sobre `96 px` e deduplica por `(hash, size)`;
//! - [`SphereDiskCache`]: cache atômico em disco `<dir>/<hash>_<size>.png`.

use std::collections::{HashSet, VecDeque};
use std::path::PathBuf;

use render_core::hash::{mesh_hash, scene_hash_field};
use render_core::math::{Mat4, Vec3};
use render_core::scene::{
    LightKind, MeshGroup, MeshParts, PlaneFallback, SceneAxes, SceneEntity, SceneLight, SceneMaterial, SceneMesh, SceneSnapshot, SceneTexture, SceneUnits,
    Terrain, Visibility,
};
use render_core::settings::{GroundMode, RenderSettings};
use render_core::Camera;
use render_protocol::render::StudioPreset;

use crate::frame_graph::FrameGraph;

/// Gera malha UV de esfera centrada em `center` com raio `radius`.
#[must_use]
pub fn build_uv_sphere_mesh(radius: f32, center: Vec3, stacks: u32, slices: u32, material_id: &str) -> SceneMesh {
    let stacks = stacks.max(6);
    let slices = slices.max(12);
    let mut positions = Vec::new();
    let mut normals = Vec::new();
    let mut uvs = Vec::new();
    let mut indices = Vec::new();

    for i in 0..=stacks {
        let v = i as f32 / stacks as f32;
        let phi = std::f32::consts::PI * v;
        let sin_p = phi.sin();
        let cos_p = phi.cos();
        for j in 0..=slices {
            let u = j as f32 / slices as f32;
            let theta = std::f32::consts::TAU * u;
            let nx = sin_p * theta.cos();
            let ny = sin_p * theta.sin();
            let nz = cos_p;
            positions.push(center.x + radius * nx);
            positions.push(center.y + radius * ny);
            positions.push(center.z + radius * nz);
            normals.push(nx);
            normals.push(ny);
            normals.push(nz);
            uvs.push(u * 2.0);
            uvs.push(v);
        }
    }

    let stride = slices + 1;
    for i in 0..stacks {
        for j in 0..slices {
            let a = i * stride + j;
            let b = (i + 1) * stride + j;
            let c = (i + 1) * stride + (j + 1);
            let d = i * stride + (j + 1);
            if i != 0 {
                indices.push(a);
                indices.push(b);
                indices.push(d);
            }
            if i != stacks - 1 {
                indices.push(b);
                indices.push(c);
                indices.push(d);
            }
        }
    }

    let groups = vec![MeshGroup {
        start: 0,
        count: indices.len() as u32,
        material_id: Some(material_id.to_owned()),
    }];
    let parts = MeshParts {
        vertex_count: (positions.len() / 3) as u32,
        index_count: indices.len() as u32,
        positions: &positions,
        normals: &normals,
        uvs: &uvs,
        indices: &indices,
        groups: &groups,
    };
    let hash = mesh_hash(&parts);
    SceneMesh {
        hash,
        vertex_count: (positions.len() / 3) as u32,
        index_count: indices.len() as u32,
        positions,
        normals,
        uvs,
        indices,
        groups,
        ..SceneMesh::default()
    }
}

/// Constrói a cena fixa "estúdio" (esfera central + piso neutro + luz de destaque) para um material.
#[must_use]
pub fn build_studio_sphere_scene(material: SceneMaterial, textures: Vec<SceneTexture>) -> (SceneSnapshot, Camera, RenderSettings) {
    build_studio_sphere_scene_with_studio(material, textures, StudioPreset::Neutral)
}

/// Constrói a cena fixa "estúdio" com fundo/iluminação configurável (`neutral`, `light`, `dark`).
#[must_use]
pub fn build_studio_sphere_scene_with_studio(
    material: SceneMaterial,
    textures: Vec<SceneTexture>,
    studio: StudioPreset,
) -> (SceneSnapshot, Camera, RenderSettings) {
    let mat_id = material.id.clone();
    let mesh = build_uv_sphere_mesh(0.50, Vec3::new(0.0, 0.0, 0.55), 24, 48, &mat_id);
    let camera = Camera::look_at(Vec3::new(0.0, -1.65, 0.72), Vec3::new(0.0, 0.0, 0.54), Vec3::new(0.0, 0.0, 1.0));

    let sphere = SceneEntity {
        id: "studio_sphere".to_owned(),
        kind: "component".to_owned(),
        name: Some("Studio Sphere".to_owned()),
        level_id: None,
        material_ids: vec![mat_id],
        transform: Mat4::IDENTITY,
        mesh: Some(mesh),
        visible: true,
        aabb: None,
    };

    let (time_of_day, sun_intensity, ground_color, ground_roughness, key_intensity, key_color, rim) = match studio {
        StudioPreset::Neutral => (10.5, 1.15, "#d6d8dc", 0.85, 45.0, "#fff8ee", false),
        StudioPreset::Light => (12.0, 1.35, "#eef0f4", 0.78, 65.0, "#ffffff", false),
        StudioPreset::Dark => (20.5, 0.25, "#1c2028", 0.45, 55.0, "#fff6ea", true),
    };

    let key_light = SceneLight {
        id: "studio_key".to_owned(),
        kind: LightKind::Point,
        position: Vec3::new(1.4, -1.8, 2.2),
        direction: None,
        color: key_color.to_owned(),
        intensity: key_intensity,
        unit: "cd".to_owned(),
        range: Some(12.0),
        inner_cone_deg: None,
        outer_cone_deg: None,
        width: Some(0.3),
        height: Some(0.3),
        cast_shadow: false,
        ies: None,
        ..SceneLight::default()
    };

    let mut lights = vec![key_light];
    if rim {
        lights.push(SceneLight {
            id: "studio_rim".to_owned(),
            kind: LightKind::Point,
            position: Vec3::new(-1.6, 1.2, 1.8),
            direction: None,
            color: "#dbeafe".to_owned(),
            intensity: 35.0,
            unit: "cd".to_owned(),
            range: Some(12.0),
            inner_cone_deg: None,
            outer_cone_deg: None,
            width: Some(0.4),
            height: Some(0.4),
            cast_shadow: false,
            ies: None,
            ..SceneLight::default()
        });
    }

    let mut settings = RenderSettings::default();
    settings.atmosphere.time_of_day = time_of_day;
    settings.atmosphere.sun.intensity = sun_intensity;
    settings.atmosphere.clouds.density = 0.0;
    settings.ground.mode = GroundMode::Plane;
    settings.ground.color = ground_color.to_owned();
    settings.ground.roughness = ground_roughness;
    settings.quality.temporal_aa = false;

    let mut snapshot = SceneSnapshot {
        contract: "render-scene/1.2".to_owned(),
        project_id: "studio-material-preview".to_owned(),
        project_name: "Studio".to_owned(),
        revision: 1,
        units: SceneUnits::default(),
        axes: SceneAxes::default(),
        scene_hash: render_core::scene::SceneHash::sha256("0".repeat(64)),
        entities: vec![sphere],
        materials: vec![material],
        textures,
        lights,
        camera,
        terrain: Terrain {
            entity_id: None,
            mesh_hash: None,
            plane_fallback: PlaneFallback {
                color: ground_color.to_owned(),
                #[allow(clippy::cast_possible_truncation)]
                roughness: ground_roughness as f32,
            },
        },
        visibility: Visibility::default(),
        overrides: Default::default(),
    };
    snapshot.scene_hash = scene_hash_field(&snapshot);
    (snapshot, camera, settings)
}

/// Renderiza a esfera de estúdio em `size × size` pelo `FrameGraph` e devolve os bytes PNG.
pub fn render_studio_sphere_png(graph: &mut FrameGraph, material: SceneMaterial, textures: Vec<SceneTexture>, size: u32) -> Result<Vec<u8>, String> {
    render_studio_sphere_png_with_studio(graph, material, textures, size, StudioPreset::Neutral)
}

/// Renderiza a esfera de estúdio em `size × size` com iluminação/fundo selecionados.
pub fn render_studio_sphere_png_with_studio(
    graph: &mut FrameGraph,
    material: SceneMaterial,
    textures: Vec<SceneTexture>,
    size: u32,
    studio: StudioPreset,
) -> Result<Vec<u8>, String> {
    if size != 96 && size != 256 {
        return Err(format!("tamanho de esfera não suportado: {size}"));
    }
    if graph.width() != size || graph.height() != size {
        graph.resize(size, size);
    }
    let (scene, camera, settings) = build_studio_sphere_scene_with_studio(material, textures, studio);
    let mut frame = None;
    for _ in 0..2 {
        frame = Some(graph.run_frame(&scene, &camera, &settings).map_err(|e| e.to_string())?);
    }
    let frame = frame.ok_or_else(|| "nenhum frame produzido pela esfera".to_owned())?;
    render_post::encode_png_srgb(frame.width, frame.height, &frame.pixels).map_err(|e| format!("encode png: {e}"))
}

/// Pedido enfileirado na fila de esferas de baixa prioridade.
#[derive(Debug, Clone, PartialEq)]
pub struct MaterialPreviewJob {
    pub hash: String,
    pub size: u32,
    pub material: SceneMaterial,
    pub textures: Vec<SceneTexture>,
    pub reply_id: Option<String>,
    pub studio: StudioPreset,
}

/// Fila de baixa prioridade para renderização de esferas sem derrubar o FPS da prévia:
/// - pausa imediatamente quando `camera_moving == true`;
/// - prioriza esferas do editor (`256 px`) antes das grades (`96 px`);
/// - deduplica pares `(hash, size)` já enfileirados.
#[derive(Debug, Default)]
pub struct MaterialPreviewQueue {
    high: VecDeque<MaterialPreviewJob>,
    low: VecDeque<MaterialPreviewJob>,
    pending_keys: HashSet<(String, u32)>,
    camera_moving: bool,
}

impl MaterialPreviewQueue {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_camera_moving(&mut self, moving: bool) {
        self.camera_moving = moving;
    }

    #[must_use]
    pub const fn is_paused(&self) -> bool {
        self.camera_moving
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.high.len() + self.low.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.high.is_empty() && self.low.is_empty()
    }

    pub fn enqueue(&mut self, job: MaterialPreviewJob) -> bool {
        let key = (job.hash.clone(), job.size);
        if !self.pending_keys.insert(key) {
            return false;
        }
        if job.size >= 256 {
            self.high.push_back(job);
        } else {
            self.low.push_back(job);
        }
        true
    }

    /// Retira o próximo pedido apenas se a câmera estiver parada.
    pub fn pop_next(&mut self) -> Option<MaterialPreviewJob> {
        if self.camera_moving {
            return None;
        }
        let job = self.high.pop_front().or_else(|| self.low.pop_front())?;
        self.pending_keys.remove(&(job.hash.clone(), job.size));
        Some(job)
    }
}

/// Cache atômico de esferas PNG indexado por `<hash>_<size>.png`.
#[derive(Debug, Clone)]
pub struct SphereDiskCache {
    dir: PathBuf,
}

impl SphereDiskCache {
    #[must_use]
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    #[must_use]
    pub fn valid_hash(hash: &str) -> bool {
        (4..=64).contains(&hash.len()) && hash.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    }

    #[must_use]
    pub fn path_for(&self, hash: &str, size: u32) -> Option<PathBuf> {
        if !Self::valid_hash(hash) || (size != 96 && size != 256) {
            return None;
        }
        Some(self.dir.join(format!("{hash}_{size}.png")))
    }

    pub fn get(&self, hash: &str, size: u32) -> Option<Vec<u8>> {
        let path = self.path_for(hash, size)?;
        std::fs::read(path).ok()
    }

    pub fn put(&self, hash: &str, size: u32, png_bytes: &[u8]) -> Result<PathBuf, String> {
        let path = self.path_for(hash, size).ok_or_else(|| "chave de cache de esfera inválida".to_owned())?;
        std::fs::create_dir_all(&self.dir).map_err(|e| format!("criar pasta de cache de esferas: {e}"))?;
        let part = path.with_extension("png.part");
        std::fs::write(&part, png_bytes).map_err(|e| format!("gravar esfera temporária: {e}"))?;
        std::fs::rename(&part, &path).map_err(|e| format!("renomear esfera no cache: {e}"))?;
        Ok(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mat_amostra() -> SceneMaterial {
        serde_json::from_value(serde_json::json!({
            "id": "mat_carvalho",
            "name": "Carvalho",
            "color": "#c89d66",
            "gloss": 0.45,
            "opacity": 1.0,
            "metalness": 0.0
        }))
        .expect("SceneMaterial valido")
    }

    #[test]
    fn studio_scene_has_sphere_and_valid_hash() {
        let (scene, cam, _settings) = build_studio_sphere_scene(mat_amostra(), Vec::new());
        assert_eq!(scene.entities.len(), 1);
        assert!(cam.basis().is_some());
        let mesh = scene.entities[0].mesh.as_ref().expect("esfera tem malha");
        assert!(mesh.vertex_count > 100);
        assert!(!mesh.indices.is_empty());
        assert_eq!(mesh.groups[0].material_id.as_deref(), Some("mat_carvalho"));
    }

    #[test]
    fn queue_pauses_while_camera_moves_and_prioritizes_256() {
        let mut q = MaterialPreviewQueue::new();
        let mat = mat_amostra();
        assert!(q.enqueue(MaterialPreviewJob {
            hash: "aaaa1111".to_owned(),
            size: 96,
            material: mat.clone(),
            textures: Vec::new(),
            reply_id: None,
            studio: StudioPreset::Neutral,
        }));
        // Duplicado é ignorado
        assert!(!q.enqueue(MaterialPreviewJob {
            hash: "aaaa1111".to_owned(),
            size: 96,
            material: mat.clone(),
            textures: Vec::new(),
            reply_id: None,
            studio: StudioPreset::Neutral,
        }));
        assert!(q.enqueue(MaterialPreviewJob {
            hash: "bbbb2222".to_owned(),
            size: 256,
            material: mat,
            textures: Vec::new(),
            reply_id: None,
            studio: StudioPreset::Dark,
        }));

        q.set_camera_moving(true);
        assert!(q.is_paused());
        assert!(q.pop_next().is_none());

        q.set_camera_moving(false);
        let first = q.pop_next().expect("256 sai primeiro");
        assert_eq!(first.size, 256);
        let second = q.pop_next().expect("96 sai depois");
        assert_eq!(second.size, 96);
        assert!(q.is_empty());
    }

    #[test]
    fn disk_cache_rejects_bad_hash_and_roundtrips_png() {
        let dir = std::env::temp_dir().join(format!("hestia_sphere_cache_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let cache = SphereDiskCache::new(dir.clone());
        assert!(cache.path_for("../escape", 96).is_none());
        assert!(cache.path_for("abcd1234", 128).is_none());

        cache.put("abcd1234", 96, b"PNG_BYTES").expect("put ok");
        assert_eq!(cache.get("abcd1234", 96).as_deref(), Some(b"PNG_BYTES".as_slice()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn studio_presets_diferenciam_cenas() {
        let (_sn, _cn, set_neutral) = build_studio_sphere_scene_with_studio(mat_amostra(), Vec::new(), StudioPreset::Neutral);
        let (_sl, _cl, set_light) = build_studio_sphere_scene_with_studio(mat_amostra(), Vec::new(), StudioPreset::Light);
        let (sd, _cd, set_dark) = build_studio_sphere_scene_with_studio(mat_amostra(), Vec::new(), StudioPreset::Dark);
        assert_ne!(set_neutral.ground.color, set_light.ground.color);
        assert_ne!(set_light.ground.color, set_dark.ground.color);
        assert_eq!(sd.lights.len(), 2);
    }
}
