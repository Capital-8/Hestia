//! W15d: clearcoat/subsurface na GPU contra a referência em CPU (`material_ext_cpu.rs`).
//!
//! ESCRITO E NÃO EXECUTADO nesta frente (regra de GPU: só na janela de validação de qualidade, um
//! teste por vez, pelo `pesado.sh`, app fechado). Comando da validação:
//! `~/hestia-tools/pesado.sh cargo test -p render-raster --test material_ext_gpu -- --ignored --test-threads=1`
//! Sem adaptador, o teste sai sem falhar (`GpuError::NoAdapter`).
//!
//! O compute anexa ao shader só um entry point: monta `ExtSample`/`ExtParams` a partir do uniform e
//! grava `shade(...)` num texel `Rgba32Float`. A CPU avalia o **mesmo** caso com `shade` de
//! `material_ext_cpu`; a tolerância é `1e-5` (mesma ordem de operações).

use bytemuck::bytes_of;
use render_raster::material_ext::{ExtParams, MaterialExtUniform, MATERIAL_EXT_SHADER};
use render_raster::material_ext_cpu::{shade, ExtSample};
use render_raster::readback::read_texture;
use render_raster::{GpuContext, GpuError};

const TEST_ENTRY: &str = r#"
@group(1) @binding(0) var output_texture: texture_storage_2d<rgba32float, write>;

@compute @workgroup_size(1)
fn cs_eval() {
    let sample = ExtSample(
        uniforms.diffuse.xyz,
        uniforms.specular.xyz,
        uniforms.light.xyz,
        uniforms.geom.x,
        uniforms.geom.y,
        uniforms.geom.z,
        uniforms.geom.w,
    );
    let params = ExtParams(uniforms.params.x, uniforms.params.y, uniforms.params.z, uniforms.params.w);
    textureStore(output_texture, vec2<i32>(0, 0), vec4<f32>(shade(sample, params), 1.0));
}
"#;

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn clearcoat_e_subsurface_batem_com_a_referencia_em_cpu() {
    let Some(gpu) = try_gpu() else {
        return;
    };
    let sample = ExtSample {
        diffuse: [0.3, 0.5, 0.7],
        specular: [0.2, 0.1, 0.05],
        light: [2.0, 1.5, 1.0],
        n_dot_l: 0.8,
        n_dot_v: 0.7,
        n_dot_h: 0.9,
        v_dot_h: 0.85,
    };
    let params = ExtParams {
        clearcoat: 0.6,
        clearcoat_roughness: 0.2,
        subsurface: 0.4,
        thickness: 0.3,
    };
    let uniform = MaterialExtUniform::new(&sample, &params);

    let uniform_buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("teste.material_ext.uniform"),
        size: std::mem::size_of::<MaterialExtUniform>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    gpu.queue.write_buffer(&uniform_buffer, 0, bytes_of(&uniform));
    let uniform_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("teste.material_ext.uniform.layout"),
        entries: &[wgpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<MaterialExtUniform>() as u64),
            },
            count: None,
        }],
    });
    let uniform_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("teste.material_ext.uniform.bind"),
        layout: &uniform_layout,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: uniform_buffer.as_entire_binding(),
        }],
    });

    let output = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("teste.material_ext.out"),
        size: wgpu::Extent3d {
            width: 1,
            height: 1,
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
        label: Some("teste.material_ext.out.layout"),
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
        label: Some("teste.material_ext.out.bind"),
        layout: &output_layout,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: wgpu::BindingResource::TextureView(&output_view),
        }],
    });

    let source = format!("{MATERIAL_EXT_SHADER}\n{TEST_ENTRY}");
    let module = gpu.device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("teste.material_ext"),
        source: wgpu::ShaderSource::Wgsl(source.into()),
    });
    let pipeline_layout = gpu.device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("teste.material_ext.layout"),
        bind_group_layouts: &[Some(&uniform_layout), Some(&output_layout)],
        immediate_size: 0,
    });
    let pipeline = gpu.device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("teste.material_ext.pipeline"),
        layout: Some(&pipeline_layout),
        module: &module,
        entry_point: Some("cs_eval"),
        compilation_options: wgpu::PipelineCompilationOptions::default(),
        cache: None,
    });

    let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("teste.material_ext.encoder"),
    });
    {
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("teste.material_ext.pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&pipeline);
        pass.set_bind_group(0, &uniform_bind, &[]);
        pass.set_bind_group(1, &output_bind, &[]);
        pass.dispatch_workgroups(1, 1, 1);
    }
    gpu.queue.submit(Some(encoder.finish()));

    let bytes = read_texture(&gpu, &output, 1, 1).expect("readback indisponível");
    let gpu_value = [
        f32::from_le_bytes(bytes[0..4].try_into().expect("f32")),
        f32::from_le_bytes(bytes[4..8].try_into().expect("f32")),
        f32::from_le_bytes(bytes[8..12].try_into().expect("f32")),
    ];
    let cpu_value = shade(&sample, &params);
    for channel in 0..3 {
        assert!(
            (gpu_value[channel] - cpu_value[channel]).abs() <= 1.0e-5,
            "canal {channel}: GPU {} ≠ CPU {}",
            gpu_value[channel],
            cpu_value[channel]
        );
    }
}
