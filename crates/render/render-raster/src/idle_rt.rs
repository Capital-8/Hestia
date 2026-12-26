//! Indireta por raio da prévia **parada**: coleta final difusa (meia resolução, filtrada) e reflexo
//! especular por pixel sobre o BVH da cena, com as mesmas funções do traceador da captura.
//!
//! A prévia em movimento continua em DDGI + SSR; com a câmera parada este passe substitui, aos poucos, a
//! parcela difusa das sondas e o reflexo de tela, que são aproximações (8 sondas por ponto; nada fora da
//! tela). Não liga o path tracing progressivo da captura (`PlanoRepouso::use_path_tracer` segue falso) e
//! não põe grão na imagem: a difusa só é lida depois do filtro à-trous.

use std::sync::LazyLock;

use crate::gbuffer::{FrameTargets, HDR_FORMAT};
use crate::gpu::GpuContext;
use crate::pathtrace::{storage_entry, storage_tex_write, tex_2d_entry, PathTraceBindings, PathTraceUniform, PathTracerInputs, PATHTRACE_WGSL};
use crate::pathtrace_cpu::PATHTRACE_FLAG_HAS_SKY_OCT;

/// Código WGSL composto: módulo da captura + pontos de entrada do repouso.
pub static IDLE_RT_WGSL: LazyLock<String> = LazyLock::new(|| format!("{}\n{}", PATHTRACE_WGSL.as_str(), include_str!("shaders/idle_rt.wgsl")));

/// Lado do bloco varrido: um pixel por bloco e por quadro (1/16 da tela).
pub const IDLE_RT_BLOCK: u32 = 4;
/// Lado da célula da coleta difusa.
pub const IDLE_RT_CELL: u32 = 2;
/// Varreduras da tela até o passe encerrar (24 raios difusos por célula, 6 reflexos por pixel).
// fonte: calibração Casa Vitrine (2026-12-15) — a prévia parada tem 256 quadros; em 720p fecha em 96.
pub const IDLE_RT_MAX_SWEEPS: u32 = 96;
/// Quadros que o passe pode usar do repouso (o resto fica para a média temporal assentar).
// fonte: calibração Casa Vitrine (2026-12-15) — 256 quadros de repouso menos 32 de acomodação.
pub const IDLE_RT_MAX_FRAMES: u32 = 224;
/// Pixels cobertos por quadro: telas maiores dividem a varredura em fatias, para a placa que também desenha a
/// área de trabalho nunca receber um quadro longo.
// fonte: calibração Casa Vitrine (2026-12-15) — 1280×720 numa fatia só.
pub const IDLE_RT_PIXELS_PER_FRAME: u32 = 1280 * 720;

/// Fatias por varredura para uma tela `(w, h)`.
#[must_use]
pub const fn idle_rt_slices(width: u32, height: u32) -> u32 {
    let slices = (width * height).div_ceil(IDLE_RT_PIXELS_PER_FRAME);
    if slices == 0 {
        1
    } else {
        slices
    }
}

/// Varreduras completas que cabem no repouso para uma tela `(w, h)`.
#[must_use]
pub const fn idle_rt_sweeps(width: u32, height: u32) -> u32 {
    let fit = IDLE_RT_MAX_FRAMES / idle_rt_slices(width, height);
    if fit < IDLE_RT_MAX_SWEEPS {
        fit
    } else {
        IDLE_RT_MAX_SWEEPS
    }
}

/// Tamanho em células da difusa para uma tela `(w, h)`.
#[must_use]
pub const fn idle_rt_cells(width: u32, height: u32) -> (u32, u32) {
    (width.div_ceil(IDLE_RT_CELL), height.div_ceil(IDLE_RT_CELL))
}

/// Bytes do acumulador (especular em resolução cheia + difusa em células).
#[must_use]
pub const fn idle_rt_accum_bytes(width: u32, height: u32) -> u64 {
    let (cw, ch) = idle_rt_cells(width, height);
    (width as u64 * height as u64 + cw as u64 * ch as u64) * 16
}

/// Palavras de um registro do traço próprio (dono + 3 superfícies × 4); 1 registro a cada 2 pixels.
pub const IDLE_RT_FILL_RECORD_WORDS: u64 = 13;

/// Bytes da guia de superfícies (4 palavras por pixel + 2 por célula difusa) e da memória do traço próprio.
#[must_use]
pub const fn idle_rt_guide_bytes(width: u32, height: u32) -> u64 {
    let (cw, ch) = idle_rt_cells(width, height);
    let px = width as u64 * height as u64;
    (px * 4 + cw as u64 * ch as u64 * 2 + (if px >= 2 { px / 2 } else { 1 }) * IDLE_RT_FILL_RECORD_WORDS) * 4
}

/// Pipelines do passe, compiláveis fora da linha do quadro.
pub struct IdleRtPipelines {
    bindings: PathTraceBindings,
    out_layout: wgpu::BindGroupLayout,
    trace: wgpu::ComputePipeline,
    filters: [wgpu::ComputePipeline; 5],
    spec_filters: [wgpu::ComputePipeline; 4],
    clear: wgpu::ComputePipeline,
    resolve: wgpu::ComputePipeline,
    surface_resolve: wgpu::ComputePipeline,
}

impl IdleRtPipelines {
    fn compile(device: &wgpu::Device, bindings: PathTraceBindings, cache: Option<wgpu::PipelineCache>) -> Self {
        let out_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.idle_rt.out"),
            entries: &[
                storage_tex_write(0, HDR_FORMAT),
                storage_tex_write(1, HDR_FORMAT),
                tex_2d_entry(2, wgpu::TextureSampleType::Float { filterable: false }),
                storage_tex_write(3, HDR_FORMAT),
                storage_entry(4, false),
                tex_2d_entry(5, wgpu::TextureSampleType::Float { filterable: false }),
            ],
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.idle_rt"),
            source: wgpu::ShaderSource::Wgsl(IDLE_RT_WGSL.as_str().into()),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.idle_rt"),
            bind_group_layouts: &[
                Some(&bindings.bvh_layout),
                Some(&bindings.lights_layout),
                Some(&bindings.gbuffer_layout),
                Some(&out_layout),
            ],
            immediate_size: 0,
        });
        let pipeline = |entry: &str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: Some(&layout),
                module: &shader,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: cache.as_ref(),
            })
        };
        let trace = pipeline("cs_idle_trace");
        let filters = [
            "cs_idle_filter",
            "cs_idle_filter_2",
            "cs_idle_filter_4",
            "cs_idle_filter_8",
            "cs_idle_filter_16",
        ]
        .map(pipeline);
        let spec_filters = [
            "cs_idle_spec_filter_1",
            "cs_idle_spec_filter_2",
            "cs_idle_spec_filter_4",
            "cs_idle_spec_filter_8",
        ]
        .map(pipeline);
        let clear = pipeline("cs_idle_clear");
        let resolve = pipeline("cs_idle_resolve");
        let surface_resolve = pipeline("cs_idle_surface_resolve");
        Self {
            bindings,
            out_layout,
            trace,
            filters,
            spec_filters,
            clear,
            resolve,
            surface_resolve,
        }
    }
}

/// A linha de compilação terminou sem entregar os pipelines.
#[derive(Debug)]
pub struct IdleRtCompileLost;

/// Compilação em andamento (`poll` devolve os pipelines uma vez, quando ficam prontos).
pub struct IdleRtCompile {
    rx: Option<std::sync::mpsc::Receiver<IdleRtPipelines>>,
}

impl IdleRtCompile {
    /// Pipelines prontos, sem esperar; `Err` se a linha de compilação caiu.
    ///
    /// # Errors
    /// A linha de compilação terminou sem entregar.
    pub fn poll(&mut self) -> Result<Option<IdleRtPipelines>, IdleRtCompileLost> {
        let Some(rx) = self.rx.as_ref() else {
            return Err(IdleRtCompileLost);
        };
        match rx.try_recv() {
            Ok(p) => {
                self.rx = None;
                Ok(Some(p))
            }
            Err(std::sync::mpsc::TryRecvError::Empty) => Ok(None),
            Err(std::sync::mpsc::TryRecvError::Disconnected) => Err(IdleRtCompileLost),
        }
    }
}

/// Passe da indireta por raio no repouso.
pub struct IdleRtPass {
    device: wgpu::Device,
    bindings: PathTraceBindings,
    out_layout: wgpu::BindGroupLayout,
    trace: wgpu::ComputePipeline,
    filters: [wgpu::ComputePipeline; 5],
    spec_filters: [wgpu::ComputePipeline; 4],
    clear: wgpu::ComputePipeline,
    resolve: wgpu::ComputePipeline,
    surface_resolve: wgpu::ComputePipeline,
    uniform: wgpu::Buffer,
    accum: wgpu::Buffer,
    /// Superfície dona de cada média (`idle_rt.wgsl::idle_guide`).
    guide: wgpu::Buffer,
    spec_view: wgpu::TextureView,
    /// `[0]` = traço especular cru; `[1]`/`[2]` = pingue-pongue do filtro especular (`[2]` é a saída).
    opaque_views: [wgpu::TextureView; 3],
    /// `[0]` = coleta crua; `[1]`/`[2]` = pingue-pongue do filtro (`[2]` é a saída).
    diff_views: [wgpu::TextureView; 3],
    /// Entrega do quadro em resolução cheia: `[0]` = irradiância, `[1]` = reflexo opaco.
    resolved_views: [wgpu::TextureView; 2],
    width: u32,
    height: u32,
    bytes: u64,
    /// Varreduras completas e fatia corrente.
    frame: u32,
    slice: u32,
    /// Quadros desde o início deste repouso (sequência das direções traçadas na entrega).
    still_frame: u32,
    key: Option<u64>,
    dirty: bool,
}

fn texture_entry(binding: u32, view: &wgpu::TextureView) -> wgpu::BindGroupEntry<'_> {
    wgpu::BindGroupEntry {
        binding,
        resource: wgpu::BindingResource::TextureView(view),
    }
}

impl IdleRtPass {
    /// Cria o passe no tamanho interno da prévia.
    ///
    /// # Errors
    /// Acumulador maior que o limite de ligação do dispositivo (a prévia segue só com DDGI + SSR).
    pub fn new(gpu: &mut GpuContext, width: u32, height: u32) -> Result<Self, String> {
        let bindings = PathTraceBindings::new(gpu);
        let pipelines = IdleRtPipelines::compile(&gpu.device, bindings, gpu.pipeline_cache().cloned());
        Self::with_pipelines(gpu, pipelines, width, height)
    }

    /// Começa a compilar os pipelines numa linha própria: o primeiro uso de um código novo leva segundos no
    /// driver e não pode cair dentro de um quadro da prévia.
    #[must_use]
    pub fn compile_in_background(gpu: &mut GpuContext) -> IdleRtCompile {
        let device = gpu.device.clone();
        let cache = gpu.pipeline_cache().cloned();
        let bindings = PathTraceBindings::new(gpu);
        let (tx, rx) = std::sync::mpsc::channel();
        // Na web não há linhas (os recursos da GPU não saem da principal): compila aqui mesmo, em sequência, e o
        // primeiro `poll` já entrega.
        #[cfg(target_arch = "wasm32")]
        let started = tx.send(IdleRtPipelines::compile(&device, bindings, cache)).is_ok();
        #[cfg(not(target_arch = "wasm32"))]
        let started = std::thread::Builder::new()
            .name("hestia-idle-rt-compile".into())
            .spawn(move || {
                let _ = tx.send(IdleRtPipelines::compile(&device, bindings, cache));
            })
            .is_ok();
        IdleRtCompile { rx: started.then_some(rx) }
    }

    /// Cria o passe com pipelines já compilados (alvos e memória do tamanho pedido).
    ///
    /// # Errors
    /// Acumulador maior que o limite de ligação do dispositivo (a prévia segue só com DDGI + SSR).
    pub fn with_pipelines(gpu: &mut GpuContext, pipelines: IdleRtPipelines, width: u32, height: u32) -> Result<Self, String> {
        let (width, height) = (width.max(1), height.max(1));
        let accum_bytes = idle_rt_accum_bytes(width, height);
        let limits = gpu.device.limits();
        if accum_bytes > limits.max_storage_buffer_binding_size
            || idle_rt_guide_bytes(width, height) > limits.max_storage_buffer_binding_size
            || limits.max_storage_textures_per_shader_stage < 4
            || limits.max_storage_buffers_per_shader_stage < 8
        {
            return Err(format!("IdleRtPass: {accum_bytes} B não cabem no limite do dispositivo"));
        }
        let IdleRtPipelines {
            bindings,
            out_layout,
            trace,
            filters,
            spec_filters,
            clear,
            resolve,
            surface_resolve,
        } = pipelines;
        let uniform_bytes = std::mem::size_of::<PathTraceUniform>() as u64;
        let uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.idle_rt.uniform"),
            size: uniform_bytes,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let accum = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.idle_rt.accum"),
            size: accum_bytes,
            usage: wgpu::BufferUsages::STORAGE,
            mapped_at_creation: false,
        });
        let guide_bytes = idle_rt_guide_bytes(width, height);
        let guide = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.idle_rt.guide"),
            size: guide_bytes,
            usage: wgpu::BufferUsages::STORAGE,
            mapped_at_creation: false,
        });
        let target = |label: &str, w: u32, h: u32| {
            gpu.device
                .create_texture(&wgpu::TextureDescriptor {
                    label: Some(label),
                    size: wgpu::Extent3d {
                        width: w,
                        height: h,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: wgpu::TextureDimension::D2,
                    format: HDR_FORMAT,
                    usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
                    view_formats: &[],
                })
                .create_view(&wgpu::TextureViewDescriptor::default())
        };
        let (cw, ch) = idle_rt_cells(width, height);
        let spec_view = target("hestia.idle_rt.specular", width, height);
        let opaque_views = [0, 1, 2].map(|_| target("hestia.idle_rt.opaque", width, height));
        let diff_views = [0, 1, 2].map(|_| target("hestia.idle_rt.diffuse", cw, ch));
        let resolved_views = [0, 1].map(|_| target("hestia.idle_rt.resolved", width, height));
        let bytes = u64::from(width) * u64::from(height) * 48 + u64::from(cw) * u64::from(ch) * 24;
        gpu.account_buffer(accum_bytes + guide_bytes + uniform_bytes);
        Ok(Self {
            device: gpu.device.clone(),
            bindings,
            out_layout,
            trace,
            filters,
            spec_filters,
            clear,
            resolve,
            surface_resolve,
            uniform,
            accum,
            guide,
            spec_view,
            opaque_views,
            diff_views,
            resolved_views,
            width,
            height,
            bytes,
            frame: 0,
            slice: 0,
            still_frame: 0,
            key: None,
            dirty: false,
        })
    }

    /// `true` se o passe foi criado para este tamanho interno.
    #[must_use]
    pub const fn matches(&self, width: u32, height: u32) -> bool {
        self.width == width && self.height == height
    }

    /// Liga o mapa do céu visto por vidros e espelhos.
    pub fn set_sky_seen_view(&mut self, view: wgpu::TextureView) {
        self.bindings.sky_seen_view = Some(view);
    }

    /// Liga o mapa de sombra das nuvens deste quadro (`None` = céu sem nuvens).
    pub fn set_cloud_shadow_view(&mut self, view: Option<wgpu::TextureView>) {
        self.bindings.cloud_shadow_view = view;
    }

    /// Reflexo da lâmina da frente (vidro/água): `rgb` = radiância, `a` = distância da câmera (0 = nada).
    #[must_use]
    pub const fn glass_view(&self) -> &wgpu::TextureView {
        &self.spec_view
    }

    /// Reflexo opaco resolvido para a superfície de cada pixel deste quadro (também atrás de vidro).
    #[must_use]
    pub const fn opaque_view(&self) -> &wgpu::TextureView {
        &self.resolved_views[1]
    }

    /// Irradiância difusa resolvida por pixel: `rgb` = `E/π`, `a` = amostras + 16 × peso do reflexo traçado.
    #[must_use]
    pub const fn diffuse_view(&self) -> &wgpu::TextureView {
        &self.resolved_views[0]
    }

    /// Bytes das texturas (contabilidade de memória).
    #[must_use]
    pub const fn texture_bytes(&self) -> u64 {
        self.bytes
    }

    /// Varreduras completas do repouso atual.
    #[must_use]
    pub const fn frames(&self) -> u32 {
        self.frame
    }

    /// `true` enquanto a indireta do repouso atual ainda acumula.
    #[must_use]
    pub const fn settling(&self) -> bool {
        self.key.is_some() && self.frame < idle_rt_sweeps(self.width, self.height)
    }

    fn out_bind(&self, out: usize, input: usize) -> wgpu::BindGroup {
        self.bind_targets(
            "hestia.idle_rt.out",
            &self.diff_views[out],
            &self.diff_views[input],
            &self.opaque_views[0],
            &self.opaque_views[2],
        )
    }

    fn spec_out_bind(&self, out: usize, input: usize) -> wgpu::BindGroup {
        self.bind_targets(
            "hestia.idle_rt.spec_out",
            &self.diff_views[0],
            &self.opaque_views[input],
            &self.opaque_views[out],
            &self.diff_views[2],
        )
    }

    fn resolved_bind(&self) -> wgpu::BindGroup {
        self.bind_targets(
            "hestia.idle_rt.resolved",
            &self.resolved_views[0],
            &self.diff_views[2],
            &self.resolved_views[1],
            &self.opaque_views[2],
        )
    }

    fn bind_targets(
        &self,
        label: &str,
        diffuse_out: &wgpu::TextureView,
        filter_in: &wgpu::TextureView,
        opaque_out: &wgpu::TextureView,
        spec_in: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some(label),
            layout: &self.out_layout,
            entries: &[
                texture_entry(0, &self.spec_view),
                texture_entry(1, diffuse_out),
                texture_entry(2, filter_in),
                texture_entry(3, opaque_out),
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: self.guide.as_entire_binding(),
                },
                texture_entry(5, spec_in),
            ],
        })
    }

    /// Traça mais uma fatia e refiltra a difusa. `key` identifica câmera + cena + luz: se mudar, recomeça.
    pub fn encode(&mut self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, inputs: &PathTracerInputs<'_>, mut uniform: PathTraceUniform, key: u64) {
        if self.key != Some(key) {
            self.key = Some(key);
            self.frame = 0;
            self.slice = 0;
            self.still_frame = 0;
        }
        let tracing = self.frame < idle_rt_sweeps(self.width, self.height);
        uniform.counts = [self.width, self.height, self.frame, 1];
        // Linhas de grupos (8 blocos) da fatia deste quadro.
        let slices = idle_rt_slices(self.width, self.height);
        let rows = self.height.div_ceil(8 * IDLE_RT_BLOCK);
        let (row0, row1) = (rows * self.slice / slices, rows * (self.slice + 1) / slices);
        uniform.tile = [self.still_frame, row0 * 8, u32::from(!tracing), 0];
        self.still_frame = self.still_frame.wrapping_add(1);
        if inputs.sky_oct_view.is_some() {
            uniform.flags[3] |= PATHTRACE_FLAG_HAS_SKY_OCT;
        }
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        let base = self.bindings.bind_groups(inputs, &self.uniform, &self.accum);
        let (cw, ch) = idle_rt_cells(self.width, self.height);
        let block = 8 * IDLE_RT_BLOCK;
        let mut run = |label: &str, pipeline: &wgpu::ComputePipeline, out: wgpu::BindGroup, groups: (u32, u32)| {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some(label),
                timestamp_writes: None,
            });
            pass.set_pipeline(pipeline);
            for (slot, bind) in (0..).zip(&base) {
                pass.set_bind_group(slot, bind, &[]);
            }
            pass.set_bind_group(3, &out, &[]);
            pass.dispatch_workgroups(groups.0, groups.1, 1);
        };
        let full = (self.width.div_ceil(8), self.height.div_ceil(8));
        self.dirty = true;
        let mut closed = false;
        if tracing {
            run("idle-rt-trace", &self.trace, self.out_bind(0, 2), (self.width.div_ceil(block), row1 - row0));
            self.slice += 1;
            closed = self.slice >= slices;
        }
        if closed {
            self.slice = 0;
            // Varredura fechada: filtra a difusa (0 → 2 → 1 → 2 → 1 → 2) e o especular (0 → 1 → 2 → 1 → 2).
            for (filter, (input, out)) in self.filters.iter().zip([(0, 2), (2, 1), (1, 2), (2, 1), (1, 2)]) {
                run("idle-rt-filter", filter, self.out_bind(out, input), (cw.div_ceil(8), ch.div_ceil(8)));
            }
            for (filter, (input, out)) in self.spec_filters.iter().zip([(0, 1), (1, 2), (2, 1), (1, 2)]) {
                run("idle-rt-spec-filter", filter, self.spec_out_bind(out, input), full);
            }
            self.frame += 1;
        }
        // O jitter muda a superfície de cada pixel a cada quadro: a entrega é refeita mesmo com a coleta fechada.
        run("idle-rt-surface-resolve", &self.surface_resolve, self.resolved_bind(), full);
    }

    /// Coleta difusa completa de um quadro parado, para a captura: `samples` por célula, filtro e reamostragem.
    ///
    /// Submete em fatias curtas (nunca perto do limite de tempo do driver); `keep_going` é consultado entre
    /// elas. Devolve `[irradiância + distância, normal]` ou `None` se foi interrompida.
    pub fn gather_still(
        &mut self,
        queue: &wgpu::Queue,
        inputs: &PathTracerInputs<'_>,
        mut uniform: PathTraceUniform,
        samples: u32,
        keep_going: &mut dyn FnMut() -> bool,
    ) -> Option<[wgpu::TextureView; 2]> {
        uniform.tile = [0, 0, self.width, self.height];
        uniform.flags[1] = 1;
        if inputs.sky_oct_view.is_some() {
            uniform.flags[3] |= PATHTRACE_FLAG_HAS_SKY_OCT;
        }
        let base = self.bindings.bind_groups(inputs, &self.uniform, &self.accum);
        let block = 8 * IDLE_RT_BLOCK;
        // Um quadro do passe visita uma das 4 células de cada bloco.
        for frame in 0..samples.max(1) * 4 {
            // Uma fatia por vez na fila: a área de trabalho do usuário desenha entre elas.
            self.device.poll(wgpu::PollType::wait_indefinitely()).ok()?;
            if !keep_going() {
                return None;
            }
            uniform.counts = [self.width, self.height, frame, 1];
            self.submit_still(
                queue,
                &base,
                &uniform,
                &self.trace,
                self.out_bind(0, 2),
                (self.width.div_ceil(block), self.height.div_ceil(block)),
            );
        }
        let (cw, ch) = idle_rt_cells(self.width, self.height);
        for (filter, (input, out)) in self.filters.iter().zip([(0, 2), (2, 1), (1, 2), (2, 1), (1, 2)]) {
            self.submit_still(queue, &base, &uniform, filter, self.out_bind(out, input), (cw.div_ceil(8), ch.div_ceil(8)));
        }
        let full = (self.width.div_ceil(8), self.height.div_ceil(8));
        self.submit_still(queue, &base, &uniform, &self.resolve, self.out_bind(0, 2), full);
        self.key = None;
        self.frame = 0;
        Some([self.spec_view.clone(), self.opaque_views[0].clone()])
    }

    fn submit_still(
        &self,
        queue: &wgpu::Queue,
        base: &[wgpu::BindGroup; 3],
        uniform: &PathTraceUniform,
        pipeline: &wgpu::ComputePipeline,
        out: wgpu::BindGroup,
        groups: (u32, u32),
    ) {
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(uniform));
        let mut encoder = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.gather_still"),
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("gather-still"),
                timestamp_writes: None,
            });
            pass.set_pipeline(pipeline);
            for (slot, bind) in (0..).zip(base) {
                pass.set_bind_group(slot, bind, &[]);
            }
            pass.set_bind_group(3, &out, &[]);
            pass.dispatch_workgroups(groups.0, groups.1, 1);
        }
        queue.submit(Some(encoder.finish()));
    }

    /// Saiu do repouso: apaga os alvos uma vez para a composição voltar a DDGI + SSR no mesmo quadro.
    pub fn release(&mut self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, inputs: &PathTracerInputs<'_>, mut uniform: PathTraceUniform) {
        self.key = None;
        self.frame = 0;
        self.slice = 0;
        if !self.dirty {
            return;
        }
        self.dirty = false;
        uniform.counts = [self.width, self.height, 0, 1];
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        let base = self.bindings.bind_groups(inputs, &self.uniform, &self.accum);
        for out in [self.spec_out_bind(2, 0), self.out_bind(2, 0), self.resolved_bind()] {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("idle-rt-clear"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.clear);
            for (slot, bind) in (0..).zip(&base) {
                pass.set_bind_group(slot, bind, &[]);
            }
            pass.set_bind_group(3, &out, &[]);
            pass.dispatch_workgroups(self.width.div_ceil(8), self.height.div_ceil(8), 1);
        }
    }

    /// Alvos do quadro a que o passe se aplica (mesmo tamanho interno).
    #[must_use]
    pub const fn fits(&self, targets: &FrameTargets) -> bool {
        self.matches(targets.width, targets.height)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wgpu::naga::front::wgsl;
    use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};

    #[test]
    fn idle_rt_wgsl_valida_em_naga() {
        let module = wgsl::parse_str(&IDLE_RT_WGSL).unwrap_or_else(|e| panic!("WGSL falhou:\n{}", e.emit_to_string(&IDLE_RT_WGSL)));
        Validator::new(ValidationFlags::all(), Capabilities::empty())
            .validate(&module)
            .unwrap_or_else(|e| panic!("naga falhou:\n{}", e.emit_to_string(&IDLE_RT_WGSL)));
    }

    #[test]
    fn idle_rt_dimensiona_celulas_e_acumulador() {
        assert_eq!(idle_rt_cells(1281, 720), (641, 360));
        // 1280×720 + 640×360 células, 16 B cada.
        assert_eq!(idle_rt_accum_bytes(1280, 720), 18_432_000);
    }

    #[test]
    fn idle_rt_fatia_telas_grandes_e_cabe_no_repouso() {
        assert_eq!((idle_rt_slices(1280, 720), idle_rt_sweeps(1280, 720)), (1, 96));
        assert_eq!((idle_rt_slices(1920, 1080), idle_rt_sweeps(1920, 1080)), (3, 74));
        assert_eq!((idle_rt_slices(2560, 1440), idle_rt_sweeps(2560, 1440)), (4, 56));
    }
}
