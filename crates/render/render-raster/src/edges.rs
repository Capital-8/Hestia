//! Arredondamento de arestas no shader (ficha W69), estilo bevel/Enscape, sem mudar geometria.
//!
//! Este módulo produz uma textura de **normal de sombreamento curvada** a partir do GBuffer
//! (normal de sombreamento, normal geométrica octaédrica e profundidade reverse-Z). Um anel de 8
//! direções é amostrado no raio do chanfro, convertido de metros para pixels pela profundidade
//! linear e pela focal; a descontinuidade da normal geométrica detecta a aresta e o gate de
//! profundidade rejeita fundo/silhueta e outro objeto (sem halo). A iluminação passa a ler a normal
//! curvada e o chanfro pega luz como se a geometria tivesse um raio fino.
//!
//! ## Ligação no grafo (W69, rodada 2)
//!
//! O `render-service` guarda um [`EdgesPass`] no `FrameGraph` e o executa logo depois do GBuffer
//! (incluindo o chão), antes de `direct-lighting-materials`, dentro do nó `gbuffer-culling` — sem
//! entrada nova em `PASS_ORDER`/JSON. A saída entra no grupo 1, binding 8 (`gbuffer_bent_normal`)
//! do `screen.wgsl`:
//!
//! ```wgsl
//! @group(1) @binding(8) var gbuffer_bent_normal: texture_2d<f32>;
//! // ...
//! let bent = textureLoad(gbuffer_bent_normal, coord, 0);
//! let shading_normal = select(normal, bent.xyz, bent.w > 0.0);
//! ```
//!
//! Desligado (`info.z = 0`) o compute ainda sabe copiar a normal com confiança 0, mas o grafo
//! evita o dispatch: o binding do grupo 1 aponta para a própria `gbuffer.normalRough`, então imagem
//! e custo ficam idênticos ao caminho sem o efeito. O passe é determinístico (direções fixas, sem
//! ruído/tempo) e só depende do GBuffer do frame, então o TAA acumula o resultado sem cintilar.
//!
//! ## Desempenho
//!
//! Um dispatch `ceil(w/8) × ceil(h/8)` com 8 amostras por pixel. Orçamento da ficha: ≤ 0,7 ms a
//! 1280×720 (medido pelo coordenador na janela de GPU). Desligado, o shader só copia a normal.
//!
//! Valores do espelho CPU (literais) em [`crate::edges_cpu`]; o WGSL é validado por naga no
//! `tests/shader_validate.rs`.

use bytemuck::{Pod, Zeroable};

use crate::gpu::GpuContext;
use crate::params::{EDGES_LOCAL_SIZE, EDGES_RADIUS_MM_MAX};

/// Shader WGSL do compute (`shaders/edges.wgsl`).
pub const EDGES_SHADER: &str = include_str!("shaders/edges.wgsl");

/// Uniform do compute (48 B, `EdgesParams` no WGSL; o teste de naga confere).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct EdgesUniform {
    /// `(raio m, focal px, ligado, 0)`.
    pub info: [f32; 4],
    /// `(a, b)` do reverse-Z; `zw` = 0.
    pub depth: [f32; 4],
    /// `(largura, altura, 0, 0)`.
    pub size: [u32; 4],
}

/// Formato da normal curvada: `xyz` em ponto flutuante, `w` = confiança do chanfro.
pub const EDGES_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

/// O que o passe fez neste frame (estatísticas do frame).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EdgesRun {
    /// `false` quando o efeito está desligado/raio 0: o shader copia a normal (sem alterar a imagem).
    pub executed: bool,
    pub radius_mm: f32,
    pub width: u32,
    pub height: u32,
}

/// Entrada de [`EdgesPass::prepare`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EdgesPrepare {
    pub width: u32,
    pub height: u32,
    /// Raio do chanfro em mm (faixa `0…30` do contrato).
    pub radius_mm: f32,
    /// `false` = efeito desligado; o shader copia a normal e a imagem fica idêntica.
    pub enabled: bool,
    /// `(altura/2) / tan(fovY/2)`: converte o raio do mundo em pixels.
    pub focal_px: f32,
    /// `(a, b)` do reverse-Z, o mesmo do `FrameUniforms`.
    pub depth_ab: [f32; 2],
}

struct EdgesTargets {
    key: (u32, u32),
    view: wgpu::TextureView,
}

/// Passe compute do arredondamento de arestas.
pub struct EdgesPass {
    device: wgpu::Device,
    pipeline: wgpu::ComputePipeline,
    bind_layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    targets: Option<EdgesTargets>,
    run: Option<EdgesRun>,
}

impl EdgesPass {
    /// Compila o compute, cria o uniform e o alvo do tamanho da tela.
    ///
    /// O alvo nasce aqui (e não no primeiro `prepare`) porque o `texture_bind` do frame aponta
    /// para ele desde a criação do grafo; [`Self::resize`] o recria quando a tela muda.
    #[must_use]
    pub fn new(gpu: &mut GpuContext, width: u32, height: u32) -> Self {
        let device = gpu.device.clone();
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.edges"),
            source: wgpu::ShaderSource::Wgsl(crate::edges::EDGES_SHADER.into()),
        });
        let texture_entry = |binding: u32, sample_type: wgpu::TextureSampleType| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::Texture {
                sample_type,
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let bind_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.edges.layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<EdgesUniform>() as u64),
                    },
                    count: None,
                },
                texture_entry(1, wgpu::TextureSampleType::Float { filterable: false }),
                texture_entry(2, wgpu::TextureSampleType::Float { filterable: false }),
                texture_entry(3, wgpu::TextureSampleType::Depth),
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: EDGES_FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
            ],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.edges.pipeline_layout"),
            bind_group_layouts: &[Some(&bind_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.edges.pipeline"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("cs_edges"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let uniform_size = std::mem::size_of::<EdgesUniform>() as u64;
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.edges.uniform"),
            size: uniform_size,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        gpu.account_buffer(uniform_size);
        let targets = Some(Self::create_targets(gpu, (width.max(1), height.max(1))));
        Self {
            device: device.clone(),
            pipeline,
            bind_layout,
            uniform,
            targets,
            run: None,
        }
    }

    /// Recria o alvo quando a tela muda. Chamado pelo `resize` do grafo **antes** de refazer o
    /// `texture_bind` (o bind group guarda a view).
    pub fn resize(&mut self, gpu: &mut GpuContext, width: u32, height: u32) {
        let key = (width.max(1), height.max(1));
        if self.targets.as_ref().map(|targets| targets.key) != Some(key) {
            self.targets = Some(Self::create_targets(gpu, key));
            self.run = None;
        }
    }

    /// Prepara o frame: alvo para `(width, height)`, uniform e o registro do passe.
    ///
    /// `focal_px` é `(altura/2) / tan(fovY/2)`: converte o raio do mundo em pixels. `radius_mm`
    /// está na faixa do contrato (`0…30`); o pass limita defensivamente ao teto. `depth_ab` é o
    /// mesmo `(a, b)` do `FrameUniforms` (reverse-Z).
    pub fn prepare(&mut self, gpu: &mut GpuContext, prepare: EdgesPrepare) -> EdgesRun {
        let EdgesPrepare {
            width,
            height,
            radius_mm,
            enabled,
            focal_px,
            depth_ab,
        } = prepare;
        let key = (width.max(1), height.max(1));
        if self.targets.as_ref().map(|targets| targets.key) != Some(key) {
            self.targets = Some(Self::create_targets(gpu, key));
        }
        let radius_mm = if radius_mm.is_finite() {
            radius_mm.clamp(0.0, EDGES_RADIUS_MM_MAX)
        } else {
            0.0
        };
        let radius_m = radius_mm * 0.001;
        let active = enabled && radius_m > 0.0;
        let uniform = EdgesUniform {
            info: [radius_m, focal_px, if active { 1.0 } else { 0.0 }, 0.0],
            depth: [depth_ab[0], depth_ab[1], 0.0, 0.0],
            size: [key.0, key.1, 0, 0],
        };
        gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        let run = EdgesRun {
            executed: active,
            radius_mm,
            width: key.0,
            height: key.1,
        };
        self.run = Some(run);
        run
    }

    /// Grava o compute no encoder (depois de `prepare`). O grafo só chama com o efeito ligado;
    /// desligado, o binding do grupo 1 usa a normal do GBuffer e não há dispatch.
    pub fn record(&self, encoder: &mut wgpu::CommandEncoder, normal_rough: &wgpu::TextureView, geom_normal: &wgpu::TextureView, depth: &wgpu::TextureView) {
        let (Some(targets), Some(run)) = (self.targets.as_ref(), self.run) else {
            return;
        };
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.edges.bind"),
            layout: &self.bind_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(normal_rough),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(geom_normal),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(depth),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(&targets.view),
                },
            ],
        });
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("edges"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &bind, &[]);
        pass.dispatch_workgroups(run.width.div_ceil(EDGES_LOCAL_SIZE), run.height.div_ceil(EDGES_LOCAL_SIZE), 1);
    }

    /// Visão da normal curvada (`Rgba16Float`) para o `fs_direct`/`fs_ambient`. Existe desde o
    /// [`Self::new`]; o conteúdo é atualizado a cada [`Self::prepare`] + [`Self::record`].
    #[must_use]
    pub fn view(&self) -> Option<&wgpu::TextureView> {
        self.targets.as_ref().map(|targets| &targets.view)
    }

    /// Último registro de `prepare` (estatísticas do frame).
    #[must_use]
    pub fn last_run(&self) -> Option<EdgesRun> {
        self.run
    }

    /// Bytes de textura da normal curvada.
    #[must_use]
    pub fn texture_bytes(&self) -> u64 {
        self.targets
            .as_ref()
            .map_or(0, |targets| crate::gpu::texture_bytes_for(EDGES_FORMAT, targets.key.0, targets.key.1))
    }

    fn create_targets(gpu: &mut GpuContext, key: (u32, u32)) -> EdgesTargets {
        let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("edges.normal"),
            size: wgpu::Extent3d {
                width: key.0,
                height: key.1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: EDGES_FORMAT,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        gpu.texture_bytes += crate::gpu::texture_bytes_for(EDGES_FORMAT, key.0, key.1);
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        EdgesTargets { key, view }
    }
}
