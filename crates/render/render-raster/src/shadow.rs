//! Sombras do sol (F2.4): CSM de 4 cascatas com encaixe de texel e o passe de profundidade.
//!
//! Parte CPU (sem GPU, testável): divisão das cascatas, esfera de cada fatia do frustum, matriz
//! ortográfica da luz e encaixe de texel. Parte GPU: textura `shadow.csm` (`texture_2d_array`
//! `Depth32Float`) e o passe depth-only que desenha as malhas já em mundo por cascata.
//!
//! **Convenções da profundidade de luz (decididas aqui, usadas por `screen.wgsl`):**
//! - a luz é ortográfica; o mapa é **reverse-Z** como a câmera (`SPEC-CAMERA §4.3`): limpa com
//!   `0` (o fundo do volume, longe do sol) e o bloqueador mais perto do sol tem o maior valor;
//! - `d = (zmax − dist_luz) / (zmax − zmin)`, com `dist_luz` medida ao longo da direção de visada da
//!   luz; `d = 1` na face do sol e `d = 0` no fundo. Em metros, `Δz = (d_mapa − d_receptor)·depth_range`;
//! - teste: receptor **iluminado** ⇔ `d_receptor ≥ d_mapa`; bloqueador ⇔ `d_mapa > d_receptor`;
//! - sem corte de faces no passe de sombra: paredes finas projetam dos dois lados e um sólido apoiado
//!   no piso continua ocluindo; a acne é tratada no shader do receptor (normal geométrica + constante +
//!   inclinação), no gap de plano de cada tap do PCSS (`shadow_bias.rs`, W25b), na terminação suave em
//!   `n·l` pequeno e, desde a W63, por dois mecanismos adicionais: o **gate geométrico** em
//!   `screen.wgsl` (face vista pelo lado de trás não recebe sol direto) e o **bias do caster** gravado
//!   no próprio mapa (`shadow.wgsl`: `const·texel + slopeScale·|dFdx,dFdy|`), que empurra o plano para
//!   longe do sol sem deslocar a silhueta nem soltar o contato da sombra.
//!
//! **Encaixe de texel:** `texel = 2·raio/resolução`. O centro da esfera é projetado nos eixos da luz
//! e arredondado a múltiplos de `texel`; assim a translação da matriz é múltipla do texel e a
//! sombra não "anda" quando a câmera se move menos que um texel.

use bytemuck::{Pod, Zeroable};
use render_core::{Camera, Mat4, Projection, ShadowPlan};

use crate::culling::{cull, Frustum};
use crate::gpu::GpuContext;
use crate::params::{
    SHADOW_BLEND_FRACTION, SHADOW_BLOCKER_MIN_TEXELS, SHADOW_BLOCKER_SEARCH_DEPTH_M, SHADOW_CASCADE_RANGE_M, SHADOW_CASTER_CONST_TEXELS,
    SHADOW_CASTER_SLOPE_SCALE, SHADOW_CONST_BIAS_TEXELS, SHADOW_CONTACT_HARDENING, SHADOW_DEPTH_PADDING_M, SHADOW_LIGHT_TAN_MAX, SHADOW_LIGHT_TAN_MIN,
    SHADOW_MAX_CASCADES, SHADOW_NORMAL_OFFSET_TEXELS, SHADOW_PENUMBRA_MAX_TEXELS, SHADOW_SLOPE_BIAS_TEXELS, SHADOW_SPLIT_LAMBDA,
};
use crate::pipeline::RasterPipelines;
use crate::upload::UploadedEntity;

/// Formato do `shadow.csm`: profundidade 32 bits, reverse-Z (limpa com 0).
pub const SHADOW_DEPTH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Depth32Float;

type V3 = [f64; 3];

fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn scale(a: V3, s: f64) -> V3 {
    [a[0] * s, a[1] * s, a[2] * s]
}

fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

fn norm(a: V3) -> f64 {
    dot(a, a).sqrt()
}

fn normalized(a: V3) -> Option<V3> {
    let length = norm(a);
    (length > f64::EPSILON && length.is_finite()).then(|| scale(a, 1.0 / length))
}

fn to_v3(v: [f32; 3]) -> V3 {
    [f64::from(v[0]), f64::from(v[1]), f64::from(v[2])]
}

/// Divisão prática de cascatas (`SPEC-GI-RT-SOMBRAS §7.3`): `N+1` valores de `near` a `far`,
/// `c_i = λ·n·(f/n)^(i/N) + (1−λ)·(n + (i/N)·(f−n))`. Os extremos são exatamente `near` e `far`.
/// Com `cascades = 0` a lista é vazia.
#[must_use]
pub fn cascade_splits(near: f32, far: f32, cascades: u32, lambda: f32) -> Vec<f32> {
    if cascades == 0 {
        return Vec::new();
    }
    let (n, f, lambda) = (f64::from(near), f64::from(far), f64::from(lambda));
    let count = f64::from(cascades);
    (0..=cascades)
        .map(|i| {
            if i == 0 {
                return near;
            }
            if i == cascades {
                return far;
            }
            let p = f64::from(i) / count;
            let logarithmic = n * (f / n).powf(p);
            let uniform = n + p * (f - n);
            (lambda * logarithmic + (1.0 - lambda) * uniform) as f32
        })
        .collect()
}

/// `tan(θ)` do tamanho aparente do sol para `shadows.sharpness` em `[0, 1]`:
/// `tan θ = TAN_MAX + (TAN_MIN − TAN_MAX)·sharpness` (0 = penumbra máxima, 1 = mínima).
#[must_use]
pub fn light_tan(sharpness: f64) -> f32 {
    let s = sharpness.clamp(0.0, 1.0) as f32;
    SHADOW_LIGHT_TAN_MAX + (SHADOW_LIGHT_TAN_MIN - SHADOW_LIGHT_TAN_MAX) * s
}

/// Os oito cantos da fatia do frustum entre as profundidades `d0` e `d1` (ao longo da visada).
/// Perspectiva: meia-largura `d·tan(fovY/2)`; ortográfica: meias dimensões constantes.
#[must_use]
pub fn slice_corners(camera: &Camera, aspect: f32, d0: f32, d1: f32) -> Option<[V3; 8]> {
    let basis = camera.basis()?;
    let origin = to_v3([camera.position.x, camera.position.y, camera.position.z]);
    let forward = to_v3([basis.forward.x, basis.forward.y, basis.forward.z]);
    let right = to_v3([basis.right.x, basis.right.y, basis.right.z]);
    let up = to_v3([basis.up.x, basis.up.y, basis.up.z]);
    let aspect = f64::from(aspect);
    let half_at = |depth: f64| -> (f64, f64) {
        match camera.projection {
            Projection::Perspective => {
                let tan_y = f64::from(camera.tan_half_fov_y());
                (depth * tan_y * aspect, depth * tan_y)
            }
            Projection::Orthographic => {
                let half_h = f64::from(camera.ortho_height) * 0.5;
                (half_h * aspect, half_h)
            }
        }
    };
    let mut corners = [[0.0_f64; 3]; 8];
    let mut index = 0;
    for depth in [f64::from(d0), f64::from(d1)] {
        let (half_w, half_h) = half_at(depth);
        let center = add(origin, scale(forward, depth));
        for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
            corners[index] = add(add(center, scale(right, sx * half_w)), scale(up, sy * half_h));
            index += 1;
        }
    }
    Some(corners)
}

/// Esfera que contém a fatia do frustum: centro = média dos 8 cantos, raio = maior distância
/// do centro a um canto (a esfera contém os cantos por construção).
#[must_use]
pub fn slice_bounding_sphere(camera: &Camera, aspect: f32, d0: f32, d1: f32) -> Option<([f64; 3], f64)> {
    let corners = slice_corners(camera, aspect, d0, d1)?;
    let center = scale(corners.iter().fold([0.0; 3], |acc, c| add(acc, *c)), 1.0 / 8.0);
    let radius = corners.iter().map(|c| norm(sub(*c, center))).fold(0.0_f64, f64::max);
    Some((center, radius))
}

/// Base da luz: `forward` aponta do sol para a cena; `right`/`up` formam a base ortonormal do
/// plano da sombra. Só depende da direção do sol (é estável quando a câmera se move).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LightBasis {
    pub right: [f64; 3],
    pub up: [f64; 3],
    pub forward: [f64; 3],
}

/// Base da luz a partir de `sun_dir` (direção **até** o sol, como em `FrameUniforms.sun_dir`).
#[must_use]
pub fn light_basis(sun_dir: [f32; 3]) -> Option<LightBasis> {
    let to_sun = normalized(to_v3(sun_dir))?;
    let forward = scale(to_sun, -1.0);
    // Z-up: a referência é o eixo vertical; no zênite (sol quase em Z) usa-se Y para não degenerar.
    let hint = if to_sun[2].abs() > 0.999 { [0.0, 1.0, 0.0] } else { [0.0, 0.0, 1.0] };
    let right = normalized(cross(forward, hint))?;
    let up = cross(right, forward);
    Some(LightBasis { right, up, forward })
}

/// Arredonda `value` ao múltiplo de `texel` mais próximo (encaixe de texel).
#[must_use]
pub fn snap_to_texel(value: f64, texel: f64) -> f64 {
    (value / texel).round() * texel
}

/// Uma cascata: matriz mundo→clip da luz (ortográfica, reverse-Z) e os números que o shader usa.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ShadowCascade {
    /// Matriz em colunas (`[coluna][linha]`), como `mat4x4<f32>` do WGSL.
    pub view_proj: [[f32; 4]; 4],
    /// Distância de visão em que esta cascata termina (`split_far`).
    pub split_far: f32,
    /// Tamanho do texel no mundo (m): `2·raio/resolução`.
    pub texel_world: f32,
    /// Extensão do volume da luz em profundidade (m): converte `Δd` em metros.
    pub depth_range: f32,
    /// Início da faixa de blend com a cascata seguinte (`split_far − 10 %` da fatia).
    pub blend_start: f32,
}

/// Parâmetros do passe de sombra vindos do plano (`QualityPlan::shadow`) e de `shadows.sharpness`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ShadowParams {
    pub plan: ShadowPlan,
    /// `tan θ` do tamanho aparente do sol (ver [`light_tan`]).
    pub light_tan: f32,
}

/// Conjunto de cascatas de um frame.
#[derive(Debug, Clone, PartialEq)]
pub struct ShadowFrame {
    pub cascades: Vec<ShadowCascade>,
}

/// Deslocamento máximo tolerado do centro da cascata em NDC da luz (`[-1, 1]`) antes de
/// forçar atualização imediata da cascata distante em cortes/teleportes de câmera (F6c).
// fonte: ficha F6c — mantém escalonamento contínuo em órbita e evita defasagem em saltos > 35 %.
pub const SHADOW_STAGGER_MAX_NDC_SHIFT: f32 = 0.35;

/// Máscara de bits das cascatas atualizadas em um quadro em movimento: sempre mantém a cascata 0
/// (perto da câmera) e alterna uma cascata distante por quadro (`1..cascade_count`), reduzindo
/// draws em órbita/caminhada sem desalinhamento de matriz.
#[must_use]
pub const fn staggered_cascade_mask(cascade_count: usize, frame_index: u64) -> u32 {
    if cascade_count <= 1 {
        return 1;
    }
    let far_count = cascade_count - 1;
    let far_slot = 1 + ((frame_index as usize) % far_count);
    1_u32 | (1_u32 << far_slot)
}

/// Refina `base_mask` forçando atualização imediata de qualquer cascata distante cujo centro em
/// espaço de luz ou intervalo de profundidade tenha saltado além da tolerância desde `previous` (F6c).
#[must_use]
pub fn staggered_cascade_mask_guarded(fresh: &ShadowFrame, previous: &ShadowFrame, base_mask: u32) -> u32 {
    let mut mask = base_mask | 1_u32;
    for (idx, cascade) in fresh.cascades.iter().enumerate() {
        if idx >= 32 || (mask & (1_u32 << idx)) != 0 {
            continue;
        }
        let stale = match previous.cascades.get(idx) {
            None => true,
            Some(prev) => {
                let shift_x = (cascade.view_proj[3][0] - prev.view_proj[3][0]).abs();
                let shift_y = (cascade.view_proj[3][1] - prev.view_proj[3][1]).abs();
                let depth_delta = (cascade.depth_range - prev.depth_range).abs();
                shift_x.max(shift_y) > SHADOW_STAGGER_MAX_NDC_SHIFT || depth_delta > 0.10 * cascade.depth_range.max(1.0)
            }
        };
        if stale {
            mask |= 1_u32 << idx;
        }
    }
    mask
}

/// Combina as cascatas recém-renderizadas (`cascade_mask`) com as cascatas distantes preservadas do
/// quadro anterior, garantindo que cada camada do mapa de profundidade case com sua matriz `view_proj`.
#[must_use]
pub fn merge_staggered_shadow_frame(fresh: &ShadowFrame, previous: &ShadowFrame, cascade_mask: u32) -> ShadowFrame {
    let cascades = fresh
        .cascades
        .iter()
        .enumerate()
        .map(|(idx, cascade)| {
            if idx < 32 && (cascade_mask & (1_u32 << idx)) != 0 {
                *cascade
            } else {
                previous.cascades.get(idx).copied().unwrap_or(*cascade)
            }
        })
        .collect();
    ShadowFrame { cascades }
}

/// Monta as cascatas do frame. `scene_bounds` é o AABB de mundo `[min xyz, max xyz]` das malhas
/// visíveis: o volume da luz cobre o AABB em profundidade, para pegar casters fora do frustum.
/// `None` ⇒ só a esfera da cascata. `None` também quando o plano é inválido.
#[must_use]
pub fn build_shadow_frame(
    camera: &Camera,
    aspect: f32,
    sun_dir: [f32; 3],
    resolution: u32,
    cascades: u32,
    scene_bounds: Option<[f32; 6]>,
) -> Option<ShadowFrame> {
    if cascades == 0 || resolution == 0 || cascades as usize > SHADOW_MAX_CASCADES {
        return None;
    }
    let basis = light_basis(sun_dir)?;
    let far = camera.far.min(SHADOW_CASCADE_RANGE_M);
    let splits = cascade_splits(camera.near, far, cascades, SHADOW_SPLIT_LAMBDA);
    let scene_range = scene_bounds.map(|b| depth_range_of_box(&basis, b));
    let mut out = Vec::with_capacity(cascades as usize);
    for index in 0..cascades as usize {
        let (split_near, split_far) = (splits[index], splits[index + 1]);
        let (center, radius) = slice_bounding_sphere(camera, aspect, split_near, split_far)?;
        if !(radius > 0.0 && radius.is_finite()) {
            return None;
        }
        let texel = 2.0 * radius / f64::from(resolution);
        // Encaixe: o centro é arredondado nos eixos da luz; a translação vira múltipla do texel.
        let snapped_x = snap_to_texel(dot(center, basis.right), texel);
        let snapped_y = snap_to_texel(dot(center, basis.up), texel);
        let center_depth = dot(center, basis.forward);
        let (mut zmin, mut zmax) = (center_depth - radius, center_depth + radius);
        if let Some((lo, hi)) = scene_range {
            zmin = zmin.min(lo);
            zmax = zmax.max(hi);
        }
        zmin -= f64::from(SHADOW_DEPTH_PADDING_M);
        zmax += f64::from(SHADOW_DEPTH_PADDING_M);
        let depth = zmax - zmin;
        // Linhas da matriz: x_ndc = (p·R − sx)/r; y_ndc = (p·U − sy)/r; z_ndc = (zmax − p·F)/D.
        let r = radius;
        let rows = [
            [basis.right[0] / r, basis.right[1] / r, basis.right[2] / r, -snapped_x / r],
            [basis.up[0] / r, basis.up[1] / r, basis.up[2] / r, -snapped_y / r],
            [-basis.forward[0] / depth, -basis.forward[1] / depth, -basis.forward[2] / depth, zmax / depth],
            [0.0, 0.0, 0.0, 1.0],
        ];
        let mut view_proj = [[0.0_f32; 4]; 4];
        for (column, values) in view_proj.iter_mut().enumerate() {
            for (row, value) in values.iter_mut().enumerate() {
                *value = rows[row][column] as f32;
            }
        }
        let blend_start = split_far - SHADOW_BLEND_FRACTION * (split_far - split_near);
        out.push(ShadowCascade {
            view_proj,
            split_far,
            texel_world: texel as f32,
            depth_range: depth as f32,
            blend_start,
        });
    }
    Some(ShadowFrame { cascades: out })
}

/// Intervalo `[min, max]` da projeção de um AABB sobre o eixo de visada da luz.
fn depth_range_of_box(basis: &LightBasis, bounds: [f32; 6]) -> (f64, f64) {
    let mut lo = f64::INFINITY;
    let mut hi = f64::NEG_INFINITY;
    for x in [bounds[0], bounds[3]] {
        for y in [bounds[1], bounds[4]] {
            for z in [bounds[2], bounds[5]] {
                let value = dot([f64::from(x), f64::from(y), f64::from(z)], basis.forward);
                lo = lo.min(value);
                hi = hi.max(value);
            }
        }
    }
    (lo, hi)
}

/// Cascata no formato do uniform (`mat4` + `vec4` com `split_far`, texel, profundidade, blend).
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct ShadowCascadeGpu {
    pub view_proj: [[f32; 4]; 4],
    /// `(split_far, texel_world, depth_range, blend_start)`.
    pub info: [f32; 4],
}

/// Uniform do `fs_direct`, 368 bytes (múltiplo de 16). Espelha `struct ShadowData` do WGSL.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct ShadowUniform {
    /// `(cascatas, resolução, taps do bloqueador, taps do filtro)`; `cascatas = 0` desliga a sombra.
    pub counts: [u32; 4],
    /// `(tan θ, profundidade da busca em m, teto da penumbra em texels, contato)`.
    pub params_a: [f32; 4],
    /// `(raio mínimo da busca em texels, offset da normal em texels, bias constante, bias de inclinação)`.
    pub params_b: [f32; 4],
    pub cascades: [ShadowCascadeGpu; SHADOW_MAX_CASCADES],
}

/// Uniform do passe de profundidade de uma cascata (80 bytes, múltiplo de 16). Espelha
/// `struct ShadowPass` do WGSL: a matriz e o bias do caster calibrável.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Pod, Zeroable)]
pub struct ShadowPassUniform {
    pub view_proj: [[f32; 4]; 4],
    /// `(constante em profundidade, slopeScale, 0, 0)`; a constante já está em texel/depth_range.
    pub bias: [f32; 4],
}

impl ShadowPassUniform {
    /// Uniform de uma cascata: `view_proj` e o bias do caster derivado do texel e do alcance em
    /// profundidade daquela cascata (`SHADOW_CASTER_CONST_TEXELS`/`SHADOW_CASTER_SLOPE_SCALE`).
    #[must_use]
    pub fn for_cascade(cascade: &ShadowCascade) -> Self {
        let texel_over_range = if cascade.depth_range > 0.0 {
            cascade.texel_world / cascade.depth_range
        } else {
            0.0
        };
        Self {
            view_proj: cascade.view_proj,
            bias: [SHADOW_CASTER_CONST_TEXELS * texel_over_range, SHADOW_CASTER_SLOPE_SCALE, 0.0, 0.0],
        }
    }
}

/// Grupo 2 do `fs_direct`: uniform do CSM, array de profundidade, `shadow.rt` e o mapa 2D da
/// sombra de nuvem (branco quando as nuvens estão desligadas).
fn sample_group(
    device: &wgpu::Device,
    pipelines: &RasterPipelines,
    uniform: &wgpu::Buffer,
    csm: &wgpu::TextureView,
    rt: &wgpu::TextureView,
    cloud_shadow: &wgpu::TextureView,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("shadow.csm.sample"),
        layout: &pipelines.shadow_sample_layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(csm),
            },
            wgpu::BindGroupEntry {
                binding: 4,
                resource: wgpu::BindingResource::TextureView(rt),
            },
            wgpu::BindGroupEntry {
                binding: 5,
                resource: wgpu::BindingResource::TextureView(cloud_shadow),
            },
        ],
    })
}

fn flatten(m: [[f32; 4]; 4]) -> [f32; 16] {
    let mut out = [0.0_f32; 16];
    for (column, values) in m.iter().enumerate() {
        out[column * 4..column * 4 + 4].copy_from_slice(values);
    }
    out
}

/// Recursos GPU do CSM: textura de array, uniform do `fs_direct` e um uniform por cascata.
pub struct ShadowMap {
    resolution: u32,
    cascades: u32,
    texture: wgpu::Texture,
    layer_views: Vec<wgpu::TextureView>,
    uniform: wgpu::Buffer,
    /// Array de profundidade do CSM (binding 1 do grupo 2 do `fs_direct`).
    sample_array_view: wgpu::TextureView,
    /// Visibilidade 1×1 branca: o `shadow.rt` quando o RT está desligado (o `min` não muda nada).
    rt_white_view: wgpu::TextureView,
    /// Mapa de sombra neutro (branco): a multiplicação neutra do `fs_direct` com as nuvens desligadas.
    cloud_shadow_white_view: wgpu::TextureView,
    sample_bind: wgpu::BindGroup,
    pass_uniforms: Vec<wgpu::Buffer>,
    pass_binds: Vec<wgpu::BindGroup>,
    texture_bytes: u64,
    buffer_bytes: u64,
}

impl ShadowMap {
    /// Cria o `shadow.csm` com `cascades` camadas de `resolution²`.
    #[must_use]
    pub fn new(gpu: &mut GpuContext, pipelines: &RasterPipelines, resolution: u32, cascades: u32) -> Self {
        let resolution = resolution.max(1);
        let cascades = cascades.clamp(1, SHADOW_MAX_CASCADES as u32);
        let texture = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("shadow.csm"),
            size: wgpu::Extent3d {
                width: resolution,
                height: resolution,
                depth_or_array_layers: cascades,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: SHADOW_DEPTH_FORMAT,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let mut texture_bytes = 0;
        for _ in 0..cascades {
            texture_bytes += gpu.account_texture(SHADOW_DEPTH_FORMAT, resolution, resolution);
        }
        let layer_views = (0..cascades)
            .map(|layer| {
                texture.create_view(&wgpu::TextureViewDescriptor {
                    label: Some("shadow.csm.layer"),
                    dimension: Some(wgpu::TextureViewDimension::D2),
                    base_array_layer: layer,
                    array_layer_count: Some(1),
                    ..Default::default()
                })
            })
            .collect();
        let sample_view = texture.create_view(&wgpu::TextureViewDescriptor {
            label: Some("shadow.csm.array"),
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            ..Default::default()
        });
        let uniform_size = std::mem::size_of::<ShadowUniform>() as u64;
        let uniform = gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("shadow.csm.uniform"),
            size: uniform_size,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let rt_white = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("shadow.rt.branco"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: crate::rt::RT_SHADOW_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &rt_white,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &1.0_f32.to_le_bytes(),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(4),
                rows_per_image: Some(1),
            },
            wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
        );
        texture_bytes += gpu.account_texture(crate::rt::RT_SHADOW_FORMAT, 1, 1);
        let rt_white_view = rt_white.create_view(&wgpu::TextureViewDescriptor::default());
        // Sombra de nuvem neutra: `Rgba32Float` 1×1 branca (mesmo formato da saída do `CloudsGpu`).
        let cloud_shadow_white = gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("shadow.cloud.branco"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        gpu.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &cloud_shadow_white,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytemuck::cast_slice(&[1.0_f32, 1.0, 1.0, 1.0]),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(16),
                rows_per_image: Some(1),
            },
            wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
        );
        texture_bytes += gpu.account_texture(wgpu::TextureFormat::Rgba32Float, 1, 1);
        let cloud_shadow_white_view = cloud_shadow_white.create_view(&wgpu::TextureViewDescriptor::default());
        let sample_bind = sample_group(&gpu.device, pipelines, &uniform, &sample_view, &rt_white_view, &cloud_shadow_white_view);
        let pass_size = std::mem::size_of::<ShadowPassUniform>() as u64;
        let mut pass_uniforms = Vec::with_capacity(cascades as usize);
        let mut pass_binds = Vec::with_capacity(cascades as usize);
        for _ in 0..cascades {
            let buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("shadow.csm.pass"),
                size: pass_size,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            pass_binds.push(gpu.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("shadow.csm.pass.bind"),
                layout: &pipelines.shadow_pass_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                }],
            }));
            pass_uniforms.push(buffer);
        }
        let buffer_bytes = uniform_size + pass_size * u64::from(cascades);
        gpu.account_buffer(buffer_bytes);
        Self {
            resolution,
            cascades,
            texture,
            layer_views,
            uniform,
            sample_array_view: sample_view,
            rt_white_view,
            cloud_shadow_white_view,
            sample_bind,
            pass_uniforms,
            pass_binds,
            texture_bytes,
            buffer_bytes,
        }
    }

    /// Recria o mapa só quando resolução ou número de cascatas mudam (F2.4). Os bytes antigos saem
    /// da contabilidade de GPU antes da troca.
    pub fn ensure(&mut self, gpu: &mut GpuContext, pipelines: &RasterPipelines, resolution: u32, cascades: u32) {
        let resolution = resolution.max(1);
        let cascades = cascades.clamp(1, SHADOW_MAX_CASCADES as u32);
        if self.resolution == resolution && self.cascades == cascades {
            return;
        }
        gpu.texture_bytes = gpu.texture_bytes.saturating_sub(self.texture_bytes);
        gpu.buffer_bytes = gpu.buffer_bytes.saturating_sub(self.buffer_bytes);
        *self = Self::new(gpu, pipelines, resolution, cascades);
    }

    /// Bytes de textura deste mapa (já contados em `GpuContext`).
    #[must_use]
    pub fn texture_bytes(&self) -> u64 {
        self.texture_bytes
    }

    /// Bytes de uniform deste mapa (já contados em `GpuContext`).
    #[must_use]
    pub fn buffer_bytes(&self) -> u64 {
        self.buffer_bytes
    }

    /// Resolução por lado de cada cascata.
    #[must_use]
    pub fn resolution(&self) -> u32 {
        self.resolution
    }

    /// Bind group de amostragem (`group(2)` do `fs_direct`).
    #[must_use]
    pub fn sample_bind_group(&self) -> &wgpu::BindGroup {
        &self.sample_bind
    }

    /// Aponta o `shadow.rt` do `fs_direct` para a máscara do passe `shadows-rt` (`Some`), ou para a
    /// visibilidade branca (`None`, RT desligado). Chamar a cada frame, depois de `ensure`.
    pub fn set_rt_visibility(&mut self, device: &wgpu::Device, pipelines: &RasterPipelines, rt: Option<&wgpu::TextureView>) {
        self.set_visibility(device, pipelines, rt, None);
    }

    /// Como [`Self::set_rt_visibility`], mas também aponta o mapa 2D da sombra de nuvem (`Some` com
    /// nuvens ligadas; `None` usa a textura branca neutra). As duas visibilidades entram no mesmo
    /// grupo 2.
    pub fn set_visibility(
        &mut self,
        device: &wgpu::Device,
        pipelines: &RasterPipelines,
        rt: Option<&wgpu::TextureView>,
        cloud_shadow: Option<&wgpu::TextureView>,
    ) {
        let rt = rt.unwrap_or(&self.rt_white_view);
        let cloud_shadow = cloud_shadow.unwrap_or(&self.cloud_shadow_white_view);
        self.sample_bind = sample_group(device, pipelines, &self.uniform, &self.sample_array_view, rt, cloud_shadow);
    }

    /// Textura de array (para inspeção em testes).
    #[must_use]
    pub fn texture(&self) -> &wgpu::Texture {
        &self.texture
    }

    /// View da camada `index` da cascata CSM.
    #[must_use]
    pub fn layer_view(&self, index: usize) -> &wgpu::TextureView {
        &self.layer_views[index]
    }

    /// Bind group de uniforme da cascata `index`.
    #[must_use]
    pub fn pass_bind(&self, index: usize) -> &wgpu::BindGroup {
        &self.pass_binds[index]
    }

    /// Grava o uniform e desenha o passe de profundidade de cada cascata. Sem `frame` (sombra
    /// desligada), o uniform fica com `cascatas = 0`, e o shader devolve luz plena. Devolve o
    /// número de draw calls das cascatas.
    pub fn render(
        &mut self,
        gpu: &GpuContext,
        encoder: &mut wgpu::CommandEncoder,
        pipelines: &RasterPipelines,
        params: ShadowParams,
        frame: Option<&ShadowFrame>,
        entities: &[UploadedEntity],
    ) -> u32 {
        self.render_with_materials(gpu, encoder, pipelines, params, frame, entities, &[])
    }

    fn write_uniform(&self, gpu: &GpuContext, params: ShadowParams, frame: Option<&ShadowFrame>) -> bool {
        let Some(frame) = frame.filter(|frame| frame.cascades.len() == self.cascades as usize) else {
            gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&ShadowUniform::zeroed()));
            return false;
        };
        let ShadowParams { plan, light_tan } = params;
        let mut uniform = ShadowUniform::zeroed();
        uniform.counts = [self.cascades, self.resolution, plan.pcss_blocker_taps, plan.pcss_filter_taps];
        uniform.params_a = [light_tan, SHADOW_BLOCKER_SEARCH_DEPTH_M, SHADOW_PENUMBRA_MAX_TEXELS, SHADOW_CONTACT_HARDENING];
        uniform.params_b = [
            SHADOW_BLOCKER_MIN_TEXELS,
            SHADOW_NORMAL_OFFSET_TEXELS,
            SHADOW_CONST_BIAS_TEXELS,
            SHADOW_SLOPE_BIAS_TEXELS,
        ];
        for (slot, cascade) in uniform.cascades.iter_mut().zip(&frame.cascades) {
            *slot = ShadowCascadeGpu {
                view_proj: cascade.view_proj,
                info: [cascade.split_far, cascade.texel_world, cascade.depth_range, cascade.blend_start],
            };
        }
        gpu.queue.write_buffer(&self.uniform, 0, bytemuck::bytes_of(&uniform));
        true
    }

    /// Atualiza apenas o uniforme da CSM sem redesenhar as cascatas (uso em cache estacionário).
    pub fn update_uniform_only(&self, gpu: &GpuContext, params: ShadowParams, frame: Option<&ShadowFrame>) -> bool {
        self.write_uniform(gpu, params, frame)
    }

    /// Como [`Self::render`], pulando grupos cujo material é transparente (`transparent[mat] == true`)
    /// para que o sol atravessando vidros ilumine o interior, preservando caixilhos opacos.
    #[allow(clippy::too_many_arguments)]
    pub fn render_with_materials(
        &mut self,
        gpu: &GpuContext,
        encoder: &mut wgpu::CommandEncoder,
        pipelines: &RasterPipelines,
        params: ShadowParams,
        frame: Option<&ShadowFrame>,
        entities: &[UploadedEntity],
        transparent: &[bool],
    ) -> u32 {
        self.render_with_materials_mask(gpu, encoder, pipelines, params, frame, entities, transparent, u32::MAX)
    }

    /// Variante de [`Self::render_with_materials`] que só limpa e redesenha as cascatas cujo bit está
    /// ligado em `cascade_mask`, mantendo o uniforme de todas as cascatas consistente com o conteúdo
    /// preservado nas demais camadas.
    #[allow(clippy::too_many_arguments)]
    pub fn render_with_materials_mask(
        &mut self,
        gpu: &GpuContext,
        encoder: &mut wgpu::CommandEncoder,
        pipelines: &RasterPipelines,
        params: ShadowParams,
        frame: Option<&ShadowFrame>,
        entities: &[UploadedEntity],
        transparent: &[bool],
        cascade_mask: u32,
    ) -> u32 {
        self.render_with_material_set(gpu, encoder, pipelines, params, frame, entities, transparent, &[], &[], cascade_mask)
    }

    /// Variante completa de sombra CSM que também aplica `shadow_masked` (recorte alpha de folhagem)
    /// para os materiais com `alpha_mask[mat] == true`.
    #[allow(clippy::too_many_arguments)]
    pub fn render_with_material_set(
        &mut self,
        gpu: &GpuContext,
        encoder: &mut wgpu::CommandEncoder,
        pipelines: &RasterPipelines,
        params: ShadowParams,
        frame: Option<&ShadowFrame>,
        entities: &[UploadedEntity],
        transparent: &[bool],
        alpha_mask: &[bool],
        material_binds: &[wgpu::BindGroup],
        cascade_mask: u32,
    ) -> u32 {
        if !self.write_uniform(gpu, params, frame) {
            return 0;
        }
        let Some(frame) = frame else {
            return 0;
        };

        let mut draws = 0;
        for (index, cascade) in frame.cascades.iter().enumerate() {
            if index < 32 && (cascade_mask & (1_u32 << index)) == 0 {
                continue;
            }
            let pass_uniform = ShadowPassUniform::for_cascade(cascade);
            gpu.queue.write_buffer(&self.pass_uniforms[index], 0, bytemuck::bytes_of(&pass_uniform));
            let light_frustum = Frustum::from_view_projection(&Mat4::from_cols_array(flatten(cascade.view_proj)));
            let visible = cull(entities, &light_frustum);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("shadows-csm"),
                color_attachments: &[],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.layer_views[index],
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(0.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&pipelines.shadow);
            pass.set_bind_group(0, &self.pass_binds[index], &[]);
            for entity in &visible.visible {
                let any_transparent = entity
                    .draws
                    .iter()
                    .any(|draw| transparent.get(draw.material as usize).copied().unwrap_or(false));
                let any_masked = entity
                    .draws
                    .iter()
                    .any(|draw| alpha_mask.get(draw.material as usize).copied().unwrap_or(false) && (draw.material as usize) < material_binds.len());
                if !any_transparent && !any_masked {
                    pass.set_pipeline(&pipelines.shadow);
                    pass.set_vertex_buffer(0, entity.mesh.vertex_buffer.slice(..));
                    pass.set_index_buffer(entity.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..entity.mesh.index_count, 0, 0..1);
                    draws += 1;
                } else {
                    let mut bound = false;
                    for draw in &entity.draws {
                        let mat_idx = draw.material as usize;
                        if transparent.get(mat_idx).copied().unwrap_or(false) {
                            continue;
                        }
                        if !bound {
                            pass.set_vertex_buffer(0, entity.mesh.vertex_buffer.slice(..));
                            pass.set_index_buffer(entity.mesh.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                            bound = true;
                        }
                        if alpha_mask.get(mat_idx).copied().unwrap_or(false) && mat_idx < material_binds.len() {
                            pass.set_pipeline(&pipelines.shadow_masked);
                            pass.set_bind_group(1, &material_binds[mat_idx], &[]);
                            pass.draw_indexed(draw.first_index..draw.first_index + draw.index_count, 0, draw.material..draw.material + 1);
                        } else {
                            pass.set_pipeline(&pipelines.shadow);
                            pass.draw_indexed(draw.first_index..draw.first_index + draw.index_count, 0, 0..1);
                        }
                        draws += 1;
                    }
                }
            }
        }
        draws
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::{QualityPlan, Tier, Vec3};

    fn camera_at(position: Vec3, target: Vec3) -> Camera {
        let mut camera = Camera::look_at(position, target, Vec3::new(0.0, 0.0, 1.0));
        camera.fov_y = std::f32::consts::FRAC_PI_3;
        camera
    }

    #[test]
    fn divisao_de_cascatas_bate_os_valores_a_mao() {
        // c_1 = 0,75·0,1·1000^(1/4) + 0,25·(0,1 + 0,25·99,9) = 0,42176 + 6,26875 = 6,6905
        // c_2 = 0,75·0,1·1000^(1/2) + 0,25·(0,1 + 0,50·99,9) = 2,37171 + 12,5125 = 14,8842
        // c_3 = 0,75·0,1·1000^(3/4) + 0,25·(0,1 + 0,75·99,9) = 13,33710 + 18,75625 = 32,0933
        let splits = cascade_splits(0.1, 100.0, 4, 0.75);
        let expected = [0.1, 6.6905, 14.8842, 32.0933, 100.0];
        assert_eq!(splits.len(), 5);
        for (got, want) in splits.iter().zip(expected) {
            assert!((got - want).abs() < 1e-3, "split {got} ≠ {want}");
        }
    }

    #[test]
    fn tamanho_aparente_da_luz_segue_o_sharpness() {
        // tan = 0,05 + (0,005 − 0,05)·s: s=0 → 0,05; s=1 → 0,005; s=0,5 → 0,0275.
        assert!((light_tan(0.0) - 0.05).abs() < 1e-6);
        assert!((light_tan(1.0) - 0.005).abs() < 1e-6);
        assert!((light_tan(0.5) - 0.0275).abs() < 1e-6);
    }

    #[test]
    fn esfera_da_fatia_contem_os_oito_cantos_e_bate_o_valor_a_mao() {
        // Câmera em (0,0,0) olhando +Y, fovY 60°, aspecto 1. Fatia d∈[1,3]: meia-largura d·tan30°.
        // Centro = (0,2,0); canto (1,3): (±1,73205; 3; ±1,73205) ⇒ raio = √(3+1+3) = √7 = 2,645751.
        let camera = camera_at(Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 1.0, 0.0));
        let (center, radius) = slice_bounding_sphere(&camera, 1.0, 1.0, 3.0).expect("esfera");
        assert!(
            center[0].abs() < 1e-4 && (center[1] - 2.0).abs() < 1e-4 && center[2].abs() < 1e-4,
            "centro {center:?}"
        );
        assert!((radius - 7.0_f64.sqrt()).abs() < 1e-4, "raio {radius}");
        let corners = slice_corners(&camera, 1.0, 1.0, 3.0).expect("cantos");
        for corner in corners {
            assert!(norm(sub(corner, center)) <= radius + 1e-3, "canto {corner:?} fora da esfera");
        }
    }

    #[test]
    fn encaixe_de_texel_ignora_deslocamento_menor_que_um_texel_e_multiplica_em_tres() {
        // Sol a 45° no plano XZ ⇒ o eixo direito da luz é Y: deslocar a câmera em Y desloca o centro
        // só no eixo do texel. Deslocamentos são dyádicos (múltiplos de 1/1024 m) para que as
        // diferenças de f32 sejam exatas e a comparação seja de igualdade bit a bit.
        let sun = [-std::f32::consts::FRAC_1_SQRT_2, 0.0, std::f32::consts::FRAC_1_SQRT_2];
        let resolution = 1024;
        let base = camera_at(Vec3::new(0.0, -20.0, 1.5), Vec3::new(0.0, 5.0, 5.0));
        let (center0, radius0) = {
            let splits = cascade_splits(base.near, base.far.min(SHADOW_CASCADE_RANGE_M), 4, SHADOW_SPLIT_LAMBDA);
            slice_bounding_sphere(&base, 16.0 / 9.0, splits[0], splits[1]).expect("esfera")
        };
        let texel = 2.0 * radius0 / f64::from(resolution);
        let right = light_basis(sun).expect("base").right;
        // Move o centro até um múltiplo do texel no eixo do texel (dy dyádico).
        let center_x = dot(center0, right);
        let to_grid = snap_to_texel(center_x, texel) - center_x;
        let dy0 = (to_grid * right[1] * 1024.0).round() / 1024.0;
        let shift = |camera: &Camera, dy: f32| -> Camera {
            let mut moved = *camera;
            moved.position.y += dy;
            moved.target.y += dy;
            moved
        };
        let aligned = shift(&base, dy0 as f32);
        // 0,3 texel dyádico (multiplicado por 1024 e arredondado, sem voltar a f32 não-exato).
        let step_03 = ((0.3 * texel * 1024.0).round() / 1024.0) as f32 * (right[1] as f32).signum();
        let near_grid = shift(&aligned, step_03);
        let frame_a = build_shadow_frame(&aligned, 16.0 / 9.0, sun, resolution, 4, None).expect("frame");
        let frame_b = build_shadow_frame(&near_grid, 16.0 / 9.0, sun, resolution, 4, None).expect("frame");
        assert_eq!(
            frame_a.cascades[0].view_proj, frame_b.cascades[0].view_proj,
            "0,3 texel não pode mudar a matriz"
        );

        let step_3 = ((3.0 * texel * 1024.0).round() / 1024.0) as f32 * (right[1] as f32).signum();
        let three_texels = shift(&aligned, step_3);
        let frame_c = build_shadow_frame(&three_texels, 16.0 / 9.0, sun, resolution, 4, None).expect("frame");
        // Translação na coluna 3, linha 0 = −sx/r, com r = texel·res/2: 3 texels valem 6/res nessa entrada.
        let delta = frame_c.cascades[0].view_proj[3][0] - frame_a.cascades[0].view_proj[3][0];
        let texels_moved = delta.abs() / (2.0 / resolution as f32);
        assert!((texels_moved - 3.0).abs() < 1e-2, "deslocamento de {texels_moved} texels, esperado 3");
    }

    #[test]
    fn qualidade_high_dá_quatro_cascatas_de_2048() {
        // SCHEMAS §3.2 / PLANO-F2 §2.4: `high` ⇒ 4 cascatas de 2048².
        let plan = QualityPlan::for_tier(Tier::High);
        assert_eq!(plan.shadow.cascades, 4);
        assert_eq!(plan.shadow.resolution, 2_048);
    }

    #[test]
    fn plano_invalido_nao_monta_cascatas() {
        let camera = camera_at(Vec3::new(0.0, -20.0, 1.5), Vec3::new(0.0, 5.0, 5.0));
        assert!(build_shadow_frame(&camera, 1.0, [0.0, 0.0, 0.0], 1024, 4, None).is_none(), "sol nulo");
        assert!(build_shadow_frame(&camera, 1.0, [0.0, 0.0, 1.0], 1024, 0, None).is_none(), "zero cascatas");
        assert!(build_shadow_frame(&camera, 1.0, [0.0, 0.0, 1.0], 1024, 5, None).is_none(), "acima do teto");
    }

    #[test]
    fn uniform_de_sombra_tem_368_bytes() {
        // counts (16) + params_a (16) + params_b (16) + 4 × (mat4 64 + vec4 16) = 368.
        assert_eq!(std::mem::size_of::<ShadowUniform>(), 368);
        assert_eq!(std::mem::size_of::<ShadowUniform>() % 16, 0);
    }

    #[test]
    fn uniform_do_passe_de_sombra_tem_80_bytes_e_o_bias_do_caster_esperado() {
        // mat4 (64) + vec4 (16) = 80 B; o WGSL (`struct ShadowPass`) tem o mesmo tamanho.
        assert_eq!(std::mem::size_of::<ShadowPassUniform>(), 80);
        let cascade = ShadowCascade {
            view_proj: [[1.0; 4]; 4],
            split_far: 10.0,
            texel_world: 0.01,
            depth_range: 20.0,
            blend_start: 9.0,
        };
        let pass = ShadowPassUniform::for_cascade(&cascade);
        // const 0 texel / slopeScale 1: não empurra a silhueta e usa o gradiente do plano.
        assert_eq!(pass.bias, [0.0, 1.0, 0.0, 0.0]);
        // Um `depth_range` degenerado não vira NaN (o bias constante fica 0).
        let degenerate = ShadowCascade { depth_range: 0.0, ..cascade };
        assert_eq!(ShadowPassUniform::for_cascade(&degenerate).bias, [0.0, 1.0, 0.0, 0.0]);
    }

    #[test]
    fn mascara_e_fusao_escalonada_preserva_cascata_zero_e_alterna_distantes() {
        assert_eq!(staggered_cascade_mask(1, 0), 1);
        assert_eq!(staggered_cascade_mask(1, 5), 1);
        // 3 cascatas: bit 0 sempre ativo; alterna bits 1 e 2.
        assert_eq!(staggered_cascade_mask(3, 0), 0b011);
        assert_eq!(staggered_cascade_mask(3, 1), 0b101);
        assert_eq!(staggered_cascade_mask(3, 2), 0b011);
        // 4 cascatas: bit 0 sempre ativo; alterna bits 1, 2, 3.
        assert_eq!(staggered_cascade_mask(4, 0), 0b0011);
        assert_eq!(staggered_cascade_mask(4, 1), 0b0101);
        assert_eq!(staggered_cascade_mask(4, 2), 0b1001);

        let camera_a = camera_at(Vec3::new(0.0, -20.0, 1.5), Vec3::new(0.0, 5.0, 5.0));
        let camera_b = camera_at(Vec3::new(4.0, -18.0, 2.0), Vec3::new(0.0, 5.0, 5.0));
        let prev = build_shadow_frame(&camera_a, 16.0 / 9.0, [0.3, -0.4, 0.85], 1024, 3, None).expect("prev");
        let fresh = build_shadow_frame(&camera_b, 16.0 / 9.0, [0.3, -0.4, 0.85], 1024, 3, None).expect("fresh");
        let mask = staggered_cascade_mask(3, 0); // 0b011 -> atualiza 0 e 1, preserva 2.
        let merged = merge_staggered_shadow_frame(&fresh, &prev, mask);
        assert_eq!(merged.cascades[0], fresh.cascades[0]);
        assert_eq!(merged.cascades[1], fresh.cascades[1]);
        assert_eq!(merged.cascades[2], prev.cascades[2]);

        // Deslocamento pequeno preserva a cascata distante 2; salto grande força atualização no bit 2.
        let camera_small = camera_at(Vec3::new(0.2, -20.0, 1.5), Vec3::new(0.0, 5.0, 5.0));
        let fresh_small = build_shadow_frame(&camera_small, 16.0 / 9.0, [0.3, -0.4, 0.85], 1024, 3, None).expect("small");
        assert_eq!(staggered_cascade_mask_guarded(&fresh_small, &prev, 0b011), 0b011);

        let camera_jump = camera_at(Vec3::new(120.0, 60.0, 1.5), Vec3::new(120.0, 85.0, 5.0));
        let fresh_jump = build_shadow_frame(&camera_jump, 16.0 / 9.0, [0.3, -0.4, 0.85], 1024, 3, None).expect("jump");
        assert_ne!(staggered_cascade_mask_guarded(&fresh_jump, &prev, 0b011) & 0b100, 0);
    }
}
