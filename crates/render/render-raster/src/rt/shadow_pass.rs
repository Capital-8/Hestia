//! Passe `shadows-rt` (F4.3): sombra do sol por raio, uma visibilidade por pixel, sobre o BVH GPU.
//!
//! Para cada pixel com luz direta, lança `N` raios any-hit em direções de um cone solar
//! (meio-ângulo `RT_SUN_HALF_ANGLE_RAD`, uniforme em ângulo sólido) e grava a fração não ocluída
//! em `shadow.rt` (`R32Float`, resolução cheia). O `fs_direct` usa `min(CSM, RT)`.
//! Determinístico: a rotação do padrão vem de um hash do pixel, sem tempo nem frame.
//!
//! `WGSL`: `rt_core.wgsl` (travessia, compartilhada com `rt_traverse.wgsl`) + `rt_shadow.wgsl`.

use bytemuck::{Pod, Zeroable};

use super::bvh_gpu::GpuBvh;
use super::tlas::{TlasGpu, TlasParamsGpu};
use crate::gpu::GpuContext;
use crate::params::{RT_SHADOW_LOCAL_SIZE, RT_SUN_HALF_ANGLE_RAD};

/// Formato da máscara de visibilidade (armazenamento de escrita e leitura sem filtro).
/// `R32Float` porque o WebGPU core não tem `r8unorm`/`r16float` como *storage texture*: é o único
/// formato de canal único **flutuante** de escrita em compute. A 1080p custa 8,3 MB; a visibilidade
/// é `k/N` (exata em f16 e em f32), então não há perda de precisão na escolha.
pub const RT_SHADOW_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R32Float;

const SHADER: &str = concat!(include_str!("rt_core.wgsl"), include_str!("rt_shadow.wgsl"));

/// Parâmetros do passe, espelho de `struct RtParams` do WGSL (96 bytes, múltiplo de 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct RtShadowParams {
    /// AABB da cena inteira, em mundo (`xyz`; `w` = 0).
    pub scene_min: [f32; 4],
    pub scene_max: [f32; 4],
    /// `xyz`: eixo do sol (unitário); `w`: cos do meio-ângulo do cone.
    pub sun_axis: [f32; 4],
    /// `x`: raios por pixel; `y`: largura; `z`: altura; `w`: índice temporal do quadro (0 = direções
    /// determinísticas; n > 0 sorteia o cone por (pixel, n) para o TAA/a média de amostras convergirem).
    pub counts: [u32; 4],
    /// `x`: deslocamento base da normal; `y`: por `|p|`; `z`: por `|z_view|`; `w`: `t_min` base.
    pub offsets: [f32; 4],
    /// `x`: `t_min` por `|z_view|`; `yzw`: 0.
    pub ray: [f32; 4],
}

/// Cosseno do meio-ângulo do cone solar (`RT_SUN_HALF_ANGLE_RAD`).
#[must_use]
pub fn sun_cos_max() -> f32 {
    RT_SUN_HALF_ANGLE_RAD.cos()
}

/// Cosseno do meio-ângulo do cone do RT para o `tan θ` do tamanho aparente da luz (`light_tan`). O RT e o
/// PCSS da CSM precisam ver o mesmo sol: com o cone do disco solar real (0,2665°) o `min(RT, CSM)` da
/// sombra híbrida devolvia sempre a borda dura do RT e escondia a penumbra do `shadows.sharpness`.
#[must_use]
pub fn cone_cos_for_light_tan(light_tan: f32) -> f32 {
    1.0 / (1.0 + light_tan * light_tan).sqrt()
}

/// Direções do cone solar para `samples` raios e a rotação `rot` do pixel (espelho de
/// `cone_direction` em `rt_shadow.wgsl`). `samples = 1` devolve o eixo exatamente; `samples` par
/// usa pares de φ opostos com o mesmo z, de modo que a média das direções é o eixo. Os eixos dos
/// pares ficam espaçados de π/pairs (não 2π/pairs): com 2π/pairs o par seguinte repetiria o
/// anterior e N = 4/8 lançaria só 2/4 direções distintas. Ímpar: os pares cobrem o cone e a
/// amostra extra fica no eixo (mantém a média no eixo).
#[must_use]
pub fn sun_cone_directions(axis: [f32; 3], samples: u32, rot: f32, cos_max: f32) -> Vec<[f32; 3]> {
    let (t, b) = tangent_basis(axis);
    let paired = samples - samples % 2;
    let pairs = (paired / 2).max(1);
    (0..samples)
        .map(|i| {
            if i >= paired {
                return axis;
            }
            let m = i / 2;
            let side = (i & 1) as f32;
            let xi = (m as f32 + 0.5) / pairs as f32;
            let z = cos_max + xi * (1.0 - cos_max);
            let r = (1.0 - z * z).max(0.0).sqrt();
            let phi = rot + std::f32::consts::PI * m as f32 / pairs as f32 + std::f32::consts::PI * side;
            let (sin, cos) = phi.sin_cos();
            [
                axis[0] * z + (t[0] * cos + b[0] * sin) * r,
                axis[1] * z + (t[1] * cos + b[1] * sin) * r,
                axis[2] * z + (t[2] * cos + b[2] * sin) * r,
            ]
        })
        .collect()
}

/// Base ortonormal `(t, b)` do eixo, com a mesma escolha de `up` do WGSL.
fn tangent_basis(axis: [f32; 3]) -> ([f32; 3], [f32; 3]) {
    let up = if axis[2].abs() >= 0.999 { [1.0, 0.0, 0.0] } else { [0.0, 0.0, 1.0] };
    let t = normalize(cross(up, axis));
    let b = cross(axis, t);
    (t, b)
}

fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

fn normalize(v: [f32; 3]) -> [f32; 3] {
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    [v[0] / len, v[1] / len, v[2] / len]
}

/// Entradas do passe de sombra RT: o uniform de frame, a cena em GPU e o GBuffer já desenhado.
pub struct RtShadowInputs<'a> {
    /// Uniform de frame (`FrameUniforms`), para reconstruir a posição de mundo.
    pub frame: &'a wgpu::Buffer,
    /// BVH de mundo em GPU.
    pub bvh: &'a GpuBvh,
    /// TLAS + atlas de máscaras alpha para vegetação instanciada e recortes estáticos (`None` = vazio).
    pub tlas: Option<&'a TlasGpu>,
    /// Profundidade reverse-Z do GBuffer.
    pub depth: &'a wgpu::TextureView,
    /// Normal geométrica (octaédrica) do GBuffer: origem deslocada e lado do sol.
    pub geom_normal: &'a wgpu::TextureView,
    /// Normal de sombreamento do GBuffer: decide se o pixel recebe sol (como o `fs_direct`).
    pub normal_rough: &'a wgpu::TextureView,
}

/// Recursos do passe: pipeline de compute, layouts, uniform de parâmetros e a máscara de saída.
pub struct RtShadowPass {
    pipeline: wgpu::ComputePipeline,
    frame_layout: wgpu::BindGroupLayout,
    scene_layout: wgpu::BindGroupLayout,
    tlas_layout: wgpu::BindGroupLayout,
    dummy_tlas: TlasGpu,
    params: wgpu::Buffer,
    output: wgpu::Texture,
    output_view: wgpu::TextureView,
    width: u32,
    height: u32,
}

impl RtShadowPass {
    /// Compila o passe e cria a máscara `width × height`.
    #[must_use]
    pub fn new(gpu: &mut GpuContext, width: u32, height: u32) -> Self {
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.rt.shadow"),
            source: wgpu::ShaderSource::Wgsl(SHADER.into()),
        });
        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.rt.shadow.frame"),
            entries: &[uniform_entry(0, std::mem::size_of::<crate::pipeline::FrameUniforms>() as u64)],
        });
        let scene_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.rt.shadow.scene"),
            entries: &[
                uniform_entry(0, std::mem::size_of::<RtShadowParams>() as u64),
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                storage_entry(3),
                storage_entry(4),
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: RT_SHADOW_FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 6,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let tlas_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.rt.shadow.tlas"),
            entries: &[
                uniform_entry(0, std::mem::size_of::<TlasParamsGpu>() as u64),
                storage_entry(1),
                storage_entry(2),
                storage_entry(3),
                storage_entry(4),
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 6,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let dummy_tlas = TlasGpu::empty(gpu);
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.rt.shadow.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&scene_layout), Some(&tlas_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.rt.shadow.pipeline"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("shadow_main"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let params = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.rt.shadow.params"),
            size: std::mem::size_of::<RtShadowParams>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let (output, output_view) = create_output(gpu, width, height);
        Self {
            pipeline,
            frame_layout,
            scene_layout,
            tlas_layout,
            dummy_tlas,
            params,
            output,
            output_view,
            width,
            height,
        }
    }

    /// Recria a máscara só quando a resolução muda.
    pub fn resize(&mut self, gpu: &mut GpuContext, width: u32, height: u32) {
        if self.width == width && self.height == height {
            return;
        }
        gpu.texture_bytes = gpu.texture_bytes.saturating_sub(self.bytes());
        let (output, output_view) = create_output(gpu, width, height);
        self.output = output;
        self.output_view = output_view;
        self.width = width;
        self.height = height;
    }

    /// Bytes da máscara (já contados em `GpuContext`).
    #[must_use]
    pub fn bytes(&self) -> u64 {
        u64::from(self.width) * u64::from(self.height) * 4
    }

    /// Visão da máscara `shadow.rt` (para amostrar no `fs_direct`).
    #[must_use]
    pub fn output_view(&self) -> &wgpu::TextureView {
        &self.output_view
    }

    /// Grava o dispatch no `encoder`: `frame` é o uniform de frame, `depth` e `geom_normal` são o
    /// GBuffer já desenhado, `bvh` a cena em GPU. Devolve o número de raios lançados (limite superior:
    /// um por amostra em cada pixel).
    pub fn record(&self, gpu: &GpuContext, encoder: &mut wgpu::CommandEncoder, inputs: &RtShadowInputs<'_>, params: &RtShadowParams) -> u64 {
        gpu.queue.write_buffer(&self.params, 0, bytemuck::bytes_of(params));
        let frame_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.rt.shadow.frame.bind"),
            layout: &self.frame_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: inputs.frame.as_entire_binding(),
            }],
        });
        let scene_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.rt.shadow.scene.bind"),
            layout: &self.scene_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.params.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(inputs.depth),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(inputs.geom_normal),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: inputs.bvh.nodes.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: inputs.bvh.tris.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&self.output_view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(inputs.normal_rough),
                },
            ],
        });
        let tlas = inputs.tlas.unwrap_or(&self.dummy_tlas);
        let tlas_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.rt.shadow.tlas.bind"),
            layout: &self.tlas_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: tlas.params_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: tlas.veg_nodes_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: tlas.tlas_instances_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: tlas.blas_tris_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: tlas.alpha_uvs_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&tlas.atlas_view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::Sampler(&tlas.atlas_sampler),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("shadows-rt"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &frame_bind, &[]);
            pass.set_bind_group(1, &scene_bind, &[]);
            pass.set_bind_group(2, &tlas_bind, &[]);
            let local = RT_SHADOW_LOCAL_SIZE;
            pass.dispatch_workgroups(self.width.div_ceil(local), self.height.div_ceil(local), 1);
        }
        u64::from(self.width) * u64::from(self.height) * u64::from(params.counts[0])
    }

    /// Lê a máscara para a CPU (testes e depuração; fora do frame time). Uma visibilidade por pixel,
    /// em ordem de linha.
    #[must_use]
    pub fn read_visibility(&self, gpu: &GpuContext) -> Option<Vec<f32>> {
        let bytes = crate::readback::read_texture(gpu, &self.output, self.width, self.height)?;
        Some(bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect())
    }
}

fn uniform_entry(binding: u32, min_size: u64) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: wgpu::BufferSize::new(min_size),
        },
        count: None,
    }
}

fn storage_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn create_output(gpu: &mut GpuContext, width: u32, height: u32) -> (wgpu::Texture, wgpu::TextureView) {
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("shadow.rt"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: RT_SHADOW_FORMAT,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    gpu.account_texture(RT_SHADOW_FORMAT, width, height);
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cone_com_um_raio_e_o_eixo_exato() {
        let axis = [0.0, 0.6, 0.8];
        let dirs = sun_cone_directions(axis, 1, 0.3, sun_cos_max());
        assert_eq!(dirs, vec![axis]);
    }

    #[test]
    fn cone_quatro_e_oito_raios_nao_repetem_direcoes() {
        let axis = [0.0, 0.0, 1.0];
        for n in [4_u32, 8] {
            let dirs = sun_cone_directions(axis, n, 0.31, sun_cos_max());
            for (i, a) in dirs.iter().enumerate() {
                for b in &dirs[i + 1..] {
                    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
                    assert!(dot < 0.999_999, "N = {n}: direções repetidas: {a:?} e {b:?}");
                }
            }
            let mut zs: Vec<f32> = dirs.iter().map(|d| d[2]).collect();
            zs.sort_by(|a, b| a.partial_cmp(b).expect("z finito"));
            zs.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
            assert_eq!(zs.len(), (n / 2) as usize, "N = {n}: estratos de cos θ");
        }
    }

    #[test]
    fn cone_com_contagem_impar_fica_dentro_do_cone() {
        let axis = [0.0, 0.0, 1.0];
        let dirs = sun_cone_directions(axis, 5, 0.17, sun_cos_max());
        assert_eq!(dirs.len(), 5);
        for d in &dirs {
            let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
            assert!((len - 1.0).abs() < 1e-5, "direção não unitária: {len}");
            assert!(d[2] <= 1.0, "amostra fora do cone: z = {}", d[2]);
            assert!(d[2].acos() <= 0.004_651, "ângulo acima do meio-ângulo: {}", d[2].acos());
        }
    }

    #[test]
    fn parametros_do_passe_tem_96_bytes() {
        assert_eq!(std::mem::size_of::<RtShadowParams>(), 96);
        assert_eq!(std::mem::size_of::<RtShadowParams>() % 16, 0);
    }
}
