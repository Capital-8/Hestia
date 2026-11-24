//! Liga as luzes artificiais ao passe `direct-lighting-materials` (W16a).
//!
//! Junta os dois módulos prontos (`lights.rs`, pontual/spot, e `area_lights.rs`, área) num **único
//! grupo de bind** (grupo 3 do `fs_direct`) com quatro entradas:
//!
//! | binding | conteúdo |
//! |---:|---|
//! | 0 | `LightsCount` (uniform, `x` luzes, `y` capacidade) |
//! | 1 | `array<GpuLight>` (storage, 64 B por luz) |
//! | 2 | `AreaLightsCount` (uniform, `x` luzes, `y` capacidade) |
//! | 3 | `array<GpuAreaLight>` (storage, 64 B por luz) |
//!
//! Um grupo só porque `wgpu::Limits::default()` tem `max_bind_groups = 4`: o `fs_direct` já usa os
//! grupos 0 (frame), 1 (texturas) e 2 (sombra do sol), então as luzes precisam caber no grupo 3.
//!
//! ## Seleção determinística
//!
//! Antes do upload, [`select_lights`] filtra as luzes que **não alcançam nada** (intensidade/
//! radiância não positiva, dado não finito, alcance efetivo nulo) e ordena as demais por
//! **importância** = intensidade / distância à câmera², do maior para o menor. Empate de
//! importância é desempatado pelo `id` (bytes) e, por fim, pelo índice de entrada, então o
//! resultado não depende da ordem do vetor da cena. As luzes além da capacidade
//! ([`FRAME_LIGHTS_CAPACITY`] = `LIGHTS_MAX_DESKTOP`) são descartadas e contabilizadas.
//!
//! O empacotamento final reaproveita [`resolve_lights`] e [`resolve_area_lights`], que validam os
//! campos e ordenam por `id` (determinístico). **Cena sem luzes** ⇒ as duas contagens ficam em `0`
//! e nenhum byte do storage é reescrito: o laço do `fs_direct` executa zero vezes e a saída é bit
//! a bit a de antes das luzes.
//!
//! ## Um teste de GPU (escrito e ignorado)
//!
//! `tests/lights_direct_gpu.rs` renderiza um plano com a mesma matemática de `lights.wgsl` e
//! confere (1) contagem zero = saída idêntica à versão sem laço e (2) o brilho da pontual a 2 m
//! contra `lights_cpu` (±2 %). Roda só na janela de GPU.

use bytemuck::Pod;
use render_core::params::{LIGHTS_MAX_DESKTOP, LIGHT_RANGE_MAX_M};
use render_core::scene::{LightKind, SceneLight};

use crate::area_lights::{resolve_area_lights, AreaLightPack, AreaLightsCount, GPU_AREA_LIGHT_BYTES};
use crate::lights::{derived_range, resolve_lights, LightPack, LightsCount, GPU_LIGHT_BYTES};

/// Capacidade de cada buffer do grupo de luzes.
// spec: CONTRATO-CENA §3.6 — teto de luzes por snapshot no desktop (4.096); pontual/spot e área
// usam o mesmo teto em buffers separados.
pub const FRAME_LIGHTS_CAPACITY: u32 = LIGHTS_MAX_DESKTOP;

/// Piso da distância à câmera no cálculo de importância (m); evita divisão por zero quando a luz
/// está na posição da câmera.
// spec: docs/render/E9-LUZES.md §5 — seleção nossa por intensidade/distância (sem BVH, sem culling 2D).
pub const LIGHT_SELECT_MIN_DIST_M: f32 = 0.01;

/// Classe de luz que a seleção entrega a um dos buffers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LightClass {
    /// `point` e `spot` (`lights.rs`).
    PointSpot,
    /// `area` (`area_lights.rs`).
    Area,
}

/// Resultado de uma seleção: índices de entrada, quantas não alcançam nada e quantas sobraram.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LightSelection {
    /// Índices em `lights`, do mais importante para o menos importante (empate por `id`).
    pub indices: Vec<usize>,
    /// Luzes da classe descartadas por alcance efetivo nulo ou dado inválido.
    pub out_of_reach: usize,
    /// Luzes válidas que não couberam na capacidade.
    pub truncated: usize,
    /// Capacidade usada (vai no `count.y` do uniform).
    pub capacity: u32,
}

impl LightSelection {
    /// Número de luzes selecionadas.
    #[must_use]
    pub fn count(&self) -> u32 {
        self.indices.len() as u32
    }
}

/// Alcance efetivo de uma luz da classe, ou `None` quando ela não alcança nada.
fn effective_reach(light: &SceneLight, class: LightClass) -> Option<f32> {
    let position = light.position;
    if !(position.x.is_finite() && position.y.is_finite() && position.z.is_finite()) {
        return None;
    }
    if !light.intensity.is_finite() || light.intensity <= 0.0 {
        return None;
    }
    match class {
        LightClass::PointSpot => {
            if !matches!(light.kind, LightKind::Point | LightKind::Spot) {
                return None;
            }
            let range = match light.range {
                Some(range) if range.is_finite() && range > 0.0 => range.min(LIGHT_RANGE_MAX_M),
                Some(_) => return None,
                None => derived_range(light.intensity),
            };
            (range > 0.0).then_some(range)
        }
        LightClass::Area => {
            if light.kind != LightKind::Area {
                return None;
            }
            let width = light.width?;
            let height = light.height?;
            if !(width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0) {
                return None;
            }
            // Raio da meia-diagonal do emissor: o retângulo tem área; disco não está no contrato 1.3.
            let radius = ((0.5 * width) * (0.5 * width) + (0.5 * height) * (0.5 * height)).sqrt();
            (radius > 0.0).then_some(radius)
        }
    }
}

/// Importância de uma luz vista da câmera: intensidade sobre a distância ao quadrado.
fn importance(light: &SceneLight, camera: [f32; 3]) -> f32 {
    let dx = light.position.x - camera[0];
    let dy = light.position.y - camera[1];
    let dz = light.position.z - camera[2];
    let dist2 = dx * dx + dy * dy + dz * dz;
    let clamped = dist2.max(LIGHT_SELECT_MIN_DIST_M * LIGHT_SELECT_MIN_DIST_M);
    light.intensity / clamped
}

/// Seleciona e ordena as luzes de uma classe para o frame, de forma determinística.
///
/// `out_of_reach` conta as luzes da classe que não podem contribuir (alcance efetivo nulo ou dado
/// inválido); `truncated` conta as válidas que passaram da capacidade. Luzes de outra classe são
/// ignoradas sem entrar em nenhuma contagem.
#[must_use]
pub fn select_lights(lights: &[SceneLight], class: LightClass, capacity: u32, camera: [f32; 3]) -> LightSelection {
    let mut selection = LightSelection {
        capacity,
        ..LightSelection::default()
    };
    let mut ranked: Vec<(usize, f32)> = Vec::new();
    for (index, light) in lights.iter().enumerate() {
        if class == LightClass::PointSpot && !matches!(light.kind, LightKind::Point | LightKind::Spot) {
            continue;
        }
        if class == LightClass::Area && light.kind != LightKind::Area {
            continue;
        }
        if effective_reach(light, class).is_none() {
            selection.out_of_reach += 1;
            continue;
        }
        ranked.push((index, importance(light, camera)));
    }
    // Importância decrescente; empate pelo `id` (bytes) e depois pelo índice de entrada. Nada de
    // `HashMap`: a ordem é total e repetível.
    ranked.sort_by(|a, b| {
        b.1.total_cmp(&a.1)
            .then_with(|| lights[a.0].id.cmp(&lights[b.0].id))
            .then_with(|| a.0.cmp(&b.0))
    });
    let capacity = capacity as usize;
    selection.truncated = ranked.len().saturating_sub(capacity);
    selection.indices = ranked.into_iter().take(capacity).map(|(index, _)| index).collect();
    selection
}

/// Pacotes empacotados deste frame (pontual/spot e área), já escritos nos buffers.
#[derive(Debug, Clone, Default)]
pub struct FrameLightPacks {
    /// Pontuais e spots (`lights.rs`), ordenados por `id`.
    pub point: LightPack,
    /// Luzes de área (`area_lights.rs`), ordenadas por `id`.
    pub area: AreaLightPack,
}

/// Buffer combinado das luzes do `fs_direct`: grupo 3 do passe direto.
pub struct FrameLights {
    capacity: u32,
    point_storage: wgpu::Buffer,
    point_count: wgpu::Buffer,
    area_storage: wgpu::Buffer,
    area_count: wgpu::Buffer,
    bind: wgpu::BindGroup,
}

impl std::fmt::Debug for FrameLights {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FrameLights").field("capacity", &self.capacity).finish_non_exhaustive()
    }
}

/// Entrada de storage somente leitura de um array de luzes.
fn storage_entry(binding: u32, capacity: u32, bytes_per_light: usize) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true },
            has_dynamic_offset: false,
            min_binding_size: wgpu::BufferSize::new(u64::from(capacity) * bytes_per_light as u64),
        },
        count: None,
    }
}

/// Entrada de uniform de contagem.
fn uniform_entry<T: Pod>(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<T>() as u64),
        },
        count: None,
    }
}

impl FrameLights {
    /// Layout do grupo 3 do `fs_direct` (as quatro entradas da tabela do topo).
    ///
    /// `capacity` precisa ser ≥ 1: o buffer de storage tem de existir mesmo sem luzes na cena.
    #[must_use]
    pub fn create_bind_group_layout(device: &wgpu::Device, capacity: u32) -> wgpu::BindGroupLayout {
        assert!(capacity > 0, "FrameLights: capacidade 0 não tem o que ligar");
        assert!(capacity <= LIGHTS_MAX_DESKTOP, "FrameLights: capacidade acima do teto do contrato");
        device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("hestia.frame_lights.layout"),
            entries: &[
                uniform_entry::<LightsCount>(0),
                storage_entry(1, capacity, GPU_LIGHT_BYTES),
                uniform_entry::<AreaLightsCount>(2),
                storage_entry(3, capacity, GPU_AREA_LIGHT_BYTES),
            ],
        })
    }

    /// Cria os buffers e o bind group com o layout já criado por
    /// [`Self::create_bind_group_layout`] (o mesmo que o pipeline direto usa).
    #[must_use]
    pub fn new(device: &wgpu::Device, capacity: u32, layout: &wgpu::BindGroupLayout) -> Self {
        assert!(capacity > 0, "FrameLights: capacidade 0 não tem o que ligar");
        let point_storage = create_storage(device, "hestia.frame_lights.point", capacity, GPU_LIGHT_BYTES);
        let point_count = create_uniform(device, "hestia.frame_lights.point.count", std::mem::size_of::<LightsCount>() as u64);
        let area_storage = create_storage(device, "hestia.frame_lights.area", capacity, GPU_AREA_LIGHT_BYTES);
        let area_count = create_uniform(device, "hestia.frame_lights.area.count", std::mem::size_of::<AreaLightsCount>() as u64);
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hestia.frame_lights.bind"),
            layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: point_count.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: point_storage.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: area_count.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: area_storage.as_entire_binding(),
                },
            ],
        });
        Self {
            capacity,
            point_storage,
            point_count,
            area_storage,
            area_count,
            bind,
        }
    }

    /// Bind group do grupo 3 (uniform de contagem e storage dos dois tipos).
    #[must_use]
    pub fn bind_group(&self) -> &wgpu::BindGroup {
        &self.bind
    }

    /// Capacidade de cada buffer de luzes.
    #[must_use]
    pub const fn capacity(&self) -> u32 {
        self.capacity
    }

    /// Bytes dos quatro buffers (contabilidade do working set).
    #[must_use]
    pub fn bytes(&self) -> u64 {
        u64::from(self.capacity) * (GPU_LIGHT_BYTES as u64 + GPU_AREA_LIGHT_BYTES as u64)
            + (std::mem::size_of::<LightsCount>() + std::mem::size_of::<AreaLightsCount>()) as u64
    }

    /// Seleciona, empacota e envia as luzes da cena para os buffers do frame.
    ///
    /// `camera` só entra na **ordem** de importância (luzes mais fortes/perto primeiro quando a
    /// cena passa da capacidade); não há culling por câmera nesta ficha. Cena sem luzes não
    /// reescreve os storages: só as contagens vão a zero.
    #[must_use]
    pub fn upload(&self, queue: &wgpu::Queue, lights: &[SceneLight], camera: [f32; 3]) -> FrameLightPacks {
        let point_selection = select_lights(lights, LightClass::PointSpot, self.capacity, camera);
        let point_subset: Vec<SceneLight> = point_selection.indices.iter().map(|&index| lights[index].clone()).collect();
        let point = resolve_lights(&point_subset, self.capacity);
        if !point.lights.is_empty() {
            queue.write_buffer(&self.point_storage, 0, bytemuck::cast_slice(&point.lights));
        }
        queue.write_buffer(&self.point_count, 0, bytemuck::bytes_of(&point.counts()));

        let area_selection = select_lights(lights, LightClass::Area, self.capacity, camera);
        let area_subset: Vec<SceneLight> = area_selection.indices.iter().map(|&index| lights[index].clone()).collect();
        let area = resolve_area_lights(&area_subset, self.capacity);
        if !area.lights.is_empty() {
            queue.write_buffer(&self.area_storage, 0, bytemuck::cast_slice(&area.lights));
        }
        queue.write_buffer(&self.area_count, 0, bytemuck::bytes_of(&area.counts()));

        FrameLightPacks { point, area }
    }
}

fn create_storage(device: &wgpu::Device, label: &str, capacity: u32, bytes_per_light: usize) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some(label),
        size: u64::from(capacity) * bytes_per_light as u64,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

fn create_uniform(device: &wgpu::Device, label: &str, size: u64) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some(label),
        size,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lights::{LIGHT_FLAG_CAST_SHADOW, SHADOW_MASK_NONE};
    use render_core::Vec3;

    fn point(id: &str, x: f32, y: f32, z: f32, intensity: f32, range: Option<f32>) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            kind: LightKind::Point,
            position: Vec3::new(x, y, z),
            color: "#ffffff".to_owned(),
            intensity,
            unit: "cd".to_owned(),
            range,
            ..SceneLight::default()
        }
    }

    fn area(id: &str, x: f32, width: f32, height: f32, radiance: f32) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            kind: LightKind::Area,
            position: Vec3::new(x, 0.0, 2.0),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            color: "#ffffff".to_owned(),
            intensity: radiance,
            unit: "cd/m2".to_owned(),
            width: Some(width),
            height: Some(height),
            ..SceneLight::default()
        }
    }

    #[test]
    fn capacidade_do_buffer_e_o_teto_do_contrato() {
        assert_eq!(FRAME_LIGHTS_CAPACITY, 4096);
        // 4.096 × (64 B + 64 B) + 16 B + 16 B = 524.320 B.
        assert_eq!(u64::from(FRAME_LIGHTS_CAPACITY) * 128 + 32, 524_320);
    }

    #[test]
    fn ordem_por_importancia_e_empate_por_id() {
        // Câmera na origem; mesma intensidade ⇒ o mais perto vem primeiro.
        let perto = point("perto", 0.0, 0.0, 2.0, 1000.0, Some(100.0)); // 1000 / 4 = 250
        let longe = point("longe", 0.0, 0.0, 4.0, 1000.0, Some(100.0)); // 1000 / 16 = 62,5
        let selection = select_lights(&[longe.clone(), perto.clone()], LightClass::PointSpot, 8, [0.0; 3]);
        assert_eq!(selection.indices, vec![1, 0]);
        assert_eq!(selection.out_of_reach, 0);
        assert_eq!(selection.truncated, 0);
        assert_eq!(selection.capacity, 8);

        // Empate: mesma posição e intensidade ⇒ `id` (bytes) crescente.
        let b = point("b", 0.0, 0.0, 2.0, 1000.0, Some(100.0));
        let a = point("a", 0.0, 0.0, 2.0, 1000.0, Some(100.0));
        let tie = select_lights(&[b, a], LightClass::PointSpot, 8, [0.0; 3]);
        assert_eq!(tie.indices, vec![1, 0], "a antes de b");
    }

    #[test]
    fn capacidade_corta_pela_importancia_e_conta_o_excesso() {
        // Importâncias: 1000/1 = 1000 (d=1), 1000/4 = 250 (d=2), 1000/9 ≈ 111,1 (d=3).
        let d1 = point("d1", 0.0, 0.0, 1.0, 1000.0, Some(100.0));
        let d2 = point("d2", 0.0, 0.0, 2.0, 1000.0, Some(100.0));
        let d3 = point("d3", 0.0, 0.0, 3.0, 1000.0, Some(100.0));
        let selection = select_lights(&[d3, d1, d2], LightClass::PointSpot, 2, [0.0; 3]);
        assert_eq!(selection.indices, vec![1, 2], "os dois mais importantes");
        assert_eq!(selection.truncated, 1);
        assert_eq!(selection.count(), 2);
        assert_eq!(selection.capacity, 2);
    }

    #[test]
    fn luz_fora_do_alcance_e_descartada() {
        // Intensidade zero ⇒ alcance derivado 0 ⇒ não ilumina nada.
        let sem_intensidade = point("zero", 0.0, 0.0, 2.0, 0.0, None);
        // Alcance declarado não positivo ⇒ inválida.
        let sem_alcance = point("range", 0.0, 0.0, 2.0, 1000.0, Some(0.0));
        let selection = select_lights(&[sem_intensidade, sem_alcance], LightClass::PointSpot, 8, [0.0; 3]);
        assert!(selection.indices.is_empty());
        assert_eq!(selection.out_of_reach, 2);
        assert_eq!(selection.truncated, 0);

        // Área sem lado não tem emissor: descartada.
        let mut sem_lado = area("sem-lado", 0.0, 2.0, 1.0, 5.0);
        sem_lado.width = None;
        let selection = select_lights(&[sem_lado], LightClass::Area, 8, [0.0; 3]);
        assert!(selection.indices.is_empty());
        assert_eq!(selection.out_of_reach, 1);
    }

    #[test]
    fn classes_nao_se_misturam_nas_contagens() {
        let spot = SceneLight {
            id: "s".to_owned(),
            kind: LightKind::Spot,
            position: Vec3::new(0.0, 0.0, 2.0),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            intensity: 1000.0,
            inner_cone_deg: Some(30.0),
            outer_cone_deg: Some(45.0),
            ..SceneLight::default()
        };
        let light_area = area("a", 0.0, 2.0, 1.0, 5.0);
        let lights = vec![point("p", 0.0, 0.0, 2.0, 1000.0, Some(100.0)), spot, light_area];
        let points = select_lights(&lights, LightClass::PointSpot, 8, [0.0; 3]);
        assert_eq!(points.indices, vec![0, 1]);
        assert_eq!(points.out_of_reach, 0);
        let areas = select_lights(&lights, LightClass::Area, 8, [0.0; 3]);
        assert_eq!(areas.indices, vec![2]);
        assert_eq!(areas.out_of_reach, 0);
    }

    #[test]
    fn selecao_e_deterministica_em_tres_execucoes() {
        let lights = vec![
            point("c", 0.0, 0.0, 3.0, 500.0, Some(100.0)),
            point("a", 0.0, 0.0, 1.0, 500.0, Some(100.0)),
            point("b", 0.0, 0.0, 2.0, 500.0, Some(100.0)),
        ];
        let first = select_lights(&lights, LightClass::PointSpot, 8, [0.0; 3]);
        assert_eq!(first.indices, vec![1, 2, 0]);
        for _ in 0..2 {
            assert_eq!(select_lights(&lights, LightClass::PointSpot, 8, [0.0; 3]), first);
        }
    }

    #[test]
    fn pacote_reaproveita_o_empacotamento_existente_e_a_ordem_por_id() {
        // A seleção ordena por importância; o pacote final volta a ordenar por `id` (estável).
        let mais_importante = point("z_longe", 0.0, 0.0, 1.0, 1000.0, Some(100.0)); // 1000 / 1
        let menos_importante = point("a_curto", 0.0, 0.0, 2.0, 1000.0, Some(100.0)); // 1000 / 4
        let selection = select_lights(&[menos_importante.clone(), mais_importante.clone()], LightClass::PointSpot, 8, [0.0; 3]);
        assert_eq!(selection.indices, vec![1, 0], "o mais importante é o índice 1");
        let subset: Vec<SceneLight> = selection
            .indices
            .iter()
            .map(|&i| [menos_importante.clone(), mais_importante.clone()][i].clone())
            .collect();
        let pack = resolve_lights(&subset, 8);
        assert_eq!(pack.ids, vec!["a_curto".to_owned(), "z_longe".to_owned()], "o pacote volta ao id");
        assert_eq!(pack.counts().count, [2, 8, 0, 0]);
    }

    #[test]
    fn sombra_nao_muda_a_selecao_e_o_indice_continua_sequencial() {
        let mut a = point("a", 0.0, 0.0, 2.0, 1000.0, Some(100.0));
        a.cast_shadow = true;
        let b = point("b", 0.0, 0.0, 2.0, 1000.0, Some(100.0));
        let mut c = point("c", 0.0, 0.0, 2.0, 1000.0, Some(100.0));
        c.cast_shadow = true;
        let lights = vec![c, a, b];
        let selection = select_lights(&lights, LightClass::PointSpot, 8, [0.0; 3]);
        assert_eq!(selection.indices, vec![1, 2, 0], "empate ⇒ id a, b, c");
        let subset: Vec<SceneLight> = selection.indices.iter().map(|&i| lights[i].clone()).collect();
        let pack = resolve_lights(&subset, 8);
        assert_eq!(pack.lights[0].info[1], 0);
        assert_eq!(pack.lights[1].info[1], SHADOW_MASK_NONE);
        assert_eq!(pack.lights[2].info[1], 1);
        assert_eq!(pack.lights[2].info[0] & LIGHT_FLAG_CAST_SHADOW, LIGHT_FLAG_CAST_SHADOW);
    }
}
