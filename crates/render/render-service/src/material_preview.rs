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
    build_studio_scene(material, textures, studio, PreviewExtras::default())
}

/// Forma do objeto da miniatura: esfera (material comum), pano dobrado (tecido) ou placa (piso/revestimento).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PreviewShape {
    #[default]
    Sphere,
    Cloth,
    Slab,
}

/// Extras do pedido de miniatura, lidos da chave reservada `_preview` do objeto `material`.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct PreviewExtras {
    pub shape: PreviewShape,
    /// Giro da câmera em torno do objeto, em graus (a luz fica parada: o relevo "anda" ao girar).
    pub yaw_deg: f32,
}

/// Remove e interpreta `_preview` (`{ "shape": "cloth", "yawDeg": 30 }`); ausente = esfera sem giro.
pub fn take_preview_extras(material: &mut serde_json::Value) -> PreviewExtras {
    let Some(raw) = material.as_object_mut().and_then(|o| o.remove("_preview")) else {
        return PreviewExtras::default();
    };
    let shape = match raw.get("shape").and_then(serde_json::Value::as_str) {
        Some("cloth") => PreviewShape::Cloth,
        Some("slab") => PreviewShape::Slab,
        _ => PreviewShape::Sphere,
    };
    let yaw = raw.get("yawDeg").and_then(serde_json::Value::as_f64).unwrap_or(0.0);
    #[allow(clippy::cast_possible_truncation)]
    let yaw_deg = if yaw.is_finite() { (yaw as f32).clamp(-360.0, 360.0) } else { 0.0 };
    PreviewExtras { shape, yaw_deg }
}

/// Pano pendurado com dobras suaves, de frente para a câmera (plano XZ, dobras em Y).
#[must_use]
pub fn build_cloth_mesh(center: Vec3, material_id: &str) -> SceneMesh {
    let (nx, nz) = (48_u32, 48_u32);
    let (w, h) = (1.3_f32, 1.3_f32);
    let fold = |x: f32, z: f32| 0.07 * (x * 6.2 + z * 1.4).sin() + 0.035 * (x * 13.0 - z * 3.0).sin();
    let mut positions = Vec::new();
    let mut normals = Vec::new();
    let mut uvs = Vec::new();
    let mut indices = Vec::new();
    for j in 0..=nz {
        let v = j as f32 / nz as f32;
        for i in 0..=nx {
            let u = i as f32 / nx as f32;
            let x = (u - 0.5) * w;
            let z = (v - 0.5) * h;
            let e = 1e-3;
            let dydx = (fold(x + e, z) - fold(x - e, z)) / (2.0 * e);
            let dydz = (fold(x, z + e) - fold(x, z - e)) / (2.0 * e);
            let len = (dydx * dydx + dydz * dydz + 1.0).sqrt();
            positions.extend_from_slice(&[center.x + x, center.y + fold(x, z), center.z + z]);
            // Superfície y = f(x, z): normal (f_x, -1, f_z) apontando para a câmera (−Y).
            normals.extend_from_slice(&[dydx / len, -1.0 / len, dydz / len]);
            uvs.extend_from_slice(&[u, 1.0 - v]);
        }
    }
    let stride = nx + 1;
    for j in 0..nz {
        for i in 0..nx {
            let a = j * stride + i;
            let b = a + 1;
            let c = a + stride;
            let d = c + 1;
            indices.extend_from_slice(&[a, b, c, b, d, c]);
        }
    }
    mesh_from_arrays(positions, normals, uvs, indices, material_id)
}

/// Placa de piso/revestimento (1,1 × 0,8 × 0,06 m) girada para a câmera ver a face e a espessura.
#[must_use]
pub fn build_slab_mesh(center: Vec3, material_id: &str) -> SceneMesh {
    let (hx, hy, hz) = (0.55_f32, 0.03_f32, 0.40_f32);
    let (sin_a, cos_a) = (-0.42_f32).sin_cos();
    let rot = |p: [f32; 3]| [p[0] * cos_a - p[1] * sin_a, p[0] * sin_a + p[1] * cos_a, p[2]];
    // (normal, eixo u, eixo v) de cada face do bloco.
    let faces: [([f32; 3], [f32; 3], [f32; 3]); 6] = [
        ([0.0, -1.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0]),
        ([0.0, 1.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 0.0, 1.0]),
        ([1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]),
        ([-1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, 1.0]),
        ([0.0, 0.0, 1.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]),
        ([0.0, 0.0, -1.0], [1.0, 0.0, 0.0], [0.0, -1.0, 0.0]),
    ];
    let half = [hx, hy, hz];
    let mut positions = Vec::new();
    let mut normals = Vec::new();
    let mut uvs = Vec::new();
    let mut indices = Vec::new();
    for (n, u, v) in faces {
        let base = (positions.len() / 3) as u32;
        for (su, sv) in [(-1.0_f32, -1.0_f32), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
            // Cantos exatos: componente ao longo de cada eixo = ±meia-aresta.
            let corner = [
                n[0] * hx + u[0] * su * hx + v[0] * sv * hx,
                n[1] * hy + u[1] * su * hy + v[1] * sv * hy,
                n[2] * hz + u[2] * su * hz + v[2] * sv * hz,
            ];
            let r = rot(corner);
            positions.extend_from_slice(&[center.x + r[0], center.y + r[1], center.z + r[2]]);
            let rn = rot(n);
            normals.extend_from_slice(&rn);
            uvs.extend_from_slice(&[(su * 0.5 + 0.5) * if n[1].abs() > 0.5 { 1.0 } else { 0.15 }, 1.0 - (sv * 0.5 + 0.5)]);
        }
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
    mesh_from_arrays(positions, normals, uvs, indices, material_id)
}

fn mesh_from_arrays(positions: Vec<f32>, normals: Vec<f32>, uvs: Vec<f32>, indices: Vec<u32>, material_id: &str) -> SceneMesh {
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

/// Cena de estúdio com forma e giro configuráveis.
#[must_use]
pub fn build_studio_scene(
    material: SceneMaterial,
    textures: Vec<SceneTexture>,
    studio: StudioPreset,
    extras: PreviewExtras,
) -> (SceneSnapshot, Camera, RenderSettings) {
    let mat_id = material.id.clone();
    let center = Vec3::new(0.0, 0.0, 0.55);
    let mesh = match extras.shape {
        PreviewShape::Sphere => build_uv_sphere_mesh(0.50, center, 24, 48, &mat_id),
        PreviewShape::Cloth => build_cloth_mesh(center, &mat_id),
        PreviewShape::Slab => build_slab_mesh(center, &mat_id),
    };
    let yaw = extras.yaw_deg.to_radians();
    let (sy, cy) = yaw.sin_cos();
    let eye_rel = (0.0_f32, -1.65_f32);
    let eye = Vec3::new(eye_rel.0 * cy - eye_rel.1 * sy, eye_rel.0 * sy + eye_rel.1 * cy, 0.72);
    let camera = Camera::look_at(eye, Vec3::new(0.0, 0.0, 0.54), Vec3::new(0.0, 0.0, 1.0));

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
        StudioPreset::Neutral => (10.5, 0.0, "#d6d8dc", 0.85, 520.0, "#fff8ee", false),
        StudioPreset::Light => (12.0, 0.0, "#eef0f4", 0.78, 640.0, "#ffffff", false),
        StudioPreset::Dark => (20.5, 0.25, "#1c2028", 0.45, 420.0, "#fff6ea", true),
        StudioPreset::Exterior => (13.0, 0.6, "#8a9b6a", 0.92, 300.0, "#fffaf0", false),
    };

    let key_light = SceneLight {
        id: "studio_key".to_owned(),
        kind: LightKind::Point,
        position: if matches!(studio, StudioPreset::Dark) {
            Vec3::new(1.4, -1.8, 2.2)
        } else {
            Vec3::new(-1.3, -1.9, 1.8)
        },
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
    if !matches!(studio, StudioPreset::Dark) {
        // Luz de preenchimento do lado oposto, mais fraca, para o lado de sombra não fechar em preto.
        lights.push(SceneLight {
            id: "studio_fill".to_owned(),
            kind: LightKind::Point,
            position: Vec3::new(1.7, -1.5, 0.9),
            direction: None,
            color: "#e8eeff".to_owned(),
            intensity: key_intensity * 0.18,
            unit: "cd".to_owned(),
            range: Some(12.0),
            inner_cone_deg: None,
            outer_cone_deg: None,
            width: Some(0.5),
            height: Some(0.5),
            cast_shadow: false,
            ies: None,
            ..SceneLight::default()
        });
    }
    if rim {
        lights.push(SceneLight {
            id: "studio_rim".to_owned(),
            kind: LightKind::Point,
            position: Vec3::new(-1.6, 1.2, 1.8),
            direction: None,
            color: "#dbeafe".to_owned(),
            intensity: 240.0,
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
    if matches!(studio, StudioPreset::Dark) {
        // Noite: sem adaptação automática (ela estourava a esfera num fundo escuro); exposição fixa.
        settings.atmosphere.exposure.auto = false;
        settings.atmosphere.exposure.ev = -1.0;
    }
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
    render_studio_png(graph, material, textures, size, studio, PreviewExtras::default())
}

/// Renderiza a miniatura (esfera, pano ou placa) em `size × size`.
pub fn render_studio_png(
    graph: &mut FrameGraph,
    material: SceneMaterial,
    textures: Vec<SceneTexture>,
    size: u32,
    studio: StudioPreset,
    extras: PreviewExtras,
) -> Result<Vec<u8>, String> {
    if size != 96 && size != 256 {
        return Err(format!("tamanho de esfera não suportado: {size}"));
    }
    if graph.width() != size || graph.height() != size {
        graph.resize(size, size);
    }
    let (scene, camera, settings) = build_studio_scene(material, textures, studio, extras);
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

#[cfg(test)]
mod forma_tests {
    use super::*;

    fn bounds(mesh: &SceneMesh) -> ([f32; 3], [f32; 3]) {
        let mut lo = [f32::MAX; 3];
        let mut hi = [f32::MIN; 3];
        for p in mesh.positions.chunks(3) {
            for k in 0..3 {
                lo[k] = lo[k].min(p[k]);
                hi[k] = hi[k].max(p[k]);
            }
        }
        (lo, hi)
    }

    #[test]
    fn pano_e_placa_ficam_no_quadro_da_camera_e_tem_indices_validos() {
        for mesh in [
            build_cloth_mesh(Vec3::new(0.0, 0.0, 0.55), "m"),
            build_slab_mesh(Vec3::new(0.0, 0.0, 0.55), "m"),
        ] {
            assert!(mesh.index_count > 0 && mesh.index_count % 3 == 0);
            assert!(mesh.indices.iter().all(|&i| i < mesh.vertex_count));
            assert_eq!(mesh.positions.len(), mesh.normals.len());
            assert_eq!(mesh.positions.len() / 3 * 2, mesh.uvs.len());
            let (lo, hi) = bounds(&mesh);
            assert!(lo[0] > -0.8 && hi[0] < 0.8, "largura fora do quadro: {lo:?} {hi:?}");
            assert!(lo[2] > -0.2 && hi[2] < 1.3, "altura fora do quadro: {lo:?} {hi:?}");
            assert!(mesh.normals.chunks(3).all(|n| ((n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) - 1.0).abs() < 1e-3));
        }
    }

    #[test]
    fn extras_vem_da_chave_reservada_e_ela_some_do_material() {
        let mut m = serde_json::json!({ "id": "m", "_preview": { "shape": "cloth", "yawDeg": 30 } });
        let e = take_preview_extras(&mut m);
        assert_eq!(e.shape, PreviewShape::Cloth);
        assert!((e.yaw_deg - 30.0).abs() < 1e-4);
        assert!(m.get("_preview").is_none());
        let mut sem = serde_json::json!({ "id": "m" });
        assert_eq!(take_preview_extras(&mut sem), PreviewExtras::default());
        let mut ruim = serde_json::json!({ "id": "m", "_preview": { "shape": "x", "yawDeg": "a" } });
        assert_eq!(take_preview_extras(&mut ruim), PreviewExtras::default());
    }

    #[test]
    fn exterior_e_giro_mudam_a_cena() {
        let mat = |id: &str| -> SceneMaterial {
            serde_json::from_value(serde_json::json!({ "id": id, "color": "#c89d66", "gloss": 0.4, "opacity": 1.0 })).expect("material")
        };
        let (a, ca, sa) = build_studio_scene(mat("m"), vec![], StudioPreset::Neutral, PreviewExtras::default());
        let (b, cb, sb) = build_studio_scene(
            mat("m"),
            vec![],
            StudioPreset::Exterior,
            PreviewExtras {
                shape: PreviewShape::Slab,
                yaw_deg: 45.0,
            },
        );
        assert_ne!(a.entities[0].mesh.as_ref().unwrap().hash, b.entities[0].mesh.as_ref().unwrap().hash);
        assert_ne!(ca.position, cb.position);
        assert_ne!(sa.ground.color, sb.ground.color);
    }
}
