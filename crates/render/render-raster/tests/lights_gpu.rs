//! E9/F6.1: parede iluminada por uma pontual na GPU contra a referência em CPU (`lights_cpu.rs`).
//!
//! ESCRITO E NÃO EXECUTADO nesta frente (regra de GPU: só na janela de validação de qualidade, um
//! teste por vez, pelo `pesado.sh`, app fechado). Comando da validação:
//! `~/hestia-tools/pesado.sh cargo test -p render-raster --test lights_gpu -- --ignored --test-threads=1`
//! Sem adaptador, o teste sai sem falhar (`GpuError::NoAdapter`).
//!
//! A cena é uma parede plana em `z = 0` (normal `+z`) de 16 × 16 pixels cobrindo `x, y ∈ [−1, 1]`,
//! iluminada por uma pontual branca de 500 cd em `(0, 0, 1)` com alcance 10 m. O WGSL avalia
//! `light_incident` por pixel e multiplica pelo cosseno da normal; a CPU faz o mesmo com
//! `illuminance_at`, sobre o **mesmo** `GpuLight` empacotado por `resolve_lights`.

use render_core::scene::{LightKind, SceneLight};
use render_core::Vec3;
use render_raster::lights::{LightsGpu, LIGHTS_SHADER};
use render_raster::lights_cpu::illuminance_at;
use render_raster::readback::read_texture;
use render_raster::{GpuContext, GpuError};

const SIDE: u32 = 16;

/// Entrada de compute do teste: declara os dois bindings do pacote de luzes e escreve a
/// iluminância de cada pixel da parede numa textura `Rgba32Float`.
const TEST_ENTRY: &str = r#"
@group(0) @binding(0) var<uniform> lights_count: LightsCount;
@group(0) @binding(1) var<storage, read> lights: array<GpuLight>;
@group(1) @binding(0) var output_texture: texture_storage_2d<rgba32float, write>;

@compute @workgroup_size(8, 8)
fn cs_eval(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= 16u || gid.y >= 16u) {
        return;
    }
    let p = vec3<f32>(-1.0 + (f32(gid.x) + 0.5) * 0.125, -1.0 + (f32(gid.y) + 0.5) * 0.125, 0.0);
    let n = vec3<f32>(0.0, 0.0, 1.0);
    var e = vec3<f32>(0.0);
    for (var i = 0u; i < lights_count.count.x; i = i + 1u) {
        let sample = light_incident(p, lights[i]);
        if (sample.visible) {
            e = e + sample.radiance * max(dot(n, sample.l), 0.0);
        }
    }
    textureStore(output_texture, vec2<i32>(gid.xy), vec4<f32>(min(e, vec3<f32>(LIGHT_MAX_INCIDENT_LUX)), 1.0));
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
        position: Vec3::new(0.0, 0.0, 1.0),
        color: "#ffffff".to_owned(),
        intensity: 500.0,
        unit: "cd".to_owned(),
        range: Some(10.0),
        ..SceneLight::default()
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn parede_iluminada_por_pontual_bate_com_a_referencia_em_cpu() {
    let Some(gpu) = try_gpu() else {
        return;
    };
    let lights = LightsGpu::new(&gpu.device, 8);
    let pack = lights.upload(&gpu.queue, &[parede_point()]);
    assert_eq!(pack.count(), 1, "luz não empacotada: {:?}", pack.warnings);

    let output = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("teste.lights.out"),
        size: wgpu::Extent3d {
            width: SIDE,
            height: SIDE,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba32Float,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let output_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("teste.lights.out.layout"),
        entries: &[wgpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format: wgpu::TextureFormat::Rgba32Float,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        }],
    });
    let output_view = output.create_view(&wgpu::TextureViewDescriptor::default());
    let output_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("teste.lights.out.bind"),
        layout: &output_layout,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: wgpu::BindingResource::TextureView(&output_view),
        }],
    });
    let source = format!("{LIGHTS_SHADER}\n{TEST_ENTRY}");
    let module = gpu.device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("teste.lights"),
        source: wgpu::ShaderSource::Wgsl(source.into()),
    });
    let pipeline_layout = gpu.device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("teste.lights.layout"),
        bind_group_layouts: &[Some(lights.bind_group_layout()), Some(&output_layout)],
        immediate_size: 0,
    });
    let pipeline = gpu.device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("teste.lights.pipeline"),
        layout: Some(&pipeline_layout),
        module: &module,
        entry_point: Some("cs_eval"),
        compilation_options: wgpu::PipelineCompilationOptions::default(),
        cache: None,
    });

    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.lights") });
    {
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("teste.lights.pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&pipeline);
        pass.set_bind_group(0, lights.bind_group(), &[]);
        pass.set_bind_group(1, &output_bind, &[]);
        pass.dispatch_workgroups(SIDE.div_ceil(8), SIDE.div_ceil(8), 1);
    }
    gpu.queue.submit(Some(encoder.finish()));
    let bytes = read_texture(&gpu, &output, SIDE, SIDE).expect("leitura da iluminância");

    let gpu_light = pack.lights[0];
    let mut max_error = 0.0_f32;
    for y in 0..SIDE {
        for x in 0..SIDE {
            let world = [-1.0 + (x as f32 + 0.5) * 0.125, -1.0 + (y as f32 + 0.5) * 0.125, 0.0];
            let expected = illuminance_at(world, [0.0, 0.0, 1.0], &gpu_light);
            let offset = ((y * SIDE + x) * 16) as usize;
            for channel in 0..3 {
                let got = f32::from_le_bytes([
                    bytes[offset + channel * 4],
                    bytes[offset + channel * 4 + 1],
                    bytes[offset + channel * 4 + 2],
                    bytes[offset + channel * 4 + 3],
                ]);
                max_error = max_error.max((got - expected[channel]).abs());
            }
        }
    }
    // Diferença só de arredondamento de f32 nas duas contas; a iluminância máxima é ~494 lx.
    assert!(max_error < 1e-2, "erro máximo GPU×CPU = {max_error}");
}
