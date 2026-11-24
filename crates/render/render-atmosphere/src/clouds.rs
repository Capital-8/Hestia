//! Nuvens volumétricas independentes do frame graph (W14b).
//!
//! Módulo isolado: densidade por ruído procedural com perfil vertical por tipo (§4.1–§4.2),
//! marcha com iluminação do sol/ambiente (§4.3), cirros em duas camadas (§4.4) e a sombra de nuvem
//! no chão (§2.6) como escalar. A referência é [`crate::clouds_cpu`] (mesma matemática, testada com
//! literais); aqui ficam as constantes do WGSL, o uniforme e o passe de compute. Nada aqui conhece
//! o grafo, `render-service`, `render-raster` ou `render-post`: o coordenador liga depois.
//!
//! Saídas (texturas próprias, `Rgba32Float`): `radiance` (RGB em cd/m² linear, alfa 1),
//! `transmittance` (o escalar repetido nos três canais) e `shadow` 1×1 (escalar da sombra no ponto
//! `shadow_point`). Quem liga compõe `céu · transmitância + radiância`.
//!
//! Desvios declarados nesta frente: laje **horizontal local** (mundo Z-up) em vez da casca esférica
//! do Enscape; `weather`/`cirrus`/`cloudShape` são ruído fBm **procedural com semente fixa** (§8.1);
//! `contrails` (§4.5) fica só como parâmetro desligado (a frente não desenha trilhas).

use bytemuck::{Pod, Zeroable};

use crate::clouds_cpu::{CloudLighting, CloudsParams};

/// Shader das nuvens (pontos de entrada `cs_clouds` e `cs_cloud_shadow`).
pub const CLOUDS_WGSL: &str = include_str!("shaders/clouds.wgsl");

// ---------------------------------------------------------------------------------------------
// Densidade e perfil vertical — SPEC-ATMOSFERA-V2 §4.1/§4.2
// ---------------------------------------------------------------------------------------------

// spec: SPEC-ATMOSFERA-V2 §4.1 — densidade base da nuvem (m⁻¹).
pub const CLOUD_DENSITY_BASE: f32 = 0.12;
// spec: SPEC-ATMOSFERA-V2 §4.1 — escala do weather: 0,7·xz/10 000 m (1 texel ≈ 27,9 m).
pub const CLOUD_WEATHER_SCALE: f32 = 0.000_07;
// spec: SPEC-ATMOSFERA-V2 §4.1 — domínio do ruído 3D: mundo/(1,5·thickness).
pub const CLOUD_NOISE_DOMAIN: f32 = 1.5;
// spec: SPEC-ATMOSFERA-V2 §4.1 — limiar do ruído na razão de cobertura (0,6).
pub const CLOUD_COVERAGE_NOISE: f32 = 0.6;
// spec: SPEC-ATMOSFERA-V2 §4.1 — cobertura mínima para amostrar (0,01).
pub const CLOUD_COVERAGE_MIN: f32 = 0.01;
// spec: SPEC-ATMOSFERA-V2 §4.1 — fator 5 do remap da cobertura.
pub const CLOUD_COVERAGE_GAIN: f32 = 5.0;
// spec: SPEC-ATMOSFERA-V2 §4.1 — denominador 1,000001 do remap da cobertura.
pub const CLOUD_COVERAGE_EPSILON: f32 = 1.000_001;

// ---------------------------------------------------------------------------------------------
// Iluminação — SPEC-ATMOSFERA-V2 §2.5/§4.3
// ---------------------------------------------------------------------------------------------

// spec: SPEC-ATMOSFERA-V2 §2.5 — atenuação da luz do sol pela nuvem: exp(−τ·(0,8; 0,1; 0,002)).
pub const CLOUD_SUN_ATTENUATION: [f32; 3] = [0.8, 0.1, 0.002];
// spec: SPEC-ATMOSFERA-V2 §2.5 — ganho cromático da atenuação: (2; 0,8; 0,4).
pub const CLOUD_SUN_GAIN: [f32; 3] = [2.0, 0.8, 0.4];
// spec: SPEC-ATMOSFERA-V2 §2.5 — powder: exp(−80·dC).
pub const CLOUD_POWDER_DENSITY: f32 = 80.0;
// spec: SPEC-ATMOSFERA-V2 §2.5 — powder: peso τ·0,2.
pub const CLOUD_POWDER_TAU: f32 = 0.2;
// spec: SPEC-ATMOSFERA-V2 §2.2 — fase HG dual-lobe com g = −0,2 (lobe traseiro).
pub const CLOUD_PHASE_G_BACK: f32 = -0.2;
// spec: SPEC-ATMOSFERA-V2 §2.2 — fase HG dual-lobe com g = 0,8 (lobe frontal).
pub const CLOUD_PHASE_G_FORWARD: f32 = 0.8;
// spec: SPEC-ATMOSFERA-V2 §2.2 — peso 0,7 do lobe frontal.
pub const CLOUD_PHASE_WEIGHT: f32 = 0.7;
// spec: SPEC-ATMOSFERA-V2 §2.2 — μ escalado por canal antes da fase (1; 0,9; 0,81) — fase cromática.
pub const CLOUD_PHASE_CHANNEL: [f32; 3] = [1.0, 0.9, 0.81];
// spec: SPEC-ATMOSFERA-V2 §2.5 — ambiente = 0,2·LUT_irr.
pub const CLOUD_AMBIENT: f32 = 0.2;
// spec: SPEC-ATMOSFERA-V2 §2.5 — perfil do ambiente: 0,8 + 1,5·max(0, h−0,1).
pub const CLOUD_AMBIENT_BASE: f32 = 0.8;
pub const CLOUD_AMBIENT_GAIN: f32 = 1.5;
pub const CLOUD_AMBIENT_BIAS: f32 = 0.1;
// spec: SPEC-ATMOSFERA-V2 §2.5 — múltiplo espalhamento: 15e−8 · tinta.
pub const CLOUD_MULTIPLE: f32 = 15e-8;
// spec: SPEC-ATMOSFERA-V2 §2.5 — tinta do múltiplo espalhamento (0,3; 0,375; 0,45).
pub const CLOUD_MULTIPLE_TINT: [f32; 3] = [0.3, 0.375, 0.45];
// spec: SPEC-ATMOSFERA-V2 §2.5 — passo da marcha de luz (30 m).
pub const CLOUD_LIGHT_STEP_M: f32 = 30.0;
// spec: SPEC-ATMOSFERA-V2 §2.5 — passos da marcha de luz no preset `high` (12).
pub const CLOUD_LIGHT_STEPS: u32 = 12;
// spec: SPEC-ATMOSFERA-V2 §8.4 — passos da marcha de nuvem no preset `high` (96).
pub const CLOUD_MARCH_STEPS: u32 = 96;
// spec: SPEC-ATMOSFERA-V2 §2.5 — early out da transmitância (0,001).
pub const CLOUD_TRANSMITTANCE_EARLY: f32 = 0.001;

// ---------------------------------------------------------------------------------------------
// Sombra de nuvem — SPEC-ATMOSFERA-V2 §2.6
// ---------------------------------------------------------------------------------------------

// spec: SPEC-ATMOSFERA-V2 §2.6 — passos da integração da sombra de nuvem (100).
pub const CLOUD_SHADOW_STEPS: u32 = 100;
// spec: SPEC-ATMOSFERA-V2 §2.6/§7.2 — força da sombra (`cloud_shadow_strength`, default 1).
pub const CLOUD_SHADOW_STRENGTH: f32 = 1.0;

// ---------------------------------------------------------------------------------------------
// Cirros — SPEC-ATMOSFERA-V2 §4.4
// ---------------------------------------------------------------------------------------------

// spec: SPEC-ATMOSFERA-V2 §4.4 — ganho da camada baixa (1,2) e da alta (0,6).
pub const CIRRUS_GAIN_LOW: f32 = 1.2;
pub const CIRRUS_GAIN_HIGH: f32 = 0.6;
// spec: SPEC-ATMOSFERA-V2 §4.4 — limiares de cobertura das duas camadas (0,6 e 0,7).
pub const CIRRUS_THRESHOLD_LOW: f32 = 0.6;
pub const CIRRUS_THRESHOLD_HIGH: f32 = 0.7;
// spec: SPEC-ATMOSFERA-V2 §4.4 — τ fixo da iluminação dos cirros (0,002).
pub const CIRRUS_LIGHT_TAU: f32 = 0.002;
// spec: SPEC-ATMOSFERA-V2 §4.4 — extinção por densidade: 0,002·1e3 = 2,0.
pub const CIRRUS_EXTINCTION: f32 = 2.0;
// spec: SPEC-ATMOSFERA-V2 §4.4 — 0,8·dir/(|dir.z| + 0,02) e 3e−4 do offset.
pub const CIRRUS_UV_SCALE: f32 = 0.8;
pub const CIRRUS_HORIZON_EPS: f32 = 0.02;
pub const CIRRUS_OFFSET_SCALE: f32 = 0.000_3;
// spec: SPEC-ATMOSFERA-V2 §4.4 — ruído das camadas: 0,03/0,02 · (uv + 0,03/0,005 · offset).
pub const CIRRUS_NOISE_LOW: f32 = 0.03;
pub const CIRRUS_NOISE_HIGH: f32 = 0.02;
pub const CIRRUS_NOISE_OFFSET_LOW: f32 = 0.03;
pub const CIRRUS_NOISE_OFFSET_HIGH: f32 = 0.005;
// spec: SPEC-ATMOSFERA-V2 §4.4 — textura dos cirros amostrada em 0,5·uv (R) e 0,4·uv (G).
pub const CIRRUS_TEX_LOW: f32 = 0.5;
pub const CIRRUS_TEX_HIGH: f32 = 0.4;

// ---------------------------------------------------------------------------------------------
// Surrogates procedurais dos assets (decisões da W14b; `SPEC §8.1`)
// ---------------------------------------------------------------------------------------------

// ficha W14b §4.1 — frequência do surrogate do weather 512² (1 célula ≈ 27,9 m, §2.5).
pub const CLOUD_WEATHER_FREQ: f32 = 512.0;
// ficha W14b §4.1 — oitavas do fBm do weather.
pub const CLOUD_WEATHER_OCTAVES: u32 = 3;
// ficha W14b §4.1 — frequência do surrogate do `cloudShape` 128³ (1 célula ≈ 9 m).
pub const CLOUD_NOISE_FREQ: f32 = 128.0;
// ficha W14b §4.1 — oitavas do fBm da densidade.
pub const CLOUD_NOISE_OCTAVES: u32 = 4;
// ficha W14b §4.1/§4.4 — contraste do surrogate procedural: o fBm de poucas oitavas tem
// distribuição estreita e as texturas RGBA8 do Enscape têm banda larga; sem isso os cirros com
// `cirrus = 0,3` (default do contrato) nunca atingiriam o limiar de §4.4.
pub const CLOUD_NOISE_CONTRAST: f32 = 2.5;
// ficha W14b §4.4 — frequência e oitavas do ruído dos cirros (128³ do original).
pub const CIRRUS_NOISE_FREQ: f32 = 128.0;
pub const CIRRUS_OCTAVES: u32 = 3;
// ficha W14b §4.4 — frequência do surrogate da textura de cirros 1024².
pub const CIRRUS_TEX_FREQ: f32 = 8.0;
// ficha W14b §8.1 — sementes fixas do ruído (determinismo; nada de tempo/aleatoriedade).
pub const CLOUD_SEED_WEATHER_R: u32 = 1337;
pub const CLOUD_SEED_WEATHER_G: u32 = 7331;
pub const CLOUD_SEED_WEATHER_B: u32 = 31337;
pub const CLOUD_SEED_NOISE: u32 = 2024;
pub const CLOUD_SEED_CIRRUS: u32 = 4242;
pub const CLOUD_SEED_CIRRUS_TEX: u32 = 5150;
// ficha W14b §4.1 — vento: 0..1 do contrato mapeia 0..20 m/s de deslocamento do domínio.
pub const CLOUD_WIND_SPEED_MAX: f32 = 20.0;

/// Uniforme do passe de nuvens (224 B), espelho de `CloudsFrame` em `clouds.wgsl`.
///
/// `sun_light`/`sky_light` são as irradiâncias (lx na ligação física) e `march` guarda
/// `(passos, passos de luz, semente, 0)`.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct CloudsUniform {
    /// Inversa da view-projection usada para reconstruir a direção de visão.
    ///
    /// Layout de memória **por colunas** (o `mat4x4` do WGSL lê os 16 `f32` contíguos como as
    /// quatro colunas): é o que `mat4_to_uniform` do frame graph e `gi_trace_cpu::mat_vec` usam.
    /// Transpor aqui daria ao `ray_direction` um raio sem componente vertical (W18c).
    pub inv_view_proj: [[f32; 4]; 4],
    /// Posição da câmera (mundo, Z-up); `w` = 1.
    pub camera_pos: [f32; 4],
    /// Direção do sol normalizada (mundo, Z-up); `w` = 0.
    pub sun_dir: [f32; 4],
    /// Irradiância solar que chega às nuvens (RGB); `w` = 0.
    pub sun_light: [f32; 4],
    /// Irradiância difusa do céu nas nuvens (RGB); `w` = 0.
    pub sky_light: [f32; 4],
    /// `(base_m, espessura_m, densidade, variedade)`.
    pub cloud: [f32; 4],
    /// `(offset_x, offset_z, vento_x, vento_z)` em m (deslocam o domínio horizontal).
    pub cloud_offset: [f32; 4],
    /// `(cirros, 0, 0, 0)` — `contrails` não é desenhado nesta frente.
    pub cirrus: [f32; 4],
    /// `(passos, passos de luz, semente, 0)`.
    pub march: [u32; 4],
    /// Ponto do chão cuja sombra o compute 1×1 grava; `w` = 1.
    pub shadow_point: [f32; 4],
    /// `(largura, altura, 1/largura, 1/altura)` do alvo.
    pub screen: [f32; 4],
}

impl CloudsUniform {
    /// Monta o uniforme do quadro a partir dos parâmetros de nuvem e da iluminação.
    ///
    /// A sombra 1×1 cai por padrão na projeção do chão sob a câmera; [`Self::with_shadow_point`]
    /// escolhe outro ponto e [`Self::with_seed`] troca a semente do jitter.
    ///
    /// # Panics
    /// Se `width` ou `height` forem zero (alvo vazio).
    #[must_use]
    pub fn new(width: u32, height: u32, inv_view_proj: [[f32; 4]; 4], camera_pos: [f32; 3], params: &CloudsParams, lighting: &CloudLighting) -> Self {
        assert!(width > 0 && height > 0, "CloudsUniform: alvo vazio");
        let sun = crate::clouds_cpu::normalize3(lighting.sun_direction);
        let (w, h) = (width as f32, height as f32);
        Self {
            inv_view_proj,
            camera_pos: [camera_pos[0], camera_pos[1], camera_pos[2], 1.0],
            sun_dir: [sun[0], sun[1], sun[2], 0.0],
            sun_light: [lighting.sun_irradiance[0], lighting.sun_irradiance[1], lighting.sun_irradiance[2], 0.0],
            sky_light: [lighting.sky_irradiance[0], lighting.sky_irradiance[1], lighting.sky_irradiance[2], 0.0],
            cloud: [params.base_height, params.thickness, params.density, params.variety],
            cloud_offset: [params.offset[0], params.offset[1], params.wind_offset[0], params.wind_offset[1]],
            cirrus: [params.cirrus, 0.0, 0.0, 0.0],
            march: [CLOUD_MARCH_STEPS, CLOUD_LIGHT_STEPS, 0, 0],
            shadow_point: [camera_pos[0], camera_pos[1], 0.0, 1.0],
            screen: [w, h, 1.0 / w, 1.0 / h],
        }
    }

    /// Troca a semente do jitter (determinismo explícito).
    #[must_use]
    pub const fn with_seed(mut self, seed: u32) -> Self {
        self.march[2] = seed;
        self
    }

    /// Escolhe o ponto do chão cuja sombra o compute 1×1 grava.
    #[must_use]
    pub const fn with_shadow_point(mut self, point: [f32; 3]) -> Self {
        self.shadow_point = [point[0], point[1], point[2], 1.0];
        self
    }
}

/// Views de saída do passe (as texturas internas de [`CloudsGpu`] ou outras equivalentes).
pub struct CloudOutputs<'a> {
    /// Radiância das nuvens (RGB cd/m² linear) e alfa 1.
    pub radiance: &'a wgpu::TextureView,
    /// Transmitância (escalar repetido nos três canais).
    pub transmittance: &'a wgpu::TextureView,
    /// Sombra de nuvem no ponto `shadow_point` (1×1).
    pub shadow: &'a wgpu::TextureView,
}

/// Passe de nuvens (W14b): uniforme, pipelines de compute e as três texturas de saída.
pub struct CloudsGpu {
    device: wgpu::Device,
    width: u32,
    height: u32,
    uniform: wgpu::Buffer,
    frame_bind: wgpu::BindGroup,
    outputs_layout: wgpu::BindGroupLayout,
    clouds_pipeline: wgpu::ComputePipeline,
    shadow_pipeline: wgpu::ComputePipeline,
    radiance: wgpu::Texture,
    radiance_view: wgpu::TextureView,
    transmittance: wgpu::Texture,
    transmittance_view: wgpu::TextureView,
    shadow: wgpu::Texture,
    shadow_view: wgpu::TextureView,
}

impl CloudsGpu {
    /// Cria as texturas de saída e os dois pipelines de compute para um alvo `width × height`.
    ///
    /// # Panics
    /// Se `width` ou `height` forem zero.
    #[must_use]
    pub fn new(device: &wgpu::Device, width: u32, height: u32) -> Self {
        assert!(width > 0 && height > 0, "CloudsGpu: alvo vazio");
        let compute = wgpu::ShaderStages::COMPUTE;
        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.clouds.frame"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<CloudsUniform>() as u64),
                },
                count: None,
            }],
        });
        let storage = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format: wgpu::TextureFormat::Rgba32Float,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let outputs_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.clouds.outputs"),
            entries: &[storage(0), storage(1), storage(2)],
        });
        let texture = |label: &str, w: u32, h: u32| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba32Float,
                usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
            })
        };
        let radiance = texture("hestia.clouds.radiance", width, height);
        let transmittance = texture("hestia.clouds.transmittance", width, height);
        let shadow = texture("hestia.clouds.shadow", 1, 1);
        let radiance_view = radiance.create_view(&wgpu::TextureViewDescriptor::default());
        let transmittance_view = transmittance.create_view(&wgpu::TextureViewDescriptor::default());
        let shadow_view = shadow.create_view(&wgpu::TextureViewDescriptor::default());
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.clouds.uniform"),
            size: std::mem::size_of::<CloudsUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let frame_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.clouds.frame"),
            layout: &frame_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.clouds.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&outputs_layout)],
            immediate_size: 0,
        });
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.clouds"),
            source: wgpu::ShaderSource::Wgsl(CLOUDS_WGSL.into()),
        });
        let pipeline = |label: &str, entry: &str| {
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(&pipeline_layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let clouds_pipeline = pipeline("hestia.clouds.march", "cs_clouds");
        let shadow_pipeline = pipeline("hestia.clouds.shadow", "cs_cloud_shadow");
        Self {
            device: device.clone(),
            width,
            height,
            uniform,
            frame_bind,
            outputs_layout,
            clouds_pipeline,
            shadow_pipeline,
            radiance,
            radiance_view,
            transmittance,
            transmittance_view,
            shadow,
            shadow_view,
        }
    }

    /// Textura de radiância (RGB cd/m² linear, alfa 1).
    #[must_use]
    pub const fn radiance(&self) -> &wgpu::Texture {
        &self.radiance
    }

    /// View da radiância.
    #[must_use]
    pub const fn radiance_view(&self) -> &wgpu::TextureView {
        &self.radiance_view
    }

    /// Textura de transmitância (escalar repetido nos três canais).
    #[must_use]
    pub const fn transmittance(&self) -> &wgpu::Texture {
        &self.transmittance
    }

    /// View da transmitância.
    #[must_use]
    pub const fn transmittance_view(&self) -> &wgpu::TextureView {
        &self.transmittance_view
    }

    /// Textura 1×1 da sombra de nuvem no ponto `shadow_point`.
    #[must_use]
    pub const fn shadow(&self) -> &wgpu::Texture {
        &self.shadow
    }

    /// View da sombra 1×1.
    #[must_use]
    pub const fn shadow_view(&self) -> &wgpu::TextureView {
        &self.shadow_view
    }

    /// Views das três saídas internas (atalho para [`Self::encode`]).
    #[must_use]
    pub const fn outputs(&self) -> CloudOutputs<'_> {
        CloudOutputs {
            radiance: &self.radiance_view,
            transmittance: &self.transmittance_view,
            shadow: &self.shadow_view,
        }
    }

    /// Grava o uniforme do quadro (as entradas do passe: câmera, sol, nuvens e semente).
    pub fn set_frame(&self, queue: &wgpu::Queue, frame: &CloudsUniform) {
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(frame));
    }

    /// Executa a marcha das nuvens e a sombra 1×1 (depois de [`Self::set_frame`]).
    pub fn encode(&self, encoder: &mut wgpu::CommandEncoder, outputs: &CloudOutputs<'_>) {
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.clouds.outputs"),
            layout: &self.outputs_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(outputs.radiance),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(outputs.transmittance),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(outputs.shadow),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("clouds-march"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.clouds_pipeline);
            pass.set_bind_group(0, &self.frame_bind, &[]);
            pass.set_bind_group(1, &bind, &[]);
            pass.dispatch_workgroups(self.width.div_ceil(8), self.height.div_ceil(8), 1);
        }
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("clouds-shadow"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.shadow_pipeline);
            pass.set_bind_group(0, &self.frame_bind, &[]);
            pass.set_bind_group(1, &bind, &[]);
            pass.dispatch_workgroups(1, 1, 1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clouds() -> CloudsParams {
        CloudsParams {
            base_height: 1200.0,
            thickness: 800.0,
            density: 0.7,
            variety: 0.4,
            cirrus: 0.4,
            contrails: 0,
            offset: [150.0, -300.0],
            wind_offset: [0.05, -0.02],
        }
    }

    fn lighting() -> CloudLighting {
        CloudLighting {
            sun_direction: [0.2, 0.15, 0.97],
            sun_irradiance: [150.0, 180.0, 210.0],
            sky_irradiance: [20.0, 30.0, 50.0],
        }
    }

    /// A matriz do uniforme é memória **por colunas** (as quatro linhas do array Rust são as quatro
    /// colunas do `mat4x4` do WGSL, como em `mat4_to_uniform`/`gi_trace_cpu::mat_vec`). Aplicar a
    /// matriz canônica do teste de GPU por essa ordem tem de dar o ponto de mundo literal
    /// `(0,5·ndc.x, 0,5·ndc.y, 1)`; a transposta dava `world.z = 0` e radiância 0 na GPU (W18c).
    #[test]
    fn direcao_de_visao_do_uniforme_usa_a_ordem_de_memoria_por_colunas() {
        const INV_VIEW_PROJ: [[f32; 4]; 4] = [[0.5, 0.0, 0.0, 0.0], [0.0, 0.5, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 1.0, 1.0]];
        let uniform = CloudsUniform::new(4, 4, INV_VIEW_PROJ, [0.0, 0.0, 0.0], &clouds(), &lighting());
        assert_eq!(uniform.screen, [4.0, 4.0, 0.25, 0.25]);
        for y in 0..4u32 {
            for x in 0..4u32 {
                let uv = [((x as f32) + 0.5) / 4.0, ((y as f32) + 0.5) / 4.0];
                let ndc = [uv[0] * 2.0 - 1.0, 1.0 - uv[1] * 2.0];
                let clip = [ndc[0], ndc[1], 0.0, 1.0];
                // Mesma conta de `ray_direction` no WGSL: `world[linha] = Σ coluna[coluna][linha]·clip[coluna]`.
                let mut world = [0.0f32; 4];
                for (column, &value) in clip.iter().enumerate() {
                    for (row, slot) in world.iter_mut().enumerate() {
                        *slot += uniform.inv_view_proj[column][row] * value;
                    }
                }
                // Ponto de mundo literal que o teste de GPU e a CPU usam: `(0,5·ndc.x, 0,5·ndc.y, 1)`.
                assert_eq!(world, [0.25 * x as f32 - 0.375, 0.375 - 0.25 * y as f32, 1.0, 1.0], "pixel ({x},{y})");
            }
        }
    }
}
