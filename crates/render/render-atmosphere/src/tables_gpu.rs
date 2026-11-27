//! Geração em compute das tabelas da atmosfera física (E6b).
//!
//! Cinco shaders novos, todos validados por `naga` na CPU (testes deste módulo) e executados uma
//! única vez em [`AtmosTables::build`]:
//!
//! | Tabela | Dimensões | Formato | Shader |
//! |---|---|---|---|
//! | transmitância | 256×64 | `Rgba16Float` (2D) | `cs_transmittance` |
//! | espalhamento Rayleigh | 32×65×8 (`μ_s × μ × ν`) | `Rgba16Float` (2D em camadas) | `cs_inscatter` |
//! | espalhamento Mie | 32×65×8 (`μ_s × μ × ν`) | `Rgba16Float` (2D em camadas) | `cs_inscatter` |
//! | múltiplo 4D reduzido | 8×12×8×4 (`r × μ × μ_s × ν_p`) | storage `vec4` | `cs_tg`, `cs_order1`, `cs_e1`, `cs_sphere2..4`, `cs_ray2..4`, `cs_e2..4` |
//! | irradiância | 64×16 (`μ_s × altitude`) | `Rgba32Float` (2D) | `cs_irradiance` |
//! | céu múltiplo | 32×65×8 (`μ_s × μ × ν`) | `Rgba16Float` (2D em camadas) | `cs_skyview` |
//!
//! O espalhamento simples é guardado **sem a fase** (Rayleigh e Mie separados; a fase é aplicada
//! por pixel em `fs_sky`, `SPEC-ATMOSFERA-V2 §2.4`) e o eixo μ tem um warp que concentra os nodos
//! no horizonte (ficha W18d). A referência é o crate em CPU (`bruneton_cpu` + `multiplo`); a grade
//! 4D da GPU é reduzida em relação à da CPU (8×12×8×4 contra 12×20×12×8), o que se paga em boot,
//! não em frame time. Nenhuma nuvem/névoa/IBL entra aqui (outras frentes).

use crate::gpu_params as p;

/// Constantes e geometria compartilhadas pelos shaders (concatenadas antes de cada módulo).
pub const ATMOS_COMMON_WGSL: &str = include_str!("shaders/atmos_common.wgsl");
/// Geração da LUT de transmitância.
pub const TRANSMITTANCE_WGSL: &str = include_str!("shaders/atmos_transmittance.wgsl");
/// Espalhamento simples na altitude dos olhos.
pub const SCATTER_WGSL: &str = include_str!("shaders/atmos_scatter.wgsl");
/// Recorrência do múltiplo espalhamento.
pub const MULTIPLE_WGSL: &str = include_str!("shaders/atmos_multiple.wgsl");
/// Combinação (céu) e irradiância.
pub const COMBINE_WGSL: &str = include_str!("shaders/atmos_combine.wgsl");

/// Fonte completa de um módulo WGSL (constantes da atmosfera + o módulo).
#[must_use]
pub fn wgsl_source(main: &str) -> String {
    format!("{ATMOS_COMMON_WGSL}\n{main}")
}

fn tex_2d(device: &wgpu::Device, label: &str, width: u32, height: u32, format: wgpu::TextureFormat) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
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
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    })
}

fn tex_2d_array(device: &wgpu::Device, label: &str, width: u32, height: u32, layers: u32, format: wgpu::TextureFormat) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: layers,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    })
}

fn view_2d(texture: &wgpu::Texture) -> wgpu::TextureView {
    texture.create_view(&wgpu::TextureViewDescriptor::default())
}

fn view_2d_array(texture: &wgpu::Texture) -> wgpu::TextureView {
    texture.create_view(&wgpu::TextureViewDescriptor {
        label: Some("hestia.atmos.array"),
        dimension: Some(wgpu::TextureViewDimension::D2Array),
        ..Default::default()
    })
}

fn storage_texture(
    binding: u32,
    view_dimension: wgpu::TextureViewDimension,
    format: wgpu::TextureFormat,
    stages: wgpu::ShaderStages,
) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: stages,
        ty: wgpu::BindingType::StorageTexture {
            access: wgpu::StorageTextureAccess::WriteOnly,
            format,
            view_dimension,
        },
        count: None,
    }
}

fn sampled_texture(binding: u32, view_dimension: wgpu::TextureViewDimension, filterable: bool, stages: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: stages,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable },
            view_dimension,
            multisampled: false,
        },
        count: None,
    }
}

fn storage_buffer(binding: u32, read_only: bool, stages: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: stages,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn sampler_entry(binding: u32, stages: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: stages,
        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        count: None,
    }
}

fn shader_module(device: &wgpu::Device, label: &str, main: &str) -> wgpu::ShaderModule {
    device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(label),
        source: wgpu::ShaderSource::Wgsl(wgsl_source(main).into()),
    })
}

fn layout(device: &wgpu::Device, label: &str, entries: &[wgpu::BindGroupLayoutEntry]) -> wgpu::BindGroupLayout {
    device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some(label), entries })
}

fn pipeline_layout(device: &wgpu::Device, label: &str, bind_group_layouts: &[&wgpu::BindGroupLayout]) -> wgpu::PipelineLayout {
    let layouts: Vec<Option<&wgpu::BindGroupLayout>> = bind_group_layouts.iter().map(|layout| Some(*layout)).collect();
    device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some(label),
        bind_group_layouts: &layouts,
        immediate_size: 0,
    })
}

fn compute(
    device: &wgpu::Device,
    label: &str,
    module: &wgpu::ShaderModule,
    layout: &wgpu::PipelineLayout,
    entry: &str,
    cache: Option<&wgpu::PipelineCache>,
) -> wgpu::ComputePipeline {
    device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some(label),
        layout: Some(layout),
        module,
        entry_point: Some(entry),
        compilation_options: wgpu::PipelineCompilationOptions::default(),
        cache,
    })
}

/// Tabelas da atmosfera em GPU (donas das texturas e buffers; o [`crate::sky_gpu::SkyGpu`] as lê).
pub struct AtmosTables {
    transmittance: wgpu::Texture,
    transmittance_view: wgpu::TextureView,
    rayleigh: wgpu::Texture,
    rayleigh_view: wgpu::TextureView,
    mie: wgpu::Texture,
    mie_view: wgpu::TextureView,
    irradiance: wgpu::Texture,
    irradiance_view: wgpu::TextureView,
    sky_multi: wgpu::Texture,
    sky_multi_view: wgpu::TextureView,
    tab4: wgpu::Buffer,
    e_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
}

impl AtmosTables {
    /// Gera todas as tabelas (uma vez; o custo é de boot, não de frame).
    ///
    /// # Panics
    /// Se `p::MULT_*`/dimensões deixarem de caber nos limites de GPU (nunca em `Limits::default`).
    #[must_use]
    pub fn build(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        Self::build_with_cache(device, queue, None)
    }

    /// Igual a [`Self::build`], reaproveitando o cache de pipelines do Vulkan (W43) quando existe.
    ///
    /// # Panics
    /// Se `p::MULT_*`/dimensões deixarem de caber nos limites de GPU (nunca em `Limits::default`).
    #[must_use]
    pub fn build_with_cache(device: &wgpu::Device, queue: &wgpu::Queue, cache: Option<&wgpu::PipelineCache>) -> Self {
        let transmittance = tex_2d(
            device,
            "hestia.atmos.transmittance",
            p::TRANSMITTANCE_WIDTH as u32,
            p::TRANSMITTANCE_HEIGHT as u32,
            wgpu::TextureFormat::Rgba16Float,
        );
        let rayleigh = tex_2d_array(
            device,
            "hestia.atmos.rayleigh",
            p::SCATTER_MU_S as u32,
            p::SCATTER_MU as u32,
            p::SCATTER_NU as u32,
            wgpu::TextureFormat::Rgba16Float,
        );
        let mie = tex_2d_array(
            device,
            "hestia.atmos.mie",
            p::SCATTER_MU_S as u32,
            p::SCATTER_MU as u32,
            p::SCATTER_NU as u32,
            wgpu::TextureFormat::Rgba16Float,
        );
        let irradiance = tex_2d(
            device,
            "hestia.atmos.irradiance",
            p::IRRADIANCE_WIDTH as u32,
            p::IRRADIANCE_HEIGHT as u32,
            wgpu::TextureFormat::Rgba32Float,
        );
        let sky_multi = tex_2d_array(
            device,
            "hestia.atmos.sky_multi",
            p::SCATTER_MU_S as u32,
            p::SCATTER_MU as u32,
            p::SCATTER_NU as u32,
            wgpu::TextureFormat::Rgba16Float,
        );
        let transmittance_view = view_2d(&transmittance);
        let rayleigh_view = view_2d_array(&rayleigh);
        let mie_view = view_2d_array(&mie);
        let irradiance_view = view_2d(&irradiance);
        let sky_multi_view = view_2d_array(&sky_multi);

        let tab4 = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.atmos.tab4"),
            size: (15 * p::MULT_LEN * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let e_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.atmos.e"),
            size: ((p::ORDERS_MAX + 1) * p::E_LEN * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let tg_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.atmos.tg"),
            size: (p::TG_LEN * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("hestia.atmos.sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });

        let compute_stage = wgpu::ShaderStages::COMPUTE;
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("hestia.atmos.tables"),
        });

        // 1) Transmitância 256×64.
        {
            let module = shader_module(device, "hestia.atmos.transmittance", TRANSMITTANCE_WGSL);
            let bind_layout = layout(
                device,
                "hestia.atmos.transmittance",
                &[storage_texture(
                    0,
                    wgpu::TextureViewDimension::D2,
                    wgpu::TextureFormat::Rgba16Float,
                    compute_stage,
                )],
            );
            let pipeline_layout = pipeline_layout(device, "hestia.atmos.transmittance", &[&bind_layout]);
            let pipeline = compute(device, "hestia.atmos.transmittance", &module, &pipeline_layout, "cs_transmittance", cache);
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.atmos.transmittance"),
                layout: &bind_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&transmittance_view),
                }],
            });
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("atmos-transmittance"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&pipeline);
            pass.set_bind_group(0, &bind, &[]);
            let threads = (p::TRANSMITTANCE_WIDTH * p::TRANSMITTANCE_HEIGHT) as u32;
            pass.dispatch_workgroups(threads.div_ceil(64), 1, 1);
        }

        // 2) Espalhamento simples (μ_s × μ × ν) na altitude dos olhos.
        {
            let module = shader_module(device, "hestia.atmos.scatter", SCATTER_WGSL);
            let bind_layout = layout(
                device,
                "hestia.atmos.scatter",
                &[
                    sampled_texture(0, wgpu::TextureViewDimension::D2, true, compute_stage),
                    sampler_entry(1, compute_stage),
                    storage_texture(2, wgpu::TextureViewDimension::D2Array, wgpu::TextureFormat::Rgba16Float, compute_stage),
                    storage_texture(3, wgpu::TextureViewDimension::D2Array, wgpu::TextureFormat::Rgba16Float, compute_stage),
                ],
            );
            let pipeline_layout = pipeline_layout(device, "hestia.atmos.scatter", &[&bind_layout]);
            let pipeline = compute(device, "hestia.atmos.scatter", &module, &pipeline_layout, "cs_inscatter", cache);
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.atmos.scatter"),
                layout: &bind_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&transmittance_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::Sampler(&sampler),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&rayleigh_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&mie_view),
                    },
                ],
            });
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("atmos-scatter"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&pipeline);
            pass.set_bind_group(0, &bind, &[]);
            let threads = (p::SCATTER_MU_S * p::SCATTER_MU * p::SCATTER_NU) as u32;
            pass.dispatch_workgroups(threads.div_ceil(64), 1, 1);
        }

        // 3) Múltiplo espalhamento: 1 ordem 1 + 3 ordens (esfera → raio → irradiância).
        {
            let module = shader_module(device, "hestia.atmos.multiple", MULTIPLE_WGSL);
            let bind_layout = layout(
                device,
                "hestia.atmos.multiple",
                &[
                    sampled_texture(0, wgpu::TextureViewDimension::D2, true, compute_stage),
                    sampler_entry(1, compute_stage),
                    storage_buffer(2, false, compute_stage),
                    storage_buffer(3, false, compute_stage),
                    storage_buffer(4, false, compute_stage),
                ],
            );
            let pipeline_layout = pipeline_layout(device, "hestia.atmos.multiple", &[&bind_layout]);
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.atmos.multiple"),
                layout: &bind_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&transmittance_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: wgpu::BindingResource::Sampler(&sampler),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: tab4.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: e_buf.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: tg_buf.as_entire_binding(),
                    },
                ],
            });
            let len4 = p::MULT_LEN as u32;
            let e_len = p::E_LEN as u32;
            let tg_len = p::TG_LEN as u32;
            let passos: [(&str, u32); 12] = [
                ("cs_tg", tg_len.div_ceil(64)),
                ("cs_order1", len4.div_ceil(64)),
                ("cs_e1", e_len.div_ceil(64)),
                ("cs_sphere2", len4.div_ceil(64)),
                ("cs_ray2", len4.div_ceil(64)),
                ("cs_e2", e_len.div_ceil(64)),
                ("cs_sphere3", len4.div_ceil(64)),
                ("cs_ray3", len4.div_ceil(64)),
                ("cs_e3", e_len.div_ceil(64)),
                ("cs_sphere4", len4.div_ceil(64)),
                ("cs_ray4", len4.div_ceil(64)),
                ("cs_e4", e_len.div_ceil(64)),
            ];
            for (entry, groups) in passos {
                let pipeline = compute(device, entry, &module, &pipeline_layout, entry, cache);
                let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some(entry),
                    timestamp_writes: None,
                });
                pass.set_pipeline(&pipeline);
                pass.set_bind_group(0, &bind, &[]);
                pass.dispatch_workgroups(groups, 1, 1);
            }
        }

        // 4) Céu combinado e irradiância.
        {
            let module = shader_module(device, "hestia.atmos.combine", COMBINE_WGSL);
            let bind_layout = layout(
                device,
                "hestia.atmos.combine",
                &[
                    storage_buffer(0, true, compute_stage),
                    storage_buffer(1, true, compute_stage),
                    storage_texture(2, wgpu::TextureViewDimension::D2Array, wgpu::TextureFormat::Rgba16Float, compute_stage),
                    storage_texture(3, wgpu::TextureViewDimension::D2, wgpu::TextureFormat::Rgba32Float, compute_stage),
                    sampled_texture(4, wgpu::TextureViewDimension::D2, true, compute_stage),
                    sampler_entry(5, compute_stage),
                ],
            );
            let pipeline_layout = pipeline_layout(device, "hestia.atmos.combine", &[&bind_layout]);
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("hestia.atmos.combine"),
                layout: &bind_layout,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: tab4.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: e_buf.as_entire_binding(),
                    },
                    wgpu::BindGroupEntry {
                        binding: 2,
                        resource: wgpu::BindingResource::TextureView(&sky_multi_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 3,
                        resource: wgpu::BindingResource::TextureView(&irradiance_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 4,
                        resource: wgpu::BindingResource::TextureView(&transmittance_view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 5,
                        resource: wgpu::BindingResource::Sampler(&sampler),
                    },
                ],
            });
            for (entry, threads) in [
                ("cs_skyview", (p::SCATTER_MU_S * p::SCATTER_MU * p::SCATTER_NU) as u32),
                ("cs_irradiance", (p::IRRADIANCE_WIDTH * p::IRRADIANCE_HEIGHT) as u32),
            ] {
                let pipeline = compute(device, entry, &module, &pipeline_layout, entry, cache);
                let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some(entry),
                    timestamp_writes: None,
                });
                pass.set_pipeline(&pipeline);
                pass.set_bind_group(0, &bind, &[]);
                pass.dispatch_workgroups(threads.div_ceil(64), 1, 1);
            }
        }

        queue.submit(Some(encoder.finish()));

        Self {
            transmittance,
            transmittance_view,
            rayleigh,
            rayleigh_view,
            mie,
            mie_view,
            irradiance,
            irradiance_view,
            sky_multi,
            sky_multi_view,
            tab4,
            e_buf,
            sampler,
        }
    }

    /// Textura da transmitância (2D, `Rgba16Float`), para o passe de céu e futuros consumidores.
    #[must_use]
    pub fn transmittance(&self) -> &wgpu::Texture {
        &self.transmittance
    }

    /// View da transmitância (2D).
    #[must_use]
    pub fn transmittance_view(&self) -> &wgpu::TextureView {
        &self.transmittance_view
    }

    /// Textura do espalhamento Rayleigh **sem fase** (2D em camadas `Rgba16Float`).
    #[must_use]
    pub fn rayleigh(&self) -> &wgpu::Texture {
        &self.rayleigh
    }

    /// View do espalhamento Rayleigh sem fase (2D em camadas).
    #[must_use]
    pub fn rayleigh_view(&self) -> &wgpu::TextureView {
        &self.rayleigh_view
    }

    /// Textura do espalhamento Mie **sem fase** (2D em camadas `Rgba16Float`).
    #[must_use]
    pub fn mie(&self) -> &wgpu::Texture {
        &self.mie
    }

    /// View do espalhamento Mie sem fase (2D em camadas).
    #[must_use]
    pub fn mie_view(&self) -> &wgpu::TextureView {
        &self.mie_view
    }

    /// Textura da irradiância (2D, `Rgba32Float`).
    #[must_use]
    pub fn irradiance(&self) -> &wgpu::Texture {
        &self.irradiance
    }

    /// View da irradiância (2D), para futuros consumidores (ambiente/IBL).
    #[must_use]
    pub fn irradiance_view(&self) -> &wgpu::TextureView {
        &self.irradiance_view
    }

    /// Textura do múltiplo espalhamento do céu (2D em camadas `Rgba16Float`).
    #[must_use]
    pub fn sky_multi(&self) -> &wgpu::Texture {
        &self.sky_multi
    }

    /// View do múltiplo espalhamento do céu (2D em camadas).
    #[must_use]
    pub fn sky_multi_view(&self) -> &wgpu::TextureView {
        &self.sky_multi_view
    }

    /// Sampler linear das LUTs filtráveis (transmitância).
    #[must_use]
    pub fn sampler(&self) -> &wgpu::Sampler {
        &self.sampler
    }

    pub(crate) fn e_buffer(&self) -> &wgpu::Buffer {
        &self.e_buf
    }

    /// Buffer da tabela 4D reduzida do múltiplo (15 blocos de `MULT_LEN` `vec4`), para futuros
    /// consumidores (aerial/IBL) e depuração.
    #[must_use]
    pub fn tab4(&self) -> &wgpu::Buffer {
        &self.tab4
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gpu_params::SkyUniform;
    use wgpu::naga::front::wgsl;
    use wgpu::naga::valid::{Capabilities, ValidationFlags, Validator};
    use wgpu::naga::{Module, TypeInner};

    fn validate(name: &str, main: &str) -> Module {
        let source = wgsl_source(main);
        let module = wgsl::parse_str(&source).unwrap_or_else(|error| panic!("{name}: parse WGSL falhou:\n{}", error.emit_to_string(&source)));
        Validator::new(ValidationFlags::all(), Capabilities::empty())
            .validate(&module)
            .unwrap_or_else(|error| panic!("{name}: validação naga falhou:\n{}", error.emit_to_string(&source)));
        module
    }

    #[test]
    fn shaders_da_atmosfera_parseiam_e_validam_na_cpu() {
        let modules = [
            ("transmittance", TRANSMITTANCE_WGSL),
            ("scatter", SCATTER_WGSL),
            ("multiple", MULTIPLE_WGSL),
            ("combine", COMBINE_WGSL),
        ];
        for (name, main) in modules {
            validate(name, main);
        }
        for (name, main) in [("sky_gpu", crate::sky_gpu::SKY_WGSL), ("sun_occlusion", crate::sky_gpu::SUN_OCCLUSION_WGSL)] {
            validate(name, main);
        }
    }

    #[test]
    fn pontos_de_entrada_dos_computes_estao_declarados() {
        let expensive: [(&str, &[&str]); 4] = [
            ("transmittance", &["cs_transmittance"]),
            ("scatter", &["cs_inscatter"]),
            (
                "multiple",
                &[
                    "cs_tg",
                    "cs_order1",
                    "cs_e1",
                    "cs_sphere2",
                    "cs_ray2",
                    "cs_e2",
                    "cs_sphere3",
                    "cs_ray3",
                    "cs_e3",
                    "cs_sphere4",
                    "cs_ray4",
                    "cs_e4",
                ],
            ),
            ("combine", &["cs_skyview", "cs_irradiance"]),
        ];
        for (name, mains) in expensive {
            let module = validate(
                name,
                match name {
                    "transmittance" => TRANSMITTANCE_WGSL,
                    "scatter" => SCATTER_WGSL,
                    "multiple" => MULTIPLE_WGSL,
                    _ => COMBINE_WGSL,
                },
            );
            for entry in mains {
                assert!(
                    module.entry_points.iter().any(|point| point.name == *entry),
                    "{name}: ponto de entrada {entry} ausente"
                );
            }
        }
    }

    fn wgsl_const_f32(source: &str, name: &str) -> f32 {
        let prefix = format!("const {name}: f32 = ");
        let line = source
            .lines()
            .find(|line| line.starts_with(&prefix))
            .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
        line[prefix.len()..].trim_end_matches(';').parse().expect("literal f32")
    }

    fn wgsl_const_u32(source: &str, name: &str) -> u32 {
        let prefix = format!("const {name}: u32 = ");
        let line = source
            .lines()
            .find(|line| line.starts_with(&prefix))
            .unwrap_or_else(|| panic!("const {name} ausente no WGSL"));
        line[prefix.len()..].trim_end_matches(';').trim_end_matches('u').parse().expect("literal u32")
    }

    #[test]
    fn constantes_do_wgsl_batem_com_params_rs() {
        let source = ATMOS_COMMON_WGSL;
        let escalares: [(&str, f32); 26] = [
            ("R_BOTTOM_KM", p::R_BOTTOM_KM),
            ("R_TOP_KM", p::R_TOP_KM),
            ("EYE_ALTITUDE_KM", p::EYE_ALTITUDE_KM),
            ("BETA_R_R", p::BETA_RAYLEIGH_KM[0]),
            ("BETA_R_G", p::BETA_RAYLEIGH_KM[1]),
            ("BETA_R_B", p::BETA_RAYLEIGH_KM[2]),
            ("H_RAYLEIGH_KM", p::H_RAYLEIGH_KM),
            ("BETA_MIE_SCATTER_KM", p::BETA_MIE_SCATTER_KM),
            ("BETA_MIE_EXTINCTION_KM", p::BETA_MIE_EXTINCTION_KM),
            ("H_MIE_KM", p::H_MIE_KM),
            ("G_MIE", p::G_MIE),
            ("BETA_O_R", p::BETA_OZONE_KM[0]),
            ("BETA_O_G", p::BETA_OZONE_KM[1]),
            ("BETA_O_B", p::BETA_OZONE_KM[2]),
            ("I_SOL_R", p::SOLAR_IRRADIANCE_RGB[0]),
            ("I_SOL_G", p::SOLAR_IRRADIANCE_RGB[1]),
            ("I_SOL_B", p::SOLAR_IRRADIANCE_RGB[2]),
            ("SUN_TOA_ILLUMINANCE_LUX", p::SUN_TOA_ILLUMINANCE_LUX),
            ("SUN_RADIUS_DEG", p::SUN_RADIUS_DEG),
            ("SUN_RADIUS_TERMINATOR_RAD", p::SUN_RADIUS_TERMINATOR_RAD),
            ("MU_S_MIN", p::MU_S_MIN),
            ("ALBEDO_SOLO", p::ALBEDO_SOLO),
            ("PI", std::f32::consts::PI),
            ("MU_LIM", 0.999_999_9),
            ("MU_WARP_EXPOENTE", p::MU_WARP_EXPOENTE as f32),
            ("LUT_HDR_SCALE", p::LUT_HDR_SCALE),
        ];
        for (name, esperado) in escalares {
            let valor = wgsl_const_f32(source, name);
            assert!(
                (valor - esperado).abs() <= esperado.abs() * 1e-6,
                "WGSL {name} = {valor}, params.rs = {esperado}"
            );
        }
        let dimensoes: [(&str, u32); 14] = [
            ("TRANSMITTANCE_WIDTH", p::TRANSMITTANCE_WIDTH as u32),
            ("TRANSMITTANCE_HEIGHT", p::TRANSMITTANCE_HEIGHT as u32),
            ("IRRADIANCE_WIDTH", p::IRRADIANCE_WIDTH as u32),
            ("IRRADIANCE_HEIGHT", p::IRRADIANCE_HEIGHT as u32),
            ("SCATTER_MU_S", p::SCATTER_MU_S as u32),
            ("SCATTER_MU", p::SCATTER_MU as u32),
            ("SCATTER_NU", p::SCATTER_NU as u32),
            ("MULT_R", p::MULT_R as u32),
            ("MULT_MU", p::MULT_MU as u32),
            ("MULT_MU_S", p::MULT_MU_S as u32),
            ("MULT_NU", p::MULT_NU as u32),
            ("MULT_LEN", p::MULT_LEN as u32),
            ("E_LEN", p::E_LEN as u32),
            ("TG_LEN", p::TG_LEN as u32),
        ];
        for (name, esperado) in dimensoes {
            assert_eq!(wgsl_const_u32(source, name), esperado, "WGSL {name}");
        }
        assert_eq!(wgsl_const_u32(source, "ORDERS_MAX"), p::ORDERS_MAX as u32);
    }

    #[test]
    fn uniforme_do_ceu_tem_o_mesmo_tamanho_no_wgsl() {
        for (name, main) in [("sky_gpu", crate::sky_gpu::SKY_WGSL), ("sun_occlusion", crate::sky_gpu::SUN_OCCLUSION_WGSL)] {
            let module = validate(name, main);
            let ty = module
                .types
                .iter()
                .find_map(|(_, ty)| (ty.name.as_deref() == Some("SkyFrame")).then_some(ty))
                .unwrap_or_else(|| panic!("{name}: struct SkyFrame ausente"));
            let TypeInner::Struct { members, span } = &ty.inner else {
                panic!("{name}: SkyFrame não é struct");
            };
            assert_eq!(*span as usize, std::mem::size_of::<SkyUniform>(), "{name}");
            assert_eq!(*span, 128, "{name}");
            assert_eq!(members.len(), 5, "{name}");
        }
    }
}
