//! W22a: perfil IES na GPU contra a referência em CPU (`ies_cpu.rs`), já pela ligação do `FrameLights`.
//!
//! ESCRITO E NÃO EXECUTADO nesta frente (regra de GPU: só na janela de validação de qualidade, um
//! teste por vez, pelo `pesado.sh`, app fechado). Comando da validação:
//! `~/hestia-tools/pesado.sh cargo test -p render-raster --test ies_gpu -- --ignored --test-threads=1`
//! Sem adaptador, o teste sai sem falhar (`GpuError::NoAdapter`).
//!
//! O teste sobe o `FrameLights` (o mesmo do grupo 3 do `fs_direct`), empacota uma luz pontual com
//! perfil, chama `apply_ies` e lê a textura `R16Float` pelo `ies_view()`. Um compute do teste avalia
//! `ies_profile_factor` numa grade de direções e compara com `ies_factor` no mesmo grid; a segunda
//! parte repete com o perfil isotrópico e exige fator exatamente `1.0` (a luz de hoje).

use std::collections::BTreeMap;

use render_core::ies::parse_str;
use render_core::scene::{LightKind, SceneLight};
use render_core::Vec3;
use render_raster::frame_lights::{FrameLights, FRAME_LIGHTS_CAPACITY};
use render_raster::ies_cpu::ies_factor;
use render_raster::ies_lights::{ies_grid, resolve_ies, IES_SHADER};
use render_raster::params::{IES_TEXTURE_HEIGHT, IES_TEXTURE_WIDTH};
use render_raster::readback::read_texture;
use render_raster::{GpuContext, GpuError};

const SIDE: u32 = 16;

/// Rampa linear em θ (1,0 em 0°, 0,0 em 180°), candelas exatas em f16.
const RAMPA: &str = "\
IESNA:LM-63-2002
[TEST] rampa linear de teste W22a
TILT=NONE
1 1000 1 5 1 1 2 0.1 0.1 0.0
1.0 1.0 1.0
0 45 90 135 180
0
1000 750 500 250 0
";

const ISOTROPICO: &str = "\
IESNA91
[TEST] isotrópico de teste W22a
TILT=NONE
1 1000 1 3 1 1 2 0.1 0.1 0.0
1.0 1.0 1.0
0 90 180
0
1000 1000 1000
";

/// Compute do teste: lê o fator IES numa grade 16 × 16 de direções.
const TEST_ENTRY: &str = r#"
@group(0) @binding(0) var ies_texture: texture_2d_array<f32>;
@group(1) @binding(0) var ies_out: texture_storage_2d<r32float, write>;

@compute @workgroup_size(8, 8)
fn cs_ies(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= 16u || gid.y >= 16u) {
        return;
    }
    let theta = f32(gid.x) * 0.2;
    let phi = f32(gid.y) * 0.4;
    let axis = vec3<f32>(0.0, 0.0, -1.0);
    let right = vec3<f32>(-1.0, 0.0, 0.0);
    let up = vec3<f32>(0.0, 1.0, 0.0);
    let st = sin(theta);
    let d = axis * cos(theta) + right * (st * cos(phi)) + up * (st * sin(phi));
    let factor = ies_profile_factor(ies_texture, -d, axis, 1u);
    textureStore(ies_out, vec2<i32>(gid.xy), vec4<f32>(factor, 0.0, 0.0, 0.0));
}
"#;

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

fn luz() -> SceneLight {
    SceneLight {
        id: "luz".to_owned(),
        kind: LightKind::Point,
        position: Vec3::new(0.0, 0.0, 2.0),
        direction: Some(Vec3::new(0.0, 0.0, -1.0)),
        color: "#ffffff".to_owned(),
        intensity: 1000.0,
        unit: "cd".to_owned(),
        range: Some(10.0),
        ies: Some("rampa.ies".to_owned()),
        ..SceneLight::default()
    }
}

/// Direção `l` (superfície → luz) da grade do compute, em CPU.
fn direcao(x: u32, y: u32) -> [f32; 3] {
    let theta = x as f32 * 0.2;
    let phi = y as f32 * 0.4;
    let st = theta.sin();
    let d = [-(st * phi.cos()), st * phi.sin(), -theta.cos()];
    [-d[0], -d[1], -d[2]]
}

/// Roda o compute do teste sobre o `ies_view()` do `FrameLights` e devolve os fatores.
fn fatores(gpu: &GpuContext, lights: &FrameLights) -> Vec<f32> {
    let output = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("teste.ies.out"),
        size: wgpu::Extent3d {
            width: SIDE,
            height: SIDE,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::R32Float,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let output_view = output.create_view(&wgpu::TextureViewDescriptor::default());
    let ies_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("teste.ies.texture.layout"),
        entries: &[wgpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2Array,
                multisampled: false,
            },
            count: None,
        }],
    });
    let output_layout = gpu.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("teste.ies.out.layout"),
        entries: &[wgpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format: wgpu::TextureFormat::R32Float,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        }],
    });
    let ies_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("teste.ies.texture.bind"),
        layout: &ies_layout,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: wgpu::BindingResource::TextureView(lights.ies_view()),
        }],
    });
    let output_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("teste.ies.out.bind"),
        layout: &output_layout,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: wgpu::BindingResource::TextureView(&output_view),
        }],
    });
    let source = format!("{IES_SHADER}\n{TEST_ENTRY}");
    let module = gpu.device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("teste.ies"),
        source: wgpu::ShaderSource::Wgsl(source.into()),
    });
    let pipeline_layout = gpu.device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("teste.ies.layout"),
        bind_group_layouts: &[Some(&ies_layout), Some(&output_layout)],
        immediate_size: 0,
    });
    let pipeline = gpu.device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("teste.ies.pipeline"),
        layout: Some(&pipeline_layout),
        module: &module,
        entry_point: Some("cs_ies"),
        compilation_options: wgpu::PipelineCompilationOptions::default(),
        cache: None,
    });
    let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.ies") });
    {
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("teste.ies.pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&pipeline);
        pass.set_bind_group(0, &ies_bind, &[]);
        pass.set_bind_group(1, &output_bind, &[]);
        pass.dispatch_workgroups(SIDE.div_ceil(8), SIDE.div_ceil(8), 1);
    }
    gpu.queue.submit(Some(encoder.finish()));
    let bytes = read_texture(gpu, &output, SIDE, SIDE).expect("leitura dos fatores IES");
    bytes
        .chunks_exact(4) // `R32Float`: 4 bytes por texel
        .map(|canal| f32::from_le_bytes([canal[0], canal[1], canal[2], canal[3]]))
        .collect()
}

fn perfil(texto: &str) -> render_core::ies::IesProfile {
    parse_str(texto).expect("fixture IES válida")
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn fator_ies_da_gpu_bate_com_a_referencia_em_cpu() {
    let Some(mut gpu) = try_gpu() else {
        eprintln!("ies_gpu: sem GPU/wgpu nesta máquina");
        return;
    };
    let layout = FrameLights::create_bind_group_layout(&gpu.device, FRAME_LIGHTS_CAPACITY.min(8));
    let lights = FrameLights::new(&mut gpu, FRAME_LIGHTS_CAPACITY.min(8), &layout, SIDE, SIDE);
    let scene = vec![luz()];
    let mut packs = lights.upload(&gpu.queue, &scene, [0.0, 0.0, 4.0]);

    let mut profiles = BTreeMap::new();
    profiles.insert("luz".to_owned(), perfil(RAMPA));
    let ies = resolve_ies(&scene, &profiles);
    assert_eq!(ies.count(), 1);
    assert_eq!(lights.apply_ies(&gpu.queue, &mut packs, &ies), 1, "uma luz com perfil");
    // A ligação: o registro do grupo 3 carrega a camada + 1 (`0` seria “sem perfil”).
    assert_eq!(packs.point.lights[0].info[3], 1);

    let gpu_fatores = fatores(&gpu, &lights);
    let grid = ies_grid(&perfil(RAMPA));
    let mut max_error = 0.0_f32;
    for y in 0..SIDE {
        for x in 0..SIDE {
            let esperado = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(x, y), [0.0, 0.0, -1.0]);
            let got = gpu_fatores[(y * SIDE + x) as usize];
            max_error = max_error.max((got - esperado).abs());
        }
    }
    // Diferença só da quantização do `R16Float` (2^-11 ≈ 4,9e-4) e do `acos`/`atan2` das duas contas.
    assert!(max_error < 2.0e-3, "erro máximo GPU×CPU = {max_error}");
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn perfil_isotropico_devolve_fator_um_exato() {
    let Some(mut gpu) = try_gpu() else {
        eprintln!("ies_gpu: sem GPU/wgpu nesta máquina");
        return;
    };
    let layout = FrameLights::create_bind_group_layout(&gpu.device, FRAME_LIGHTS_CAPACITY.min(8));
    let lights = FrameLights::new(&mut gpu, FRAME_LIGHTS_CAPACITY.min(8), &layout, SIDE, SIDE);
    let scene = vec![luz()];
    let mut packs = lights.upload(&gpu.queue, &scene, [0.0, 0.0, 4.0]);
    let mut profiles = BTreeMap::new();
    profiles.insert("luz".to_owned(), perfil(ISOTROPICO));
    let ies = resolve_ies(&scene, &profiles);
    assert_eq!(lights.apply_ies(&gpu.queue, &mut packs, &ies), 1);
    let gpu_fatores = fatores(&gpu, &lights);
    assert!(
        gpu_fatores.iter().all(|fator| *fator == 1.0),
        "perfil isotrópico deve dar 1,0 exato (a luz de hoje); máx: {}",
        gpu_fatores.iter().cloned().fold(f32::MIN, f32::max)
    );
}
