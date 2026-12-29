//! F2.2: materiais e texturas na GPU, em cenas montadas pelo `MeshUploader` (grupos de índices,
//! tabela `MaterialGpu`, texturas com mips e `textureMapping`). Pula sem adaptador (`GpuError::NoAdapter`).
//!
//! Valores de referência são literais, calculados à mão e comentados em cada teste. Com
//! `HESTIA_F22_OUT=<pasta>` os testes de inspeção gravam PNG (esfera de checker, cinco degraus de
//! roughness e parede de dois materiais), em sRGB aproximado, sem tonemap.

use std::path::PathBuf;

use render_core::scene::{AlphaMode, MaterialTexture, MeshGroup, SceneEntity, SceneMaterial, SceneMesh, SceneSnapshot, TextureSlot};
use render_core::{Camera, ShadowPlan, Vec3};
use render_raster::frame_lights::{FrameLights, FRAME_LIGHTS_CAPACITY};
use render_raster::readback::{f16_to_f32, read_texture};
use render_raster::shadow::{light_tan, ShadowParams};
use render_raster::texture_cpu::CpuImage;
use render_raster::{EdgesPass, FrameTargets, FrameUniforms, GpuContext, GpuError, MeshUploader, RasterPipelines, SceneUpload, ShadowMap};

/// Lado do alvo das cenas de medição (pixels; a câmera é quadrada, aspecto 1).
const SIDE: u32 = 256;
/// Campo vertical das câmeras de teste (rad).
const FOV_Y: f32 = 0.5;

/// Câmera de teste: olha `target` a partir de `position`, Z-up.
fn camera_at(position: [f32; 3], target: [f32; 3], fov_y: f32) -> Camera {
    let mut camera = Camera::look_at(
        Vec3::new(position[0], position[1], position[2]),
        Vec3::new(target[0], target[1], target[2]),
        Vec3::new(0.0, 0.0, 1.0),
    );
    camera.fov_y = fov_y;
    camera.near = 0.1;
    camera.far = 80.0;
    camera
}

/// Câmera do teste das paredes e do checker: em (0, −8, 0) olhando a origem.
fn front_camera() -> Camera {
    camera_at([0.0, -8.0, 0.0], [0.0, 0.0, 0.0], FOV_Y)
}

fn uniform_matrix(matrix: &render_core::Mat4) -> [[f32; 4]; 4] {
    let m = &matrix.0;
    [
        [m[0], m[1], m[2], m[3]],
        [m[4], m[5], m[6], m[7]],
        [m[8], m[9], m[10], m[11]],
        [m[12], m[13], m[14], m[15]],
    ]
}

fn shadow_plan() -> ShadowPlan {
    ShadowPlan {
        cascades: 4,
        resolution: 256,
        pcss_blocker_taps: 8,
        pcss_filter_taps: 8,
    }
}

/// Saída de um frame: albedo do GBuffer (`Rgba8UnormSrgb`, bytes) e HDR direto (`Rgba16Float`, bytes).
struct Frame {
    albedo: Vec<u8>,
    hdr: Vec<u8>,
}

/// Serializa os testes de GPU deste arquivo: com vários dispositivos vivos ao mesmo tempo no processo, o
/// driver de Vulkan local caiu com SIGSEGV em ~3 de 10 execuções (ver relatório F2.2).
static GPU_SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

struct Rig {
    lights: FrameLights,
    _serial: std::sync::MutexGuard<'static, ()>,
    gpu: GpuContext,
    targets: FrameTargets,
    pipelines: RasterPipelines,
    shadow: ShadowMap,
    uniform: wgpu::Buffer,
    frame_bind: wgpu::BindGroup,
    texture_bind: wgpu::BindGroup,
    uploader: MeshUploader,
    side: u32,
}

impl Rig {
    fn new(side: u32) -> Option<Self> {
        let serial = GPU_SERIAL.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut gpu = match GpuContext::new_blocking() {
            Ok(gpu) => gpu,
            Err(GpuError::NoAdapter) => return None,
            Err(error) => panic!("device wgpu indisponível: {error}"),
        };
        let targets = FrameTargets::new(&mut gpu, side, side);
        let pipelines = RasterPipelines::new(&gpu.device);
        let shadow = ShadowMap::new(&mut gpu, &pipelines, 256, 4);
        let uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("teste.f22.uniform"),
            size: std::mem::size_of::<FrameUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame_bind = pipelines.frame_bind_group(&gpu.device, &uniform);
        let edges = EdgesPass::new(&mut gpu, side, side);
        let texture_bind = pipelines.texture_bind_group(&gpu.device, &targets, edges.view().expect("alvo do chanfro"));
        let (width, height) = (targets.gbuffer_albedo.texture.width(), targets.gbuffer_albedo.texture.height());
        let lights = FrameLights::new(&mut gpu, FRAME_LIGHTS_CAPACITY, &pipelines.frame_lights_layout, width, height);
        Some(Self {
            lights,
            _serial: serial,
            gpu,
            targets,
            pipelines,
            shadow,
            uniform,
            frame_bind,
            texture_bind,
            uploader: MeshUploader::new(),
            side,
        })
    }

    /// Sobe a cena pelo `MeshUploader` (o caminho real de materiais e texturas).
    fn upload(&mut self, scene: &SceneSnapshot) -> SceneUpload {
        self.uploader.upload_scene(&mut self.gpu, scene)
    }

    /// GBuffer com a tabela de materiais, sombra desligada e passe direto com o sol (sem céu nem ambiente).
    fn render(&mut self, camera: &Camera, sun: [f32; 3], upload: &SceneUpload) -> Frame {
        // Alvo quadrado: aspecto 1.
        let aspect = 1.0;
        let view_projection = camera.view_projection(aspect, true).expect("view-projection");
        let inverse = view_projection.inverse().expect("inversa");
        let (depth_a, depth_b) = camera.depth_reconstruction(true);
        let position = camera.position;
        let side = self.side as f32;
        let uniforms = FrameUniforms {
            view_proj: uniform_matrix(&view_projection),
            inv_view_proj: uniform_matrix(&inverse),
            camera_pos: [position.x, position.y, position.z, 1.0],
            sun_dir: [sun[0], sun[1], sun[2], 0.0],
            sun_color: [1.0, 1.0, 1.0, 1.0],
            sky_zenith: [0.0; 4],
            sky_horizon: [0.0; 4],
            depth_ab: [depth_a, depth_b, 0.0, 0.0],
            lighting: [0.0, 1.0, 0.0, 0.0],
            screen: [side, side, 1.0 / side, 1.0 / side],
            prev_view_proj: uniform_matrix(&view_projection),
            jitter: [0.0; 4],
        };
        self.gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniforms));
        let set = self.pipelines.material_set(&self.gpu, &upload.materials);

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
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.f22") });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("gbuffer-f22"),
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
            self.pipelines.draw_gbuffer(&mut pass, &self.frame_bind, &set, &upload.entities);
        }
        let params = ShadowParams {
            plan: shadow_plan(),
            light_tan: light_tan(0.5),
        };
        self.shadow.render(&self.gpu, &mut encoder, &self.pipelines, params, None, &upload.entities);
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("direct-f22"),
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
        Frame {
            albedo: read_texture(&self.gpu, &t.gbuffer_albedo.texture, self.side, self.side).expect("readback do albedo"),
            hdr: read_texture(&self.gpu, &t.hdr.texture, self.side, self.side).expect("readback do HDR"),
        }
    }
}

/// Bytes RGBA de um pixel do albedo (coluna, linha).
fn albedo_at(frame: &Frame, side: u32, column: u32, row: u32) -> [u8; 4] {
    let offset = ((row * side + column) * 4) as usize;
    [
        frame.albedo[offset],
        frame.albedo[offset + 1],
        frame.albedo[offset + 2],
        frame.albedo[offset + 3],
    ]
}

/// Luminância linear do HDR (Rgba16Float) num pixel.
fn luminance_at(frame: &Frame, side: u32, column: u32, row: u32) -> f32 {
    let offset = ((row * side + column) * 8) as usize;
    let channel = |index: usize| f16_to_f32(u16::from_le_bytes([frame.hdr[offset + index * 2], frame.hdr[offset + index * 2 + 1]]));
    0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
}

/// Snapshot de partida: o fixture pequeno, sem entidades, materiais nem texturas.
fn empty_snapshot() -> SceneSnapshot {
    let raw = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../tests/render/fixtures/scene-snapshot.small.json"));
    let envelope: serde_json::Value = serde_json::from_str(raw).expect("fixture JSON");
    let mut snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    snapshot.entities.clear();
    snapshot.materials.clear();
    snapshot.textures.clear();
    snapshot
}

fn material(id: &str, color: &str, gloss: f32) -> SceneMaterial {
    let mut material = SceneMaterial::renderer_default();
    material.id = id.to_owned();
    material.color = color.to_owned();
    material.gloss = gloss;
    material
}

fn entity(id: &str, mesh: SceneMesh, material_ids: &[&str]) -> SceneEntity {
    let mut entity = SceneEntity::new(id, "mesh");
    entity.material_ids = material_ids.iter().map(|id| (*id).to_owned()).collect();
    entity.mesh = Some(mesh);
    entity
}

fn scene_mesh(hash: &str, positions: Vec<f32>, normals: Vec<f32>, indices: Vec<u32>, groups: Vec<MeshGroup>) -> SceneMesh {
    SceneMesh {
        hash: hash.to_owned(),
        vertex_count: (positions.len() / 3) as u32,
        index_count: indices.len() as u32,
        positions,
        normals,
        indices,
        groups,
        ..SceneMesh::default()
    }
}

/// Quadrilátero com dois triângulos; a normal é o produto `(b − a) × (c − a)`, com o enrolamento dado.
fn quad(corners: [[f32; 3]; 4]) -> (Vec<f32>, Vec<f32>, Vec<u32>) {
    let a = corners[0];
    let u = [corners[1][0] - a[0], corners[1][1] - a[1], corners[1][2] - a[2]];
    let v = [corners[2][0] - a[0], corners[2][1] - a[1], corners[2][2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let length = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    let n = [n[0] / length, n[1] / length, n[2] / length];
    let positions: Vec<f32> = corners.iter().flatten().copied().collect();
    let normals: Vec<f32> = (0..4).flat_map(|_| n).collect();
    (positions, normals, vec![0, 1, 2, 0, 2, 3])
}

/// Esfera de raio `radius` centrada em `center`; triângulos com enrolamento para fora.
fn sphere(center: [f32; 3], radius: f32) -> (Vec<f32>, Vec<f32>, Vec<u32>) {
    const STACKS: u32 = 48;
    const SLICES: u32 = 96;
    let mut positions = Vec::new();
    let mut normals = Vec::new();
    for i in 0..=STACKS {
        let phi = std::f32::consts::PI * i as f32 / STACKS as f32;
        for j in 0..=SLICES {
            let theta = 2.0 * std::f32::consts::PI * j as f32 / SLICES as f32;
            let n = [phi.sin() * theta.cos(), phi.sin() * theta.sin(), phi.cos()];
            positions.extend([center[0] + radius * n[0], center[1] + radius * n[1], center[2] + radius * n[2]]);
            normals.extend(n);
        }
    }
    let row = SLICES + 1;
    let point = |index: u32| -> [f32; 3] {
        let k = index as usize * 3;
        [positions[k], positions[k + 1], positions[k + 2]]
    };
    let mut indices = Vec::new();
    for i in 0..STACKS {
        for j in 0..SLICES {
            let a = i * row + j;
            let b = a + row;
            for tri in [[a, a + 1, b + 1], [a, b + 1, b]] {
                let (pa, pb, pc) = (point(tri[0]), point(tri[1]), point(tri[2]));
                let u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
                let v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
                let geometric = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
                let outward = [
                    (pa[0] + pb[0] + pc[0]) / 3.0 - center[0],
                    (pa[1] + pb[1] + pc[1]) / 3.0 - center[1],
                    (pa[2] + pb[2] + pc[2]) / 3.0 - center[2],
                ];
                if geometric[0] * outward[0] + geometric[1] * outward[1] + geometric[2] * outward[2] < 0.0 {
                    indices.extend([tri[0], tri[2], tri[1]]);
                } else {
                    indices.extend(tri);
                }
            }
        }
    }
    (positions, normals, indices)
}

/// Checker 8×8 sRGB: casa clara `#e0e0e0` onde (x + y) é par, escura `#202020` onde é ímpar.
fn checker_image() -> CpuImage {
    const LIGHT: u8 = 224;
    const DARK: u8 = 32;
    let mut rgba = Vec::with_capacity(8 * 8 * 4);
    for y in 0..8u32 {
        for x in 0..8u32 {
            let value = if (x + y) % 2 == 0 { LIGHT } else { DARK };
            rgba.extend_from_slice(&[value, value, value, 255]);
        }
    }
    CpuImage { width: 8, height: 8, rgba }
}

/// Grava o HDR como PNG sRGB aproximado, quando `HESTIA_F22_OUT` está definido.
fn write_png_if_requested(name: &str, frame: &Frame, side: u32) {
    let Some(dir) = std::env::var_os("HESTIA_F22_OUT") else {
        return;
    };
    let dir = PathBuf::from(dir);
    std::fs::create_dir_all(&dir).expect("pasta de saída");
    let encode = |linear: f32| -> u8 {
        let clamped = linear.clamp(0.0, 1.0);
        let encoded = if clamped <= 0.003_130_8 {
            12.92 * clamped
        } else {
            1.055 * clamped.powf(1.0 / 2.4) - 0.055
        };
        (encoded * 255.0).round() as u8
    };
    let mut rgb = Vec::with_capacity((side * side * 3) as usize);
    for row in 0..side {
        for column in 0..side {
            let offset = ((row * side + column) * 8) as usize;
            let channel = |index: usize| f16_to_f32(u16::from_le_bytes([frame.hdr[offset + index * 2], frame.hdr[offset + index * 2 + 1]]));
            rgb.extend([encode(channel(0)), encode(channel(1)), encode(channel(2))]);
        }
    }
    let file = std::fs::File::create(dir.join(name)).expect("arquivo PNG");
    let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), side, side);
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().expect("cabeçalho PNG");
    writer.write_image_data(&rgb).expect("dados PNG");
}

/// Parede em y = 0 virada para −Y (vista da câmera em −Y), dividida em dois grupos de índices com materiais
/// diferentes. Esquerda (x < 0): `left`; direita (x > 0): `right`.
fn two_material_wall(left: &str, right: &str) -> SceneMesh {
    let (mut positions, mut normals, mut indices) = quad([[-3.0, 0.0, -3.0], [0.0, 0.0, -3.0], [0.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    let (positions_right, normals_right, indices_right) = quad([[0.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [0.0, 0.0, 3.0]]);
    let base = (positions.len() / 3) as u32;
    positions.extend(positions_right);
    normals.extend(normals_right);
    indices.extend(indices_right.iter().map(|index| index + base));
    let groups = vec![
        MeshGroup {
            start: 0,
            count: 6,
            material_id: Some(left.to_owned()),
        },
        MeshGroup {
            start: 6,
            count: 6,
            material_id: Some(right.to_owned()),
        },
    ];
    scene_mesh("parede-dois-materiais", positions, normals, indices, groups)
}

/// Pixel (coluna, linha) cujo centro cai em (x, z) do plano y = 0 visto da `front_camera`.
fn wall_pixel_centre(column: u32, row: u32) -> (f32, f32) {
    // Câmera em (0, −8, 0) olhando +Y: no plano y = 0, a distância é 8 m; altura do campo = 2·tan(fov/2)·8.
    let half = (FOV_Y * 0.5).tan() * 8.0;
    let ndc_x = (column as f32 + 0.5) / SIDE as f32 * 2.0 - 1.0;
    let ndc_y = 1.0 - (row as f32 + 0.5) / SIDE as f32 * 2.0;
    (ndc_x * half, ndc_y * half)
}

#[test]
fn parede_com_dois_materiais_pinta_cada_metade_com_a_sua_cor() {
    // Esquerda #ff0000 ⇒ linear (1, 0, 0) ⇒ albedo sRGB (255, 0, 0); direita #0000ff ⇒ (0, 0, 255).
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let mut scene = empty_snapshot();
    scene.materials = vec![material("mA", "#ff0000", 0.5), material("mB", "#0000ff", 0.5)];
    scene.entities = vec![entity("parede", two_material_wall("mA", "mB"), &["mA"])];
    let upload = rig.upload(&scene);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    write_png_if_requested("parede-2-materiais.png", &frame, SIDE);

    assert_eq!(albedo_at(&frame, SIDE, SIDE / 4, SIDE / 2), [255, 0, 0, 255], "metade esquerda");
    assert_eq!(albedo_at(&frame, SIDE, 3 * SIDE / 4, SIDE / 2), [0, 0, 255, 255], "metade direita");
}

#[test]
fn um_bit_de_material_muda_o_pixel() {
    // #0000ff → #0000fe muda o canal azul de 255 para 254 (sRGB); o pixel da metade direita muda.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let mut scene = empty_snapshot();
    scene.materials = vec![material("mA", "#ff0000", 0.5), material("mB", "#0000ff", 0.5)];
    scene.entities = vec![entity("parede", two_material_wall("mA", "mB"), &["mA"])];
    let before = rig.upload(&scene);
    let frame_before = rig.render(&front_camera(), [0.3, -0.5, 0.8], &before);
    let pixel_before = albedo_at(&frame_before, SIDE, 3 * SIDE / 4, SIDE / 2);

    scene.materials[1].color = "#0000fe".to_owned();
    let after = rig.upload(&scene);
    let frame_after = rig.render(&front_camera(), [0.3, -0.5, 0.8], &after);
    let pixel_after = albedo_at(&frame_after, SIDE, 3 * SIDE / 4, SIDE / 2);

    assert_eq!(pixel_before, [0, 0, 255, 255]);
    assert_ne!(pixel_before, pixel_after, "um bit de cor tem de mudar o pixel");
    assert!((i32::from(pixel_after[2]) - 254).abs() <= 1, "azul = {}", pixel_after[2]);
    assert_eq!(pixel_after[0], 0);
}

#[test]
fn checker_srgb_casa_clara_no_centro_e_vizinha_escura() {
    // Plano y = 0, textura 8×8 com escala de 1 m. O centro do pixel (SIDE/2, SIDE/2) cai em (x, z) ≈ (0, 0);
    // o offset é escolhido para que o `t = (p + offset)·8` do centro seja exatamente 0,5 (centro do texel 0,
    // casa clara #e0e0e0 = 224). O pixel 8 colunas à direita cai perto de t = 1,5 (texel 1, escuro).
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    rig.uploader.register_image("checker", checker_image());
    let (centre_x, centre_z) = wall_pixel_centre(SIDE / 2, SIDE / 2);
    let offset = [0.5 / 8.0 - centre_x, 0.5 / 8.0 - centre_z];
    let mut textured = material("mT", "#ffffff", 0.5);
    textured.textures = vec![MaterialTexture {
        slot: TextureSlot::Color,
        texture_id: "checker".to_owned(),
    }];
    textured.texture_mapping.scale_meters = 1.0;
    textured.texture_mapping.offset_meters = offset;

    let mut scene = empty_snapshot();
    scene.materials = vec![textured];
    let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    scene.entities = vec![entity("chao", scene_mesh("chao-checker", positions, normals, indices, Vec::new()), &["mT"])];
    let upload = rig.upload(&scene);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);

    let light = albedo_at(&frame, SIDE, SIDE / 2, SIDE / 2);
    for channel in &light[..3] {
        assert!((i32::from(*channel) - 224).abs() <= 2, "casa clara: {light:?}");
    }
    let neighbour = albedo_at(&frame, SIDE, SIDE / 2 + 8, SIDE / 2);
    assert!((i32::from(neighbour[0]) - 224).abs() > 100, "vizinha tem de ser escura: {neighbour:?}");
}

#[test]
fn esfera_de_checker_para_inspecao() {
    // Esfera de raio 1 m com o checker 8×8 (escala de 0,5 m por tile, repetição). Sem asserção de cor:
    // grava `esfera-checker.png` com `HESTIA_F22_OUT`, e confere só que a esfera apareceu (centro não é fundo).
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    rig.uploader.register_image("checker", checker_image());
    let mut textured = material("mE", "#ffffff", 0.6);
    textured.textures = vec![MaterialTexture {
        slot: TextureSlot::Color,
        texture_id: "checker".to_owned(),
    }];
    textured.texture_mapping.scale_meters = 0.5;
    let (positions, normals, indices) = sphere([0.0, 0.0, 0.0], 1.0);
    let mut scene = empty_snapshot();
    scene.materials = vec![textured];
    scene.entities = vec![entity("esfera", scene_mesh("esfera-checker", positions, normals, indices, Vec::new()), &["mE"])];
    let upload = rig.upload(&scene);
    let frame = rig.render(&camera_at([0.0, -6.0, 1.0], [0.0, 0.0, 0.0], FOV_Y), [0.3, -0.5, 0.8], &upload);
    write_png_if_requested("esfera-checker.png", &frame, SIDE);
    assert_ne!(albedo_at(&frame, SIDE, SIDE / 2, SIDE / 2)[0], 0, "a esfera tem de aparecer no centro");
}

#[test]
fn double_sided_falso_nao_desenha_a_face_de_tras_e_verdadeiro_desenha() {
    // Plano y = 0 com normal −Y; a câmera em (0, 8, 0) vê a face de trás. Branco #ffffff ⇒ albedo 255;
    // sem a face de trás, o pixel é o fundo.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let camera = camera_at([0.0, 8.0, 0.0], [0.0, 0.0, 0.0], FOV_Y);
    // Fundo = clear preto com alfa 1: [0, 0, 0, 255].
    for (double_sided, expected) in [(false, [0, 0, 0, 255]), (true, [255, 255, 255, 255])] {
        let mut white = material("mW", "#ffffff", 0.5);
        white.double_sided = double_sided;
        let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
        let mut scene = empty_snapshot();
        scene.materials = vec![white];
        scene.entities = vec![entity("plano", scene_mesh("plano-verso", positions, normals, indices, Vec::new()), &["mW"])];
        let upload = rig.upload(&scene);
        let frame = rig.render(&camera, [0.3, -0.5, 0.8], &upload);
        assert_eq!(albedo_at(&frame, SIDE, SIDE / 2, SIDE / 2), expected, "doubleSided = {double_sided}");
    }
}

#[test]
fn alpha_mask_abaixo_do_limiar_mostra_o_fundo() {
    // Limiar 0,5. Opacidade 0,2 ⇒ descartado (fundo). Opacidade 0,8 ⇒ desenhado (255).
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    // Fundo = clear preto com alfa 1: [0, 0, 0, 255].
    for (opacity, expected) in [(0.2_f32, [0, 0, 0, 255]), (0.8, [255, 255, 255, 255])] {
        let mut masked = material("mM", "#ffffff", 0.5);
        masked.alpha_mode = AlphaMode::Mask;
        masked.opacity = opacity;
        let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
        let mut scene = empty_snapshot();
        scene.materials = vec![masked];
        scene.entities = vec![entity("grade", scene_mesh("grade-mask", positions, normals, indices, Vec::new()), &["mM"])];
        let upload = rig.upload(&scene);
        let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
        assert_eq!(albedo_at(&frame, SIDE, SIDE / 2, SIDE / 2), expected, "opacidade {opacity}");
    }
}

#[test]
fn cinco_degraus_de_roughness_alargam_o_realce() {
    // Cinco esferas de raio 1 m em x = −4, −2, 0, 2, 4, metal #cc9933 (linear ≈ 0,6039/0,3185/0,0332),
    // roughness 0,1 a 0,9. A largura do realce (pixels com luminância ≥ metade do pico, na linha do pico)
    // tem de crescer com a roughness.
    const SIDE_SPHERES: u32 = 384;
    let Some(mut rig) = Rig::new(SIDE_SPHERES) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let roughness = [0.1_f32, 0.3, 0.5, 0.7, 0.9];
    let mut scene = empty_snapshot();
    scene.materials = roughness
        .iter()
        .enumerate()
        .map(|(i, r)| {
            let mut material = material(&format!("mS{i}"), "#cc9933", 1.0 - r);
            material.metalness = 1.0;
            material
        })
        .collect();
    scene.entities = roughness
        .iter()
        .enumerate()
        .map(|(i, _)| {
            let x = -4.0 + 2.0 * i as f32;
            let (positions, normals, indices) = sphere([x, 0.0, 0.0], 1.0);
            let id = format!("esfera{i}");
            entity(&id, scene_mesh(&id, positions, normals, indices, Vec::new()), &[&format!("mS{i}")])
        })
        .collect();
    let upload = rig.upload(&scene);
    let camera = camera_at([0.0, -14.0, 0.0], [0.0, 0.0, 0.0], 0.9);
    let frame = rig.render(&camera, [0.3, -0.5, 0.8], &upload);
    write_png_if_requested("degraus-roughness.png", &frame, SIDE_SPHERES);

    let widths: Vec<u32> = (0..roughness.len())
        .map(|i| {
            // Centro da esfera i na tela: x_mundo = −4 + 2i ⇒ coluna pelo mesmo mapeamento da câmera.
            let half = (0.9_f32 * 0.5).tan() * 14.0;
            let centre_x = -4.0 + 2.0 * i as f32;
            let column_centre = ((centre_x / half) + 1.0) * 0.5 * SIDE_SPHERES as f32;
            let radius_px = (1.0 / half) * 0.5 * SIDE_SPHERES as f32;
            let (lo, hi) = (column_centre - radius_px, column_centre + radius_px);
            let mut peak = (0.0_f32, 0_u32, 0_u32);
            for row in (SIDE_SPHERES / 2 - radius_px as u32)..(SIDE_SPHERES / 2 + radius_px as u32) {
                for column in (lo as u32)..(hi as u32).min(SIDE_SPHERES) {
                    let value = luminance_at(&frame, SIDE_SPHERES, column, row);
                    if value > peak.0 {
                        peak = (value, column, row);
                    }
                }
            }
            let (value, _, row) = peak;
            (lo as u32..hi as u32)
                .filter(|column| luminance_at(&frame, SIDE_SPHERES, *column, row) >= 0.5 * value)
                .count() as u32
        })
        .collect();
    assert!(widths.windows(2).all(|pair| pair[0] < pair[1]), "largura do realce por degrau = {widths:?}");
}

#[test]
fn determinismo_tres_vezes_o_mesmo_quadro() {
    // Três renderizações da mesma cena (parede de dois materiais) dão os mesmos bytes de albedo e HDR.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let mut scene = empty_snapshot();
    scene.materials = vec![material("mA", "#ff0000", 0.5), material("mB", "#0000ff", 0.5)];
    scene.entities = vec![entity("parede", two_material_wall("mA", "mB"), &["mA"])];
    let upload = rig.upload(&scene);
    let first = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    for _ in 0..2 {
        let again = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
        assert_eq!(first.albedo, again.albedo);
        assert_eq!(first.hdr, again.hdr);
    }
}

#[test]
fn normal_map_inclina_o_sombreamento_e_fica_finito() {
    // Parede plana (normal −Y) com normal map 2×2 de texel (255, 128, 128) ⇒ nt ≈ (1, 0, 0): a normal
    // pende para +X (eixo T da parede). O sombreamento do centro muda em relação a sem normal map.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let tilt = CpuImage {
        width: 2,
        height: 2,
        rgba: [255_u8, 128, 128, 255].repeat(4),
    };
    rig.uploader.register_image("tilt", tilt);
    let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    let sun = [0.3, -0.5, 0.8];
    let mut plain_scene = empty_snapshot();
    plain_scene.materials = vec![material("mN", "#808080", 0.5)];
    plain_scene.entities = vec![entity(
        "parede",
        scene_mesh("parede-n", positions.clone(), normals.clone(), indices.clone(), Vec::new()),
        &["mN"],
    )];
    let plain_upload = rig.upload(&plain_scene);
    let plain = rig.render(&front_camera(), sun, &plain_upload);

    let mut mapped_material = material("mN", "#808080", 0.5);
    mapped_material.textures = vec![MaterialTexture {
        slot: TextureSlot::Normal,
        texture_id: "tilt".to_owned(),
    }];
    let mut mapped_scene = empty_snapshot();
    mapped_scene.materials = vec![mapped_material];
    mapped_scene.entities = vec![entity("parede", scene_mesh("parede-n", positions, normals, indices, Vec::new()), &["mN"])];
    let mapped_upload = rig.upload(&mapped_scene);
    let mapped = rig.render(&front_camera(), sun, &mapped_upload);

    let plain_lum = luminance_at(&plain, SIDE, SIDE / 2, SIDE / 2);
    let mapped_lum = luminance_at(&mapped, SIDE, SIDE / 2, SIDE / 2);
    assert!(mapped_lum.is_finite() && mapped_lum > 0.0, "luminância com normal map = {mapped_lum}");
    assert!((mapped_lum - plain_lum).abs() > 0.01, "sem efeito do normal map: {plain_lum} vs {mapped_lum}");
}

#[test]
fn textura_ausente_cai_para_a_cor_do_material() {
    // Textura referenciada mas não registrada: o slot cai para o fator (CONTRATO-CENA §3.5). Cor #00ff00.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let mut green = material("mV", "#00ff00", 0.5);
    green.textures = vec![MaterialTexture {
        slot: TextureSlot::Color,
        texture_id: "nao-registrada".to_owned(),
    }];
    let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    let mut scene = empty_snapshot();
    scene.materials = vec![green];
    scene.entities = vec![entity("verde", scene_mesh("verde", positions, normals, indices, Vec::new()), &["mV"])];
    let upload = rig.upload(&scene);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    assert_eq!(albedo_at(&frame, SIDE, SIDE / 2, SIDE / 2), [0, 255, 0, 255]);
}

// ---------------------------------------------------------------------------------------------------------------
// W9: texturas embutidas dos blocos (UV da malha), instâncias espelhadas.
// ---------------------------------------------------------------------------------------------------------------

/// Textura 2×2 de blocos: linha de cima vermelho/azul, linha de baixo azul/vermelho (sRGB, sem alfa útil).
fn red_blue_image() -> CpuImage {
    let red = [255, 0, 0, 255];
    let blue = [0, 0, 255, 255];
    let rgba: Vec<u8> = [red, blue, blue, red].into_iter().flatten().collect();
    CpuImage { width: 2, height: 2, rgba }
}

/// Mundo (x ou z) da fronteira de pixel `edge` (em pixels, pode ser fracionária) no plano y = 0 da `front_camera`.
fn plane_edge(edge: f32) -> f32 {
    let half = (FOV_Y * 0.5).tan() * 8.0;
    (edge / SIDE as f32 * 2.0 - 1.0) * half
}

/// Material de bloco: cor branca (a textura carrega a cor), textura `tex`, UV da malha.
fn block_material(id: &str, color: &str, texture_id: Option<&str>) -> SceneMaterial {
    let mut material = material(id, color, 0.5);
    material.uv_source = render_core::scene::UvSource::Mesh;
    if let Some(texture_id) = texture_id {
        material.textures = vec![MaterialTexture {
            slot: TextureSlot::Color,
            texture_id: texture_id.to_owned(),
        }];
    }
    material
}

/// Quadrilátero do plano y = 0 cobrindo as fronteiras de pixel `[c0, c1] × [r0, r1]` da `front_camera`, com UVs
/// `(0,0)` no canto superior esquerdo e `(repeat, repeat)` no inferior direito (origem no canto superior esquerdo).
fn uv_quad(hash: &str, c0: f32, c1: f32, r0: f32, r1: f32, repeat: f32) -> SceneMesh {
    // Linha 0 é o topo da tela (z maior): z = −plane_edge(linha).
    let (x0, x1, z_top, z_bottom) = (plane_edge(c0), plane_edge(c1), -plane_edge(r0), -plane_edge(r1));
    let (positions, normals, indices) = quad([[x0, 0.0, z_bottom], [x1, 0.0, z_bottom], [x1, 0.0, z_top], [x0, 0.0, z_top]]);
    let mut mesh = scene_mesh(hash, positions, normals, indices, Vec::new());
    mesh.uvs = vec![0.0, repeat, repeat, repeat, repeat, 0.0, 0.0, 0.0];
    mesh
}

fn checker_scene(mesh: SceneMesh, material: SceneMaterial) -> SceneSnapshot {
    let mut scene = empty_snapshot();
    let id = material.id.clone();
    scene.materials = vec![material];
    scene.entities = vec![entity("bloco", mesh, &[id.as_str()])];
    scene
}

fn assert_pixel(frame: &Frame, column: u32, row: u32, expected: [u8; 3], what: &str) {
    let got = albedo_at(frame, SIDE, column, row);
    for channel in 0..3 {
        assert!(
            (i32::from(got[channel]) - i32::from(expected[channel])).abs() <= 2,
            "{what}: pixel ({column},{row}) = {got:?}, esperado {expected:?}"
        );
    }
}

/// Como `assert_pixel`, mas com tolerância larga para o vazamento BILINEAR do texel vizinho: com o mapeamento mundo→pixel
/// arredondado, o pixel não cai exatamente no centro do texel e o filtro linear mistura alguns % da cor vizinha (medido na
/// GPU: `[252, 0, 49]` e `[34, 0, 253]`). Os esperados são cores PURAS; um erro de orientação erra por ~255, não por dezenas.
fn assert_pixel_near(frame: &Frame, column: u32, row: u32, expected: [u8; 3], what: &str) {
    const TOLERANCE_BILINEAR: i32 = 64;
    let got = albedo_at(frame, SIDE, column, row);
    for channel in 0..3 {
        assert!(
            (i32::from(got[channel]) - i32::from(expected[channel])).abs() <= TOLERANCE_BILINEAR,
            "{what}: pixel ({column},{row}) = {got:?}, esperado {expected:?} (± {TOLERANCE_BILINEAR})"
        );
    }
}

#[test]
fn w9_uv_da_malha_pinta_cada_casa_do_checker_2x2() {
    // Quadrilátero de 128×128 px (colunas 64,5..192,5; linhas 64,5..192,5). UV 0..1 com origem no canto superior
    // esquerdo: casas de 64 px; centros em 96,5 e 160,5 (centros de pixel exatos, filtro sem mistura).
    // Textura: cima vermelho/azul, baixo azul/vermelho.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste W9 pulado");
        return;
    };
    rig.uploader.register_image("tex-bloco", red_blue_image());
    let scene = checker_scene(
        uv_quad("w9-quad-1x", 64.5, 192.5, 64.5, 192.5, 1.0),
        block_material("mb", "#ffffff", Some("tex-bloco")),
    );
    let upload = rig.upload(&scene);
    assert_eq!(upload.uv_fallback_groups, 0);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    assert_pixel(&frame, 96, 96, [255, 0, 0], "casa de cima à esquerda");
    assert_pixel(&frame, 160, 96, [0, 0, 255], "casa de cima à direita");
    assert_pixel(&frame, 96, 160, [0, 0, 255], "casa de baixo à esquerda");
    assert_pixel(&frame, 160, 160, [255, 0, 0], "casa de baixo à direita");
}

#[test]
fn w9_uv_com_repeticao_2x_repete_o_padrao() {
    // Mesmo quadrilátero com UV 0..2: 4×4 casas de 32 px; centros em 80,5 / 112,5 / 144,5 / 176,5.
    // Casa (i, j) é vermelha se (i + j) é par e azul se ímpar.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste W9 pulado");
        return;
    };
    rig.uploader.register_image("tex-bloco", red_blue_image());
    let scene = checker_scene(
        uv_quad("w9-quad-2x", 64.5, 192.5, 64.5, 192.5, 2.0),
        block_material("mb", "#ffffff", Some("tex-bloco")),
    );
    let upload = rig.upload(&scene);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    let centres = [80_u32, 112, 144, 176];
    for (j, row) in centres.iter().enumerate() {
        for (i, column) in centres.iter().enumerate() {
            let expected = if (i + j) % 2 == 0 { [255, 0, 0] } else { [0, 0, 255] };
            assert_pixel(&frame, *column, *row, expected, &format!("casa ({i},{j})"));
        }
    }
}

#[test]
fn w9_cor_do_material_multiplica_a_textura_embutida() {
    // Fator #808080 (linear 0,2158) × vermelho 255 ⇒ albedo sRGB do canal R = 128 (encode(0,2158) = 0,5019 · 255).
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste W9 pulado");
        return;
    };
    rig.uploader.register_image("tex-bloco", red_blue_image());
    let scene = checker_scene(
        uv_quad("w9-quad-tint", 64.5, 192.5, 64.5, 192.5, 1.0),
        block_material("mb", "#808080", Some("tex-bloco")),
    );
    let upload = rig.upload(&scene);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    assert_pixel(&frame, 96, 96, [128, 0, 0], "vermelho com fator cinza médio");
}

#[test]
fn w9_material_de_malha_sem_uvs_cai_no_fator_de_cor() {
    // Malha sem `uvs` + material `uvSource = mesh` com textura: o grupo usa o fator #00ff00 e é contado.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste W9 pulado");
        return;
    };
    rig.uploader.register_image("tex-bloco", red_blue_image());
    let mut mesh = uv_quad("w9-quad-sem-uv", 64.5, 192.5, 64.5, 192.5, 1.0);
    mesh.uvs.clear();
    let scene = checker_scene(mesh, block_material("mb", "#00ff00", Some("tex-bloco")));
    let upload = rig.upload(&scene);
    assert_eq!(upload.uv_fallback_groups, 1);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    assert_pixel(&frame, 96, 96, [0, 255, 0], "fator de cor");
    assert_pixel(&frame, 160, 160, [0, 255, 0], "fator de cor");
}

#[test]
fn w9_instancia_espelhada_aparece_de_fora_para_dentro() {
    // O mesmo quadrilátero (frente para −Y, visto pela câmera em −Y) com transform de espelho em X. Sem inverter o
    // enrolamento os triângulos ficariam horários e seriam descartados (pixel = fundo); com a inversão o quadrilátero
    // aparece com a cor #ff8000 (albedo sRGB 255, 128, 0).
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste W9 pulado");
        return;
    };
    let mesh = uv_quad("w9-quad-espelho", 64.5, 192.5, 64.5, 192.5, 1.0);
    let mut scene = checker_scene(mesh, block_material("mb", "#ff8000", None));
    scene.entities[0].transform = render_core::Mat4::from_cols_array([-1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]);
    let upload = rig.upload(&scene);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    assert_pixel(&frame, 128, 128, [255, 128, 0], "espelhada visível por fora");
    // Sem espelho continua visível (regressão do caminho normal).
    scene.entities[0].transform = render_core::Mat4::IDENTITY;
    let upload = rig.upload(&scene);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    assert_pixel(&frame, 128, 128, [255, 128, 0], "sem espelho");
}

// ---------------------------------------------------------------------------------------------------------------
// Onda D (VALIDACAO-GPU.md §3, F01–F13): lacunas de GPU fechadas. Todos `#[ignore]`: rodam só na janela de
// validação, um por processo (`--ignored --exact --test-threads=1`). Valores literais; ±2/255 quando não dito o contrário.
// ---------------------------------------------------------------------------------------------------------------

/// Pixel (coluna, linha) que contém o ponto (x, z) do plano y = 0 visto da `front_camera` (inverso de `plane_edge`).
fn wall_pixel_of(x: f32, z: f32) -> (u32, u32) {
    let half = (FOV_Y * 0.5).tan() * 8.0;
    let column = ((x / half + 1.0) * 0.5 * SIDE as f32 - 0.5).round();
    let row = ((1.0 - z / half) * 0.5 * SIDE as f32 - 0.5).round();
    (column as u32, row as u32)
}

/// Parede planar (y = 0) com a textura `tex-bloco` no mapeamento do mundo (uv = (x, z), escala 1 m) e `repeat` dado.
fn planar_block_scene(repeat: bool) -> SceneSnapshot {
    let mut planar = material("mp", "#ffffff", 0.5);
    planar.textures = vec![MaterialTexture {
        slot: TextureSlot::Color,
        texture_id: "tex-bloco".to_owned(),
    }];
    planar.texture_mapping.repeat = repeat;
    let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    checker_scene(scene_mesh("w9-planar", positions, normals, indices, Vec::new()), planar)
}

/// Imagem 2×2 uniforme com os três canais dados (para mapas de roughness e normal).
fn uniform_image(red: u8, green: u8, blue: u8) -> CpuImage {
    CpuImage {
        width: 2,
        height: 2,
        rgba: [red, green, blue, 255].repeat(4),
    }
}

/// Soma da luminância HDR do quadro inteiro; falha se algum pixel não for finito.
fn luminance_sum(frame: &Frame) -> f32 {
    let mut total = 0.0;
    for row in 0..SIDE {
        for column in 0..SIDE {
            let value = luminance_at(frame, SIDE, column, row);
            assert!(value.is_finite(), "luminância não finita em ({column},{row}): {value}");
            total += value;
        }
    }
    total
}

/// (mínimo, máximo) da luminância HDR do quadro inteiro; falha se algum pixel não for finito.
fn luminance_extremes(frame: &Frame) -> (f32, f32) {
    let (mut lowest, mut highest) = (f32::INFINITY, f32::NEG_INFINITY);
    for row in 0..SIDE {
        for column in 0..SIDE {
            let value = luminance_at(frame, SIDE, column, row);
            assert!(value.is_finite(), "luminância não finita em ({column},{row}): {value}");
            lowest = lowest.min(value);
            highest = highest.max(value);
        }
    }
    (lowest, highest)
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn w9_repeat_falso_nao_grampeia_a_uv_da_malha() {
    // F01 (malha), V31. UV 0..2 com `repeat = false`: a UV da malha nunca é grampeada (W9, `gbuffer.wgsl`), então o
    // padrão repete 2× como em `w9_uv_com_repeticao_2x_repete_o_padrao`: 4×4 casas de 32 px; casa (i, j) é vermelha
    // se (i + j) é par e azul se é ímpar. Centros em 80,5 / 112,5 / 144,5 / 176,5.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste W9 pulado");
        return;
    };
    rig.uploader.register_image("tex-bloco", red_blue_image());
    let mut material = block_material("mb", "#ffffff", Some("tex-bloco"));
    material.texture_mapping.repeat = false;
    let scene = checker_scene(uv_quad("w9-quad-repeat-falso", 64.5, 192.5, 64.5, 192.5, 2.0), material);
    let upload = rig.upload(&scene);
    assert_eq!(upload.uv_fallback_groups, 0);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    let centres = [80_u32, 112, 144, 176];
    for (j, row) in centres.iter().enumerate() {
        for (i, column) in centres.iter().enumerate() {
            let expected = if (i + j) % 2 == 0 { [255, 0, 0] } else { [0, 0, 255] };
            assert_pixel(&frame, *column, *row, expected, &format!("casa ({i},{j}) com repeat = false"));
        }
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn w9_repeat_falso_grampeia_a_uv_do_mundo() {
    // F01 (planar), V32. Mapeamento do mundo, escala 1 m, origem 0: uv = (x, z). Com `repeat = false` a coordenada é
    // grampeada em [0, 1]: fora do primeiro metro a borda é esticada (não repete). Com `repeat = true` o mesmo ponto
    // repete: (1,25; 0,75) cai no texel (0, 1) = azul.
    // Dentro (0,75; 0,75) = texel (1, 1) = vermelho nos dois casos. Fora: (1,25; 0,75) e (1,75; 0,75) estão grampeados
    // em u = 1: com `repeat = false` têm de ser iguais entre si e não podem ser azuis (o valor exato da borda depende do
    // filtro linear no grampo, por isso não é afirmado aqui).
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste W9 pulado");
        return;
    };
    rig.uploader.register_image("tex-bloco", red_blue_image());
    let sun = [0.3, -0.5, 0.8];
    let inside = wall_pixel_of(0.75, 0.75);
    let outside_near = wall_pixel_of(1.25, 0.75);
    let outside_far = wall_pixel_of(1.75, 0.75);

    let upload = rig.upload(&planar_block_scene(false));
    let frame = rig.render(&front_camera(), sun, &upload);
    assert_pixel_near(&frame, inside.0, inside.1, [255, 0, 0], "dentro do primeiro metro, repeat = false");
    let stretched_near = albedo_at(&frame, SIDE, outside_near.0, outside_near.1);
    let stretched_far = albedo_at(&frame, SIDE, outside_far.0, outside_far.1);
    assert_eq!(
        stretched_near, stretched_far,
        "fora do metro com repeat = false a borda tem de ser esticada (constante)"
    );
    assert_ne!(stretched_near, [0, 0, 255, 255], "com repeat = false a textura não pode repetir");

    // Controle: com `repeat = true` o mesmo ponto externo repete o padrão.
    let upload = rig.upload(&planar_block_scene(true));
    let frame = rig.render(&front_camera(), sun, &upload);
    assert_pixel_near(&frame, inside.0, inside.1, [255, 0, 0], "dentro do primeiro metro, repeat = true");
    assert_pixel_near(
        &frame,
        outside_near.0,
        outside_near.1,
        [0, 0, 255],
        "fora, com repeat = true: repete (u = 0,25 ⇒ texel 0)",
    );
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn roughness_slot_g_controla_o_realce_e_rb_nao_influencia() {
    // F02, V33. Parede metálica (metal 1, cor #b0b0b0, gloss 0 ⇒ roughness = 1 × canal G do mapa). Mapas de roughness
    // com G = 32 (0,1255) e G = 224 (0,8784) no mesmo plano. Só o canal G é lido: mapas com R e B diferentes e o mesmo G
    // dão o mesmo quadro, byte a byte. G diferente muda o realce: com G = 224 a energia especular espalhada passa de
    // 1,5× a de G = 32 (a lobo mais largo e menos concentrado; o valor exato não é afirmado).
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    rig.uploader.register_image("rough-g32", uniform_image(0, 32, 0));
    rig.uploader.register_image("rough-g32-rb", uniform_image(255, 32, 255));
    rig.uploader.register_image("rough-g224", uniform_image(0, 224, 0));
    let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    let render_with = |rig: &mut Rig, texture_id: &str| -> Frame {
        let mut metal = material("mR", "#b0b0b0", 0.0);
        metal.metalness = 1.0;
        metal.textures = vec![MaterialTexture {
            slot: TextureSlot::Roughness,
            texture_id: texture_id.to_owned(),
        }];
        let scene = checker_scene(
            scene_mesh("parede-rough", positions.clone(), normals.clone(), indices.clone(), Vec::new()),
            metal,
        );
        let upload = rig.upload(&scene);
        rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload)
    };
    let low = render_with(&mut rig, "rough-g32");
    let low_other_rb = render_with(&mut rig, "rough-g32-rb");
    let high = render_with(&mut rig, "rough-g224");
    assert_eq!(low.hdr, low_other_rb.hdr, "R e B do mapa de roughness não podem mudar o quadro");
    assert_ne!(low.hdr, high.hdr, "G = 32 e G = 224 têm de dar realces diferentes");
    let (sum_low, sum_high) = (luminance_sum(&low), luminance_sum(&high));
    assert!(sum_high > 1.5 * sum_low, "energia especular: G = 224 = {sum_high}, G = 32 = {sum_low}");
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn normal_dx_convertido_bate_com_o_gl_e_o_cru_inverte_o_relevo() {
    // F03, V34. Parede (normal −Y) com sol de cima (0,3; −0,5; 0,8). Mapa uniforme que inclina +Y (GL = +v; na
    // parede do planar, +v = +z, para cima): a normal vira para cima e a parede fica mais clara que a plana. O mesmo
    // mapa escrito em DX (G = 0 em vez de 255) lido sem conversão inclina para baixo e escurece. Passado por
    // `apply_normal_convention(Dx)` (o que o sidecar faz no carregamento) volta a dar o HDR do GL, byte a byte.
    // (Com mapa uniforme não há topo × base; a direção é observada pelo centro da parede contra a parede plana.)
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let gl = uniform_image(128, 255, 128);
    let gl_rgba = gl.rgba.clone();
    let dx_raw = uniform_image(128, 0, 128);
    let mut dx_converted = uniform_image(128, 0, 128);
    render_raster::texture_cpu::apply_normal_convention(&mut dx_converted, render_core::scene::NormalConvention::Dx);
    assert_eq!(dx_converted.rgba, gl_rgba, "a conversão DX ⇒ GL inverte só o verde");
    rig.uploader.register_image("tilt-gl", gl);
    rig.uploader.register_image("tilt-dx-cru", dx_raw);
    rig.uploader.register_image("tilt-dx", dx_converted);

    let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    let sun = [0.3, -0.5, 0.8];
    let render_with = |rig: &mut Rig, texture: Option<&str>| -> Frame {
        let mut wall = material("mN", "#808080", 0.5);
        if let Some(texture_id) = texture {
            wall.textures = vec![MaterialTexture {
                slot: TextureSlot::Normal,
                texture_id: texture_id.to_owned(),
            }];
        }
        let scene = checker_scene(scene_mesh("parede-dx", positions.clone(), normals.clone(), indices.clone(), Vec::new()), wall);
        let upload = rig.upload(&scene);
        rig.render(&front_camera(), sun, &upload)
    };
    let flat = render_with(&mut rig, None);
    let frame_gl = render_with(&mut rig, Some("tilt-gl"));
    let frame_raw = render_with(&mut rig, Some("tilt-dx-cru"));
    let frame_dx = render_with(&mut rig, Some("tilt-dx"));

    let centre = SIDE / 2;
    let lum_flat = luminance_at(&flat, SIDE, centre, centre);
    let lum_gl = luminance_at(&frame_gl, SIDE, centre, centre);
    let lum_raw = luminance_at(&frame_raw, SIDE, centre, centre);
    assert!(
        lum_gl > lum_flat + 0.01,
        "GL (+Y = +v = para cima) tem de clarear: GL = {lum_gl}, plana = {lum_flat}"
    );
    assert!(
        lum_raw < lum_flat - 0.01,
        "DX cru lido como GL tem de escurecer: cru = {lum_raw}, plana = {lum_flat}"
    );
    assert_eq!(frame_dx.hdr, frame_gl.hdr, "DX convertido tem de bater com o GL, byte a byte");
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn w9_instancia_girada_90_sai_do_topo_esquerdo_para_o_topo_direito() {
    // F04, V35. O quadrilátero 2×2 de `w9_uv_da_malha_pinta_cada_casa_do_checker_2x2`, girado 90° em torno de Y (o eixo
    // da câmera): x' = z, z' = −x. Original: TL vermelho, TR azul, BL azul, BR vermelho. A rotação leva TL → TR, TR → BR,
    // BR → BL e BL → TL: TL = azul (era BL), TR = vermelho (era TL), BL = vermelho (era BR), BR = azul (era TR).
    // Det = +1, então o enrolamento é preservado e a face continua de frente para −Y.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste W9 pulado");
        return;
    };
    rig.uploader.register_image("tex-bloco", red_blue_image());
    let mut scene = checker_scene(
        uv_quad("w9-quad-girado", 64.5, 192.5, 64.5, 192.5, 1.0),
        block_material("mb", "#ffffff", Some("tex-bloco")),
    );
    // Colunas (glam, ordem de coluna): col0 = (0,0,−1), col1 = (0,1,0), col2 = (1,0,0).
    scene.entities[0].transform = render_core::Mat4::from_cols_array([0.0, 0.0, -1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0]);
    let upload = rig.upload(&scene);
    assert_eq!(upload.uv_fallback_groups, 0);
    let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    assert_pixel_near(&frame, 96, 96, [0, 0, 255], "topo à esquerda (era base à esquerda)");
    assert_pixel_near(&frame, 160, 96, [255, 0, 0], "topo à direita (era topo à esquerda)");
    assert_pixel_near(&frame, 96, 160, [255, 0, 0], "base à esquerda (era base à direita)");
    assert_pixel_near(&frame, 160, 160, [0, 0, 255], "base à direita (era topo à direita)");
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn metalness_09_reduz_o_difuso_e_aumenta_o_pico_especular() {
    // F07, V36. Parede #b0b0b0, rugosidade 0,5, metal 0 e metal 0,9. A parede é plana e o sol é direcional: o difuso é
    // o mesmo em todo pixel. Como proxy, o difuso é o pixel mais escuro do quadro e o pico especular é máximo − mínimo.
    // Exigido: difuso(metal 0,9) < 0,6 × difuso(metal 0) e pico especular(metal 0,9) ≥ 1,5 × pico(metal 0). Sem NaN.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    let mut extremes = Vec::new();
    for metalness in [0.0_f32, 0.9] {
        let mut wall = material("mM", "#b0b0b0", 0.5);
        wall.metalness = metalness;
        let scene = checker_scene(
            scene_mesh("parede-metal", positions.clone(), normals.clone(), indices.clone(), Vec::new()),
            wall,
        );
        let upload = rig.upload(&scene);
        let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
        extremes.push(luminance_extremes(&frame));
    }
    let (low0, high0) = extremes[0];
    let (low9, high9) = extremes[1];
    assert!(low9 < 0.6 * low0, "difuso: metal 0,9 = {low9}, metal 0 = {low0}");
    assert!(
        high9 - low9 >= 1.5 * (high0 - low0),
        "pico especular: metal 0,9 = {}, metal 0 = {}",
        high9 - low9,
        high0 - low0
    );
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn vidro_tingido_mostra_a_cor_literal_e_o_alfa_do_albedo_fica_um() {
    // Desde o passe transparente (`alpha-pass`), vidros com `AlphaMode::Blend` e opacidade 0,55 são
    // pulados no G-buffer opaco (deixando `gbuffer_albedo` limpo em `[0, 0, 0, 255]`) e seguem para o
    // passe forward com a cor literal em espaço linear. Literais sRGB: #5f6368, #a0724a, #7fbf9a.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let srgb_to_lin = |b: u8| {
        let c = f32::from(b) / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    let tints: [(&str, [u8; 3]); 3] = [("#5f6368", [95, 99, 104]), ("#a0724a", [160, 114, 74]), ("#7fbf9a", [127, 191, 154])];
    for (hex, expected) in tints {
        let mut glass = material("mVidro", hex, 0.9);
        glass.opacity = 0.55;
        glass.alpha_mode = AlphaMode::Blend;
        let scene = checker_scene(scene_mesh("vidro", positions.clone(), normals.clone(), indices.clone(), Vec::new()), glass);
        let upload = rig.upload(&scene);
        let set = rig.pipelines.material_set(&rig.gpu, &upload.materials);
        // O índice 0 é o material neutro de fallback: o vidro é achado pelo id.
        let vidro = upload.material_ids.iter().position(|id| id == "mVidro").expect("vidro na tabela de materiais");
        assert_eq!(
            set.transparent.get(vidro).copied(),
            Some(true),
            "{hex}: vidro deve ir para o passe transparente"
        );
        let base = upload.materials[vidro].gpu.color;
        for c in 0..3 {
            let esp = srgb_to_lin(expected[c]);
            assert!((base[c] - esp).abs() < 1e-3, "{hex}: canal {c} linear = {:.5}, esperado {esp:.5}", base[c]);
        }
        let frame = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
        assert_pixel(&frame, SIDE / 2, SIDE / 2, [0, 0, 0], &format!("{hex} fora do gbuffer opaco"));
        assert_eq!(albedo_at(&frame, SIDE, SIDE / 2, SIDE / 2)[3], 255, "{hex}: alfa limpo do gbuffer");
    }
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn face_pintada_externa_e_interna_nao_vazam_entre_faces() {
    // F13, V38. Parede com as duas faces em grupos próprios: externa (normal −Y) `#ff0000`, interna (normal +Y)
    // `#0000ff`. Vista de −Y mostra vermelho; vista de +Y mostra azul. Sem double-sided, a face oposta some e nenhuma
    // face herda a cor da outra. Literais no albedo (sem luz).
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste F2.2 pulado");
        return;
    };
    let (mut positions, mut normals, mut indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    let (positions_inside, normals_inside, indices_inside) = quad([[-3.0, 0.0, -3.0], [-3.0, 0.0, 3.0], [3.0, 0.0, 3.0], [3.0, 0.0, -3.0]]);
    let base = (positions.len() / 3) as u32;
    positions.extend(positions_inside);
    normals.extend(normals_inside);
    indices.extend(indices_inside.iter().map(|index| index + base));
    let groups = vec![
        MeshGroup {
            start: 0,
            count: 6,
            material_id: Some("mExt".to_owned()),
        },
        MeshGroup {
            start: 6,
            count: 6,
            material_id: Some("mInt".to_owned()),
        },
    ];
    let mut scene = empty_snapshot();
    scene.materials = vec![material("mExt", "#ff0000", 0.5), material("mInt", "#0000ff", 0.5)];
    scene.entities = vec![entity(
        "faces",
        scene_mesh("faces-pintadas", positions, normals, indices, groups),
        &["mExt", "mInt"],
    )];
    let upload = rig.upload(&scene);
    let outside = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    assert_eq!(albedo_at(&outside, SIDE, SIDE / 2, SIDE / 2), [255, 0, 0, 255], "face externa (vista de −Y)");
    let inside = rig.render(&camera_at([0.0, 8.0, 0.0], [0.0, 0.0, 0.0], FOV_Y), [0.3, -0.5, 0.8], &upload);
    assert_eq!(albedo_at(&inside, SIDE, SIDE / 2, SIDE / 2), [0, 0, 255, 255], "face interna (vista de +Y)");
}

// ---------------------------------------------------------------------------------------------------------------
// W20d: slots avançados (metalness B, AO R, emissivo RGB). `#[ignore]` como os da Onda D: um por processo.
// ---------------------------------------------------------------------------------------------------------------

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn w20d_metal_ao_e_emissivo_ligam_os_canais_contra_a_referencia_cpu() {
    // (1) metalness lê o canal B do ORM: B=0 ⇒ dielétrico (difuso alto); B=255 ⇒ metálico (difuso baixo).
    // (2) AO lê o canal R e chega ao alfa do albedo (32 ⇒ 32/255).
    // (3) emissivo RGB soma radiância sem luz: com sol sem incidência (n·l = 0) o HDR é só emissivo.
    let Some(mut rig) = Rig::new(SIDE) else {
        eprintln!("sem adaptador wgpu: teste W20d pulado");
        return;
    };
    rig.uploader.register_image("metal-b0", uniform_image(255, 0, 0));
    rig.uploader.register_image("metal-b255", uniform_image(0, 0, 255));
    rig.uploader.register_image("ao-r32", uniform_image(32, 255, 255));
    rig.uploader.register_image("emissivo-branco", uniform_image(255, 255, 255));
    let (positions, normals, indices) = quad([[-3.0, 0.0, -3.0], [3.0, 0.0, -3.0], [3.0, 0.0, 3.0], [-3.0, 0.0, 3.0]]);
    let wall = |id: &str| scene_mesh(id, positions.clone(), normals.clone(), indices.clone(), Vec::new());

    let render_metal = |rig: &mut Rig, texture_id: &str| -> Frame {
        let mut metal = material("mMetal", "#b0b0b0", 0.5);
        metal.metalness = 0.0; // o mapa substitui o fator (W20d)
        metal.textures = vec![MaterialTexture {
            slot: TextureSlot::Metalness,
            texture_id: texture_id.to_owned(),
        }];
        let upload = rig.upload(&checker_scene(wall("parede-metal-b"), metal));
        rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload)
    };
    let (low0, _) = luminance_extremes(&render_metal(&mut rig, "metal-b0"));
    let (low255, _) = luminance_extremes(&render_metal(&mut rig, "metal-b255"));
    assert!(low255 < 0.6 * low0, "metalness B=255 tira o difuso: mínimo {low255} contra {low0}");

    let mut with_ao = material("mAo", "#808080", 0.5);
    with_ao.textures = vec![MaterialTexture {
        slot: TextureSlot::Ao,
        texture_id: "ao-r32".to_owned(),
    }];
    let upload = rig.upload(&checker_scene(wall("parede-ao"), with_ao));
    let frame_ao = rig.render(&front_camera(), [0.3, -0.5, 0.8], &upload);
    // Alfa do albedo = R do mapa de AO: 32.
    assert_eq!(albedo_at(&frame_ao, SIDE, SIDE / 2, SIDE / 2)[3], 32, "AO no alfa do albedo");

    let mut emissive = material("mEmissivo", "#000000", 0.0);
    emissive.emissive = Some(render_core::scene::SceneEmissive {
        color: "#ffffff".to_owned(),
        intensity: 1.0,
    });
    emissive.textures = vec![MaterialTexture {
        slot: TextureSlot::Emissive,
        texture_id: "emissivo-branco".to_owned(),
    }];
    let upload = rig.upload(&checker_scene(wall("parede-emissivo"), emissive));
    // Sol sem incidência na parede (normal −Y, sol +Y): o direto zera e só o emissivo aparece.
    let frame_emissive = rig.render(&front_camera(), [0.0, 1.0, 0.0], &upload);
    let center = SIDE / 2;
    let lum = luminance_at(&frame_emissive, SIDE, center, center);
    // Referência CPU literal: 1 cd/m² codificado em log1p (byte 26) decodifica 1,02272; a névoa a 8 m
    // (haze = 1 − e^(−0,02) = 0,019801) atenua 0,5·haze ⇒ 1,02272 · 0,990099 = 1,01265.
    assert!((lum - 1.012_65).abs() <= 0.05, "emissivo no HDR = {lum}, esperado ≈ 1,01265");
}
