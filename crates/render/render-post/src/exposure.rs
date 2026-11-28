//! Passe de auto-exposição (`exposure` do frame graph, F2.6b).
//!
//! Mede o HDR do frame (`hdr`, `Rgba16Float`) em dois passes compute no mesmo encoder do frame:
//! histograma de 64 bins em log2(L) e solução do multiplicador (percentis, EV-alvo, adaptação).
//! O multiplicador vai para o uniform do tonemap por cópia de buffer, sem CPU no caminho do frame.
//! Espelho e oráculo em CPU: [`crate::exposure_cpu`].

use bytemuck::{Pod, Zeroable};
use render_core::settings::RenderSettings;
use render_raster::FrameTargets;

use crate::exposure_cpu::{retention, ExposureSolve};
use crate::params::{
    EXPOSURE_ASYMMETRY, EXPOSURE_CALIBRATION, EXPOSURE_CENTER_SIGMA, EXPOSURE_CENTER_WEIGHT_SCALE, EXPOSURE_EV_LIMIT, EXPOSURE_KEY_OFFSET_STOPS,
    EXPOSURE_PCT_HIGH, EXPOSURE_PCT_LOW, HIST_LOG2_OFFSET, HIST_LOG2_SCALE,
};

pub const EXPOSURE_SHADER: &str = include_str!("shaders/exposure.wgsl");

/// Grupos de 16×16 pixels no histograma (`@workgroup_size` do WGSL).
const TILE: u32 = 16;
/// Entradas do histograma no buffer: 64 bins + mínimo + máximo de chave + total bruto.
const HIST_SLOTS: u64 = 67;

/// Uniform do passe (64 bytes, `std140`-compatível). Os números vêm de `params.rs`.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct ExposureParams {
    /// Alvo de luminância (`atmosphere.exposure.target`, 0,18 por padrão).
    pub target_lum: f32,
    /// Compensação manual em EV (`atmosphere.exposure.ev`); positivo escurece, como o manual.
    pub ev: f32,
    /// Retenção por frame `exp(−taxa·dt)`.
    pub retention: f32,
    /// Expoente da assimetria ao clarear (`EXPOSURE_ASYMMETRY`).
    pub asymmetry: f32,
    /// Limite de EV-alvo, em módulo (`EXPOSURE_EV_LIMIT` ou o teto do modo interior).
    pub ev_limit: f32,
    pub log2_scale: f32,
    pub log2_offset: f32,
    /// 1 = still: mede só este frame (sem histórico) e não grava o estado da prévia.
    pub fresh: u32,
    pub pct_low: f32,
    pub pct_high: f32,
    /// Calibração `1,2` de `1/(1,2·2^EV)`.
    pub calibration: f32,
    /// Desvio de calibração do alvo, em stops (`EXPOSURE_KEY_OFFSET_STOPS`).
    pub key_offset: f32,
    /// Viés do modo interior em EV (`EXPOSURE_INTERIOR_BIAS_EV`; 0 nos demais modos).
    pub bias: f32,
    /// Sigma da gaussiana central (`EXPOSURE_CENTER_SIGMA`).
    pub center_sigma: f32,
    /// Escala inteira do peso central (`EXPOSURE_CENTER_WEIGHT_SCALE`).
    pub center_weight_scale: f32,
    /// Teto de clareamento do EV **aplicado** (stops) no interior de dia (ficha W66). `0` desliga.
    pub ev_cap: f32,
}

impl ExposureParams {
    /// Parâmetros do frame a partir do settings. `dt_s` é o passo de adaptação; `fresh` = still.
    #[must_use]
    pub fn from_settings(settings: &RenderSettings, dt_s: f32, fresh: bool) -> Self {
        let exposure = &settings.atmosphere.exposure;
        let mode = exposure.effective_mode();
        Self {
            target_lum: exposure.target as f32,
            ev: exposure.ev as f32,
            retention: retention(exposure.adaptation_speed as f32, dt_s),
            asymmetry: EXPOSURE_ASYMMETRY,
            ev_limit: EXPOSURE_EV_LIMIT,
            log2_scale: HIST_LOG2_SCALE,
            log2_offset: HIST_LOG2_OFFSET,
            fresh: u32::from(fresh),
            pct_low: EXPOSURE_PCT_LOW,
            pct_high: EXPOSURE_PCT_HIGH,
            calibration: EXPOSURE_CALIBRATION,
            key_offset: EXPOSURE_KEY_OFFSET_STOPS,
            bias: crate::exposure_cpu::mode_bias_ev(mode),
            center_sigma: EXPOSURE_CENTER_SIGMA,
            center_weight_scale: EXPOSURE_CENTER_WEIGHT_SCALE,
            // O frame graph liga o teto só no interior de dia (W66); 0 = sem teto.
            ev_cap: 0.0,
        }
    }
}

/// Resultado lido de volta (só em still, e nos testes): o que o frame aplicou.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ExposureReadback {
    pub solve: ExposureSolve,
    /// Pixels válidos do histograma.
    pub count: u32,
}

/// Pipelines e buffers do passe de exposição.
pub struct ExposurePass {
    hist_pipeline: wgpu::ComputePipeline,
    solve_pipeline: wgpu::ComputePipeline,
    texture_layout: wgpu::BindGroupLayout,
    params: wgpu::Buffer,
    hist: wgpu::Buffer,
    result: wgpu::Buffer,
    readback: wgpu::Buffer,
    group0: wgpu::BindGroup,
}

impl ExposurePass {
    #[must_use]
    pub fn new(device: &wgpu::Device) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.exposure"),
            source: wgpu::ShaderSource::Wgsl(EXPOSURE_SHADER.into()),
        });
        let storage = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::COMPUTE,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Storage { read_only: false },
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        };
        let group0_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.exposure.buffers"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<ExposureParams>() as u64),
                    },
                    count: None,
                },
                storage(1),
                storage(2),
                storage(3),
            ],
        });
        let texture_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.exposure.hdr"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: false },
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            }],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.exposure.layout"),
            bind_group_layouts: &[Some(&group0_layout), Some(&texture_layout)],
            immediate_size: 0,
        });
        let pipeline = |entry: &str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: Some(&layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let hist_pipeline = pipeline("hist_main");
        let solve_pipeline = pipeline("solve_main");

        let params = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.exposure.params"),
            size: std::mem::size_of::<ExposureParams>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let hist = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.exposure.hist"),
            size: HIST_SLOTS * 4,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let state = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.exposure.state"),
            size: 8,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let result = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.exposure.result"),
            size: 16,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.exposure.readback"),
            size: 16,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let group0 = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.exposure.buffers.bind"),
            layout: &group0_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: params.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: hist.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: state.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: result.as_entire_binding(),
                },
            ],
        });
        Self {
            hist_pipeline,
            solve_pipeline,
            texture_layout,
            params,
            hist,
            result,
            readback,
            group0,
        }
    }

    /// Escreve os parâmetros do frame (antes do submit, como o uniform do tonemap).
    pub fn update(&self, queue: &wgpu::Queue, params: ExposureParams) {
        queue.write_buffer(&self.params, 0, bytemuck::bytes_of(&params));
    }

    /// Bind group que lê o HDR do frame (`@group(1)`).
    #[must_use]
    pub fn texture_bind_group(&self, device: &wgpu::Device, targets: &FrameTargets) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.exposure.hdr.bind"),
            layout: &self.texture_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(&targets.hdr.view),
            }],
        })
    }

    /// Buffer com o multiplicador aplicado (bytes 0..4); o tonemap copia daqui no mesmo encoder.
    #[must_use]
    pub fn result_buffer(&self) -> &wgpu::Buffer {
        &self.result
    }

    /// Encoda limpeza do histograma, passo de histograma, solução e cópia para leitura.
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, texture: &wgpu::BindGroup, width: u32, height: u32) {
        encoder.clear_buffer(&self.hist, 0, None);
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("exposure.hist"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.hist_pipeline);
            pass.set_bind_group(0, &self.group0, &[]);
            pass.set_bind_group(1, texture, &[]);
            pass.dispatch_workgroups(width.div_ceil(TILE), height.div_ceil(TILE), 1);
        }
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("exposure.solve"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.solve_pipeline);
            pass.set_bind_group(0, &self.group0, &[]);
            pass.set_bind_group(1, texture, &[]);
            pass.dispatch_workgroups(1, 1, 1);
        }
        encoder.copy_buffer_to_buffer(&self.result, 0, &self.readback, 0, 16);
    }

    /// Lê o que o último frame aplicou (sincrono; só para still e testes). Chamar depois do submit.
    pub fn read(&self, device: &wgpu::Device) -> Result<ExposureReadback, String> {
        let slice = self.readback.slice(..);
        let (sender, receiver) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            let _ = sender.send(result);
        });
        device.poll(wgpu::PollType::wait_indefinitely()).map_err(|error| error.to_string())?;
        receiver.recv().map_err(|error| error.to_string())?.map_err(|error| error.to_string())?;
        let data = slice.get_mapped_range().map_err(|error| error.to_string())?;
        let words: [f32; 4] = bytemuck::pod_read_unaligned(&data[..16]);
        drop(data);
        self.readback.unmap();
        Ok(ExposureReadback {
            solve: ExposureSolve {
                multiplier: words[0],
                ev: words[1],
                log2_mean: if words[3] > 0.0 { Some(words[2]) } else { None },
            },
            count: words[3] as u32,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::{EXPOSURE_INTERIOR_BIAS_EV, EXPOSURE_INTERIOR_EV_LIMIT};

    #[test]
    fn uniforme_tem_64_bytes_como_o_shader() {
        // ficha W52: 16 campos f32/u32 = 64 B (múltiplo de 16 do uniform WGSL).
        assert_eq!(std::mem::size_of::<ExposureParams>(), 64);
    }

    #[test]
    fn shader_da_exposicao_parseia_e_valida_na_cpu() {
        let module = wgpu::naga::front::wgsl::parse_str(EXPOSURE_SHADER).expect("parse WGSL da exposição");
        wgpu::naga::valid::Validator::new(wgpu::naga::valid::ValidationFlags::all(), wgpu::naga::valid::Capabilities::empty())
            .validate(&module)
            .expect("validação naga da exposição");
    }

    #[test]
    fn settings_interior_ligam_o_vies_e_o_teto_menor() {
        let mut settings = RenderSettings::default();
        settings.atmosphere.exposure.mode = Some(render_core::settings::ExposureMode::Interior);
        let params = ExposureParams::from_settings(&settings, 1.0 / 60.0, false);
        assert_eq!(params.bias, EXPOSURE_INTERIOR_BIAS_EV);
        assert_eq!(params.ev_limit, EXPOSURE_EV_LIMIT, "o frame graph aplica o teto do modo");
        assert_eq!(
            crate::exposure_cpu::mode_ev_limit(settings.atmosphere.exposure.effective_mode(), 5.0),
            EXPOSURE_INTERIOR_EV_LIMIT
        );
    }
}
