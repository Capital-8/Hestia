//! Contexto de GPU do rasterizador.
//!
//! Instância, adaptador, device e fila do `wgpu` (`ARQUITETURA-RUST §2.3`). O renderizador é
//! *headless*: não cria superfície nem janela; a prévia sai por leitura de textura e o `encode`
//! acontece fora do frame time (`SPEC-POST-AA-LENTE §9.2`).
//!
//! O adaptador é escolhido por *preferência de desempenho* e, se não houver nenhum, por
//! *fallback de software* — nesse caso [`GpuInfo::is_software`] fica `true` e o relatório de
//! performance **declara** o adaptador (nunca mascara llvmpipe como GPU). Backends: Vulkan e
//! GLES no desktop; WebGPU no worker (`ARQUITETURA-RUST §4.2`).
//!
//! 0.2.8 (F1): [`GpuContext::new_with_surface`] cria o contexto **com** uma superfície nativa
//! (janela do app, sem cópia para a CPU). A superfície nasce da mesma `Instance` do adaptador
//! (adaptador com `compatible_surface`), nunca entra em pânico e `new()` continua headless.
//!
//! W43: pede `Features::PIPELINE_CACHE` só quando o adaptador a oferece e mantém o cache de
//! pipelines entre execuções (`pipeline_cache`); sem a feature, nada muda.

use crate::params::{PREVIEW_VRAM_LIMIT_MB, PREVIEW_VRAM_TARGET_MB};
use crate::pipeline_cache::PipelineCacheStore;

/// Falha ao criar o contexto de GPU.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GpuError {
    /// Nenhum adaptador compatível — nem hardware, nem software.
    NoAdapter,
    /// O adaptador apareceu, mas o device não foi concedido.
    NoDevice(String),
    /// A superfície nativa não pôde ser criada ou não oferece um formato utilizável.
    Surface(String),
}

impl std::fmt::Display for GpuError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoAdapter => write!(f, "nenhum adaptador wgpu (hardware ou software)"),
            Self::NoDevice(message) => write!(f, "device wgpu recusado: {message}"),
            Self::Surface(message) => write!(f, "superfície nativa indisponível: {message}"),
        }
    }
}

impl std::error::Error for GpuError {}

/// Identidade do adaptador usado no frame. Vai para o relatório de performance
/// (`BENCHMARK §5.5`), não para o protocolo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GpuInfo {
    pub name: String,
    pub backend: String,
    pub device_type: String,
    pub driver: String,
    pub driver_info: String,
    pub is_software: bool,
}

impl GpuInfo {
    fn from_adapter(info: &wgpu::AdapterInfo) -> Self {
        Self {
            name: info.name.clone(),
            backend: format!("{:?}", info.backend).to_lowercase(),
            device_type: format!("{:?}", info.device_type).to_lowercase(),
            driver: info.driver.clone(),
            driver_info: info.driver_info.clone(),
            is_software: info.device_type == wgpu::DeviceType::Cpu,
        }
    }
}

impl std::fmt::Display for GpuInfo {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} ({}, {}; driver {})", self.name, self.backend, self.device_type, self.driver)
    }
}

/// Handles brutos de display e janela onde a prévia desenha (0.2.8).
///
/// Quem constrói garante que os handles seguem válidos enquanto o [`GpuContext`] viver.
#[derive(Clone, Copy)]
pub struct SurfaceTarget {
    pub display: wgpu::rwh::RawDisplayHandle,
    pub window: wgpu::rwh::RawWindowHandle,
}

// SAFETY: os handles são ponteiros/IDs opacos do sistema de janelas; o contrato de
// `SurfaceTarget` obriga o criador a mantê-los válidos e a usar a conexão de display só a partir
// da thread que renderiza (o `Display*` da thread de renderização é próprio, nunca o do GTK).
unsafe impl Send for SurfaceTarget {}

/// Escolhe `(formato da swapchain, formato do view de escrita)` entre os da superfície.
///
/// O tonemap já grava sRGB codificado em `Rgba8Unorm`; escolher `Bgra8Unorm` evita a conversão
/// sRGB dupla. Se só houver variante sRGB, a swapchain usa o formato sRGB e o view de escrita é o
/// gêmeo não-sRGB (`view_formats`), o que escreve os bytes sem converter.
#[must_use]
pub fn pick_surface_format(formats: &[wgpu::TextureFormat]) -> Option<(wgpu::TextureFormat, wgpu::TextureFormat)> {
    use wgpu::TextureFormat as F;
    for wanted in [F::Bgra8Unorm, F::Rgba8Unorm] {
        if formats.contains(&wanted) {
            return Some((wanted, wanted));
        }
    }
    for (srgb, linear) in [(F::Bgra8UnormSrgb, F::Bgra8Unorm), (F::Rgba8UnormSrgb, F::Rgba8Unorm)] {
        if formats.contains(&srgb) {
            return Some((srgb, linear));
        }
    }
    None
}

/// Modo de apresentação da prévia: sempre `Fifo` (vsync). `Mailbox`/`Immediate` rodam livres
/// (milhares de quadros/s, spike F1a) e `Fifo` é o único garantido.
#[must_use]
pub const fn pick_present_mode(_available: &[wgpu::PresentMode]) -> wgpu::PresentMode {
    wgpu::PresentMode::Fifo
}

/// `Opaque` quando existe (a janela filha não compõe alfa); senão o primeiro oferecido.
#[must_use]
pub fn pick_alpha_mode(modes: &[wgpu::CompositeAlphaMode]) -> wgpu::CompositeAlphaMode {
    if modes.contains(&wgpu::CompositeAlphaMode::Opaque) {
        wgpu::CompositeAlphaMode::Opaque
    } else {
        modes.first().copied().unwrap_or(wgpu::CompositeAlphaMode::Auto)
    }
}

/// Superfície de apresentação da prévia e a configuração corrente da swapchain.
pub struct PresentSurface {
    pub surface: wgpu::Surface<'static>,
    /// Formato do view de escrita (não-sRGB).
    pub view_format: wgpu::TextureFormat,
    config: wgpu::SurfaceConfiguration,
    configured: Option<(u32, u32)>,
}

impl PresentSurface {
    /// Tamanho da swapchain configurada (`None` antes do primeiro `configure`).
    #[must_use]
    pub fn size(&self) -> Option<(u32, u32)> {
        self.configured
    }

    /// Reconfigura a swapchain para `width×height` (no máximo uma vez por tamanho; chamar com o
    /// mesmo tamanho não faz nada). Devolve `true` se reconfigurou.
    pub fn configure(&mut self, device: &wgpu::Device, width: u32, height: u32) -> bool {
        let size = (width.max(1), height.max(1));
        if self.configured == Some(size) {
            return false;
        }
        self.config.width = size.0;
        self.config.height = size.1;
        self.surface.configure(device, &self.config);
        self.configured = Some(size);
        true
    }

    /// Força a próxima chamada de [`Self::configure`] a reconfigurar (superfície `Outdated`/`Lost`).
    pub fn invalidate(&mut self) {
        self.configured = None;
    }
}

/// Contexto de GPU do renderizador. Um por instância do serviço (`ARQUITETURA-RUST §6.1`).
pub struct GpuContext {
    /// W43: cache de pipelines do Vulkan entre execuções (`None` sem a feature ou sem pasta).
    ///
    /// Declarado antes de `device`/`instance` para ser gravado (e solto) antes deles no fim da
    /// sessão; o arquivo é escrito no `Drop` do [`PipelineCacheStore`].
    pub pipeline_cache: Option<PipelineCacheStore>,
    /// Superfície nativa da prévia (0.2.8); `None` no contexto headless (`new()`).
    ///
    /// Declarada antes de `device`/`instance`: é solta antes deles.
    pub surface: Option<PresentSurface>,
    pub instance: wgpu::Instance,
    pub adapter: wgpu::Adapter,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub info: GpuInfo,
    /// `true` quando o dispositivo aceita compressão em blocos (`BC7`/`BC5`).
    pub supports_bc: bool,
    /// Bytes de textura alocados por nós do frame graph.
    pub texture_bytes: u64,
    /// Bytes de buffer alocados por uploads desta sessão.
    pub buffer_bytes: u64,
}

/// Limites pedidos ao dispositivo: o padrão do wgpu, com espaço para os alvos do G-buffer (o `ext` do
/// clearcoat/subsurface leva o total a [`crate::gbuffer::GBUFFER_BYTES_PER_SAMPLE`], acima do padrão de 32).
/// Nunca pede mais do que o adaptador oferece.
#[must_use]
pub fn raster_limits(adapter: &wgpu::Limits) -> wgpu::Limits {
    let mut limits = wgpu::Limits::default();
    limits.max_color_attachment_bytes_per_sample = limits
        .max_color_attachment_bytes_per_sample
        .max(crate::gbuffer::GBUFFER_BYTES_PER_SAMPLE.min(adapter.max_color_attachment_bytes_per_sample));
    // O módulo dos raios lê G-buffer, sondas, céu visto, nuvens e coleta: 17 texturas (o padrão é 16).
    limits.max_sampled_textures_per_shader_stage = limits
        .max_sampled_textures_per_shader_stage
        .max(24.min(adapter.max_sampled_textures_per_shader_stage));
    // Acumulador da indireta no repouso em 4K (167 MB) passa do padrão de 128 MB.
    limits.max_storage_buffer_binding_size = limits
        .max_storage_buffer_binding_size
        .max(limits.max_buffer_size.min(adapter.max_storage_buffer_binding_size));
    // TLAS + BLAS + atlas alpha da vegetação juntos ao traçador de caminhos (12 buffers de storage; padrão 8).
    // spec: vegetação 0.3.0 §2 — teto mínimo de buffers de armazenamento para instâncias TLAS no pathtrace.
    limits.max_storage_buffers_per_shader_stage = limits
        .max_storage_buffers_per_shader_stage
        .max(16.min(adapter.max_storage_buffers_per_shader_stage));
    limits
}

impl GpuContext {
    /// Cria o contexto (assíncrono, funciona no nativo e no worker web).
    pub async fn new() -> Result<Self, GpuError> {
        // B12: no worker web só `BROWSER_WEBGPU`; WebGL2 é proibido por `ARQUITETURA-RUST §4.2`.
        let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
        descriptor.backends = if cfg!(target_arch = "wasm32") {
            wgpu::Backends::BROWSER_WEBGPU
        } else {
            wgpu::Backends::from_env().unwrap_or(wgpu::Backends::VULKAN | wgpu::Backends::GL)
        };
        let instance = wgpu::Instance::new(descriptor);
        let adapter = request_adapter(&instance, None).await?;
        Self::finish(instance, adapter, None).await
    }

    /// Cria o contexto **com superfície nativa** (prévia desenhando direto na janela do app).
    ///
    /// A superfície nasce da mesma `Instance` do adaptador, que é pedido com `compatible_surface`.
    /// Sem adaptador de hardware compatível tenta o de software (llvmpipe/lavapipe) e, se também
    /// não houver, devolve [`GpuError`]: **nunca** entra em pânico (o chamador volta ao caminho
    /// por leitura de pixels ou desliga a prévia). Só Vulkan: é o que o spike F1a validou no X11.
    ///
    /// A swapchain só é configurada em [`PresentSurface::configure`] (tamanho vem da janela).
    #[cfg(not(target_arch = "wasm32"))]
    pub async fn new_with_surface(target: SurfaceTarget) -> Result<Self, GpuError> {
        let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
        descriptor.backends = wgpu::Backends::VULKAN;
        let instance = wgpu::Instance::new(descriptor);
        // SAFETY: `SurfaceTarget` documenta que os handles seguem válidos enquanto o contexto viver.
        let surface = unsafe {
            instance.create_surface_unsafe(wgpu::SurfaceTargetUnsafe::RawHandle {
                raw_display_handle: Some(target.display),
                raw_window_handle: target.window,
            })
        }
        .map_err(|error| GpuError::Surface(error.to_string()))?;
        let adapter = request_adapter(&instance, Some(&surface)).await?;
        let capabilities = surface.get_capabilities(&adapter);
        let (config_format, view_format) =
            pick_surface_format(&capabilities.formats).ok_or_else(|| GpuError::Surface(format!("nenhum formato RGBA8/BGRA8 em {:?}", capabilities.formats)))?;
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format: config_format,
            color_space: wgpu::SurfaceColorSpace::default(),
            width: 1,
            height: 1,
            present_mode: pick_present_mode(&capabilities.present_modes),
            desired_maximum_frame_latency: 2,
            alpha_mode: pick_alpha_mode(&capabilities.alpha_modes),
            view_formats: if config_format == view_format { Vec::new() } else { vec![view_format] },
        };
        let present = PresentSurface {
            surface,
            view_format,
            config,
            configured: None,
        };
        Self::finish(instance, adapter, Some(present)).await
    }

    /// Variante bloqueante de [`Self::new_with_surface`].
    #[cfg(not(target_arch = "wasm32"))]
    pub fn new_with_surface_blocking(target: SurfaceTarget) -> Result<Self, GpuError> {
        pollster::block_on(Self::new_with_surface(target))
    }

    async fn finish(instance: wgpu::Instance, adapter: wgpu::Adapter, surface: Option<PresentSurface>) -> Result<Self, GpuError> {
        let info = GpuInfo::from_adapter(&adapter.get_info());
        // W43: pede o cache de pipelines só quando o adaptador oferece (Vulkan). Sem a feature o
        // dispositivo é exatamente o de antes.
        let mut required_features = wgpu::Features::empty();
        if adapter.features().contains(wgpu::Features::PIPELINE_CACHE) {
            required_features |= wgpu::Features::PIPELINE_CACHE;
        }
        let supports_bc = adapter.features().contains(wgpu::Features::TEXTURE_COMPRESSION_BC);
        if supports_bc {
            required_features |= wgpu::Features::TEXTURE_COMPRESSION_BC;
        }
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("hestia-raster"),
                required_features,
                required_limits: raster_limits(&adapter.limits()),
                experimental_features: wgpu::ExperimentalFeatures::disabled(),
                memory_hints: wgpu::MemoryHints::Performance,
                trace: wgpu::Trace::Off,
            })
            .await
            .map_err(|error| GpuError::NoDevice(error.to_string()))?;
        // Lê o arquivo do diretório de dados (versão do app + adaptador + driver) e grava no fim da
        // sessão; a falha vira cache vazio e o comportamento segue o de hoje.
        let cache_dir = crate::pipeline_cache::default_app_cache_dir();
        let pipeline_cache = PipelineCacheStore::create_versioned(&device, &info.name, &info.driver, env!("CARGO_PKG_VERSION"), cache_dir.as_deref());
        Ok(Self {
            pipeline_cache,
            surface,
            instance,
            adapter,
            device,
            queue,
            info,
            supports_bc,
            texture_bytes: 0,
            buffer_bytes: 0,
        })
    }

    /// Handle do cache de pipelines para os descritores que aceitam `cache` (W43).
    ///
    /// Os pipelines das nuvens e do céu já o usam; os demais passes podem adotá-lo sem mudar o
    /// contrato. `None` quando o adaptador não oferece `PIPELINE_CACHE`.
    #[must_use]
    pub fn pipeline_cache(&self) -> Option<&wgpu::PipelineCache> {
        self.pipeline_cache.as_ref().map(PipelineCacheStore::handle)
    }

    /// Variante bloqueante para o sidecar nativo e para os testes/benchmarks.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn new_blocking() -> Result<Self, GpuError> {
        pollster::block_on(Self::new())
    }

    /// Registra uma alocação de textura e devolve os bytes (estimativa própria, não VRAM do driver).
    pub fn account_texture(&mut self, format: wgpu::TextureFormat, width: u32, height: u32) -> u64 {
        let bytes = texture_bytes_for(format, width, height);
        self.texture_bytes += bytes;
        bytes
    }

    /// Registra uma alocação de buffer.
    pub fn account_buffer(&mut self, bytes: u64) {
        self.buffer_bytes += bytes;
    }

    /// Working set de GPU estimado (texturas + buffers sob nosso controle).
    #[must_use]
    pub fn working_set_bytes(&self) -> u64 {
        self.texture_bytes + self.buffer_bytes
    }

    /// Working set em MiB, arredondado para cima.
    #[must_use]
    pub fn working_set_mib(&self) -> u64 {
        self.working_set_bytes().div_ceil(1024 * 1024)
    }

    /// `true` quando o working set está dentro do alvo de 512 MB (`ARQUITETURA-RUST §8.1`).
    #[must_use]
    pub fn within_target(&self) -> bool {
        self.working_set_mib() <= u64::from(PREVIEW_VRAM_TARGET_MB)
    }

    /// `true` quando o working set está dentro do limite de 1,0 GB (`ARQUITETURA-RUST §8.1`).
    #[must_use]
    pub fn within_limit(&self) -> bool {
        self.working_set_mib() <= u64::from(PREVIEW_VRAM_LIMIT_MB)
    }

    /// Libera o mapeamento e processa os callbacks pendentes do device.
    pub fn poll(&self) {
        self.device.poll(wgpu::PollType::wait_indefinitely()).ok();
    }
}

/// Adaptador de alto desempenho; sem ele, o de software. Com `surface`, só adaptadores que
/// conseguem apresentar nela (`compatible_surface`).
async fn request_adapter(instance: &wgpu::Instance, surface: Option<&wgpu::Surface<'_>>) -> Result<wgpu::Adapter, GpuError> {
    let high = wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        force_fallback_adapter: false,
        compatible_surface: surface,
        apply_limit_buckets: false,
    };
    if let Ok(adapter) = instance.request_adapter(&high).await {
        return Ok(adapter);
    }
    let fallback = wgpu::RequestAdapterOptions {
        force_fallback_adapter: true,
        ..high
    };
    instance.request_adapter(&fallback).await.map_err(|_| GpuError::NoAdapter)
}

/// Bytes de uma textura 2D sem mips, derivados do `block_copy_size` do formato.
#[must_use]
pub fn texture_bytes_for(format: wgpu::TextureFormat, width: u32, height: u32) -> u64 {
    u64::from(width) * u64::from(height) * u64::from(format.block_copy_size(None).unwrap_or(4))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formato_da_superficie_evita_srgb_duplo() {
        use wgpu::TextureFormat as F;
        // Caso do spike (RADV): `Bgra8UnormSrgb` e `Bgra8Unorm` -> o não-sRGB, sem view extra.
        assert_eq!(pick_surface_format(&[F::Bgra8UnormSrgb, F::Bgra8Unorm]), Some((F::Bgra8Unorm, F::Bgra8Unorm)));
        assert_eq!(pick_surface_format(&[F::Rgba8Unorm, F::Rgba8UnormSrgb]), Some((F::Rgba8Unorm, F::Rgba8Unorm)));
        // Só sRGB: a swapchain sRGB escreve por um view não-sRGB (bytes sem conversão).
        assert_eq!(pick_surface_format(&[F::Bgra8UnormSrgb]), Some((F::Bgra8UnormSrgb, F::Bgra8Unorm)));
        assert_eq!(pick_surface_format(&[F::Rgba8UnormSrgb]), Some((F::Rgba8UnormSrgb, F::Rgba8Unorm)));
        // Nenhum formato utilizável: erro, não pânico.
        assert_eq!(pick_surface_format(&[F::Rgba16Float]), None);
        assert_eq!(pick_surface_format(&[]), None);
    }

    #[test]
    fn apresentacao_e_sempre_fifo_e_alfa_opaco_quando_existe() {
        use wgpu::{CompositeAlphaMode as A, PresentMode as P};
        assert_eq!(pick_present_mode(&[P::Mailbox, P::Immediate, P::Fifo]), P::Fifo);
        assert_eq!(pick_alpha_mode(&[A::Inherit, A::Opaque]), A::Opaque);
        assert_eq!(pick_alpha_mode(&[A::PreMultiplied]), A::PreMultiplied);
        assert_eq!(pick_alpha_mode(&[]), A::Auto);
    }

    #[test]
    fn contabilidade_de_vram_soma_textura_e_buffer() {
        // A conta é a mesma do relatório de T-V1-049 (parte de GPU), sem tocar em device.
        assert_eq!(texture_bytes_for(wgpu::TextureFormat::Rgba8Unorm, 1_920, 1_080), 1_920 * 1_080 * 4);
        assert_eq!(texture_bytes_for(wgpu::TextureFormat::Rgba16Float, 1_920, 1_080), 1_920 * 1_080 * 8);
        let working = 32 * 1024 * 1024_u64;
        assert!(working <= u64::from(PREVIEW_VRAM_TARGET_MB) * 1024 * 1024);
        assert!(working <= u64::from(PREVIEW_VRAM_LIMIT_MB) * 1024 * 1024);
    }
}
