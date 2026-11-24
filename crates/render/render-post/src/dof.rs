//! Profundidade de campo (DOF) — módulo novo e isolado (ficha W13b), ainda **não** ligado ao frame
//! graph. A GPU é o caminho de produção ([`DofPass`]: `new` + `update` + `encode`, sem conhecer o
//! grafo); a referência em CPU é [`crate::dof_cpu`], com a mesma matemática do WGSL e usada como
//! oráculo dos testes.
//!
//! ## Passes (todos compute 8×8, sem fragmento)
//! 1. `cs_coc_tiles`: classifica tiles de 16×16 com 20 amostras R2 (§3.3) e grava
//!    `(maxZ, maxCoC, minZ, 1)`, com `minZ = max(minZ, 5·foco)`.
//! 2. `cs_presort`: meia resolução; 8 taps em espiral, separa near/far pela banda
//!    `min(2,5 m, (maxZ − minZ)/2)` (§3.4) e grava `(signedCoC, psf·wFar, psf·wNear, 1)` + cor.
//! 3. `cs_gather`: 33 taps em anéis (v1), cobertura por anel, acumuladores near/far e alfa de
//!    cobertura (§3.5). 49 taps é v2: fica só no parâmetro `taps` (documentado no relatório).
//! 4. `cs_median`: mediana 3×3 exata (ordenação de 9) quando o tile tem CoC ≥ 2 px (§3.6).
//! 5. `cs_upsample`: recombina o nítido com o filtrado por `smoothstep(1, 2, CoC_tile)` e aplica o
//!    clamp perceptual `μ ± σ·0,85` (§3.6). Focus peaking (§3.7) fica fora desta frente.
//!
//! A meia resolução vale para presort e gather; os raios de CoC são em pixels da resolução cheia,
//! então o passo na meia resolução é `CoC/2` ([`DOF_HALF_RES_SCALE`]).
//!
//! ## Formatos (ver `docs/render/W13b-dof.md`)
//! - entrada de cor: `Rgba16Float` HDR linear (`TEXTURE_BINDING`);
//! - entrada de profundidade: `Depth32Float` reverse-Z bruta, `0` = céu (`TEXTURE_BINDING`);
//! - texturas internas: `Rgba32Float` (`STORAGE_BINDING | TEXTURE_BINDING | COPY_SRC`);
//! - saída: `Rgba16Float` (`STORAGE_BINDING | TEXTURE_BINDING | COPY_SRC`).
//!
//! Desligado (`enabled = false`, `coc_scale = 0` ou raio máximo 0): `cs_upsample` copia a entrada
//! bit a bit em f16 e a referência em CPU devolve a entrada bit a bit em f32.
//!
//! W21b: o foco automático ([`AutofocusPass`]) grava a profundidade linear do pixel central num
//! alvo `R32Float` 1×1; `depth_ab.z` do uniform escolhe esse foco no lugar de `lens.x`. Sem foco
//! automático, o compute 1×1 não é gravado e o shader usa o foco manual como antes.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::autofocus::AutofocusPass;

/// Shader dos cinco computes (`shaders/dof.wgsl`).
pub const DOF_SHADER: &str = include_str!("shaders/dof.wgsl");

/// Lado do tile da classificação de CoC.
// spec: SPEC-POST-AA-LENTE §3.3 — tile de 16 px (`DofCommon.glsl:1`).
pub const DOF_TILE_SIZE: u32 = 16;

/// Amostras por tile na classificação (padrão R2 no lugar do blue-noise do Enscape).
// spec: SPEC-POST-AA-LENTE §3.3 — 20 amostras por tile (`DofClassify.glsl:998`).
pub const DOF_CLASSIFY_SAMPLES: u32 = 20;

/// Taps do presort near/far (espiral).
// spec: SPEC-POST-AA-LENTE §3.4 — 8 taps em espiral (`DofPresort.glsl:1360`).
pub const DOF_PRESORT_TAPS: usize = 8;

/// Taps do gather de bokeh na v1 (anéis 1 + 8 + 24).
// spec: SPEC-POST-AA-LENTE §3.5 e §7.3 — 33 taps na v1; 49 é v2 (`DofCommon.glsl:17`).
pub const DOF_GATHER_TAPS_V1: u32 = 33;

/// Taps do gather de bokeh na v2 (anéis 1 + 8 + 16 + 24); reservado ao parâmetro, sem shader v2.
// spec: SPEC-POST-AA-LENTE §3.5 e §7.3 — 49 taps na v2 (`DofCommon.glsl:17`).
pub const DOF_GATHER_TAPS_V2: u32 = 49;

/// CoC mínimo para o gather de bokeh (abaixo disso copia o downsampled).
// spec: SPEC-POST-AA-LENTE §3.5 — early-out em `CoC < 2` px (`Dof.glsl:1365`).
pub const DOF_MIN_BLUR_PX: f32 = 2.0;

/// Fração da largura que limita o raio máximo do kernel (`r_dofMaxScreenFraction`).
// spec: SPEC-POST-AA-LENTE §3.2 — `MAX_KERNEL_RADIUS = r_dofMaxScreenFraction × largura`.
pub const DOF_MAX_RADIUS_FRACTION: f32 = 0.02;

/// Raio de referência da PSF do disco (1/√2): capa a energia em `2/π`.
// spec: SPEC-POST-AA-LENTE §3.2 — `min(1/(π·r²), 1/(π·0,7071²))` (`DofCommon.glsl:9–12`).
#[allow(clippy::approx_constant)]
pub const DOF_PSF_RADIUS_CLAMP: f32 = 0.7071;

/// Cap da PSF do disco (`2/π`), o valor de `1/(π·0,7071²)` com o arredondamento do shader.
// spec: SPEC-POST-AA-LENTE §3.2 — energia máxima do disco unitário (`DofCommon.glsl:9–12`).
#[allow(clippy::approx_constant)]
pub const DOF_PSF_CAP: f32 = 0.636_619_8;

/// π usado no WGSL e na referência em CPU (mesmo literal nos dois lados).
// spec: SPEC-POST-AA-LENTE §3.2 — PSF `1/(π·r²)` (`DofCommon.glsl:11`).
#[allow(clippy::approx_constant)]
pub const DOF_PI: f32 = 3.141_592_7;

/// Fator de cobertura por anel (`3/CoC`).
// spec: SPEC-POST-AA-LENTE §3.5 — `sat(|CoC|·3/CoC − anel + 1)` (`Dof.glsl:1377`).
pub const DOF_COVERAGE_SCALE: f32 = 3.0;

/// Teto da banda near/far, em metros.
// spec: SPEC-POST-AA-LENTE §3.4 — `min(2,5; (maxZ − minZ)/2)` (`DofPresort.glsl:1366`).
pub const DOF_NEAR_FAR_BAND_CAP_M: f32 = 2.5;

/// Piso do `minZ` do tile, em múltiplos da distância de foco.
// spec: SPEC-POST-AA-LENTE §3.3 — `minZ = max(minZ, 5·focalDepth)` (`DofClassify.glsl:1012`).
pub const DOF_MIN_FOCUS_MULT: f32 = 5.0;

/// Sigma do clamp perceptual do upsample.
// spec: SPEC-POST-AA-LENTE §3.6 — `lo/hi = μ ∓ 0,85σ` (`DofUpsample.glsl:1486`).
pub const DOF_CLAMP_SIGMA: f32 = 0.85;

/// Escala entre o CoC em pixels cheios e o passo na meia resolução.
// spec: SPEC-POST-AA-LENTE §3.1 e §3.4 — presort e gather em meia resolução (`DofPresort.glsl:1357`).
pub const DOF_HALF_RES_SCALE: f32 = 0.5;

/// Primeiro eixo da sequência R2 usada no lugar do blue-noise na classificação.
// spec: SPEC-POST-AA-LENTE §9.4 — padrão R2 `0,7548777 / 0,5698403` substitui o blue-noise.
pub const DOF_R2_X: f32 = 0.754_877_7;

/// Segundo eixo da sequência R2 (ver [`DOF_R2_X`]).
// spec: SPEC-POST-AA-LENTE §9.4 — padrão R2 `0,7548777 / 0,5698403`.
pub const DOF_R2_Y: f32 = 0.569_840_3;

/// Distância de foco padrão da lente (m).
// spec: SPEC-POST-AA-LENTE §3.2 — distância focal em metros (`strings:252813`); default do Hestia.
pub const DOF_DEFAULT_FOCUS_M: f32 = 5.0;

/// Comprimento focal padrão (m): 50 mm.
// spec: SPEC-POST-AA-LENTE §3.2 — comprimento focal entra no denominador do CoC; default do Hestia.
pub const DOF_DEFAULT_FOCAL_LENGTH_M: f32 = 0.05;

/// Número f padrão (abertura relativa): f/2,8.
// spec: SPEC-POST-AA-LENTE §3.2 — abertura no CoC de lente fina; default do Hestia.
pub const DOF_DEFAULT_F_NUMBER: f32 = 2.8;

/// Altura do sensor padrão (m): 24 mm (full-frame).
// spec: SPEC-POST-AA-LENTE §3.2 — converte o CoC de sensor para pixels; default do Hestia.
pub const DOF_DEFAULT_SENSOR_HEIGHT_M: f32 = 0.024;

/// Profundidade linear tratada como "sem geometria" (céu/far plane).
// spec: SPEC-POST-AA-LENTE §3.2 — CoC indefinido sem profundidade; escolha do Hestia (1e30 m).
pub const DOF_FAR_M: f32 = 1.0e30;

/// Piso do denominador do CoC e da banda near/far (evita divisão por zero).
// spec: SPEC-POST-AA-LENTE §3.2 — `z·(foco − f)` pode zerar; escolha do Hestia (1e-6).
pub const DOF_DENOM_EPS: f32 = 1.0e-6;

/// Piso dos pesos acumulados antes da divisão (mantém a energia em vizinhanças vazias).
// spec: SPEC-POST-AA-LENTE §3.5 — bias `1e-6` entre acumuladores (`Dof.glsl:1394–1395`).
pub const DOF_WEIGHT_EPS: f32 = 1.0e-6;

/// Lado do grupo de trabalho dos cinco computes.
// spec: SPEC-POST-AA-LENTE §9.1 — compute 8×8.
pub const DOF_LOCAL_SIZE: u32 = 8;

/// Anéis do gather de bokeh da v1: centro + 8 taps em r = 0,5 + 24 taps em r = 1,0.
///
/// Cada tap é `(x, y, anel)` no disco unitário; o `.z` é o raio do anel usado na cobertura.
// spec: SPEC-POST-AA-LENTE §3.5 e §9.5 — anéis 1 + 8 + 24 e cobertura `sat(|CoC|·passo − anel + 1)`.
#[allow(clippy::approx_constant)]
pub const DOF_GATHER_TAPS: [[f32; 3]; 33] = [
    [0.0, 0.0, 0.0],
    [0.5, 0.0, 0.5],
    [0.353_553_4, 0.353_553_4, 0.5],
    [0.0, 0.5, 0.5],
    [-0.353_553_4, 0.353_553_4, 0.5],
    [-0.5, 0.0, 0.5],
    [-0.353_553_4, -0.353_553_4, 0.5],
    [-0.0, -0.5, 0.5],
    [0.353_553_4, -0.353_553_4, 0.5],
    [1.0, 0.0, 1.0],
    [0.965_925_8, 0.258_819_05, 1.0],
    [0.866_025_4, 0.5, 1.0],
    [0.707_106_8, 0.707_106_8, 1.0],
    [0.5, 0.866_025_4, 1.0],
    [0.258_819_05, 0.965_925_8, 1.0],
    [0.0, 1.0, 1.0],
    [-0.258_819_05, 0.965_925_8, 1.0],
    [-0.5, 0.866_025_4, 1.0],
    [-0.707_106_8, 0.707_106_8, 1.0],
    [-0.866_025_4, 0.5, 1.0],
    [-0.965_925_8, 0.258_819_05, 1.0],
    [-1.0, 0.0, 1.0],
    [-0.965_925_8, -0.258_819_05, 1.0],
    [-0.866_025_4, -0.5, 1.0],
    [-0.707_106_8, -0.707_106_8, 1.0],
    [-0.5, -0.866_025_4, 1.0],
    [-0.258_819_05, -0.965_925_8, 1.0],
    [-0.0, -1.0, 1.0],
    [0.258_819_05, -0.965_925_8, 1.0],
    [0.5, -0.866_025_4, 1.0],
    [0.707_106_8, -0.707_106_8, 1.0],
    [0.866_025_4, -0.5, 1.0],
    [0.965_925_8, -0.258_819_05, 1.0],
];

/// Formato das texturas internas (tiles, downsampled, presort, filtrado e mediana).
// spec: SPEC-POST-AA-LENTE §9.1 e §9.2 — alvos intermediários HDR do pós; f32 no Hestia.
pub const DOF_INTERNAL_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba32Float;

/// Formato da saída (a mesma cor HDR do frame).
// spec: SPEC-POST-AA-LENTE §9.2 — a saída do DOF volta ao HDR linear do frame.
pub const DOF_OUTPUT_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

/// Parâmetros do DOF (API pública; o uniform da GPU é [`DofUniform`]).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DofParams {
    /// `false` desliga o passe; `encode` copia a entrada.
    pub enabled: bool,
    /// Distância de foco em metros (`focalDepth`).
    pub focus_m: f32,
    /// Comprimento focal em metros (`FOCAL_LENGTH`).
    pub focal_length_m: f32,
    /// Abertura relativa (número f): diâmetro da pupila `f/N`.
    pub f_number: f32,
    /// Altura do sensor em metros (converte o CoC de sensor para pixels).
    pub sensor_height_m: f32,
    /// Escala artística do CoC (1 = lente física; 0 = desligado).
    pub coc_scale: f32,
    /// Fração da largura que limita o raio (default [`DOF_MAX_RADIUS_FRACTION`]).
    pub max_radius_fraction: f32,
    /// CoC mínimo para o gather (default [`DOF_MIN_BLUR_PX`]).
    pub min_blur_px: f32,
    /// Sigma do clamp perceptual (0 = desligado; default [`DOF_CLAMP_SIGMA`]).
    pub clamp_sigma: f32,
    /// Taps do gather: 33 na v1; 49 fica reservado à v2 (ver [`DOF_GATHER_TAPS_V2`]).
    pub taps: u32,
    /// Orientação do kernel de bokeh em radianos (matriz vinda da CPU, determinística).
    pub kernel_angle_rad: f32,
    /// `(a, b)` da profundidade reverse-Z: `linear = −a/(raw − b)` (o do frame).
    pub depth_ab: [f32; 2],
    /// Troca o foco manual pela profundidade linear do pixel central (W21b).
    pub focus_auto: bool,
}

impl Default for DofParams {
    fn default() -> Self {
        Self {
            enabled: false,
            focus_m: DOF_DEFAULT_FOCUS_M,
            focal_length_m: DOF_DEFAULT_FOCAL_LENGTH_M,
            f_number: DOF_DEFAULT_F_NUMBER,
            sensor_height_m: DOF_DEFAULT_SENSOR_HEIGHT_M,
            coc_scale: 1.0,
            max_radius_fraction: DOF_MAX_RADIUS_FRACTION,
            min_blur_px: DOF_MIN_BLUR_PX,
            clamp_sigma: DOF_CLAMP_SIGMA,
            taps: DOF_GATHER_TAPS_V1,
            kernel_angle_rad: 0.0,
            depth_ab: [-0.1, 0.0],
            focus_auto: false,
        }
    }
}

impl DofParams {
    /// Força do CoC em pixels, da lente fina: `(f²/N)·(altura/sensor)·escala`.
    ///
    /// O CoC em pixels é `força · |z − foco| / (z·(foco − f))`, com `z` em metros; a força carrega
    /// `f²/N` (m) e a conversão `altura_px/altura_sensor` (px/m), o que fecha a unidade.
    #[must_use]
    pub fn coc_strength_px(&self, height: u32) -> f32 {
        if !self.enabled || self.coc_scale <= 0.0 {
            return 0.0;
        }
        let lens_ok = self.focal_length_m.is_finite()
            && self.focal_length_m > 0.0
            && self.f_number.is_finite()
            && self.f_number > 0.0
            && self.sensor_height_m.is_finite()
            && self.sensor_height_m > 0.0;
        if !lens_ok {
            return 0.0;
        }
        let height_px = height.max(1) as f32;
        (self.focal_length_m * self.focal_length_m / self.f_number) * (height_px / self.sensor_height_m) * self.coc_scale
    }

    /// Raio máximo do kernel em pixels da resolução cheia.
    #[must_use]
    pub fn max_radius_px(&self, width: u32) -> f32 {
        if self.max_radius_fraction <= 0.0 {
            return 0.0;
        }
        self.max_radius_fraction * width.max(1) as f32
    }

    /// `true` só quando o passe tem efeito (ligado, escala > 0 e raio > 0).
    #[must_use]
    pub fn is_enabled(&self, width: u32, height: u32) -> bool {
        self.enabled
            && self.coc_scale > 0.0
            && self.focus_m.is_finite()
            && self.kernel_angle_rad.is_finite()
            && self.max_radius_px(width) > 0.0
            && self.coc_strength_px(height) > 0.0
    }
}

/// Uniform dos cinco computes (80 B: 5 × vec4, `std140`-compatível).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct DofUniform {
    /// `(largura, altura, 1/largura, 1/altura)` da resolução cheia.
    pub screen: [f32; 4],
    /// `(foco m, comprimento focal m, número f, altura do sensor m)`.
    pub lens: [f32; 4],
    /// `(força do CoC px, raio máximo px, CoC mínimo px, sigma do clamp)`.
    pub coc: [f32; 4],
    /// `(a, b, auto, ligado)` da profundidade reverse-Z; `auto` escolhe o foco do texel central.
    pub depth_ab: [f32; 4],
    /// `(cos, sin, 0, 0)` da orientação do kernel de bokeh.
    pub kernel: [f32; 4],
}

impl DofUniform {
    /// Uniform do frame (mesma conta da referência em CPU).
    #[must_use]
    pub fn new(width: u32, height: u32, params: &DofParams) -> Self {
        let w = width.max(1) as f32;
        let h = height.max(1) as f32;
        let enabled = params.is_enabled(width, height);
        let (sin, cos) = params.kernel_angle_rad.sin_cos();
        Self {
            screen: [w, h, 1.0 / w, 1.0 / h],
            lens: [params.focus_m, params.focal_length_m, params.f_number, params.sensor_height_m],
            coc: [
                if enabled { params.coc_strength_px(height) } else { 0.0 },
                if enabled { params.max_radius_px(width) } else { 0.0 },
                params.min_blur_px.max(0.0),
                params.clamp_sigma.max(0.0),
            ],
            depth_ab: [
                params.depth_ab[0],
                params.depth_ab[1],
                if params.focus_auto { 1.0 } else { 0.0 },
                if enabled { 1.0 } else { 0.0 },
            ],
            kernel: [cos, sin, 0.0, 0.0],
        }
    }
}

/// Entradas do DOF (ver a documentação do módulo).
pub struct DofInputs<'a> {
    /// Cor HDR do frame, `Rgba16Float`, resolução cheia.
    pub color: &'a wgpu::TextureView,
    /// Profundidade reverse-Z bruta, `Depth32Float`, resolução cheia.
    pub depth: &'a wgpu::TextureView,
}

/// Saídas do DOF.
pub struct DofOutputs<'a> {
    /// Cor com DOF, `Rgba16Float`, resolução cheia, com `STORAGE_BINDING`.
    pub color: &'a wgpu::TextureView,
}

/// Pipeline completo do DOF: uniform, cinco compute pipelines e cinco texturas internas.
pub struct DofPass {
    device: wgpu::Device,
    width: u32,
    height: u32,
    params: DofParams,
    uniform: wgpu::Buffer,
    uniform_bind: wgpu::BindGroup,
    tiles_pipeline: wgpu::ComputePipeline,
    presort_pipeline: wgpu::ComputePipeline,
    gather_pipeline: wgpu::ComputePipeline,
    median_pipeline: wgpu::ComputePipeline,
    upsample_pipeline: wgpu::ComputePipeline,
    tiles_layout: wgpu::BindGroupLayout,
    presort_layout: wgpu::BindGroupLayout,
    gather_layout: wgpu::BindGroupLayout,
    median_layout: wgpu::BindGroupLayout,
    upsample_layout: wgpu::BindGroupLayout,
    /// W21b: foco automático 1×1 (lido por `cs_coc_tiles` e `cs_presort`).
    autofocus: AutofocusPass,
    tiles: wgpu::TextureView,
    down: wgpu::TextureView,
    presort: wgpu::TextureView,
    filtered: wgpu::TextureView,
    median: wgpu::TextureView,
    /// Mantém as texturas internas vivas (os views não são donos do recurso).
    _textures: Vec<wgpu::Texture>,
}

impl DofPass {
    /// Cria pipelines e texturas internas para uma tela `width × height`. Trocar de tamanho exige
    /// um `DofPass` novo (o módulo não está ligado ao grafo; o coordenador decide o resize).
    #[must_use]
    pub fn new(device: &wgpu::Device, width: u32, height: u32, params: DofParams) -> Self {
        assert!(width > 0 && height > 0, "dof: tela vazia");
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.dof"),
            source: wgpu::ShaderSource::Wgsl(DOF_SHADER.into()),
        });
        let compute = wgpu::ShaderStages::COMPUTE;
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.dof.uniform"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: compute,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<DofUniform>() as u64),
                },
                count: None,
            }],
        });
        let depth_entry = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Depth,
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let float_entry = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let storage_entry = |binding: u32, format: wgpu::TextureFormat| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: compute,
            ty: wgpu::BindingType::StorageTexture {
                access: wgpu::StorageTextureAccess::WriteOnly,
                format,
                view_dimension: wgpu::TextureViewDimension::D2,
            },
            count: None,
        };
        let internal_storage = |binding: u32| storage_entry(binding, DOF_INTERNAL_FORMAT);
        let tiles_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.dof.tiles"),
            entries: &[depth_entry(1), internal_storage(7), float_entry(13)],
        });
        let presort_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.dof.presort"),
            entries: &[
                float_entry(0),
                depth_entry(1),
                float_entry(2),
                internal_storage(8),
                internal_storage(9),
                float_entry(13),
            ],
        });
        let gather_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.dof.gather"),
            entries: &[float_entry(3), float_entry(4), internal_storage(10)],
        });
        let median_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.dof.median"),
            entries: &[float_entry(2), float_entry(5), internal_storage(11)],
        });
        let upsample_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.dof.upsample"),
            entries: &[float_entry(0), float_entry(2), float_entry(6), storage_entry(12, DOF_OUTPUT_FORMAT)],
        });
        let pipeline = |label: &'static str, layout: &wgpu::BindGroupLayout, entry: &'static str| {
            let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some(label),
                bind_group_layouts: &[Some(&uniform_layout), Some(layout)],
                immediate_size: 0,
            });
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(label),
                layout: Some(&layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                cache: None,
            })
        };
        let tiles_pipeline = pipeline("hestia.dof.tiles", &tiles_layout, "cs_coc_tiles");
        let presort_pipeline = pipeline("hestia.dof.presort", &presort_layout, "cs_presort");
        let gather_pipeline = pipeline("hestia.dof.gather", &gather_layout, "cs_gather");
        let median_pipeline = pipeline("hestia.dof.median", &median_layout, "cs_median");
        let upsample_pipeline = pipeline("hestia.dof.upsample", &upsample_layout, "cs_upsample");

        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("hestia.dof.params"),
            contents: bytemuck::bytes_of(&DofUniform::new(width, height, &params)),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let uniform_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.dof.uniform.bind"),
            layout: &uniform_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let tiles_size = (width.div_ceil(DOF_TILE_SIZE), height.div_ceil(DOF_TILE_SIZE));
        let half_size = (width.div_ceil(2), height.div_ceil(2));
        let mut textures = Vec::new();
        let internal = |label: &str, size: (u32, u32), textures: &mut Vec<wgpu::Texture>| {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width: size.0.max(1),
                    height: size.1.max(1),
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: DOF_INTERNAL_FORMAT,
                usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
            });
            let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
            textures.push(texture);
            view
        };
        let tiles = internal("hestia.dof.coc_tiles", tiles_size, &mut textures);
        let down = internal("hestia.dof.downsampled", half_size, &mut textures);
        let presort = internal("hestia.dof.presort", half_size, &mut textures);
        let filtered = internal("hestia.dof.filtered", half_size, &mut textures);
        let median = internal("hestia.dof.median", half_size, &mut textures);
        let autofocus = AutofocusPass::new(device, params.depth_ab);
        Self {
            device: device.clone(),
            width,
            height,
            params,
            uniform,
            uniform_bind,
            tiles_pipeline,
            presort_pipeline,
            gather_pipeline,
            median_pipeline,
            upsample_pipeline,
            tiles_layout,
            presort_layout,
            gather_layout,
            median_layout,
            upsample_layout,
            autofocus,
            tiles,
            down,
            presort,
            filtered,
            median,
            _textures: textures,
        }
    }

    /// Parâmetros atuais.
    #[must_use]
    pub const fn params(&self) -> DofParams {
        self.params
    }

    /// Atualiza o uniform do frame (foco, abertura, profundidade, ligado/desligado).
    pub fn update(&mut self, queue: &wgpu::Queue, params: DofParams) {
        self.params = params;
        let uniform = DofUniform::new(self.width, self.height, &params);
        queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        self.autofocus.update(queue, params.depth_ab);
    }

    /// Grava os cinco computes no encoder (depois de `update`).
    pub fn encode(&mut self, encoder: &mut wgpu::CommandEncoder, inputs: &DofInputs<'_>, outputs: &DofOutputs<'_>) {
        // W21b: foco automático primeiro; o DOF lê o texel 1×1 no mesmo encoder.
        if self.params.focus_auto {
            self.autofocus.encode(encoder, inputs.depth);
        }
        let groups = |size: (u32, u32)| (size.0.div_ceil(DOF_LOCAL_SIZE), size.1.div_ceil(DOF_LOCAL_SIZE), 1);
        let tiles_size = (self.width.div_ceil(DOF_TILE_SIZE), self.height.div_ceil(DOF_TILE_SIZE));
        let half_size = (self.width.div_ceil(2), self.height.div_ceil(2));
        let full_size = (self.width, self.height);
        let bind = |label: &str, layout: &wgpu::BindGroupLayout, entries: &[wgpu::BindGroupEntry<'_>]| {
            self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(label),
                layout,
                entries,
            })
        };

        {
            let bind_group = bind(
                "hestia.dof.tiles.bind",
                &self.tiles_layout,
                &[
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(inputs.depth),
                    },
                    wgpu::BindGroupEntry {
                        binding: 7,
                        resource: wgpu::BindingResource::TextureView(&self.tiles),
                    },
                    wgpu::BindGroupEntry {
                        binding: 13,
                        resource: wgpu::BindingResource::TextureView(self.autofocus.focus_view()),
                    },
                ],
            );
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("dof.coc_tiles"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.tiles_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &bind_group, &[]);
            let (x, y, z) = groups(tiles_size);
            pass.dispatch_workgroups(x, y, z);
        }
        {
            let bind_group = bind(
                "hestia.dof.presort.bind",
                &self.presort_layout,
                &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(inputs.color),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::TextureView(inputs.depth),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&self.tiles),
                    },
                    wgpu::BindGroupEntry {
                        binding: 8,
                        resource: wgpu::BindingResource::TextureView(&self.down),
                    },
                    wgpu::BindGroupEntry {
                        binding: 9,
                        resource: wgpu::BindingResource::TextureView(&self.presort),
                    },
                    wgpu::BindGroupEntry {
                        binding: 13,
                        resource: wgpu::BindingResource::TextureView(self.autofocus.focus_view()),
                    },
                ],
            );
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("dof.presort"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.presort_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &bind_group, &[]);
            let (x, y, z) = groups(half_size);
            pass.dispatch_workgroups(x, y, z);
        }
        {
            let bind_group = bind(
                "hestia.dof.gather.bind",
                &self.gather_layout,
                &[
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&self.down),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(&self.presort),
                    },
                    wgpu::BindGroupEntry {
                        binding: 10,
                        resource: wgpu::BindingResource::TextureView(&self.filtered),
                    },
                ],
            );
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("dof.gather"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.gather_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &bind_group, &[]);
            let (x, y, z) = groups(half_size);
            pass.dispatch_workgroups(x, y, z);
        }
        {
            let bind_group = bind(
                "hestia.dof.median.bind",
                &self.median_layout,
                &[
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&self.tiles),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: wgpu::BindingResource::TextureView(&self.filtered),
                    },
                    wgpu::BindGroupEntry {
                        binding: 11,
                        resource: wgpu::BindingResource::TextureView(&self.median),
                    },
                ],
            );
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("dof.median"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.median_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &bind_group, &[]);
            let (x, y, z) = groups(half_size);
            pass.dispatch_workgroups(x, y, z);
        }
        {
            let bind_group = bind(
                "hestia.dof.upsample.bind",
                &self.upsample_layout,
                &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(inputs.color),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&self.tiles),
                    },
                    wgpu::BindGroupEntry {
                        binding: 6,
                        resource: wgpu::BindingResource::TextureView(&self.median),
                    },
                    wgpu::BindGroupEntry {
                        binding: 12,
                        resource: wgpu::BindingResource::TextureView(outputs.color),
                    },
                ],
            );
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("dof.upsample"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.upsample_pipeline);
            pass.set_bind_group(0, &self.uniform_bind, &[]);
            pass.set_bind_group(1, &bind_group, &[]);
            let (x, y, z) = groups(full_size);
            pass.dispatch_workgroups(x, y, z);
        }
    }
}
