//! F2.3: PBR direto (GGX + Smith + Schlick), metal e reflexo do céu, em cenas sintéticas.
//!
//! Cenas: plano +Z (piso) e esferas de raio 1 m, com sol e câmera fixos por teste. Os valores de
//! referência são literais, calculados à mão (comentados em cada teste). Pula sem adaptador
//! (`GpuError::NoAdapter`), como `shadows.rs`.
//!
//! Entrega visual: com `HESTIA_F23_OUT=<pasta>` o teste `grade_de_esferas_para_inspecao` grava
//! `grade-esferas.png` (HDR direto em sRGB aproximado, sem tonemap e com o céu).

use std::path::PathBuf;
use std::sync::Arc;

use render_core::{Camera, Mat4, QualityPlan, ShadowPlan, Tier, Vec3};
use render_raster::readback::{f16_to_f32, read_texture};
use render_raster::shadow::{light_tan, ShadowParams};
use render_raster::{
    AoPass, EdgesPass, FrameLights, FrameTargets, FrameUniforms, GpuContext, GpuError, GpuMesh, MaterialDraw, MaterialEntry, MaterialGpu, RasterPipelines,
    ShadowMap, UploadedEntity, Vertex, FRAME_LIGHTS_CAPACITY,
};
use wgpu::util::DeviceExt;

/// Lado do alvo das cenas de medição (pixels).
const SIDE: u32 = 256;
/// Albedo linear de #808080 (EOTF exata ⇒ 0,2158).
const GREY: [f32; 3] = [0.2158, 0.2158, 0.2158];
/// Albedo linear de #cc9933 (EOTF exata ⇒ 0,6039 / 0,3185 / 0,0332).
const GOLD: [f32; 3] = [0.6039, 0.3185, 0.0332];
/// `AMBIENT_STRENGTH` do frame graph (F1).
const AMBIENT_STRENGTH: f32 = 0.35;

#[derive(Clone, Copy)]
struct Material {
    albedo: [f32; 3],
    roughness: f32,
    metalness: f32,
}

type Mesh = (Vec<Vertex>, Vec<u32>, Material);

fn vertex(position: [f32; 3], normal: [f32; 3]) -> Vertex {
    Vertex {
        position,
        normal,
        uv: [0.0, 0.0],
    }
}

/// Material do teste na forma da tabela da GPU (sem textura; `specular` 0,5 e escala 1).
fn material_entry(material: Material) -> MaterialEntry {
    let mut gpu = MaterialGpu::neutral();
    gpu.color = [material.albedo[0], material.albedo[1], material.albedo[2], 1.0];
    gpu.params = [material.roughness, material.metalness, 0.5, 1.0];
    MaterialEntry::plain(gpu, false)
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

fn normalize(a: [f32; 3]) -> [f32; 3] {
    let length = dot(a, a).sqrt();
    [a[0] / length, a[1] / length, a[2] / length]
}

/// Piso quadrado em z = 0, enrolamento anti-horário visto de +Z (face frontal para cima).
fn plane(half: f32, material: Material) -> Mesh {
    let n = [0.0, 0.0, 1.0];
    let vertices = vec![
        vertex([-half, -half, 0.0], n),
        vertex([half, -half, 0.0], n),
        vertex([half, half, 0.0], n),
        vertex([-half, half, 0.0], n),
    ];
    (vertices, vec![0, 1, 2, 0, 2, 3], material)
}

/// Esfera UV; cada triângulo é invertido se o enrolamento apontar para dentro.
fn sphere(center: [f32; 3], radius: f32, material: Material) -> Mesh {
    const STACKS: u32 = 48;
    const SLICES: u32 = 96;
    let mut vertices = Vec::new();
    for i in 0..=STACKS {
        let phi = std::f32::consts::PI * i as f32 / STACKS as f32;
        for j in 0..=SLICES {
            let theta = 2.0 * std::f32::consts::PI * j as f32 / SLICES as f32;
            let n = [phi.sin() * theta.cos(), phi.sin() * theta.sin(), phi.cos()];
            let p = [center[0] + radius * n[0], center[1] + radius * n[1], center[2] + radius * n[2]];
            vertices.push(vertex(p, n));
        }
    }
    let row = SLICES + 1;
    let mut indices = Vec::new();
    for i in 0..STACKS {
        for j in 0..SLICES {
            let a = i * row + j;
            let b = a + row;
            for tri in [[a, a + 1, b + 1], [a, b + 1, b]] {
                let (pa, pb, pc) = (
                    vertices[tri[0] as usize].position,
                    vertices[tri[1] as usize].position,
                    vertices[tri[2] as usize].position,
                );
                let geometric = cross(sub(pb, pa), sub(pc, pa));
                let outward = sub(
                    [(pa[0] + pb[0] + pc[0]) / 3.0, (pa[1] + pb[1] + pc[1]) / 3.0, (pa[2] + pb[2] + pc[2]) / 3.0],
                    center,
                );
                if dot(geometric, outward) < 0.0 {
                    indices.extend([tri[0], tri[2], tri[1]]);
                } else {
                    indices.extend(tri);
                }
            }
        }
    }
    (vertices, indices, material)
}

fn upload(gpu: &GpuContext, mesh: Mesh, material: u32) -> UploadedEntity {
    let (vertices, indices, _) = mesh;
    let vertex_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("teste.f23.vertices"),
        contents: bytemuck::cast_slice(&vertices),
        usage: wgpu::BufferUsages::VERTEX,
    });
    let index_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("teste.f23.indices"),
        contents: bytemuck::cast_slice(&indices),
        usage: wgpu::BufferUsages::INDEX,
    });
    let bounds = vertices.iter().fold([f32::MAX, f32::MAX, f32::MAX, f32::MIN, f32::MIN, f32::MIN], |b, v| {
        let p = v.position;
        [b[0].min(p[0]), b[1].min(p[1]), b[2].min(p[2]), b[3].max(p[0]), b[4].max(p[1]), b[5].max(p[2])]
    });
    UploadedEntity {
        id: format!("f23-{}", vertices.len()),
        mesh: Arc::new(GpuMesh {
            vertex_buffer,
            index_buffer,
            index_count: indices.len() as u32,
            bounds,
            bytes: 0,
        }),
        bounds_world: bounds,
        draws: vec![MaterialDraw {
            first_index: 0,
            index_count: indices.len() as u32,
            material,
        }],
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

/// Cena de um frame: câmera, sol (direção até o sol), céu opcional `(zênite, horizonte)` e entidades.
/// Sem céu só passam o GBuffer e o passe direto (o ambiente não entra).
struct Scene {
    camera: Camera,
    sun: [f32; 3],
    sky: Option<([f32; 4], [f32; 4])>,
    entities: Vec<UploadedEntity>,
}

struct Rig {
    gpu: GpuContext,
    targets: FrameTargets,
    pipelines: RasterPipelines,
    shadow: ShadowMap,
    lights: FrameLights,
    /// AO da F2.5: o `fs_ambient` agora lê o grupo 2 (SH9 + AO); aqui com o plano médio.
    ao: AoPass,
    uniform: wgpu::Buffer,
    frame_bind: wgpu::BindGroup,
    texture_bind: wgpu::BindGroup,
    width: u32,
    height: u32,
    /// Tabela de materiais: cada `upload` acrescenta uma entrada (o índice vai no draw).
    materials: std::cell::RefCell<Vec<MaterialEntry>>,
}

fn shadow_plan() -> ShadowPlan {
    ShadowPlan {
        cascades: 4,
        resolution: 256,
        pcss_blocker_taps: 8,
        pcss_filter_taps: 8,
    }
}

impl Rig {
    fn new(width: u32, height: u32) -> Option<Self> {
        let mut gpu = match GpuContext::new_blocking() {
            Ok(gpu) => gpu,
            Err(GpuError::NoAdapter) => return None,
            Err(error) => panic!("device wgpu indisponível: {error}"),
        };
        let targets = FrameTargets::new(&mut gpu, width, height);
        let pipelines = RasterPipelines::new(&gpu.device);
        let shadow = ShadowMap::new(&mut gpu, &pipelines, 256, 4);
        let lights = FrameLights::new(&mut gpu, FRAME_LIGHTS_CAPACITY, &pipelines.frame_lights_layout, width, height);
        let uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("teste.f23.uniform"),
            size: std::mem::size_of::<FrameUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame_bind = pipelines.frame_bind_group(&gpu.device, &uniform);
        let edges = EdgesPass::new(&mut gpu, SIDE, SIDE);
        let texture_bind = pipelines.texture_bind_group(&gpu.device, &targets, edges.view().expect("alvo do chanfro"));
        let ao = AoPass::new(&mut gpu, &pipelines);
        Some(Self {
            gpu,
            targets,
            pipelines,
            shadow,
            lights,
            ao,
            uniform,
            frame_bind,
            texture_bind,
            width,
            height,
            materials: std::cell::RefCell::new(vec![MaterialEntry::plain(MaterialGpu::neutral(), false)]),
        })
    }

    fn upload(&self, mesh: Mesh) -> UploadedEntity {
        let entry = material_entry(mesh.2);
        let index = {
            let mut materials = self.materials.borrow_mut();
            materials.push(entry);
            (materials.len() - 1) as u32
        };
        upload(&self.gpu, mesh, index)
    }

    /// Renderiza GBuffer, (céu), passe direto e (céu) ambiente. Devolve os bytes do HDR (`Rgba16Float`).
    fn render(&mut self, scene: &Scene) -> Vec<u8> {
        let aspect = self.width as f32 / self.height as f32;
        let view_projection = scene.camera.view_projection(aspect, true).expect("view-projection");
        let inverse = view_projection.inverse().expect("inversa");
        let (depth_a, depth_b) = scene.camera.depth_reconstruction(true);
        let (sky_zenith, sky_horizon) = scene.sky.unwrap_or(([0.0; 4], [0.0; 4]));
        let position = scene.camera.position;
        let uniforms = FrameUniforms {
            view_proj: uniform_matrix(&view_projection),
            inv_view_proj: uniform_matrix(&inverse),
            camera_pos: [position.x, position.y, position.z, 1.0],
            sun_dir: [scene.sun[0], scene.sun[1], scene.sun[2], 0.0],
            sun_color: [1.0, 1.0, 1.0, 1.0],
            sky_zenith,
            sky_horizon,
            depth_ab: [depth_a, depth_b, 0.0, 0.0],
            lighting: [AMBIENT_STRENGTH, 1.0, 0.0, 0.0],
            screen: [self.width as f32, self.height as f32, 1.0 / self.width as f32, 1.0 / self.height as f32],
            prev_view_proj: uniform_matrix(&view_projection),
            jitter: [0.0; 4],
        };
        self.gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniforms));
        // Irradiância do céu 1×1: 1 em RGB só com céu (ambiente e preenchimento da F1 entram);
        // sem céu fica zero, para o passe direto bater com a conta à mão (sem `0,08·irradiância`).
        self.gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.targets.sky_irradiance.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytemuck::cast_slice(&if scene.sky.is_some() { [1.0_f32; 4] } else { [0.0_f32; 4] }),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(16),
                rows_per_image: Some(1),
            },
            wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
        );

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
            .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste.f23") });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("gbuffer-f23"),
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
            let set = self.pipelines.material_set(&self.gpu, &self.materials.borrow());
            self.pipelines.draw_gbuffer(&mut pass, &self.frame_bind, &set, &scene.entities);
        }
        // Sombra desligada nestas cenas: o CSM fica zerado e o `fs_direct` não multiplica o sol.
        let params = ShadowParams {
            plan: shadow_plan(),
            light_tan: light_tan(0.5),
        };
        self.shadow.render(&self.gpu, &mut encoder, &self.pipelines, params, None, &scene.entities);
        if scene.sky.is_some() {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("sky-f23"),
                color_attachments: &[Some(clear(&t.sky_color.view))],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.pipelines.sky);
            pass.set_bind_group(0, &self.frame_bind, &[]);
            pass.draw(0..3, 0..1);
        }
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("direct-f23"),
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
        if scene.sky.is_some() {
            // F2.5: GTAO antes do ambiente (mesmo nó do frame graph), com o plano de prévia médio.
            let (zenith, horizon) = (sky_zenith, sky_horizon);
            self.ao
                .update_sky(&self.gpu.queue, [zenith[0], zenith[1], zenith[2]], [horizon[0], horizon[1], horizon[2]]);
            let focal_px = 0.5 * self.height as f32 / (0.5 * scene.camera.fov_y).tan();
            self.ao.prepare(
                &mut self.gpu,
                &self.pipelines,
                QualityPlan::for_tier(Tier::Medium).ao,
                self.width,
                self.height,
                focal_px,
            );
            self.ao.record(&mut encoder, &self.frame_bind, &self.texture_bind);
        }
        if scene.sky.is_some() {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("ambient-f23"),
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
        read_texture(&self.gpu, &self.targets.hdr.texture, self.width, self.height).expect("readback do HDR")
    }
}

/// Canal `channel` (0 = R, 1 = G, 2 = B) do HDR `Rgba16Float` no pixel (coluna, linha).
fn channel_at(hdr: &[u8], width: u32, column: u32, row: u32, channel: usize) -> f32 {
    let offset = ((row * width + column) * 8) as usize;
    f16_to_f32(u16::from_le_bytes([hdr[offset + channel * 2], hdr[offset + channel * 2 + 1]]))
}

fn rgb_at(hdr: &[u8], width: u32, column: u32, row: u32) -> [f32; 3] {
    [
        channel_at(hdr, width, column, row, 0),
        channel_at(hdr, width, column, row, 1),
        channel_at(hdr, width, column, row, 2),
    ]
}

/// Pixel de maior luminância (coluna, linha, RGB).
fn brightest(hdr: &[u8], width: u32, height: u32) -> (u32, u32, [f32; 3]) {
    let mut best = (0, 0, [0.0; 3]);
    let mut best_value = f32::MIN;
    for row in 0..height {
        for column in 0..width {
            let rgb = rgb_at(hdr, width, column, row);
            let value = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
            if value > best_value {
                best_value = value;
                best = (column, row, rgb);
            }
        }
    }
    best
}

/// Pixel contínuo (coluna, linha) onde o ponto de mundo cai na imagem.
fn pixel_of_point(camera: &Camera, width: u32, height: u32, point: [f32; 3]) -> (f32, f32) {
    let aspect = width as f32 / height as f32;
    let m = camera.view_projection(aspect, true).expect("view-projection").0;
    let clip = |row: usize| m[row] * point[0] + m[4 + row] * point[1] + m[8 + row] * point[2] + m[12 + row];
    let (x, y, w) = (clip(0), clip(1), clip(3));
    let (ndc_x, ndc_y) = (x / w, y / w);
    ((ndc_x * 0.5 + 0.5) * width as f32, (1.0 - (ndc_y * 0.5 + 0.5)) * height as f32)
}

/// Câmera olhando `target`, com campo vertical `fov_y` em radianos. O "cima" é +Z (mundo Z-up),
/// salvo quando a visada é quase vertical: aí usa +Y para a matriz de vista não degenerar.
fn camera_at(position: [f32; 3], target: [f32; 3], fov_y: f32) -> Camera {
    let view = normalize(sub(target, position));
    let up = if view[2].abs() > 0.99 { [0.0, 1.0, 0.0] } else { [0.0, 0.0, 1.0] };
    let mut camera = Camera::look_at(
        Vec3::new(position[0], position[1], position[2]),
        Vec3::new(target[0], target[1], target[2]),
        Vec3::new(up[0], up[1], up[2]),
    );
    camera.fov_y = fov_y;
    camera.near = 0.1;
    camera.far = 80.0;
    camera
}

/// Sol de teste: direção até o sol, normalizada (Z-up, acima do horizonte).
const SUN_SPHERE: [f32; 3] = [0.30305, -0.50508, 0.80813];
const SPHERE_CAMERA: [f32; 3] = [0.0, -8.0, 1.5];

/// Câmera dos testes de esfera: olha a origem de 8 m, campo vertical 0,5 rad.
fn sphere_camera() -> Camera {
    camera_at(SPHERE_CAMERA, [0.0, 0.0, 0.0], 0.5)
}

/// Vetor H = normalize(L + V) para a câmera de esfera e o sol de teste.
fn half_vector() -> [f32; 3] {
    let view = normalize(sub(SPHERE_CAMERA, [0.0, 0.0, 0.0]));
    normalize([SUN_SPHERE[0] + view[0], SUN_SPHERE[1] + view[1], SUN_SPHERE[2] + view[2]])
}

#[test]
fn plano_ao_sol_a_pino_bate_o_espelho_de_ggx() {
    let Some(mut rig) = Rig::new(SIDE, SIDE) else {
        eprintln!("sem adaptador wgpu: teste PBR pulado");
        return;
    };
    // Plano +Z, #808080, r = 0,8, metal 0; câmera a 60 m logo acima e sol a pino (L = V = N).
    // α = 0,64; D = 1/(π·α²) = 0,777077; V = 0,25 (λV = λH = 1); F = 0,04.
    // Lo = sun·NdotL·(difusa + π·D·V·F) = 0,2158 + π·0,0077708 = 0,2402134. Sem névoa na cena, a distância não muda a cor.
    let plane = rig.upload(plane(
        30.0,
        Material {
            albedo: GREY,
            roughness: 0.8,
            metalness: 0.0,
        },
    ));
    let scene = Scene {
        camera: camera_at([0.0, 0.0, 60.0], [0.0, 0.0, 0.0], 2.0 * (20.0_f32 / 60.0).atan()),
        sun: [0.0, 0.0, 1.0],
        sky: None,
        entities: vec![plane],
    };
    let hdr = rig.render(&scene);
    let centre = channel_at(&hdr, SIDE, SIDE / 2, SIDE / 2, 0);
    let spec = 0.240213_f32;
    let error = (centre - spec).abs() / spec;
    assert!(error <= 0.03, "centro {centre} vs previsto {spec}: erro {:.2} % > 3 %", error * 100.0);
}

#[test]
fn cor_nao_muda_com_a_distancia_quando_a_cena_nao_tem_nevoa() {
    let Some(mut rig) = Rig::new(SIDE, SIDE) else {
        eprintln!("sem adaptador wgpu: teste PBR pulado");
        return;
    };
    // Mesmo plano, mesma direção de vista e mesmo recorte de 20 m, a 20 m e a 75 m, com horizonte claro.
    let mut centro = |altura: f32| {
        let plane = rig.upload(plane(
            30.0,
            Material {
                albedo: GREY,
                roughness: 1.0,
                metalness: 0.0,
            },
        ));
        let hdr = rig.render(&Scene {
            camera: camera_at([0.0, 0.0, altura], [0.0, 0.0, 0.0], 2.0 * (20.0_f32 / altura).atan()),
            sun: [0.0, 0.0, 1.0],
            sky: Some(([0.20, 0.42, 0.80, 1.0], [0.62, 0.72, 0.85, 1.0])),
            entities: vec![plane],
        });
        [0, 1, 2].map(|canal| channel_at(&hdr, SIDE, SIDE / 2, SIDE / 2, canal))
    };
    let (perto, longe) = (centro(20.0), centro(75.0));
    for canal in 0..3 {
        let erro = (longe[canal] - perto[canal]).abs() / perto[canal];
        assert!(erro <= 0.01, "canal {canal}: perto {perto:?}, longe {longe:?}");
    }
}

#[test]
fn difusa_sem_brilho_residual_fica_dentro_de_mais_8_por_cento_da_f1() {
    let Some(mut rig) = Rig::new(SIDE, SIDE) else {
        eprintln!("sem adaptador wgpu: teste PBR pulado");
        return;
    };
    // Mesma geometria do teste anterior, com r = 1 (α = 1): D = 1/π, V = 0,25, F = 0,04.
    // Lambert da F1 = 0,2158; PBR = 0,2158 + π·(1/π)·0,25·0,04 = 0,2258.
    let plane = rig.upload(plane(
        30.0,
        Material {
            albedo: GREY,
            roughness: 1.0,
            metalness: 0.0,
        },
    ));
    let scene = Scene {
        camera: camera_at([0.0, 0.0, 60.0], [0.0, 0.0, 0.0], 2.0 * (20.0_f32 / 60.0).atan()),
        sun: [0.0, 0.0, 1.0],
        sky: None,
        entities: vec![plane],
    };
    let hdr = rig.render(&scene);
    let centre = channel_at(&hdr, SIDE, SIDE / 2, SIDE / 2, 0);
    let lambert_f1 = 0.2158_f32;
    let ratio = centre / lambert_f1;
    assert!((1.0..=1.08).contains(&ratio), "razão PBR/F1 {ratio} fora de [1,00; 1,08] (centro {centre})");
}

#[test]
fn esfera_metalica_tem_realce_no_vetor_h_e_reflexo_colorido() {
    let Some(mut rig) = Rig::new(SIDE, SIDE) else {
        eprintln!("sem adaptador wgpu: teste PBR pulado");
        return;
    };
    // Esfera de raio 1 m, #cc9933, metal 1, r = 0,3; sem céu (só o especular do sol aparece).
    let gold = rig.upload(sphere(
        [0.0, 0.0, 0.0],
        1.0,
        Material {
            albedo: GOLD,
            roughness: 0.3,
            metalness: 1.0,
        },
    ));
    let scene = Scene {
        camera: sphere_camera(),
        sun: SUN_SPHERE,
        sky: None,
        entities: vec![gold],
    };
    let hdr = rig.render(&scene);
    let (column, row, rgb) = brightest(&hdr, SIDE, SIDE);
    // Ponto da esfera com normal = H: P = C + R·H (R = 1 m, C = origem).
    let h = half_vector();
    let (px, py) = pixel_of_point(&sphere_camera(), SIDE, SIDE, h);
    let error = ((column as f32 + 0.5 - px).powi(2) + (row as f32 + 0.5 - py).powi(2)).sqrt();
    assert!(
        error <= 4.0,
        "realce em ({column}, {row}) fora do vetor H em ({px:.1}, {py:.1}): {error:.2} px > 4"
    );
    assert!(rgb[0] > rgb[1] && rgb[1] > rgb[2], "reflexo sem ordem R > G > B: {rgb:?}");
}

#[test]
fn realce_com_rugosidade_baixa_e_muito_mais_claro_que_com_rugosidade_alta() {
    let Some(mut rig) = Rig::new(SIDE, SIDE) else {
        eprintln!("sem adaptador wgpu: teste PBR pulado");
        return;
    };
    // Dielétrico #808080 (F0 = 0,04): pico de D com r = 0,1 (α = 0,01) é 1/(π·1e-4) ≈ 3183;
    // com r = 0,9 (α = 0,81) é 1/(π·0,6561) ≈ 0,485. A razão dos picos tem de passar de 5.
    let peak = |rig: &mut Rig, roughness: f32| {
        let sphere = rig.upload(sphere(
            [0.0, 0.0, 0.0],
            1.0,
            Material {
                albedo: GREY,
                roughness,
                metalness: 0.0,
            },
        ));
        let scene = Scene {
            camera: sphere_camera(),
            sun: SUN_SPHERE,
            sky: None,
            entities: vec![sphere],
        };
        let hdr = rig.render(&scene);
        let (_, _, rgb) = brightest(&hdr, SIDE, SIDE);
        rgb[0]
    };
    let sharp = peak(&mut rig, 0.1);
    let rough = peak(&mut rig, 0.9);
    assert!(rough > 0.0, "realce com r = 0,9 não aparece");
    assert!(sharp / rough > 5.0, "razão de picos {} ≤ 5 (r 0,1: {sharp}; r 0,9: {rough})", sharp / rough);
}

#[test]
fn dois_e_tres_frames_identicos_geram_os_mesmos_bytes() {
    let Some(mut rig) = Rig::new(SIDE, SIDE) else {
        eprintln!("sem adaptador wgpu: teste PBR pulado");
        return;
    };
    let build = |rig: &Rig| Scene {
        camera: sphere_camera(),
        sun: SUN_SPHERE,
        sky: Some(([0.20, 0.42, 0.80, 1.0], [0.62, 0.72, 0.85, 1.0])),
        entities: vec![
            rig.upload(sphere(
                [0.0, 0.0, 0.0],
                1.0,
                Material {
                    albedo: GOLD,
                    roughness: 0.3,
                    metalness: 1.0,
                },
            )),
            rig.upload(plane(
                30.0,
                Material {
                    albedo: GREY,
                    roughness: 0.8,
                    metalness: 0.0,
                },
            )),
        ],
    };
    let scene = build(&rig);
    let first = rig.render(&scene);
    let second = rig.render(&scene);
    let third = rig.render(&scene);
    assert_eq!(first, second, "frame 2 difere do frame 1");
    assert_eq!(first, third, "frame 3 difere do frame 1");
}

/// Grava a grade de esferas (rugosidade 0, 0,25, 0,5, 0,75, 1 em colunas; dielétrico e metal em
/// linhas) com o sol e a câmera fixos, se `HESTIA_F23_OUT` estiver definida. Sem a variável, passa.
#[test]
fn grade_de_esferas_para_inspecao() {
    let Some(dir) = std::env::var_os("HESTIA_F23_OUT").map(PathBuf::from) else {
        return;
    };
    const WIDTH: u32 = 1280;
    const HEIGHT: u32 = 720;
    let Some(mut rig) = Rig::new(WIDTH, HEIGHT) else {
        eprintln!("sem adaptador wgpu: grade pulada");
        return;
    };
    let roughness = [0.0, 0.25, 0.5, 0.75, 1.0];
    let mut entities = Vec::new();
    for (column, r) in roughness.iter().enumerate() {
        let x = -5.2 + 2.6 * column as f32;
        entities.push(rig.upload(sphere(
            [x, 0.0, 1.4],
            1.0,
            Material {
                albedo: GOLD,
                roughness: *r,
                metalness: 1.0,
            },
        )));
        entities.push(rig.upload(sphere(
            [x, 0.0, -1.4],
            1.0,
            Material {
                albedo: GREY,
                roughness: *r,
                metalness: 0.0,
            },
        )));
    }
    let scene = Scene {
        camera: camera_at([0.0, -16.0, 3.0], [0.0, 0.0, 0.0], 0.6),
        sun: normalize([-0.45, -0.35, 0.82]),
        sky: Some(([0.20, 0.42, 0.80, 1.0], [0.62, 0.72, 0.85, 1.0])),
        entities,
    };
    let hdr = rig.render(&scene);
    let mut rgba = Vec::with_capacity((WIDTH * HEIGHT * 4) as usize);
    for row in 0..HEIGHT {
        for column in 0..WIDTH {
            let rgb = rgb_at(&hdr, WIDTH, column, row);
            for value in rgb {
                let c = value.clamp(0.0, 1.0);
                let s = if c <= 0.003_130_8 { 12.92 * c } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 };
                rgba.push((s * 255.0 + 0.5) as u8);
            }
            rgba.push(255);
        }
    }
    std::fs::create_dir_all(&dir).expect("pasta de saída");
    let file = std::fs::File::create(dir.join("grade-esferas.png")).expect("arquivo PNG");
    let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), WIDTH, HEIGHT);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.write_header().expect("cabeçalho PNG").write_image_data(&rgba).expect("pixels PNG");
}
