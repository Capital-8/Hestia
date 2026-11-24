//! W16a: luzes no passe direto — teste de GPU **ignorado** (só na janela de validação).
//!
//! Renderiza um plano de 16 × 16 px (normal `+z`, câmera em `(0,0,3)`) com a mesma matemática de
//! `shaders/lights.wgsl` que o `fs_direct` usa e confere duas coisas:
//!
//! 1. **Cena sem luzes**: a saída do fragmento com o laço de luzes e contagem `0` é **bit a bit**
//!    igual à do fragmento sem laço nenhum (mesmo hash FNV-1a dos bytes).
//! 2. **Pontual a 2 m**: uma luz branca de 1.000 cd em `(0,0,2)` com alcance 100 m produz no plano
//!    a irradiância de `lights_cpu::illuminance_at` (±2 %), pixel a pixel.
//!
//! Comando da janela de GPU (`--test-threads=1`, um teste por vez):
//! `~/hestia-tools/pesado.sh cargo test -p render-raster --test lights_direct_gpu -- --ignored --test-threads=1`
//! Sem adaptador, o teste sai sem falhar (`GpuError::NoAdapter`).

use render_core::scene::{LightKind, SceneLight};
use render_core::Vec3;
use render_raster::frame_lights::FrameLights;
use render_raster::lights::LIGHTS_SHADER;
use render_raster::lights_cpu::illuminance_at;
use render_raster::readback::read_texture;
use render_raster::{GpuContext, GpuError};

const SIDE: u32 = 16;
const CAPACITY: u32 = 8;
/// Câmera em `z = 3` olhando para o plano em `z = 0`.
const CAMERA: [f32; 3] = [0.0, 0.0, 3.0];
/// Cor de fundo fixa: o "sol" do caso de teste; a luz soma por cima.
const BASE: [f32; 3] = [0.25, 0.5, 0.75];

/// Plano de tela cheia: `uv` vem da posição NDC; o fragmento reconstrói `z = 0` com normal `+z`.
const PLANE_SHADER: &str = r#"
@group(0) @binding(0) var<uniform> lights_count: LightsCount;
@group(0) @binding(1) var<storage, read> lights: array<GpuLight>;

struct VsOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_plane(@builtin(vertex_index) index: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    out.uv = positions[index] * 0.5 + vec2<f32>(0.5);
    return out;
}

fn plane_point(uv: vec2<f32>) -> vec3<f32> {
    return vec3<f32>(uv.x * 2.0 - 1.0, uv.y * 2.0 - 1.0, 0.0);
}

const BASE: vec3<f32> = vec3<f32>(0.25, 0.5, 0.75);

// Versão sem laço de luzes: é o "antes" do caso sem luzes.
@fragment
fn fs_base(in: VsOut) -> @location(0) vec4<f32> {
    return vec4<f32>(BASE, 1.0);
}

// Versão com o laço do `fs_direct`; com `lights_count.count.x == 0` só soma `BASE`.
@fragment
fn fs_lit(in: VsOut) -> @location(0) vec4<f32> {
    let p = plane_point(in.uv);
    let n = vec3<f32>(0.0, 0.0, 1.0);
    var e = BASE;
    for (var i = 0u; i < lights_count.count.x; i = i + 1u) {
        let sample = light_incident(p, lights[i]);
        if (sample.visible) {
            e = e + sample.radiance * max(dot(n, sample.l), 0.0);
        }
    }
    return vec4<f32>(min(e, vec3<f32>(LIGHT_MAX_INCIDENT_LUX)), 1.0);
}
"#;

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

fn parede_point() -> SceneLight {
    SceneLight {
        id: "l_parede".to_owned(),
        kind: LightKind::Point,
        position: Vec3::new(0.0, 0.0, 2.0),
        color: "#ffffff".to_owned(),
        intensity: 1000.0,
        unit: "cd".to_owned(),
        range: Some(100.0),
        ..SceneLight::default()
    }
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

/// Ponto do plano correspondente ao pixel (mesma conta do `vs_plane`/`uv`).
fn pixel_point(x: u32, y: u32) -> [f32; 3] {
    let u = (x as f32 + 0.5) / SIDE as f32;
    let v = 1.0 - (y as f32 + 0.5) / SIDE as f32;
    [u * 2.0 - 1.0, v * 2.0 - 1.0, 0.0]
}

struct Runner {
    gpu: GpuContext,
    texture: wgpu::Texture,
    base: wgpu::RenderPipeline,
    lit: wgpu::RenderPipeline,
    lights: FrameLights,
}

impl Runner {
    fn new() -> Option<Self> {
        let mut gpu = try_gpu()?;
        let layout = FrameLights::create_bind_group_layout(&gpu.device, CAPACITY);
        let lights = FrameLights::new(&mut gpu, CAPACITY, &layout, SIDE, SIDE);
        let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("teste.lights_direct.out"),
            size: wgpu::Extent3d {
                width: SIDE,
                height: SIDE,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let source = format!("{LIGHTS_SHADER}\n{PLANE_SHADER}");
        let module = gpu.device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("teste.lights_direct"),
            source: wgpu::ShaderSource::Wgsl(source.into()),
        });
        let pipeline_layout = gpu.device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("teste.lights_direct.layout"),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipeline = |entry: &'static str, label: &'static str| {
            gpu.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &module,
                    entry_point: Some("vs_plane"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[],
                },
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                fragment: Some(wgpu::FragmentState {
                    module: &module,
                    entry_point: Some(entry),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: wgpu::TextureFormat::Rgba32Float,
                        blend: None,
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                multiview_mask: None,
                cache: None,
            })
        };
        Some(Self {
            base: pipeline("fs_base", "teste.lights_direct.base"),
            lit: pipeline("fs_lit", "teste.lights_direct.lit"),
            lights,
            texture,
            gpu,
        })
    }

    fn render(&self, pipeline: &wgpu::RenderPipeline) -> Vec<u8> {
        let view = self.texture.create_view(&wgpu::TextureViewDescriptor::default());
        let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("teste.lights_direct"),
        });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("teste.lights_direct.pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, self.lights.bind_group(), &[]);
            pass.draw(0..3, 0..1);
        }
        self.gpu.queue.submit(Some(encoder.finish()));
        read_texture(&self.gpu, &self.texture, SIDE, SIDE).expect("leitura do plano")
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn luzes_no_direto_sem_luz_e_hash_igual_e_pontual_bate_com_a_cpu() {
    let Some(runner) = Runner::new() else {
        eprintln!("lights_direct_gpu: sem GPU/wgpu nesta máquina");
        return;
    };

    // (1) Sem luzes: contagem 0 no laço == fragmento sem laço, byte a byte.
    let empty = runner.lights.upload(&runner.gpu.queue, &[], CAMERA);
    assert_eq!(empty.point.counts().count[0], 0);
    assert_eq!(empty.area.counts().count[0], 0);
    let base_bytes = runner.render(&runner.base);
    let lit_bytes = runner.render(&runner.lit);
    assert_eq!(fnv1a(&base_bytes), fnv1a(&lit_bytes), "o laço com 0 luzes mudou a saída");
    assert_eq!(lit_bytes, base_bytes, "sem luzes a saída tem de ser bit a bit a mesma");

    // (2) Pontual branca de 1.000 cd a 2 m: `illuminance_at` da CPU (±2 %), pixel a pixel.
    let pack = runner.lights.upload(&runner.gpu.queue, &[parede_point()], CAMERA);
    assert_eq!(pack.point.count(), 1, "luz não empacotada: {:?}", pack.point.warnings);
    let gpu_light = pack.point.lights[0];
    let got = runner.render(&runner.lit);
    let mut max_relative = 0.0_f32;
    for y in 0..SIDE {
        for x in 0..SIDE {
            let world = pixel_point(x, y);
            let expected = illuminance_at(world, [0.0, 0.0, 1.0], &gpu_light);
            let offset = ((y * SIDE + x) * 16) as usize;
            for channel in 0..3 {
                let value = f32::from_le_bytes([
                    got[offset + channel * 4],
                    got[offset + channel * 4 + 1],
                    got[offset + channel * 4 + 2],
                    got[offset + channel * 4 + 3],
                ]);
                // O shader soma `BASE`; a parcela da luz é a diferença.
                let light = value - BASE[channel];
                let reference = expected[channel];
                let relative = (light - reference).abs() / reference.max(1.0e-3);
                max_relative = max_relative.max(relative);
            }
        }
    }
    assert!(max_relative < 0.02, "erro relativo máximo GPU×CPU = {max_relative}");
}
