//! Recomeçar o volume de luz indireta sem mudar nada tem de dar a mesma luz de uma abertura nova.
//!
//! Usa a placa. Sem adaptador sai sem falhar.
//! `~/hestia-tools/pesado.sh cargo test -p render-raster --test ddgi_recomeco_gpu -- --ignored --test-threads=1`

use render_core::Bvh;
use render_raster::ddgi::{DdgiFrameDesc, DdgiPass, DdgiTraceInputs};
use render_raster::ddgi_cpu::DdgiGrid;
use render_raster::pipeline::RasterPipelines;
use render_raster::readback::read_texture;
use render_raster::rt::{GpuBvh, GpuTriSurface};
use render_raster::{GpuContext, GpuError};
use wgpu::util::DeviceExt;

const SONDAS: u32 = 384;
const PASSADAS: u32 = 8;

/// Sala fechada de 4 × 4 × 3 m, paredes claras; o teto tem metade aberta para o céu.
fn sala() -> (Vec<[f32; 3]>, Vec<u32>, Vec<GpuTriSurface>) {
    let (mut posicoes, mut indices, mut superficies) = (Vec::new(), Vec::new(), Vec::new());
    let mut face = |quad: [[f32; 3]; 4], normal: [f32; 3]| {
        let base = posicoes.len() as u32;
        posicoes.extend_from_slice(&quad);
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        let superficie = GpuTriSurface {
            albedo_metal: [0.8, 0.8, 0.8, 0.0],
            emissive_flags: [0.0, 0.0, 0.0, 1.0],
            normal_pad: [normal[0], normal[1], normal[2], 0.9],
        };
        superficies.extend_from_slice(&[superficie, superficie]);
    };
    face([[0.0, 0.0, 0.0], [4.0, 0.0, 0.0], [4.0, 4.0, 0.0], [0.0, 4.0, 0.0]], [0.0, 0.0, 1.0]);
    face([[0.0, 0.0, 3.0], [0.0, 4.0, 3.0], [2.0, 4.0, 3.0], [2.0, 0.0, 3.0]], [0.0, 0.0, -1.0]);
    face([[0.0, 0.0, 0.0], [0.0, 4.0, 0.0], [0.0, 4.0, 3.0], [0.0, 0.0, 3.0]], [1.0, 0.0, 0.0]);
    face([[4.0, 0.0, 0.0], [4.0, 0.0, 3.0], [4.0, 4.0, 3.0], [4.0, 4.0, 0.0]], [-1.0, 0.0, 0.0]);
    face([[0.0, 0.0, 0.0], [0.0, 0.0, 3.0], [4.0, 0.0, 3.0], [4.0, 0.0, 0.0]], [0.0, 1.0, 0.0]);
    face([[0.0, 4.0, 0.0], [4.0, 4.0, 0.0], [4.0, 4.0, 3.0], [0.0, 4.0, 3.0]], [0.0, -1.0, 0.0]);
    (posicoes, indices, superficies)
}

/// Passadas completas na ordem da prévia: sementes iguais nas três primeiras, depois uma por passo.
fn atualizar(gpu: &GpuContext, pass: &mut DdgiPass, entradas: &DdgiTraceInputs<'_>) -> Vec<u8> {
    let grade = DdgiGrid {
        origin: [-0.3, -0.3, -0.3],
        spacing: [0.3, 0.3, 0.5],
        counts: [16, 16, 8],
    };
    let total = grade.total_probes();
    for passo in 0..(PASSADAS * total).div_ceil(SONDAS) {
        let feitas = passo * SONDAS / total;
        let desc = DdgiFrameDesc {
            grid: grade,
            start_probe: (passo * SONDAS) % total,
            probe_count: SONDAS,
            rays_per_probe: 32,
            seed: if feitas < 3 { 0 } else { passo + 1 },
            hysteresis: 0.96,
            ambient_strength: 0.35,
            sun_dir: [0.4, 0.1, 0.9],
            sun_color: [2.5, 2.4, 2.2],
            sky_zenith: [0.3, 0.5, 0.9],
            sky_horizon: [0.7, 0.8, 0.9],
            night: 0.0,
            ground_enabled: false,
            ground_color: [0.2, 0.2, 0.2],
            night_boost: 1.0,
            gi_scale: 1.0,
            interior: false,
        };
        let mut encoder = gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: None });
        pass.encode_trace(&gpu.device, &gpu.queue, &mut encoder, &desc, entradas);
        pass.encode_integrate(&mut encoder, SONDAS);
        gpu.queue.submit(Some(encoder.finish()));
    }
    let textura = pass.irradiance_texture();
    read_texture(gpu, textura, textura.width(), textura.height()).expect("leitura do atlas")
}

#[test]
#[ignore = "usa a placa"]
fn recomecar_sem_mudar_nada_da_a_mesma_luz() {
    let gpu = match GpuContext::new_blocking() {
        Ok(gpu) => gpu,
        Err(GpuError::NoAdapter) => return,
        Err(erro) => panic!("device wgpu indisponível: {erro}"),
    };
    let pipelines = RasterPipelines::new(&gpu.device);
    let mut pass = DdgiPass::new(&gpu.device, &gpu.queue, &pipelines.frame_layout).expect("volume");
    let (posicoes, indices, superficies) = sala();
    let bvh = GpuBvh::upload(&gpu, &Bvh::build(&posicoes, &indices).expect("bvh"), &posicoes, &indices).expect("bvh na placa");
    let buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: None,
        contents: bytemuck::cast_slice(&superficies),
        usage: wgpu::BufferUsages::STORAGE,
    });
    let entradas = DdgiTraceInputs {
        bvh: &bvh,
        tri_surfaces: &buffer,
    };
    let nova = atualizar(&gpu, &mut pass, &entradas);
    for vez in 1..=3 {
        pass.recomecar();
        let de_novo = atualizar(&gpu, &mut pass, &entradas);
        let diferentes = nova.iter().zip(&de_novo).filter(|(a, b)| a != b).count();
        assert_eq!(diferentes, 0, "recomeço {vez}: {diferentes} bytes do atlas mudaram");
    }
    // Sem recomeçar, a mesma quantidade de passadas parte da luz anterior: é o que o recomeço precisa apagar.
    let seguida = atualizar(&gpu, &mut pass, &entradas);
    assert_ne!(nova, seguida, "o teste não distingue partir do zero de continuar");
}
