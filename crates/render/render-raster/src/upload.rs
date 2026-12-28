//! Upload de malha para a GPU. A malha é cacheada por `mesh.hash` + transform; o **material** não
//! entra no vértice (F2.2, `DV-56`): cada grupo de índices vira um [`MaterialDraw`] com o índice do
//! material numa tabela por cena ([`SceneUpload::materials`]), montada a cada upload. Trocar a cor
//! de um material só muda essa tabela, não a malha.
//!
//! Malhas `binary` só sobem quando o estado já remontou os arrays (`CONTRATO-CENA §3.3`); sem arrays,
//! a entidade é pulada e contada — nunca se inventa geometria.
//!
//! As texturas entram por [`MeshUploader::register_image`] (bytes já decodificados); um slot cuja
//! textura não foi registrada cai para o fator do material, como no preview (`CONTRATO-CENA §3.5`).
//! Cor e emissivo sRGB são amostrados como `Rgba8UnormSrgb`; normal, roughness, metalness e AO, como
//! dado linear (`material.rs`). Texturas lineares do mesmo id (ORM) sobem uma única vez (W20d).
//!
//! A chave do cache de tabela de materiais inclui a **assinatura do material efetivo** (cor, gloss,
//! opacidade, metalness, alpha, double-sided, normal scale, texturas e mapeamento): editar qualquer
//! um desses campos com o mesmo id muda a entrada e nunca reutiliza um valor velho (A1/F1.10).

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use render_core::scene::{AlphaMode, MeshGroup, SceneEntity, SceneMaterial, SceneSnapshot, TextureSlot, UvSource};
use render_core::{Mat4, Vec3};

use crate::gpu::GpuContext;
use crate::material::{
    create_gpu_texture, create_gpu_texture_compressed, is_transparent_material, ByteLru, GpuTexture, MaterialEntry, MaterialGpu, MaterialUploadConfig,
};
use crate::params::{TEXTURE_CPU_BUDGET_BYTES, TEXTURE_GPU_BUDGET_BYTES};
use crate::rt::{MediaTextura, MediasTexturas};
#[cfg(not(target_arch = "wasm32"))]
use crate::texture_bc::compress_mip_chain;
use crate::texture_bc::{bc_compress_enabled, is_bc_compatible_size};
use crate::texture_cpu::{decode_png_rgba8, downscale_to_max_side, mip_chain_owned, CpuImage, MipKind, TextureCache, TextureError};
use crate::texture_disk_cache::{texture_cache_key, CachedMipChain, CachedTexFormat, TextureDiskCache};

/// Vértice do GBuffer: posição, normal e UV, 32 bytes, `repr(C)`, sem padding.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct Vertex {
    pub position: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
}

/// Um draw de um grupo de índices com o seu material.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MaterialDraw {
    pub first_index: u32,
    pub index_count: u32,
    /// Índice em [`SceneUpload::materials`] (vai no `first_instance` do draw).
    pub material: u32,
}

impl Vertex {
    /// Layout de vértice do pipeline de GBuffer (`shaders/gbuffer.wgsl`).
    #[must_use]
    pub const fn layout() -> wgpu::VertexBufferLayout<'static> {
        const ATTRIBUTES: [wgpu::VertexAttribute; 3] = [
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

/// Entidade pronta para o culling/draw. `draws` cobre os índices por grupo, cada um com o seu material.
#[derive(Clone)]
pub struct UploadedEntity {
    pub id: String,
    pub mesh: Arc<GpuMesh>,
    pub bounds_world: [f32; 6],
    pub draws: Vec<MaterialDraw>,
}

/// Resultado do upload de uma cena.
pub struct SceneUpload {
    pub entities: Vec<UploadedEntity>,
    /// Entidades visíveis sem arrays inline (binárias não remontadas nesta chamada).
    pub skipped_binary: usize,
    /// Entidades visíveis sem malha.
    pub skipped_meshless: usize,
    /// Entidades reutilizadas diretamente do cache da GPU (evitou vértices/buffers duplicados).
    pub cache_hits: usize,
    /// Malhas efetivamente enviadas à GPU nesta chamada.
    pub uploaded_meshes: usize,
    /// Grupos de material `uvSource = mesh` desenhados em malha sem `uvs`: caíram no fator de cor (W9).
    pub uv_fallback_groups: usize,
    pub upload_bytes: u64,
    /// Tabela de materiais da cena. O índice 0 é o neutro de fallback (entidade sem material).
    pub materials: Vec<MaterialEntry>,
    /// Id de cena de cada entrada de `materials` (mesmo índice; vazio no neutro e em grupos sem material).
    pub material_ids: Vec<String>,
}

/// Uma cadeia de mips que um material pede: tratamento dos mips, teto de lado e chave de cache.
struct ChainRequest {
    kind: MipKind,
    max_side: u32,
    key: String,
    disk_key: Option<String>,
    bc_format: CachedTexFormat,
    bc_disk_key: Option<String>,
}

#[cfg(not(target_arch = "wasm32"))]
struct BcCompressJob {
    cache: TextureDiskCache,
    disk_key: String,
    format: CachedTexFormat,
    chain: Arc<Vec<CpuImage>>,
}

struct CachedMesh {
    gpu: Arc<GpuMesh>,
    has_uvs: bool,
}

/// Chave determinística de cache de malha na GPU (`mesh.hash` + matriz em mundo).
#[must_use]
pub fn mesh_cache_key(hash: &str, transform: &[f32; 16]) -> String {
    format!("{hash}:{transform:?}")
}

/// Cache de malhas por `hash + transform`, texturas decodificadas e texturas da GPU com LRU.
pub struct MeshUploader {
    cache: HashMap<String, CachedMesh>,
    bytes: u64,
    /// Bytes decodificados das texturas registradas (fonte; não é evictada).
    images: HashMap<String, Arc<CpuImage>>,
    /// Chave de conteúdo (BLAKE3 + convenção de normal) para cache em disco das cadeias.
    image_content_keys: HashMap<String, String>,
    /// Cache em disco opcional de cadeias de mips prontas para a GPU.
    disk_cache: Option<TextureDiskCache>,
    /// Contador de registros: identifica a versão dos pixels de cada `id` para caches de materiais.
    image_revisions: HashMap<String, u64>,
    next_image_revision: u64,
    /// Médias dos pixels registrados: o material visto por um raio (reflexo, vidro, luz indireta).
    image_means: MediasTexturas,
    /// Cadeias de mips por `id#slot` (LRU por bytes, `TEXTURE_CPU_BUDGET_BYTES`).
    chains: TextureCache,
    /// Texturas da GPU por `id#slot` (LRU por bytes, `TEXTURE_GPU_BUDGET_BYTES`).
    gpu_textures: ByteLru<Arc<GpuTexture>>,
    /// Cadeias montadas em paralelo por [`Self::prepare_chains`] para o upload em curso. Ficam fora do
    /// LRU: o conjunto de uma cena grande passa do orçamento dele e se expulsaria antes de ser usado.
    prepared: HashMap<String, Arc<Vec<CpuImage>>>,
    /// Cadeias comprimidas (BC7/BC5) lidas do cache em disco para o upload em curso.
    prepared_bc: HashMap<String, CachedMipChain>,
    /// Chaves BC já enfileiradas para compressão em segundo plano nesta sessão.
    #[cfg(not(target_arch = "wasm32"))]
    bc_queued: HashSet<String>,
    /// Fila limitada do worker de compressão BC em segundo plano (criada sob demanda).
    #[cfg(not(target_arch = "wasm32"))]
    bc_tx: Option<std::sync::mpsc::SyncSender<BcCompressJob>>,
    /// Último teto de resolução aplicado às texturas; mudar força reupload na nova escala.
    last_texture_max_side: u32,
}

impl Default for MeshUploader {
    fn default() -> Self {
        Self::new()
    }
}

impl MeshUploader {
    #[must_use]
    pub fn new() -> Self {
        Self::with_budgets(TEXTURE_CPU_BUDGET_BYTES, TEXTURE_GPU_BUDGET_BYTES)
    }

    /// Como [`Self::new`], com orçamentos próprios para as cadeias de mips (CPU) e as texturas da GPU.
    /// Os valores de produção vêm de `params.rs`; o teste de evicção usa orçamentos pequenos.
    #[must_use]
    pub fn with_budgets(cpu_bytes: u64, gpu_bytes: u64) -> Self {
        Self {
            cache: HashMap::new(),
            bytes: 0,
            images: HashMap::new(),
            image_content_keys: HashMap::new(),
            disk_cache: TextureDiskCache::default_location(),
            image_revisions: HashMap::new(),
            next_image_revision: 0,
            image_means: MediasTexturas::new(),
            chains: TextureCache::new(cpu_bytes),
            gpu_textures: ByteLru::new(gpu_bytes),
            prepared: HashMap::new(),
            prepared_bc: HashMap::new(),
            #[cfg(not(target_arch = "wasm32"))]
            bc_queued: HashSet::new(),
            #[cfg(not(target_arch = "wasm32"))]
            bc_tx: None,
            last_texture_max_side: u32::MAX,
        }
    }

    /// Bytes de vértice/índice residentes.
    #[must_use]
    pub fn resident_bytes(&self) -> u64 {
        self.bytes
    }

    /// Bytes de textura residentes na GPU (LRU).
    #[must_use]
    pub fn texture_resident_bytes(&self) -> u64 {
        self.gpu_textures.bytes()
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

    /// Bytes de texturas GPU atualmente residentes no LRU do uploader.
    #[must_use]
    pub fn gpu_texture_bytes(&self) -> u64 {
        self.gpu_textures.bytes()
    }

    /// Imagens CPU registradas por `texture_id` (para atlas alpha do TLAS e amostragem do gramado 3D).
    #[must_use]
    pub fn cpu_images(&self) -> &HashMap<String, Arc<CpuImage>> {
        &self.images
    }

    /// Médias por textura registrada (superfícies atingidas por raio).
    #[must_use]
    pub fn image_means(&self) -> &MediasTexturas {
        &self.image_means
    }

    /// Versão dos pixels registrados em `id` (`0` = sem imagem). Muda a cada novo registro.
    #[must_use]
    pub fn image_revision(&self, id: &str) -> u64 {
        self.image_revisions.get(id).copied().unwrap_or(0)
    }

    /// Registra os pixels de uma textura (`id` do contrato). Substitui um registro anterior do mesmo id
    /// e descarta as cadeias e texturas da GPU que ficaram velhas.
    pub fn register_image(&mut self, id: &str, image: CpuImage) {
        self.register_shared_image(id, Arc::new(image));
    }

    /// Como [`Self::register_image`], com pixels compartilhados com outro uploader do processo.
    pub fn register_shared_image(&mut self, id: &str, image: Arc<CpuImage>) {
        self.register_shared_image_with_key(id, None, image);
    }

    /// Como [`Self::register_shared_image`], registrando também a chave de conteúdo verificada
    /// (BLAKE3 + convenção) para reaproveitar a cadeia de mips em disco entre sessões.
    pub fn register_shared_image_with_key(&mut self, id: &str, content_key: Option<String>, image: Arc<CpuImage>) {
        self.image_means.insert(id.to_owned(), MediaTextura::de_imagem(&image));
        self.images.insert(id.to_owned(), image);
        match content_key {
            Some(key) => {
                self.image_content_keys.insert(id.to_owned(), key);
            }
            None => {
                self.image_content_keys.remove(id);
            }
        }
        self.next_image_revision += 1;
        self.image_revisions.insert(id.to_owned(), self.next_image_revision);
        self.drop_derived(id);
    }

    /// Tira a textura `id` do registro (arquivo removido ou inválido): o material que a referencia
    /// volta a usar o fator. Devolve `true` se o id estava registrado.
    pub fn unregister_image(&mut self, id: &str) -> bool {
        let existed = self.images.remove(id).is_some();
        self.image_content_keys.remove(id);
        self.image_revisions.remove(id);
        self.image_means.remove(id);
        self.drop_derived(id);
        existed
    }

    /// Descarta as cadeias de mips e as texturas da GPU derivadas de `id`.
    ///
    /// A chave é o **tipo de mip** (`srgb`, `normal`, `linear`), não o slot: uma textura ORM
    /// referenciada por roughness/metalness/ao sobe uma única vez e cada slot lê o seu canal (W20d).
    fn drop_derived(&mut self, id: &str) {
        let prefix = format!("{id}#");
        self.chains.remove_prefix(&prefix);
        self.gpu_textures.remove_prefix(&prefix);
    }

    /// Decodifica um PNG de 8 bits e registra a textura (`TextureError` se o PNG não for suportado).
    pub fn register_png(&mut self, id: &str, bytes: &[u8]) -> Result<(), TextureError> {
        let image = decode_png_rgba8(bytes)?;
        self.register_image(id, image);
        Ok(())
    }

    /// Cadeia que o slot pede para a textura `id` (`None` em slot sem suporte).
    fn chain_request(&self, id: &str, slot: TextureSlot, alpha_cutoff: Option<f32>, max_side_override: Option<u32>) -> Option<ChainRequest> {
        let kind = match slot {
            TextureSlot::Color => match alpha_cutoff {
                Some(cutoff) => MipKind::SrgbAlphaCoverage {
                    cutoff: cutoff.clamp(0.0, 1.0),
                },
                None => MipKind::SrgbColor,
            },
            TextureSlot::Emissive => MipKind::SrgbColor,
            TextureSlot::Normal => MipKind::Normal,
            TextureSlot::Roughness | TextureSlot::Metalness | TextureSlot::Ao | TextureSlot::Height => MipKind::LinearData,
            TextureSlot::Unsupported => return None,
        };
        // Chave pelo tipo de mip: ORM (roughness/metalness/ao) e cor/emissivo compartilham o upload.
        let kind_key = match kind {
            MipKind::SrgbColor => "srgb".to_owned(),
            MipKind::SrgbAlphaCoverage { cutoff } => format!("srgb_cov_{}", (cutoff * 100.0).round() as u32),
            MipKind::Normal => "normal".to_owned(),
            MipKind::LinearData => "linear".to_owned(),
        };
        let max_side = max_side_override.map_or(self.last_texture_max_side, |m| self.last_texture_max_side.min(m));
        let key = if max_side < self.last_texture_max_side {
            format!("{id}#{kind_key}@{max_side}")
        } else {
            format!("{id}#{kind_key}")
        };
        let (disk_format, bc_format) = match kind {
            MipKind::SrgbColor | MipKind::SrgbAlphaCoverage { .. } => (CachedTexFormat::Rgba8Srgb, CachedTexFormat::Bc7Srgb),
            MipKind::Normal => (CachedTexFormat::Rgba8Unorm, CachedTexFormat::Bc5RgUnorm),
            MipKind::LinearData => (CachedTexFormat::Rgba8Unorm, CachedTexFormat::Bc7Unorm),
        };
        let disk_key = self
            .image_content_keys
            .get(id)
            .map(|ck| texture_cache_key(ck, &kind_key, max_side, disk_format));
        let bc_disk_key = if bc_compress_enabled() {
            self.image_content_keys.get(id).map(|ck| texture_cache_key(ck, &kind_key, max_side, bc_format))
        } else {
            None
        };
        Some(ChainRequest {
            kind,
            max_side,
            key,
            disk_key,
            bc_format,
            bc_disk_key,
        })
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn enqueue_bc_compress(&mut self, cache: TextureDiskCache, disk_key: String, format: CachedTexFormat, chain: Arc<Vec<CpuImage>>) {
        if chain.is_empty() || !is_bc_compatible_size(chain[0].width, chain[0].height) {
            return;
        }
        if !self.bc_queued.insert(disk_key.clone()) {
            return;
        }
        if self.bc_tx.is_none() {
            let (tx, rx) = std::sync::mpsc::sync_channel::<BcCompressJob>(256);
            let spawned = std::thread::Builder::new().name("hestia-bc-compress".to_owned()).spawn(move || {
                while let Ok(job) = rx.recv() {
                    let compressed = compress_mip_chain(&job.chain, job.format);
                    let _ = job.cache.store(&job.disk_key, &compressed);
                }
            });
            if spawned.is_ok() {
                self.bc_tx = Some(tx);
            } else {
                self.bc_queued.remove(&disk_key);
                return;
            }
        }
        if let Some(tx) = &self.bc_tx {
            let _ = tx.try_send(BcCompressJob {
                cache,
                disk_key,
                format,
                chain,
            });
        }
    }

    #[cfg(target_arch = "wasm32")]
    fn enqueue_bc_compress(&mut self, _cache: TextureDiskCache, _disk_key: String, _format: CachedTexFormat, _chain: Arc<Vec<CpuImage>>) {}

    /// Monta em paralelo as cadeias de mips que os `materials` (cada um com o seu teto de lado) pedem e
    /// que ainda não estão em cache. Quem chama consome-as em seguida por `material_entry*` e termina
    /// com [`Self::finish_chains`].
    pub(crate) fn prepare_chains<'a>(&mut self, materials: impl IntoIterator<Item = (&'a SceneMaterial, Option<u32>)>) {
        let mut seen: HashSet<String> = HashSet::new();
        let mut missing: Vec<(ChainRequest, Arc<CpuImage>)> = Vec::new();
        for (material, max_side) in materials {
            for slot in MATERIAL_ENTRY_SLOTS {
                let Some(id) = slot_texture_id(material, slot) else { continue };
                let Some(image) = self.images.get(id) else { continue };
                let cutoff = if slot == TextureSlot::Color { coverage_cutoff(material) } else { None };
                let Some(request) = self.chain_request(id, slot, cutoff, max_side) else {
                    continue;
                };
                if self.gpu_textures.contains(&request.key) || self.chains.contains(&request.key) || !seen.insert(request.key.clone()) {
                    continue;
                }
                missing.push((request, Arc::clone(image)));
            }
        }
        // As maiores primeiro: uma imagem grande no fim deixaria as outras threads paradas.
        missing.sort_by_key(|(_, image)| std::cmp::Reverse(image.rgba.len()));
        let disk_cache = self.disk_cache.clone();
        let built = render_core::paralelo::mapear(&missing, |(request, image)| {
            if let (Some(cache), Some(bc_dk)) = (&disk_cache, &request.bc_disk_key) {
                if let Some(bc_chain) = cache.load(bc_dk) {
                    if bc_chain.format == request.bc_format && bc_chain.levels.first().is_some_and(|l| is_bc_compatible_size(l.width, l.height)) {
                        return (None, Some(bc_chain));
                    }
                }
            }
            if let (Some(cache), Some(dk)) = (&disk_cache, &request.disk_key) {
                if let Some(chain) = cache.load(dk).and_then(CachedMipChain::into_rgba_chain) {
                    return (Some(Arc::new(chain)), None);
                }
            }
            let chain = build_chain(image, request);
            if let (Some(cache), Some(dk)) = (&disk_cache, &request.disk_key) {
                let is_srgb = matches!(request.kind, MipKind::SrgbColor | MipKind::SrgbAlphaCoverage { .. });
                let cached = CachedMipChain::from_rgba_chain(&chain, is_srgb);
                let _ = cache.store(dk, &cached);
            }
            (Some(Arc::new(chain)), None)
        });
        let mut prepared = HashMap::new();
        let mut prepared_bc = HashMap::new();
        for ((request, _), (rgba, bc)) in missing.into_iter().zip(built) {
            if let Some(chain) = rgba {
                prepared.insert(request.key, chain);
            } else if let Some(bc_chain) = bc {
                prepared_bc.insert(request.key, bc_chain);
            }
        }
        self.prepared = prepared;
        self.prepared_bc = prepared_bc;
    }

    /// Solta as cadeias de [`Self::prepare_chains`] que ninguém consumiu.
    pub(crate) fn finish_chains(&mut self) {
        self.prepared = HashMap::new();
        self.prepared_bc = HashMap::new();
    }

    /// Sobe a textura `id` para o slot dado (cadeia de mips e GPU, com cache), permitindo limitar o lado máximo de uma classe (ex.: casca na prévia).
    pub(crate) fn texture_for_with_cutoff_and_cap(
        &mut self,
        gpu: &GpuContext,
        id: &str,
        slot: TextureSlot,
        alpha_cutoff: Option<f32>,
        max_side_override: Option<u32>,
    ) -> Option<Arc<GpuTexture>> {
        let request = self.chain_request(id, slot, alpha_cutoff, max_side_override)?;
        let key = &request.key;
        if let Some(texture) = self.gpu_textures.get(key) {
            return Some(texture);
        }
        if gpu.supports_bc && bc_compress_enabled() {
            let bc_chain = self.prepared_bc.remove(key).or_else(|| {
                let cache = self.disk_cache.as_ref()?;
                let bc_dk = request.bc_disk_key.as_ref()?;
                let loaded = cache.load(bc_dk)?;
                (loaded.format == request.bc_format).then_some(loaded)
            });
            if let Some(bc) = bc_chain {
                if let Some(gpu_tex) = create_gpu_texture_compressed(gpu, key, &bc) {
                    let texture = Arc::new(gpu_tex);
                    self.gpu_textures.insert(key, Arc::clone(&texture), texture.bytes);
                    return Some(texture);
                }
            }
        }
        let image = self.images.get(id)?;
        let chain = match self.chains.get(key) {
            Some(chain) => chain,
            None => {
                let built = self.prepared.remove(key).unwrap_or_else(|| Arc::new(build_chain(image, &request)));
                // Chain maior que o orçamento inteiro: usada sem cache.
                self.chains.insert(key, Arc::clone(&built));
                built
            }
        };
        let is_srgb = matches!(request.kind, MipKind::SrgbColor | MipKind::SrgbAlphaCoverage { .. });
        let texture = Arc::new(create_gpu_texture(gpu, key, &chain, is_srgb));
        if gpu.supports_bc && bc_compress_enabled() {
            if let (Some(cache), Some(bc_dk)) = (self.disk_cache.clone(), request.bc_disk_key.clone()) {
                self.enqueue_bc_compress(cache, bc_dk, request.bc_format, Arc::clone(&chain));
            }
        }
        self.gpu_textures.insert(key, Arc::clone(&texture), texture.bytes);
        Some(texture)
    }

    /// Monta a entrada de material (com texturas resolvidas) de um material do contrato.
    ///
    /// `extents` = extensões de mundo da malha (W74, orientam o veio da projeção planar). O modo da
    /// coordenada de textura continua vindo do material (`uvSource`: `world` planar em metros, `mesh`
    /// usa os `uvs` da malha; `CONTRATO-CENA §2.4`).
    pub(crate) fn material_entry(&mut self, gpu: &GpuContext, material: &SceneMaterial, config: MaterialUploadConfig, extents: [f32; 4]) -> MaterialEntry {
        self.material_entry_with_max_side(gpu, material, config, extents, None)
    }

    /// Como [`Self::material_entry`], com teto opcional de lado máximo por material (ex.: casca na prévia).
    pub(crate) fn material_entry_with_max_side(
        &mut self,
        gpu: &GpuContext,
        material: &SceneMaterial,
        config: MaterialUploadConfig,
        extents: [f32; 4],
        max_side_override: Option<u32>,
    ) -> MaterialEntry {
        // W20d: sem a textura registrada, o shader cai no fator (metalness), em 1,0 (AO) ou em zero
        // (emissivo) — `with_textures` desliga o bit.
        let [color, normal, rough, metal, ao, emissive] = MATERIAL_ENTRY_SLOTS.map(|slot| {
            let cutoff = if slot == TextureSlot::Color { coverage_cutoff(material) } else { None };
            slot_texture_id(material, slot).and_then(|id| self.texture_for_with_cutoff_and_cap(gpu, id, slot, cutoff, max_side_override))
        });
        let mut gpu_material = MaterialGpu::from_material_with_config(material, config);
        let foliage_ext = gpu_material.extents[3];
        gpu_material.extents = extents;
        // 0.2.9: o código de sheen (0..96) ou código foliar (100..127) viaja em `extents.w`; sem nenhum dos dois, zera para não vazar AABB.
        let sheen_code = crate::material_optics::sheen_code_of_material(material);
        gpu_material.extents[3] = if sheen_code > 0 { sheen_code as f32 } else { foliage_ext };
        // 0.2.9: a óptica de água/tecido translúcido vai à prévia pelo passe alfa (só materiais transparentes; o GBuffer não os vê).
        if is_transparent_material(material.alpha_mode, material.opacity) {
            if let Some(o) = crate::material_optics::preview_optics(material) {
                gpu_material.extents[3] = o.extents_w;
                gpu_material.ext[..3].copy_from_slice(&o.ext_xyz);
                gpu_material.emissive[..3].copy_from_slice(&o.emissive_rgb);
                gpu_material.emissive[3] = 0.0;
            }
        }
        MaterialEntry::plain(gpu_material, material.double_sided)
            .with_transparent(is_transparent_material(material.alpha_mode, material.opacity))
            .with_textures(color, normal, rough, metal, ao, emissive)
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
        self.upload_scene_with_config(gpu, scene, extra_entities, extra_materials, MaterialUploadConfig::default())
    }

    /// Upload com configuração global de texturas (teto de resolução, relevo e anti-repetição).
    pub fn upload_scene_with_config(
        &mut self,
        gpu: &mut GpuContext,
        scene: &SceneSnapshot,
        extra_entities: &[SceneEntity],
        extra_materials: &[SceneMaterial],
        config: MaterialUploadConfig,
    ) -> SceneUpload {
        if config.texture_max_side != self.last_texture_max_side {
            self.chains.clear();
            self.gpu_textures.clear();
            self.last_texture_max_side = config.texture_max_side;
        }
        let mut entities = Vec::new();
        let mut skipped_binary = 0;
        let mut skipped_meshless = 0;
        let mut cache_hits = 0;
        let mut uploaded_meshes = 0;
        let mut uv_fallback_groups = 0;
        let mut upload_bytes = 0;
        let mut active_keys: HashSet<String> = HashSet::new();
        // Tabela de materiais: a ordem é a da primeira aparição (determinística). Índice 0 = neutro.
        let mut materials = vec![MaterialEntry::plain(MaterialGpu::neutral(), false)];
        let mut material_index: HashMap<u64, u32> = HashMap::new();
        let mut material_ids: Vec<String> = vec![String::new()];
        self.prepare_chains(
            static_materials(scene, extra_entities, extra_materials)
                .into_iter()
                .map(|material| (material, None)),
        );

        for entity in scene.entities.iter().chain(extra_entities) {
            if !entity.visible || render_core::is_vegetation_entity_kind(&entity.kind) || render_core::is_vegetation_asset_kind(&entity.kind) {
                continue;
            }
            let Some(mesh) = entity.mesh.as_ref() else {
                skipped_meshless += 1;
                continue;
            };
            // Faixas da malha sob grama: elas ganham a normal suavizada do solo.
            let gramado = grass_ranges(scene, extra_materials, entity, mesh);
            let mut key = mesh_cache_key(&mesh.hash, &entity.transform.0);
            for (start, count) in &gramado {
                key.push_str(&format!("|g{start}+{count}"));
            }
            let (gpu_mesh, mesh_has_uvs) = if let Some(cached) = self.cache.get(&key) {
                cache_hits += 1;
                active_keys.insert(key);
                (Arc::clone(&cached.gpu), cached.has_uvs)
            } else {
                if mesh.positions.is_empty() || mesh.indices.is_empty() {
                    skipped_binary += 1;
                    continue;
                }
                let (created, bytes) = upload_mesh(gpu, mesh, entity.transform, &gramado);
                let created = Arc::new(created);
                let has_uvs = mesh.uvs.len() >= (mesh.positions.len() / 3) * 2;
                self.cache.insert(
                    key.clone(),
                    CachedMesh {
                        gpu: Arc::clone(&created),
                        has_uvs,
                    },
                );
                active_keys.insert(key);
                self.bytes += bytes;
                upload_bytes += bytes;
                uploaded_meshes += 1;
                (created, has_uvs)
            };
            // W74: extensões de mundo da malha (uma por entidade) orientam o veio da projeção planar.
            let extents = world_extents(gpu_mesh.bounds);

            // Um draw por grupo com o material do grupo; sem grupos, um draw com o material da entidade.
            let fallback = effective_material(scene, extra_materials, entity);
            let index_total = gpu_mesh.index_count;
            let mut ranges: Vec<(u32, u32, Option<&SceneMaterial>)> = Vec::new();
            if mesh.groups.is_empty() {
                ranges.push((0, index_total, fallback));
            } else {
                for group in &mesh.groups {
                    let start = group.start.min(index_total);
                    let count = group.count.min(index_total - start);
                    if count == 0 {
                        continue;
                    }
                    let material = group
                        .material_id
                        .as_deref()
                        .and_then(|id| material_by_id(scene, extra_materials, id))
                        .or(fallback);
                    ranges.push((start, count, material));
                }
            }
            let mut draws = Vec::with_capacity(ranges.len());
            for (first_index, index_count, material) in ranges {
                // Piscina: revestimento interno (não-água) pode chegar com opacidade < 1 no catálogo; na
                // prévia precisa subir opaco junto com o BVH para receber sombras/GI e alinhar à captura.
                let force_opaque = entity.kind == "pool"
                    && material.is_some_and(|m| crate::material_optics::water_params(m).is_none() && is_transparent_material(m.alpha_mode, m.opacity));
                // `uvSource = mesh` sem UVs na malha: usa o fator de cor, sem textura (W9).
                let uv_fallback = material.is_some_and(|m| m.uv_source == UvSource::Mesh && !m.textures.is_empty()) && !mesh_has_uvs;
                if uv_fallback {
                    uv_fallback_groups += 1;
                }
                let signature = material_signature(material, config, extents)
                    ^ if uv_fallback { 0x9e37_79b9_7f4a_7c15 } else { 0 }
                    ^ if force_opaque { 0x517c_c1b7_2722_0a95 } else { 0 };
                let index = if let Some(index) = material_index.get(&signature) {
                    *index
                } else {
                    let opaque_clone;
                    let eff_material = match material {
                        Some(m) if force_opaque => {
                            let mut c = m.clone();
                            c.alpha_mode = AlphaMode::Opaque;
                            c.opacity = 1.0;
                            opaque_clone = c;
                            Some(&opaque_clone)
                        }
                        other => other,
                    };
                    let entry = match eff_material {
                        Some(material) if uv_fallback => {
                            let mut gpu_material = MaterialGpu::from_material_with_config(material, config);
                            gpu_material.mapping[3] = 0.0;
                            gpu_material.extents = extents;
                            MaterialEntry::plain(gpu_material, material.double_sided)
                                .with_transparent(is_transparent_material(material.alpha_mode, material.opacity))
                        }
                        Some(material) => self.material_entry(gpu, material, config, extents),
                        None => MaterialEntry::plain(MaterialGpu::neutral(), false),
                    };
                    // O chão sob a grama fica na sombra das folhas.
                    let sombra = material.map_or([1.0; 3], |m| crate::grass::grass_ground_shade(scene, &m.id));
                    let mut entry = entry;
                    for (c, f) in entry.gpu.color.iter_mut().zip(sombra) {
                        *c *= f;
                    }
                    let index = materials.len() as u32;
                    materials.push(entry);
                    material_ids.push(material.map(|m| m.id.clone()).unwrap_or_default());
                    material_index.insert(signature, index);
                    index
                };
                draws.push(MaterialDraw {
                    first_index,
                    index_count,
                    material: index,
                });
            }
            entities.push(UploadedEntity {
                id: entity.id.clone(),
                mesh: Arc::clone(&gpu_mesh),
                bounds_world: gpu_mesh.bounds,
                draws,
            });
        }

        self.finish_chains();
        // Poda malhas que saíram da cena para liberar buffers na GPU em edições incrementais.
        self.prune_unused_meshes(&active_keys);

        SceneUpload {
            entities,
            skipped_binary,
            skipped_meshless,
            cache_hits,
            uploaded_meshes,
            uv_fallback_groups,
            upload_bytes,
            materials,
            material_ids,
        }
    }

    /// Atualização parcial da cena (Bloco 1): reaproveita `prev.materials`, `prev.material_ids`
    /// e todos os `UploadedEntity` fora de `changed_ids`, sem sincronizar texturas nem recriar o
    /// `MaterialSet`. Devolve `None` se alguma entidade alterada precisar de material novo ou
    /// mudança incompatível, acionando fallback automático para [`Self::upload_scene_with_config`].
    #[allow(clippy::too_many_arguments)]
    pub fn upload_scene_partial(
        &mut self,
        gpu: &mut GpuContext,
        scene: &SceneSnapshot,
        extra_entities: &[SceneEntity],
        extra_materials: &[SceneMaterial],
        prev: &SceneUpload,
        changed_ids: &HashSet<String>,
        config: MaterialUploadConfig,
    ) -> Option<SceneUpload> {
        if config.texture_max_side != self.last_texture_max_side {
            return None;
        }
        // Índice id -> índice de material já existente (evita recriar `BindGroup`).
        let mut mat_idx_by_id: HashMap<&str, u32> = HashMap::with_capacity(prev.material_ids.len());
        for (idx, id) in prev.material_ids.iter().enumerate() {
            if !id.is_empty() {
                mat_idx_by_id.entry(id.as_str()).or_insert(idx as u32);
            }
        }
        let prev_by_id: HashMap<&str, &UploadedEntity> = prev.entities.iter().map(|e| (e.id.as_str(), e)).collect();

        let mut entities = Vec::with_capacity(scene.entities.len() + extra_entities.len());
        let mut active_keys: HashSet<String> = HashSet::new();
        let mut cache_hits = 0_usize;
        let mut uploaded_meshes = 0_usize;
        let mut upload_bytes = 0_u64;
        let mut skipped_binary = 0_usize;
        let mut skipped_meshless = 0_usize;

        for entity in scene.entities.iter().chain(extra_entities) {
            if !entity.visible || render_core::is_vegetation_entity_kind(&entity.kind) || render_core::is_vegetation_asset_kind(&entity.kind) {
                continue;
            }
            let Some(mesh) = entity.mesh.as_ref() else {
                skipped_meshless += 1;
                continue;
            };
            let gramado = grass_ranges(scene, extra_materials, entity, mesh);
            let mut key = mesh_cache_key(&mesh.hash, &entity.transform.0);
            for (start, count) in &gramado {
                key.push_str(&format!("|g{start}+{count}"));
            }
            active_keys.insert(key.clone());

            // Entidade inalterada: reaproveita diretamente os buffers e `draws` existentes.
            if !changed_ids.contains(&entity.id) {
                if let Some(prev_ent) = prev_by_id.get(entity.id.as_str()) {
                    entities.push((*prev_ent).clone());
                    cache_hits += 1;
                    continue;
                }
            }

            let (gpu_mesh, mesh_has_uvs) = if let Some(cached) = self.cache.get(&key) {
                cache_hits += 1;
                (Arc::clone(&cached.gpu), cached.has_uvs)
            } else {
                if mesh.positions.is_empty() || mesh.indices.is_empty() {
                    skipped_binary += 1;
                    continue;
                }
                let (created, bytes) = upload_mesh(gpu, mesh, entity.transform, &gramado);
                let created = Arc::new(created);
                let has_uvs = mesh.uvs.len() >= (mesh.positions.len() / 3) * 2;
                self.cache.insert(
                    key.clone(),
                    CachedMesh {
                        gpu: Arc::clone(&created),
                        has_uvs,
                    },
                );
                self.bytes += bytes;
                upload_bytes += bytes;
                uploaded_meshes += 1;
                (created, has_uvs)
            };

            let fallback = effective_material(scene, extra_materials, entity);
            let index_total = gpu_mesh.index_count;
            let mut ranges: Vec<(u32, u32, Option<&SceneMaterial>)> = Vec::new();
            if mesh.groups.is_empty() {
                ranges.push((0, index_total, fallback));
            } else {
                for group in &mesh.groups {
                    let start = group.start.min(index_total);
                    let count = group.count.min(index_total - start);
                    if count == 0 {
                        continue;
                    }
                    let material = group
                        .material_id
                        .as_deref()
                        .and_then(|id| material_by_id(scene, extra_materials, id))
                        .or(fallback);
                    ranges.push((start, count, material));
                }
            }

            let mut draws = Vec::with_capacity(ranges.len());
            for (first_index, index_count, material) in ranges {
                let Some(mat) = material else {
                    draws.push(MaterialDraw {
                        first_index,
                        index_count,
                        material: 0,
                    });
                    continue;
                };
                if mat.uv_source == UvSource::Mesh && !mat.textures.is_empty() && !mesh_has_uvs {
                    return None;
                }
                // Reaproveita o slot existente do material; se não existir, cai para upload completo.
                let idx = *mat_idx_by_id.get(mat.id.as_str())?;
                draws.push(MaterialDraw {
                    first_index,
                    index_count,
                    material: idx,
                });
            }

            entities.push(UploadedEntity {
                id: entity.id.clone(),
                mesh: gpu_mesh,
                bounds_world: prev_by_id
                    .get(entity.id.as_str())
                    .filter(|_| !changed_ids.contains(&entity.id))
                    .map_or_else(|| self.cache.get(&key).map_or([0.0; 6], |c| c.gpu.bounds), |e| e.bounds_world),
                draws,
            });
        }

        self.prune_unused_meshes(&active_keys);

        Some(SceneUpload {
            entities,
            skipped_binary,
            skipped_meshless,
            cache_hits,
            uploaded_meshes,
            uv_fallback_groups: prev.uv_fallback_groups,
            upload_bytes,
            materials: prev.materials.clone(),
            material_ids: prev.material_ids.clone(),
        })
    }

    fn prune_unused_meshes(&mut self, active_keys: &HashSet<String>) {
        if self.cache.len() == active_keys.len() {
            return;
        }
        self.cache.retain(|key, _| active_keys.contains(key));
        self.bytes = self.cache.values().map(|entry| entry.gpu.bytes).sum();
    }
}

/// Slots que viram textura na entrada de material, na ordem dos campos de [`MaterialEntry`].
const MATERIAL_ENTRY_SLOTS: [TextureSlot; 6] = [
    TextureSlot::Color,
    TextureSlot::Normal,
    TextureSlot::Roughness,
    TextureSlot::Metalness,
    TextureSlot::Ao,
    TextureSlot::Emissive,
];

pub(crate) fn slot_texture_id(material: &SceneMaterial, slot: TextureSlot) -> Option<&str> {
    material
        .textures
        .iter()
        .find(|reference| reference.slot == slot)
        .map(|reference| reference.texture_id.as_str())
}

/// Limiar de recorte que os mips da cor devem preservar (só `alphaMode = mask`).
fn coverage_cutoff(material: &SceneMaterial) -> Option<f32> {
    (material.alpha_mode == AlphaMode::Mask).then(|| material.alpha_cutoff.unwrap_or(crate::params::ALPHA_MASK_CUTOFF_DEFAULT))
}

fn build_chain(image: &CpuImage, request: &ChainRequest) -> Vec<CpuImage> {
    mip_chain_owned(downscale_to_max_side(image, request.max_side, request.kind), request.kind)
}

/// Materiais que o upload das malhas estáticas visíveis vai montar (os da entidade e os dos grupos).
fn static_materials<'a>(scene: &'a SceneSnapshot, extra_entities: &'a [SceneEntity], extra_materials: &'a [SceneMaterial]) -> Vec<&'a SceneMaterial> {
    let mut ids: HashSet<&str> = HashSet::new();
    for entity in scene.entities.iter().chain(extra_entities) {
        if !entity.visible || render_core::is_vegetation_entity_kind(&entity.kind) || render_core::is_vegetation_asset_kind(&entity.kind) {
            continue;
        }
        let Some(mesh) = entity.mesh.as_ref() else { continue };
        ids.extend(entity.material_ids.first().map(String::as_str));
        ids.extend(mesh.groups.iter().filter_map(|group| group.material_id.as_deref()));
    }
    scene
        .materials
        .iter()
        .chain(extra_materials)
        .filter(|material| !material.textures.is_empty() && ids.contains(material.id.as_str()))
        .collect()
}

/// Normal plana (unitária) do triângulo `a, b, c` pelo enrolamento; degenerado cai em `+Z`.
///
/// É o substituto determinístico das malhas que chegam sem `normals` (blocos de alvenaria,
/// cobertura e aberturas do exportador). Sem ele o vértice usava `+Z` e a face de baixo da
/// cobertura era sombreada/amostrada como se olhasse para cima (DDGI lia o hemisfério errado).
#[must_use]
pub fn triangle_face_normal(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> [f32; 3] {
    let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    if len > 1e-12 {
        [n[0] / len, n[1] / len, n[2] / len]
    } else {
        [0.0, 0.0, 1.0]
    }
}

/// Expande uma malha **sem `normals`** em vértices por triângulo com a normal plana do triângulo.
///
/// A ordem dos vértices de cada triângulo é trocada quando o transform é espelhado (winding
/// horário → anti-horário), como no caminho que usa as normais declaradas. Devolve `None` quando
/// os índices não formam triângulos completos ou saem do intervalo de posições: aí o chamador
/// mantém o caminho antigo (nunca inventa geometria).
fn expanded_flat_mesh(mesh: &render_core::scene::SceneMesh, model: &Mat4) -> Option<(Vec<Vertex>, Vec<u32>)> {
    let vertex_count = mesh.positions.len() / 3;
    let tri_count = mesh.indices.len() / 3;
    if tri_count == 0 || !mesh.indices.len().is_multiple_of(3) || mesh.indices.iter().any(|&i| i as usize >= vertex_count) {
        return None;
    }
    let mirrored = model.determinant() < 0.0;
    let order = if mirrored { [0_usize, 2, 1] } else { [0_usize, 1, 2] };
    let mut vertices = Vec::with_capacity(tri_count * 3);
    let mut indices = Vec::with_capacity(tri_count * 3);
    for tri in mesh.indices.chunks_exact(3) {
        let local: [[f32; 3]; 3] = std::array::from_fn(|c| {
            let i = tri[c] as usize;
            [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]]
        });
        let local_normal = triangle_face_normal(local[0], local[1], local[2]);
        // Bake em mundo: posição afim e normal por `transform_vector` normalizado (mesmo contrato
        // do caminho com normais declaradas; escala não uniforme não é corrigida na F1).
        let world_normal = model
            .transform_vector(Vec3::new(local_normal[0], local_normal[1], local_normal[2]))
            .try_normalized()
            .unwrap_or(Vec3::new(0.0, 0.0, 1.0));
        for c in order {
            let i = tri[c] as usize;
            let uv = if mesh.uvs.len() >= (i + 1) * 2 {
                [mesh.uvs[i * 2], mesh.uvs[i * 2 + 1]]
            } else {
                [0.0, 0.0]
            };
            let world = model.transform_point(Vec3::new(local[c][0], local[c][1], local[c][2]));
            vertices.push(Vertex {
                position: [world.x, world.y, world.z],
                normal: [world_normal.x, world_normal.y, world_normal.z],
                uv,
            });
            indices.push((vertices.len() - 1) as u32);
        }
    }
    Some((vertices, indices))
}

/// Faixas de índices `(início, quantidade)` da entidade cujo material hospeda grama.
fn grass_ranges(scene: &SceneSnapshot, extra_materials: &[SceneMaterial], entity: &SceneEntity, mesh: &render_core::scene::SceneMesh) -> Vec<(u32, u32)> {
    let grama = |m: Option<&SceneMaterial>| m.is_some_and(|m| render_core::grass_params_from_override(scene.overrides.get(&m.id)).is_some());
    let fallback = effective_material(scene, extra_materials, entity);
    let total = if mesh.indices.is_empty() {
        mesh.positions.len() / 3
    } else {
        mesh.indices.len()
    } as u32;
    if mesh.groups.is_empty() {
        return if grama(fallback) { vec![(0, total)] } else { Vec::new() };
    }
    mesh.groups
        .iter()
        .filter(|g| grama(g.material_id.as_deref().and_then(|id| material_by_id(scene, extra_materials, id)).or(fallback)))
        .map(|g| (g.start.min(total), g.count.min(total - g.start.min(total))))
        .collect()
}

fn upload_mesh(gpu: &GpuContext, mesh: &render_core::scene::SceneMesh, model: Mat4, gramado: &[(u32, u32)]) -> (GpuMesh, u64) {
    let vertex_count = mesh.positions.len() / 3;
    // Malha sem `normals` (ou com a contagem incompleta): normais planas do enrolamento. É o caso
    // dos blocos/cobertura exportados só com posições; o `+Z` fixo anterior deixava o teto com
    // normal para cima (G-buffer, AO, DDGI e IBL liam o hemisfério errado).
    let flat = (mesh.normals.len() < vertex_count * 3).then(|| expanded_flat_mesh(mesh, &model)).flatten();
    let (vertices, indices) = match flat {
        Some((vertices, indices)) => (vertices, indices),
        None => {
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
                });
            }
            // Transform espelhada (determinante negativo, ex.: bloco espelhado): a ordem dos vértices vira
            // horária vista de fora; troca dois índices por triângulo para o corte de faces continuar certo (W9).
            let mirrored = model.determinant() < 0.0;
            let flipped: Vec<u32>;
            let indices: Vec<u32> = if mirrored {
                flipped = mesh
                    .indices
                    .chunks_exact(3)
                    .flat_map(|tri| [tri[0], tri[2], tri[1]])
                    .chain(mesh.indices.chunks_exact(3).remainder().iter().copied())
                    .collect();
                flipped
            } else {
                mesh.indices.clone()
            };
            (vertices, indices)
        }
    };
    let (mut vertices, mut indices) = (vertices, indices);
    crate::grass::smooth_ground(&mut vertices, &mut indices, gramado);
    let index_count = indices.len() as u32;
    let vertex_bytes = bytemuck::cast_slice(&vertices);
    let index_bytes = bytemuck::cast_slice(&indices);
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
            index_count,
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

/// Extensões de mundo `(sx, sy, sz)` do AABB `[minx,miny,minz,maxx,maxy,maxz]` da malha.
///
/// A W74 usa-as para orientar o veio da projeção planar (o maior lado do painel vira U); a espessura
/// é o eixo da normal e fica fora do par U/V. Sem malha/o AABB degenerado, zero (ordem histórica).
#[must_use]
pub fn world_extents(bounds: [f32; 6]) -> [f32; 4] {
    [(bounds[3] - bounds[0]).abs(), (bounds[4] - bounds[1]).abs(), (bounds[5] - bounds[2]).abs(), 0.0]
}

/// Assinatura estável do material efetivo para a chave do cache (A1).
///
/// Inclui **todos** os campos que a entrada da tabela de materiais usa ou que mudariam o resultado visual:
/// cor, gloss (→ roughness), opacidade, metalness, alpha, `double_sided`, normal scale, texturas,
/// mapeamento e (W74) as extensões da malha que orientam o veio da projeção planar.
fn material_signature(material: Option<&SceneMaterial>, config: MaterialUploadConfig, extents: [f32; 4]) -> u64 {
    use std::hash::{Hash, Hasher};

    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    config.normal_strength.to_bits().hash(&mut hasher);
    config.global_anti_tiling.hash(&mut hasher);
    config.emissive_scale.to_bits().hash(&mut hasher);
    // Extensões só mudam o resultado na projeção planar com textura; nos demais casos (material sem
    // textura ou UV da malha) a entrada é compartilhada como antes.
    let extents_relevantes = material.is_some_and(|m| m.uv_source == UvSource::World && !m.textures.is_empty());
    if extents_relevantes {
        for value in extents {
            value.to_bits().hash(&mut hasher);
        }
    }
    match material {
        None => 0_u8.hash(&mut hasher),
        Some(material) => {
            use render_core::scene::{SceneAnisotropy, SceneOptics};
            // Desestruturação completa para nenhum campo novo ficar de fora do deduplicador.
            let SceneMaterial {
                id,
                name: _,
                color,
                gloss,
                opacity,
                metalness,
                alpha_mode,
                double_sided,
                normal_scale,
                textures,
                texture_mapping,
                uv_source,
                emissive,
                alpha_cutoff,
                clearcoat,
                clearcoat_roughness,
                subsurface,
                sheen,
                anisotropy,
                height_scale,
                ior,
                optics,
            } = material;
            1_u8.hash(&mut hasher);
            id.hash(&mut hasher);
            color.hash(&mut hasher);
            for value in [
                *gloss,
                *opacity,
                *metalness,
                *normal_scale,
                *clearcoat,
                *clearcoat_roughness,
                *subsurface,
                texture_mapping.scale_meters,
                texture_mapping.rotation_deg,
                texture_mapping.offset_meters[0],
                texture_mapping.offset_meters[1],
            ] {
                value.to_bits().hash(&mut hasher);
            }
            alpha_mode.as_str().hash(&mut hasher);
            uv_source.as_str().hash(&mut hasher);
            double_sided.hash(&mut hasher);
            texture_mapping.repeat.hash(&mut hasher);
            texture_mapping.variation.hash(&mut hasher);
            for texture in textures {
                texture.slot.as_str().hash(&mut hasher);
                texture.texture_id.hash(&mut hasher);
            }
            if let Some(emissive) = emissive {
                emissive.color.hash(&mut hasher);
                emissive.intensity.to_bits().hash(&mut hasher);
            }
            alpha_cutoff.map(f32::to_bits).hash(&mut hasher);
            height_scale.map(f32::to_bits).hash(&mut hasher);
            ior.map(f32::to_bits).hash(&mut hasher);
            if let Some(sh) = sheen {
                1_u8.hash(&mut hasher);
                sh.color.hash(&mut hasher);
                sh.roughness.to_bits().hash(&mut hasher);
                sh.intensity.to_bits().hash(&mut hasher);
            } else {
                0_u8.hash(&mut hasher);
            }
            if let Some(SceneAnisotropy { strength, rotation_deg }) = anisotropy {
                1_u8.hash(&mut hasher);
                strength.to_bits().hash(&mut hasher);
                rotation_deg.to_bits().hash(&mut hasher);
            } else {
                0_u8.hash(&mut hasher);
            }
            if let Some(SceneOptics {
                diffuse_transmission,
                absorption,
                ripple,
            }) = optics
            {
                1_u8.hash(&mut hasher);
                diffuse_transmission.to_bits().hash(&mut hasher);
                if let Some(a) = absorption {
                    1_u8.hash(&mut hasher);
                    a.color.hash(&mut hasher);
                    a.distance.to_bits().hash(&mut hasher);
                } else {
                    0_u8.hash(&mut hasher);
                }
                if let Some(r) = ripple {
                    1_u8.hash(&mut hasher);
                    r.amplitude.to_bits().hash(&mut hasher);
                    r.wavelength.to_bits().hash(&mut hasher);
                    r.phase.to_bits().hash(&mut hasher);
                } else {
                    0_u8.hash(&mut hasher);
                }
            } else {
                0_u8.hash(&mut hasher);
            }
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
    fn vertice_do_gbuffer_tem_32_bytes_sem_material() {
        // Posição (12) + normal (12) + UV (8) = 32. O material vai por grupo (F2.2), não no vértice.
        assert_eq!(std::mem::size_of::<Vertex>(), 32);
        let layout = Vertex::layout();
        assert_eq!(layout.array_stride, 32);
        let offsets: Vec<u64> = layout.attributes.iter().map(|attribute| attribute.offset).collect();
        assert_eq!(offsets, vec![0, 12, 24]);
    }

    #[test]
    fn w74_extensoes_do_painel_saem_do_aabb_de_mundo() {
        // AABB do painel 0,018 × 0,4 × 1,8 m: extensões literais (w reservado = 0).
        let a = world_extents([0.0, 0.0, 0.0, 0.018, 0.4, 1.8]);
        assert!((a[0] - 0.018).abs() < 1e-9 && (a[1] - 0.4).abs() < 1e-9 && (a[2] - 1.8).abs() < 1e-9);
        assert_eq!(a[3], 0.0);
        // AABB com origem deslocada usa a diferença (max − min), não a coordenada.
        let b = world_extents([2.0, 1.0, -0.5, 2.018, 1.4, 1.3]);
        assert!((b[0] - 0.018).abs() < 1e-6 && (b[1] - 0.4).abs() < 1e-6 && (b[2] - 1.8).abs() < 1e-6);
        assert_eq!(b[3], 0.0);
    }

    #[test]
    fn normal_plana_do_enrolamento_para_malhas_sem_normais() {
        // Triângulo CCW no plano XY: +Z. Invertendo dois vértices: −Z (face de baixo).
        assert_eq!(triangle_face_normal([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]), [0.0, 0.0, 1.0]);
        assert_eq!(triangle_face_normal([0.0, 0.0, 0.0], [0.0, 1.0, 0.0], [1.0, 0.0, 0.0]), [0.0, 0.0, -1.0]);
        // Degenerado não produz NaN: cai em +Z.
        assert_eq!(triangle_face_normal([1.0, 2.0, 3.0], [1.0, 2.0, 3.0], [1.0, 2.0, 3.0]), [0.0, 0.0, 1.0]);

        // Malha de cobertura vista por baixo (1 triângulo, sem normals): os 3 vértices recebem a
        // normal da face (−Z), não o +Z fixo que fazia o DDGI ler o hemisfério de cima.
        let mesh = render_core::scene::SceneMesh {
            positions: vec![0.0, 0.0, 3.0, 0.0, 1.0, 3.0, 1.0, 0.0, 3.0],
            indices: vec![0, 1, 2],
            ..Default::default()
        };
        let (vertices, indices) = expanded_flat_mesh(&mesh, &Mat4::IDENTITY).expect("triângulo completo");
        assert_eq!(indices, vec![0, 1, 2]);
        assert_eq!(vertices.len(), 3);
        for vertex in &vertices {
            assert_eq!(vertex.normal, [0.0, 0.0, -1.0]);
        }
        // Índice fora do intervalo não inventa geometria: devolve None (o upload mantém o caminho antigo).
        let broken = render_core::scene::SceneMesh {
            indices: vec![0, 1, 9],
            ..mesh
        };
        assert!(expanded_flat_mesh(&broken, &Mat4::IDENTITY).is_none());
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
        let cfg = MaterialUploadConfig::default();
        // Extensões desconhecidas (ordem histórica) e sem UV de malha: o caso de antes da W74.
        let ext = [0.0; 4];
        let base = material_signature(Some(&material), cfg, ext);

        let mut recolor = material.clone();
        recolor.color = "#898989".to_owned();
        assert_ne!(base, material_signature(Some(&recolor), cfg, ext), "mudar a cor deve mudar a chave");

        let mut gloss = material.clone();
        gloss.gloss = 0.9;
        assert_ne!(base, material_signature(Some(&gloss), cfg, ext), "mudar o gloss deve mudar a chave");

        let mut opacity = material.clone();
        opacity.opacity = 0.5;
        assert_ne!(base, material_signature(Some(&opacity), cfg, ext), "mudar a opacidade deve mudar a chave");

        let mut textured = material.clone();
        textured.textures.push(MaterialTexture {
            slot: TextureSlot::Color,
            texture_id: "tex_albedo".to_owned(),
        });
        assert_ne!(base, material_signature(Some(&textured), cfg, ext), "trocar textura deve mudar a chave");

        let mut varied = material.clone();
        varied.texture_mapping.variation = true;
        assert_ne!(base, material_signature(Some(&varied), cfg, ext), "ligar variacao deve mudar a chave");

        let cfg_anti = MaterialUploadConfig {
            global_anti_tiling: true,
            normal_strength: 1.5,
            ..cfg
        };
        assert_ne!(base, material_signature(Some(&material), cfg_anti, ext), "config global deve mudar a chave");

        // W74: numa projeção planar com textura as extensões entram na chave (entidades com painéis
        // de tamanhos diferentes não compartilham a orientação do veio); sem textura, não.
        assert_ne!(
            base,
            material_signature(Some(&textured), cfg, [1.8, 0.4, 0.018, 0.0]),
            "extensões mudam a chave"
        );
        assert_eq!(
            material_signature(Some(&material), cfg, ext),
            material_signature(Some(&material), cfg, [1.8, 0.4, 0.018, 0.0]),
            "sem textura as extensões não mudam o resultado"
        );

        let cfg_emissive = MaterialUploadConfig { emissive_scale: 2.0, ..cfg };
        assert_ne!(
            base,
            material_signature(Some(&material), cfg_emissive, ext),
            "mudar emissive_scale deve mudar a chave"
        );

        // Sem mudança de campo, a assinatura é estável (cache continua valendo).
        assert_eq!(base, material_signature(Some(&material.clone()), cfg, ext));
        assert_ne!(base, material_signature(None, cfg, ext));

        // Fatores ópticos e estendidos também diferenciam assinaturas (sem colisão no deduplicador).
        use render_core::scene::{SceneAbsorption, SceneAnisotropy, SceneOptics, SceneRipple};
        let mut sss = material.clone();
        sss.subsurface = 0.4;
        assert_ne!(base, material_signature(Some(&sss), cfg, ext), "subsurface");

        let mut ior = material.clone();
        ior.ior = Some(1.33);
        assert_ne!(base, material_signature(Some(&ior), cfg, ext), "ior");

        let mut height = material.clone();
        height.height_scale = Some(0.02);
        assert_ne!(base, material_signature(Some(&height), cfg, ext), "height_scale");

        let mut aniso = material.clone();
        aniso.anisotropy = Some(SceneAnisotropy {
            strength: 0.5,
            rotation_deg: 15.0,
        });
        assert_ne!(base, material_signature(Some(&aniso), cfg, ext), "anisotropy");

        let mut optics = material.clone();
        optics.optics = Some(SceneOptics {
            diffuse_transmission: 0.5,
            absorption: Some(SceneAbsorption {
                color: "#88ccff".to_owned(),
                distance: 1.5,
            }),
            ripple: Some(SceneRipple {
                amplitude: 0.01,
                wavelength: 0.35,
                phase: 0.25,
            }),
        });
        assert_ne!(base, material_signature(Some(&optics), cfg, ext), "optics");
    }

    #[test]
    fn chave_cache_malha_depende_do_hash_e_transform() {
        let m_id = Mat4::IDENTITY.0;
        let mut m_move = Mat4::IDENTITY.0;
        m_move[12] = 2.5;
        let k1 = mesh_cache_key("blake3:abc", &m_id);
        let k2 = mesh_cache_key("blake3:abc", &m_id);
        let k3 = mesh_cache_key("blake3:def", &m_id);
        let k4 = mesh_cache_key("blake3:abc", &m_move);
        assert_eq!(k1, k2);
        assert_ne!(k1, k3);
        assert_ne!(k1, k4);
    }
}
