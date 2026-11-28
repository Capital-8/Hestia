//! F2.1: o GBuffer v2 escreve normal flutuante, material, normal geométrica octaédrica e
//! velocidade. Pula sem adaptador (`GpuError::NoAdapter`), como `material_cache.rs`.
//!
//! Convenção da velocidade: `v = uv_atual − uv_anterior` (y invertido). Câmera andando para +X ⇒
//! a cena anda para −X na tela ⇒ `velocity.x < 0`.

use render_core::{Camera, Mat4, Vec3};
use render_raster::octahedral::oct_decode;
use render_raster::readback::{f16_to_f32, read_texture};
use render_raster::{FrameTargets, FrameUniforms, GpuContext, GpuError, MaterialEntry, MaterialGpu, RasterPipelines, Vertex};
use wgpu::util::DeviceExt;

const SIDE: u32 = 64;

fn uniform_matrix(matrix: &Mat4) -> [[f32; 4]; 4] {
    let m = &matrix.0;
    [
        [m[0], m[1], m[2], m[3]],
        [m[4], m[5], m[6], m[7]],
        [m[8], m[9], m[10], m[11]],
        [m[12], m[13], m[14], m[15]],
    ]
}

fn quad() -> (Vec<Vertex>, Vec<u32>) {
    let corners = [[-5.0, -5.0], [5.0, -5.0], [5.0, 5.0], [-5.0, 5.0]];
    let vertices = corners
        .iter()
        .map(|c| Vertex {
            position: [c[0], c[1], 0.0],
            normal: [0.0, 0.0, 1.0],
            uv: [0.0, 0.0],
        })
        .collect();
    (vertices, vec![0, 1, 2, 0, 2, 3])
}

struct Rig {
    gpu: GpuContext,
    targets: FrameTargets,
    pipelines: RasterPipelines,
    uniform: wgpu::Buffer,
    frame_bind: wgpu::BindGroup,
    vertex_buffer: wgpu::Buffer,
    index_buffer: wgpu::Buffer,
    materials: Vec<MaterialEntry>,
}

impl Rig {
    fn new() -> Option<Self> {
        let mut gpu = match GpuContext::new_blocking() {
            Ok(gpu) => gpu,
            Err(GpuError::NoAdapter) => return None,
            Err(error) => panic!("device wgpu indisponível: {error}"),
        };
        let limits = gpu.device.limits();
        assert!(limits.max_color_attachment_bytes_per_sample >= 28, "precisa de ≥ 28 B de cor por amostra");
        assert!(limits.max_color_attachments >= 6, "precisa de ≥ 6 color attachments");
        let targets = FrameTargets::new(&mut gpu, SIDE, SIDE);
        let pipelines = RasterPipelines::new(&gpu.device);
        let uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("teste.uniform"),
            size: std::mem::size_of::<FrameUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame_bind = pipelines.frame_bind_group(&gpu.device, &uniform);
        // albedo #808080 em linear (EOTF exata) ≈ 0,2158; gloss 0,2 ⇒ roughness 0,8; metalness 0,25.
        let (vertices, indices) = quad();
        // Material do quad na tabela (índice 1; 0 é o neutro): albedo #808080, roughness 0,8, metalness 0,25.
        // W20d: o canal G do material passou a ser o emissivo R (0 sem fator) e o specular de 0,5 é fixo no shader.
        let mut quad_gpu = MaterialGpu::neutral();
        quad_gpu.color = [0.2158, 0.2158, 0.2158, 1.0];
        quad_gpu.params = [0.8, 0.25, 0.5, 1.0];
        // W21/W24: clearcoat = 1, rugosidade 0,005, subsurface 0,5 ⇒ bytes 255, 18 e 128 no `gbuffer.ext`.
        quad_gpu.ext = [1.0, 0.005, 0.5, 0.5];
        let materials = vec![MaterialEntry::plain(MaterialGpu::neutral(), false), MaterialEntry::plain(quad_gpu, false)];
        let vertex_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("teste.vertices"),
            contents: bytemuck::cast_slice(&vertices),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let index_buffer = gpu.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("teste.indices"),
            contents: bytemuck::cast_slice(&indices),
            usage: wgpu::BufferUsages::INDEX,
        });
        Some(Self {
            gpu,
            targets,
            pipelines,
            uniform,
            frame_bind,
            vertex_buffer,
            index_buffer,
            materials,
        })
    }

    fn render(&self, camera: &Camera, prev_view_proj: &Mat4) -> Mat4 {
        let view_proj = camera
            .projection_matrix(1.0, true)
            .expect("projeção")
            .mul_mat4(&camera.view_matrix().expect("view"));
        let inverse = view_proj.inverse().expect("inversa");
        let uniforms = FrameUniforms {
            view_proj: uniform_matrix(&view_proj),
            inv_view_proj: uniform_matrix(&inverse),
            camera_pos: [camera.position.x, camera.position.y, camera.position.z, 1.0],
            sun_dir: [0.0, 0.0, 1.0, 0.0],
            sun_color: [1.0; 4],
            sky_zenith: [0.2, 0.4, 0.8, 1.0],
            sky_horizon: [0.7, 0.8, 0.9, 1.0],
            depth_ab: [0.0; 4],
            lighting: [0.0, 1.0, 0.0, 0.0],
            screen: [SIDE as f32, SIDE as f32, 1.0 / SIDE as f32, 1.0 / SIDE as f32],
            prev_view_proj: uniform_matrix(prev_view_proj),
            jitter: [0.0; 4],
        };
        self.gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniforms));
        let attachment = |view| wgpu::RenderPassColorAttachment {
            view,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations {
                load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                store: wgpu::StoreOp::Store,
            },
        };
        let t = &self.targets;
        let mut encoder = self.gpu.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("teste") });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("gbuffer-teste"),
                color_attachments: &[
                    Some(attachment(&t.gbuffer_albedo.view)),
                    Some(attachment(&t.gbuffer_normal_rough.view)),
                    Some(attachment(&t.gbuffer_material.view)),
                    Some(attachment(&t.gbuffer_geom_normal.view)),
                    Some(attachment(&t.gbuffer_velocity.view)),
                    Some(attachment(&t.gbuffer_ext.view)),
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
            pass.set_pipeline(&self.pipelines.gbuffer);
            pass.set_bind_group(0, &self.frame_bind, &[]);
            let set = self.pipelines.material_set(&self.gpu, &self.materials);
            pass.set_bind_group(1, &set.binds[1], &[]);
            pass.set_vertex_buffer(0, self.vertex_buffer.slice(..));
            pass.set_index_buffer(self.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
            // Índice do material do quad (1) no `first_instance`.
            pass.draw_indexed(0..6, 0, 1..2);
        }
        self.gpu.queue.submit(Some(encoder.finish()));
        view_proj
    }

    /// Texel central de um alvo como `f32`s (`Rgba16Float`/`Rg16Float`: binary16; `Rgba8Unorm`: /255).
    fn center(&self, target: &render_raster::ColorTarget, channels: usize) -> Vec<f32> {
        let bytes = read_texture(&self.gpu, &target.texture, SIDE, SIDE).expect("readback");
        let texel = target.format.block_copy_size(None).unwrap() as usize;
        let offset = ((SIDE / 2) * SIDE + SIDE / 2) as usize * texel;
        let raw = &bytes[offset..offset + texel];
        match target.format {
            wgpu::TextureFormat::Rgba8Unorm | wgpu::TextureFormat::Rgba8UnormSrgb => raw.iter().take(channels).map(|b| f32::from(*b) / 255.0).collect(),
            _ => (0..channels).map(|i| f16_to_f32(u16::from_le_bytes([raw[i * 2], raw[i * 2 + 1]]))).collect(),
        }
    }
}

fn camera_at(x: f32) -> Camera {
    Camera::look_at(Vec3::new(x, 0.0, 5.0), Vec3::new(x, 0.0, 0.0), Vec3::new(0.0, 1.0, 0.0))
}

#[test]
fn gbuffer_v2_escreve_normal_material_geometrica_e_velocidade() {
    let Some(rig) = Rig::new() else { return };
    let camera = camera_at(0.0);
    let view_proj = rig.render(&camera, &Mat4::default());
    // Câmera parada: `prev_view_proj` = atual.
    rig.render(&camera, &view_proj);

    let normal_rough = rig.center(&rig.targets.gbuffer_normal_rough, 4);
    assert!(normal_rough[0].abs() < 2e-3 && normal_rough[1].abs() < 2e-3, "normal xy = {normal_rough:?}");
    assert!((normal_rough[2] - 1.0).abs() < 2e-3, "normal z = {normal_rough:?}");
    assert!((normal_rough[3] - 0.8).abs() < 2e-3, "roughness = {normal_rough:?}");

    let material = rig.center(&rig.targets.gbuffer_material, 4);
    assert!((material[0] - 0.25).abs() <= 1.0 / 255.0, "metalness = {material:?}");
    // Sem emissivo e com specular 0,5, os canais g/b/a ficam em zero (o specular é reconstruído no `screen.wgsl`).
    assert!(material[1] == 0.0 && material[2] == 0.0 && material[3] == 0.0, "emissivo = {material:?}");

    // W24: `gbuffer.ext` = (clearcoat, √coatRoughness, subsurface, 0) em bytes 255, 18, 128, 0.
    let ext = rig.center(&rig.targets.gbuffer_ext, 4);
    assert!((ext[0] - 1.0).abs() < 1e-6, "clearcoat = {ext:?}");
    assert!((ext[1] - 18.0 / 255.0).abs() < 1e-6, "√clearcoatRoughness = {ext:?}");
    assert!((ext[2] - 128.0 / 255.0).abs() < 1e-6, "subsurface = {ext:?}");
    assert_eq!(ext[3], 0.0, "canal a reservado = {ext:?}");

    let geom = rig.center(&rig.targets.gbuffer_geom_normal, 2);
    let n = oct_decode([geom[0], geom[1]]);
    assert!(n[0].abs() < 2e-3 && n[1].abs() < 2e-3 && (n[2] - 1.0).abs() < 2e-3, "geomNormal = {n:?}");

    let velocity = rig.center(&rig.targets.gbuffer_velocity, 2);
    assert!(velocity[0].abs() < 1e-4 && velocity[1].abs() < 1e-4, "velocidade parada = {velocity:?}");

    // Câmera anda +0,5 m em X; `prev_view_proj` é o do frame anterior.
    rig.render(&camera_at(0.5), &view_proj);
    let moved = rig.center(&rig.targets.gbuffer_velocity, 2);
    assert!(moved[0] < -1e-3, "câmera para +X ⇒ velocity.x < 0, obtido {moved:?}");
    assert!(moved[1].abs() < 1e-4, "sem movimento em y, obtido {moved:?}");
}
