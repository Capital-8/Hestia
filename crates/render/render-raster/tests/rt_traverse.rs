//! F4.1/F4.2: travessia BVH2 em compute — casos literais à mão e paridade GPU×CPU.
//! Pula sem adaptador (`GpuError::NoAdapter`), como os demais testes de GPU.

use render_core::Bvh;
use render_raster::rt::scene_gen::{box_city, push_box, sphere_dir, Lcg};
use render_raster::rt::{GpuBvh, GpuHit, GpuRay, RtTraverser, TraceMode, MISS_PRIM};
use render_raster::{GpuContext, GpuError};

const T_MIN: f32 = 1e-6;

fn gpu() -> Option<GpuContext> {
    match GpuContext::new_blocking() {
        Ok(gpu) => Some(gpu),
        Err(GpuError::NoAdapter) => {
            eprintln!("sem adaptador wgpu: teste pulado");
            None
        }
        Err(error) => panic!("{error}"),
    }
}

fn ray(origin: [f32; 3], dir: [f32; 3], t_max: f32) -> GpuRay {
    GpuRay {
        origin,
        t_min: T_MIN,
        dir,
        t_max,
    }
}

fn trace(gpu: &GpuContext, positions: &[[f32; 3]], indices: &[u32], rays: &[GpuRay], mode: TraceMode) -> Vec<GpuHit> {
    let bvh = Bvh::build(positions, indices).expect("build");
    let gpu_bvh = GpuBvh::upload(gpu, &bvh, positions, indices).expect("upload");
    RtTraverser::new(gpu).trace(gpu, &gpu_bvh, rays, mode).expect("trace")
}

fn unit_triangle() -> (Vec<[f32; 3]>, Vec<u32>) {
    (vec![[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]], vec![0, 1, 2])
}

#[test]
fn triangulo_unitario_casos_literais() {
    let Some(gpu) = gpu() else { return };
    let (p, i) = unit_triangle();
    let rays = [
        ray([0.25, 0.25, 1.0], [0.0, 0.0, -1.0], 100.0), // axial
        ray([2.0, 2.0, 1.0], [0.0, 0.0, -1.0], 100.0),   // passa fora
        ray([0.25, 0.25, 1.0], [1.0, 0.0, 0.0], 100.0),  // paralelo ao plano
        ray([0.25, 0.25, -1.0], [0.0, 0.0, 1.0], 100.0), // dupla face (origem abaixo)
    ];
    let hits = trace(&gpu, &p, &i, &rays, TraceMode::Closest);
    assert!(hits[0].is_hit());
    assert!((hits[0].t - 1.0).abs() < 1e-6, "t = {}", hits[0].t);
    assert!((hits[0].u - 0.25).abs() < 1e-6 && (hits[0].v - 0.25).abs() < 1e-6);
    assert_eq!(hits[0].prim, 0);
    assert_eq!(hits[1].prim, MISS_PRIM);
    assert_eq!(hits[2].prim, MISS_PRIM);
    assert!(hits[3].is_hit());
    assert!((hits[3].t - 1.0).abs() < 1e-6, "t = {}", hits[3].t);
}

#[test]
fn caixa_2x2x2_closest_e_any_hit() {
    let Some(gpu) = gpu() else { return };
    let (mut p, mut i) = (Vec::new(), Vec::new());
    push_box(&mut p, &mut i, [-1.0, -1.0, -1.0], [1.0, 1.0, 1.0]);
    let origin = [-5.0, 0.0, 0.0];
    let dir = [1.0, 0.0, 0.0];
    let closest = trace(&gpu, &p, &i, &[ray(origin, dir, 100.0)], TraceMode::Closest);
    assert!(closest[0].is_hit());
    assert!((closest[0].t - 4.0).abs() < 1e-5, "t = {}", closest[0].t);
    let short = trace(&gpu, &p, &i, &[ray(origin, dir, 3.0)], TraceMode::Any);
    assert_eq!(short[0].prim, MISS_PRIM, "any-hit com t_max = 3 deve errar");
    let long = trace(&gpu, &p, &i, &[ray(origin, dir, 5.0)], TraceMode::Any);
    assert!(long[0].is_hit(), "any-hit com t_max = 5 deve acertar");
}

/// Cena de ~5 mil triângulos e 10 000 raios determinísticos (origens no volume, direções na esfera).
fn parity_inputs() -> (Vec<[f32; 3]>, Vec<u32>, Vec<GpuRay>) {
    let (p, i) = box_city(20, 10.0, 6.0, 5.0, 40.0, 7);
    let mut rng = Lcg::new(12_345);
    let rays = (0..10_000)
        .map(|_| {
            let origin = [rng.next_f32() * 200.0, rng.next_f32() * 200.0, 0.5 + rng.next_f32() * 60.0];
            ray(origin, sphere_dir(&mut rng), f32::INFINITY)
        })
        .collect();
    (p, i, rays)
}

#[test]
fn paridade_gpu_cpu_em_10000_raios() {
    let Some(gpu) = gpu() else { return };
    let (p, i, rays) = parity_inputs();
    assert!(i.len() / 3 > 4_000);
    let bvh = Bvh::build(&p, &i).expect("build");
    bvh.validate(&p, &i).expect("validate");
    let gpu_bvh = GpuBvh::upload(&gpu, &bvh, &p, &i).expect("upload");
    let traverser = RtTraverser::new(&gpu);
    let closest = traverser.trace(&gpu, &gpu_bvh, &rays, TraceMode::Closest).expect("closest");

    // Any-hit: t_max = metade ou 1,5× do t do CPU (sem empate de borda); erra ⇒ t_max aleatório.
    let mut any_rays = Vec::with_capacity(rays.len());
    let mut expect_hit = Vec::with_capacity(rays.len());
    let mut rng = Lcg::new(99);
    let (mut hits, mut tie_prims) = (0usize, 0usize);
    for (n, (r, g)) in rays.iter().zip(&closest).enumerate() {
        let cpu = bvh.intersect(&p, &i, r.origin, r.dir, f32::INFINITY);
        match cpu {
            Some(c) => {
                hits += 1;
                assert!(g.is_hit(), "raio {n}: CPU acertou (t = {}), GPU errou", c.t);
                assert!((g.t - c.t).abs() <= 1e-4 * c.t, "raio {n}: t GPU {} × CPU {}", g.t, c.t);
                if g.prim != c.tri {
                    // Empate de ε documentado: outro triângulo no mesmo t (aresta compartilhada).
                    tie_prims += 1;
                }
                let factor = if n % 2 == 0 { 0.5 } else { 1.5 };
                any_rays.push(ray(r.origin, r.dir, c.t * factor));
                expect_hit.push(n % 2 != 0);
            }
            None => {
                assert!(!g.is_hit(), "raio {n}: CPU errou, GPU acertou em t = {}", g.t);
                any_rays.push(ray(r.origin, r.dir, 1.0 + 300.0 * rng.next_f32()));
                expect_hit.push(false);
            }
        }
    }
    assert!(hits > 3_000, "cena deve gerar muitos acertos: {hits}");
    assert!(tie_prims * 1000 <= rays.len(), "empates de prim_id demais: {tie_prims}");
    eprintln!("paridade: {hits} acertos, {tie_prims} empates de prim_id");

    let any = traverser.trace(&gpu, &gpu_bvh, &any_rays, TraceMode::Any).expect("any");
    for (n, (h, want)) in any.iter().zip(&expect_hit).enumerate() {
        assert_eq!(h.is_hit(), *want, "any-hit do raio {n} discorda do closest-hit");
    }
}

#[test]
fn travessia_e_deterministica_em_3_execucoes() {
    let Some(gpu) = gpu() else { return };
    let (p, i, rays) = parity_inputs();
    let bvh = Bvh::build(&p, &i).expect("build");
    let gpu_bvh = GpuBvh::upload(&gpu, &bvh, &p, &i).expect("upload");
    let traverser = RtTraverser::new(&gpu);
    let run = || bytemuck::cast_slice::<GpuHit, u8>(&traverser.trace(&gpu, &gpu_bvh, &rays, TraceMode::Closest).expect("trace")).to_vec();
    let first = run();
    assert_eq!(first, run());
    assert_eq!(first, run());
}
