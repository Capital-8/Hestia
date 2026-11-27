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
}

impl std::fmt::Display for GpuError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoAdapter => write!(f, "nenhum adaptador wgpu (hardware ou software)"),
            Self::NoDevice(message) => write!(f, "device wgpu recusado: {message}"),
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

/// Contexto de GPU do renderizador. Um por instância do serviço (`ARQUITETURA-RUST §6.1`).
pub struct GpuContext {
    /// W43: cache de pipelines do Vulkan entre execuções (`None` sem a feature ou sem pasta).
    ///
    /// Declarado antes de `device`/`instance` para ser gravado (e solto) antes deles no fim da
    /// sessão; o arquivo é escrito no `Drop` do [`PipelineCacheStore`].
    pub pipeline_cache: Option<PipelineCacheStore>,
    pub instance: wgpu::Instance,
    pub adapter: wgpu::Adapter,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub info: GpuInfo,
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
            wgpu::Backends::VULKAN | wgpu::Backends::GL
        };
        let instance = wgpu::Instance::new(descriptor);
        let adapter = request_adapter(&instance).await?;
        let info = GpuInfo::from_adapter(&adapter.get_info());
        // W43: pede o cache de pipelines só quando o adaptador oferece (Vulkan). Sem a feature o
        // dispositivo é exatamente o de antes.
        let required_features = if adapter.features().contains(wgpu::Features::PIPELINE_CACHE) {
            wgpu::Features::PIPELINE_CACHE
        } else {
            wgpu::Features::empty()
        };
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
        // Lê o arquivo do adaptador/driver (a falha vira cache vazio) e grava no fim da sessão.
        let pipeline_cache = PipelineCacheStore::create(&device, &info.name, &info.driver, crate::pipeline_cache::default_cache_dir().as_deref());
        Ok(Self {
            pipeline_cache,
            instance,
            adapter,
            device,
            queue,
            info,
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

async fn request_adapter(instance: &wgpu::Instance) -> Result<wgpu::Adapter, GpuError> {
    let high = wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        force_fallback_adapter: false,
        compatible_surface: None,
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
    fn contabilidade_de_vram_soma_textura_e_buffer() {
        // A conta é a mesma do relatório de T-V1-049 (parte de GPU), sem tocar em device.
        assert_eq!(texture_bytes_for(wgpu::TextureFormat::Rgba8Unorm, 1_920, 1_080), 1_920 * 1_080 * 4);
        assert_eq!(texture_bytes_for(wgpu::TextureFormat::Rgba16Float, 1_920, 1_080), 1_920 * 1_080 * 8);
        let working = 32 * 1024 * 1024_u64;
        assert!(working <= u64::from(PREVIEW_VRAM_TARGET_MB) * 1024 * 1024);
        assert!(working <= u64::from(PREVIEW_VRAM_LIMIT_MB) * 1024 * 1024);
    }
}
