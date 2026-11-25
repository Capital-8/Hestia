//! Passe `area-shadow` (W22a): sombra por raio das luzes de área (retângulo/disco).
//!
//! Para cada luz de área com `castShadow` (até [`crate::params::RT_AREA_SHADOW_MAX`], as mais
//! relevantes pela mesma importância de [`crate::frame_lights`]), lança `N` raios de cada pixel
//! visível até `N` pontos determinísticos sobre a **área** do emissor, contra o **mesmo BVH de
//! mundo** e com o **mesmo desvio de origem** (`RT_ORIGIN_OFFSET_*` / `RT_T_MIN_*`) da sombra das
//! luzes pontual/spot. Grava uma visibilidade em `[0, 1]` por (pixel, luz de área) numa textura array
//! `R32Float`.
//!
//! Roda no mesmo nó `shadows-rt` do frame graph (como o `light-shadow`), sem mudar `PASS_ORDER` nem
//! `render-frame-graph.json`. O passa só desenha a máscara: quem decide ler é o `fs_direct`, com
//! `AreaLightsCount.count.z` (camadas publicadas) e `info.z` de cada registro. Sem BVH, sem luz de
//! área com `castShadow` ou sem camadas, `count.z` fica `0` e a máscara não é lida (cenário de hoje).
//!
//! `R32Float` porque o WebGPU core não tem `r8unorm`/`r16float` como *storage texture* em compute; é
//! o mesmo formato da máscara do Sol e da máscara das pontuais, lido por `textureLoad`.
//!
//! `WGSL`: `shaders/area_lights.wgsl` (registro e base) + `rt_core.wgsl` (travessia) +
//! `rt_area_shadow.wgsl`.

use bytemuck::{Pod, Zeroable};
use render_core::scene::{LightKind, SceneLight};

use super::bvh_gpu::GpuBvh;
use crate::area_lights::{AreaLightPack, GpuAreaLight, AREA_LIGHT_FLAG_CAST_SHADOW};
use crate::frame_lights::{select_lights, LightClass};
use crate::gpu::GpuContext;
use crate::params::RT_AREA_SHADOW_LOCAL_SIZE;

/// Formato da máscara de visibilidade por luz de área (escrita em compute, leitura sem filtro).
pub const RT_AREA_SHADOW_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R32Float;

/// `info.z` de uma luz de área sem camada de máscara; com camada, é o índice `0…n−1`.
pub const AREA_SHADOW_MASK_NONE: u32 = 0xFFFF_FFFF;

/// `area_lights.wgsl` define o registro e a base; `rt_core.wgsl` a travessia; `rt_area_shadow.wgsl`
/// o entry point.
const SHADER: &str = concat!(
    include_str!("../shaders/area_lights.wgsl"),
    "\n",
    include_str!("rt_core.wgsl"),
    "\n",
    include_str!("rt_area_shadow.wgsl")
);

/// Parâmetros do passe, espelho de `struct RtAreaParams` do WGSL (48 bytes, múltiplo de 16).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct RtAreaShadowParams {
    /// `x`: camadas a processar; `y`: largura; `z`: altura; `w`: amostras por luz (1 = dura).
    pub counts: [u32; 4],
    /// `x`: deslocamento base da normal; `y`: por `|p|`; `z` por `|z_view|`; `w`: `t_min` base.
    pub offsets: [f32; 4],
    /// `x`: `t_min` por `|z_view|`; `yzw`: reservado (zero).
    pub ray: [f32; 4],
}

/// Entradas do passe: o uniform de frame, o GBuffer, o BVH, as luzes de área com sombra e a máscara.
pub struct RtAreaShadowInputs<'a> {
    /// Uniform de frame (`FrameUniforms`), para reconstruir a posição de mundo.
    pub frame: &'a wgpu::Buffer,
    /// BVH de mundo em GPU (o mesmo da sombra do Sol).
    pub bvh: &'a GpuBvh,
    /// Profundidade reverse-Z do GBuffer.
    pub depth: &'a wgpu::TextureView,
    /// Normal geométrica (octaédrica) do GBuffer: origem deslocada.
    pub geom_normal: &'a wgpu::TextureView,
    /// Normal de sombreamento do GBuffer: decide se o pixel pode receber a luz (como o `fs_direct`).
    pub normal_rough: &'a wgpu::TextureView,
    /// Luzes de área com `castShadow`, na ordem das camadas (`info.z`), até `RT_AREA_SHADOW_MAX`.
    pub shadow_lights: &'a wgpu::Buffer,
    /// Máscara `R32Float` em array, uma camada por luz de área (visão `D2Array`).
    pub mask: &'a wgpu::TextureView,
}

/// Recursos do passe: pipeline de compute, layouts e o uniform de parâmetros.
pub struct RtAreaShadowPass {
    pipeline: wgpu::ComputePipeline,
    frame_layout: wgpu::BindGroupLayout,
    scene_layout: wgpu::BindGroupLayout,
    params: wgpu::Buffer,
}

impl RtAreaShadowPass {
    /// Compila o passe (a máscara e o buffer das luzes são do `FrameLights`, que também manda no grupo 3).
    #[must_use]
    pub fn new(gpu: &GpuContext) -> Self {
        let device = &gpu.device;
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("hestia.rt.area_shadow"),
            source: wgpu::ShaderSource::Wgsl(SHADER.into()),
        });
        let frame_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.rt.area_shadow.frame"),
            entries: &[uniform_entry(0, std::mem::size_of::<crate::pipeline::FrameUniforms>() as u64)],
        });
        let scene_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.rt.area_shadow.scene"),
            entries: &[
                uniform_entry(0, std::mem::size_of::<RtAreaShadowParams>() as u64),
                texture_entry(1, wgpu::TextureSampleType::Depth),
                texture_entry(2, wgpu::TextureSampleType::Float { filterable: false }),
                texture_entry(3, wgpu::TextureSampleType::Float { filterable: false }),
                storage_entry(4),
                storage_entry(5),
                storage_entry(6),
                wgpu::BindGroupLayoutEntry {
                    binding: 7,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: RT_AREA_SHADOW_FORMAT,
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                    },
                    count: None,
                },
            ],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("hestia.rt.area_shadow.layout"),
            bind_group_layouts: &[Some(&frame_layout), Some(&scene_layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("hestia.rt.area_shadow.pipeline"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("area_shadow_main"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            cache: None,
        });
        let params = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("hestia.rt.area_shadow.params"),
            size: std::mem::size_of::<RtAreaShadowParams>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Self {
            pipeline,
            frame_layout,
            scene_layout,
            params,
        }
    }

    /// Grava o dispatch no `encoder`. Devolve o número de raios lançados (limite superior:
    /// `pixels × camadas × amostras`).
    pub fn record(&self, gpu: &GpuContext, encoder: &mut wgpu::CommandEncoder, inputs: &RtAreaShadowInputs<'_>, params: &RtAreaShadowParams) -> u64 {
        gpu.queue.write_buffer(&self.params, 0, bytemuck::bytes_of(params));
        let frame_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.rt.area_shadow.frame.bind"),
            layout: &self.frame_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: inputs.frame.as_entire_binding(),
            }],
        });
        let scene_bind = gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.rt.area_shadow.scene.bind"),
            layout: &self.scene_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.params.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(inputs.depth),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(inputs.geom_normal),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(inputs.normal_rough),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: inputs.bvh.nodes.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: inputs.bvh.tris.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: inputs.shadow_lights.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(inputs.mask),
                },
            ],
        });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("area-shadow"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &frame_bind, &[]);
            pass.set_bind_group(1, &scene_bind, &[]);
            let local = RT_AREA_SHADOW_LOCAL_SIZE;
            pass.dispatch_workgroups(params.counts[1].div_ceil(local), params.counts[2].div_ceil(local), params.counts[0].max(1));
        }
        u64::from(params.counts[1]) * u64::from(params.counts[2]) * u64::from(params.counts[0]) * u64::from(params.counts[3].max(1))
    }
}

/// `id` das luzes de área com `castShadow` que ganham camada da máscara, da mais importante para a
/// menos importante (até `max`).
///
/// A importância é a mesma de [`crate::frame_lights::select_lights`] (intensidade / distância à
/// câmera², empate por `id`); luz inválida ou fora de alcance não entra. Determinístico.
#[must_use]
pub fn select_area_shadow_lights(lights: &[SceneLight], camera: [f32; 3], max: u32) -> Vec<String> {
    let casting: Vec<SceneLight> = lights
        .iter()
        .filter(|light| light.cast_shadow && light.kind == LightKind::Area)
        .cloned()
        .collect();
    select_lights(&casting, LightClass::Area, max, camera)
        .indices
        .into_iter()
        .map(|index| casting[index].id.clone())
        .collect()
}

/// Reescreve o `info.z` das luzes de área: camada `0…n−1` para as escolhidas e
/// [`AREA_SHADOW_MASK_NONE`] para as demais, devolvendo os registros **na ordem das camadas**.
///
/// Com nenhuma camada devolve vazio e **não toca** o pacote (`info.z` continua `0`, o valor de hoje):
/// a cena sem sombra de área fica bit a bit a de hoje.
#[must_use]
pub fn assign_area_shadow_layers(pack: &mut AreaLightPack, layer_ids: &[String], max: u32) -> Vec<GpuAreaLight> {
    let max = max.min(layer_ids.len() as u32);
    if max == 0 {
        return Vec::new();
    }
    for record in &mut pack.lights {
        record.info[2] = AREA_SHADOW_MASK_NONE;
    }
    let mut shadow = vec![GpuAreaLight::zeroed(); max as usize];
    for (rank, id) in layer_ids.iter().take(max as usize).enumerate() {
        // `pack.ids` é crescente por bytes: a busca é determinística e não depende de hash.
        if let Some(index) = pack.ids.iter().position(|candidate| candidate == id) {
            pack.lights[index].info[2] = rank as u32;
            pack.lights[index].info[1] |= AREA_LIGHT_FLAG_CAST_SHADOW;
            shadow[rank] = pack.lights[index];
        }
    }
    shadow
}

fn uniform_entry(binding: u32, min_size: u64) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: wgpu::BufferSize::new(min_size),
        },
        count: None,
    }
}

fn texture_entry(binding: u32, sample_type: wgpu::TextureSampleType) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Texture {
            sample_type,
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

fn storage_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

/// Texto do shader (o teste de naga valida o mesmo módulo que a GPU compila).
#[must_use]
pub const fn shader_source() -> &'static str {
    SHADER
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::LightKind;
    use render_core::Vec3;

    use crate::area_lights::resolve_area_lights;

    fn area(id: &str, x: f32, cast_shadow: bool) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            kind: LightKind::Area,
            position: Vec3::new(x, 0.0, 2.0),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            color: "#ffffff".to_owned(),
            intensity: 100.0,
            unit: "cd/m2".to_owned(),
            width: Some(1.0),
            height: Some(1.0),
            cast_shadow,
            ..SceneLight::default()
        }
    }

    #[test]
    fn parametros_do_passe_tem_48_bytes() {
        assert_eq!(std::mem::size_of::<RtAreaShadowParams>(), 48);
        assert_eq!(std::mem::size_of::<RtAreaShadowParams>() % 16, 0);
    }

    #[test]
    fn selecao_pega_so_area_com_cast_shadow_pela_importancia() {
        let mut sem_sombra = area("sem", 0.0, false);
        sem_sombra.position = Vec3::new(0.0, 0.0, 1.0);
        let mut perto = area("perto", 0.0, true);
        perto.position = Vec3::new(0.0, 0.0, 1.0);
        let mut longe = area("longe", 0.0, true);
        longe.position = Vec3::new(0.0, 0.0, 3.0);
        let mut point = area("point", 0.0, true);
        point.kind = LightKind::Point;
        let ids = select_area_shadow_lights(&[sem_sombra, longe, perto, point], [0.0; 3], 4);
        assert_eq!(ids, vec!["perto".to_owned(), "longe".to_owned()]);
        // Capacidade 1 corta o menos importante.
        let ids = select_area_shadow_lights(&[area("perto", 0.0, true), area("longe", 3.0, true)], [0.0; 3], 1);
        assert_eq!(ids, vec!["perto".to_owned()]);
    }

    #[test]
    fn camadas_escrevem_o_indice_e_o_resto_fica_sem_mascara() {
        let lights = vec![area("a", 3.0, true), area("b", 1.0, true), area("c", 2.0, false)];
        let mut pack = resolve_area_lights(&lights, 8);
        assert_eq!(pack.ids, vec!["a".to_owned(), "b".to_owned(), "c".to_owned()]);
        let ids = select_area_shadow_lights(&lights, [0.0; 3], 4);
        assert_eq!(ids, vec!["b".to_owned(), "a".to_owned()], "mais perto primeiro");
        let shadow = assign_area_shadow_layers(&mut pack, &ids, 4);
        assert_eq!(shadow.len(), 2);
        assert_eq!(shadow[0].info[2], 0, "b é a camada 0");
        assert_eq!(shadow[1].info[2], 1, "a é a camada 1");
        assert_eq!(package_layer(&pack, "b"), 0);
        assert_eq!(package_layer(&pack, "a"), 1);
        assert_eq!(package_layer(&pack, "c"), AREA_SHADOW_MASK_NONE);
    }

    fn package_layer(pack: &AreaLightPack, id: &str) -> u32 {
        let index = pack.ids.iter().position(|candidate| candidate == id).expect("id no pacote");
        pack.lights[index].info[2]
    }

    #[test]
    fn limite_de_camadas_e_respeitado() {
        let lights: Vec<SceneLight> = (0..4).map(|i| area(&format!("l{i}"), i as f32, true)).collect();
        let mut pack = resolve_area_lights(&lights, 8);
        let ids = select_area_shadow_lights(&lights, [10.0, 0.0, 2.0], 2);
        let shadow = assign_area_shadow_layers(&mut pack, &ids, 2);
        assert_eq!(shadow.len(), 2);
        assert_eq!(shadow[0].info[2], 0);
        assert_eq!(shadow[1].info[2], 1);
        let sem = lights.iter().filter(|light| package_layer(&pack, &light.id) == AREA_SHADOW_MASK_NONE).count();
        assert_eq!(sem, 2);
    }

    #[test]
    fn sem_camadas_o_pacote_fica_intacto() {
        let lights = vec![area("a", 1.0, true)];
        let mut pack = resolve_area_lights(&lights, 8);
        let antes = pack.lights.clone();
        assert!(assign_area_shadow_layers(&mut pack, &[], 4).is_empty());
        assert_eq!(pack.lights, antes, "info.z continua 0 (o valor de hoje)");
        assert_eq!(pack.lights[0].info[2], 0);
    }

    #[test]
    fn camada_de_id_ausente_do_pacote_fica_com_registro_neutro() {
        let lights = vec![area("a", 1.0, true)];
        let mut pack = resolve_area_lights(&lights, 8);
        let shadow = assign_area_shadow_layers(&mut pack, &["a".to_owned(), "fora".to_owned()], 4);
        assert_eq!(shadow.len(), 2);
        assert_eq!(shadow[0].info[2], 0);
        // Registro neutro: radiância 0 e nenhuma flag (o shader trata como luz apagada).
        assert_eq!(shadow[1].color_radiance[3], 0.0);
        assert_eq!(shadow[1].info[1] & AREA_LIGHT_FLAG_CAST_SHADOW, 0);
    }

    #[test]
    fn atribuicao_e_deterministica_em_tres_execucoes() {
        let lights: Vec<SceneLight> = (0..6).map(|i| area(&format!("l{i}"), i as f32, true)).collect();
        let ids = select_area_shadow_lights(&lights, [5.0, 0.0, 2.0], 4);
        let run = || {
            let mut pack = resolve_area_lights(&lights, 8);
            let shadow = assign_area_shadow_layers(&mut pack, &ids, 4);
            (
                bytemuck::cast_slice::<GpuAreaLight, u8>(&pack.lights).to_vec(),
                bytemuck::cast_slice::<GpuAreaLight, u8>(&shadow).to_vec(),
            )
        };
        let first = run();
        assert_eq!(run(), first);
        assert_eq!(run(), first);
    }
}
