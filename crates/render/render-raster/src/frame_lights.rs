//! Liga as luzes artificiais ao passe `direct-lighting-materials` (W16a).
//!
//! Junta os dois módulos prontos (`lights.rs`, pontual/spot, e `area_lights.rs`, área) num **único
//! grupo de bind** (grupo 3 do `fs_direct`) com sete entradas:
//!
//! | binding | conteúdo |
//! |---:|---|
//! | 0 | `LightsCount` (uniform, `x` luzes, `y` capacidade, `z` camadas de sombra válidas) |
//! | 1 | `array<GpuLight>` (storage, 64 B por luz) |
//! | 2 | `AreaLightsCount` (uniform, `x` luzes, `y` capacidade, `z` camadas de sombra de área) |
//! | 3 | `array<GpuAreaLight>` (storage, 64 B por luz) |
//! | 4 | máscara de sombra das luzes pontual/spot (`texture_2d_array<f32>`, `R32Float`) |
//! | 5 | máscara de sombra das luzes de área (`texture_2d_array<f32>`, `R32Float`, W22a) |
//! | 6 | perfis IES (`texture_2d_array<f32>`, `R16Float` 128 × 64, uma camada por luz, W22a) |
//!
//! Um grupo só porque `wgpu::Limits::default()` tem `max_bind_groups = 4`: o `fs_direct` já usa os
//! grupos 0 (frame), 1 (texturas) e 2 (sombra do sol), então as luzes precisam caber no grupo 3.
//!
//! ## Máscara de sombra (W19a)
//!
//! Até [`RT_LIGHT_SHADOW_MAX`] luzes com `castShadow` ganham uma camada, escolhidas pela mesma
//! **importância** de [`select_lights`] (intensidade / distância à câmera², empate por `id`). O
//! `info.y` do registro vira o índice da camada (0…n−1) e as demais luzes com `castShadow` ficam com
//! [`crate::lights::SHADOW_MASK_NONE`]. [`FrameLights::upload`] escreve `x` e `y` do uniform e o
//! `z` fica em 0 (sem máscara); quem executou o passe de sombra chama
//! [`FrameLights::set_shadow_layers`] para publicar o número de camadas desenhadas. `z = 0` ⇒ o
//! `fs_direct` não lê a máscara: cena sem luzes com sombra ou sem BVH mantém a saída de hoje.
//!
//! ## Sombras das luzes de área (W22a)
//!
//! Mesma receita: até [`RT_AREA_SHADOW_MAX`] luzes de área com `castShadow` ganham camada (as mais
//! importantes), o `info.z` vira o índice (`AREA_SHADOW_MASK_NONE` nas demais) e o pacote sai em
//! [`FrameLightPacks::area_shadow`], na ordem das camadas, para o compute `area-shadow`. O
//! `AreaLightsCount.z` nasce `0` e o passe chama [`FrameLights::set_area_shadow_layers`]; `z = 0` ⇒
//! o `fs_direct` não lê a máscara de área (imagem de hoje).
//!
//! ## IES (W22a)
//!
//! [`FrameLights::apply_ies`] recebe o [`IesPack`] (`ies_lights.rs`), escreve a textura e carimba
//! `info.w = camada + 1` nas luzes com perfil (`0` = sem perfil, o valor de hoje). Sem perfil na
//! cena, nada é reescrito e a imagem é a de hoje; um perfil isotrópico devolve fator `1.0` exato.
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

use std::collections::BTreeMap;

use bytemuck::Pod;
use render_core::params::{LIGHTS_MAX_DESKTOP, LIGHT_RANGE_MAX_M};
use render_core::scene::{LightKind, SceneLight};

use crate::area_lights::{resolve_area_lights, AreaLightPack, AreaLightsCount, GpuAreaLight, GPU_AREA_LIGHT_BYTES};
use crate::culling::{Frustum, CULL_EPSILON};
use crate::gpu::GpuContext;
use crate::ies_lights::{self, IesPack};
use crate::light_tree::{build_light_tree, GpuLightTreeNode, GPU_LIGHT_TREE_NODE_BYTES, LIGHT_TREE_MIN_LIGHTS, PT_MAX_AREA_LIGHTS, PT_MAX_POINT_LIGHTS};
use crate::lights::{derived_range, resolve_lights, GpuLight, LightPack, LightsCount, GPU_LIGHT_BYTES};
use crate::params::{IES_PROFILE_MAX, IES_TEXTURE_HEIGHT, IES_TEXTURE_WIDTH, RT_AREA_SHADOW_MAX, RT_LIGHT_SHADOW_MAX};
use crate::rt::area_shadow::{assign_area_shadow_layers, select_area_shadow_lights, RT_AREA_SHADOW_FORMAT};
use crate::rt::light_shadow::RT_LIGHT_SHADOW_FORMAT;

/// Formato da textura de perfis IES (`ies_lights.rs` e `shaders/ies.wgsl`).
pub const FRAME_LIGHTS_IES_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R16Float;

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
    /// Luzes com `castShadow` que ganharam camada, **na ordem das camadas** (`info.y`).
    pub shadow: Vec<crate::lights::GpuLight>,
    /// Luzes de área com `castShadow` que ganharam camada, **na ordem das camadas** (`info.z`).
    pub area_shadow: Vec<GpuAreaLight>,
}

/// Buffer combinado das luzes do `fs_direct`: grupo 3 do passe direto.
pub struct FrameLights {
    capacity: u32,
    point_storage: wgpu::Buffer,
    point_count: wgpu::Buffer,
    area_storage: wgpu::Buffer,
    area_count: wgpu::Buffer,
    /// Luzes com `castShadow` na ordem das camadas (`info.y`), lidas pelo compute `light-shadow`.
    shadow_storage: wgpu::Buffer,
    /// Luzes de área com `castShadow` na ordem das camadas (`info.z`), lidas pelo compute `area-shadow`.
    area_shadow_storage: wgpu::Buffer,
    /// Árvore binária de luzes por importância (`GpuLightTreeNode`, 64 B por nó) para o traceador.
    light_tree_storage: wgpu::Buffer,
    light_tree_capacity: u32,
    /// Assinatura da última árvore enviada à GPU (`None` = árvore vazia); pula rebuild/upload quando inalterada.
    last_light_tree_sig: std::cell::Cell<Option<u64>>,
    /// Indica se o último upload teve alguma luz local (pontual, spot ou área).
    last_has_local_lights: std::cell::Cell<bool>,
    /// Máscara `R32Float` em array, uma camada por luz com sombra; vive aqui porque o grupo 3 é um só.
    /// Mantida viva junto do `mask_view` (o view sozinho não é dono do recurso).
    _mask: wgpu::Texture,
    mask_view: wgpu::TextureView,
    /// Máscara `R32Float` em array das luzes de área (W22a), mesmo motivo.
    _area_mask: wgpu::Texture,
    area_mask_view: wgpu::TextureView,
    /// Perfis IES `R16Float` 128 × 64 em array, uma camada por luz com perfil (W22a).
    _ies: wgpu::Texture,
    ies_view: wgpu::TextureView,
    layout: wgpu::BindGroupLayout,
    bind: wgpu::BindGroup,
    width: u32,
    height: u32,
}

impl std::fmt::Debug for FrameLights {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FrameLights").field("capacity", &self.capacity).finish_non_exhaustive()
    }
}

/// Assinatura determinística rápida dos buffers de luz enviados à árvore binária.
#[must_use]
pub fn light_tree_signature(points: &[GpuLight], areas: &[GpuAreaLight]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    let mix = |h: &mut u64, bytes: &[u8]| {
        for &b in bytes {
            *h ^= u64::from(b);
            *h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    mix(&mut h, &(points.len() as u64).to_le_bytes());
    mix(&mut h, &(areas.len() as u64).to_le_bytes());
    mix(&mut h, bytemuck::cast_slice(points));
    mix(&mut h, bytemuck::cast_slice(areas));
    h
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

/// Entrada da máscara de sombra (`texture_2d_array<f32>`, sem filtro) no fragmento.
fn shadow_mask_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: false },
            view_dimension: wgpu::TextureViewDimension::D2Array,
            multisampled: false,
        },
        count: None,
    }
}

/// Entrada da textura de perfis IES (`texture_2d_array<f32>` `R16Float`, sem filtro: o shader lê
/// quatro texels e interpola na mão, para GPU e CPU darem o mesmo valor).
fn ies_texture_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    shadow_mask_entry(binding)
}

impl FrameLights {
    /// Layout do grupo 3 do `fs_direct` (as sete entradas da tabela do topo).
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
                shadow_mask_entry(4),
                shadow_mask_entry(5),
                ies_texture_entry(6),
            ],
        })
    }

    /// Cria os buffers e o bind group com o layout já criado por
    /// [`Self::create_bind_group_layout`] (o mesmo que o pipeline direto usa). As máscaras nascem no
    /// tamanho da tela (`width × height`, `RT_LIGHT_SHADOW_MAX` e `RT_AREA_SHADOW_MAX` camadas) e a
    /// textura IES com `IES_PROFILE_MAX` camadas (vazia até `apply_ies`).
    #[must_use]
    pub fn new(gpu: &mut GpuContext, capacity: u32, layout: &wgpu::BindGroupLayout, width: u32, height: u32) -> Self {
        assert!(capacity > 0, "FrameLights: capacidade 0 não tem o que ligar");
        let width = width.max(1);
        let height = height.max(1);
        let (mask, mask_view) = create_mask(gpu, "light.shadow.mask", width, height, RT_LIGHT_SHADOW_MAX, RT_LIGHT_SHADOW_FORMAT);
        let (area_mask, area_mask_view) = create_mask(gpu, "area.shadow.mask", width, height, RT_AREA_SHADOW_MAX, RT_AREA_SHADOW_FORMAT);
        let (ies, ies_view) = create_ies(gpu);
        let device = &gpu.device;
        let point_storage = create_storage(device, "hestia.frame_lights.point", capacity, GPU_LIGHT_BYTES);
        let point_count = create_uniform(device, "hestia.frame_lights.point.count", std::mem::size_of::<LightsCount>() as u64);
        let area_storage = create_storage(device, "hestia.frame_lights.area", capacity, GPU_AREA_LIGHT_BYTES);
        let area_count = create_uniform(device, "hestia.frame_lights.area.count", std::mem::size_of::<AreaLightsCount>() as u64);
        let shadow_storage = create_storage(device, "hestia.frame_lights.shadow", RT_LIGHT_SHADOW_MAX, GPU_LIGHT_BYTES);
        let area_shadow_storage = create_storage(device, "hestia.frame_lights.area_shadow", RT_AREA_SHADOW_MAX, GPU_AREA_LIGHT_BYTES);
        let light_tree_capacity = ((PT_MAX_POINT_LIGHTS + PT_MAX_AREA_LIGHTS) * 2).max(1);
        let light_tree_storage = create_storage(device, "hestia.frame_lights.light_tree", light_tree_capacity, GPU_LIGHT_TREE_NODE_BYTES);
        gpu.queue.write_buffer(&light_tree_storage, 0, bytemuck::bytes_of(&GpuLightTreeNode::empty()));
        let bind = create_bind_group(
            device,
            layout,
            &point_count,
            &point_storage,
            &area_count,
            &area_storage,
            &mask_view,
            &area_mask_view,
            &ies_view,
        );
        Self {
            capacity,
            point_storage,
            point_count,
            area_storage,
            area_count,
            shadow_storage,
            area_shadow_storage,
            light_tree_storage,
            light_tree_capacity,
            last_light_tree_sig: std::cell::Cell::new(None),
            last_has_local_lights: std::cell::Cell::new(false),
            _mask: mask,
            mask_view,
            _area_mask: area_mask,
            area_mask_view,
            _ies: ies,
            ies_view,
            layout: layout.clone(),
            bind,
            width,
            height,
        }
    }

    /// Recria as máscaras no tamanho novo e o bind group do grupo 3. O chamador já zerou
    /// `GpuContext::texture_bytes` (o `FrameGraph::resize` faz isso antes de recontar).
    pub fn resize(&mut self, gpu: &mut GpuContext, width: u32, height: u32) {
        let width = width.max(1);
        let height = height.max(1);
        if self.width == width && self.height == height {
            return;
        }
        let (mask, mask_view) = create_mask(gpu, "light.shadow.mask", width, height, RT_LIGHT_SHADOW_MAX, RT_LIGHT_SHADOW_FORMAT);
        let (area_mask, area_mask_view) = create_mask(gpu, "area.shadow.mask", width, height, RT_AREA_SHADOW_MAX, RT_AREA_SHADOW_FORMAT);
        self._mask = mask;
        self.mask_view = mask_view;
        self._area_mask = area_mask;
        self.area_mask_view = area_mask_view;
        self.bind = create_bind_group(
            &gpu.device,
            &self.layout,
            &self.point_count,
            &self.point_storage,
            &self.area_count,
            &self.area_storage,
            &self.mask_view,
            &self.area_mask_view,
            &self.ies_view,
        );
        self.width = width;
        self.height = height;
    }

    /// Buffer de contagem das luzes pontuais/spot (`LightsCount`, read-only no compute).
    #[must_use]
    pub fn point_count_buffer(&self) -> &wgpu::Buffer {
        &self.point_count
    }

    /// Storage buffer das luzes pontuais/spot empacotadas (`GpuLight`).
    #[must_use]
    pub fn point_storage_buffer(&self) -> &wgpu::Buffer {
        &self.point_storage
    }

    /// Buffer de contagem das luzes de área (`AreaLightsCount`, read-only no compute).
    #[must_use]
    pub fn area_count_buffer(&self) -> &wgpu::Buffer {
        &self.area_count
    }

    /// Storage buffer das luzes de área empacotadas (`GpuAreaLight`).
    #[must_use]
    pub fn area_storage_buffer(&self) -> &wgpu::Buffer {
        &self.area_storage
    }

    /// Storage buffer da árvore binária de luzes por importância (`GpuLightTreeNode`).
    #[must_use]
    pub fn light_tree_buffer(&self) -> &wgpu::Buffer {
        &self.light_tree_storage
    }

    /// `true` se o último upload continha pelo menos uma luz pontual, spot ou de área.
    #[must_use]
    pub fn has_local_lights(&self) -> bool {
        self.last_has_local_lights.get()
    }

    /// Bind group do grupo 3 (contagens, storages das luzes, máscaras e perfis IES).
    #[must_use]
    pub fn bind_group(&self) -> &wgpu::BindGroup {
        &self.bind
    }

    /// Buffer das luzes com `castShadow`, na ordem das camadas da máscara (`info.y`).
    #[must_use]
    pub fn shadow_lights(&self) -> &wgpu::Buffer {
        &self.shadow_storage
    }

    /// Visão da máscara `R32Float` em array (escrita pelo compute `light-shadow`, lida no `fs_direct`).
    #[must_use]
    pub fn mask_view(&self) -> &wgpu::TextureView {
        &self.mask_view
    }

    /// Buffer das luzes de área com `castShadow`, na ordem das camadas (`info.z`) — compute `area-shadow`.
    #[must_use]
    pub fn area_shadow_lights(&self) -> &wgpu::Buffer {
        &self.area_shadow_storage
    }

    /// Visão da máscara `R32Float` em array das luzes de área (W22a).
    #[must_use]
    pub fn area_mask_view(&self) -> &wgpu::TextureView {
        &self.area_mask_view
    }

    /// Visão da textura de perfis IES (`R16Float`, `texture_2d_array<f32>`).
    #[must_use]
    pub fn ies_view(&self) -> &wgpu::TextureView {
        &self.ies_view
    }

    /// Capacidade de cada buffer de luzes.
    #[must_use]
    pub const fn capacity(&self) -> u32 {
        self.capacity
    }

    /// Bytes dos buffers do grupo 3 (contabilidade do working set). As máscaras e a textura IES são
    /// texturas e entram na conta de `GpuContext::texture_bytes`, não aqui.
    #[must_use]
    pub fn bytes(&self) -> u64 {
        u64::from(self.capacity) * (GPU_LIGHT_BYTES as u64 + GPU_AREA_LIGHT_BYTES as u64)
            + u64::from(RT_LIGHT_SHADOW_MAX) * GPU_LIGHT_BYTES as u64
            + u64::from(RT_AREA_SHADOW_MAX) * GPU_AREA_LIGHT_BYTES as u64
            + u64::from(self.light_tree_capacity) * GPU_LIGHT_TREE_NODE_BYTES as u64
            + (std::mem::size_of::<LightsCount>() + std::mem::size_of::<AreaLightsCount>()) as u64
    }

    /// Seleciona, empacota e envia as luzes da cena para os buffers do frame.
    ///
    /// `camera` entra na **ordem** de importância (luzes mais fortes/perto primeiro quando a cena
    /// passa da capacidade) e na escolha das camadas de sombra (as [`RT_LIGHT_SHADOW_MAX`] mais
    /// relevantes). Cena sem luzes não reescreve os storages: só as contagens vão a zero.
    #[must_use]
    pub fn upload(&self, queue: &wgpu::Queue, lights: &[SceneLight], camera: [f32; 3]) -> FrameLightPacks {
        self.upload_with_frustum(queue, lights, camera, None)
    }

    /// Como [`Self::upload`], priorizando para as camadas de sombra as luzes com `castShadow` cujo
    /// alcance/cone intercepta o `frustum` da câmera antes de eventual sobra fora da tela.
    #[must_use]
    pub fn upload_in_frustum(&self, queue: &wgpu::Queue, lights: &[SceneLight], camera: [f32; 3], frustum: &Frustum) -> FrameLightPacks {
        self.upload_with_frustum(queue, lights, camera, Some(frustum))
    }

    fn upload_with_frustum(&self, queue: &wgpu::Queue, lights: &[SceneLight], camera: [f32; 3], frustum: Option<&Frustum>) -> FrameLightPacks {
        let point_selection = select_lights(lights, LightClass::PointSpot, self.capacity, camera);
        let point_subset: Vec<SceneLight> = point_selection.indices.iter().map(|&index| lights[index].clone()).collect();
        let mut point = resolve_lights(&point_subset, self.capacity);
        // W19a: as camadas de sombra são as luzes com `castShadow` mais relevantes na tela/importância,
        // não as de menor `id` que o empacotamento atribuiria. `info.y` é reescrito para 0…n−1.
        let shadow = assign_shadow_layers_in_frustum(&mut point, &point_subset, camera, frustum, RT_LIGHT_SHADOW_MAX);
        if !point.lights.is_empty() {
            queue.write_buffer(&self.point_storage, 0, bytemuck::cast_slice(&point.lights));
        }
        // z = 0: nenhuma camada publicada; quem executa o passe de sombra chama `set_shadow_layers`.
        let mut counts = point.counts();
        counts.count[2] = 0;
        queue.write_buffer(&self.point_count, 0, bytemuck::bytes_of(&counts));
        if !shadow.is_empty() {
            queue.write_buffer(&self.shadow_storage, 0, bytemuck::cast_slice(&shadow));
        }

        let area_selection = select_lights(lights, LightClass::Area, self.capacity, camera);
        let area_subset: Vec<SceneLight> = area_selection.indices.iter().map(|&index| lights[index].clone()).collect();
        let mut area = resolve_area_lights(&area_subset, self.capacity);
        // W22a: as camadas de sombra de área são as luzes com `castShadow` mais importantes; `info.z`
        // vira o índice e o pacote sai na ordem das camadas para o compute `area-shadow`.
        let area_layer_ids = select_area_shadow_lights(&area_subset, camera, RT_AREA_SHADOW_MAX);
        let area_shadow = assign_area_shadow_layers(&mut area, &area_layer_ids, RT_AREA_SHADOW_MAX);
        if !area.lights.is_empty() {
            queue.write_buffer(&self.area_storage, 0, bytemuck::cast_slice(&area.lights));
        }
        if !area_shadow.is_empty() {
            queue.write_buffer(&self.area_shadow_storage, 0, bytemuck::cast_slice(&area_shadow));
        }
        // z = 0: nenhuma camada de área publicada; o passe de sombra chama `set_area_shadow_layers`.
        queue.write_buffer(&self.area_count, 0, bytemuck::bytes_of(&area.counts()));

        // Atualiza a árvore binária de importância apenas acima do limiar (> 12 luzes) e quando mudou.
        // Sem luzes ou em cenas pequenas, a árvore nunca é construída nem consultada pelo shader.
        let total_lights = point.lights.len() + area.lights.len();
        self.last_has_local_lights.set(total_lights > 0);
        if total_lights <= LIGHT_TREE_MIN_LIGHTS {
            if self.last_light_tree_sig.get().is_some() {
                queue.write_buffer(&self.light_tree_storage, 0, bytemuck::bytes_of(&GpuLightTreeNode::empty()));
                self.last_light_tree_sig.set(None);
            }
        } else {
            let tree_sig = light_tree_signature(&point.lights, &area.lights);
            if self.last_light_tree_sig.get() != Some(tree_sig) {
                let tree_nodes = build_light_tree(&point.lights, &area.lights);
                if tree_nodes.is_empty() {
                    queue.write_buffer(&self.light_tree_storage, 0, bytemuck::bytes_of(&GpuLightTreeNode::empty()));
                    self.last_light_tree_sig.set(None);
                } else {
                    let max_nodes = self.light_tree_capacity as usize;
                    let upload_slice = &tree_nodes[..tree_nodes.len().min(max_nodes)];
                    queue.write_buffer(&self.light_tree_storage, 0, bytemuck::cast_slice(upload_slice));
                    self.last_light_tree_sig.set(Some(tree_sig));
                }
            }
        }

        FrameLightPacks {
            point,
            area,
            shadow,
            area_shadow,
        }
    }

    /// Publica quantas camadas de sombra foram desenhadas neste frame (`LightsCount.count.z`).
    ///
    /// `layers = 0` desliga a leitura da máscara no `fs_direct` (sem BVH, sem sombras ou cena sem
    /// luzes com `castShadow`) e mantém a saída de hoje. `light_count` é o `x` do uniform.
    pub fn set_shadow_layers(&self, queue: &wgpu::Queue, light_count: u32, layers: u32) {
        self.set_shadow_layers_with_filter(queue, light_count, layers, 0);
    }

    /// Como [`Self::set_shadow_layers`], informando também o raio (0, 1 ou 2 texels) do filtro
    /// bilateral de penumbra das luzes artificiais em `LightsCount.count.w`.
    pub fn set_shadow_layers_with_filter(&self, queue: &wgpu::Queue, light_count: u32, layers: u32, filter_radius: u32) {
        let layers = layers.min(RT_LIGHT_SHADOW_MAX);
        let counts = LightsCount {
            count: [light_count, self.capacity, layers, filter_radius.min(2)],
        };
        queue.write_buffer(&self.point_count, 0, bytemuck::bytes_of(&counts));
    }

    /// Publica quantas camadas de sombra de área foram desenhadas neste frame
    /// (`AreaLightsCount.count.z`). `layers = 0` desliga a leitura da máscara de área.
    pub fn set_area_shadow_layers(&self, queue: &wgpu::Queue, area_light_count: u32, layers: u32) {
        let layers = layers.min(RT_AREA_SHADOW_MAX);
        let counts = AreaLightsCount {
            count: [area_light_count, self.capacity, layers, 0],
        };
        queue.write_buffer(&self.area_count, 0, bytemuck::bytes_of(&counts));
    }

    /// Envia somente a textura de perfis IES (chamado apenas quando o conjunto de perfis muda).
    pub fn upload_ies_texture(&self, queue: &wgpu::Queue, ies: &IesPack) {
        if ies.count() > 0 {
            write_ies_texture(queue, &self._ies, ies);
        }
    }

    /// Carimba `info.w = camada + 1` nas luzes com perfil e reescreve apenas os buffers do frame.
    pub fn stamp_ies(&self, queue: &wgpu::Queue, packs: &mut FrameLightPacks, ies: &IesPack) -> u32 {
        if ies.count() == 0 {
            return 0;
        }
        let point = ies_lights::stamp_point_pack(&mut packs.point, ies);
        let area = ies_lights::stamp_area_pack(&mut packs.area, ies);
        if !packs.point.lights.is_empty() {
            queue.write_buffer(&self.point_storage, 0, bytemuck::cast_slice(&packs.point.lights));
        }
        if !packs.area.lights.is_empty() {
            queue.write_buffer(&self.area_storage, 0, bytemuck::cast_slice(&packs.area.lights));
        }
        // As cópias na ordem das camadas de sombra vêm do `upload`; o `info.w` delas também precisa
        // acompanhar, senão a luz sombreada perde o perfil. A camada de sombra é o `info[1]`.
        let mut changed = false;
        for record in &mut packs.shadow {
            if let Some(source) = packs.point.lights.iter().find(|candidate| candidate.info[1] == record.info[1]) {
                record.info[3] = source.info[3];
                changed = true;
            }
        }
        if changed {
            queue.write_buffer(&self.shadow_storage, 0, bytemuck::cast_slice(&packs.shadow));
        }
        (point + area) as u32
    }

    /// Envia os perfis IES para a textura e carimba `info.w = camada + 1` nas luzes com perfil
    /// (`0` = sem perfil). Devolve quantas luzes ganharam perfil.
    ///
    /// Reescreve os storages do ponto e da área (e as cópias das camadas de sombra) com os registros
    /// carimbados. Sem nenhum perfil, **não escreve nada** e a cena fica bit a bit a de hoje.
    pub fn apply_ies(&self, queue: &wgpu::Queue, packs: &mut FrameLightPacks, ies: &IesPack) -> u32 {
        if ies.count() == 0 {
            return 0;
        }
        self.upload_ies_texture(queue, ies);
        self.stamp_ies(queue, packs, ies)
    }
}

fn intersects_sphere(frustum: &Frustum, center: [f32; 3], radius: f32) -> bool {
    for plane in &frustum.planes {
        if plane.distance(center) < -radius - CULL_EPSILON {
            return false;
        }
    }
    true
}

/// `true` quando o volume de influência de uma luz pontual/spot intercepta o `frustum` da câmera.
#[must_use]
pub fn light_intersects_frustum(light: &SceneLight, frustum: &Frustum) -> bool {
    let Some(range) = effective_reach(light, LightClass::PointSpot) else {
        return false;
    };
    let pos = [light.position.x, light.position.y, light.position.z];
    if light.kind == LightKind::Spot {
        if let Some(dir) = light.direction {
            let len = (dir.x * dir.x + dir.y * dir.y + dir.z * dir.z).sqrt();
            if len.is_finite() && len > 1.0e-6 {
                let outer_deg = light.outer_cone_deg.unwrap_or(180.0);
                if outer_deg.is_finite() && outer_deg <= 180.0 {
                    let cos_half = (outer_deg * std::f32::consts::PI / 360.0).cos();
                    if cos_half > 0.25 {
                        let axis = [dir.x / len, dir.y / len, dir.z / len];
                        let center = [
                            pos[0] + axis[0] * (0.5 * range),
                            pos[1] + axis[1] * (0.5 * range),
                            pos[2] + axis[2] * (0.5 * range),
                        ];
                        let radius = range * (1.25 - cos_half).max(0.25).sqrt();
                        return intersects_sphere(frustum, center, radius);
                    }
                }
            }
        }
    }
    intersects_sphere(frustum, pos, range)
}

/// Índices das até `max` luzes pontuais/spot com `castShadow` selecionadas para sombra.
///
/// Quando `frustum` é fornecido, luzes que interceptam o frustum da tela têm prioridade sobre luzes
/// fora da câmera; dentro de cada grupo, ordena por importância (`I/d²`), empate por `id` e índice.
#[must_use]
pub fn select_shadow_lights_ranked(subset: &[SceneLight], camera: [f32; 3], frustum: Option<&Frustum>, max: u32) -> Vec<usize> {
    if max == 0 {
        return Vec::new();
    }
    let mut ranked: Vec<(usize, bool, f32)> = Vec::new();
    for (index, light) in subset.iter().enumerate() {
        if !light.cast_shadow || effective_reach(light, LightClass::PointSpot).is_none() {
            continue;
        }
        let in_frustum = frustum.is_none_or(|f| light_intersects_frustum(light, f));
        ranked.push((index, in_frustum, importance(light, camera)));
    }
    ranked.sort_by(|a, b| {
        b.1.cmp(&a.1)
            .then_with(|| b.2.total_cmp(&a.2))
            .then_with(|| subset[a.0].id.cmp(&subset[b.0].id))
            .then_with(|| a.0.cmp(&b.0))
    });
    ranked.into_iter().take(max as usize).map(|(index, _, _)| index).collect()
}

/// Reescreve o `info.y` das luzes com `castShadow` para as camadas 0…n−1 (as `max` mais importantes)
/// e devolve os registros na ordem das camadas. As demais perdem a flag e ficam sem máscara.
///
/// A importância é a mesma de [`select_lights`] (intensidade / distância à câmera²); empate pelo
/// `id` e depois pela posição no pacote, então a ordem é total e repetível.
#[cfg(test)]
fn assign_shadow_layers(pack: &mut LightPack, subset: &[SceneLight], camera: [f32; 3], max: u32) -> Vec<crate::lights::GpuLight> {
    assign_shadow_layers_in_frustum(pack, subset, camera, None, max)
}

fn assign_shadow_layers_in_frustum(
    pack: &mut LightPack,
    subset: &[SceneLight],
    camera: [f32; 3],
    frustum: Option<&Frustum>,
    max: u32,
) -> Vec<crate::lights::GpuLight> {
    use crate::lights::{LIGHT_FLAG_CAST_SHADOW, SHADOW_MASK_NONE};
    let by_id: BTreeMap<&str, &SceneLight> = subset.iter().map(|light| (light.id.as_str(), light)).collect();
    let mut ranked: Vec<(usize, bool, f32)> = Vec::new();
    for (index, record) in pack.lights.iter().enumerate() {
        if record.info[0] & LIGHT_FLAG_CAST_SHADOW == 0 {
            continue;
        }
        let Some(light) = by_id.get(pack.ids[index].as_str()) else {
            continue;
        };
        let in_frustum = frustum.is_none_or(|f| light_intersects_frustum(light, f));
        ranked.push((index, in_frustum, importance(light, camera)));
    }
    ranked.sort_by(|a, b| {
        b.1.cmp(&a.1)
            .then_with(|| b.2.total_cmp(&a.2))
            .then_with(|| pack.ids[a.0].cmp(&pack.ids[b.0]))
            .then_with(|| a.0.cmp(&b.0))
    });
    let mut shadow = Vec::new();
    for (rank, (index, _, _)) in ranked.iter().enumerate() {
        if (rank as u32) < max {
            pack.lights[*index].info[1] = rank as u32;
            shadow.push(pack.lights[*index]);
        } else {
            pack.lights[*index].info[0] &= !LIGHT_FLAG_CAST_SHADOW;
            pack.lights[*index].info[1] = SHADOW_MASK_NONE;
        }
    }
    shadow
}

fn create_mask(gpu: &mut GpuContext, label: &str, width: u32, height: u32, layers: u32, format: wgpu::TextureFormat) -> (wgpu::Texture, wgpu::TextureView) {
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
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
    });
    gpu.texture_bytes += crate::gpu::texture_bytes_for(format, width, height) * u64::from(layers);
    let view = texture.create_view(&wgpu::TextureViewDescriptor {
        label: Some(label),
        dimension: Some(wgpu::TextureViewDimension::D2Array),
        ..wgpu::TextureViewDescriptor::default()
    });
    (texture, view)
}

/// Textura dos perfis IES (`R16Float`, 128 × 64, `IES_PROFILE_MAX` camadas), vazia até `apply_ies`.
fn create_ies(gpu: &mut GpuContext) -> (wgpu::Texture, wgpu::TextureView) {
    let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("hestia.frame_lights.ies"),
        size: wgpu::Extent3d {
            width: IES_TEXTURE_WIDTH,
            height: IES_TEXTURE_HEIGHT,
            depth_or_array_layers: IES_PROFILE_MAX,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: FRAME_LIGHTS_IES_FORMAT,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    gpu.texture_bytes += crate::gpu::texture_bytes_for(FRAME_LIGHTS_IES_FORMAT, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT) * u64::from(IES_PROFILE_MAX);
    let view = texture.create_view(&wgpu::TextureViewDescriptor {
        label: Some("hestia.frame_lights.ies.view"),
        dimension: Some(wgpu::TextureViewDimension::D2Array),
        ..wgpu::TextureViewDescriptor::default()
    });
    (texture, view)
}

/// Escreve as camadas do pacote IES na textura (`128 × 64 × camadas`, `R16Float`).
fn write_ies_texture(queue: &wgpu::Queue, texture: &wgpu::Texture, ies: &IesPack) {
    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        bytemuck::cast_slice(&ies.texels),
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            // 128 texels de 2 B = 256 B por linha (o alinhamento exigido pelo wgpu).
            bytes_per_row: Some(IES_TEXTURE_WIDTH * 2),
            rows_per_image: Some(IES_TEXTURE_HEIGHT),
        },
        wgpu::Extent3d {
            width: IES_TEXTURE_WIDTH,
            height: IES_TEXTURE_HEIGHT,
            depth_or_array_layers: ies.count(),
        },
    );
}

#[allow(clippy::too_many_arguments)]
fn create_bind_group(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    point_count: &wgpu::Buffer,
    point_storage: &wgpu::Buffer,
    area_count: &wgpu::Buffer,
    area_storage: &wgpu::Buffer,
    mask_view: &wgpu::TextureView,
    area_mask_view: &wgpu::TextureView,
    ies_view: &wgpu::TextureView,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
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
            wgpu::BindGroupEntry {
                binding: 4,
                resource: wgpu::BindingResource::TextureView(mask_view),
            },
            wgpu::BindGroupEntry {
                binding: 5,
                resource: wgpu::BindingResource::TextureView(area_mask_view),
            },
            wgpu::BindGroupEntry {
                binding: 6,
                resource: wgpu::BindingResource::TextureView(ies_view),
            },
        ],
    })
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

    #[test]
    fn camadas_de_sombra_sao_as_mais_importantes_e_limitadas() {
        // Câmera na origem; mesmo `I` ⇒ a importância é 100/d²: perto (d=1) = 100, meio (d=1,5) ≈ 44,44,
        // longe (d=2) = 25. `resolve_lights` ordena por id (longe, meio, perto); as camadas voltam
        // pela importância (perto → 0, meio → 1) e longe perde a flag.
        let mut perto = point("perto", 0.0, 0.0, 1.0, 100.0, Some(100.0));
        perto.cast_shadow = true;
        let mut meio = point("meio", 0.0, 0.0, 1.5, 100.0, Some(100.0));
        meio.cast_shadow = true;
        let mut longe = point("longe", 0.0, 0.0, 2.0, 100.0, Some(100.0));
        longe.cast_shadow = true;
        let lights = vec![perto, longe, meio];
        let mut pack = resolve_lights(&lights, 8);
        let shadow = assign_shadow_layers(&mut pack, &lights, [0.0; 3], 2);
        assert_eq!(pack.ids, vec!["longe".to_owned(), "meio".to_owned(), "perto".to_owned()]);
        assert_eq!(shadow.len(), 2);
        assert_eq!(shadow[0].info[1], 0, "perto é a camada 0");
        assert_eq!(shadow[1].info[1], 1, "meio é a camada 1");
        assert_eq!(pack.lights[0].info[1], SHADOW_MASK_NONE, "longe fica sem máscara");
        assert_eq!(pack.lights[0].info[0] & LIGHT_FLAG_CAST_SHADOW, 0, "longe perde a flag");
    }

    #[test]
    fn sem_cast_shadow_nao_ha_camada_e_o_limite_zero_desliga_tudo() {
        // Cena sem luz com `castShadow`: a máscara fica vazia.
        let sem = point("a", 0.0, 0.0, 1.0, 100.0, Some(100.0));
        let mut pack = resolve_lights(std::slice::from_ref(&sem), 8);
        assert!(assign_shadow_layers(&mut pack, std::slice::from_ref(&sem), [0.0; 3], 8).is_empty());
        assert_eq!(pack.lights[0].info[1], SHADOW_MASK_NONE);

        // Limite 0 (máscara desligada): a luz com `castShadow` também perde a flag.
        let mut com = point("b", 0.0, 0.0, 2.0, 100.0, Some(100.0));
        com.cast_shadow = true;
        let mut pack = resolve_lights(std::slice::from_ref(&com), 8);
        assert!(assign_shadow_layers(&mut pack, std::slice::from_ref(&com), [0.0; 3], 0).is_empty());
        assert_eq!(pack.lights[0].info[1], SHADOW_MASK_NONE, "limite 0 desliga todas");
        assert_eq!(pack.lights[0].info[0] & LIGHT_FLAG_CAST_SHADOW, 0);
    }

    #[test]
    fn selecao_de_sombra_prioriza_luz_no_frustum_sobre_luz_atras_da_camera() {
        use render_core::Camera;
        // Câmera em (0,0,1.7) olhando para +Y (0,5,1.7).
        let camera = Camera::look_at(Vec3::new(0.0, 0.0, 1.7), Vec3::new(0.0, 5.0, 1.7), Vec3::new(0.0, 0.0, 1.0));
        let vp = camera.projection_matrix(16.0 / 9.0, true).unwrap().mul_mat4(&camera.view_matrix().unwrap());
        let frustum = Frustum::from_view_projection(&vp);

        // Luz atrás da câmera (y = -5) com alcance curto (2 m): mais próxima que a luz visível, mas fora do frustum.
        let mut atras = point("atras", 0.0, -5.0, 2.0, 800.0, Some(2.0));
        atras.cast_shadow = true;
        // Luz à frente no campo de visão (y = 6), com alcance cobrindo a cena visível.
        let mut visivel = SceneLight {
            id: "visivel".to_owned(),
            kind: LightKind::Spot,
            position: Vec3::new(0.0, 6.0, 2.7),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            color: "#ffffff".to_owned(),
            intensity: 600.0,
            unit: "cd".to_owned(),
            range: Some(6.0),
            inner_cone_deg: Some(35.0),
            outer_cone_deg: Some(60.0),
            cast_shadow: true,
            ..SceneLight::default()
        };
        assert!(!light_intersects_frustum(&atras, &frustum));
        assert!(light_intersects_frustum(&visivel, &frustum));

        let lights = vec![atras.clone(), visivel.clone()];
        let ranked = select_shadow_lights_ranked(&lights, [0.0, 0.0, 1.7], Some(&frustum), 1);
        assert_eq!(ranked, vec![1], "spot visível ganha a única vaga de sombra");

        // Com frustum None, a mais próxima (atrás) venceria por I/d².
        let sem_frustum = select_shadow_lights_ranked(&lights, [0.0, 0.0, 1.7], None, 1);
        assert_eq!(sem_frustum, vec![0]);

        // Com alcance inválido na visível, só a válida entra.
        visivel.range = Some(0.0);
        assert_eq!(select_shadow_lights_ranked(&[atras, visivel], [0.0, 0.0, 1.7], Some(&frustum), 1), vec![0]);
    }

    #[test]
    fn assinatura_da_arvore_de_luzes_e_estavel_e_sensivel_a_mudancas() {
        let mut p1: GpuLight = bytemuck::Zeroable::zeroed();
        p1.pos_range = [1.0, 2.0, 3.0, 10.0];
        p1.color_int = [1.0, 0.9, 0.8, 50.0];
        let mut p2 = p1;
        let s1 = light_tree_signature(&[p1], &[]);
        let s2 = light_tree_signature(&[p2], &[]);
        assert_eq!(s1, s2);
        p2.color_int[3] = 75.0;
        let s3 = light_tree_signature(&[p2], &[]);
        assert_ne!(s1, s3);
    }
}
