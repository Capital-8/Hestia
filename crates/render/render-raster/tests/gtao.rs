//! F2.5: GTAO em meia resolução + luz hemisférica SH9 (`ao.rs`, `shaders/ao.wgsl`, `fs_ambient`).
//!
//! Cenas sintéticas com céu constante `L = 1` e sol desligado: o ambiente vale `albedo · 0,35 · AO`
//! (`E/π = L` para qualquer normal), então a luminância do HDR isola a oclusão. Pula sem adaptador
//! (`GpuError::NoAdapter`), como `shadows.rs`.
//!
//! Entrega visual: com `HESTIA_F25_OUT=<pasta>` os testes gravam PNGs (ambiente sem tonemap, sRGB aproximado).

use std::path::PathBuf;
use std::sync::Arc;

use render_core::{AoPlan, Camera, Mat4, QualityPlan, Tier, Vec3};
use render_raster::ao::AoRun;
use render_raster::readback::{f16_to_f32, read_texture};
use render_raster::{
    AoPass, EdgesPass, FrameTargets, FrameUniforms, GpuContext, GpuError, GpuMesh, MaterialDraw, MaterialEntry, MaterialGpu, RasterPipelines, UploadedEntity,
    Vertex,
};
use wgpu::util::DeviceExt;

/// Lado do alvo (pixels).
const SIDE: u32 = 256;
/// Albedo linear de piso e caixa (#808080 decodificado pela EOTF, como em `shadows.rs`).
const ALBEDO: [f32; 3] = [0.2158, 0.2158, 0.2158];
/// Índice do material do teste na tabela (0 é o neutro de fallback).
const AO_MATERIAL: u32 = 1;

/// Material das cenas de AO: albedo de `ALBEDO`, roughness 0,8, metalness 0 e specular 0 (mede só a difusa).
fn ao_material() -> MaterialEntry {
    let mut gpu = MaterialGpu::neutral();
    gpu.color = [ALBEDO[0], ALBEDO[1], ALBEDO[2], 1.0];
    gpu.params = [0.8, 0.0, 0.0, 1.0];
    MaterialEntry::plain(gpu, false)
}
/// Intensidade do ambiente da F1 (`AMBIENT_STRENGTH` em `frame_graph.rs`).
const AMBIENT_STRENGTH: f32 = 0.35;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Scene {
    /// Piso 30×30 m e caixa 4×4×4 m no centro; câmera oblíqua (a parede da face de −X e −Y fica visível).
    /// De cima, a parede some atrás do topo da caixa e o espaço de tela não a enxerga.
    Box,
    /// Piso e duas paredes de 4 m que formam um canto interno de 90°; câmera oblíqua.
    Corner,
    /// Parede em x = 0 e caixa 3,8 m à frente dela (fora do alcance do GTAO); câmera rasante.
    Halo,
}

fn push_box(vertices: &mut Vec<Vertex>, indices: &mut Vec<u32>, min: [f32; 3], max: [f32; 3]) {
    let [x0, y0, z0] = min;
    let [x1, y1, z1] = max;
    let faces: [([f32; 3], [[f32; 3]; 4]); 6] = [
        ([0.0, 0.0, 1.0], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]),
        ([0.0, 0.0, -1.0], [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]]),
        ([1.0, 0.0, 0.0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]),
        ([-1.0, 0.0, 0.0], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]]),
        ([0.0, 1.0, 0.0], [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]),
        ([0.0, -1.0, 0.0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]),
    ];
    for (normal, corners) in faces {
        let base = vertices.len() as u32;
        for corner in corners {
            vertices.push(Vertex {
                position: corner,
                normal,
                uv: [0.0, 0.0],
            });
        }
        let e1 = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1], corners[1][2] - corners[0][2]];
        let e2 = [corners[2][0] - corners[0][0], corners[2][1] - corners[0][1], corners[2][2] - corners[0][2]];
        let geometric = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        let dot = geometric[0] * normal[0] + geometric[1] * normal[1] + geometric[2] * normal[2];
        let quad = if dot < 0.0 { [0, 2, 1, 0, 3, 2] } else { [0, 1, 2, 0, 2, 3] };
        indices.extend(quad.iter().map(|i| base + i));
    }
}

/// Caixas que formam a cena (cada uma vira uma entidade com o próprio mesh).
fn scene_parts(scene: Scene) -> Vec<([f32; 3], [f32; 3])> {
    match scene {
        Scene::Box => vec![([-15.0, -15.0, -0.5], [15.0, 15.0, 0.0]), ([-2.0, -2.0, 0.0], [2.0, 2.0, 4.0])],
        Scene::Corner => vec![
            ([-15.0, -15.0, -0.5], [15.0, 15.0, 0.0]),
            ([-6.0, -6.0, 0.0], [-5.8, 6.0, 4.0]),
            ([-6.0, -6.0, 0.0], [6.0, -5.8, 4.0]),
        ],
        Scene::Halo => vec![([0.0, -10.0, 0.0], [0.2, 10.0, 8.0]), ([4.0, -2.0, 0.0], [5.0, 2.0, 2.0])],
    }
}

fn camera(scene: Scene) -> Camera {
    match scene {
        Scene::Box => {
            let mut camera = Camera::look_at(Vec3::new(-8.0, -8.0, 12.0), Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 0.0, 1.0));
            camera.fov_y = 50.0_f32.to_radians();
            camera.near = 0.1;
            camera.far = 200.0;
            camera
        }
        Scene::Corner => {
            let mut camera = Camera::look_at(Vec3::new(8.0, 8.0, 6.0), Vec3::new(-4.0, -4.0, 1.5), Vec3::new(0.0, 0.0, 1.0));
            camera.fov_y = 60.0_f32.to_radians();
            camera.near = 0.1;
            camera.far = 200.0;
            camera
        }
        Scene::Halo => {
            let mut camera = Camera::look_at(Vec3::new(20.0, 0.0, 2.5), Vec3::new(0.0, 0.0, 2.5), Vec3::new(0.0, 0.0, 1.0));
            camera.fov_y = 50.0_f32.to_radians();
            camera.near = 0.1;
            camera.far = 200.0;
            camera
        }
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

/// Pixel (coluna, linha) de um ponto do mundo pela view-projection (coluna 0 = `m[0..4]`).
fn pixel_of(vp: &Mat4, world: [f32; 3]) -> (u32, u32) {
    let m = &vp.0;
    let [x, y, z] = world;
    let clip = |row: usize| m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row];
    let (cx, cy, cw) = (clip(0), clip(1), clip(3));
    let ndc_x = cx / cw;
    let ndc_y = cy / cw;
    let column = ((ndc_x * 0.5 + 0.5) * SIDE as f32).floor().clamp(0.0, SIDE as f32 - 1.0) as u32;
    let row = ((1.0 - (ndc_y * 0.5 + 0.5)) * SIDE as f32).floor().clamp(0.0, SIDE as f32 - 1.0) as u32;
    (column, row)
}

/// Luminância linear de um pixel do HDR (`Rgba16Float`, 8 B/px). A cena é cinza, então a média serve.
fn luminance(hdr: &[u8], column: u32, row: u32) -> f32 {
    let offset = ((row * SIDE + column) * 8) as usize;
    let channel = |index: usize| f16_to_f32(u16::from_le_bytes([hdr[offset + index * 2], hdr[offset + index * 2 + 1]]));
    (channel(0) + channel(1) + channel(2)) / 3.0
}

struct Rig {
    gpu: GpuContext,
    targets: FrameTargets,
    pipelines: RasterPipelines,
    ao: AoPass,
    uniform: wgpu::Buffer,
    frame_bind: wgpu::BindGroup,
    texture_bind: wgpu::BindGroup,
    entities: Vec<UploadedEntity>,
    materials: Vec<MaterialEntry>,
    scene: Scene,
}

impl Rig {
    fn new(scene: Scene) -> Option<Self> {
        let mut gpu = match GpuContext::new_blocking() {
            Ok(gpu) => gpu,
            Err(GpuError::NoAdapter) => return None,
            Err(error) => panic!("device wgpu indisponível: {error}"),
        };
        let targets = FrameTargets::new(&mut gpu, SIDE, SIDE);
        let pipelines = RasterPipelines::new(&gpu.device);
        let ao = AoPass::new(&mut gpu, &pipelines);
        let uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("teste.f25.uniform"),
            size: std::mem::size_of::<FrameUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame_bind = pipelines.frame_bind_group(&gpu.device, &uniform);
        let edges = EdgesPass::new(&mut gpu, SIDE, SIDE);
        let texture_bind = pipelines.texture_bind_group(&gpu.device, &targets, edges.view().expect("alvo do chanfro"));
        let entities = scene_parts(scene)
            .into_iter()
            .map(|(min, max)| {
                let mut vertices = Vec::new();
                let mut indices = Vec::new();
                push_box(&mut vertices, &mut indices, min, max);
                let vertex_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("teste.f25.vertices"),
                    contents: bytemuck::cast_slice(&vertices),
                    usage: wgpu::BufferUsages::VERTEX,
                });
                let index_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("teste.f25.indices"),
                    contents: bytemuck::cast_slice(&indices),
                    usage: wgpu::BufferUsages::INDEX,
                });
                let bounds = [min[0], min[1], min[2], max[0], max[1], max[2]];
                UploadedEntity {
                    id: format!("f25-{:?}", min.map(|v| v.to_bits())),
                    draws: vec![MaterialDraw {
                        first_index: 0,
                        index_count: indices.len() as u32,
                        material: AO_MATERIAL,
                    }],
                    mesh: Arc::new(GpuMesh {
                        vertex_buffer,
                        index_buffer,
                        index_count: indices.len() as u32,
                        bounds,
                        bytes: 0,
                    }),
                    bounds_world: bounds,
                }
            })
            .collect();
        Some(Self {
            gpu,
            targets,
            pipelines,
            ao,
            uniform,
            frame_bind,
            texture_bind,
            entities,
            materials: vec![MaterialEntry::plain(MaterialGpu::neutral(), false), ao_material()],
            scene,
        })
    }

    /// Frame de teste: GBuffer, AO do `plan` e o ambiente (sol desligado). Devolve HDR e o registro do AO.
    fn render(&mut self, plan: AoPlan) -> (Vec<u8>, AoRun) {
        let camera = camera(self.scene);
        let view_projection = camera.view_projection(1.0, true).expect("view-projection");
        let inverse = view_projection.inverse().expect("inversa");
        let (depth_a, depth_b) = camera.depth_reconstruction(true);
        let uniforms = FrameUniforms {
            view_proj: uniform_matrix(&view_projection),
            inv_view_proj: uniform_matrix(&inverse),
            camera_pos: [camera.position.x, camera.position.y, camera.position.z, 1.0],
            sun_dir: [0.0, 0.0, 1.0, 0.0],
            sun_color: [0.0; 4],
            sky_zenith: [1.0; 4],
            sky_horizon: [1.0; 4],
            depth_ab: [depth_a, depth_b, 0.0, 0.0],
            lighting: [AMBIENT_STRENGTH, 1.0, 0.0, 0.0],
            screen: [SIDE as f32, SIDE as f32, 1.0 / SIDE as f32, 1.0 / SIDE as f32],
            prev_view_proj: uniform_matrix(&view_projection),
            jitter: [0.0; 4],
        };
        self.gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniforms));
        self.ao.update_sky(&self.gpu.queue, [1.0; 3], [1.0; 3]);
        let focal_px = 0.5 * SIDE as f32 / (0.5 * camera.fov_y).tan();
        let run = self.ao.prepare(&mut self.gpu, &self.pipelines, plan, SIDE, SIDE, focal_px);

        let t = &self.targets;
        let clear = |view| wgpu::RenderPassColorAttachment {
            view,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations {
                load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                store: wgpu::StoreOp::Store,
            },
        };
        let mut encoder = self
            .gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.f25") });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("gbuffer-f25"),
                color_attachments: &[
                    Some(clear(&t.gbuffer_albedo.view)),
                    Some(clear(&t.gbuffer_normal_rough.view)),
                    Some(clear(&t.gbuffer_material.view)),
                    Some(clear(&t.gbuffer_geom_normal.view)),
                    Some(clear(&t.gbuffer_velocity.view)),
                    Some(clear(&t.gbuffer_ext.view)),
                ],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &t.gbuffer_depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(0.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            let set = self.pipelines.material_set(&self.gpu, &self.materials);
            self.pipelines.draw_gbuffer(&mut pass, &self.frame_bind, &set, &self.entities);
        }
        {
            // HDR limpo (o ambiente soma por cima, como no `direct-lighting-materials`).
            let _pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("hdr-clear-f25"),
                color_attachments: &[Some(clear(&t.hdr.view))],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
        }
        self.ao.record(&mut encoder, &self.frame_bind, &self.texture_bind);
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("ambient-f25"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &t.hdr.view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Load,
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.pipelines.ambient);
            pass.set_bind_group(0, &self.frame_bind, &[]);
            pass.set_bind_group(1, &self.texture_bind, &[]);
            pass.set_bind_group(2, self.ao.ambient_bind_group().expect("AO preparado"), &[]);
            pass.draw(0..3, 0..1);
        }
        self.gpu.queue.submit(Some(encoder.finish()));
        let hdr = read_texture(&self.gpu, &self.targets.hdr.texture, SIDE, SIDE).expect("readback do HDR");
        (hdr, run)
    }

    fn view_projection(&self) -> Mat4 {
        camera(self.scene).view_projection(1.0, true).expect("view-projection")
    }
}

fn plan(tier: Tier) -> AoPlan {
    QualityPlan::for_tier(tier).ao
}

/// Grava o HDR como PNG de inspeção (sRGB aproximado, sem tonemap), se `HESTIA_F25_OUT` estiver definida.
fn dump_png(name: &str, hdr: &[u8]) {
    let Some(dir) = std::env::var_os("HESTIA_F25_OUT").map(PathBuf::from) else {
        return;
    };
    std::fs::create_dir_all(&dir).expect("pasta de saída");
    let mut rgba = Vec::with_capacity((SIDE * SIDE * 4) as usize);
    for row in 0..SIDE {
        for column in 0..SIDE {
            let c = luminance(hdr, column, row).clamp(0.0, 1.0);
            let s = if c <= 0.003_130_8 { 12.92 * c } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 };
            let v = (s * 255.0 + 0.5) as u8;
            rgba.extend_from_slice(&[v, v, v, 255]);
        }
    }
    let file = std::fs::File::create(dir.join(name)).expect("arquivo PNG");
    let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), SIDE, SIDE);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header().expect("cabeçalho PNG").write_image_data(&rgba).expect("pixels PNG");
}

#[test]
fn piso_colado_a_caixa_e_mais_escuro_que_piso_longe() {
    let Some(mut rig) = Rig::new(Scene::Box) else {
        eprintln!("sem adaptador wgpu: teste do GTAO pulado");
        return;
    };
    let (hdr, _) = rig.render(plan(Tier::Medium));
    dump_png("sintetica-caixa-piso.png", &hdr);
    // Piso a ~0,19 m da face da caixa voltada à câmera (x = −2,19) e piso longe em (4, 4): mesma normal,
    // a mais de 2 m da caixa (fora do alcance de 1 m do GTAO) e o mesmo N·V do topo (0,577).
    let vp = rig.view_projection();
    let (near_column, near_row) = pixel_of(&vp, [-2.19, 0.0, 0.0]);
    let (far_column, far_row) = pixel_of(&vp, [4.0, 4.0, 0.0]);
    let near = luminance(&hdr, near_column, near_row);
    let far = luminance(&hdr, far_column, far_row);
    assert!(far > 0.0, "piso longe sem ambiente");
    let ratio = near / far;
    assert!(ratio < 0.85, "razão piso colado / piso longe = {ratio} (esperado < 0,85)");
}

#[test]
fn topo_da_caixa_nao_escurece() {
    let Some(mut rig) = Rig::new(Scene::Box) else {
        eprintln!("sem adaptador wgpu: teste do GTAO pulado");
        return;
    };
    let (hdr, _) = rig.render(plan(Tier::Medium));
    let vp = rig.view_projection();
    let (top_column, top_row) = pixel_of(&vp, [0.0, 0.0, 4.0]);
    // Piso longe em (4, 4): mesmo N·V do topo (0,577), então o termo B do envBRDF de Karis
    // (F0 = 0, não nulo) é igual nos dois e só o AO difere.
    let (far_column, far_row) = pixel_of(&vp, [4.0, 4.0, 0.0]);
    let top = luminance(&hdr, top_column, top_row);
    let far = luminance(&hdr, far_column, far_row);
    let deviation = (top / far - 1.0).abs();
    assert!(deviation <= 0.02, "topo {top} vs piso longe {far}: desvio {deviation} > 2 %");
}

#[test]
fn canto_fechado_e_mais_escuro_que_o_meio_da_parede() {
    let Some(mut rig) = Rig::new(Scene::Corner) else {
        eprintln!("sem adaptador wgpu: teste do GTAO pulado");
        return;
    };
    let (hdr, _) = rig.render(plan(Tier::Medium));
    dump_png("sintetica-canto-fechado.png", &hdr);
    let vp = rig.view_projection();
    // Canto do piso entre as duas paredes (dentro da sala) e meio da parede A, a 2 m de altura.
    let (corner_column, corner_row) = pixel_of(&vp, [-5.75, -5.75, 0.05]);
    let (wall_column, wall_row) = pixel_of(&vp, [-5.799, 0.0, 2.0]);
    let corner = luminance(&hdr, corner_column, corner_row);
    let wall = luminance(&hdr, wall_column, wall_row);
    assert!(wall > 0.0, "meio da parede sem ambiente");
    let ratio = corner / wall;
    assert!(ratio < 0.7, "canto {corner} / meio da parede {wall} = {ratio} (esperado < 0,7)");
}

#[test]
fn parede_acima_de_caixa_distante_nao_escurece() {
    let Some(mut rig) = Rig::new(Scene::Halo) else {
        eprintln!("sem adaptador wgpu: teste do GTAO pulado");
        return;
    };
    let (hdr, _) = rig.render(plan(Tier::Medium));
    dump_png("sintetica-parede-caixa-distante.png", &hdr);
    let vp = rig.view_projection();
    // Parede logo acima da silhueta da caixa (a 3,8 m de profundidade) e parede livre bem acima.
    let (near_column, near_row) = pixel_of(&vp, [0.2, 0.0, 2.3]);
    let (far_column, far_row) = pixel_of(&vp, [0.2, 0.0, 7.0]);
    let near = luminance(&hdr, near_column, near_row);
    let far = luminance(&hdr, far_column, far_row);
    assert!(far > 0.0, "parede livre sem ambiente");
    let ratio = near / far;
    assert!(ratio >= 0.97, "halo: parede sob caixa distante / parede livre = {ratio} (esperado ≥ 0,97)");
}

#[test]
fn tres_frames_identicos_geram_os_mesmos_bytes() {
    let Some(mut rig) = Rig::new(Scene::Box) else {
        eprintln!("sem adaptador wgpu: teste do GTAO pulado");
        return;
    };
    let (first, _) = rig.render(plan(Tier::Medium));
    let (second, _) = rig.render(plan(Tier::Medium));
    let (third, _) = rig.render(plan(Tier::Medium));
    assert_eq!(first, second, "frame 2 difere do frame 1");
    assert_eq!(first, third, "frame 3 difere do frame 1");
}

#[test]
fn planos_draft_e_ultra_executam_com_resolucoes_e_direcoes_diferentes() {
    let Some(mut rig) = Rig::new(Scene::Box) else {
        eprintln!("sem adaptador wgpu: teste do GTAO pulado");
        return;
    };
    let (_, draft) = rig.render(plan(Tier::Draft));
    let (_, ultra) = rig.render(plan(Tier::Ultra));
    // Draft: meia resolução (128²) e 4 direções; ultra: resolução cheia (256²) e 8 direções. Ambos executam.
    assert!(draft.executed && ultra.executed, "o AO nunca fica desligado");
    assert_eq!(
        (draft.half_resolution, draft.width, draft.height, draft.directions, draft.steps),
        (true, 128, 128, 4, 4)
    );
    assert_eq!(
        (ultra.half_resolution, ultra.width, ultra.height, ultra.directions, ultra.steps),
        (false, 256, 256, 8, 4)
    );
}
