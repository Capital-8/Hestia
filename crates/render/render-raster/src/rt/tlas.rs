//! TLAS/BLAS e atlas de recorte alpha para vegetação instanciada no traçador de raios (SWRT).
//!
//! Cada malha única de vegetação sobe uma única vez como BLAS em espaço local (`Bvh::build`),
//! enquanto cada instância visível entra apenas com sua matriz inversa e tint no TLAS.
//! Folhas `AlphaMode::Mask` consultam um `texture_2d_array<f32>` compacto para que sombras RT e
//! o traçador de caminhos respeitem o recorte real da folhagem.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use render_core::bvh::{Aabb, Bvh};
use render_core::scene::{AlphaMode, SceneMaterial, SceneMesh, SceneSnapshot, TextureSlot};
use render_core::wind::{eval_instance_sway_matrix, eval_vertex_wind_local, quantize_omega, WindSpeciesKind};
use render_core::{collect_lod_map, is_vegetation_asset_kind, is_vegetation_entity_kind, parse_vegetation_instance_meta, Mat4, Vec3, WindParams};
use wgpu::util::DeviceExt;

use crate::instanced::is_bark_like_material;
use crate::params::ALPHA_MASK_CUTOFF_DEFAULT;
use crate::rt::bvh_gpu::{pack_nodes, pack_tris, GpuNode, GpuTri};
use crate::rt::veg_ray_mesh;
use crate::rt::world::{resolve_tri_surface_pub, GpuTriSurface, MediaTextura, MediasTexturas};
use crate::texture_cpu::CpuImage;
use crate::upload::srgb_to_linear;
use crate::GpuContext;

// spec: vegetação 0.3.0 §2 — lado das camadas do atlas de recorte alpha no RT (256 px preserva recortes finos em ~64 KB/camada).
pub const RT_ALPHA_ATLAS_SIDE: u32 = 256;
// spec: vegetação 0.3.0 §2 — máximo de folhas por nó folha do TLAS.
const TLAS_LEAF_MAX: usize = 4;
/// Quantidade de poses pré-deformadas compartilhadas por malha única de vegetação no TLAS dinâmico.
pub const TLAS_WIND_POSE_COUNT: usize = 4;
/// Distância além da qual a vegetação fica estática no TLAS de vídeo (m).
pub const TLAS_WIND_LOD_STATIC_DIST_M: f32 = 45.0;
/// Distância abaixo da qual a vegetação usa balanço de tronco + banco de poses de folhas (m).
pub const TLAS_WIND_LOD_FULL_DIST_M: f32 = 12.0;
/// Altura projetada mínima (px) abaixo da qual a instância fica estática no TLAS de vídeo.
pub const TLAS_WIND_LOD_MIN_PX: f32 = 18.0;

/// Uniforme do TLAS e atlas alpha (`16` bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Pod, Zeroable, Default)]
pub struct TlasParamsGpu {
    pub instance_count: u32,
    pub tlas_node_count: u32,
    pub static_alpha_offset: u32,
    pub static_alpha_count: u32,
}

/// Instância do TLAS na GPU (`160` bytes, alinhado a 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct TlasInstanceGpu {
    pub inv_model: [[f32; 4]; 4],
    pub model: [[f32; 4]; 4],
    /// `rgb` = tint linear da instância, `a` = reservado.
    pub tint_flags: [f32; 4],
    /// `x` = `blas_node_offset`, `y` = `blas_tri_offset`, `z` = `blas_surf_offset`, `w` = `blas_alpha_offset`.
    pub offsets: [u32; 4],
}

/// UV + camada de recorte alpha por triângulo (`32` bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable, Default)]
pub struct TriAlphaUv {
    pub uv0: [f32; 2],
    pub uv1: [f32; 2],
    pub uv2: [f32; 2],
    /// `x` = camada no atlas (`< 0` = opaco sem teste alpha), `y` = `alphaCutoff`.
    pub layer_cutoff: [f32; 2],
}

#[derive(Clone, Debug)]
struct BuiltBlas {
    node_offset: u32,
    tri_offset: u32,
    surf_offset: u32,
    alpha_offset: u32,
    local_bounds: Aabb,
}

/// BLAS de uma malha já montado, com offsets relativos ao início de cada vetor.
struct CachedBlas {
    nodes: Vec<GpuNode>,
    tris: Vec<GpuTri>,
    surfaces: Vec<GpuTriSurface>,
    uvs: Vec<TriAlphaUv>,
    local_bounds: Aabb,
}

/// BLASes e camadas de recorte reaproveitados entre reconstruções do TLAS estático: editar uma
/// planta (ou uma parede) só refaz o que depende das instâncias. A assinatura de cada malha cobre a
/// superfície e o recorte resolvidos de cada grupo, então trocar material ou textura refaz o BLAS.
#[derive(Default)]
pub struct TlasBlasCache {
    meshes: HashMap<String, (u64, CachedBlas)>,
    /// Camada do atlas por textura; o `Arc` da imagem é guardado para comparar por identidade.
    layers: HashMap<String, (Arc<CpuImage>, Vec<u8>)>,
    /// Média por textura, válida enquanto o `Arc` da imagem for o mesmo.
    medias: HashMap<String, (Arc<CpuImage>, MediaTextura)>,
    built: u32,
}

impl TlasBlasCache {
    /// Quantos BLASes foram montados do zero desde a criação (testes e telemetria).
    #[must_use]
    pub fn built_count(&self) -> u32 {
        self.built
    }

    fn media(&mut self, id: &str, image: &Arc<CpuImage>) -> MediaTextura {
        match self.medias.get(id) {
            Some((source, media)) if Arc::ptr_eq(source, image) => *media,
            _ => {
                let media = MediaTextura::de_imagem(image);
                self.medias.insert(id.to_owned(), (Arc::clone(image), media));
                media
            }
        }
    }

    fn alpha_layer(&mut self, id: &str, image: &Arc<CpuImage>) -> Vec<u8> {
        match self.layers.get(id) {
            Some((source, layer)) if Arc::ptr_eq(source, image) => layer.clone(),
            _ => {
                let layer = resample_alpha_mask(image, RT_ALPHA_ATLAS_SIDE);
                self.layers.insert(id.to_owned(), (Arc::clone(image), layer.clone()));
                layer
            }
        }
    }
}

/// Assinatura de tudo o que o BLAS de uma malha lê além da geometria identificada por `mesh.hash`.
fn blas_signature(tri_count: usize, groups: &[(usize, usize, GpuTriSurface, (f32, f32))]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |bytes: &[u8]| {
        for &b in bytes {
            h = (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    mix(&(tri_count as u64).to_le_bytes());
    for (start, end, surface, (layer, cutoff)) in groups {
        mix(&(*start as u64).to_le_bytes());
        mix(&(*end as u64).to_le_bytes());
        mix(bytemuck::bytes_of(surface));
        mix(&layer.to_bits().to_le_bytes());
        mix(&cutoff.to_bits().to_le_bytes());
    }
    h
}

/// Estado persistente em CPU de uma instância dinâmica de vegetação no TLAS de vídeo.
#[derive(Clone, Debug)]
pub struct TlasDynamicInstance {
    pub base_model: Mat4,
    pub world_origin_xy: [f32; 2],
    pub mesh_hash: String,
    pub tint_lin: [f32; 3],
    pub wind_amp: f32,
    pub wind_phase: f32,
    pub species: WindSpeciesKind,
    pub height_m: f32,
}

/// Entradas da última avaliação do TLAS dinâmico, para pular a repetida.
type EvalKey = (bool, u32, u32, [u32; 2], [u32; 3], u32);

/// Banco compartilhado de poses BLAS e metadados por instância para atualização in-place do TLAS.
#[derive(Clone, Debug)]
pub struct TlasDynamicState {
    mesh_poses: HashMap<String, Vec<BuiltBlas>>,
    pub instances: Vec<TlasDynamicInstance>,
    pub tlas_node_capacity: u32,
    cached_nodes: Vec<GpuNode>,
    cached_instances: Vec<TlasInstanceGpu>,
    cached_order: Vec<u32>,
    cached_bounds: Vec<Aabb>,
    last_eval_key: Option<EvalKey>,
}

impl TlasDynamicState {
    /// Número de poses pré-deformadas de uma malha única (para testes e telemetria).
    #[must_use]
    pub fn pose_count_for_mesh(&self, hash: &str) -> usize {
        self.mesh_poses.get(hash).map_or(0, Vec::len)
    }

    /// Número total de BLASes armazenados no banco de poses.
    #[must_use]
    pub fn total_blas_count(&self) -> usize {
        self.mesh_poses.values().map(Vec::len).sum()
    }
}

/// Dados CPU prontos para upload do TLAS + BLAS + atlas alpha.
#[derive(Debug, Clone)]
pub struct TlasCpuData {
    pub params: TlasParamsGpu,
    /// Nós compactados: `[0..tlas_node_count]` = TLAS, `[tlas_node_count..]` = BLASes concatenados.
    pub veg_nodes: Vec<GpuNode>,
    pub tlas_instances: Vec<TlasInstanceGpu>,
    pub tlas_order: Vec<u32>,
    pub blas_tris: Vec<GpuTri>,
    pub blas_surfaces: Vec<GpuTriSurface>,
    /// UVs alpha compactadas: BLASes seguidos de `[static_alpha_offset..static_alpha_offset + static_alpha_count]`.
    pub alpha_uvs: Vec<TriAlphaUv>,
    pub atlas_layers: Vec<Vec<u8>>,
    pub key: u64,
    /// Identifica o conteúdo de `blas_tris` e `blas_surfaces` (`0` = sem identidade, nunca reaproveitar).
    pub blas_key: u64,
}

impl TlasCpuData {
    /// Estrutura vazia determinística (para cenas sem vegetação nem máscaras alpha).
    #[must_use]
    pub fn empty() -> Self {
        Self {
            params: TlasParamsGpu::default(),
            veg_nodes: Vec::new(),
            tlas_instances: Vec::new(),
            tlas_order: Vec::new(),
            blas_tris: Vec::new(),
            blas_surfaces: Vec::new(),
            alpha_uvs: Vec::new(),
            atlas_layers: Vec::new(),
            key: 0,
            blas_key: 0,
        }
    }
}

/// Recursos GPU do TLAS + atlas de máscaras alpha.
pub struct TlasGpu {
    pub params_buf: wgpu::Buffer,
    pub veg_nodes_buf: wgpu::Buffer,
    pub tlas_instances_buf: wgpu::Buffer,
    pub blas_tris_buf: wgpu::Buffer,
    pub blas_surfaces_buf: wgpu::Buffer,
    pub alpha_uvs_buf: wgpu::Buffer,
    pub atlas_view: wgpu::TextureView,
    pub atlas_sampler: wgpu::Sampler,
    pub params: TlasParamsGpu,
    pub key: u64,
    blas_key: u64,
}

/// Constrói o TLAS + BLASes + atlas alpha em CPU a partir do snapshot e das texturas registradas.
#[must_use]
pub fn build_tlas_cpu(scene: &SceneSnapshot, images: &HashMap<String, Arc<CpuImage>>) -> TlasCpuData {
    build_tlas_cpu_with_wind(scene, images, None)
}

/// Como [`build_tlas_cpu`], reaproveitando os BLASes e camadas de recorte que não mudaram.
#[must_use]
pub fn build_tlas_cpu_cached(scene: &SceneSnapshot, images: &HashMap<String, Arc<CpuImage>>, cache: &mut TlasBlasCache) -> TlasCpuData {
    build_tlas_cpu_internal(scene, images, None, false, cache).0
}

/// Constrói o TLAS + BLASes + atlas alpha em CPU, aplicando opcionalmente a pose de vento
/// determinística (`wind_pose = Some((wind, t_sec, dir))`) nas matrizes das instâncias.
#[must_use]
pub fn build_tlas_cpu_with_wind(
    scene: &SceneSnapshot,
    images: &HashMap<String, Arc<CpuImage>>,
    wind_pose: Option<(&WindParams, f32, [f32; 2])>,
) -> TlasCpuData {
    build_tlas_cpu_internal(scene, images, wind_pose, false, &mut TlasBlasCache::default()).0
}

/// Constrói o TLAS + BLASes + atlas alpha em CPU. Quando `build_poses == true` e há instâncias
/// de vegetação, gera um banco compartilhado de [`TLAS_WIND_POSE_COUNT`] poses pré-deformadas
/// por malha única para animação em vídeo sem reconstruir BLAS nem realocar buffers GPU.
#[must_use]
pub fn build_tlas_cpu_with_dynamic(
    scene: &SceneSnapshot,
    images: &HashMap<String, Arc<CpuImage>>,
    build_poses: bool,
) -> (TlasCpuData, Option<TlasDynamicState>) {
    build_tlas_cpu_internal(scene, images, None, build_poses, &mut TlasBlasCache::default())
}

fn refit_blas_nodes(base_nodes: &[GpuNode], tri_order: &[u32], positions: &[[f32; 3]], indices: &[u32]) -> Vec<GpuNode> {
    let mut nodes = base_nodes.to_vec();
    let node_len = nodes.len();
    let tri_bounds = |start: usize, count: usize| -> Aabb {
        let mut b = Aabb::empty();
        for &tri in &tri_order[start..(start + count).min(tri_order.len())] {
            let base = tri as usize * 3;
            let p0 = positions[indices[base] as usize];
            let p1 = positions[indices[base + 1] as usize];
            let p2 = positions[indices[base + 2] as usize];
            b.min[0] = b.min[0].min(p0[0].min(p1[0]).min(p2[0]));
            b.min[1] = b.min[1].min(p0[1].min(p1[1]).min(p2[1]));
            b.min[2] = b.min[2].min(p0[2].min(p1[2]).min(p2[2]));
            b.max[0] = b.max[0].max(p0[0].max(p1[0]).max(p2[0]));
            b.max[1] = b.max[1].max(p0[1].max(p1[1]).max(p2[1]));
            b.max[2] = b.max[2].max(p0[2].max(p1[2]).max(p2[2]));
        }
        b
    };
    let child_union = |c: &GpuNode| -> Aabb {
        let l = Aabb {
            min: c.left_min,
            max: c.left_max,
        };
        if c.right_count != 0 || c.right_child != 0 {
            l.union(&Aabb {
                min: c.right_min,
                max: c.right_max,
            })
        } else {
            l
        }
    };
    // `Bvh::build` sempre aloca o nó pai com índice estritamente menor que seus filhos.
    for ni in (0..node_len).rev() {
        let (lc, lcnt, rc, rcnt) = (
            nodes[ni].left_child as usize,
            nodes[ni].left_count as usize,
            nodes[ni].right_child as usize,
            nodes[ni].right_count as usize,
        );
        let lb = if lcnt > 0 {
            tri_bounds(lc, lcnt)
        } else if lc < node_len {
            child_union(&nodes[lc])
        } else {
            Aabb::empty()
        };
        let rb = if rcnt > 0 {
            tri_bounds(rc, rcnt)
        } else if rc != 0 && rc < node_len {
            child_union(&nodes[rc])
        } else {
            Aabb::empty()
        };
        nodes[ni].left_min = lb.min;
        nodes[ni].left_max = lb.max;
        if rcnt != 0 || rc != 0 {
            nodes[ni].right_min = rb.min;
            nodes[ni].right_max = rb.max;
        }
    }
    nodes
}

fn build_pose_positions(mesh: &SceneMesh, base_positions: &[[f32; 3]], pose_idx: usize, is_palm: bool) -> Vec<[f32; 3]> {
    if pose_idx == 0 {
        return base_positions.to_vec();
    }
    let min_z = base_positions.iter().map(|p| p[2]).fold(f32::INFINITY, f32::min);
    let max_z = base_positions.iter().map(|p| p[2]).fold(f32::NEG_INFINITY, f32::max);
    let height = (max_z - min_z).max(0.15);
    let inv_h = 1.0 / height;
    let has_weights = mesh.wind_weights.len() >= base_positions.len() * 4;
    let phase_norm = (pose_idx as f32) / (TLAS_WIND_POSE_COUNT as f32);
    let synthetic_wind = WindParams {
        enabled: true,
        speed_kmh: 24.0,
        intensity: 0.72,
        dir: [1.0, 0.0],
        follow_sun: false,
        time_sec: Some(0.0),
        gust: 0.0,
        loop_sec: 1.0,
        preview_live: false,
        motion_blur: false,
        animate_capture: false,
    };
    let species = if is_palm { WindSpeciesKind::Palm } else { WindSpeciesKind::LargeTree };
    let mut out = Vec::with_capacity(base_positions.len());
    for (i, &p) in base_positions.iter().enumerate() {
        let h_norm = ((p[2] - min_z) * inv_h).clamp(0.0, 1.0);
        // Ancora o tronco (`trunk_w = 0.0`) na pose local: a inclinação do tronco vem da matriz
        // da instância no TLAS, evitando dupla deformação.
        let weights = if has_weights {
            [0.0, mesh.wind_weights[i * 4 + 1], mesh.wind_weights[i * 4 + 2], mesh.wind_weights[i * 4 + 3]]
        } else {
            let crown_w = ((h_norm - 0.35) / 0.65).clamp(0.0, 1.0);
            [0.0, crown_w * 0.65, crown_w, h_norm]
        };
        let displaced = eval_vertex_wind_local(
            p,
            weights,
            [0.0, 0.0],
            min_z,
            inv_h,
            1.0,
            phase_norm,
            species,
            &synthetic_wind,
            0.0,
            [1.0, 0.0],
            false,
        );
        out.push(displaced);
    }
    out
}

fn build_tlas_cpu_internal(
    scene: &SceneSnapshot,
    images: &HashMap<String, Arc<CpuImage>>,
    wind_pose: Option<(&WindParams, f32, [f32; 2])>,
    build_poses: bool,
    cache: &mut TlasBlasCache,
) -> (TlasCpuData, Option<TlasDynamicState>) {
    let mut atlas_layers: Vec<Vec<u8>> = Vec::new();
    let mut tex_to_layer: HashMap<String, u32> = HashMap::new();
    let mut mat_alpha: HashMap<&str, (f32, f32)> = HashMap::new();

    for mat in &scene.materials {
        if mat.alpha_mode == AlphaMode::Mask {
            if let Some(tex_ref) = mat.textures.iter().find(|t| t.slot == TextureSlot::Color) {
                let layer = if let Some(&existing) = tex_to_layer.get(&tex_ref.texture_id) {
                    existing
                } else if let Some(img) = images.get(&tex_ref.texture_id) {
                    let idx = atlas_layers.len() as u32;
                    atlas_layers.push(cache.alpha_layer(&tex_ref.texture_id, img));
                    tex_to_layer.insert(tex_ref.texture_id.clone(), idx);
                    idx
                } else {
                    continue;
                };
                let cutoff = mat.alpha_cutoff.unwrap_or(ALPHA_MASK_CUTOFF_DEFAULT).clamp(0.0, 1.0);
                mat_alpha.insert(mat.id.as_str(), (layer as f32, cutoff));
            }
        }
    }

    // Mapeia triângulos estáticos opacos/masked na mesma ordem de `scene_pathtrace_triangles_and_surfaces`.
    let static_alpha_uvs = collect_static_alpha_uvs(scene, &mat_alpha);

    // Coleta malhas únicas de vegetação.
    let lod_map = collect_lod_map(scene);
    let mut mesh_by_hash: BTreeMap<String, &SceneMesh> = BTreeMap::new();
    for entity in &scene.entities {
        if !is_vegetation_entity_kind(&entity.kind) && !is_vegetation_asset_kind(&entity.kind) {
            continue;
        }
        if let Some(mesh) = entity.mesh.as_ref().filter(|m| !m.positions.is_empty() && !m.indices.is_empty()) {
            mesh_by_hash.entry(mesh.hash.clone()).or_insert(mesh);
        }
    }

    // Onde há madeira, a malha de raios leva o tronco do desenho próximo (ver `veg_ray_mesh`).
    let wood = |id: Option<&str>| id.and_then(|id| scene.materials.iter().find(|m| m.id == id)).is_some_and(is_bark_like_material);
    let compostas: Vec<(String, SceneMesh)> = lod_map
        .iter()
        .filter_map(|(lod0, refs)| {
            let lod1 = mesh_by_hash.get(refs.lod1_hash.as_deref()?)?;
            Some((lod0.clone(), veg_ray_mesh::ray_mesh(mesh_by_hash.get(lod0)?, lod1, wood)?))
        })
        .collect();
    let mut ray_hash: HashMap<&str, &str> = lod_map
        .iter()
        .filter_map(|(lod0, refs)| Some((lod0.as_str(), refs.lod1_hash.as_deref().filter(|h| mesh_by_hash.contains_key(*h))?)))
        .collect();
    for (lod0, malha) in &compostas {
        ray_hash.insert(lod0.as_str(), malha.hash.as_str());
        // A simplificada deixa de ser usada sozinha: não ocupa memória à parte.
        if let Some(l1) = lod_map[lod0].lod1_hash.as_deref() {
            mesh_by_hash.remove(l1);
        }
        mesh_by_hash.insert(malha.hash.clone(), malha);
    }

    // Identifica hashes de malha usados por instâncias de palmeira para calibrar o banco de poses.
    let mut palm_hashes: std::collections::HashSet<String> = std::collections::HashSet::new();
    if build_poses {
        for entity in &scene.entities {
            if !entity.visible || !is_vegetation_entity_kind(&entity.kind) {
                continue;
            }
            let Some(mesh) = &entity.mesh else { continue };
            let meta = parse_vegetation_instance_meta(entity.name.as_deref());
            if meta.is_palm || meta.species_kind == Some(WindSpeciesKind::Palm.code()) {
                let chosen = ray_hash.get(mesh.hash.as_str()).copied().unwrap_or(&mesh.hash);
                palm_hashes.insert(chosen.to_owned());
                palm_hashes.insert(mesh.hash.clone());
            }
        }
    }

    // Só as texturas das malhas instanciadas: a folha e o tronco levam a cor média da própria textura.
    let materiais_das_malhas: std::collections::HashSet<&str> = mesh_by_hash
        .values()
        .flat_map(|mesh| mesh.groups.iter().filter_map(|g| g.material_id.as_deref()))
        .collect();
    let mut medias = MediasTexturas::new();
    for mat in scene.materials.iter().filter(|m| materiais_das_malhas.contains(m.id.as_str())) {
        for t in &mat.textures {
            if let Some(img) = images.get(&t.texture_id) {
                medias.insert(t.texture_id.clone(), cache.media(&t.texture_id, img));
            }
        }
    }

    let mut blas_map: HashMap<String, BuiltBlas> = HashMap::new();
    let mut mesh_poses: HashMap<String, Vec<BuiltBlas>> = HashMap::new();
    let mut blas_nodes: Vec<GpuNode> = Vec::new();
    let mut blas_tris: Vec<GpuTri> = Vec::new();
    let mut blas_surfaces: Vec<GpuTriSurface> = Vec::new();
    let mut alpha_uvs: Vec<TriAlphaUv> = Vec::new();

    let cached_tris: usize = mesh_by_hash.keys().filter_map(|h| cache.meshes.get(h)).map(|(_, c)| c.tris.len()).sum();
    blas_tris.reserve(cached_tris);
    blas_surfaces.reserve(cached_tris);
    alpha_uvs.reserve(cached_tris);
    let mut blas_key = 0xcbf2_9ce4_8422_2325_u64;
    for (hash, mesh) in &mesh_by_hash {
        let vertex_count = mesh.positions.len() / 3;
        let index_total = if mesh.indices.is_empty() {
            vertex_count / 3 * 3
        } else {
            mesh.indices.iter().filter(|&&i| (i as usize) < vertex_count).count()
        };
        let tri_count = index_total / 3;
        if tri_count == 0 {
            continue;
        }

        // Superfície e recorte resolvidos por faixa de triângulos: é o que o material põe no BLAS.
        let fallback_mat = mesh.groups.first().and_then(|g| g.material_id.as_deref());
        let resolve = |mat_id: Option<&str>| {
            let mat = mat_id.and_then(|id| scene.materials.iter().find(|m| m.id == id));
            let lc = mat.and_then(|m| mat_alpha.get(m.id.as_str()).copied()).unwrap_or((-1.0, 0.5));
            (resolve_tri_surface_pub(scene, mat, &medias), lc)
        };
        let groups: Vec<(usize, usize, GpuTriSurface, (f32, f32))> = if mesh.groups.is_empty() {
            let (surf, lc) = resolve(fallback_mat);
            vec![(0, tri_count, surf, lc)]
        } else {
            mesh.groups
                .iter()
                .map(|g| {
                    let (surf, lc) = resolve(g.material_id.as_deref().or(fallback_mat));
                    let ts = (g.start as usize / 3).min(tri_count);
                    let te = ((g.start + g.count) as usize / 3).min(tri_count);
                    (ts, te, surf, lc)
                })
                .collect()
        };
        let signature = blas_signature(tri_count, &groups);
        for byte in hash.bytes().chain(signature.to_le_bytes()) {
            blas_key = (blas_key ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3);
        }
        if !build_poses {
            if let Some((_, hit)) = cache.meshes.get(hash).filter(|(sig, _)| *sig == signature) {
                blas_map.insert(
                    hash.clone(),
                    BuiltBlas {
                        node_offset: blas_nodes.len() as u32,
                        tri_offset: blas_tris.len() as u32,
                        surf_offset: blas_surfaces.len() as u32,
                        alpha_offset: alpha_uvs.len() as u32,
                        local_bounds: hit.local_bounds,
                    },
                );
                blas_nodes.extend_from_slice(&hit.nodes);
                blas_tris.extend_from_slice(&hit.tris);
                blas_surfaces.extend_from_slice(&hit.surfaces);
                alpha_uvs.extend_from_slice(&hit.uvs);
                continue;
            }
        }

        let base_positions: Vec<[f32; 3]> = (0..vertex_count)
            .map(|i| [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]])
            .collect();
        let indices: Vec<u32> = if mesh.indices.is_empty() {
            (0..vertex_count as u32 / 3 * 3).collect()
        } else {
            mesh.indices.iter().copied().filter(|&i| (i as usize) < vertex_count).collect()
        };

        // UVs alpha são invariantes entre poses; calculadas uma única vez por malha.
        let mut base_uvs = vec![TriAlphaUv::default(); tri_count];
        for uv in &mut base_uvs {
            uv.layer_cutoff = [-1.0, 0.5];
        }
        let has_uvs = mesh.uvs.len() >= vertex_count * 2;
        if has_uvs {
            for tri in 0..tri_count {
                let i0 = indices[tri * 3] as usize;
                let i1 = indices[tri * 3 + 1] as usize;
                let i2 = indices[tri * 3 + 2] as usize;
                base_uvs[tri].uv0 = [mesh.uvs[i0 * 2], mesh.uvs[i0 * 2 + 1]];
                base_uvs[tri].uv1 = [mesh.uvs[i1 * 2], mesh.uvs[i1 * 2 + 1]];
                base_uvs[tri].uv2 = [mesh.uvs[i2 * 2], mesh.uvs[i2 * 2 + 1]];
            }
        }
        let mut tri_base_surfs = vec![GpuTriSurface::neutral(); tri_count];
        for &(ts, te, surf, lc) in &groups {
            for tri in ts..te {
                tri_base_surfs[tri] = surf;
                base_uvs[tri].layer_cutoff = [lc.0, lc.1];
            }
        }

        let pose_total = if build_poses { TLAS_WIND_POSE_COUNT } else { 1 };
        let is_palm = palm_hashes.contains(hash);
        let mut poses_for_mesh = Vec::with_capacity(pose_total);
        let Ok(base_bvh) = Bvh::build(&base_positions, &indices) else {
            continue;
        };
        let base_nodes = pack_nodes(&base_bvh);
        for pose_idx in 0..pose_total {
            let positions = if pose_idx == 0 {
                base_positions.clone()
            } else {
                build_pose_positions(mesh, &base_positions, pose_idx, is_palm)
            };
            let node_offset = blas_nodes.len() as u32;
            let tri_offset = blas_tris.len() as u32;
            let surf_offset = blas_surfaces.len() as u32;
            let alpha_offset = alpha_uvs.len() as u32;

            if pose_idx == 0 {
                blas_nodes.extend_from_slice(&base_nodes);
            } else {
                blas_nodes.extend(refit_blas_nodes(&base_nodes, &base_bvh.tri_order, &positions, &indices));
            }
            blas_tris.extend(pack_tris(&base_bvh, &positions, &indices));

            let mut local_surfs = tri_base_surfs.clone();
            for tri in 0..tri_count {
                let i0 = indices[tri * 3] as usize;
                let i1 = indices[tri * 3 + 1] as usize;
                let i2 = indices[tri * 3 + 2] as usize;
                let roughness = local_surfs[tri].normal_pad[3];
                local_surfs[tri].normal_pad = face_normal(positions[i0], positions[i1], positions[i2]);
                local_surfs[tri].normal_pad[3] = roughness;
            }
            blas_surfaces.extend(local_surfs);
            alpha_uvs.extend_from_slice(&base_uvs);

            let local_bounds = positions
                .iter()
                .fold(None::<Aabb>, |acc, &p| match acc {
                    None => Some(Aabb { min: p, max: p }),
                    Some(a) => Some(Aabb {
                        min: [a.min[0].min(p[0]), a.min[1].min(p[1]), a.min[2].min(p[2])],
                        max: [a.max[0].max(p[0]), a.max[1].max(p[1]), a.max[2].max(p[2])],
                    }),
                })
                .unwrap_or(Aabb { min: [0.0; 3], max: [0.0; 3] });
            poses_for_mesh.push(BuiltBlas {
                node_offset,
                tri_offset,
                surf_offset,
                alpha_offset,
                local_bounds,
            });
        }

        if let Some(base_blas) = poses_for_mesh.first().cloned() {
            cache.built += 1;
            if !build_poses {
                let (n, t, f, a) = (
                    base_blas.node_offset as usize,
                    base_blas.tri_offset as usize,
                    base_blas.surf_offset as usize,
                    base_blas.alpha_offset as usize,
                );
                let entry = CachedBlas {
                    nodes: blas_nodes[n..].to_vec(),
                    tris: blas_tris[t..].to_vec(),
                    surfaces: blas_surfaces[f..].to_vec(),
                    uvs: alpha_uvs[a..].to_vec(),
                    local_bounds: base_blas.local_bounds,
                };
                cache.meshes.insert(hash.clone(), (signature, entry));
            }
            blas_map.insert(hash.clone(), base_blas);
            if build_poses {
                mesh_poses.insert(hash.clone(), poses_for_mesh);
            }
        }
    }

    cache.meshes.retain(|hash, _| mesh_by_hash.contains_key(hash));
    cache.layers.retain(|id, _| images.contains_key(id));
    cache.medias.retain(|id, _| images.contains_key(id));

    let mut raw_instances: Vec<(Aabb, TlasInstanceGpu)> = Vec::new();
    let mut dynamic_instances: Vec<TlasDynamicInstance> = Vec::new();
    for entity in &scene.entities {
        if !entity.visible || !is_vegetation_entity_kind(&entity.kind) {
            continue;
        }
        let Some(mesh) = &entity.mesh else { continue };
        // Para RT/sombras, a malha de raios da espécie (folhagem simplificada economiza raios) ou a própria.
        let chosen_hash = ray_hash
            .get(mesh.hash.as_str())
            .copied()
            .filter(|h| blas_map.contains_key(*h))
            .unwrap_or(&mesh.hash);
        let Some(blas) = blas_map.get(chosen_hash) else {
            continue;
        };
        let meta = parse_vegetation_instance_meta(entity.name.as_deref());
        let local_h = (blas.local_bounds.max[2] - blas.local_bounds.min[2]).max(0.15) * entity.transform.0[10].abs().max(0.1);
        let species = meta
            .species_kind
            .and_then(WindSpeciesKind::from_code)
            .unwrap_or_else(|| WindSpeciesKind::infer(meta.is_palm, meta.wind_amp, local_h, None));
        let origin_xy = [entity.transform.0[12], entity.transform.0[13]];
        let world_model = if let Some((wind, t_sec, dir)) = wind_pose {
            eval_instance_sway_matrix(&entity.transform, origin_xy, meta.wind_amp, meta.wind_phase, species, wind, t_sec, dir, 1.0)
        } else {
            entity.transform
        };
        let Some(inv_m) = world_model.inverse() else {
            continue;
        };
        let tint_lin = [
            srgb_to_linear(meta.tint_srgb[0]),
            srgb_to_linear(meta.tint_srgb[1]),
            srgb_to_linear(meta.tint_srgb[2]),
        ];
        let world_box = transform_aabb(blas.local_bounds, &world_model);
        raw_instances.push((
            world_box,
            TlasInstanceGpu {
                inv_model: cols(&inv_m),
                model: cols(&world_model),
                tint_flags: [tint_lin[0], tint_lin[1], tint_lin[2], meta.wind_amp],
                offsets: [blas.node_offset, blas.tri_offset, blas.surf_offset, blas.alpha_offset],
            },
        ));
        if build_poses {
            dynamic_instances.push(TlasDynamicInstance {
                base_model: entity.transform,
                world_origin_xy: origin_xy,
                mesh_hash: chosen_hash.to_owned(),
                tint_lin,
                wind_amp: meta.wind_amp,
                wind_phase: meta.wind_phase,
                species,
                height_m: local_h,
            });
        }
    }

    let (tlas_nodes, mut ordered_instances, tlas_order) = build_tlas_bvh(&raw_instances);
    let tlas_node_count = tlas_nodes.len() as u32;
    for inst in &mut ordered_instances {
        inst.offsets[0] = inst.offsets[0].saturating_add(tlas_node_count);
    }
    let mut veg_nodes = Vec::with_capacity(tlas_nodes.len() + blas_nodes.len());
    veg_nodes.extend(tlas_nodes);
    veg_nodes.extend(blas_nodes);

    let static_alpha_offset = alpha_uvs.len() as u32;
    let static_alpha_count = static_alpha_uvs.len() as u32;
    let mut all_alpha_uvs = alpha_uvs;
    all_alpha_uvs.extend(static_alpha_uvs.iter().copied());

    let params = TlasParamsGpu {
        instance_count: ordered_instances.len() as u32,
        tlas_node_count,
        static_alpha_offset,
        static_alpha_count,
    };

    let key = compute_tlas_key(&params, &ordered_instances, &static_alpha_uvs);
    let dynamic_state = if build_poses && !dynamic_instances.is_empty() {
        Some(TlasDynamicState {
            mesh_poses,
            cached_nodes: veg_nodes[..tlas_node_count as usize].to_vec(),
            cached_instances: ordered_instances.clone(),
            cached_order: tlas_order.clone(),
            cached_bounds: vec![Aabb::empty(); ordered_instances.len()],
            last_eval_key: None,
            instances: dynamic_instances,
            tlas_node_capacity: tlas_node_count,
        })
    } else {
        None
    };
    (
        TlasCpuData {
            params,
            veg_nodes,
            tlas_instances: ordered_instances,
            tlas_order,
            blas_tris,
            blas_surfaces,
            alpha_uvs: all_alpha_uvs,
            atlas_layers,
            key,
            // As poses de vídeo acrescentam BLASes extras: não entram no reaproveitamento.
            blas_key: if build_poses { 0 } else { blas_key },
        },
        dynamic_state,
    )
}

impl TlasGpu {
    /// Envia o TLAS + BLAS + atlas alpha para a GPU (com buffers mínimos de 1 elemento quando vazio).
    #[must_use]
    pub fn upload(gpu: &GpuContext, data: &TlasCpuData) -> Self {
        Self::upload_reusing(gpu, data, None)
    }

    /// Como [`Self::upload`], sem reenviar triângulos e superfícies quando `previous` já tem os mesmos.
    #[must_use]
    pub fn upload_reusing(gpu: &GpuContext, data: &TlasCpuData, previous: Option<&Self>) -> Self {
        let reuse = previous.filter(|p| data.blas_key != 0 && p.blas_key == data.blas_key);
        let params_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.tlas.params"),
            contents: bytemuck::bytes_of(&data.params),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let dummy_node = [GpuNode {
            left_min: [0.0; 3],
            left_child: 0,
            left_max: [0.0; 3],
            left_count: 0,
            right_min: [0.0; 3],
            right_child: 0,
            right_max: [0.0; 3],
            right_count: 0,
        }];
        let veg_nodes_slice = if data.veg_nodes.is_empty() { &dummy_node[..] } else { &data.veg_nodes };
        let veg_nodes_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.veg.nodes"),
            contents: bytemuck::cast_slice(veg_nodes_slice),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });
        let dummy_inst = [TlasInstanceGpu {
            inv_model: cols(&Mat4::IDENTITY),
            model: cols(&Mat4::IDENTITY),
            tint_flags: [1.0; 4],
            offsets: [0; 4],
        }];
        let inst_slice = if data.tlas_instances.is_empty() {
            &dummy_inst[..]
        } else {
            &data.tlas_instances
        };
        let tlas_instances_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.tlas.instances"),
            contents: bytemuck::cast_slice(inst_slice),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });
        let dummy_tri = [GpuTri {
            v0: [0.0; 3],
            prim: 0,
            e1: [0.0; 3],
            pad1: 0,
            e2: [0.0; 3],
            pad2: 0,
        }];
        let blas_tris_slice = if data.blas_tris.is_empty() { &dummy_tri[..] } else { &data.blas_tris };
        let blas_tris_buf = reuse.map_or_else(
            || {
                gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("hestia.rt.blas.tris"),
                    contents: bytemuck::cast_slice(blas_tris_slice),
                    usage: wgpu::BufferUsages::STORAGE,
                })
            },
            |p| p.blas_tris_buf.clone(),
        );
        let dummy_surf = [GpuTriSurface::neutral()];
        let blas_surf_slice = if data.blas_surfaces.is_empty() {
            &dummy_surf[..]
        } else {
            &data.blas_surfaces
        };
        let blas_surfaces_buf = reuse.map_or_else(
            || {
                gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("hestia.rt.blas.surfaces"),
                    contents: bytemuck::cast_slice(blas_surf_slice),
                    usage: wgpu::BufferUsages::STORAGE,
                })
            },
            |p| p.blas_surfaces_buf.clone(),
        );
        let dummy_uv = [TriAlphaUv {
            uv0: [0.0; 2],
            uv1: [0.0; 2],
            uv2: [0.0; 2],
            layer_cutoff: [-1.0, 0.5],
        }];
        let uv_slice = if data.alpha_uvs.is_empty() { &dummy_uv[..] } else { &data.alpha_uvs };
        let alpha_uvs_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.alpha_uvs"),
            contents: bytemuck::cast_slice(uv_slice),
            usage: wgpu::BufferUsages::STORAGE,
        });

        let (side, layers): (u32, Vec<&[u8]>) = if data.atlas_layers.is_empty() {
            (1, vec![&[255, 255, 255, 255]])
        } else {
            (RT_ALPHA_ATLAS_SIDE, data.atlas_layers.iter().map(Vec::as_slice).collect())
        };
        let atlas_tex = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.rt.alpha_atlas"),
            size: wgpu::Extent3d {
                width: side,
                height: side,
                depth_or_array_layers: layers.len() as u32,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        for (layer_idx, bytes) in layers.iter().enumerate() {
            gpu.queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &atlas_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d {
                        x: 0,
                        y: 0,
                        z: layer_idx as u32,
                    },
                    aspect: wgpu::TextureAspect::All,
                },
                bytes,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(4 * side),
                    rows_per_image: Some(side),
                },
                wgpu::Extent3d {
                    width: side,
                    height: side,
                    depth_or_array_layers: 1,
                },
            );
        }
        let atlas_view = atlas_tex.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            ..Default::default()
        });
        let atlas_sampler = gpu.device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.rt.alpha_atlas.sampler"),
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        Self {
            params_buf,
            veg_nodes_buf,
            tlas_instances_buf,
            blas_tris_buf,
            blas_surfaces_buf,
            alpha_uvs_buf,
            atlas_view,
            atlas_sampler,
            params: data.params,
            key: data.key,
            blas_key: data.blas_key,
        }
    }

    /// Cria um recurso TLAS mínimo e vazio (quando não há vegetação nem máscaras alpha).
    #[must_use]
    pub fn empty(gpu: &GpuContext) -> Self {
        Self::upload(gpu, &TlasCpuData::empty())
    }

    /// Atualiza as matrizes das instâncias, a seleção de pose do banco compartilhado e os nós
    /// do TLAS **in-place** na GPU (zero realocação, zero reconstrução de BLAS, refit O(N)).
    #[allow(clippy::too_many_arguments)]
    pub fn update_dynamic_tlas(
        &mut self,
        queue: &wgpu::Queue,
        dyn_state: &mut TlasDynamicState,
        wind: &WindParams,
        time_sec: f32,
        dir: [f32; 2],
        camera_pos: [f32; 3],
        proj_focal_px: f32,
    ) -> bool {
        let updated = refit_dynamic_tlas_in_place(dyn_state, wind, time_sec, dir, camera_pos, proj_focal_px);
        if !updated {
            return false;
        }
        queue.write_buffer(&self.veg_nodes_buf, 0, bytemuck::cast_slice(&dyn_state.cached_nodes));
        queue.write_buffer(&self.tlas_instances_buf, 0, bytemuck::cast_slice(&dyn_state.cached_instances));
        true
    }
}

/// Refit O(N) in-place dos nós e instâncias do TLAS preservando a topologia inicial sem ordenar
/// nem realocar vetores. Devolve `true` se o estado mudou e precisa subir para a GPU.
fn refit_dynamic_tlas_in_place(
    dyn_state: &mut TlasDynamicState,
    wind: &WindParams,
    time_sec: f32,
    dir: [f32; 2],
    camera_pos: [f32; 3],
    proj_focal_px: f32,
) -> bool {
    if dyn_state.instances.is_empty() || dyn_state.cached_nodes.is_empty() || dyn_state.cached_order.len() != dyn_state.cached_instances.len() {
        return false;
    }
    let t_eff = if wind.loop_sec > 1e-4 && wind.loop_sec.is_finite() {
        time_sec.rem_euclid(wind.loop_sec)
    } else {
        time_sec
    };
    let eval_key = (
        wind.enabled,
        wind.intensity.to_bits(),
        t_eff.to_bits(),
        [dir[0].to_bits(), dir[1].to_bits()],
        [camera_pos[0].to_bits(), camera_pos[1].to_bits(), camera_pos[2].to_bits()],
        proj_focal_px.to_bits(),
    );
    if dyn_state.last_eval_key == Some(eval_key) {
        return false;
    }
    dyn_state.last_eval_key = Some(eval_key);

    let pose_omega = quantize_omega(std::f32::consts::TAU * 0.55, wind.loop_sec);
    let pose_hz = pose_omega / std::f32::consts::TAU;
    let tlas_node_count = dyn_state.cached_nodes.len() as u32;
    let focal = proj_focal_px.max(1.0);
    let wind_on = wind.enabled && wind.intensity > 1e-4;

    if dyn_state.cached_bounds.len() != dyn_state.cached_instances.len() {
        dyn_state.cached_bounds.resize(dyn_state.cached_instances.len(), Aabb::empty());
    }

    for slot in 0..dyn_state.cached_order.len() {
        let orig_idx = dyn_state.cached_order[slot] as usize;
        let Some(inst) = dyn_state.instances.get(orig_idx) else {
            continue;
        };
        let Some(poses) = dyn_state.mesh_poses.get(&inst.mesh_hash) else {
            continue;
        };
        if poses.is_empty() {
            continue;
        }
        let dx = inst.world_origin_xy[0] - camera_pos[0];
        let dy = inst.world_origin_xy[1] - camera_pos[1];
        let dz = inst.base_model.0[14] + inst.height_m * 0.5 - camera_pos[2];
        let dist = (dx * dx + dy * dy + dz * dz).sqrt();
        let px_h = inst.height_m * focal / dist.max(0.5);

        let (sway_model, pose_idx) = if !wind_on || dist > TLAS_WIND_LOD_STATIC_DIST_M || px_h < TLAS_WIND_LOD_MIN_PX {
            (inst.base_model, 0_usize)
        } else if dist > TLAS_WIND_LOD_FULL_DIST_M {
            let lod_scale = ((TLAS_WIND_LOD_STATIC_DIST_M - dist) / (TLAS_WIND_LOD_STATIC_DIST_M - TLAS_WIND_LOD_FULL_DIST_M)).clamp(0.25, 1.0);
            let m = eval_instance_sway_matrix(
                &inst.base_model,
                inst.world_origin_xy,
                inst.wind_amp,
                inst.wind_phase,
                inst.species,
                wind,
                t_eff,
                dir,
                lod_scale,
            );
            (m, 0_usize)
        } else {
            let m = eval_instance_sway_matrix(
                &inst.base_model,
                inst.world_origin_xy,
                inst.wind_amp,
                inst.wind_phase,
                inst.species,
                wind,
                t_eff,
                dir,
                1.0,
            );
            let p_count = poses.len();
            let idx = if p_count > 1 {
                let u = (t_eff * pose_hz + inst.wind_phase).rem_euclid(1.0);
                ((u * p_count as f32).floor() as usize).min(p_count - 1)
            } else {
                0
            };
            (m, idx)
        };
        let blas = &poses[pose_idx];
        let Some(inv_m) = sway_model.inverse() else {
            continue;
        };
        dyn_state.cached_bounds[slot] = transform_aabb(blas.local_bounds, &sway_model);
        dyn_state.cached_instances[slot] = TlasInstanceGpu {
            inv_model: cols(&inv_m),
            model: cols(&sway_model),
            tint_flags: [inst.tint_lin[0], inst.tint_lin[1], inst.tint_lin[2], inst.wind_amp],
            offsets: [
                blas.node_offset.saturating_add(tlas_node_count),
                blas.tri_offset,
                blas.surf_offset,
                blas.alpha_offset,
            ],
        };
    }

    // Refit bottom-up O(N): em `build_tlas_bvh`, todo nó pai tem índice menor que seus filhos.
    let node_len = dyn_state.cached_nodes.len();
    for ni in (0..node_len).rev() {
        let left_child = dyn_state.cached_nodes[ni].left_child as usize;
        let left_count = dyn_state.cached_nodes[ni].left_count as usize;
        let right_child = dyn_state.cached_nodes[ni].right_child as usize;
        let right_count = dyn_state.cached_nodes[ni].right_count as usize;

        let lb = if left_count > 0 {
            let mut b = Aabb::empty();
            for s in left_child..(left_child + left_count).min(dyn_state.cached_bounds.len()) {
                b = b.union(&dyn_state.cached_bounds[s]);
            }
            b
        } else if left_child < node_len {
            let c = &dyn_state.cached_nodes[left_child];
            let l = Aabb {
                min: c.left_min,
                max: c.left_max,
            };
            if c.right_count != 0 || c.right_child != 0 {
                l.union(&Aabb {
                    min: c.right_min,
                    max: c.right_max,
                })
            } else {
                l
            }
        } else {
            Aabb::empty()
        };

        let rb = if right_count > 0 {
            let mut b = Aabb::empty();
            for s in right_child..(right_child + right_count).min(dyn_state.cached_bounds.len()) {
                b = b.union(&dyn_state.cached_bounds[s]);
            }
            b
        } else if right_child != 0 && right_child < node_len {
            let c = &dyn_state.cached_nodes[right_child];
            let l = Aabb {
                min: c.left_min,
                max: c.left_max,
            };
            if c.right_count != 0 || c.right_child != 0 {
                l.union(&Aabb {
                    min: c.right_min,
                    max: c.right_max,
                })
            } else {
                l
            }
        } else {
            Aabb::empty()
        };

        let n = &mut dyn_state.cached_nodes[ni];
        n.left_min = lb.min;
        n.left_max = lb.max;
        if right_count != 0 || right_child != 0 {
            n.right_min = rb.min;
            n.right_max = rb.max;
        }
    }
    true
}

/// Calcula em CPU os nós do TLAS e instâncias atualizadas para o instante `time_sec`, aplicando:
/// - LOD por distância (`> 45 m` ou `< 18 px` estática; `20..45 m` só tronco; `<= 20 m` tronco + pose);
/// - Ciclo de poses quantizado para fechamento exato em `wind.loop_sec > 0`.
#[must_use]
pub fn evaluate_dynamic_tlas_cpu(
    dyn_state: &mut TlasDynamicState,
    wind: &WindParams,
    time_sec: f32,
    dir: [f32; 2],
    camera_pos: [f32; 3],
    proj_focal_px: f32,
) -> Option<(Vec<GpuNode>, Vec<TlasInstanceGpu>)> {
    if dyn_state.instances.is_empty() || dyn_state.tlas_node_capacity == 0 {
        return None;
    }
    let _ = refit_dynamic_tlas_in_place(dyn_state, wind, time_sec, dir, camera_pos, proj_focal_px);
    Some((dyn_state.cached_nodes.clone(), dyn_state.cached_instances.clone()))
}

fn collect_static_alpha_uvs(scene: &SceneSnapshot, mat_alpha: &HashMap<&str, (f32, f32)>) -> Vec<TriAlphaUv> {
    if mat_alpha.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut any_masked = false;
    for entity in &scene.entities {
        if !entity.visible || entity.kind == "lamp_diffuser" || is_vegetation_entity_kind(&entity.kind) || is_vegetation_asset_kind(&entity.kind) {
            continue;
        }
        let Some(mesh) = &entity.mesh else { continue };
        if mesh.positions.len() < 9 || mesh.positions.len() % 3 != 0 {
            continue;
        }
        let vertex_count = mesh.positions.len() / 3;
        let raw_indices: Vec<u32> = if mesh.indices.is_empty() {
            (0..vertex_count as u32 / 3 * 3).collect()
        } else {
            mesh.indices.iter().copied().filter(|&i| (i as usize) < vertex_count).collect()
        };
        let has_uvs = mesh.uvs.len() >= vertex_count * 2;
        let fallback_mat = entity
            .material_ids
            .first()
            .map(String::as_str)
            .or_else(|| mesh.groups.first().and_then(|g| g.material_id.as_deref()));
        let ranges: Vec<(usize, usize, Option<&SceneMaterial>)> = if mesh.groups.is_empty() {
            vec![(0, raw_indices.len(), fallback_mat.and_then(|id| scene.materials.iter().find(|m| m.id == id)))]
        } else {
            mesh.groups
                .iter()
                .filter_map(|g| {
                    let s = (g.start as usize).min(raw_indices.len());
                    let c = (g.count as usize).min(raw_indices.len() - s);
                    if c == 0 {
                        return None;
                    }
                    let mid = g.material_id.as_deref().or(fallback_mat);
                    Some((s, s + c, mid.and_then(|id| scene.materials.iter().find(|m| m.id == id))))
                })
                .collect()
        };
        for (start, end, mat) in ranges {
            let opaque = mat.is_none_or(|m| m.alpha_mode == AlphaMode::Mask || m.opacity >= crate::params::GLASS_TRANSPARENT_OPACITY_MAX);
            if !opaque && entity.kind != "pool" {
                continue;
            }
            let lc = mat.and_then(|m| mat_alpha.get(m.id.as_str()).copied()).unwrap_or((-1.0, 0.5));
            if lc.0 >= 0.0 {
                any_masked = true;
            }
            for tri in (start / 3)..(end / 3) {
                let mut uv = TriAlphaUv {
                    uv0: [0.0; 2],
                    uv1: [0.0; 2],
                    uv2: [0.0; 2],
                    layer_cutoff: [lc.0, lc.1],
                };
                if has_uvs {
                    let i0 = raw_indices[tri * 3] as usize;
                    let i1 = raw_indices[tri * 3 + 1] as usize;
                    let i2 = raw_indices[tri * 3 + 2] as usize;
                    uv.uv0 = [mesh.uvs[i0 * 2], mesh.uvs[i0 * 2 + 1]];
                    uv.uv1 = [mesh.uvs[i1 * 2], mesh.uvs[i1 * 2 + 1]];
                    uv.uv2 = [mesh.uvs[i2 * 2], mesh.uvs[i2 * 2 + 1]];
                }
                out.push(uv);
            }
        }
    }
    if !any_masked {
        return Vec::new();
    }
    out
}

fn resample_alpha_mask(img: &CpuImage, side: u32) -> Vec<u8> {
    let mut out = vec![255_u8; side as usize * side as usize * 4];
    for y in 0..side {
        let sy = ((y as f32 + 0.5) * img.height as f32 / side as f32).floor().clamp(0.0, (img.height - 1) as f32) as u32;
        for x in 0..side {
            let sx = ((x as f32 + 0.5) * img.width as f32 / side as f32).floor().clamp(0.0, (img.width - 1) as f32) as u32;
            let src_off = (sy as usize * img.width as usize + sx as usize) * 4;
            let a = img.rgba[src_off + 3];
            let dst_off = (y as usize * side as usize + x as usize) * 4;
            out[dst_off] = a;
            out[dst_off + 1] = a;
            out[dst_off + 2] = a;
            out[dst_off + 3] = a;
        }
    }
    out
}

fn build_tlas_bvh(items: &[(Aabb, TlasInstanceGpu)]) -> (Vec<GpuNode>, Vec<TlasInstanceGpu>, Vec<u32>) {
    if items.is_empty() {
        return (Vec::new(), Vec::new(), Vec::new());
    }
    let mut indices: Vec<usize> = (0..items.len()).collect();
    let mut nodes: Vec<GpuNode> = Vec::new();
    let mut ordered_instances: Vec<TlasInstanceGpu> = Vec::with_capacity(items.len());
    let mut order: Vec<u32> = Vec::with_capacity(items.len());

    // Caso de 1..=TLAS_LEAF_MAX instâncias: cria um nó raiz que aponta direto para folha esquerda.
    if items.len() <= TLAS_LEAF_MAX {
        let bounds = items.iter().fold(items[0].0, |acc, x| acc.union(&x.0));
        for &(.., inst) in items {
            ordered_instances.push(inst);
        }
        for i in 0..items.len() {
            order.push(i as u32);
        }
        nodes.push(GpuNode {
            left_min: bounds.min,
            left_child: 0,
            left_max: bounds.max,
            left_count: items.len() as u32,
            right_min: [0.0; 3],
            right_child: 0,
            right_max: [0.0; 3],
            right_count: 0,
        });
        return (nodes, ordered_instances, order);
    }

    fn build_rec(
        items: &[(Aabb, TlasInstanceGpu)],
        indices: &mut [usize],
        nodes: &mut Vec<GpuNode>,
        ordered: &mut Vec<TlasInstanceGpu>,
        order: &mut Vec<u32>,
    ) -> (u32, u32, Aabb) {
        let bounds = indices.iter().fold(items[indices[0]].0, |acc, &idx| acc.union(&items[idx].0));
        if indices.len() <= TLAS_LEAF_MAX {
            let start = ordered.len() as u32;
            for &idx in indices.iter() {
                ordered.push(items[idx].1);
                order.push(idx as u32);
            }
            return (start, indices.len() as u32, bounds);
        }
        let ext = [bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]];
        let axis = if ext[0] >= ext[1] && ext[0] >= ext[2] {
            0
        } else if ext[1] >= ext[2] {
            1
        } else {
            2
        };
        indices.sort_by(|&a, &b| {
            let ca = items[a].0.min[axis] + items[a].0.max[axis];
            let cb = items[b].0.min[axis] + items[b].0.max[axis];
            ca.total_cmp(&cb)
        });
        let mid = indices.len() / 2;
        let node_idx = nodes.len() as u32;
        nodes.push(GpuNode {
            left_min: [0.0; 3],
            left_child: 0,
            left_max: [0.0; 3],
            left_count: 0,
            right_min: [0.0; 3],
            right_child: 0,
            right_max: [0.0; 3],
            right_count: 0,
        });
        let (left_part, right_part) = indices.split_at_mut(mid);
        let (lc, lcnt, lb) = build_rec(items, left_part, nodes, ordered, order);
        let (rc, rcnt, rb) = build_rec(items, right_part, nodes, ordered, order);
        nodes[node_idx as usize] = GpuNode {
            left_min: lb.min,
            left_child: lc,
            left_max: lb.max,
            left_count: lcnt,
            right_min: rb.min,
            right_child: rc,
            right_max: rb.max,
            right_count: rcnt,
        };
        (node_idx, 0, bounds)
    }

    build_rec(items, &mut indices, &mut nodes, &mut ordered_instances, &mut order);
    (nodes, ordered_instances, order)
}

fn transform_aabb(local: Aabb, m: &Mat4) -> Aabb {
    let mut lo = [f32::INFINITY; 3];
    let mut hi = [f32::NEG_INFINITY; 3];
    for x in [local.min[0], local.max[0]] {
        for y in [local.min[1], local.max[1]] {
            for z in [local.min[2], local.max[2]] {
                let p = m.transform_point(Vec3::new(x, y, z));
                lo[0] = lo[0].min(p.x);
                lo[1] = lo[1].min(p.y);
                lo[2] = lo[2].min(p.z);
                hi[0] = hi[0].max(p.x);
                hi[1] = hi[1].max(p.y);
                hi[2] = hi[2].max(p.z);
            }
        }
    }
    Aabb { min: lo, max: hi }
}

fn cols(m: &Mat4) -> [[f32; 4]; 4] {
    let a = m.0;
    [
        [a[0], a[1], a[2], a[3]],
        [a[4], a[5], a[6], a[7]],
        [a[8], a[9], a[10], a[11]],
        [a[12], a[13], a[14], a[15]],
    ]
}

fn face_normal(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> [f32; 4] {
    let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    if len > 1e-12 {
        [n[0] / len, n[1] / len, n[2] / len, 0.0]
    } else {
        [0.0, 0.0, 1.0, 0.0]
    }
}

fn compute_tlas_key(params: &TlasParamsGpu, instances: &[TlasInstanceGpu], static_uvs: &[TriAlphaUv]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for w in [
        params.instance_count,
        params.tlas_node_count,
        params.static_alpha_offset,
        params.static_alpha_count,
    ] {
        for b in w.to_le_bytes() {
            hash = (hash ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    for inst in instances {
        for b in bytemuck::bytes_of(inst) {
            hash = (hash ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    for uv in static_uvs.iter().take(64) {
        for b in bytemuck::bytes_of(uv) {
            hash = (hash ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    hash
}

/// Travessia CPU de referência do TLAS + BLAS (para testes unitários determinísticos).
#[must_use]
pub fn tlas_intersect_cpu(data: &TlasCpuData, origin: [f32; 3], dir: [f32; 3], t_min: f32, t_max: f32) -> Option<(u32, f32)> {
    if data.params.instance_count == 0 || data.params.tlas_node_count == 0 || data.veg_nodes.is_empty() {
        return None;
    }
    let mut best_t = t_max;
    let mut best_inst = None;
    let mut stack = vec![0_u32];
    let inv_dir = [
        1.0 / if dir[0].abs() < 1e-5 { 1e-5_f32.copysign(dir[0]) } else { dir[0] },
        1.0 / if dir[1].abs() < 1e-5 { 1e-5_f32.copysign(dir[1]) } else { dir[1] },
        1.0 / if dir[2].abs() < 1e-5 { 1e-5_f32.copysign(dir[2]) } else { dir[2] },
    ];
    while let Some(entry) = stack.pop() {
        let count = entry >> 29;
        let index = (entry & 0x1fff_ffff) as usize;
        if count > 0 {
            for i in 0..count as usize {
                let inst = &data.tlas_instances[index + i];
                let inv = Mat4([
                    inst.inv_model[0][0],
                    inst.inv_model[0][1],
                    inst.inv_model[0][2],
                    inst.inv_model[0][3],
                    inst.inv_model[1][0],
                    inst.inv_model[1][1],
                    inst.inv_model[1][2],
                    inst.inv_model[1][3],
                    inst.inv_model[2][0],
                    inst.inv_model[2][1],
                    inst.inv_model[2][2],
                    inst.inv_model[2][3],
                    inst.inv_model[3][0],
                    inst.inv_model[3][1],
                    inst.inv_model[3][2],
                    inst.inv_model[3][3],
                ]);
                let lo = inv.transform_point(Vec3::new(origin[0], origin[1], origin[2]));
                let ld = inv.transform_vector(Vec3::new(dir[0], dir[1], dir[2]));
                if let Some(t_hit) = blas_intersect_cpu(
                    &data.veg_nodes,
                    &data.blas_tris,
                    inst.offsets[0],
                    inst.offsets[1],
                    [lo.x, lo.y, lo.z],
                    [ld.x, ld.y, ld.z],
                    t_min,
                    best_t,
                ) {
                    best_t = t_hit;
                    best_inst = Some((index + i) as u32);
                }
            }
            continue;
        }
        let node = &data.veg_nodes[index];
        let nl = slab_cpu(node.left_min, node.left_max, origin, inv_dir, best_t);
        let nr = if node.right_count != 0 || node.right_child != 0 {
            slab_cpu(node.right_min, node.right_max, origin, inv_dir, best_t)
        } else {
            -1.0
        };
        if nl >= 0.0 {
            stack.push((node.left_count << 29) | node.left_child);
        }
        if nr >= 0.0 {
            stack.push((node.right_count << 29) | node.right_child);
        }
    }
    best_inst.map(|i| (i, best_t))
}

#[allow(clippy::too_many_arguments)]
fn blas_intersect_cpu(nodes: &[GpuNode], tris: &[GpuTri], node_off: u32, tri_off: u32, origin: [f32; 3], dir: [f32; 3], t_min: f32, t_max: f32) -> Option<f32> {
    let mut best_t = t_max;
    let mut hit = false;
    let mut stack = vec![0_u32];
    let inv_dir = [
        1.0 / if dir[0].abs() < 1e-5 { 1e-5_f32.copysign(dir[0]) } else { dir[0] },
        1.0 / if dir[1].abs() < 1e-5 { 1e-5_f32.copysign(dir[1]) } else { dir[1] },
        1.0 / if dir[2].abs() < 1e-5 { 1e-5_f32.copysign(dir[2]) } else { dir[2] },
    ];
    while let Some(entry) = stack.pop() {
        let count = entry >> 29;
        let idx = (entry & 0x1fff_ffff) as usize;
        if count > 0 {
            for i in 0..count as usize {
                let tri = &tris[tri_off as usize + idx + i];
                if let Some(t) = tri_hit_cpu(tri, origin, dir, t_min, best_t) {
                    best_t = t;
                    hit = true;
                }
            }
            continue;
        }
        let node = &nodes[node_off as usize + idx];
        if slab_cpu(node.left_min, node.left_max, origin, inv_dir, best_t) >= 0.0 {
            stack.push((node.left_count << 29) | node.left_child);
        }
        if (node.right_count != 0 || node.right_child != 0) && slab_cpu(node.right_min, node.right_max, origin, inv_dir, best_t) >= 0.0 {
            stack.push((node.right_count << 29) | node.right_child);
        }
    }
    hit.then_some(best_t)
}

fn slab_cpu(bmin: [f32; 3], bmax: [f32; 3], o: [f32; 3], inv: [f32; 3], limit: f32) -> f32 {
    let mut t_near = 0.0_f32;
    let mut t_far = limit;
    for a in 0..3 {
        let t1 = (bmin[a] - o[a]) * inv[a];
        let t2 = (bmax[a] - o[a]) * inv[a];
        t_near = t_near.max(t1.min(t2));
        t_far = t_far.min(t1.max(t2));
    }
    if t_near > t_far {
        -1.0
    } else {
        t_near
    }
}

fn tri_hit_cpu(tri: &GpuTri, o: [f32; 3], d: [f32; 3], t_min: f32, limit: f32) -> Option<f32> {
    let cross = |a: [f32; 3], b: [f32; 3]| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let dot = |a: [f32; 3], b: [f32; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let pvec = cross(d, tri.e2);
    let det = dot(tri.e1, pvec);
    if det.abs() <= 1e-9 {
        return None;
    }
    let inv_det = 1.0 / det;
    let tvec = [o[0] - tri.v0[0], o[1] - tri.v0[1], o[2] - tri.v0[2]];
    let u = dot(tvec, pvec) * inv_det;
    if !(-1e-5..=1.0 + 1e-5).contains(&u) {
        return None;
    }
    let qvec = cross(tvec, tri.e1);
    let v = dot(d, qvec) * inv_det;
    if v < -1e-5 || u + v > 1.0 + 1e-5 {
        return None;
    }
    let t = dot(tri.e2, qvec) * inv_det;
    (t > t_min && t <= limit).then_some(t)
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{SceneEntity, SceneHash, SceneMesh, SceneSnapshot, Topology};
    use render_core::{mesh_hash, MeshParts};

    fn planta_triangulo(id: &str, x: f32, lado: f32, material: &str) -> SceneEntity {
        let pos = vec![0.0, 0.0, 0.0, lado, 0.0, 0.0, 0.0, lado, 0.0];
        let idx = vec![0, 1, 2];
        let uvs = vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0];
        let hash = mesh_hash(&MeshParts {
            vertex_count: 3,
            index_count: 3,
            positions: &pos,
            normals: &[],
            uvs: &uvs,
            indices: &idx,
            groups: &[],
        });
        let mut e = SceneEntity::new(id, "vegetation");
        e.transform = Mat4::from_cols_array([1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, x, 0.0, 0.0, 1.0]);
        e.material_ids = vec![material.to_owned()];
        e.mesh = Some(SceneMesh {
            hash,
            vertex_count: 3,
            index_count: 3,
            topology: Topology::Triangles,
            positions: pos,
            uvs,
            indices: idx,
            groups: vec![render_core::scene::MeshGroup {
                start: 0,
                count: 3,
                material_id: Some(material.to_owned()),
            }],
            ..SceneMesh::default()
        });
        e
    }

    fn assert_igual_sem_cache(scene: &SceneSnapshot, images: &HashMap<String, Arc<CpuImage>>, cache: &mut TlasBlasCache) -> TlasCpuData {
        let com = build_tlas_cpu_cached(scene, images, cache);
        let sem = build_tlas_cpu(scene, images);
        assert_eq!(com.key, sem.key);
        assert_eq!(com.params, sem.params);
        assert_eq!(bytemuck::cast_slice::<_, u8>(&com.veg_nodes), bytemuck::cast_slice::<_, u8>(&sem.veg_nodes));
        assert_eq!(bytemuck::cast_slice::<_, u8>(&com.blas_tris), bytemuck::cast_slice::<_, u8>(&sem.blas_tris));
        assert_eq!(
            bytemuck::cast_slice::<_, u8>(&com.blas_surfaces),
            bytemuck::cast_slice::<_, u8>(&sem.blas_surfaces)
        );
        assert_eq!(bytemuck::cast_slice::<_, u8>(&com.alpha_uvs), bytemuck::cast_slice::<_, u8>(&sem.alpha_uvs));
        assert_eq!(com.atlas_layers, sem.atlas_layers);
        com
    }

    #[test]
    fn cache_de_blas_reaproveita_em_edicao_de_planta_e_refaz_quando_o_conteudo_muda() {
        let mut snap: SceneSnapshot = serde_json::from_value(serde_json::json!({
            "contract": "render-scene/1.3",
            "projectId": "p", "projectName": "p", "revision": 1,
            "units": { "length": "m", "angle": "rad" },
            "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
            "sceneHash": { "algo": "sha256", "value": "0".repeat(64) },
            "camera": { "projection": "perspective", "position": { "x": 0, "y": -5, "z": 2 }, "target": { "x": 0, "y": 0, "z": 1 },
                        "up": { "x": 0, "y": 0, "z": 1 }, "fovY": 0.8, "near": 0.1, "far": 100 },
            "entities": [], "lights": [],
            "materials": [{ "id": "folha", "color": "#336633", "gloss": 0.2, "alphaMode": "mask",
                            "textures": [{ "slot": "color", "textureId": "t" }] }],
            "terrain": { "entityId": null, "planeFallback": { "color": "#9d9c96", "roughness": 0.95 } }
        }))
        .expect("cena");
        let imagem = |alfa: u8| {
            Arc::new(CpuImage {
                width: 1,
                height: 1,
                rgba: vec![255, 255, 255, alfa],
            })
        };
        let mut images = HashMap::from([("t".to_owned(), imagem(255))]);
        snap.entities = vec![planta_triangulo("v1", 0.0, 1.0, "folha")];
        let mut cache = TlasBlasCache::default();
        assert_igual_sem_cache(&snap, &images, &mut cache);
        assert_eq!(cache.built_count(), 1);

        let chave_blas = build_tlas_cpu_cached(&snap, &images, &mut cache).blas_key;

        // Mover e inserir da mesma espécie: nenhum BLAS novo.
        snap.entities[0].transform.0[12] = 3.0;
        snap.entities.push(planta_triangulo("v2", 8.0, 1.0, "folha"));
        assert_eq!(
            assert_igual_sem_cache(&snap, &images, &mut cache).blas_key,
            chave_blas,
            "buffers reaproveitáveis"
        );
        assert_eq!(cache.built_count(), 1);

        // Primeira planta de uma espécie nova: só ela é montada.
        snap.entities.push(planta_triangulo("v3", 16.0, 2.0, "folha"));
        assert_igual_sem_cache(&snap, &images, &mut cache);
        assert_eq!(cache.built_count(), 2);

        // Trocar material refaz os BLASes que o usam.
        let antes = assert_igual_sem_cache(&snap, &images, &mut cache).blas_key;
        snap.materials[0].color = "#ff0000".to_owned();
        assert_ne!(assert_igual_sem_cache(&snap, &images, &mut cache).blas_key, antes);
        assert_eq!(cache.built_count(), 4);

        // Trocar a textura (mesmo id) refaz a camada de recorte, sem remontar geometria.
        images.insert("t".to_owned(), imagem(10));
        let dados = assert_igual_sem_cache(&snap, &images, &mut cache);
        assert_eq!(cache.built_count(), 4);
        assert_eq!(dados.atlas_layers[0][3], 10);
    }

    #[test]
    fn tlas_intersect_cpu_acerta_multiplas_instancias_sem_duplicar_blas() {
        let pos = vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0];
        let idx = vec![0, 1, 2];
        let hash = mesh_hash(&MeshParts {
            vertex_count: 3,
            index_count: 3,
            positions: &pos,
            normals: &[],
            uvs: &[],
            indices: &idx,
            groups: &[],
        });
        let mut e1 = SceneEntity::new("v1", "vegetation");
        e1.transform = Mat4::from_cols_array([1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 2.0, 1.0]);
        e1.mesh = Some(SceneMesh {
            hash: hash.clone(),
            vertex_count: 3,
            index_count: 3,
            topology: Topology::Triangles,
            positions: pos,
            indices: idx,
            ..SceneMesh::default()
        });
        let mut e2 = SceneEntity::new("v2", "vegetation");
        e2.transform = Mat4::from_cols_array([1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 10.0, 0.0, 5.0, 1.0]);
        e2.mesh = Some(SceneMesh::shared(hash));

        let snap = SceneSnapshot {
            contract: "render-scene/1.3".to_owned(),
            project_id: "p".to_owned(),
            project_name: "p".to_owned(),
            revision: 1,
            units: Default::default(),
            axes: Default::default(),
            scene_hash: SceneHash::sha256("0".repeat(64)),
            entities: vec![e1, e2],
            materials: vec![],
            textures: vec![],
            lights: vec![],
            camera: Default::default(),
            terrain: Default::default(),
            visibility: Default::default(),
            overrides: Default::default(),
        };
        let tlas = build_tlas_cpu(&snap, &HashMap::new());
        assert_eq!(tlas.params.instance_count, 2);
        // 1 BLAS para 2 instâncias (1 triângulo)!
        assert_eq!(tlas.blas_tris.len(), 1);
        let hit1 = tlas_intersect_cpu(&tlas, [0.2, 0.2, 10.0], [0.0, 0.0, -1.0], 0.001, 100.0).expect("hit e1");
        assert!((hit1.1 - 8.0).abs() < 1e-4);
        let hit2 = tlas_intersect_cpu(&tlas, [10.2, 0.2, 10.0], [0.0, 0.0, -1.0], 0.001, 100.0).expect("hit e2");
        assert!((hit2.1 - 5.0).abs() < 1e-4);
    }

    #[test]
    fn tlas_dinamico_cria_poses_compartilhadas_lod_e_fecha_loop() {
        let pos = vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 6.0];
        let idx = vec![0, 1, 2];
        let hash = mesh_hash(&MeshParts {
            vertex_count: 3,
            index_count: 3,
            positions: &pos,
            normals: &[],
            uvs: &[],
            indices: &idx,
            groups: &[],
        });
        let mut e_near = SceneEntity::new("v_near", "vegetation");
        e_near.name = Some("veg|t=ffffff|w=0.10|a=1.00|k=tree".to_owned());
        e_near.transform = Mat4::IDENTITY;
        e_near.mesh = Some(SceneMesh {
            hash: hash.clone(),
            vertex_count: 3,
            index_count: 3,
            topology: Topology::Triangles,
            positions: pos,
            wind_weights: vec![0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 0.2, 0.0, 1.0, 1.0, 1.0, 1.0],
            indices: idx,
            ..SceneMesh::default()
        });
        let mut e_far = SceneEntity::new("v_far", "vegetation");
        e_far.name = Some("veg|t=ffffff|w=0.10|a=1.00|k=tree".to_owned());
        e_far.transform = Mat4::from_cols_array([1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 80.0, 0.0, 0.0, 1.0]);
        e_far.mesh = Some(SceneMesh::shared(hash.clone()));

        let snap = SceneSnapshot {
            contract: "render-scene/1.3".to_owned(),
            project_id: "p".to_owned(),
            project_name: "p".to_owned(),
            revision: 1,
            units: Default::default(),
            axes: Default::default(),
            scene_hash: SceneHash::sha256("1".repeat(64)),
            entities: vec![e_near, e_far],
            materials: vec![],
            textures: vec![],
            lights: vec![],
            camera: Default::default(),
            terrain: Default::default(),
            visibility: Default::default(),
            overrides: Default::default(),
        };
        let (tlas, dyn_opt) = build_tlas_cpu_with_dynamic(&snap, &HashMap::new(), true);
        let mut dyn_state = dyn_opt.expect("deve criar banco de poses");
        assert_eq!(tlas.params.instance_count, 2);
        assert_eq!(dyn_state.pose_count_for_mesh(&hash), TLAS_WIND_POSE_COUNT);
        assert_eq!(dyn_state.total_blas_count(), TLAS_WIND_POSE_COUNT);

        let wind = WindParams {
            enabled: true,
            speed_kmh: 35.0,
            intensity: 1.1,
            dir: [1.0, 0.0],
            follow_sun: false,
            time_sec: Some(0.0),
            gust: 0.6,
            loop_sec: 4.0,
            preview_live: false,
            motion_blur: true,
            animate_capture: false,
        };
        let (_, inst_t0) = evaluate_dynamic_tlas_cpu(&mut dyn_state, &wind, 0.0, wind.dir, [0.0, -8.0, 2.0], 800.0).unwrap();
        let (_, inst_t1) = evaluate_dynamic_tlas_cpu(&mut dyn_state, &wind, 1.1, wind.dir, [0.0, -8.0, 2.0], 800.0).unwrap();
        let (_, inst_tend) = evaluate_dynamic_tlas_cpu(&mut dyn_state, &wind, 4.0, wind.dir, [0.0, -8.0, 2.0], 800.0).unwrap();

        // Encontra a instância próxima e a distante em cada resultado.
        let find_near = |v: &[TlasInstanceGpu]| -> TlasInstanceGpu { *v.iter().find(|i| i.model[3][0].abs() < 1.0).unwrap() };
        let find_far = |v: &[TlasInstanceGpu]| -> TlasInstanceGpu { *v.iter().find(|i| (i.model[3][0] - 80.0).abs() < 1.0).unwrap() };
        // Perto: mudou de t=0 para t=1.1, e voltou exatamente igual em t=4.0.
        let n0 = find_near(&inst_t0);
        let n1 = find_near(&inst_t1);
        let ne = find_near(&inst_tend);
        assert!(n0.model != n1.model || n0.offsets != n1.offsets, "instância próxima deveria se mover");
        assert_eq!(n0.offsets, ne.offsets, "pose do loop deve fechar exatamente");
        for col in 0..4 {
            for row in 0..4 {
                assert!((n0.model[col][row] - ne.model[col][row]).abs() < 1e-5);
            }
        }
        // Longe (>45 m): permaneceu estática com pose 0.
        let f0 = find_far(&inst_t0);
        let f1 = find_far(&inst_t1);
        assert_eq!(f0.model, f1.model);
        assert_eq!(f0.offsets, f1.offsets);
    }
}
