//! Alvos do frame graph: GBuffer, céu, HDR, LDR e a irradiância média do céu.
//!
//! Formatos e usos seguem os nós de `render-frame-graph.json`: o GBuffer escreve albedo, normal+
//! rugosidade, material, material estendido (clearcoat/subsurface), normal geométrica, velocidade
//! e profundidade; `sky-atmosphere` escreve
//! `sky.color`/`sky.irradiance`; a luz direta e o ambiente escrevem HDR; `tonemap` escreve
//! `ldr.linear` (**sRGB 8-bit com dither desde a W36**); `encode` lê o LDR fora do frame time.
//!
//! **GBuffer v3 (W24, `W24-material-layout.md`):** 28 B de cor por amostra (limite padrão do wgpu: 32 B).
//!
//! | Alvo | Formato | B/px | Conteúdo |
//! |---|---|---:|---|
//! | `gbuffer.albedo` | `Rgba8UnormSrgb` | 4 | albedo; `a` = AO do material (1,0 sem textura, W20d) |
//! | `gbuffer.normalRough` | `Rgba16Float` | 8 | `xyz` normal de mundo (sem `*0,5+0,5`), `w` rugosidade perceptual |
//! | `gbuffer.material` | `Rgba8Unorm` | 4 | `r` metalness; `g`/`b` emissivo R/G em log1p; `a` 7 bits do B + bit de specular 0 (W20d) |
//! | `gbuffer.ext` | `Rgba8Unorm` | 4 | `r` clearcoat; `g` √clearcoatRoughness; `b` subsurface; `a` 0 (W21/W24) |
//! | `gbuffer.geomNormal` | `Rg16Float` | 4 | normal facetada virada para a câmera, octaédrica em `[-1,1]²` |
//! | `gbuffer.velocity` | `Rg16Float` | 4 | `(ndc_atual − ndc_anterior) * 0,5` com y invertido (UV desce); jitter removido |
//! | `gbuffer.depth` | `Depth32Float` | 4 | reverse-Z |
//!
//! **Convenção da velocidade:** `v = uv_atual − uv_anterior` (aponta de onde o pixel veio para onde
//! está); câmera andando para +X ⇒ cena anda para −X na tela ⇒ `v.x < 0`. Para reprojetar:
//! `uv_anterior = uv_atual − v`. **Octaédrica:** `(0,0,1)→(0,0)`, `(0,0,−1)→(1,1)` (ver `octahedral`).
//!
//! **Cor do GBuffer (M1/F1.10):** o albedo é `Rgba8UnormSrgb`. O fragmento escreve o albedo linear
//! e o hardware faz o encode sRGB 8-bit na escrita; `textureLoad` em `fs_direct`/`fs_ambient`
//! devolve linear. É o decode EOTF no consumo exigido pelo `DV-11`/`SPEC-COLOR-MANAGEMENT §7.2`,
//! preservando precisão nos tons escuros (8 bits lineares perdiam ~3× mais resolução ali).
//!
//! **Aliasing declarado (F1):** `hdr.ambient` é a mesma alocação de `hdr.direct` com mistura
//! aditiva, então `hdr.dof`, `hdr.bloom` e `hdr.sharp` são aliases e os nós `dof`/`bloom-*`/
//! `sharpen` são no-op de verdade (nenhum passe extra fora do grafo). O `Depth32Float` é
//! reverse-Z (`SPEC-CAMERA-LENTE §4.3`), limpo com `0,0` (far).

use crate::gpu::GpuContext;
use crate::params::{DEPTH_CLEAR_REVERSE_Z, SKY_IRRADIANCE_SIDE};

/// `gbuffer.albedo`: sRGB 8-bit, encode na escrita e decode na leitura (DV-11).
pub const GBUFFER_ALBEDO_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8UnormSrgb;
/// `gbuffer.normalRough`: normal de mundo em ponto flutuante (`xyz`) e rugosidade perceptual (`w`).
pub const GBUFFER_NORMAL_ROUGH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// `gbuffer.material`: `r` metalness, `g`/`b` emissivo R/G, `a` 7 bits do B + specular 0 (W20d).
pub const GBUFFER_MATERIAL_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
/// `gbuffer.ext`: `r` clearcoat, `g` √clearcoatRoughness, `b` subsurface, `a` 0 (W21/W24).
pub const GBUFFER_EXT_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
/// `gbuffer.geomNormal`: normal geométrica octaédrica em `[-1,1]²`.
pub const GBUFFER_GEOM_NORMAL_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rg16Float;
/// `gbuffer.velocity`: velocidade em UV (`Rg16Float`).
pub const GBUFFER_VELOCITY_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rg16Float;
// spec: WebGPU §render target byte cost — albedo 8 + normal 8 + material 8 + geomNormal 4 + velocity 4 + ext 8.
/// Bytes por amostra dos alvos de cor do G-buffer, como o wgpu conta (com alinhamento).
pub const GBUFFER_BYTES_PER_SAMPLE: u32 = 40;

/// Os seis alvos de cor do GBuffer, na ordem dos `@location` do fragmento (`ext` é o último).
pub const GBUFFER_COLOR_FORMATS: [wgpu::TextureFormat; 6] = [
    GBUFFER_ALBEDO_FORMAT,
    GBUFFER_NORMAL_ROUGH_FORMAT,
    GBUFFER_MATERIAL_FORMAT,
    GBUFFER_GEOM_NORMAL_FORMAT,
    GBUFFER_VELOCITY_FORMAT,
    GBUFFER_EXT_FORMAT,
];
/// Formato da profundidade (reverse-Z, `d = 0` no far).
pub const GBUFFER_DEPTH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Depth32Float;
/// Formato HDR do céu e da iluminação.
pub const HDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// Formato do `sky.irradiance`: 1×1 em `Rgba32Float`, escrito por `queue.write_texture` no fallback
/// e por um compute 1×1 do céu físico na ligação W20a (sem segundo render pass — M3/F1.10). 16 B no
/// total; a precisão `f32` evita conversão para `f16`.
pub const SKY_IRRADIANCE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba32Float;
/// Formato do `ldr.linear` consumido pelo `encode` (8-bit; **conteúdo sRGB já codificado com
/// dither** pelo tonemap desde a W36, o nome do nó é canônico). Nenhum consumidor aplica OETF de
/// novo: PNG só empacota e a prévia apresenta os bytes como sRGB.
pub const LDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;

/// Alvo de cor com textura e view próprias.
pub struct ColorTarget {
    pub texture: wgpu::Texture,
    pub view: wgpu::TextureView,
    pub format: wgpu::TextureFormat,
    pub width: u32,
    pub height: u32,
}

impl ColorTarget {
    pub(crate) fn new(gpu: &mut GpuContext, label: &str, format: wgpu::TextureFormat, width: u32, height: u32, usage: wgpu::TextureUsages) -> Self {
        let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage,
            view_formats: &[],
        });
        gpu.account_texture(format, width, height);
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        Self {
            texture,
            view,
            format,
            width,
            height,
        }
    }
}

/// Alvos de um frame, recriados quando a resolução muda.
pub struct FrameTargets {
    pub width: u32,
    pub height: u32,
    /// `gbuffer.albedo`: albedo sRGB 8-bit (`Rgba8UnormSrgb`); decode na leitura.
    pub gbuffer_albedo: ColorTarget,
    /// `gbuffer.normalRough`: normal de mundo `xyz` + rugosidade em `w` (`Rgba16Float`).
    pub gbuffer_normal_rough: ColorTarget,
    /// `gbuffer.material`: metalness e emissivo em log1p (`Rgba8Unorm`, W20d).
    pub gbuffer_material: ColorTarget,
    /// `gbuffer.ext`: clearcoat, √clearcoatRoughness e subsurface (`Rgba8Unorm`, W21/W24).
    pub gbuffer_ext: ColorTarget,
    /// `gbuffer.geomNormal`: normal facetada octaédrica (`Rg16Float`).
    pub gbuffer_geom_normal: ColorTarget,
    /// `gbuffer.velocity`: velocidade em UV (`Rg16Float`).
    pub gbuffer_velocity: ColorTarget,
    /// `gbuffer.depth`: `Depth32Float` reverse-Z.
    pub gbuffer_depth: wgpu::Texture,
    pub gbuffer_depth_view: wgpu::TextureView,
    /// `gbuffer.depth.project`: cópia da profundidade do projeto (sem o chão), lida pelo `fs_ground` (F2.8).
    pub ground_project_depth: wgpu::Texture,
    pub ground_project_depth_view: wgpu::TextureView,
    /// `sky.color`: radiação do céu em HDR.
    pub sky_color: ColorTarget,
    /// `sky.irradiance`: média 1×1 do céu (sem LUT; SPEC-ATMOSFERA §3).
    pub sky_irradiance: ColorTarget,
    /// `hdr.direct`/`hdr.ambient`/`hdr.dof`/`hdr.bloom`/`hdr.sharp`: a mesma alocação.
    pub hdr: ColorTarget,
    /// `ldr.linear`: destino do `tonemap` (sRGB 8-bit com dither, W36) e fonte do `encode`.
    pub ldr: ColorTarget,
    pub bytes: u64,
}

impl FrameTargets {
    pub fn new(gpu: &mut GpuContext, width: u32, height: u32) -> Self {
        Self::new_with_display(gpu, width, height, width, height)
    }

    /// Aloca o GBuffer e buffers intermediários em `(width, height)` e o destino `ldr` na resolução
    /// de exibição `(display_width, display_height)` para upscale temporal antes do tonemap.
    pub fn new_with_display(gpu: &mut GpuContext, width: u32, height: u32, display_width: u32, display_height: u32) -> Self {
        let width = width.max(1);
        let height = height.max(1);
        let display_width = display_width.max(1);
        let display_height = display_height.max(1);
        let sample_attachment = wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC;
        let gbuffer_albedo = ColorTarget::new(gpu, "gbuffer.albedo", GBUFFER_ALBEDO_FORMAT, width, height, sample_attachment);
        let gbuffer_normal_rough = ColorTarget::new(gpu, "gbuffer.normalRough", GBUFFER_NORMAL_ROUGH_FORMAT, width, height, sample_attachment);
        let gbuffer_material = ColorTarget::new(gpu, "gbuffer.material", GBUFFER_MATERIAL_FORMAT, width, height, sample_attachment);
        let gbuffer_ext = ColorTarget::new(gpu, "gbuffer.ext", GBUFFER_EXT_FORMAT, width, height, sample_attachment);
        let gbuffer_geom_normal = ColorTarget::new(gpu, "gbuffer.geomNormal", GBUFFER_GEOM_NORMAL_FORMAT, width, height, sample_attachment);
        let gbuffer_velocity = ColorTarget::new(gpu, "gbuffer.velocity", GBUFFER_VELOCITY_FORMAT, width, height, sample_attachment);
        let sky_color = ColorTarget::new(gpu, "sky.color", HDR_FORMAT, width, height, sample_attachment);
        // Sem `RENDER_ATTACHMENT`: o 1×1 é preenchido por transferência de fila (fallback analítico)
        // ou por um compute 1×1 do céu físico (W20a). `STORAGE_BINDING` é o alvo do compute.
        let sky_irradiance = ColorTarget::new(
            gpu,
            "sky.irradiance",
            SKY_IRRADIANCE_FORMAT,
            SKY_IRRADIANCE_SIDE,
            SKY_IRRADIANCE_SIDE,
            wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::STORAGE_BINDING,
        );
        let hdr = ColorTarget::new(
            gpu,
            "hdr",
            HDR_FORMAT,
            width,
            height,
            sample_attachment | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::STORAGE_BINDING,
        );
        let ldr = ColorTarget::new(gpu, "ldr.linear", LDR_FORMAT, display_width, display_height, sample_attachment);
        let gbuffer_depth = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("gbuffer.depth"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: GBUFFER_DEPTH_FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        gpu.account_texture(GBUFFER_DEPTH_FORMAT, width, height);
        let gbuffer_depth_view = gbuffer_depth.create_view(&wgpu::TextureViewDescriptor::default());
        let ground_project_depth = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("gbuffer.depth.project"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: GBUFFER_DEPTH_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        gpu.account_texture(GBUFFER_DEPTH_FORMAT, width, height);
        let ground_project_depth_view = ground_project_depth.create_view(&wgpu::TextureViewDescriptor::default());
        let pixels = u64::from(width) * u64::from(height);
        let display_pixels = u64::from(display_width) * u64::from(display_height);
        // 4 (albedo) + 8 (normalRough) + 4 (material) + 4 (ext) + 4 (geomNormal) + 4 (velocity) = 28 B de cor,
        // + sky.color e hdr (8 B cada) + ldr na saída (4 B) + profundidade (4 B) + cópia da profundidade do projeto (4 B, F2.8) + irradiância 1×1.
        let bytes = pixels * (4 + 8 + 4 + 4 + 4 + 4)
            + pixels * 8 * 2
            + display_pixels * 4
            + u64::from(SKY_IRRADIANCE_SIDE) * u64::from(SKY_IRRADIANCE_SIDE) * 16
            + pixels * 4 * 2;
        Self {
            width,
            height,
            gbuffer_albedo,
            gbuffer_normal_rough,
            gbuffer_material,
            gbuffer_ext,
            gbuffer_geom_normal,
            gbuffer_velocity,
            gbuffer_depth,
            gbuffer_depth_view,
            ground_project_depth,
            ground_project_depth_view,
            sky_color,
            sky_irradiance,
            hdr,
            ldr,
            bytes,
        }
    }

    /// Profundidade de limpeza (reverse-Z: far).
    #[must_use]
    pub fn depth_clear() -> f32 {
        DEPTH_CLEAR_REVERSE_Z
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gbuffer_de_albedo_e_srgb_de_8_bits() {
        // M1: a spec pede sRGB 8-bit; 4 B/px, com encode/decode do hardware.
        assert_eq!(GBUFFER_ALBEDO_FORMAT, wgpu::TextureFormat::Rgba8UnormSrgb);
        assert!(GBUFFER_ALBEDO_FORMAT.is_srgb());
        assert_eq!(GBUFFER_ALBEDO_FORMAT.block_copy_size(None), Some(4));
    }

    #[test]
    fn formatos_do_gbuffer_v2_tem_os_bytes_da_spec() {
        assert_eq!(GBUFFER_NORMAL_ROUGH_FORMAT, wgpu::TextureFormat::Rgba16Float);
        assert_eq!(GBUFFER_MATERIAL_FORMAT, wgpu::TextureFormat::Rgba8Unorm);
        assert_eq!(GBUFFER_EXT_FORMAT, wgpu::TextureFormat::Rgba8Unorm);
        assert_eq!(GBUFFER_GEOM_NORMAL_FORMAT, wgpu::TextureFormat::Rg16Float);
        assert_eq!(GBUFFER_VELOCITY_FORMAT, wgpu::TextureFormat::Rg16Float);
        let sizes: Vec<Option<u32>> = GBUFFER_COLOR_FORMATS.iter().map(|format| format.block_copy_size(None)).collect();
        assert_eq!(sizes, vec![Some(4), Some(8), Some(4), Some(4), Some(4), Some(4)]);
        let total: u32 = sizes.iter().map(|size| size.unwrap()).sum();
        assert_eq!(total, 28, "GBuffer v3: 28 B ≤ 32 B por amostra");
    }

    #[test]
    fn irradiancia_do_ceu_cabe_em_um_texel_de_16_bytes() {
        // M3: 1×1 Rgba32Float escrito por transfer, sem render pass extra.
        assert_eq!(SKY_IRRADIANCE_FORMAT.block_copy_size(None), Some(16));
        assert_eq!(
            crate::gpu::texture_bytes_for(SKY_IRRADIANCE_FORMAT, SKY_IRRADIANCE_SIDE, SKY_IRRADIANCE_SIDE),
            16
        );
    }
}

#[cfg(test)]
mod byte_cost_tests {
    use super::*;

    /// O mesmo cálculo da validação do wgpu: cada alvo alinhado e somado pelo seu custo. Pega na CPU o erro
    /// "total number of bytes per sample in color attachments exceeds the limit", que antes só aparecia na GPU.
    #[test]
    fn alvos_do_gbuffer_cabem_no_limite_pedido_ao_dispositivo() {
        let total = GBUFFER_COLOR_FORMATS.iter().fold(0u32, |sum, format| {
            let align = format.target_component_alignment().expect("formato de alvo");
            sum.next_multiple_of(align) + format.target_pixel_byte_cost().expect("formato de alvo")
        });
        assert_eq!(total, GBUFFER_BYTES_PER_SAMPLE);
        let adapter = wgpu::Limits {
            max_color_attachment_bytes_per_sample: 128,
            ..wgpu::Limits::default()
        };
        assert!(total <= crate::gpu::raster_limits(&adapter).max_color_attachment_bytes_per_sample);
        // Adaptador no mínimo do padrão: nunca pede mais do que ele oferece.
        assert_eq!(crate::gpu::raster_limits(&wgpu::Limits::default()).max_color_attachment_bytes_per_sample, 32);
    }
}
