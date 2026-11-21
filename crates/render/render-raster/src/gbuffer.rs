//! Alvos do frame graph: GBuffer, céu, HDR, LDR e a irradiância média do céu.
//!
//! Formatos e usos seguem os nós de `render-frame-graph.json`: o GBuffer escreve cor/normal/
//! profundidade; `sky-atmosphere` escreve `sky.color`/`sky.irradiance`; a luz direta e o ambiente
//! escrevem HDR; `tonemap` escreve `ldr.linear`; `encode` lê o LDR fora do frame time.
//!
//! **Cor do GBuffer (M1/F1.10):** o alvo é `Rgba8UnormSrgb`. O fragmento escreve o albedo linear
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

/// Formato do GBuffer de albedo: sRGB 8-bit, encode na escrita e decode na leitura (DV-11).
pub const GBUFFER_COLOR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8UnormSrgb;
/// Formato do GBuffer de normal (`xyz` em `[0,1]`, `w` = rugosidade).
pub const GBUFFER_NORMAL_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
/// Formato da profundidade (reverse-Z, `d = 0` no far).
pub const GBUFFER_DEPTH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Depth32Float;
/// Formato HDR do céu e da iluminação.
pub const HDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// Formato do `sky.irradiance`: 1×1 em `Rgba32Float`, escrito por `queue.write_texture` (sem
/// segundo render pass — M3/F1.10). 16 B no total; a precisão `f32` evita conversão para `f16`.
pub const SKY_IRRADIANCE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba32Float;
/// Formato do `ldr.linear` consumido pelo `encode` (8-bit linear, sem OETF — o encode aplica sRGB).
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
    fn new(gpu: &mut GpuContext, label: &str, format: wgpu::TextureFormat, width: u32, height: u32, usage: wgpu::TextureUsages) -> Self {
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
    /// `gbuffer.color`: albedo sRGB 8-bit (`Rgba8UnormSrgb`); decode na leitura.
    pub gbuffer_color: ColorTarget,
    /// `gbuffer.normal`: normal em `[0,1]` + rugosidade em `w`.
    pub gbuffer_normal: ColorTarget,
    /// `gbuffer.depth`: `Depth32Float` reverse-Z.
    pub gbuffer_depth: wgpu::Texture,
    pub gbuffer_depth_view: wgpu::TextureView,
    /// `sky.color`: radiação do céu em HDR.
    pub sky_color: ColorTarget,
    /// `sky.irradiance`: média 1×1 do céu (sem LUT; SPEC-ATMOSFERA §3).
    pub sky_irradiance: ColorTarget,
    /// `hdr.direct`/`hdr.ambient`/`hdr.dof`/`hdr.bloom`/`hdr.sharp`: a mesma alocação.
    pub hdr: ColorTarget,
    /// `ldr.linear`: destino do `tonemap` e fonte do `encode`.
    pub ldr: ColorTarget,
    pub bytes: u64,
}

impl FrameTargets {
    pub fn new(gpu: &mut GpuContext, width: u32, height: u32) -> Self {
        let width = width.max(1);
        let height = height.max(1);
        let sample_attachment = wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC;
        let gbuffer_color = ColorTarget::new(gpu, "gbuffer.color", GBUFFER_COLOR_FORMAT, width, height, sample_attachment);
        let gbuffer_normal = ColorTarget::new(gpu, "gbuffer.normal", GBUFFER_NORMAL_FORMAT, width, height, sample_attachment);
        let sky_color = ColorTarget::new(gpu, "sky.color", HDR_FORMAT, width, height, sample_attachment);
        // Sem `RENDER_ATTACHMENT`: o 1×1 é preenchido por transferência de fila, não por passe.
        let sky_irradiance = ColorTarget::new(
            gpu,
            "sky.irradiance",
            SKY_IRRADIANCE_FORMAT,
            SKY_IRRADIANCE_SIDE,
            SKY_IRRADIANCE_SIDE,
            wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        );
        let hdr = ColorTarget::new(gpu, "hdr", HDR_FORMAT, width, height, sample_attachment);
        let ldr = ColorTarget::new(gpu, "ldr.linear", LDR_FORMAT, width, height, sample_attachment);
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
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        gpu.account_texture(GBUFFER_DEPTH_FORMAT, width, height);
        let gbuffer_depth_view = gbuffer_depth.create_view(&wgpu::TextureViewDescriptor::default());
        let bytes = u64::from(width) * u64::from(height) * 4 * 3
            + u64::from(width) * u64::from(height) * 8 * 2
            + u64::from(SKY_IRRADIANCE_SIDE) * u64::from(SKY_IRRADIANCE_SIDE) * 16
            + u64::from(width) * u64::from(height) * 4;
        Self {
            width,
            height,
            gbuffer_color,
            gbuffer_normal,
            gbuffer_depth,
            gbuffer_depth_view,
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
    fn gbuffer_de_cor_e_srgb_de_8_bits() {
        // M1: a spec pede sRGB 8-bit; 4 B/px, com encode/decode do hardware.
        assert_eq!(GBUFFER_COLOR_FORMAT, wgpu::TextureFormat::Rgba8UnormSrgb);
        assert!(GBUFFER_COLOR_FORMAT.is_srgb());
        assert_eq!(GBUFFER_COLOR_FORMAT.block_copy_size(None), Some(4));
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
