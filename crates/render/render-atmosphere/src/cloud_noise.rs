//! Texturas de ruído das nuvens na GPU (W28-N1): forma 128³, detalhe 32³ e curl 128².
//!
//! Os dados vêm de [`crate::cloud_noise_cpu`] (mesma matemática da referência em CPU), são enviados
//! **uma vez** por [`CloudNoise::new`] e ficam prontos para o `clouds.wgsl` da N3. As três texturas
//! são periódicas (período 1,0 em coordenadas normalizadas) e o sampler usa `address_mode = repeat`
//! com filtro trilinear — repetir o domínio não deixa costura. Produção usa
//! [`CloudNoise::from_fields`] com os volumes lidos do cache em disco (W41).
//!
//! | Textura | Dimensão | Formato | Bytes |
//! |---|---|---|---|
//! | forma | 3D `128³` | `Rgba8Unorm` | 8 388 608 |
//! | detalhe | 3D `32³` | `Rgba8Unorm` | 131 072 |
//! | curl | 2D `128²` | `Rg8Snorm` | 32 768 |
//!
//! Grupo de bindings: **2** (o 0 é o uniforme do quadro e o 1 as saídas de `clouds.wgsl`), com
//! `0/1` = forma/detalhe (`texture_3d<f32>`), `2` = curl (`texture_2d<f32>`) e `3` = sampler
//! `Filtering`. O shader [`CLOUD_NOISE_WGSL`] expõe `sample_cloud_shape` / `sample_cloud_detail` /
//! `sample_cloud_curl`. A densidade da N3 (`clouds.wgsl`) concatena este módulo e amostra os três.

use crate::cloud_noise_cpu as cpu;

/// Shader de amostragem do ruído (concatenado ao `clouds.wgsl` pela N3).
pub const CLOUD_NOISE_WGSL: &str = include_str!("shaders/cloud_noise.wgsl");

/// Índice do grupo de bindings do ruído (o 0 é o quadro e o 1 as saídas das nuvens).
pub const CLOUD_NOISE_BIND_GROUP: u32 = 2;

/// Formato da textura de forma (R = Perlin-Worley; G/B/A = Worley).
pub const CLOUD_SHAPE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
/// Formato da textura de detalhe (R/G/B = Worley; A = 1).
pub const CLOUD_DETAIL_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
/// Formato da textura de curl (signed normalized, 2 bytes por texel).
pub const CLOUD_CURL_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rg8Snorm;

/// Texturas de ruído das nuvens, o sampler periódico e o grupo de bindings já montado.
pub struct CloudNoise {
    _shape: wgpu::Texture,
    shape_view: wgpu::TextureView,
    _detail: wgpu::Texture,
    detail_view: wgpu::TextureView,
    _curl: wgpu::Texture,
    curl_view: wgpu::TextureView,
    _sampler: wgpu::Sampler,
    bind_group_layout: wgpu::BindGroupLayout,
    bind_group: wgpu::BindGroup,
}

impl CloudNoise {
    /// Gera a forma, o detalhe e o curl em CPU, envia para a GPU (uma vez) e monta o bind group.
    ///
    /// Os volumes vêm de [`cpu::production_fields`] (gerados uma única vez por processo e
    /// compartilhados com a referência em CPU). Custo de boot documentado em
    /// [`cpu::generate_shape`]: ~1,8 s e ~8 MiB.
    ///
    /// Produção usa [`Self::from_fields`] com os campos carregados do cache em disco (W41); esta
    /// porta fica para os testes de GPU e ferramentas que aceitam o custo de geração.
    #[must_use]
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        Self::from_fields(device, queue, cpu::production_fields())
    }

    /// Igual a [`Self::new`], mas com os volumes já prontos (cache em disco ou geração assíncrona).
    #[must_use]
    pub fn from_fields(device: &wgpu::Device, queue: &wgpu::Queue, fields: &cpu::CloudNoiseFields) -> Self {
        let shape = create_texture_3d(device, "hestia.clouds.shape", cpu::SHAPE_SIZE, CLOUD_SHAPE_FORMAT);
        let detail = create_texture_3d(device, "hestia.clouds.detail", cpu::DETAIL_SIZE, CLOUD_DETAIL_FORMAT);
        let curl = create_texture_2d(device, "hestia.clouds.curl", cpu::CURL_SIZE, CLOUD_CURL_FORMAT);
        upload_3d(queue, &shape, cpu::SHAPE_SIZE, 4, &fields.shape);
        upload_3d(queue, &detail, cpu::DETAIL_SIZE, 4, &fields.detail);
        upload_2d(queue, &curl, cpu::CURL_SIZE, 2, &fields.curl);

        let shape_view = shape.create_view(&wgpu::TextureViewDescriptor {
            label: Some("hestia.clouds.shape"),
            dimension: Some(wgpu::TextureViewDimension::D3),
            ..Default::default()
        });
        let detail_view = detail.create_view(&wgpu::TextureViewDescriptor {
            label: Some("hestia.clouds.detail"),
            dimension: Some(wgpu::TextureViewDimension::D3),
            ..Default::default()
        });
        let curl_view = curl.create_view(&wgpu::TextureViewDescriptor::default());

        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.clouds.noise"),
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::Repeat,
            address_mode_w: wgpu::AddressMode::Repeat,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });

        let compute = wgpu::ShaderStages::COMPUTE;
        let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.clouds.noise"),
            entries: &[
                sampled_texture(0, wgpu::TextureViewDimension::D3, compute),
                sampled_texture(1, wgpu::TextureViewDimension::D3, compute),
                sampled_texture(2, wgpu::TextureViewDimension::D2, compute),
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: compute,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.clouds.noise"),
            layout: &bind_group_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&shape_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&detail_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&curl_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
            ],
        });

        Self {
            _shape: shape,
            shape_view,
            _detail: detail,
            detail_view,
            _curl: curl,
            curl_view,
            _sampler: sampler,
            bind_group_layout,
            bind_group,
        }
    }

    /// Bytes de VRAM das três texturas (contabilidade do frame graph).
    #[must_use]
    pub const fn texture_bytes() -> u64 {
        let shape = (cpu::SHAPE_SIZE as u64) * (cpu::SHAPE_SIZE as u64) * (cpu::SHAPE_SIZE as u64) * 4;
        let detail = (cpu::DETAIL_SIZE as u64) * (cpu::DETAIL_SIZE as u64) * (cpu::DETAIL_SIZE as u64) * 4;
        let curl = (cpu::CURL_SIZE as u64) * (cpu::CURL_SIZE as u64) * 2;
        shape + detail + curl
    }

    /// View da forma (`Rgba8Unorm`, D3).
    #[must_use]
    pub fn shape_view(&self) -> &wgpu::TextureView {
        &self.shape_view
    }

    /// View do detalhe (`Rgba8Unorm`, D3).
    #[must_use]
    pub fn detail_view(&self) -> &wgpu::TextureView {
        &self.detail_view
    }

    /// View do curl (`Rg8Snorm`, D2).
    #[must_use]
    pub fn curl_view(&self) -> &wgpu::TextureView {
        &self.curl_view
    }

    /// Layout do grupo 2 (o `clouds.wgsl` da N3 o usa no pipeline layout).
    #[must_use]
    pub fn bind_group_layout(&self) -> &wgpu::BindGroupLayout {
        &self.bind_group_layout
    }

    /// Grupo de bindings pronto para `set_bind_group(2, ...)` no compute das nuvens.
    #[must_use]
    pub fn bind_group(&self) -> &wgpu::BindGroup {
        &self.bind_group
    }
}

fn sampled_texture(binding: u32, view_dimension: wgpu::TextureViewDimension, stages: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: stages,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension,
            multisampled: false,
        },
        count: None,
    }
}

fn create_texture_3d(device: &wgpu::Device, label: &str, size: u32, format: wgpu::TextureFormat) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: size,
            height: size,
            depth_or_array_layers: size,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D3,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    })
}

fn create_texture_2d(device: &wgpu::Device, label: &str, size: u32, format: wgpu::TextureFormat) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: size,
            height: size,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    })
}

/// Envia um volume `size³` com `texel_bytes` por texel, alinhando a linha ao mínimo do wgpu (256 B).
fn upload_3d(queue: &wgpu::Queue, texture: &wgpu::Texture, size: u32, texel_bytes: u32, data: &[u8]) {
    let row_bytes = size * texel_bytes;
    let pitch = row_bytes.div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT) * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let mut padded = vec![0u8; pitch as usize * size as usize * size as usize];
    if pitch == row_bytes {
        padded.copy_from_slice(data);
    } else {
        for image in 0..size as usize {
            for row in 0..size as usize {
                let source = (image * size as usize + row) * row_bytes as usize;
                let target = (image * size as usize + row) * pitch as usize;
                padded[target..target + row_bytes as usize].copy_from_slice(&data[source..source + row_bytes as usize]);
            }
        }
    }
    queue.write_texture(
        texture.as_image_copy(),
        &padded,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(pitch),
            rows_per_image: Some(size),
        },
        wgpu::Extent3d {
            width: size,
            height: size,
            depth_or_array_layers: size,
        },
    );
}

/// Envia uma imagem `size²` com `texel_bytes` por texel (linha alinhada a 256 B).
fn upload_2d(queue: &wgpu::Queue, texture: &wgpu::Texture, size: u32, texel_bytes: u32, data: &[u8]) {
    let row_bytes = size * texel_bytes;
    let pitch = row_bytes.div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT) * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let mut padded = vec![0u8; pitch as usize * size as usize];
    if pitch == row_bytes {
        padded.copy_from_slice(data);
    } else {
        for row in 0..size as usize {
            let source = row * row_bytes as usize;
            let target = row * pitch as usize;
            padded[target..target + row_bytes as usize].copy_from_slice(&data[source..source + row_bytes as usize]);
        }
    }
    queue.write_texture(
        texture.as_image_copy(),
        &padded,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(pitch),
            rows_per_image: Some(size),
        },
        wgpu::Extent3d {
            width: size,
            height: size,
            depth_or_array_layers: 1,
        },
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Bytes exatos das três texturas (128³·4 + 32³·4 + 128²·2 = 8 552 448).
    #[test]
    fn texturas_somam_os_bytes_dos_formatos() {
        assert_eq!(CloudNoise::texture_bytes(), 8_552_448);
        assert_eq!(CloudNoise::texture_bytes(), 8_388_608 + 131_072 + 32_768);
    }

    /// O grupo do ruído é o 2 (o 0 é o quadro e o 1 as saídas), sem colisão com `clouds.wgsl`.
    #[test]
    fn grupo_de_bindings_e_o_depois_das_saidas() {
        assert_eq!(CLOUD_NOISE_BIND_GROUP, 2);
        assert_eq!(cpu::SHAPE_SIZE, 128);
        assert_eq!(cpu::DETAIL_SIZE, 32);
        assert_eq!(cpu::CURL_SIZE, 128);
        assert_eq!(CLOUD_SHAPE_FORMAT, wgpu::TextureFormat::Rgba8Unorm);
        assert_eq!(CLOUD_DETAIL_FORMAT, wgpu::TextureFormat::Rgba8Unorm);
        assert_eq!(CLOUD_CURL_FORMAT, wgpu::TextureFormat::Rg8Snorm);
    }
}
