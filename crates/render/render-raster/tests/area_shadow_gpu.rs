//! W22a: sombra por raio das luzes de área na GPU contra a referência em CPU (`area_shadow_cpu.rs`).
//!
//! ESCRITO E NÃO EXECUTADO nesta frente (regra de GPU: só na janela de validação de qualidade, um
//! teste por vez, pelo `pesado.sh`, app fechado). Comando da validação:
//! `~/hestia-tools/pesado.sh cargo test -p render-raster --test area_shadow_gpu -- --ignored --test-threads=1`
//! Sem adaptador, o teste sai sem falhar (`GpuError::NoAdapter`).
//!
//! A cena em CPU é um piso de 4 × 4 m em `z = 0` e uma prateleira em `z = 0,5` cobrindo `x ≤ 0`
//! (dois triângulos). A luz de área é um retângulo 1 × 1 m em `(0, 0, 1)` emitindo para baixo, com
//! `castShadow`. O GBuffer é sintético (profundidade do piso projetada pela câmera, normais `+Z`).
//! O teste lê a máscara nos pixels de três pontos de mundo e compara com `area_shadow_visibility`
//! na **mesma** semente de pixel (`area_shadow_rotation`), com 16 amostras.

use render_core::scene::{LightKind, SceneLight};
use render_core::{Bvh, Camera, Mat4, Vec3};
use render_raster::area_lights::{resolve_area_lights, AreaLightPack};
use render_raster::area_shadow_cpu::{area_shadow_rotation, area_shadow_visibility};
use render_raster::params::{RT_ORIGIN_OFFSET_BASE_M, RT_ORIGIN_OFFSET_PER_DEPTH, RT_ORIGIN_OFFSET_PER_DIST, RT_T_MIN_BASE_M, RT_T_MIN_PER_DEPTH};
use render_raster::readback::read_texture;
use render_raster::rt::{assign_area_shadow_layers, select_area_shadow_lights, GpuBvh, RtAreaShadowInputs, RtAreaShadowParams, RtAreaShadowPass};
use render_raster::{FrameUniforms, GpuContext, GpuError};
use wgpu::util::DeviceExt;

const SIDE: u32 = 64;
const SAMPLES: u32 = 16;

fn try_gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => None,
        Err(error) => panic!("device wgpu indisponível: {error}"),
    }
}

fn uniform_matrix(matrix: &Mat4) -> [[f32; 4]; 4] {
    let m = &matrix.0;
    [
        [m[0], m[1], m[2], m[3]],
        [m[4], m[5], m[6], m[7]],
        [m[8], m[9], m[10], m[11]],
        [m[12], m[13], m[14], m[15]],
    ]
}

/// Piso 4 × 4 em `z = 0` mais a prateleira `x ≤ 0` em `z = 0,5` (dois triângulos).
fn cena() -> (Vec<[f32; 3]>, Vec<u32>) {
    let mut positions = vec![[-2.0, -2.0, 0.0], [2.0, -2.0, 0.0], [2.0, 2.0, 0.0], [-2.0, 2.0, 0.0]];
    let mut indices = vec![0, 1, 2, 0, 2, 3];
    let base = positions.len() as u32;
    positions.extend_from_slice(&[[-2.0, -2.0, 0.5], [0.0, -2.0, 0.5], [0.0, 2.0, 0.5], [-2.0, 2.0, 0.5]]);
    indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    (positions, indices)
}

/// Retângulo 1 × 1 m em `(0, 0, 1)` emitindo para baixo, com `castShadow`.
fn luz() -> SceneLight {
    SceneLight {
        id: "area".to_owned(),
        kind: LightKind::Area,
        position: Vec3::new(0.0, 0.0, 1.0),
        direction: Some(Vec3::new(0.0, 0.0, -1.0)),
        color: "#ffffff".to_owned(),
        intensity: 1.0,
        unit: "cd/m2".to_owned(),
        width: Some(1.0),
        height: Some(1.0),
        cast_shadow: true,
        ..SceneLight::default()
    }
}

fn textura(gpu: &GpuContext, label: &str, format: wgpu::TextureFormat, layers: u32, usage: wgpu::TextureUsages) -> (wgpu::Texture, wgpu::TextureView) {
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: SIDE,
            height: SIDE,
            depth_or_array_layers: layers,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn mascara_da_area_bate_com_a_referencia_em_cpu() {
    let Some(gpu) = try_gpu() else {
        eprintln!("area_shadow_gpu: sem GPU/wgpu nesta máquina");
        return;
    };
    let (positions, indices) = cena();
    let bvh = Bvh::build(&positions, &indices).expect("BVH da cena");
    let gpu_bvh = GpuBvh::upload(&gpu, &bvh, &positions, &indices).expect("upload do BVH");

    // Câmera a 4 m olhando para o piso; profundidade do piso projetada por pixel (reverse-Z).
    let mut camera = Camera::look_at(Vec3::new(0.0, 0.0, 4.0), Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 1.0, 0.0));
    camera.fov_y = 0.8;
    let aspect = 1.0;
    let view = camera.view_matrix().expect("view");
    let projection = camera.projection_matrix(aspect, true).expect("projeção");
    let view_projection = projection.mul_mat4(&view);
    let inverse = view_projection.inverse().expect("inversa da VP");
    let (depth_a, depth_b) = camera.depth_reconstruction(true);
    let tan = (camera.fov_y * 0.5).tan();
    let height = 4.0_f32;
    let mut depth_data = Vec::with_capacity((SIDE * SIDE) as usize);
    for y in 0..SIDE {
        for x in 0..SIDE {
            let ndc_x = (x as f32 + 0.5) / SIDE as f32 * 2.0 - 1.0;
            let ndc_y = 1.0 - (y as f32 + 0.5) / SIDE as f32 * 2.0;
            let world = Vec3::new(ndc_x * tan * aspect * height, ndc_y * tan * height, 0.0);
            let view_pos = view.transform_point(world);
            let ndc = camera.project_view_to_ndc(view_pos, aspect, true).expect("ndc do piso");
            depth_data.push(ndc.z);
        }
    }
    let (depth, depth_view) = textura(
        &gpu,
        "teste.area_shadow.depth",
        wgpu::TextureFormat::Depth32Float,
        1,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    gpu.queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &depth,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        bytemuck::cast_slice(&depth_data),
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(SIDE * 4),
            rows_per_image: Some(SIDE),
        },
        wgpu::Extent3d {
            width: SIDE,
            height: SIDE,
            depth_or_array_layers: 1,
        },
    );
    // Normais sintéticas: geométrica octaédrica de +Z é (0, 0); a de sombreamento é (0, 0, 1, 1).
    let normais = [0.0_f32, 0.0, 0.0, 1.0].repeat((SIDE * SIDE) as usize);
    let (geom, geom_view) = textura(
        &gpu,
        "teste.area_shadow.geom",
        wgpu::TextureFormat::Rgba32Float,
        1,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    let (normal, normal_view) = textura(
        &gpu,
        "teste.area_shadow.normal",
        wgpu::TextureFormat::Rgba32Float,
        1,
        wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
    );
    let mut shading = Vec::with_capacity(normais.len());
    for _ in 0..(SIDE * SIDE) {
        shading.extend_from_slice(&[0.0_f32, 0.0, 1.0, 1.0]);
    }
    for (texture, data) in [(&geom, &normais), (&normal, &shading)] {
        gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytemuck::cast_slice(data),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(SIDE * 16),
                rows_per_image: Some(SIDE),
            },
            wgpu::Extent3d {
                width: SIDE,
                height: SIDE,
                depth_or_array_layers: 1,
            },
        );
    }

    // Pacote da luz de área com a camada de sombra 0 e o buffer no formato do compute.
    let lights = vec![luz()];
    let mut pack: AreaLightPack = resolve_area_lights(&lights, 8);
    let layer_ids = select_area_shadow_lights(&lights, [0.0, 0.0, 4.0], 4);
    assert_eq!(layer_ids, vec!["area".to_owned()]);
    let shadow = assign_area_shadow_layers(&mut pack, &layer_ids, 4);
    assert_eq!(shadow.len(), 1);
    assert_eq!(pack.lights[0].info[2], 0, "primeira camada de sombra de área");
    let shadow_lights = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("teste.area_shadow.lights"),
        contents: bytemuck::cast_slice(&shadow),
        usage: wgpu::BufferUsages::STORAGE,
    });
    let (mask, _mask_2d) = textura(
        &gpu,
        "teste.area_shadow.mask",
        wgpu::TextureFormat::R32Float,
        1,
        wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
    );
    let mask_view = mask.create_view(&wgpu::TextureViewDescriptor {
        dimension: Some(wgpu::TextureViewDimension::D2Array),
        ..wgpu::TextureViewDescriptor::default()
    });

    let uniform = FrameUniforms {
        view_proj: uniform_matrix(&view_projection),
        inv_view_proj: uniform_matrix(&inverse),
        camera_pos: [0.0, 0.0, 4.0, 1.0],
        sun_dir: [0.0, 0.0, 1.0, 0.0],
        sun_color: [0.0; 4],
        sky_zenith: [0.0; 4],
        sky_horizon: [0.0; 4],
        depth_ab: [depth_a, depth_b, 0.0, 0.0],
        lighting: [0.0; 4],
        screen: [SIDE as f32, SIDE as f32, 1.0 / SIDE as f32, 1.0 / SIDE as f32],
        prev_view_proj: uniform_matrix(&view_projection),
        jitter: [0.0; 4],
    };
    let frame = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("teste.area_shadow.frame"),
        contents: bytemuck::bytes_of(&uniform),
        usage: wgpu::BufferUsages::UNIFORM,
    });

    let pass = RtAreaShadowPass::new(&gpu);
    let params = RtAreaShadowParams {
        counts: [1, SIDE, SIDE, SAMPLES],
        offsets: [RT_ORIGIN_OFFSET_BASE_M, RT_ORIGIN_OFFSET_PER_DIST, RT_ORIGIN_OFFSET_PER_DEPTH, RT_T_MIN_BASE_M],
        ray: [RT_T_MIN_PER_DEPTH, 0.0, 0.0, 0.0],
    };
    let inputs = RtAreaShadowInputs {
        frame: &frame,
        bvh: &gpu_bvh,
        depth: &depth_view,
        geom_normal: &geom_view,
        normal_rough: &normal_view,
        shadow_lights: &shadow_lights,
        mask: &mask_view,
    };
    let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("teste.area_shadow"),
    });
    let rays = pass.record(&gpu, &mut encoder, &inputs, &params);
    assert_eq!(rays, u64::from(SIDE) * u64::from(SIDE) * u64::from(SAMPLES));
    gpu.queue.submit(Some(encoder.finish()));
    let bytes = read_texture(&gpu, &mask, SIDE, SIDE).expect("leitura da máscara");
    let visibility: Vec<f32> = bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();

    // Pixel de mundo na câmera (a mesma conta do `fs_direct`); a posição de mundo do piso é a que
    // gerou a profundidade.
    let pixel_de = |p: Vec3| {
        let v = view.transform_point(p);
        let ndc = camera.project_view_to_ndc(v, aspect, true).expect("ndc");
        let x = ((ndc.x * 0.5 + 0.5) * SIDE as f32).floor().clamp(0.0, SIDE as f32 - 1.0) as usize;
        let y = ((0.5 - ndc.y * 0.5) * SIDE as f32).floor().clamp(0.0, SIDE as f32 - 1.0) as usize;
        (x, y)
    };
    let pontos = [
        Vec3::new(-1.0, 0.0, 0.0), // atrás da prateleira: 0
        Vec3::new(1.0, 0.0, 0.0),  // do lado livre: 1
        Vec3::new(0.3, 0.0, 0.0),  // meia obstrução: entre 0 e 1
    ];
    let gpu_light = pack.lights[0];
    let mut valores = Vec::new();
    for ponto in pontos {
        let (x, y) = pixel_de(ponto);
        let gpu_value = visibility[y * SIDE as usize + x];
        let rotation = area_shadow_rotation(x as u32, y as u32);
        // O shader usa a rotação da semente em `[0,1)`; a CPU multiplica por `τ` no raio do disco
        // (aqui o retângulo só usa `rot` direto, então a rotação é a mesma).
        let cpu_value = area_shadow_visibility(
            &bvh,
            &positions,
            &indices,
            [ponto.x, ponto.y, ponto.z],
            [0.0, 0.0, 1.0],
            4.0,
            &gpu_light,
            SAMPLES,
            rotation,
        );
        let delta = (gpu_value - cpu_value).abs();
        assert!(delta <= 0.02, "pixel ({x}, {y}) em {ponto:?}: GPU {gpu_value} × CPU {cpu_value}");
        valores.push((gpu_value, cpu_value));
    }
    assert!(valores[0].0 < 0.01, "atrás da prateleira: {}", valores[0].0);
    assert!(valores[1].0 > 0.99, "do lado livre: {}", valores[1].0);
    assert!(valores[2].0 > 0.0 && valores[2].0 < 1.0, "meia obstrução: {}", valores[2].0);
}
