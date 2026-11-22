//! Upload de malha para a GPU, com cache por `mesh.hash` + material efetivo + transform.
//!
//! Redução declarada da F1: o vértice carrega o albedo linear e a rugosidade do **primeiro**
//! material da entidade (grupos múltiplos de uma malha não geram draw calls separadas). Malhas
//! `binary` só sobem quando o estado já remontou os arrays (`CONTRATO-CENA §3.3`); sem arrays,
//! a entidade é pulada e contada — nunca se inventa geometria.
//!
//! O albedo do fio é sRGB (`#rrggbb`, `CONTRATO-CENA §2.4`) e é convertido aqui pela EOTF exata
//! (DV-11); o alvo do GBuffer é `Rgba8UnormSrgb`, então o fragmento escreve o valor linear e o
//! hardware guarda sRGB 8-bit, decodificando na leitura (`fs_direct`/`fs_ambient`).
//!
//! A chave do cache inclui uma **assinatura do material efetivo** (cor, gloss, opacidade,
//! metalness, alpha, double-sided, normal scale, texturas e mapeamento): editar qualquer um
//! desses campos com o mesmo id força upload novo e não reutiliza albedo velho (A1/F1.10).

use std::collections::HashMap;
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use render_core::scene::{MeshGroup, SceneEntity, SceneMaterial, SceneSnapshot};
use render_core::{Mat4, Vec3};

use crate::gpu::GpuContext;
use crate::params::GBUFFER_SPECULAR_DEFAULT;

/// Vértice do GBuffer. 56 bytes, `repr(C)`, sem padding implícito.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct Vertex {
    pub position: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
    pub albedo: [f32; 3],
    pub roughness: f32,
    /// `SceneMaterial.metalness` do material efetivo (0 sem material).
    pub metalness: f32,
    /// Specular dielétrico (`GBUFFER_SPECULAR_DEFAULT`, 0,5).
    pub specular: f32,
}

impl Vertex {
    /// Layout de vértice do pipeline de GBuffer (`shaders/gbuffer.wgsl`).
    #[must_use]
    pub const fn layout() -> wgpu::VertexBufferLayout<'static> {
        const ATTRIBUTES: [wgpu::VertexAttribute; 7] = [
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32x3,
                offset: 0,
                shader_location: 0,
            },
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32x3,
                offset: 12,
                shader_location: 1,
            },
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32x2,
                offset: 24,
                shader_location: 2,
            },
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32x3,
                offset: 32,
                shader_location: 3,
            },
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32,
                offset: 44,
                shader_location: 4,
            },
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32,
                offset: 48,
                shader_location: 5,
            },
            wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32,
                offset: 52,
                shader_location: 6,
            },
        ];
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Vertex>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &ATTRIBUTES,
        }
    }
}

/// Malha residente na GPU.
pub struct GpuMesh {
    pub vertex_buffer: wgpu::Buffer,
    pub index_buffer: wgpu::Buffer,
    pub index_count: u32,
    /// AABB local (`min xyz`, `max xyz`).
    pub bounds: [f32; 6],
    pub bytes: u64,
}

/// Entidade pronta para o culling/draw.
#[derive(Clone)]
pub struct UploadedEntity {
    pub id: String,
    pub mesh: Arc<GpuMesh>,
    pub bounds_world: [f32; 6],
}

/// Resultado do upload de uma cena.
pub struct SceneUpload {
    pub entities: Vec<UploadedEntity>,
    /// Entidades visíveis sem arrays inline (binárias não remontadas nesta chamada).
    pub skipped_binary: usize,
    /// Entidades visíveis sem malha.
    pub skipped_meshless: usize,
    pub upload_bytes: u64,
}

/// Cache de malhas por `hash + material`.
#[derive(Default)]
pub struct MeshUploader {
    cache: HashMap<String, Arc<GpuMesh>>,
    bytes: u64,
}

impl MeshUploader {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Bytes de vértice/índice residentes.
    #[must_use]
    pub fn resident_bytes(&self) -> u64 {
        self.bytes
    }

    /// Número de malhas residentes.
    #[must_use]
    pub fn len(&self) -> usize {
        self.cache.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.cache.is_empty()
    }

    /// Sobe as malhas visíveis da cena e devolve as entidades com AABB de mundo.
    pub fn upload_scene(&mut self, gpu: &mut GpuContext, scene: &SceneSnapshot) -> SceneUpload {
        self.upload_scene_with(gpu, scene, &[], &[])
    }

    /// Como [`Self::upload_scene`], mais entidades e materiais **extras** que não pertencem à cena
    /// (o chão sintético da F2.8). Não são copiados para a cena: o chamador os mantém.
    pub fn upload_scene_with(
        &mut self,
        gpu: &mut GpuContext,
        scene: &SceneSnapshot,
        extra_entities: &[SceneEntity],
        extra_materials: &[SceneMaterial],
    ) -> SceneUpload {
        let mut entities = Vec::new();
        let mut skipped_binary = 0;
        let mut skipped_meshless = 0;
        let mut upload_bytes = 0;

        for entity in scene.entities.iter().chain(extra_entities) {
            if !entity.visible {
                continue;
            }
            let Some(mesh) = entity.mesh.as_ref() else {
                skipped_meshless += 1;
                continue;
            };
            if mesh.positions.is_empty() || mesh.indices.is_empty() {
                skipped_binary += 1;
                continue;
            }
            let material = effective_material(scene, extra_materials, entity);
            let (albedo, roughness, metalness) = material.map_or(([0.6, 0.6, 0.6], 1.0, 0.0), |material| {
                (
                    srgb_hex_to_linear(&material.color),
                    (1.0 - material.gloss).clamp(0.0, 1.0),
                    material.metalness.clamp(0.0, 1.0),
                )
            });
            let key = format!("{}:{:016x}:{:?}", mesh.hash, material_signature(material), entity.transform.0);
            let gpu_mesh = if let Some(cached) = self.cache.get(&key) {
                Arc::clone(cached)
            } else {
                let (created, bytes) = upload_mesh(gpu, mesh, entity.transform, albedo, roughness, metalness);
                let created = Arc::new(created);
                self.cache.insert(key, Arc::clone(&created));
                self.bytes += bytes;
                upload_bytes += bytes;
                created
            };
            entities.push(UploadedEntity {
                id: entity.id.clone(),
                mesh: Arc::clone(&gpu_mesh),
                bounds_world: gpu_mesh.bounds,
            });
        }

        SceneUpload {
            entities,
            skipped_binary,
            skipped_meshless,
            upload_bytes,
        }
    }
}

fn upload_mesh(gpu: &GpuContext, mesh: &render_core::scene::SceneMesh, model: Mat4, albedo: [f32; 3], roughness: f32, metalness: f32) -> (GpuMesh, u64) {
    let vertex_count = mesh.positions.len() / 3;
    let mut vertices = Vec::with_capacity(vertex_count);
    for index in 0..vertex_count {
        let local = [mesh.positions[index * 3], mesh.positions[index * 3 + 1], mesh.positions[index * 3 + 2]];
        let local_normal = if mesh.normals.len() >= (index + 1) * 3 {
            [mesh.normals[index * 3], mesh.normals[index * 3 + 1], mesh.normals[index * 3 + 2]]
        } else {
            [0.0, 0.0, 1.0]
        };
        let uv = if mesh.uvs.len() >= (index + 1) * 2 {
            [mesh.uvs[index * 2], mesh.uvs[index * 2 + 1]]
        } else {
            [0.0, 0.0]
        };
        // Bake em mundo: posição afim e normal por `transform_vector` normalizado. Escala
        // não-uniforme não é corrigida na F1 (declarado); o contrato usa transform rígido.
        let world = model.transform_point(Vec3::new(local[0], local[1], local[2]));
        let world_normal = model
            .transform_vector(Vec3::new(local_normal[0], local_normal[1], local_normal[2]))
            .try_normalized()
            .unwrap_or(Vec3::new(0.0, 0.0, 1.0));
        vertices.push(Vertex {
            position: [world.x, world.y, world.z],
            normal: [world_normal.x, world_normal.y, world_normal.z],
            uv,
            albedo,
            roughness,
            metalness,
            specular: GBUFFER_SPECULAR_DEFAULT,
        });
    }

    let vertex_bytes = bytemuck::cast_slice(&vertices);
    let index_bytes = bytemuck::cast_slice(&mesh.indices);
    let vertex_buffer = create_buffer(gpu, "hestia.vertices", vertex_bytes, wgpu::BufferUsages::VERTEX);
    let index_buffer = create_buffer(gpu, "hestia.indices", index_bytes, wgpu::BufferUsages::INDEX);
    let bytes = (vertex_bytes.len() + index_bytes.len()) as u64;

    let bounds = {
        let points: Vec<Vec3> = vertices.iter().map(|v| Vec3::new(v.position[0], v.position[1], v.position[2])).collect();
        Mat4::bounds_of_points(&points).unwrap_or([0.0; 6])
    };

    (
        GpuMesh {
            vertex_buffer,
            index_buffer,
            index_count: mesh.indices.len() as u32,
            bounds,
            bytes,
        },
        bytes,
    )
}

fn create_buffer(gpu: &GpuContext, label: &str, bytes: &[u8], usage: wgpu::BufferUsages) -> wgpu::Buffer {
    // `wgpu` exige tamanho > 0; malha vazia já foi recusada antes daqui.
    let size = bytes.len().max(4) as wgpu::BufferAddress;
    let buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some(label),
        size,
        usage: usage | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    gpu.queue.write_buffer(&buffer, 0, bytes);
    buffer
}

/// Material efetivo da entidade: primeiro `materialId` válido, senão o primeiro grupo, senão
/// `None` (o chamador usa o fallback neutro).
fn effective_material<'a>(scene: &'a SceneSnapshot, extra: &'a [SceneMaterial], entity: &SceneEntity) -> Option<&'a SceneMaterial> {
    let by_id = entity.material_ids.first().and_then(|id| material_by_id(scene, extra, id));
    let group_id = entity.mesh.as_ref().and_then(first_group_material);
    by_id.or_else(|| group_id.and_then(|id| material_by_id(scene, extra, id)))
}

fn first_group_material(mesh: &render_core::scene::SceneMesh) -> Option<&str> {
    let group: Option<&MeshGroup> = mesh.groups.first();
    group.and_then(|group| group.material_id.as_deref())
}

fn material_by_id<'a>(scene: &'a SceneSnapshot, extra: &'a [SceneMaterial], id: &str) -> Option<&'a SceneMaterial> {
    scene.materials.iter().chain(extra).find(|material| material.id == id)
}

/// Assinatura estável do material efetivo para a chave do cache (A1).
///
/// Inclui **todos** os campos que o upload assa na malha ou que mudariam o resultado visual:
/// cor, gloss (→ roughness), opacidade, metalness, alpha, `double_sided`, normal scale, texturas
/// e mapeamento. `None` é o material neutro de fallback.
fn material_signature(material: Option<&SceneMaterial>) -> u64 {
    use std::hash::{Hash, Hasher};

    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    match material {
        None => 0_u8.hash(&mut hasher),
        Some(material) => {
            1_u8.hash(&mut hasher);
            material.id.hash(&mut hasher);
            material.color.hash(&mut hasher);
            for value in [
                material.gloss,
                material.opacity,
                material.metalness,
                material.normal_scale,
                material.texture_mapping.scale_meters,
                material.texture_mapping.rotation_deg,
                material.texture_mapping.offset_meters[0],
                material.texture_mapping.offset_meters[1],
            ] {
                value.to_bits().hash(&mut hasher);
            }
            material.alpha_mode.as_str().hash(&mut hasher);
            material.double_sided.hash(&mut hasher);
            material.texture_mapping.repeat.hash(&mut hasher);
            for texture in &material.textures {
                texture.slot.as_str().hash(&mut hasher);
                texture.texture_id.hash(&mut hasher);
            }
            material.emissive.hash(&mut hasher);
            material.emissive_strength.map(f32::to_bits).hash(&mut hasher);
        }
    }
    hasher.finish()
}

/// `#rrggbb` sRGB → RGB linear pela EOTF exata (DV-11), sem tabela e sem fatiar `str` por
/// índice (B8: bytes multibyte nunca caem em fronteira UTF-8).
#[must_use]
pub fn srgb_hex_to_linear(hex: &str) -> [f32; 3] {
    let bytes = hex.as_bytes();
    if bytes.len() != 7 || bytes[0] != b'#' {
        return [0.6, 0.6, 0.6];
    }
    let channel = |offset: usize| -> f32 {
        // Nibble inválido mantém o fallback histórico (0x99/255), agora sem risco de panic.
        let high = char::from(bytes[offset]).to_digit(16).unwrap_or(9);
        let low = char::from(bytes[offset + 1]).to_digit(16).unwrap_or(9);
        srgb_to_linear((high * 16 + low) as f32 / 255.0)
    };
    [channel(1), channel(3), channel(5)]
}

/// EOTF sRGB: `c <= 0,04045 → c/12,92`, senão `((c+0,055)/1,055)^2,4`.
#[must_use]
pub fn srgb_to_linear(value: f32) -> f32 {
    if value <= 0.040_45 {
        value / 12.92
    } else {
        ((value + 0.055) / 1.055).powf(2.4)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vertice_do_gbuffer_v2_tem_56_bytes_e_atributos_contiguos() {
        // 3+3+2+3 floats = 11 × 4 = 44; roughness @44, metalness @48, specular @52 ⇒ 56.
        assert_eq!(std::mem::size_of::<Vertex>(), 56);
        let layout = Vertex::layout();
        assert_eq!(layout.array_stride, 56);
        let offsets: Vec<u64> = layout.attributes.iter().map(|attribute| attribute.offset).collect();
        assert_eq!(offsets, vec![0, 12, 24, 32, 44, 48, 52]);
    }

    #[test]
    fn srgb_do_contrato_decodifica_para_linear() {
        // CONTRATO-CENA §2.4 / REF-praca-v1: 0,25 linear = #898989 e 0,5 linear = #BCBCBC.
        let quarter = srgb_hex_to_linear("#898989");
        assert!((quarter[0] - 0.25).abs() < 0.005, "0,25 linear = {quarter:?}");
        let half = srgb_hex_to_linear("#BCBCBC");
        assert!((half[1] - 0.5).abs() < 0.005, "0,5 linear = {half:?}");
        assert!((srgb_to_linear(0.0)).abs() < 1e-9);
        assert!((srgb_to_linear(1.0) - 1.0).abs() < 1e-6);
    }

    #[test]
    fn hex_invalido_ou_multibyte_nao_entra_em_panic() {
        // B8: `&hex[1..3]` panicaria em fronteira UTF-8; o parse por bytes nunca fatia `str`.
        // `#éaéa` tem 7 bytes com multibyte em offsets alternados.
        let parsed = srgb_hex_to_linear("#éaéa");
        assert!(parsed.iter().all(|value| value.is_finite() && (0.0..=1.0).contains(value)), "{parsed:?}");
        assert_eq!(srgb_hex_to_linear("#é"), [0.6, 0.6, 0.6]);
        assert_eq!(srgb_hex_to_linear("sem hash"), [0.6, 0.6, 0.6]);
        // ASCII inválido mantém o fallback neutro, sem panic.
        assert_eq!(srgb_hex_to_linear("#zzzzzz"), srgb_hex_to_linear("#999999"));
    }

    #[test]
    fn assinatura_do_material_inclui_cor_gloss_e_texturas() {
        use render_core::scene::{MaterialTexture, TextureSlot};

        let mut material = SceneMaterial::renderer_default();
        material.id = "m_teste".to_owned();
        material.color = "#BCBCBC".to_owned();
        let base = material_signature(Some(&material));

        let mut recolor = material.clone();
        recolor.color = "#898989".to_owned();
        assert_ne!(base, material_signature(Some(&recolor)), "mudar a cor deve mudar a chave");

        let mut gloss = material.clone();
        gloss.gloss = 0.9;
        assert_ne!(base, material_signature(Some(&gloss)), "mudar o gloss deve mudar a chave");

        let mut opacity = material.clone();
        opacity.opacity = 0.5;
        assert_ne!(base, material_signature(Some(&opacity)), "mudar a opacidade deve mudar a chave");

        let mut textured = material.clone();
        textured.textures.push(MaterialTexture {
            slot: TextureSlot::Color,
            texture_id: "tex_albedo".to_owned(),
        });
        assert_ne!(base, material_signature(Some(&textured)), "trocar textura deve mudar a chave");

        // Sem mudança de campo, a assinatura é estável (cache continua valendo).
        assert_eq!(base, material_signature(Some(&material.clone())));
        assert_ne!(base, material_signature(None));
    }
}
