//! F2.4: sombras do sol (CSM de 4 cascatas + PCSS) na cena sintética da ficha.
//!
//! Cena: piso 30×30 m em Z=0; caixa 4×4×4 m centrada em (0,0) sobre o piso (ou parede fina de
//! 0,2 m, 20 m de comprimento, 4 m de altura); sol a 45° de elevação vindo de −X (`sun` aponta para
//! o sol). Câmera perspectiva a 60 m olhando o piso de cima (janela de 40 m no piso). Pula sem
//! adaptador (`GpuError::NoAdapter`), como `gbuffer_v2.rs`.
//!
//! Entrega visual: com `HESTIA_F24_OUT=<pasta>` o teste grava os PNGs da cena sintética (HDR direto
//! em sRGB aproximado, sem tonemap e sem céu).

use std::path::PathBuf;
use std::sync::Arc;

use render_core::{Camera, Mat4, ShadowPlan, Vec3};
use render_raster::frame_lights::{FrameLights, FRAME_LIGHTS_CAPACITY};
use render_raster::readback::{f16_to_f32, read_texture};
use render_raster::shadow::{light_tan, ShadowParams};
use render_raster::{
    build_shadow_frame, EdgesPass, FrameTargets, FrameUniforms, GpuContext, GpuError, GpuMesh, MaterialDraw, MaterialEntry, MaterialGpu, RasterPipelines,
    ShadowMap, UploadedEntity, Vertex,
};
use wgpu::util::DeviceExt;

/// Lado do alvo de cena (pixels). Cada pixel cobre ~0,156 m no piso.
const SIDE: u32 = 256;
/// Resolução de cada cascata do CSM na cena de teste.
const RESOLUTION: u32 = 1024;
/// Janela visível no piso (m): −20…20 em X e Y.
const WINDOW_M: f32 = 40.0;
/// Albedo linear do piso e da caixa (0,2158 = #808080 decodificado pela EOTF).
const ALBEDO: [f32; 3] = [0.2158, 0.2158, 0.2158];
/// Índice do material de sombra na tabela (0 é o neutro de fallback).
const SHADOW_MATERIAL: u32 = 1;

/// Material das cenas de sombra: albedo de `ALBEDO`, roughness 0,8, metalness 0 e specular 0 (F0 = 0),
/// para medir só a difusa, como na F2.4 (F2.3: specular 0 mantém a medição da sombra só na difusa).
fn shadow_material() -> MaterialEntry {
    let mut gpu = MaterialGpu::neutral();
    gpu.color = [ALBEDO[0], ALBEDO[1], ALBEDO[2], 1.0];
    gpu.params = [0.8, 0.0, 0.0, 1.0];
    MaterialEntry::plain(gpu, false)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Scene {
    /// Piso + caixa 4×4×4 m.
    Box,
    /// Piso + parede fina de 0,2 m × 20 m × 4 m.
    Wall,
}

fn push_box(vertices: &mut Vec<Vertex>, indices: &mut Vec<u32>, min: [f32; 3], max: [f32; 3]) {
    let [x0, y0, z0] = min;
    let [x1, y1, z1] = max;
    // Cada face: normal para fora e quatro cantos; o enrolamento é corrigido pela normal abaixo.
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
        // Triângulos (0,1,2) e (0,2,3); se a normal do enrolamento aponta para dentro, inverte.
        let e1 = sub(corners[1], corners[0]);
        let e2 = sub(corners[2], corners[0]);
        let geometric = cross(e1, e2);
        let flip = dot(geometric, normal) < 0.0;
        let quad = if flip { [0, 2, 1, 0, 3, 2] } else { [0, 1, 2, 0, 2, 3] };
        indices.extend(quad.iter().map(|i| base + i));
    }
}

fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Sol a 45° de elevação, vindo de −X: direção até o sol normalizada.
fn sun_direction() -> [f32; 3] {
    let s = std::f32::consts::FRAC_1_SQRT_2;
    [-s, 0.0, s]
}

fn scene_entities(gpu: &GpuContext, scene: Scene) -> Vec<UploadedEntity> {
    let mut parts: Vec<([f32; 3], [f32; 3])> = vec![([-15.0, -15.0, -0.5], [15.0, 15.0, 0.0])];
    match scene {
        Scene::Box => parts.push(([-2.0, -2.0, 0.0], [2.0, 2.0, 4.0])),
        Scene::Wall => parts.push(([-0.1, -10.0, 0.0], [0.1, 10.0, 4.0])),
    }
    parts
        .into_iter()
        .map(|(min, max)| {
            let mut vertices = Vec::new();
            let mut indices = Vec::new();
            push_box(&mut vertices, &mut indices, min, max);
            let vertex_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("teste.f24.vertices"),
                contents: bytemuck::cast_slice(&vertices),
                usage: wgpu::BufferUsages::VERTEX,
            });
            let index_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("teste.f24.indices"),
                contents: bytemuck::cast_slice(&indices),
                usage: wgpu::BufferUsages::INDEX,
            });
            let bounds = [min[0], min[1], min[2], max[0], max[1], max[2]];
            UploadedEntity {
                id: format!("box-{:?}", min.map(|v| v.to_bits())),
                draws: vec![MaterialDraw {
                    first_index: 0,
                    index_count: indices.len() as u32,
                    material: SHADOW_MATERIAL,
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
        .collect()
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

/// Câmera de cima: a 60 m, janela de 40 m no piso, eixo X para a direita e Y para cima.
fn camera() -> Camera {
    let mut camera = Camera::look_at(Vec3::new(0.0, 0.0, 60.0), Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 1.0, 0.0));
    camera.fov_y = 2.0 * (WINDOW_M * 0.5 / 60.0).atan();
    camera.near = 0.1;
    camera.far = 80.0;
    camera
}

/// Plano de sombra de teste: 4 cascatas de 1024², PCSS com os taps dos presets `medium`/`high`.
fn shadow_plan() -> ShadowPlan {
    ShadowPlan {
        cascades: 4,
        resolution: RESOLUTION,
        pcss_blocker_taps: 8,
        pcss_filter_taps: 8,
    }
}

struct Rig {
    lights: FrameLights,
    gpu: GpuContext,
    targets: FrameTargets,
    pipelines: RasterPipelines,
    shadow: ShadowMap,
    uniform: wgpu::Buffer,
    frame_bind: wgpu::BindGroup,
    texture_bind: wgpu::BindGroup,
    entities: Vec<UploadedEntity>,
    /// Tabela de materiais da cena (índice 0 neutro, `SHADOW_MATERIAL` para as caixas).
    materials: Vec<MaterialEntry>,
    scene_bounds: [f32; 6],
}

/// Cor de um pixel do HDR direto (Rgba16Float, 8 B/px) como luminância linear.
fn luminance(hdr: &[u8], column: u32, row: u32) -> f32 {
    let offset = ((row * SIDE + column) * 8) as usize;
    let channel = |index: usize| f16_to_f32(u16::from_le_bytes([hdr[offset + index * 2], hdr[offset + index * 2 + 1]]));
    0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
}

/// Pixel do piso em coordenadas de mundo (x, y): coluna à esquerda em −X, linha 0 em +Y.
fn pixel_of(x: f32, y: f32) -> (u32, u32) {
    let column = ((x + WINDOW_M * 0.5) / WINDOW_M * SIDE as f32).floor() as u32;
    let row = ((WINDOW_M * 0.5 - y) / WINDOW_M * SIDE as f32).floor() as u32;
    (column.min(SIDE - 1), row.min(SIDE - 1))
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
        let shadow = ShadowMap::new(&mut gpu, &pipelines, RESOLUTION, 4);
        let uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("teste.f24.uniform"),
            size: std::mem::size_of::<FrameUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame_bind = pipelines.frame_bind_group(&gpu.device, &uniform);
        let edges = EdgesPass::new(&mut gpu, SIDE, SIDE);
        let texture_bind = pipelines.texture_bind_group(&gpu.device, &targets, edges.view().expect("alvo do chanfro"));
        let entities = scene_entities(&gpu, scene);
        let scene_bounds = entities
            .iter()
            .map(|entity| entity.bounds_world)
            .fold([f32::MAX, f32::MAX, f32::MAX, f32::MIN, f32::MIN, f32::MIN], |a, b| {
                [a[0].min(b[0]), a[1].min(b[1]), a[2].min(b[2]), a[3].max(b[3]), a[4].max(b[4]), a[5].max(b[5])]
            });
        let (width, height) = (targets.gbuffer_albedo.texture.width(), targets.gbuffer_albedo.texture.height());
        let lights = FrameLights::new(&mut gpu, FRAME_LIGHTS_CAPACITY, &pipelines.frame_lights_layout, width, height);
        Some(Self {
            lights,
            gpu,
            targets,
            pipelines,
            shadow,
            uniform,
            frame_bind,
            texture_bind,
            entities,
            materials: vec![MaterialEntry::plain(MaterialGpu::neutral(), false), shadow_material()],
            scene_bounds,
        })
    }

    /// Renderiza o GBuffer, o CSM (se `shadows`) e o passe direto. Devolve os bytes do HDR.
    fn render(&mut self, shadows: bool) -> Vec<u8> {
        let camera = camera();
        let view_projection = camera.view_projection(1.0, true).expect("view-projection");
        let inverse = view_projection.inverse().expect("inversa");
        let (depth_a, depth_b) = camera.depth_reconstruction(true);
        let sun = sun_direction();
        let uniforms = FrameUniforms {
            view_proj: uniform_matrix(&view_projection),
            inv_view_proj: uniform_matrix(&inverse),
            camera_pos: [camera.position.x, camera.position.y, camera.position.z, 1.0],
            sun_dir: [sun[0], sun[1], sun[2], 0.0],
            sun_color: [1.0, 1.0, 1.0, 1.0],
            sky_zenith: [0.0; 4],
            sky_horizon: [0.0; 4],
            depth_ab: [depth_a, depth_b, 0.0, 0.0],
            lighting: [0.0, 1.0, 0.0, 0.0],
            screen: [SIDE as f32, SIDE as f32, 1.0 / SIDE as f32, 1.0 / SIDE as f32],
            prev_view_proj: uniform_matrix(&view_projection),
            jitter: [0.0; 4],
        };
        self.gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniforms));

        let frame = shadows
            .then(|| build_shadow_frame(&camera, 1.0, sun, RESOLUTION, 4, Some(self.scene_bounds)))
            .flatten();
        let plan = shadow_plan();
        let clear = |view| wgpu::RenderPassColorAttachment {
            view,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations {
                load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                store: wgpu::StoreOp::Store,
            },
        };
        let t = &self.targets;
        let mut encoder = self
            .gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.f24") });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("gbuffer-f24"),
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
        let params = ShadowParams {
            plan,
            light_tan: light_tan(0.5),
        };
        self.shadow
            .render(&self.gpu, &mut encoder, &self.pipelines, params, frame.as_ref(), &self.entities);
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("direct-f24"),
                color_attachments: &[Some(clear(&t.hdr.view))],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.pipelines.direct);
            pass.set_bind_group(0, &self.frame_bind, &[]);
            pass.set_bind_group(1, &self.texture_bind, &[]);
            pass.set_bind_group(2, self.shadow.sample_bind_group(), &[]);
            pass.set_bind_group(3, self.lights.bind_group(), &[]);
            pass.draw(0..3, 0..1);
        }
        self.gpu.queue.submit(Some(encoder.finish()));
        read_texture(&self.gpu, &self.targets.hdr.texture, SIDE, SIDE).expect("readback do HDR")
    }
}

/// Grava o HDR como PNG de inspeção (sRGB aproximado, sem tonemap), se `HESTIA_F24_OUT` estiver definida.
fn dump_png(name: &str, hdr: &[u8]) {
    let Some(dir) = std::env::var_os("HESTIA_F24_OUT").map(PathBuf::from) else {
        return;
    };
    std::fs::create_dir_all(&dir).expect("pasta de saída");
    let mut rgba = Vec::with_capacity((SIDE * SIDE * 4) as usize);
    for row in 0..SIDE {
        for column in 0..SIDE {
            let encode = |value: f32| {
                let c = value.clamp(0.0, 1.0);
                let s = if c <= 0.003_130_8 { 12.92 * c } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 };
                (s * 255.0 + 0.5) as u8
            };
            let l = luminance(hdr, column, row);
            let v = encode(l);
            rgba.extend_from_slice(&[v, v, v, 255]);
        }
    }
    let path = dir.join(name);
    let file = std::fs::File::create(&path).expect("arquivo PNG");
    let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), SIDE, SIDE);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header().expect("cabeçalho PNG").write_image_data(&rgba).expect("pixels PNG");
}

/// Luminância do piso ao sol sem sombra: albedo linear 0,2158 × n·l (sen 45° = 0,70711) × o fator
/// da névoa de horizonte da F1 a 60 m (`1 − 0,5·(1 − e^(−60·0,0025))` = 0,93036). Literal à mão.
fn sunlit_reference() -> f32 {
    0.2158 * std::f32::consts::FRAC_1_SQRT_2 * 0.93036
}

#[test]
fn caixa_projeta_sombra_no_piso_e_o_sol_fica_limpo_sem_sombra() {
    let Some(mut rig) = Rig::new(Scene::Box) else {
        eprintln!("sem adaptador wgpu: teste de sombras pulado");
        return;
    };
    let on = rig.render(true);
    let off = rig.render(false);
    dump_png("sintetica-caixa-sombra.png", &on);
    dump_png("sintetica-caixa-sem-sombra.png", &off);

    // (a) Pixel do piso dentro da sombra projetada da caixa (x ∈ [−2, 6]) vs. piso ao sol.
    let (shadow_col, shadow_row) = pixel_of(3.0, 0.0);
    let (sun_col, sun_row) = pixel_of(-10.0, 0.0);
    let shadowed = luminance(&on, shadow_col, shadow_row);
    let sunlit = luminance(&on, sun_col, sun_row);
    assert!(sunlit > 0.1, "piso ao sol deve ter luz: {sunlit}");
    assert!(shadowed < 0.35 * sunlit, "sombra {shadowed} não é < 0,35 × sol {sunlit}");

    // (e) Com `shadows.enabled = false` o piso inteiro tem a mesma luminância ao sol.
    let shadowed_off = luminance(&off, shadow_col, shadow_row);
    let sunlit_off = luminance(&off, sun_col, sun_row);
    assert!((shadowed_off - sunlit_off).abs() < 1e-4, "sem sombra: {shadowed_off} ≠ {sunlit_off}");
    assert!((sunlit_off - sunlit_reference()).abs() < 2e-3, "luz ao sol {sunlit_off} ≠ 0,1526 de referência");

    // (c) Fora da cena (céu, além de x = 15 m) a sombra não tem efeito: os bytes são iguais.
    let (sky_col, sky_row) = pixel_of(18.0, 0.0);
    assert_eq!(luminance(&on, sky_col, sky_row), luminance(&off, sky_col, sky_row));
}

#[test]
fn piso_ao_sol_longe_da_caixa_tem_desvio_padrao_pequeno_sem_acne() {
    let Some(mut rig) = Rig::new(Scene::Box) else {
        eprintln!("sem adaptador wgpu: teste de sombras pulado");
        return;
    };
    let on = rig.render(true);
    // (b) Região plana ao sol, afastada da caixa: x ∈ [−14, −8], y ∈ [−5, 5].
    let mut values = Vec::new();
    for y in -5..=5 {
        for x in -14..=-8 {
            let (column, row) = pixel_of(x as f32, y as f32);
            values.push(luminance(&on, column, row));
        }
    }
    let mean = values.iter().sum::<f32>() / values.len() as f32;
    let variance = values.iter().map(|v| (v - mean) * (v - mean)).sum::<f32>() / values.len() as f32;
    let deviation = variance.sqrt();
    assert!(deviation < 0.01, "desvio-padrão {deviation} ≥ 0,01 (acne ou ruído no piso ao sol)");
}

#[test]
fn dois_frames_identicos_geram_os_mesmos_bytes() {
    let Some(mut rig) = Rig::new(Scene::Box) else {
        eprintln!("sem adaptador wgpu: teste de sombras pulado");
        return;
    };
    // (d) Determinismo: mesma cena, mesma câmera ⇒ mesmos bytes (sem tempo nem semente de frame).
    let first = rig.render(true);
    let second = rig.render(true);
    let third = rig.render(true);
    assert_eq!(first, second, "frame 2 difere do frame 1");
    assert_eq!(first, third, "frame 3 difere do frame 1");
}

#[test]
fn parede_fina_projeta_sombra_e_nao_vaza_luz_na_base() {
    let Some(mut rig) = Rig::new(Scene::Wall) else {
        eprintln!("sem adaptador wgpu: teste de sombras pulado");
        return;
    };
    let on = rig.render(true);
    dump_png("sintetica-parede-sombra.png", &on);
    let (sun_col, sun_row) = pixel_of(-2.0, 0.0);
    let sunlit = luminance(&on, sun_col, sun_row);
    // (f) A sombra da parede aparece (x ∈ [0,1; 4,1] no piso, lado oposto ao sol)...
    let (col, row) = pixel_of(2.0, 0.0);
    let shadowed = luminance(&on, col, row);
    assert!(sunlit > 0.1, "piso ao sol sem luz: {sunlit}");
    assert!(shadowed < 0.35 * sunlit, "sombra da parede {shadowed} não escurece (sol {sunlit})");
    // ...e não há vazamento: o pixel colado à base, do lado oposto ao sol, fica escuro.
    let (base_col, base_row) = pixel_of(0.234, 0.0);
    let base = luminance(&on, base_col, base_row);
    assert!(base < 0.35 * sunlit, "vazamento de luz na base da parede: {base} (sol {sunlit})");
}
