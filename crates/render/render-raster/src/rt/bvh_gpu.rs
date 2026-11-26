//! Upload do [`Bvh`] para storage buffers e dispatch da travessia (`rt_traverse.wgsl`).
//!
//! O layout é um espelho bit a bit do BVH2 da CPU (`render_core::bvh`): dois AABBs por nó interno,
//! `child/count` por lado (`count > 0` = folha com `child` = 1ª entrada de `tri_order`). Os
//! triângulos vão na **ordem das folhas** (`tri_order`), com `v0` e as arestas `v1−v0`, `v2−v0`
//! pré-computadas em `f32` exatamente como o oráculo em CPU (`SPEC-GI-RT-SOMBRAS §3.2`).

use std::time::{Duration, Instant};

use bytemuck::{Pod, Zeroable};
use render_core::Bvh;
use wgpu::util::DeviceExt;

use crate::gpu::GpuContext;
use crate::rt::world::GpuTriSurface;

/// `prim_id` devolvido em caso de miss.
pub const MISS_PRIM: u32 = u32::MAX;

/// Tamanho do grupo de trabalho do shader.
// spec: SPEC-GI-RT-SOMBRAS §3.2 — 64 invocações por grupo (um wavefront GCN, múltiplo de 32 da NVIDIA).
const WORKGROUP_SIZE: u32 = 64;
/// Máximo de grupos por dimensão de dispatch no `wgpu` padrão.
const MAX_GROUPS: u32 = 65_535;
/// Pilha local do shader e margem sobre a altura da árvore.
// spec: SPEC-GI-RT-SOMBRAS §3.2 — a pilha precisa de `altura + 1` entradas; margem de 3 níveis.
const STACK_SIZE: u32 = 64;
const STACK_MARGIN: u32 = 3;

// Núcleo compartilhado (`rt_core.wgsl`) seguido do entry point em lote (`rt_traverse.wgsl`).
const SHADER: &str = concat!(include_str!("rt_core.wgsl"), include_str!("rt_traverse.wgsl"));

/// Falhas do upload/dispatch de RT.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RtError {
    /// BVH vazio.
    EmptyBvh,
    /// A altura do BVH não cabe na pilha local do shader.
    TooDeep { depth: u32, max: u32 },
    /// Mais raios que um dispatch suporta.
    TooManyRays { rays: usize, max: usize },
    /// Falha ao mapear o buffer de leitura.
    Readback,
}

impl std::fmt::Display for RtError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::EmptyBvh => write!(f, "BVH vazio"),
            Self::TooDeep { depth, max } => write!(f, "BVH com altura {depth} excede a pilha ({max})"),
            Self::TooManyRays { rays, max } => write!(f, "{rays} raios excedem o máximo de {max} por dispatch"),
            Self::Readback => write!(f, "falha ao ler o buffer de saída"),
        }
    }
}

impl std::error::Error for RtError {}

/// Nó BVH2 na GPU: `vec3 min` + `u32` por slot, 64 bytes (`NODE_STRIDE_BYTES`).
#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct GpuNode {
    pub left_min: [f32; 3],
    pub left_child: u32,
    pub left_max: [f32; 3],
    pub left_count: u32,
    pub right_min: [f32; 3],
    pub right_child: u32,
    pub right_max: [f32; 3],
    pub right_count: u32,
}

/// Triângulo na ordem das folhas: `v0`, arestas e id de primitiva (48 bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
pub struct GpuTri {
    pub v0: [f32; 3],
    pub prim: u32,
    pub e1: [f32; 3],
    pub pad1: u32,
    pub e2: [f32; 3],
    pub pad2: u32,
}

/// Raio: origem, `t_min`, direção, `t_max` (32 bytes).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GpuRay {
    pub origin: [f32; 3],
    pub t_min: f32,
    pub dir: [f32; 3],
    pub t_max: f32,
}

/// Resultado de um raio: `prim == MISS_PRIM` é miss (e `t == t_max`). 16 bytes.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct GpuHit {
    pub t: f32,
    pub prim: u32,
    pub u: f32,
    pub v: f32,
}

impl GpuHit {
    /// `true` se o raio atingiu alguma primitiva.
    #[must_use]
    pub fn is_hit(&self) -> bool {
        self.prim != MISS_PRIM
    }
}

/// Modo de travessia.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TraceMode {
    /// Interseção mais próxima.
    Closest,
    /// Para na primeira interseção em `(t_min, t_max]` (sombras).
    Any,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Pod, Zeroable)]
struct Params {
    ray_count: u32,
    mode: u32,
    flags: u32,
    pad: u32,
}

/// BVH enviado à GPU.
pub struct GpuBvh {
    pub nodes: wgpu::Buffer,
    pub tris: wgpu::Buffer,
    pub node_count: u32,
    pub tri_count: u32,
    /// Altura da árvore (raiz = 1).
    pub depth: u32,
    /// Bytes enviados (nós + triângulos).
    pub upload_bytes: u64,
}

/// Converte os nós da CPU para o layout GPU (cópia 1:1).
#[must_use]
pub fn pack_nodes(bvh: &Bvh) -> Vec<GpuNode> {
    bvh.nodes
        .iter()
        .map(|n| GpuNode {
            left_min: n.left.min,
            left_child: n.left_child,
            left_max: n.left.max,
            left_count: n.left_count,
            right_min: n.right.min,
            right_child: n.right_child,
            right_max: n.right.max,
            right_count: n.right_count,
        })
        .collect()
}

/// Triângulos na ordem de `tri_order`; `prim` é o id original (índice ÷ 3).
#[must_use]
pub fn pack_tris(bvh: &Bvh, positions: &[[f32; 3]], indices: &[u32]) -> Vec<GpuTri> {
    bvh.tri_order
        .iter()
        .map(|&tri| {
            let base = tri as usize * 3;
            let v0 = positions[indices[base] as usize];
            let v1 = positions[indices[base + 1] as usize];
            let v2 = positions[indices[base + 2] as usize];
            GpuTri {
                v0,
                prim: tri,
                e1: [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]],
                pad1: 0,
                e2: [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]],
                pad2: 0,
            }
        })
        .collect()
}

impl GpuBvh {
    /// Envia o BVH construído na CPU (sem reconstruir). `positions`/`indices` são os mesmos do build.
    pub fn upload(gpu: &GpuContext, bvh: &Bvh, positions: &[[f32; 3]], indices: &[u32]) -> Result<Self, RtError> {
        if bvh.nodes.is_empty() {
            return Err(RtError::EmptyBvh);
        }
        let depth = bvh.depth();
        if depth + STACK_MARGIN > STACK_SIZE {
            return Err(RtError::TooDeep {
                depth,
                max: STACK_SIZE - STACK_MARGIN,
            });
        }
        let nodes = pack_nodes(bvh);
        let tris = pack_tris(bvh, positions, indices);
        let nodes_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.nodes"),
            contents: bytemuck::cast_slice(&nodes),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let tris_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.tris"),
            contents: bytemuck::cast_slice(&tris),
            usage: wgpu::BufferUsages::STORAGE,
        });
        Ok(Self {
            nodes: nodes_buf,
            tris: tris_buf,
            node_count: nodes.len() as u32,
            tri_count: tris.len() as u32,
            depth,
            upload_bytes: (std::mem::size_of_val(nodes.as_slice()) + std::mem::size_of_val(tris.as_slice())) as u64,
        })
    }
}

/// Envia a tabela [`GpuTriSurface`] alinhada a `prim` (mínimo 1 elemento neutro).
#[must_use]
pub fn upload_tri_surfaces(gpu: &GpuContext, surfaces: &[GpuTriSurface]) -> (wgpu::Buffer, u64) {
    let fallback = [GpuTriSurface::neutral()];
    let slice = if surfaces.is_empty() { &fallback[..] } else { surfaces };
    let buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("hestia.rt.tri_surfaces"),
        contents: bytemuck::cast_slice(slice),
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
    });
    let bytes = std::mem::size_of_val(slice) as u64;
    (buffer, bytes)
}

/// Pipeline de travessia.
pub struct RtTraverser {
    pipeline: wgpu::ComputePipeline,
}

/// Buffers de um lote de raios (entrada, saídas e leitura).
pub struct RayBatch {
    ray_count: u32,
    params: wgpu::Buffer,
    rays: wgpu::Buffer,
    hits: wgpu::Buffer,
    visits: wgpu::Buffer,
    hits_read: wgpu::Buffer,
    visits_read: wgpu::Buffer,
}

impl RtTraverser {
    /// Compila o shader de travessia.
    #[must_use]
    pub fn new(gpu: &GpuContext) -> Self {
        let module = gpu.device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.rt.traverse"),
            source: wgpu::ShaderSource::Wgsl(SHADER.into()),
        });
        let pipeline = gpu.device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.rt.traverse.pipeline"),
            layout: None,
            module: &module,
            entry_point: Some("main"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        Self { pipeline }
    }

    /// Máximo de raios por dispatch.
    #[must_use]
    pub const fn max_rays() -> usize {
        (MAX_GROUPS * WORKGROUP_SIZE) as usize
    }

    /// Cria os buffers de um lote e envia os raios.
    pub fn create_batch(&self, gpu: &GpuContext, rays: &[GpuRay]) -> Result<RayBatch, RtError> {
        if rays.len() > Self::max_rays() {
            return Err(RtError::TooManyRays {
                rays: rays.len(),
                max: Self::max_rays(),
            });
        }
        let count = rays.len().max(1) as u64;
        let make = |label: &str, size: u64, usage: wgpu::BufferUsages| {
            gpu.device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size,
                usage,
                mapped_at_creation: false,
            })
        };
        let hit_size = count * std::mem::size_of::<GpuHit>() as u64;
        let visit_size = count * 4;
        let rays_buf = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.rt.rays"),
            contents: bytemuck::cast_slice(rays),
            usage: wgpu::BufferUsages::STORAGE,
        });
        Ok(RayBatch {
            ray_count: rays.len() as u32,
            params: make(
                "hestia.rt.params",
                std::mem::size_of::<Params>() as u64,
                wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            ),
            rays: rays_buf,
            hits: make("hestia.rt.hits", hit_size, wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC),
            visits: make("hestia.rt.visits", visit_size, wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC),
            hits_read: make("hestia.rt.hits.read", hit_size, wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ),
            visits_read: make("hestia.rt.visits.read", visit_size, wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ),
        })
    }

    /// Executa um dispatch e espera a GPU terminar; devolve o tempo de parede (submit + espera).
    pub fn dispatch(&self, gpu: &GpuContext, bvh: &GpuBvh, batch: &RayBatch, mode: TraceMode, write_visits: bool) -> Duration {
        let params = Params {
            ray_count: batch.ray_count,
            mode: u32::from(mode == TraceMode::Any),
            flags: u32::from(write_visits),
            pad: 0,
        };
        gpu.queue.write_buffer(&batch.params, 0, bytemuck::bytes_of(&params));
        let layout = self.pipeline.get_bind_group_layout(0);
        let bind_group = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.rt.bind"),
            layout: &layout,
            entries: &[
                entry(0, &batch.params),
                entry(1, &bvh.nodes),
                entry(2, &bvh.tris),
                entry(3, &batch.rays),
                entry(4, &batch.hits),
                entry(5, &batch.visits),
            ],
        });
        let started = Instant::now();
        let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.rt.encoder"),
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("hestia.rt.traverse"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &bind_group, &[]);
            pass.dispatch_workgroups(batch.ray_count.div_ceil(WORKGROUP_SIZE).max(1), 1, 1);
        }
        gpu.queue.submit(Some(encoder.finish()));
        gpu.device.poll(wgpu::PollType::wait_indefinitely()).ok();
        started.elapsed()
    }

    /// Copia os hits para a CPU (fora do tempo medido).
    pub fn read_hits(&self, gpu: &GpuContext, batch: &RayBatch) -> Result<Vec<GpuHit>, RtError> {
        read_buffer::<GpuHit>(gpu, &batch.hits, &batch.hits_read, batch.ray_count as usize)
    }

    /// Copia os contadores de nós visitados (válidos só se o último dispatch pediu `write_visits`).
    pub fn read_visits(&self, gpu: &GpuContext, batch: &RayBatch) -> Result<Vec<u32>, RtError> {
        read_buffer::<u32>(gpu, &batch.visits, &batch.visits_read, batch.ray_count as usize)
    }

    /// Atalho: dispatch + leitura dos hits.
    pub fn trace(&self, gpu: &GpuContext, bvh: &GpuBvh, rays: &[GpuRay], mode: TraceMode) -> Result<Vec<GpuHit>, RtError> {
        let batch = self.create_batch(gpu, rays)?;
        self.dispatch(gpu, bvh, &batch, mode, false);
        self.read_hits(gpu, &batch)
    }
}

fn read_buffer<T: Pod>(gpu: &GpuContext, src: &wgpu::Buffer, read: &wgpu::Buffer, count: usize) -> Result<Vec<T>, RtError> {
    if count == 0 {
        return Ok(Vec::new());
    }
    let bytes = (count * std::mem::size_of::<T>()) as u64;
    let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("hestia.rt.readback"),
    });
    encoder.copy_buffer_to_buffer(src, 0, read, 0, bytes);
    gpu.queue.submit(Some(encoder.finish()));
    let slice = read.slice(..bytes);
    let (sender, receiver) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |result| {
        let _ = sender.send(result);
    });
    gpu.device.poll(wgpu::PollType::wait_indefinitely()).map_err(|_| RtError::Readback)?;
    receiver.recv().map_err(|_| RtError::Readback)?.map_err(|_| RtError::Readback)?;
    let data = slice.get_mapped_range().map_err(|_| RtError::Readback)?;
    let out = bytemuck::cast_slice::<u8, T>(&data).to_vec();
    drop(data);
    read.unmap();
    Ok(out)
}

fn entry(binding: u32, buffer: &wgpu::Buffer) -> wgpu::BindGroupEntry<'_> {
    wgpu::BindGroupEntry {
        binding,
        resource: buffer.as_entire_binding(),
    }
}

/// Texto do shader (o teste de layout confere os strides declarados nele).
#[must_use]
pub const fn shader_source() -> &'static str {
    SHADER
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shader_const(name: &str) -> usize {
        let needle = format!("const {name}: u32 = ");
        let start = SHADER.find(&needle).unwrap_or_else(|| panic!("{name} ausente no shader")) + needle.len();
        let end = start + SHADER[start..].find("u;").expect("terminador");
        SHADER[start..end].parse().expect("inteiro")
    }

    #[test]
    fn strides_do_host_batem_com_o_shader() {
        // Valores literais da spec §3.2 (2 AABBs + 4 u32 = 64 B; tri = 3 vec4 = 48 B; raio = 2 vec4; hit = vec4).
        assert_eq!(std::mem::size_of::<GpuNode>(), 64);
        assert_eq!(std::mem::size_of::<GpuTri>(), 48);
        assert_eq!(std::mem::size_of::<GpuRay>(), 32);
        assert_eq!(std::mem::size_of::<GpuHit>(), 16);
        assert_eq!(std::mem::size_of::<GpuNode>(), shader_const("NODE_STRIDE_BYTES"));
        assert_eq!(std::mem::size_of::<GpuTri>(), shader_const("TRI_STRIDE_BYTES"));
        assert_eq!(std::mem::size_of::<GpuRay>(), shader_const("RAY_STRIDE_BYTES"));
        assert_eq!(std::mem::size_of::<GpuHit>(), shader_const("HIT_STRIDE_BYTES"));
        assert_eq!(STACK_SIZE as usize, shader_const("STACK_SIZE"));
    }
}
