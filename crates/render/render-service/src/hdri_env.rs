//! Cache em GPU e aplicação por quadro de mapas 360 equiretangulares HDR (.hdr / .exr).

use std::path::PathBuf;

use render_atmosphere::hdri::{HdriBaseAnalysis, HdriFrameLighting};
use render_atmosphere::hdri_gpu::{HdriGpu, HdriPipelines};
use render_core::settings::RenderSettings;
use render_raster::{GpuContext, HDR_FORMAT};

/// Estado por quadro de um HDRI ativo pronto para fundo, IBL, céu visto e alinhamento solar.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HdriFrameState {
    pub state_hash: u64,
    pub lighting: HdriFrameLighting,
    pub rotation_deg: f32,
    pub brightness: f32,
    pub bg_scale: f32,
    pub light_scale: f32,
    pub ibl_peak_clamp: f32,
    pub use_as_lighting: bool,
    pub sun_from_brightest: bool,
    /// `false` = fundo liso neutro (só ilumina e reflete); ver `encode_background`.
    pub show_background: bool,
}

/// Cor do fundo liso quando o mapa 360 não aparece (cinza médio linear, 0.3.0).
const FUNDO_LISO_NEUTRO: wgpu::Color = wgpu::Color { r: 0.18, g: 0.18, b: 0.18, a: 1.0 };

#[allow(dead_code)]
struct CachedHdri {
    path: PathBuf,
    len: u64,
    modified_ns: u128,
    file_hash: u64,
    base: HdriBaseAnalysis,
    gpu: HdriGpu,
}

/// Gerencia decodificação, cache em disco/GPU e passes do HDRI selecionado no projeto.
pub struct HdriRuntime {
    pipelines: HdriPipelines,
    cached: Option<CachedHdri>,
    failed_file: Option<String>,
}

fn fnv1a_bytes(mut hash: u64, bytes: &[u8]) -> u64 {
    for &b in bytes {
        hash = (hash ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

impl HdriRuntime {
    #[must_use]
    pub fn new(gpu: &GpuContext) -> Self {
        Self {
            pipelines: HdriPipelines::new(&gpu.device, HDR_FORMAT, gpu.pipeline_cache()),
            cached: None,
            failed_file: None,
        }
    }

    #[must_use]
    pub fn gpu_bytes(&self) -> u64 {
        self.cached.as_ref().map_or(0, |c| c.gpu.bytes())
    }

    /// Limpa o registro de arquivo ausente/inválido ao trocar as raízes de textura.
    pub fn invalidate_failed(&mut self) {
        self.failed_file = None;
    }

    #[cfg(feature = "native")]
    pub fn sync(
        &mut self,
        gpu: &GpuContext,
        roots: &[PathBuf],
        settings: &RenderSettings,
    ) -> Option<HdriFrameState> {
        let sb = &settings.atmosphere.sky.skybox;
        let Some(file) = sb.file.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
            self.failed_file = None;
            return None;
        };
        if self.failed_file.as_deref() == Some(file) {
            return None;
        }
        let Ok(real) = crate::textures::resolve_texture_path(roots, file) else {
            self.failed_file = Some(file.to_owned());
            return None;
        };
        let Ok(meta) = std::fs::metadata(&real) else {
            self.failed_file = Some(file.to_owned());
            return None;
        };
        let len = meta.len();
        let modified_ns = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_nanos());

        let hit = self.cached.as_ref().is_some_and(|c| c.path == real && c.len == len && c.modified_ns == modified_ns);
        if !hit {
            let Ok(bytes) = std::fs::read(&real) else {
                self.failed_file = Some(file.to_owned());
                return None;
            };
            let Ok(img) = render_atmosphere::hdri::decode_hdri_bytes(file, &bytes) else {
                self.failed_file = Some(file.to_owned());
                return None;
            };
            let base = render_atmosphere::hdri::analyze_hdri(&img);
            let gpu_res = HdriGpu::upload(&gpu.device, &gpu.queue, &self.pipelines, &img);
            let mut h = 0xcbf2_9ce4_8422_2325_u64;
            h = fnv1a_bytes(h, real.to_string_lossy().as_bytes());
            h = fnv1a_bytes(h, &len.to_le_bytes());
            h = fnv1a_bytes(h, &modified_ns.to_le_bytes());
            self.cached = Some(CachedHdri {
                path: real,
                len,
                modified_ns,
                file_hash: h,
                base,
                gpu: gpu_res,
            });
        }
        self.failed_file = None;
        let cached = self.cached.as_ref()?;
        let rot = sb.rotation as f32;
        let bright = sb.brightness as f32;
        let use_as_lighting = sb.use_as_lighting_enabled();
        let sun_from_brightest = sb.sun_from_brightest;
        let show_background = sb.show_background_enabled();
        let sky_i = settings.sky_intensity();
        let sun_i = settings.sun_intensity();
        let lighting = cached.base.for_frame(rot, bright, sky_i, sun_i);

        let mut sh = cached.file_hash;
        for v in [
            rot.to_bits(),
            bright.to_bits(),
            sky_i.to_bits(),
            sun_i.to_bits(),
            u32::from(use_as_lighting),
            u32::from(sun_from_brightest),
            u32::from(show_background),
        ] {
            sh = fnv1a_bytes(sh, &v.to_le_bytes());
        }
        if sh == 0 {
            sh = 1;
        }
        let ibl_peak_clamp = if use_as_lighting && sun_from_brightest {
            lighting.ibl_peak_clamp_working
        } else {
            0.0
        };
        Some(HdriFrameState {
            state_hash: sh,
            lighting,
            rotation_deg: rot,
            brightness: bright,
            bg_scale: lighting.working_scale,
            light_scale: lighting.working_scale,
            ibl_peak_clamp,
            use_as_lighting,
            sun_from_brightest,
            show_background,
        })
    }

    #[cfg(not(feature = "native"))]
    pub fn sync(
        &mut self,
        _gpu: &GpuContext,
        _roots: &[PathBuf],
        _settings: &RenderSettings,
    ) -> Option<HdriFrameState> {
        None
    }

    #[allow(clippy::too_many_arguments)]
    pub fn encode_background(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
        width: u32,
        height: u32,
        inv_view_proj: [[f32; 4]; 4],
        camera_pos: [f32; 3],
        state: &HdriFrameState,
    ) {
        if !state.show_background {
            // Fundo oculto (0.3.0): o passe do mapa não desenha; o alvo fica liso neutro.
            // A iluminação e as reflexões do mapa continuam como antes (outros caminhos, não tocados).
            let pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("hdri-fundo-oculto"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(FUNDO_LISO_NEUTRO),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            drop(pass);
            return;
        }
        if let Some(c) = self.cached.as_ref() {
            c.gpu.encode_background(
                queue,
                encoder,
                &self.pipelines,
                target,
                width,
                height,
                inv_view_proj,
                camera_pos,
                state.rotation_deg,
                state.bg_scale,
            );
        }
    }

    pub fn encode_ibl_capture(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
        state: &HdriFrameState,
    ) {
        if let Some(c) = self.cached.as_ref() {
            c.gpu.encode_ibl_capture(
                queue,
                encoder,
                &self.pipelines,
                target,
                state.rotation_deg,
                state.light_scale,
                state.ibl_peak_clamp,
            );
        }
    }

    pub fn encode_sky_seen(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
        size: u32,
        state: &HdriFrameState,
    ) {
        if let Some(c) = self.cached.as_ref() {
            c.gpu.encode_sky_seen(
                queue,
                encoder,
                &self.pipelines,
                target,
                size,
                state.rotation_deg,
                state.light_scale,
            );
        }
    }
}
