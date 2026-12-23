//! Passe de GPU Compute Path Tracing progressivo (`G-pathtrace`).
//!
//! Executa `1 spp` (ou `N spp` na captura) por quadro sobre o BVH existente em GPU (`GpuBvh` +
//! `GpuTriSurface`), combinando GBuffer primário (PBR texturizado com jitter Halton sub-pixel) com
//! até 3 rebotes multi-bounce GGX + cosseno difuso, NEE com Sol (disco solar 0,53°), luzes
//! pontuais/spot com perfis IES, luzes de área e céu físico, acumulando em `array<vec4<f32>>` linear.

use std::sync::LazyLock;

use bytemuck::{Pod, Zeroable};

use crate::area_lights::{AreaLightsCount, GPU_AREA_LIGHT_BYTES};
use crate::frame_lights::FrameLights;
use crate::gbuffer::FrameTargets;
use crate::gpu::GpuContext;
use crate::light_tree::GPU_LIGHT_TREE_NODE_BYTES;
use crate::lights::{LightsCount, GPU_LIGHT_BYTES};
use crate::pathtrace_cpu::{
    PtPortal, PtPortalsUniform, PATHTRACE_FLAG_HAS_SKY_OCT, PATHTRACE_MAX_PORTALS, PATHTRACE_WORKGROUP_SIZE,
};
use crate::rt::tlas::{TlasGpu, TlasParamsGpu};
use crate::rt::GpuBvh;

/// Código WGSL composto para o traceador de caminhos (reutiliza BVH, luzes, área e IES).
pub static PATHTRACE_WGSL: LazyLock<String> = LazyLock::new(|| {
    format!(
        "{}\n{}\n{}\n{}\n{}\n{}",
        include_str!("rt/rt_core.wgsl"),
        include_str!("rt/veg_tlas.wgsl"),
        include_str!("shaders/lights.wgsl"),
        include_str!("shaders/area_lights.wgsl"),
        include_str!("shaders/ies.wgsl"),
        include_str!("shaders/pathtrace.wgsl"),
    )
});

/// Uniforme `PathTraceUniform` (`std140`, 224 bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct PathTraceUniform {
    pub inv_view_proj: [[f32; 4]; 4],
    /// `xyz` = câmera em mundo; `w` = `tan(θ/2)` do disco solar.
    pub camera_pos: [f32; 4],
    /// `xyz` = direção unitária do Sol; `w` = `1.0` se chão infinito ativo.
    pub sun_dir: [f32; 4],
    /// `rgb` = radiância solar linear (`E/π`); `w` = intensidade base do ambiente (`AMBIENT_STRENGTH`).
    pub sun_color: [f32; 4],
    /// `rgb` = zênite do céu; `w` = fator noturno (`0..1`).
    pub sky_zenith: [f32; 4],
    /// `rgb` = horizonte do céu; `w` = multiplicador `gi_intensity`.
    pub sky_horizon: [f32; 4],
    /// `rgb` = albedo linear do chão sintético; `w` = rugosidade do chão sintético.
    pub ground_color: [f32; 4],
    /// `x` = reservado; `y` = `(1 - daylight) * (LIGHT_NIGHT_BOOST - 1)`; `z` = teto firefly; `w` = visibilidade do céu.
    pub lighting: [f32; 4],
    /// `x` = largura, `y` = altura, `z` = índice de amostra (`0..`), `w` = `max_bounces`.
    pub counts: [u32; 4],
    /// `x` = `spp` por disparo, `y` = `reset_accum` (`0/1`), `z` = sombra solar ligada (`0/1`),
    /// `w` = bits (`1 = HAS_GLASS`, `2 = HAS_SKY_OCT`, `4 = SUB_FRUSTUM_TILE`).
    pub flags: [u32; 4],
    /// `x` = `tile_x`, `y` = `tile_y`, `z` = `tile_w`, `w` = `tile_h` (0 = quadro inteiro).
    pub tile: [u32; 4],
}

/// Visões de leitura do cache DDGI para terminação em rebatimentos difusos profundos (`>= 2`).
#[derive(Clone, Copy)]
pub struct PathTracerDdgiCache<'a> {
    pub uniform: &'a wgpu::Buffer,
    pub probe_offsets: &'a wgpu::Buffer,
    pub irradiance_view: &'a wgpu::TextureView,
    pub depth_view: &'a wgpu::TextureView,
}

/// Recursos de GPU usados numa execução do [`PathTracerPass`].
pub struct PathTracerInputs<'a> {
    pub bvh: &'a GpuBvh,
    pub tri_surfaces: &'a wgpu::Buffer,
    /// TLAS + BLAS + atlas de recorte alpha para vegetação instanciada e máscaras estáticas (`None` = vazio).
    pub tlas: Option<&'a TlasGpu>,
    pub lights: &'a FrameLights,
    pub targets: &'a FrameTargets,
    pub bent_normal_view: &'a wgpu::TextureView,
    /// Mapa octaédrico Nishita/IBL pré-filtrado (`None` usa fallback analítico de zênite/horizonte).
    pub sky_oct_view: Option<&'a wgpu::TextureView>,
    /// Cache de radiância DDGI pronto para economia em rebatimentos difusos (`None` segue sem atalho).
    pub ddgi_cache: Option<PathTracerDdgiCache<'a>>,
}

/// Ligações (grupos 0–2) do módulo `pathtrace.wgsl`, comuns à captura e à indireta da prévia parada
/// ([`crate::idle_rt`]): a mesma cena, as mesmas luzes e o mesmo céu nos dois caminhos.
pub(crate) struct PathTraceBindings {
    device: wgpu::Device,
    pub(crate) bvh_layout: wgpu::BindGroupLayout,
    pub(crate) lights_layout: wgpu::BindGroupLayout,
    pub(crate) gbuffer_layout: wgpu::BindGroupLayout,
    dummy_tlas: TlasGpu,
    portals_buf: wgpu::Buffer,
    ddgi_dummy_uniform: wgpu::Buffer,
    ddgi_dummy_offsets: wgpu::Buffer,
    sky_oct_sampler: wgpu::Sampler,
    sky_fallback_view: wgpu::TextureView,
    /// Céu exibido com nuvens para caminhos especulares (`None` = 1×1 com alfa 0, cai no mapa do IBL).
    pub(crate) sky_seen_view: Option<wgpu::TextureView>,
    /// Sombra das nuvens no chão (`None` = textura branca 1×1: sol sem nuvens).
    pub(crate) cloud_shadow_view: Option<wgpu::TextureView>,
    white_view: wgpu::TextureView,
    /// Coleta final do quadro: (irradiância + distância, normal geométrica); `None` = o traceador faz tudo.
    pub(crate) gather_views: Option<[wgpu::TextureView; 2]>,
}

/// Estado persistente do traceador de caminhos progressivo na GPU.
pub struct PathTracerPass {
    device: wgpu::Device,
    pipeline: wgpu::ComputePipeline,
    bindings: PathTraceBindings,
    uniform: wgpu::Buffer,
    /// Tamanho do quadro final a que a coleta se refere (0 = sem coleta).
    gather_target: [u32; 2],
    accum: wgpu::Buffer,
    readback: Option<(wgpu::Buffer, u64)>,
    width: u32,
    height: u32,
    accum_bytes: u64,
    samples: u32,
}

impl PathTraceBindings {
    pub(crate) fn new(gpu: &mut GpuContext) -> Self {
        let bvh_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.pathtrace.bvh"),
            entries: &[
                uniform_entry(0, std::mem::size_of::<PathTraceUniform>() as u64),
                storage_entry(1, true),
                storage_entry(2, true),
                storage_entry(3, true),
                storage_entry(4, false),
                uniform_entry(5, std::mem::size_of::<PtPortalsUniform>() as u64),
                uniform_entry(6, std::mem::size_of::<TlasParamsGpu>() as u64),
                storage_entry(7, true),
                storage_entry(8, true),
                storage_entry(9, true),
                storage_entry(10, true),
                storage_entry(11, true),
                tex_2d_array_filterable_entry(12),
                wgpu::BindGroupLayoutEntry {
                    binding: 13,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let dummy_tlas = TlasGpu::empty(gpu);
        let lights_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.pathtrace.lights"),
            entries: &[
                uniform_entry(0, std::mem::size_of::<LightsCount>() as u64),
                storage_entry_min(1, GPU_LIGHT_BYTES as u64),
                uniform_entry(2, std::mem::size_of::<AreaLightsCount>() as u64),
                storage_entry_min(3, GPU_AREA_LIGHT_BYTES as u64),
                tex_2d_array_entry(4),
                storage_entry_min(5, GPU_LIGHT_TREE_NODE_BYTES as u64),
            ],
        });
        let gbuffer_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.pathtrace.gbuffer"),
            entries: &[
                tex_2d_entry(0, wgpu::TextureSampleType::Float { filterable: false }),
                tex_2d_entry(1, wgpu::TextureSampleType::Float { filterable: false }),
                tex_2d_entry(2, wgpu::TextureSampleType::Float { filterable: false }),
                tex_2d_entry(3, wgpu::TextureSampleType::Float { filterable: false }),
                tex_2d_entry(4, wgpu::TextureSampleType::Depth),
                tex_2d_entry(5, wgpu::TextureSampleType::Float { filterable: false }),
                tex_2d_entry(6, wgpu::TextureSampleType::Float { filterable: false }),
                storage_tex_write(7, crate::gbuffer::HDR_FORMAT),
                tex_2d_entry(8, wgpu::TextureSampleType::Float { filterable: false }),
                tex_2d_entry(9, wgpu::TextureSampleType::Float { filterable: true }),
                sampler_entry(10),
                uniform_entry(11, std::mem::size_of::<crate::ddgi::DdgiUniform>() as u64),
                storage_entry_min(12, 16),
                tex_2d_entry(13, wgpu::TextureSampleType::Float { filterable: true }),
                tex_2d_entry(14, wgpu::TextureSampleType::Float { filterable: true }),
                tex_2d_entry(15, wgpu::TextureSampleType::Float { filterable: true }),
                tex_2d_entry(16, wgpu::TextureSampleType::Float { filterable: false }),
                tex_2d_entry(17, wgpu::TextureSampleType::Float { filterable: false }),
                tex_2d_entry(18, wgpu::TextureSampleType::Float { filterable: false }),
            ],
        });

        let portals_default = PtPortalsUniform::default();
        let portals_buf = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.pathtrace.portals"),
            size: std::mem::size_of::<PtPortalsUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        gpu.queue.write_buffer(&portals_buf, 0, bytemuck::bytes_of(&portals_default));
        gpu.account_buffer(std::mem::size_of::<PtPortalsUniform>() as u64);

        let sky_oct_sampler = gpu.device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.pathtrace.sky_oct.sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });
        let sky_fallback_tex = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.pathtrace.sky_fallback"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: crate::gbuffer::HDR_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let sky_fallback_view = sky_fallback_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let white = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("hestia.pathtrace.no_clouds"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        gpu.queue.write_texture(
            white.as_image_copy(),
            &[255; 4],
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(4),
                rows_per_image: Some(1),
            },
            white.size(),
        );
        let white_view = white.create_view(&wgpu::TextureViewDescriptor::default());

        let ddgi_dummy_uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.pathtrace.ddgi_dummy_uniform"),
            size: std::mem::size_of::<crate::ddgi::DdgiUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM,
            mapped_at_creation: false,
        });
        let ddgi_dummy_offsets = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.pathtrace.ddgi_dummy_offsets"),
            size: 16,
            usage: wgpu::BufferUsages::STORAGE,
            mapped_at_creation: false,
        });

        Self {
            device: gpu.device.clone(),
            bvh_layout,
            lights_layout,
            gbuffer_layout,
            dummy_tlas,
            portals_buf,
            ddgi_dummy_uniform,
            ddgi_dummy_offsets,
            sky_oct_sampler,
            sky_fallback_view,
            sky_seen_view: None,
            cloud_shadow_view: None,
            white_view,
            gather_views: None,
        }
    }

    /// Grupos 0 (BVH + TLAS + uniforme + acumulador), 1 (luzes) e 2 (G-buffer + céu + sondas).
    pub(crate) fn bind_groups(&self, inputs: &PathTracerInputs<'_>, uniform: &wgpu::Buffer, accum: &wgpu::Buffer) -> [wgpu::BindGroup; 3] {
        let tlas = inputs.tlas.unwrap_or(&self.dummy_tlas);
        let bvh_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.pathtrace.bvh.bind"),
            layout: &self.bvh_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: inputs.bvh.nodes.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: inputs.bvh.tris.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: inputs.tri_surfaces.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: accum.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: self.portals_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: tlas.params_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: tlas.veg_nodes_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: tlas.tlas_instances_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 9,
                    resource: tlas.blas_tris_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 10,
                    resource: tlas.blas_surfaces_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 11,
                    resource: tlas.alpha_uvs_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 12,
                    resource: wgpu::BindingResource::TextureView(&tlas.atlas_view),
                },
                wgpu::BindGroupEntry {
                    binding: 13,
                    resource: wgpu::BindingResource::Sampler(&tlas.atlas_sampler),
                },
            ],
        });
        let lights_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.pathtrace.lights.bind"),
            layout: &self.lights_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: inputs.lights.point_count_buffer().as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: inputs.lights.point_storage_buffer().as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: inputs.lights.area_count_buffer().as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: inputs.lights.area_storage_buffer().as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(inputs.lights.ies_view()),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: inputs.lights.light_tree_buffer().as_entire_binding(),
                },
            ],
        });
        let gbuffer_bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.pathtrace.gbuffer.bind"),
            layout: &self.gbuffer_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_albedo.view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_normal_rough.view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_material.view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(inputs.bent_normal_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_depth_view),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.sky_color.view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_ext.view),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.hdr.view),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: wgpu::BindingResource::TextureView(&inputs.targets.gbuffer_geom_normal.view),
                },
                wgpu::BindGroupEntry {
                    binding: 9,
                    resource: wgpu::BindingResource::TextureView(inputs.sky_oct_view.unwrap_or(&self.sky_fallback_view)),
                },
                wgpu::BindGroupEntry {
                    binding: 10,
                    resource: wgpu::BindingResource::Sampler(&self.sky_oct_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 11,
                    resource: inputs
                        .ddgi_cache
                        .map_or(&self.ddgi_dummy_uniform, |c| c.uniform)
                        .as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 12,
                    resource: inputs
                        .ddgi_cache
                        .map_or(&self.ddgi_dummy_offsets, |c| c.probe_offsets)
                        .as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 13,
                    resource: wgpu::BindingResource::TextureView(
                        inputs.ddgi_cache.map_or(&self.sky_fallback_view, |c| c.irradiance_view),
                    ),
                },
                wgpu::BindGroupEntry {
                    binding: 14,
                    resource: wgpu::BindingResource::TextureView(
                        inputs.ddgi_cache.map_or(&self.sky_fallback_view, |c| c.depth_view),
                    ),
                },
                wgpu::BindGroupEntry {
                    binding: 15,
                    resource: wgpu::BindingResource::TextureView(self.sky_seen_view.as_ref().unwrap_or(&self.sky_fallback_view)),
                },
                wgpu::BindGroupEntry {
                    binding: 16,
                    resource: wgpu::BindingResource::TextureView(self.cloud_shadow_view.as_ref().unwrap_or(&self.white_view)),
                },
                wgpu::BindGroupEntry {
                    binding: 17,
                    resource: wgpu::BindingResource::TextureView(self.gather_views.as_ref().map_or(&self.sky_fallback_view, |v| &v[0])),
                },
                wgpu::BindGroupEntry {
                    binding: 18,
                    resource: wgpu::BindingResource::TextureView(self.gather_views.as_ref().map_or(&self.sky_fallback_view, |v| &v[1])),
                },
            ],
        });
        [bvh_bind, lights_bind, gbuffer_bind]
    }
}

impl PathTracerPass {
    /// Cria pipeline e buffer linear de acumulação `vec4<f32>` no tamanho `(width, height)`.
    pub fn new(gpu: &mut GpuContext, width: u32, height: u32) -> Result<Self, String> {
        let width = width.max(1);
        let height = height.max(1);
        let limits = gpu.device.limits();
        // spec: vegetação 0.3.0 §2 — TLAS+BLAS+BVH+luzes exigem 12 buffers de storage por estágio.
        if limits.max_storage_buffers_per_shader_stage < 12 || limits.max_storage_textures_per_shader_stage < 1 {
            return Err("PathTracerPass: limites de storage insuficientes no dispositivo".to_owned());
        }

        let bindings = PathTraceBindings::new(gpu);

        let shader = gpu.device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.pathtrace"),
            source: wgpu::ShaderSource::Wgsl(PATHTRACE_WGSL.as_str().into()),
        });
        let pipe_layout = gpu.device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.pathtrace"),
            bind_group_layouts: &[Some(&bindings.bvh_layout), Some(&bindings.lights_layout), Some(&bindings.gbuffer_layout)],
            immediate_size: 0,
        });
        let pipeline = gpu.device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.pathtrace"),
            layout: Some(&pipe_layout),
            module: &shader,
            entry_point: Some("cs_pathtrace"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: gpu.pipeline_cache(),
        });

        let uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.pathtrace.uniform"),
            size: std::mem::size_of::<PathTraceUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        gpu.account_buffer(std::mem::size_of::<PathTraceUniform>() as u64);

        let (accum, accum_bytes) = create_accum_buffer(gpu, width, height);
        Ok(Self {
            device: gpu.device.clone(),
            pipeline,
            bindings,
            uniform,
            gather_target: [0, 0],
            accum,
            readback: None,
            width,
            height,
            accum_bytes,
            samples: 0,
        })
    }

    /// Liga o mapa do céu visto por vidros e espelhos (a vista é estável durante a vida do grafo).
    pub fn set_sky_seen_view(&mut self, view: wgpu::TextureView) {
        self.bindings.sky_seen_view = Some(view);
    }

    /// Liga o mapa de sombra das nuvens deste quadro (`None` = céu sem nuvens).
    pub fn set_cloud_shadow_view(&mut self, view: Option<wgpu::TextureView>) {
        self.bindings.cloud_shadow_view = view;
    }

    /// Usa a coleta final do quadro `(largura, altura)` como indireta difusa do primeiro ponto visível.
    /// Chame antes de [`Self::set_portals_and_rse`], que grava o tamanho no uniforme.
    pub fn set_gather(&mut self, views: [wgpu::TextureView; 2], target: [u32; 2]) {
        self.bindings.gather_views = Some(views);
        self.gather_target = target;
    }

    /// Zera a contagem progressiva (chamado imediatamente ao sair do repouso / mover câmera).
    pub fn reset(&mut self) {
        self.samples = 0;
    }

    /// Atualiza os portais de abertura usados na amostragem por importância em interiores e a meta de RSE adaptativo.
    pub fn set_portals_and_rse(&self, queue: &wgpu::Queue, portals: &[PtPortal], adaptive_rse: f32) {
        let mut uniform = PtPortalsUniform::default();
        let count = portals.len().min(PATHTRACE_MAX_PORTALS);
        uniform.counts[0] = count as u32;
        if adaptive_rse > 0.0 && adaptive_rse.is_finite() {
            uniform.counts[1] = adaptive_rse.to_bits();
        }
        uniform.counts[2] = self.gather_target[0];
        uniform.counts[3] = self.gather_target[1];
        uniform.portals[..count].copy_from_slice(&portals[..count]);
        queue.write_buffer(&self.bindings.portals_buf, 0, bytemuck::bytes_of(&uniform));
    }

    /// Atualiza os portais de abertura usados na amostragem por importância em interiores.
    pub fn set_portals(&self, queue: &wgpu::Queue, portals: &[PtPortal]) {
        self.set_portals_and_rse(queue, portals, 0.0);
    }

    /// Número de amostras acumuladas até agora.
    #[must_use]
    pub const fn samples(&self) -> u32 {
        self.samples
    }

    /// Redimensiona o buffer de acumulação se o tamanho mudou e zera amostras anteriores.
    pub fn resize(&mut self, gpu: &mut GpuContext, width: u32, height: u32) {
        let width = width.max(1);
        let height = height.max(1);
        if width == self.width && height == self.height {
            return;
        }
        let (accum, bytes) = create_accum_buffer(gpu, width, height);
        self.accum = accum;
        self.readback = None;
        self.accum_bytes = bytes;
        self.width = width;
        self.height = height;
        self.samples = 0;
    }

    /// Bytes de acumulador alocados neste passe (contabilidade do gráfico de memória).
    #[must_use]
    pub const fn buffer_bytes(&self) -> u64 {
        self.accum_bytes
    }

    /// Dispara o compute do path tracer sobre `(targets.width × targets.height)` e escreve em `targets.hdr`.
    pub fn encode(&mut self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, inputs: &PathTracerInputs<'_>, mut uniform: PathTraceUniform) {
        let reset = uniform.flags[1] != 0 || self.samples == 0;
        uniform.tile = [0, 0, self.width, self.height];
        self.encode_tile(queue, encoder, inputs, uniform, reset);
        self.finish_sample(reset);
    }

    /// Dispara uma fatia `uniform.tile` (`[offset_x, offset_y, tile_w, tile_h]`) da amostra corrente
    /// sem incrementar [`Self::samples`]; após todos os tiles da amostra, chame [`Self::finish_sample`].
    pub fn encode_tile(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        inputs: &PathTracerInputs<'_>,
        mut uniform: PathTraceUniform,
        reset: bool,
    ) {
        if reset {
            uniform.counts[2] = 0;
            uniform.flags[1] = 1;
        } else {
            uniform.counts[2] = self.samples;
            uniform.flags[1] = 0;
        }
        if inputs.sky_oct_view.is_some() {
            uniform.flags[3] |= PATHTRACE_FLAG_HAS_SKY_OCT;
        } else {
            uniform.flags[3] &= !PATHTRACE_FLAG_HAS_SKY_OCT;
        }
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));

        let [bvh_bind, lights_bind, gbuffer_bind] = self.bindings.bind_groups(inputs, &self.uniform, &self.accum);

        let tile_w = if uniform.tile[2] == 0 { self.width } else { uniform.tile[2] };
        let tile_h = if uniform.tile[3] == 0 { self.height } else { uniform.tile[3] };
        let wg_x = tile_w.div_ceil(PATHTRACE_WORKGROUP_SIZE);
        let wg_y = tile_h.div_ceil(PATHTRACE_WORKGROUP_SIZE);
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("hestia.pathtrace"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &bvh_bind, &[]);
            pass.set_bind_group(1, &lights_bind, &[]);
            pass.set_bind_group(2, &gbuffer_bind, &[]);
            pass.dispatch_workgroups(wg_x, wg_y, 1);
        }
    }

    /// Conclui a amostra atual avançando o contador [`Self::samples`] pelo número de spp deste lote.
    pub fn finish_sample(&mut self, reset: bool) {
        self.samples = if reset { 1 } else { self.samples.saturating_add(1) };
    }

    /// Conclui um lote de `spp` amostras acumuladas neste passe (captura adaptativa por blocos).
    pub fn finish_batch(&mut self, reset: bool, spp: u32) {
        let count = spp.max(1);
        self.samples = if reset { count } else { self.samples.saturating_add(count) };
    }

    /// Lê o acumulador linear `(mean.r, mean.g, mean.b, m2_luma)` do bloco atual para avaliar
    /// convergência Welford e juntar no HDR completo na CPU.
    pub fn read_accum(&mut self, queue: &wgpu::Queue) -> Result<Vec<[f32; 4]>, String> {
        let (acc, _, _) = self.read_accum_and_guides(queue)?;
        Ok(acc)
    }

    /// Lê o acumulador linear HDR + guias auxiliares AA/vidro (`albedo_rgb`, `normal_rgb`) numa única cópia GPU→CPU.
    pub fn read_accum_and_guides(&mut self, queue: &wgpu::Queue) -> Result<(Vec<[f32; 4]>, Vec<f32>, Vec<f32>), String> {
        let bytes = self.accum_bytes.max(48);
        let staging = match &self.readback {
            Some((buf, cap)) if *cap >= bytes => buf,
            _ => {
                let buf = self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("hestia.pathtrace.accum.readback"),
                    size: bytes,
                    usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
                self.readback = Some((buf, bytes));
                &self.readback.as_ref().expect("staging inserted").0
            }
        };
        let mut encoder = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.pathtrace.read_accum"),
        });
        encoder.copy_buffer_to_buffer(&self.accum, 0, staging, 0, bytes);
        queue.submit(Some(encoder.finish()));

        let slice = staging.slice(..bytes);
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx.send(res);
        });
        self.device
            .poll(wgpu::PollType::wait_indefinitely())
            .map_err(|e| format!("poll accum falhou: {e}"))?;
        rx.recv()
            .map_err(|_| "canal map_async accum fechado".to_owned())?
            .map_err(|e| format!("map_async accum falhou: {e}"))?;
        let data = slice.get_mapped_range().map_err(|e| format!("map range accum falhou: {e}"))?;
        let floats: &[[f32; 4]] = bytemuck::cast_slice(&data);
        let count = self.width as usize * self.height as usize;
        let mut out_acc = Vec::with_capacity(count);
        let mut out_alb = vec![0.0_f32; count * 3];
        let mut out_nrm = vec![0.0_f32; count * 3];
        for px in 0..count {
            let base = px * 3;
            out_acc.push(floats[base]);
            let alb_sum = floats[base + 1];
            let nrm_sum = floats[base + 2];
            let w = alb_sum[3];
            let o3 = px * 3;
            if w > 1e-6 && w.is_finite() {
                let inv = 1.0 / w;
                out_alb[o3] = (alb_sum[0] * inv).clamp(0.0, 1.0);
                out_alb[o3 + 1] = (alb_sum[1] * inv).clamp(0.0, 1.0);
                out_alb[o3 + 2] = (alb_sum[2] * inv).clamp(0.0, 1.0);
                let nx = nrm_sum[0] * inv;
                let ny = nrm_sum[1] * inv;
                let nz = nrm_sum[2] * inv;
                let len = (nx * nx + ny * ny + nz * nz).sqrt();
                if len > 1e-6 && len.is_finite() {
                    out_nrm[o3] = nx / len;
                    out_nrm[o3 + 1] = ny / len;
                    out_nrm[o3 + 2] = nz / len;
                }
            }
        }
        drop(data);
        staging.unmap();
        Ok((out_acc, out_alb, out_nrm))
    }
}

fn create_accum_buffer(gpu: &mut GpuContext, width: u32, height: u32) -> (wgpu::Buffer, u64) {
    // 3 vec4<f32> por pixel: [0] = (mean rgb, m2/marca), [1] = (albedo sum, peso), [2] = (normal sum, peso vidro).
    let bytes = u64::from(width) * u64::from(height) * 48;
    let buf = gpu.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("hestia.pathtrace.accum"),
        size: bytes.max(48),
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    gpu.account_buffer(bytes);
    (buf, bytes)
}

fn sampler_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        count: None,
    }
}

pub(crate) fn uniform_entry(binding: u32, size: u64) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: wgpu::BufferSize::new(size),
        },
        count: None,
    }
}

pub(crate) fn storage_entry(binding: u32, read_only: bool) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn storage_entry_min(binding: u32, min_bytes: u64) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true },
            has_dynamic_offset: false,
            min_binding_size: wgpu::BufferSize::new(min_bytes),
        },
        count: None,
    }
}

pub(crate) fn tex_2d_entry(binding: u32, sample_type: wgpu::TextureSampleType) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Texture {
            sample_type,
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

fn tex_2d_array_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: false },
            view_dimension: wgpu::TextureViewDimension::D2Array,
            multisampled: false,
        },
        count: None,
    }
}

fn tex_2d_array_filterable_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension: wgpu::TextureViewDimension::D2Array,
            multisampled: false,
        },
        count: None,
    }
}

pub(crate) fn storage_tex_write(binding: u32, format: wgpu::TextureFormat) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::StorageTexture {
            access: wgpu::StorageTextureAccess::WriteOnly,
            format,
            view_dimension: wgpu::TextureViewDimension::D2,
        },
        count: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wgpu::naga::front::wgsl;
    use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
    use wgpu::naga::TypeInner;

    #[test]
    fn pathtrace_shader_valida_em_naga_e_layout_casa() {
        assert_eq!(std::mem::size_of::<PathTraceUniform>(), 224);
        let module = wgsl::parse_str(&PATHTRACE_WGSL).unwrap_or_else(|e| panic!("WGSL falhou:\n{}", e.emit_to_string(&PATHTRACE_WGSL)));
        Validator::new(ValidationFlags::all(), Capabilities::empty())
            .validate(&module)
            .unwrap_or_else(|e| panic!("Naga falhou:\n{}", e.emit_to_string(&PATHTRACE_WGSL)));
        let ty = module
            .types
            .iter()
            .find_map(|(_, t)| (t.name.as_deref() == Some("PathTraceUniform")).then_some(t))
            .expect("PathTraceUniform");
        let TypeInner::Struct { members, span } = &ty.inner else {
            panic!("PathTraceUniform não é struct");
        };
        assert_eq!(*span as usize, std::mem::size_of::<PathTraceUniform>());
        assert_eq!(members.len(), 11);
    }

    #[test]
    fn portais_uniform_tem_tamanho_esperado() {
        assert_eq!(std::mem::size_of::<PtPortal>(), 64);
        assert_eq!(std::mem::size_of::<PtPortalsUniform>(), 1040);
    }
}
