//! Referência em Rust puro do traço em tela do GI (`gi_trace.rs` + `shaders/gi_trace.wgsl`).
//!
//! Mesma matemática, mesma ordem de operações e mesmas constantes do shader. Serve a três coisas:
//! os testes de valores literais (cena sintética à mão, ver abaixo), a comparação com a GPU no teste
//! `tests/gi_trace.rs` (só na janela de validação) e a documentação exata do algoritmo.
//!
//! ## Cena sintética
//! [`synthetic_camera`] é uma câmera na origem olhando `−Z`, com projeção reverse-Z de tangente 1
//! (aspecto 1) e plano próximo `near`. [`render_synthetic`] gera a profundidade bruta e a normal de
//! caixas alinhadas aos eixos, com raio por pixel (centro do pixel). Com `W = H = 16` e `near = 0,1`:
//! pixel `(i, j)` tem `ndc = ((i + 0,5)/8 − 1, 1 − (j + 0,5)/8)` e a direção `(ndc.x, ndc.y, −1)`.

use crate::gi_trace::{hiz_dim, hiz_levels, linear_depth, GiCamera, GiPlan, GiUniform};
use crate::params::{
    GI_FAR_LINEAR_M, GI_LOCAL_SIZE, GI_MAX_RADIANCE, GI_ORIGIN_OFFSET_M, GI_ORIGIN_OFFSET_PER_DEPTH, GI_THICKNESS_BASE_M, GI_THICKNESS_PER_DEPTH,
};

/// Espelho de `GI_BIG` (`1e30`) e `GI_EPS_U` (`1e-5`) do shader.
const BIG: f32 = 1.0e30;
const EPS_U: f32 = 1.0e-5;
/// Espelho de `GI_TAU` do shader: o mesmo `f32` de 2π (o literal do WGSL arredonda para esse valor).
const TAU: f32 = std::f32::consts::TAU;

/// Espelho de `GI_LOCAL_SIZE` do shader (checado no `shader_validate`); não usado no cálculo.
pub const CPU_LOCAL_SIZE: u32 = GI_LOCAL_SIZE;

/// `m · v` com `m` em colunas (`m[c][r]`), como o WGSL.
#[must_use]
pub fn mat_vec(m: &[[f32; 4]; 4], v: [f32; 4]) -> [f32; 4] {
    let mut out = [0.0_f32; 4];
    for (r, slot) in out.iter_mut().enumerate() {
        *slot = m[0][r] * v[0] + m[1][r] * v[1] + m[2][r] * v[2] + m[3][r] * v[3];
    }
    out
}

fn fract(x: f32) -> f32 {
    x - x.floor()
}

fn thickness_at(z: f32) -> f32 {
    GI_THICKNESS_BASE_M + GI_THICKNESS_PER_DEPTH * z
}

fn depth_at_u(w0: f32, w1: f32, u: f32) -> f32 {
    1.0 / ((1.0 - u) / w0 + u / w1)
}

/// Pixels (y para baixo) de um ponto de clip, como `screen_px` do shader.
fn screen_px(c: [f32; 4], width: f32, height: f32) -> [f32; 2] {
    let ndc = [c[0] / c[3], c[1] / c[3]];
    [(ndc[0] * 0.5 + 0.5) * width, (0.5 - ndc[1] * 0.5) * height]
}

/// Posição de mundo de um pixel `q` com profundidade bruta `raw` (sem jitter, como `world_from_pixel`).
#[must_use]
pub fn world_from_pixel(u: &GiUniform, q: [i32; 2], raw: f32) -> [f32; 3] {
    let uv = [(q[0] as f32 + 0.5) * u.screen[2], (q[1] as f32 + 0.5) * u.screen[3]];
    world_at_uv(u, uv, raw)
}

/// Posição de mundo do pixel de resolução cheia (o alvo do resultado), como `world_from_full_pixel`.
#[must_use]
pub fn world_from_full_pixel(u: &GiUniform, q: [i32; 2], raw: f32) -> [f32; 3] {
    let full = [u.hiz[1].max(1) as f32, u.hiz[2].max(1) as f32];
    let uv = [(q[0] as f32 + 0.5) / full[0], (q[1] as f32 + 0.5) / full[1]];
    world_at_uv(u, uv, raw)
}

fn world_at_uv(u: &GiUniform, uv: [f32; 2], raw: f32) -> [f32; 3] {
    let ndc = [uv[0] * 2.0 - 1.0 - u.jitter[0], 1.0 - uv[1] * 2.0 - u.jitter[1]];
    let w = mat_vec(&u.inv_view_proj, [ndc[0], ndc[1], raw, 1.0]);
    [w[0] / w[3], w[1] / w[3], w[2] / w[3]]
}

/// Texel de resolução cheia escolhido por `cs_pack` (índice no canal `a` da normal empacotada).
#[must_use]
pub fn chosen_full_pixel(u: &GiUniform, q: [i32; 2], packed_normal: [f32; 4]) -> [i32; 2] {
    let scale = u.hiz[0].max(1);
    let full = [u.hiz[1].max(1) as i32 - 1, u.hiz[2].max(1) as i32 - 1];
    if scale <= 1 {
        return [q[0].clamp(0, full[0]), q[1].clamp(0, full[1])];
    }
    let index = packed_normal[3].max(0.0) as u32;
    let dx = (index % scale) as i32;
    let dy = (index / scale) as i32;
    [(q[0] * scale as i32 + dx).clamp(0, full[0]), (q[1] * scale as i32 + dy).clamp(0, full[1])]
}

fn ign(x: f32, y: f32) -> f32 {
    fract(52.982_918 * fract(0.067_110_56 * x + 0.005_837_15 * y))
}

/// Números em `[0, 1)` do raio `k` do pixel `q` (IGN + R2 + semente), como `ray_numbers`.
#[must_use]
pub fn ray_numbers(q: [i32; 2], k: u32, seed: u32) -> [f32; 2] {
    let g = ign(q[0] as f32, q[1] as f32);
    let seed_f = seed as f32 * 0.618_034;
    let kf = k as f32 + 0.5;
    let a = fract(g + kf * 0.754_877_7 + seed_f);
    let b = fract(g * 0.5 + 0.25 + kf * 0.569_840_3 + seed_f * 0.381_966_02);
    [a, b]
}

/// Direção cosseno no hemisfério de `n` (base de Duff et al. 2017), como `cosine_direction`.
#[must_use]
pub fn cosine_direction(n: [f32; 3], uu: [f32; 2]) -> [f32; 3] {
    let sgn = if n[2] >= 0.0 { 1.0 } else { -1.0 };
    let a = -1.0 / (sgn + n[2]);
    let b = n[0] * n[1] * a;
    let t = [1.0 + sgn * n[0] * n[0] * a, sgn * b, -sgn * n[0]];
    let bt = [b, sgn + n[1] * n[1] * a, -n[1]];
    let r = uu[0].sqrt();
    let phi = TAU * uu[1];
    let local = [r * phi.cos(), r * phi.sin(), (1.0 - uu[0]).max(0.0).sqrt()];
    let v = [
        t[0] * local[0] + bt[0] * local[1] + n[0] * local[2],
        t[1] * local[0] + bt[1] * local[1] + n[1] * local[2],
        t[2] * local[0] + bt[2] * local[1] + n[2] * local[2],
    ];
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    [v[0] / len, v[1] / len, v[2] / len]
}

/// Hierarquia de profundidade em CPU: `texels[y * w + x] = [mín linear, máx linear]`.
#[derive(Debug, Clone, PartialEq)]
pub struct HizCpu {
    pub levels: Vec<HizLevel>,
}

/// Um nível da hierarquia.
#[derive(Debug, Clone, PartialEq)]
pub struct HizLevel {
    pub width: u32,
    pub height: u32,
    pub texels: Vec<[f32; 2]>,
}

impl HizCpu {
    /// Constrói os níveis a partir da profundidade bruta (`raw`, `width × height`, linha a linha), em
    /// resolução cheia (sem redução: `u.hiz[0] == 1`).
    #[must_use]
    pub fn build(u: &GiUniform, raw: &[f32]) -> Self {
        Self::build_scaled(u, raw)
    }

    /// Constrói os níveis com o nível 0 tirando o **mín e o máx** de cada bloco `fator × fator` da
    /// profundidade cheia (`raw`, `u.hiz[1] × u.hiz[2]`), como `cs_hiz_init`. `raw` cobre a tela cheia.
    #[must_use]
    pub fn build_scaled(u: &GiUniform, raw: &[f32]) -> Self {
        let width = u.screen[0] as u32;
        let height = u.screen[1] as u32;
        let scale = u.hiz[0].max(1);
        let full_width = u.hiz[1].max(width);
        let full_height = u.hiz[2].max(height);
        assert_eq!(raw.len(), (full_width * full_height) as usize, "Hi-Z: profundidade cheia incompleta");
        let count = u.counts[3] + 1;
        let mut base: Vec<[f32; 2]> = Vec::with_capacity((width * height) as usize);
        for y in 0..height {
            for x in 0..width {
                let mut mn = GI_FAR_LINEAR_M;
                let mut mx = 0.0_f32;
                let mut found = false;
                for dy in 0..scale {
                    for dx in 0..scale {
                        let cx = (x * scale + dx).min(full_width - 1);
                        let cy = (y * scale + dy).min(full_height - 1);
                        let raw = raw[(cy * full_width + cx) as usize];
                        // O céu (bruto 0) não é oclusor: fora do mín/máx; célula só de céu fica longe.
                        if raw > 0.0 {
                            let l = linear_depth(u, raw);
                            mn = mn.min(l);
                            mx = mx.max(l);
                            found = true;
                        }
                    }
                }
                if !found {
                    mn = GI_FAR_LINEAR_M;
                    mx = GI_FAR_LINEAR_M;
                }
                base.push([mn, mx]);
            }
        }
        let mut levels = vec![HizLevel { width, height, texels: base }];
        for level in 1..count {
            let w = hiz_dim(width, level);
            let h = hiz_dim(height, level);
            let prev = &levels[level as usize - 1];
            let mut texels = Vec::with_capacity((w * h) as usize);
            for y in 0..h {
                for x in 0..w {
                    let mut mn = BIG;
                    let mut mx = 0.0_f32;
                    for dy in 0..2 {
                        for dx in 0..2 {
                            let cx = (2 * x + dx).min(prev.width - 1);
                            let cy = (2 * y + dy).min(prev.height - 1);
                            let v = prev.texels[(cy * prev.width + cx) as usize];
                            mn = mn.min(v[0]);
                            mx = mx.max(v[1]);
                        }
                    }
                    texels.push([mn, mx]);
                }
            }
            levels.push(HizLevel { width: w, height: h, texels });
        }
        Self { levels }
    }

    fn texel(&self, level: i32, cell: [i32; 2]) -> [f32; 2] {
        let lv = &self.levels[level as usize];
        lv.texels[(cell[1] as u32 * lv.width + cell[0] as u32) as usize]
    }

    fn dims(&self, level: i32) -> [i32; 2] {
        let lv = &self.levels[level as usize];
        [lv.width as i32, lv.height as i32]
    }
}

/// Acerto do traço: pixel `q` da superfície atingida.
pub type TraceHit = Option<[i32; 2]>;

/// Travessia do raio `origin + t·dir` (`dir` normalizada) no Hi-Z; espelho de `trace_ray`.
#[must_use]
pub fn trace_ray(u: &GiUniform, hiz: &HizCpu, normals: &[[f32; 4]], origin: [f32; 3], dir: [f32; 3]) -> TraceHit {
    let width = u.screen[0];
    let height = u.screen[1];
    let near_w = -u.depth_ab[0];
    let p1 = [origin[0] + dir[0] * u.geom[0], origin[1] + dir[1] * u.geom[0], origin[2] + dir[2] * u.geom[0]];
    let c0 = mat_vec(&u.view_proj, [origin[0], origin[1], origin[2], 1.0]);
    let mut c1 = mat_vec(&u.view_proj, [p1[0], p1[1], p1[2], 1.0]);
    if c0[3] <= near_w {
        return None;
    }
    if c1[3] < near_w {
        let t = (c0[3] - near_w) / (c0[3] - c1[3]);
        c1 = [0, 1, 2, 3].map(|i| c0[i] + (c1[i] - c0[i]) * t);
    }
    let s0 = screen_px(c0, width, height);
    let s1 = screen_px(c1, width, height);
    let (w0, w1) = (c0[3], c1[3]);
    let d = [s1[0] - s0[0], s1[1] - s0[1]];
    let start = [s0[0].floor() as i32, s0[1].floor() as i32];
    let max_level = u.counts[3] as i32;
    let mut level = u.counts[2] as i32;
    let mut uu = 0.0_f32;
    let mut steps = 0_u32;
    loop {
        if steps >= u.counts[1] || uu >= 1.0 {
            break;
        }
        steps += 1;
        let p = [s0[0] + d[0] * uu, s0[1] + d[1] * uu];
        if p[0] < 0.0 || p[1] < 0.0 || p[0] >= width || p[1] >= height {
            break;
        }
        let pe = [s0[0] + d[0] * (uu + EPS_U).min(1.0), s0[1] + d[1] * (uu + EPS_U).min(1.0)];
        let cell_px = (1_u32 << level as u32) as f32;
        let dims = hiz.dims(level);
        let cc = [
            ((pe[0] / cell_px).floor() as i32).clamp(0, dims[0] - 1),
            ((pe[1] / cell_px).floor() as i32).clamp(0, dims[1] - 1),
        ];
        let ccf = [cc[0] as f32, cc[1] as f32];
        let ux = if d[0] > 0.0 {
            ((ccf[0] + 1.0) * cell_px - s0[0]) / d[0]
        } else if d[0] < 0.0 {
            (ccf[0] * cell_px - s0[0]) / d[0]
        } else {
            BIG
        };
        let uy = if d[1] > 0.0 {
            ((ccf[1] + 1.0) * cell_px - s0[1]) / d[1]
        } else if d[1] < 0.0 {
            (ccf[1] * cell_px - s0[1]) / d[1]
        } else {
            BIG
        };
        let un = ((ux.min(uy)).min(1.0).max(uu + EPS_U)).min(1.0);
        let za = depth_at_u(w0, w1, uu);
        let zb = depth_at_u(w0, w1, un);
        let zmin = za.min(zb);
        let zmax = za.max(zb);
        let hz = hiz.texel(level, cc);
        let overlap = zmax >= hz[0] && zmin <= hz[1] + thickness_at(hz[1]);
        if overlap {
            if level > 0 {
                level -= 1;
                continue;
            }
            if cc == start {
                uu = un;
                continue;
            }
            let nh = normals[(cc[1] as u32 * u.screen[0] as u32 + cc[0] as u32) as usize];
            let facing = dir[0] * nh[0] + dir[1] * nh[1] + dir[2] * nh[2];
            if facing >= 0.0 {
                uu = un;
                continue;
            }
            return Some(cc);
        }
        uu = un;
        if level < max_level {
            level += 1;
        }
    }
    None
}

/// Pixel do quadro anterior onde o acerto `q` aparecia (reprojeção com `prev_view_proj`); `None` se fora.
#[must_use]
pub fn reproject(u: &GiUniform, raw: &[f32], normals: &[[f32; 4]], q: [i32; 2]) -> Option<[i32; 2]> {
    let width = u.screen[0] as i32;
    let r = raw[(q[1] * width + q[0]) as usize];
    if r <= 0.0 {
        return None;
    }
    let world = world_from_full_pixel(u, chosen_full_pixel(u, q, normals[(q[1] * width + q[0]) as usize]), r);
    let pc = mat_vec(&u.prev_view_proj, [world[0], world[1], world[2], 1.0]);
    if pc[3] <= 0.0 {
        return None;
    }
    let p = screen_px(pc, u.screen[0], u.screen[1]);
    let pi = [p[0].floor() as i32, p[1].floor() as i32];
    if pi[0] < 0 || pi[1] < 0 || pi[0] >= width || pi[1] >= u.screen[1] as i32 {
        return None;
    }
    Some(pi)
}

/// Resultado de um pixel: `[rgb médio, confiança]`; espelho de `shade_pixel`.
#[must_use]
pub fn shade_pixel(u: &GiUniform, hiz: &HizCpu, raw: &[f32], normals: &[[f32; 4]], history: &[[f32; 4]], q: [i32; 2]) -> [f32; 4] {
    let width = u.screen[0] as i32;
    let idx = (q[1] * width + q[0]) as usize;
    let r = raw[idx];
    let nr = [normals[idx][0], normals[idx][1], normals[idx][2]];
    let nl = (nr[0] * nr[0] + nr[1] * nr[1] + nr[2] * nr[2]).sqrt();
    if r <= 0.0 || nl < 1e-6 {
        return [0.0, 0.0, 0.0, 1.0];
    }
    let n = [nr[0] / nl, nr[1] / nl, nr[2] / nl];
    let lin = linear_depth(u, r);
    let offset = GI_ORIGIN_OFFSET_M + GI_ORIGIN_OFFSET_PER_DEPTH * lin;
    let world = world_from_full_pixel(u, chosen_full_pixel(u, q, normals[idx]), r);
    let origin = [world[0] + n[0] * offset, world[1] + n[1] * offset, world[2] + n[2] * offset];
    let rays = u.counts[0];
    let mut acc = [0.0_f32; 3];
    let mut hits = 0_u32;
    for k in 0..rays {
        let dir = cosine_direction(n, ray_numbers(q, k, u.seed[0]));
        if let Some(hit) = trace_ray(u, hiz, normals, origin, dir) {
            if let Some(hq) = reproject(u, raw, normals, hit) {
                let h = history[(hq[1] * width + hq[0]) as usize];
                // Clamp/firefly por amostra (mirror de `GI_MAX_RADIANCE` no shader).
                acc = [
                    acc[0] + h[0].clamp(0.0, GI_MAX_RADIANCE),
                    acc[1] + h[1].clamp(0.0, GI_MAX_RADIANCE),
                    acc[2] + h[2].clamp(0.0, GI_MAX_RADIANCE),
                ];
                hits += 1;
            }
        }
    }
    // Média dos raios resolvidos (não dividida por `rays`); `a` = fração resolvida.
    let inv = 1.0 / hits.max(1) as f32;
    [acc[0] * inv, acc[1] * inv, acc[2] * inv, hits as f32 / rays as f32]
}

/// Quadro inteiro na referência: uma linha de `shade_pixel` por pixel (linha a linha).
#[must_use]
pub fn render_gi(u: &GiUniform, raw: &[f32], normals: &[[f32; 4]], history: &[[f32; 4]]) -> Vec<[f32; 4]> {
    let hiz = HizCpu::build(u, raw);
    let (w, h) = (u.screen[0] as i32, u.screen[1] as i32);
    let mut out = Vec::with_capacity((w * h) as usize);
    for y in 0..h {
        for x in 0..w {
            out.push(shade_pixel(u, &hiz, raw, normals, history, [x, y]));
        }
    }
    out
}

/// Número de níveis e de pixels por nível (para testes e para a GPU).
#[must_use]
pub fn level_count(width: u32, height: u32, plan: GiPlan) -> u32 {
    hiz_levels(width, height, plan.max_level)
}

/// Câmera sintética da referência: identidade na origem, olhando `−Z`, reverse-Z de tangente 1.
/// `view_proj` = `[[1,0,0,0],[0,1,0,0],[0,0,0,−1],[0,0,near,0]]` (colunas); `prev` = o mesmo.
#[must_use]
pub fn synthetic_camera(near: f32) -> GiCamera {
    let view_proj = [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 0.0, -1.0], [0.0, 0.0, near, 0.0]];
    // Inversa: (X, Y, Z, W) → (X, Y, −W, Z/near).
    let inv_view_proj = [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0 / near], [0.0, 0.0, -1.0, 0.0]];
    GiCamera {
        view_proj,
        inv_view_proj,
        prev_view_proj: view_proj,
        jitter: [0.0, 0.0],
        near,
    }
}

/// Caixa alinhada aos eixos da cena sintética.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Aabb {
    pub min: [f32; 3],
    pub max: [f32; 3],
}

/// Cena da validação: fundo, parede fina, piso e degrau (valores à mão nos testes deste módulo).
/// - fundo: z ∈ [−20, −10], atrás da parede (nunca visível);
/// - parede: z ∈ [−6.2, −6] (face de frente em profundidade 6), cobre a tela acima do piso;
/// - piso: y ∈ [−3, −1], z ∈ [−50, 0] (topo em y = −1);
/// - degrau: y ∈ [−1, −0.5], z ∈ [−4, −3] (face de frente em profundidade 3).
#[must_use]
pub fn cena_validacao() -> Vec<Aabb> {
    vec![
        Aabb {
            min: [-50.0, -50.0, -20.0],
            max: [50.0, 50.0, -10.0],
        },
        Aabb {
            min: [-50.0, -50.0, -6.2],
            max: [50.0, 50.0, -6.0],
        },
        Aabb {
            min: [-50.0, -3.0, -50.0],
            max: [50.0, -1.0, 0.0],
        },
        Aabb {
            min: [-50.0, -1.0, -4.0],
            max: [50.0, -0.5, -3.0],
        },
    ]
}

/// Profundidade bruta e normal (de mundo) de cada pixel da cena sintética.
#[derive(Debug, Clone, PartialEq)]
pub struct SyntheticFrame {
    pub raw: Vec<f32>,
    pub normals: Vec<[f32; 4]>,
}

/// Interseção raio (origem fora da caixa) × caixa: `(t, normal da face de entrada)`.
fn ray_box(origin: [f32; 3], dir: [f32; 3], bx: &Aabb) -> Option<(f32, [f32; 3])> {
    let mut t_enter = f32::NEG_INFINITY;
    let mut t_exit = f32::INFINITY;
    let mut normal = [0.0_f32; 3];
    for a in 0..3 {
        if dir[a].abs() < 1e-12 {
            if origin[a] < bx.min[a] || origin[a] > bx.max[a] {
                return None;
            }
            continue;
        }
        let t1 = (bx.min[a] - origin[a]) / dir[a];
        let t2 = (bx.max[a] - origin[a]) / dir[a];
        let (near, far) = if t1 < t2 { (t1, t2) } else { (t2, t1) };
        if near > t_enter {
            t_enter = near;
            normal = [0.0; 3];
            normal[a] = if dir[a] > 0.0 { -1.0 } else { 1.0 };
        }
        t_exit = t_exit.min(far);
    }
    if t_enter <= t_exit && t_exit > 0.0 && t_enter > 0.0 {
        Some((t_enter, normal))
    } else {
        None
    }
}

/// Renderiza as caixas pela câmera sintética: profundidade reverse-Z `near / t` (céu = 0) e normal da face.
#[must_use]
pub fn render_synthetic(width: u32, height: u32, near: f32, boxes: &[Aabb]) -> SyntheticFrame {
    let mut raw = Vec::with_capacity((width * height) as usize);
    let mut normals = Vec::with_capacity((width * height) as usize);
    for j in 0..height {
        for i in 0..width {
            let ndc = [(i as f32 + 0.5) / width as f32 * 2.0 - 1.0, 1.0 - (j as f32 + 0.5) / height as f32 * 2.0];
            let dir = [ndc[0], ndc[1], -1.0];
            let mut best: Option<(f32, [f32; 3])> = None;
            for bx in boxes {
                if let Some((t, n)) = ray_box([0.0; 3], dir, bx) {
                    if best.is_none_or(|(bt, _)| t < bt) {
                        best = Some((t, n));
                    }
                }
            }
            match best {
                Some((t, n)) => {
                    // `dir.z = −1`: a distância linear do acerto é `t`.
                    raw.push(near / t);
                    normals.push([n[0], n[1], n[2], 0.5]);
                }
                None => {
                    raw.push(0.0);
                    normals.push([0.0, 0.0, 0.0, 1.0]);
                }
            }
        }
    }
    SyntheticFrame { raw, normals }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::GI_RAYS_HIGH;

    const EPS: f32 = 1e-4;
    const NEAR: f32 = 0.1;

    fn uniform_16(plan: GiPlan) -> GiUniform {
        GiUniform::new(16, 16, &synthetic_camera(NEAR), plan, 0)
    }

    fn plano(max_level: u32, start_level: u32) -> GiPlan {
        GiPlan {
            rays_per_pixel: GI_RAYS_HIGH,
            max_steps: 256,
            start_level,
            max_level,
        }
    }

    fn quadro_validacao() -> (GiUniform, SyntheticFrame) {
        let frame = render_synthetic(16, 16, NEAR, &cena_validacao());
        (uniform_16(plano(5, 2)), frame)
    }

    /// Primeiro pixel (varredura em ordem de linha) que resolve ao menos um raio na cena de validação.
    ///
    /// Na cena de 16 × 16 com 2 raios a maioria dos pixels resolve zero (a semente 0 manda os dois raios
    /// para trás da câmera); os testes de média e de teto precisam de um pixel com acerto, e escolhê-lo
    /// pela varredura mantém o caso determinístico sem depender de uma coordenada frágil.
    fn primeiro_pixel_com_acerto(u: &GiUniform, frame: &SyntheticFrame, history: &[[f32; 4]]) -> [i32; 2] {
        let hiz = HizCpu::build(u, &frame.raw);
        for y in 0..16 {
            for x in 0..16 {
                let out = shade_pixel(u, &hiz, &frame.raw, &frame.normals, history, [x, y]);
                if out[3] > 0.0 {
                    return [x, y];
                }
            }
        }
        panic!("nenhum pixel da cena resolveu ao menos um raio");
    }

    #[test]
    fn uniform_tem_320_bytes_como_no_wgsl() {
        assert_eq!(std::mem::size_of::<GiUniform>(), 320);
    }

    #[test]
    fn niveis_da_hierarquia_para_16_e_5_pixels() {
        // 16 → 8 → 4 → 2 → 1: quatro reduções, cinco níveis (o teto 5 não corta nada).
        assert_eq!(hiz_levels(16, 16, 5), 5);
        assert_eq!(hiz_levels(16, 16, 9), 5);
        assert_eq!(hiz_levels(4, 4, 5), 3);
        // Dimensões ímpares arredondam para cima: 5 → 3 → 2 → 1.
        assert_eq!(hiz_dim(5, 1), 3);
        assert_eq!(hiz_dim(5, 2), 2);
        assert_eq!(hiz_dim(5, 3), 1);
    }

    #[test]
    fn hiz_nivel_zero_tira_minimo_e_maximo_do_bloco_de_resolucao_cheia() {
        // Traço 2 × 2 em um quarto: cada célula cobre 2 × 2 texels da tela cheia 4 × 4. Near 0,1:
        // bruto 0,1/1 = 0,1 é a superfície a 1 m; 0,1/10 = 0,01 é a de 10 m.
        let u = GiUniform::new(2, 2, &synthetic_camera(NEAR), plano(5, 0), 0).with_hiz(2, 4, 4);
        let mut full = vec![NEAR / 10.0; 16];
        // Bloco (0,0) = texels (0..2, 0..2): um texel a 1 m (oclusor fino) e três a 10 m.
        full[0] = NEAR / 1.0;
        // Bloco (0,1) = texels (0..2, 2..4): um texel a 2 m e três a 10 m.
        full[2 * 4] = NEAR / 2.0;
        // Bloco (1,1) = texels (2..4, 2..4): três a 3 m e um de céu (bruto 0). O céu não é oclusor:
        // o par fica [3, 3], sem o "infinito" esticando o máximo.
        for y in 2..4 {
            for x in 2..4 {
                full[y * 4 + x] = NEAR / 3.0;
            }
        }
        full[2 * 4 + 2] = 0.0;
        let hiz = HizCpu::build_scaled(&u, &full);
        // Literais: [mín, máx] = [1, 10] e [2, 10]; o texel fino nunca some do máximo nem do mínimo.
        let bloco_00 = hiz.levels[0].texels[0];
        assert!((bloco_00[0] - 1.0).abs() < EPS, "mín = {}", bloco_00[0]);
        assert!((bloco_00[1] - 10.0).abs() < EPS, "máx = {}", bloco_00[1]);
        let bloco_01 = hiz.levels[0].texels[2];
        assert!((bloco_01[0] - 2.0).abs() < EPS, "mín = {}", bloco_01[0]);
        assert!((bloco_01[1] - 10.0).abs() < EPS, "máx = {}", bloco_01[1]);
        let bloco_11 = hiz.levels[0].texels[3];
        assert!((bloco_11[0] - 3.0).abs() < EPS && (bloco_11[1] - 3.0).abs() < EPS, "{bloco_11:?}");
        // O bloco (1,0) não tem geometria a 1 ou 2 m: fica só em 10 m.
        let bloco_10 = hiz.levels[0].texels[1];
        assert!((bloco_10[0] - 10.0).abs() < EPS && (bloco_10[1] - 10.0).abs() < EPS, "{bloco_10:?}");
        // Célula só de céu: longe em mín e máx (nunca recortada por um raio normal).
        let vazio = HizCpu::build_scaled(&u, &[0.0; 16]);
        let ceu = vazio.levels[0].texels[0];
        assert_eq!(ceu, [GI_FAR_LINEAR_M, GI_FAR_LINEAR_M]);
        // Com fator 1 o nível 0 é a própria profundidade (mín = máx).
        let cheio = GiUniform::new(4, 4, &synthetic_camera(NEAR), plano(5, 0), 0);
        let sem_reducao = HizCpu::build_scaled(&cheio, &full);
        assert!((sem_reducao.levels[0].texels[0][0] - 1.0).abs() < EPS);
        assert!((sem_reducao.levels[0].texels[0][1] - 1.0).abs() < EPS);
    }

    #[test]
    fn origem_sai_do_texel_cheio_escolhido_pelo_pacote() {
        // Fator 2, tela cheia 4 × 4: a célula (0,0) do traço escolhe o índice 3 do bloco = (1,1) cheio;
        // a célula (1,0) com índice 2 = (0,1) relativo → (2,1) cheio.
        let u = GiUniform::new(2, 2, &synthetic_camera(NEAR), plano(5, 0), 0).with_hiz(2, 4, 4);
        assert_eq!(chosen_full_pixel(&u, [0, 0], [0.0, 0.0, 1.0, 3.0]), [1, 1]);
        assert_eq!(chosen_full_pixel(&u, [1, 0], [0.0, 0.0, 1.0, 2.0]), [2, 1]);
        // Em resolução cheia o índice é ignorado (o próprio pixel é o alvo).
        let cheio = GiUniform::new(4, 4, &synthetic_camera(NEAR), plano(5, 0), 0);
        assert_eq!(chosen_full_pixel(&cheio, [2, 3], [0.0, 0.0, 1.0, 9.0]), [2, 3]);
    }

    #[test]
    fn hiz_guarda_minimo_e_maximo_por_celula() {
        // Tela 4 × 4, profundidade bruta com linear 2 em (0,0) e 5 em (1,1); resto 3. Nível 1 em (0,0): mín 2, máx 5.
        let u = GiUniform::new(4, 4, &synthetic_camera(NEAR), plano(5, 0), 0);
        let mut raw = vec![NEAR / 3.0; 16];
        raw[0] = NEAR / 2.0;
        raw[5] = NEAR / 5.0;
        let hiz = HizCpu::build(&u, &raw);
        assert_eq!(hiz.levels.len(), 3);
        let celula = hiz.levels[1].texels[0];
        assert!((celula[0] - 2.0).abs() < EPS, "mín = {}", celula[0]);
        assert!((celula[1] - 5.0).abs() < EPS, "máx = {}", celula[1]);
        // A célula (1,1) do nível 1 cobre os texels (2..4, 2..4): só 3 aparece.
        let outra = hiz.levels[1].texels[3];
        assert!((outra[0] - 3.0).abs() < EPS && (outra[1] - 3.0).abs() < EPS, "{outra:?}");
    }

    #[test]
    fn profundidade_bruta_do_ceu_e_longe() {
        let (u, _) = quadro_validacao();
        assert_eq!(linear_depth(&u, 0.0), 1.0e30);
        // Raw 0,1/6 é o plano a 6 m: a linear volta a 6.
        assert!((linear_depth(&u, NEAR / 6.0) - 6.0).abs() < EPS);
    }

    #[test]
    fn cena_validacao_tem_profundidades_conhecidas() {
        let (u, frame) = quadro_validacao();
        let depth = |i: usize, j: usize| linear_depth(&u, frame.raw[j * 16 + i]);
        // Pixel (8,12): centro (0,0625; −0,5625) → topo do piso em t = 1/0,5625 = 16/9.
        assert!((depth(8, 12) - 16.0 / 9.0).abs() < EPS, "piso = {}", depth(8, 12));
        // Pixel (8,4): centro (0,0625; 0,4375) → parede em t = 6.
        assert!((depth(8, 4) - 6.0).abs() < EPS, "parede = {}", depth(8, 4));
        // Pixel (8,10): centro (0,0625; −0,3125) → degrau de frente, t = 3.
        assert!((depth(8, 10) - 3.0).abs() < EPS, "degrau = {}", depth(8, 10));
        // Pixel (8,0): ndc.y = 0,9375 acima do piso, mas a parede cobre a tela inteira em profundidade 6 (o
        // fundo a 10 fica atrás dela e nunca aparece).
        assert!((depth(8, 0) - 6.0).abs() < EPS, "topo = {}", depth(8, 0));
    }

    #[test]
    fn raio_do_piso_acerta_a_parede_no_pixel_8_4() {
        // Origem: pixel (8,12) do piso, ponto (1/9, −1, −16/9). Direção até a parede no pixel (8,4):
        // o ponto (0,375; 2,625; −6) (centro do pixel na parede), normalizado. O degrau fica acima do raio
        // na coluna (profundidade 2,16 contra 3) e não bloqueia. Confiança 1.
        let (u, frame) = quadro_validacao();
        let hiz = HizCpu::build(&u, &frame.raw);
        let origem = world_from_pixel(&u, [8, 12], frame.raw[12 * 16 + 8]);
        let alvo = [0.375, 2.625, -6.0];
        let d = [alvo[0] - origem[0], alvo[1] - origem[1], alvo[2] - origem[2]];
        let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        let dir = [d[0] / len, d[1] / len, d[2] / len];
        let n = [0.0, 1.0, 0.0];
        // A origem sai da superfície pelo deslocamento da normal, como em `shade_pixel`.
        let offset = GI_ORIGIN_OFFSET_M + GI_ORIGIN_OFFSET_PER_DEPTH * (16.0 / 9.0);
        let origem_off = [origem[0] + n[0] * offset, origem[1] + n[1] * offset, origem[2] + n[2] * offset];
        assert_eq!(trace_ray(&u, &hiz, &frame.normals, origem_off, dir), Some([8, 4]));
    }

    #[test]
    fn raio_que_sai_da_tela_devolve_erro() {
        // Mesma origem, direção horizontal (+x com 0,5 de subida): passa à direita da tela sem acertar nada.
        let (u, frame) = quadro_validacao();
        let hiz = HizCpu::build(&u, &frame.raw);
        let origem = world_from_pixel(&u, [8, 12], frame.raw[12 * 16 + 8]);
        let len = (1.0_f32 + 0.25).sqrt();
        let dir = [1.0 / len, 0.5 / len, 0.0];
        assert_eq!(trace_ray(&u, &hiz, &frame.normals, origem, dir), None);
    }

    #[test]
    fn raio_rasante_ao_piso_nao_acerta_o_proprio_piso() {
        // Mesma origem, subindo e andando lateralmente: o pixel (9,12) do piso tem a mesma profundidade do raio;
        // sem a regra de face (dot < 0) ele seria aceito. Com ela, a normal do piso (+y) olha para o mesmo lado: rejeitado.
        let (u, frame) = quadro_validacao();
        let hiz = HizCpu::build(&u, &frame.raw);
        let origem = world_from_pixel(&u, [8, 12], frame.raw[12 * 16 + 8]);
        let len = (1.0_f32 + 0.25).sqrt();
        let dir = [1.0 / len, 0.5 / len, 0.0];
        let acerto = trace_ray(&u, &hiz, &frame.normals, origem, dir);
        assert_ne!(acerto, Some([9, 12]));
    }

    /// Parede fina na coluna 8 (profundidade `profundidade_parede`) e fundo a 10. Raio de (−0,4375; −0,0625; −1)
    /// com direção (0,59375; 0; −1,5): a coluna 8 é cruzada entre as profundidades 2,105 e 3,08.
    fn cena_parede_fina(profundidade_parede: f32) -> (GiUniform, Vec<f32>, Vec<[f32; 4]>) {
        let u = GiUniform::new(16, 16, &synthetic_camera(NEAR), plano(5, 2), 0);
        let mut raw = vec![NEAR / 10.0; 256];
        let mut normals = vec![[0.0, 0.0, 1.0, 0.0]; 256];
        for j in 0..16 {
            raw[j * 16 + 8] = NEAR / profundidade_parede;
            normals[j * 16 + 8] = [0.0, 0.0, 1.0, 0.0];
        }
        (u, raw, normals)
    }

    fn raio_parede_fina() -> ([f32; 3], [f32; 3]) {
        let origem = [-0.4375, -0.0625, -1.0];
        let len = (0.59375_f32 * 0.59375 + 1.5 * 1.5).sqrt();
        (origem, [0.59375 / len, 0.0, -1.5 / len])
    }

    #[test]
    fn espessura_rejeita_acerto_atras_de_parede_fina() {
        // Parede a 2,0: o raio entra na coluna 8 a 2,105, acima de 2 + espessura (0,04). Rejeitado; o fundo a 10 fica
        // além do alcance de 8 m. Resultado: nenhum acerto (confiança 0).
        let (u, raw, normals) = cena_parede_fina(2.0);
        let hiz = HizCpu::build(&u, &raw);
        let (origem, dir) = raio_parede_fina();
        assert_eq!(trace_ray(&u, &hiz, &normals, origem, dir), None);
    }

    #[test]
    fn parede_dentro_da_espessura_e_acertada() {
        // Parede a 2,4: o raio cruza 2,4 dentro da coluna 8 (t = 0,933), e a faixa 2,4 + 0,042 o alcança. Acerto em (8,8).
        let (u, raw, normals) = cena_parede_fina(2.4);
        let hiz = HizCpu::build(&u, &raw);
        let (origem, dir) = raio_parede_fina();
        assert_eq!(trace_ray(&u, &hiz, &normals, origem, dir), Some([8, 8]));
    }

    #[test]
    fn hierarquia_nao_muda_o_primeiro_acerto() {
        // Referência por força bruta (nível máximo 0, sem saltos) contra a hierarquia completa, em rajadas
        // deterministas de raios cosseno a partir de pixels da cena de validação.
        let frame = render_synthetic(16, 16, NEAR, &cena_validacao());
        let u_hier = uniform_16(plano(5, 2));
        let u_brute = uniform_16(plano(0, 0));
        let hiz_hier = HizCpu::build(&u_hier, &frame.raw);
        let hiz_brute = HizCpu::build(&u_brute, &frame.raw);
        let mut comparados = 0;
        let mut acertos = 0;
        for y in 0..16 {
            for x in 0..16 {
                let idx = (y * 16 + x) as usize;
                if frame.raw[idx] <= 0.0 {
                    continue;
                }
                let n = [frame.normals[idx][0], frame.normals[idx][1], frame.normals[idx][2]];
                let origem = world_from_pixel(&u_hier, [x, y], frame.raw[idx]);
                for k in 0..4 {
                    let dir = cosine_direction(n, ray_numbers([x, y], k, 3));
                    let a = trace_ray(&u_hier, &hiz_hier, &frame.normals, origem, dir);
                    let b = trace_ray(&u_brute, &hiz_brute, &frame.normals, origem, dir);
                    assert_eq!(a, b, "pixel ({x},{y}) raio {k}");
                    acertos += usize::from(a.is_some());
                    comparados += 1;
                }
            }
        }
        // A parede cobre a tela: todo pixel tem geometria, então são 256 pixels × 4 raios. O conjunto
        // precisa ter acertos de verdade, senão a igualdade seria trivial (None == None). Contagem fixa
        // (80 de 1024) como regressão: muda só se a travessia ou a cena mudarem de propósito.
        assert_eq!(comparados, 256 * 4);
        assert_eq!(acertos, 80);
    }

    #[test]
    fn direcao_cosseno_no_topo_e_no_equador() {
        // n = +z: u1 = 0,5 dá z = √0,5 e r = √0,5; u2 = 0 põe a direção em (√0,5, 0, √0,5).
        let d = cosine_direction([0.0, 0.0, 1.0], [0.5, 0.0]);
        assert!((d[2] - 0.5_f32.sqrt()).abs() < EPS, "z = {}", d[2]);
        assert!((d[0] - 0.5_f32.sqrt()).abs() < EPS && d[1].abs() < EPS, "{d:?}");
        // u1 = 0 aponta exatamente para a normal.
        let topo = cosine_direction([0.0, 0.0, 1.0], [0.0, 0.3]);
        assert!((topo[2] - 1.0).abs() < EPS);
    }

    #[test]
    fn direcao_cosseno_fica_no_hemisferio_da_normal() {
        for n in [[0.0, 1.0, 0.0], [0.0, 0.0, -1.0], [0.6, -0.8, 0.0]] {
            for i in 0..16 {
                for j in 0..16 {
                    let uu = [(i as f32 + 0.5) / 16.0, (j as f32 + 0.5) / 16.0];
                    let d = cosine_direction(n, uu);
                    let dot = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
                    assert!(dot >= -1e-4, "n={n:?} uu={uu:?} dot={dot}");
                }
            }
        }
    }

    #[test]
    fn numeros_do_raio_ficam_em_zero_um() {
        for k in 0..4 {
            for seed in [0, 1, 7] {
                let [a, b] = ray_numbers([5, 9], k, seed);
                assert!((0.0..1.0).contains(&a) && (0.0..1.0).contains(&b), "{a} {b}");
            }
        }
    }

    #[test]
    fn pixel_de_ceu_ou_sem_normal_nao_traca_e_vale_zero_um() {
        // Forçado à mão: pixel (0,0) sem profundidade (céu) e pixel (1,0) com normal nula. Ambos: (0,0,0,1),
        // "nada a traçar", que não vai ao BVH.
        let (u, frame) = quadro_validacao();
        let mut raw = frame.raw.clone();
        let mut normals = frame.normals.clone();
        raw[0] = 0.0;
        normals[1] = [0.0, 0.0, 0.0, 1.0];
        let history = vec![[0.5, 0.5, 0.5, 1.0]; 256];
        let hiz = HizCpu::build(&u, &raw);
        assert_eq!(shade_pixel(&u, &hiz, &raw, &normals, &history, [0, 0]), [0.0, 0.0, 0.0, 1.0]);
        assert_eq!(shade_pixel(&u, &hiz, &raw, &normals, &history, [1, 0]), [0.0, 0.0, 0.0, 1.0]);
    }

    #[test]
    fn confianca_e_fracao_de_raios_resolvidos() {
        // Pixel com acerto e histórico 0,5 em todo lugar: a cor é a **média dos raios resolvidos**
        // (0,5, independente de quantos acertaram) e a confiança é hits/2.
        let (u, frame) = quadro_validacao();
        let history = vec![[0.5, 0.5, 0.5, 1.0]; 256];
        let pixel = primeiro_pixel_com_acerto(&u, &frame, &history);
        let hiz = HizCpu::build(&u, &frame.raw);
        let out = shade_pixel(&u, &hiz, &frame.raw, &frame.normals, &history, pixel);
        let hits = out[3] * 2.0;
        assert!(hits >= 1.0, "o pixel do piso precisa de ao menos um acerto: {}", out[3]);
        assert!((hits - hits.round()).abs() < 1e-5, "confiança fora de meios: {}", out[3]);
        // Literal: todos os acertos leem 0,5, então a média dos resolvidos é 0,5 (antes era 0,5·hits/2).
        assert!((out[0] - 0.5).abs() < 1e-5, "rgb = {:?}", out);
        assert!((0.0..=1.0).contains(&out[3]));
    }

    #[test]
    fn media_dos_resolvidos_nao_depende_da_confianca_em_nenhum_pixel() {
        // A taxa de acerto varia de 0 a 1 entre pixels vizinhos; a cor não pode variar com ela (era a
        // mancha escura de baixa frequência: `acc / rays` escalava a irradiância pela confiança).
        let (u, frame) = quadro_validacao();
        let history = vec![[0.5, 0.5, 0.5, 1.0]; 256];
        let out = render_gi(&u, &frame.raw, &frame.normals, &history);
        let mut com_acerto = 0;
        for (index, value) in out.iter().enumerate() {
            if frame.raw[index] <= 0.0 {
                assert_eq!(*value, [0.0, 0.0, 0.0, 1.0], "céu em {index}");
                continue;
            }
            if value[3] == 0.0 {
                // Sem nenhum raio resolvido não há média: (0,0,0,0) e o F5.2 é quem preenche.
                assert_eq!(value[0], 0.0, "sem acerto em {index}");
                continue;
            }
            com_acerto += 1;
            assert!((value[0] - 0.5).abs() < 1e-5, "pixel {index}: rgb = {}", value[0]);
        }
        // Na cena de 16 × 16 com 2 raios só uma minoria resolve raio (36 de 256 medidos); o que importa
        // é que exista acerto e que a cor independa da confiança em todos eles.
        assert!(com_acerto > 0, "a cena precisa de pixels resolvidos: {com_acerto}");
    }

    #[test]
    fn amostra_acima_do_teto_de_radiancia_e_limitada() {
        // Histórico com o valor do disco solar (1,6e9 cd/m²) em todo lugar: cada amostra vira
        // `GI_MAX_RADIANCE` = 2,0e4 e a média dos resolvidos é o próprio teto (o raio que erra não entra).
        let (u, frame) = quadro_validacao();
        let history = vec![[1.6e9, 1.6e9, 1.6e9, 1.0]; 256];
        let pixel = primeiro_pixel_com_acerto(&u, &frame, &history);
        let hiz = HizCpu::build(&u, &frame.raw);
        let out = shade_pixel(&u, &hiz, &frame.raw, &frame.normals, &history, pixel);
        assert!(out[3] >= 0.5, "o pixel do piso precisa de acerto: {}", out[3]);
        assert_eq!(out[0], 2.0e4, "amostra limitada = {}", out[0]);
        assert_eq!(out[1], 2.0e4);
        assert_eq!(out[2], 2.0e4);
        // E um valor legítimo (a superfície branca ao sol pleno) passa inteiro.
        let sol = 8.6e3_f32;
        let history = vec![[sol, sol, sol, 1.0]; 256];
        let out = shade_pixel(&u, &hiz, &frame.raw, &frame.normals, &history, pixel);
        assert_eq!(out[0], sol, "radiância legítima não é cortada: {}", out[0]);
    }

    #[test]
    fn saida_inteira_tem_um_valor_por_pixel() {
        let (u, frame) = quadro_validacao();
        let history = vec![[0.0; 4]; 256];
        assert_eq!(render_gi(&u, &frame.raw, &frame.normals, &history).len(), 256);
    }

    #[test]
    fn camera_sintetica_projeta_o_piso_e_a_parede_como_o_esperado() {
        // Ponto (0,375; 2,625; −6) cai no centro do pixel (8,4): clip.w = 6, ndc = (0,0625; 0,4375).
        let u = uniform_16(plano(5, 2));
        let c = mat_vec(&u.view_proj, [0.375, 2.625, -6.0, 1.0]);
        assert!((c[3] - 6.0).abs() < EPS);
        let p = screen_px(c, 16.0, 16.0);
        assert!((p[0] - 8.5).abs() < EPS && (p[1] - 4.5).abs() < EPS, "{p:?}");
    }
}
