//! Pipeline gráfico mínimo (fase 1): sombreamento direto com a luz do sol, sombra projetada por mapa de profundidade,
//! luz ambiente de céu/chão, tonemap (ACES) e saída sRGB. Roda na CPU, em um único processo, sem dependências gráficas.
//!
//! Convenções (as mesmas do contrato da cena, `packages/plugin-api/src/scene.ts`): metro, destro, X leste, Y norte,
//! Z para cima, matriz 4x4 em ordem de colunas. O azimute do sol é medido do norte (+Y) para o leste (+X), em graus; a
//! elevação, do horizonte para cima.
//!
//! Etapas: (1) coleta os triângulos no mundo; (2) mapa de sombra ortográfico na direção do sol; (3) rasteriza os
//! opacos num buffer de identificadores com profundidade; (4) sombreia cada pixel (Lambert + brilho + ambiente +
//! sombra); (5) mistura os triângulos translúcidos; (6) média do supersampling, tonemap e codificação.
//! O que NÃO existe ainda (fases seguintes, `docs/retomada-render-interno-0.2.7.md`): texturas, reflexo, iluminação
//! global, path tracing e GPU.

use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::time::Instant;

type V3 = [f32; 3];

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn mul(a: V3, k: f32) -> V3 {
    [a[0] * k, a[1] * k, a[2] * k]
}
fn dot(a: V3, b: V3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn norm(a: V3) -> V3 {
    let l = dot(a, a).sqrt();
    if l < 1e-12 {
        [0.0, 0.0, 1.0]
    } else {
        mul(a, 1.0 / l)
    }
}

/// Constantes do sol e do céu (radiância linear, antes da exposição).
const SUN_INTENSITY: f32 = 3.0;
const SKY_AMBIENT: f32 = 0.3;
const GROUND_AMBIENT: f32 = 0.1;

#[derive(Clone, Debug)]
pub struct Options {
    pub width: usize,
    pub height: usize,
    pub sun_azimuth_deg: f32,
    pub sun_elevation_deg: f32,
    pub exposure: f32,
    pub shadows: bool,
    /// Lado do supersampling (1 = sem; 2 = 4 amostras por pixel).
    pub ssaa: usize,
}

impl Default for Options {
    fn default() -> Self {
        Self { width: 960, height: 540, sun_azimuth_deg: 135.0, sun_elevation_deg: 50.0, exposure: 0.6, shadows: true, ssaa: 2 }
    }
}

#[derive(Debug)]
pub struct Frame {
    pub width: usize,
    pub height: usize,
    pub rgba: Vec<u8>,
    pub triangles: usize,
    pub ms: u128,
}

struct Mat {
    albedo: V3,
    gloss: f32,
    opacity: f32,
}

struct Tri {
    p: [V3; 3],
    n: V3,
    mat: usize,
}

/// Cor `#rrggbb` (sRGB) para linear. Texto inválido vira cinza médio.
fn hex_linear(s: &str) -> V3 {
    let h = s.trim().trim_start_matches('#');
    let ch = |i: usize| h.get(i..i + 2).and_then(|x| u8::from_str_radix(x, 16).ok()).map(|v| v as f32 / 255.0);
    let (Some(r), Some(g), Some(b)) = (ch(0), ch(2), ch(4)) else { return [0.5, 0.5, 0.5] };
    let lin = |c: f32| if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) };
    [lin(r), lin(g), lin(b)]
}

fn num(v: &Value, k: &str) -> Option<f32> {
    v[k].as_f64().map(|x| x as f32)
}

fn load_materials(materials: &BTreeMap<String, Value>, overrides: &Map<String, Value>) -> (Vec<Mat>, BTreeMap<String, usize>) {
    let mut list = vec![Mat { albedo: [0.6, 0.6, 0.6], gloss: 0.0, opacity: 1.0 }];
    let mut ids = BTreeMap::new();
    for (id, m) in materials {
        let ov = overrides.get(id).cloned().unwrap_or(Value::Null);
        let color = ov["color"].as_str().or_else(|| m["color"].as_str()).unwrap_or("#999999");
        let gloss = num(&ov, "gloss").or_else(|| num(m, "gloss")).unwrap_or(0.0).clamp(0.0, 1.0);
        let opacity = num(&ov, "opacity").or_else(|| num(m, "opacity")).unwrap_or(1.0).clamp(0.0, 1.0);
        ids.insert(id.clone(), list.len());
        list.push(Mat { albedo: hex_linear(color), gloss, opacity });
    }
    (list, ids)
}

fn transform_point(m: &[f32; 16], p: V3) -> V3 {
    [
        m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
        m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
        m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
    ]
}

fn matrix_of(v: &Value) -> [f32; 16] {
    let mut m = [0.0f32; 16];
    let arr = v.as_array().filter(|a| a.len() == 16);
    match arr {
        Some(a) => {
            for (i, x) in a.iter().enumerate() {
                m[i] = x.as_f64().unwrap_or(0.0) as f32;
            }
        }
        None => {
            m[0] = 1.0;
            m[5] = 1.0;
            m[10] = 1.0;
            m[15] = 1.0;
        }
    }
    m
}

fn collect_triangles(entities: &BTreeMap<String, Value>, ids: &BTreeMap<String, usize>) -> Vec<Tri> {
    let mut out = Vec::new();
    for e in entities.values() {
        if e["visible"].as_bool() == Some(false) {
            continue;
        }
        let mesh = &e["mesh"];
        let (Some(pos), Some(idx)) = (mesh["positions"].as_array(), mesh["indices"].as_array()) else { continue };
        let m = matrix_of(&e["transform"]);
        let pts: Vec<V3> = pos
            .chunks_exact(3)
            .map(|c| transform_point(&m, [c[0].as_f64().unwrap_or(0.0) as f32, c[1].as_f64().unwrap_or(0.0) as f32, c[2].as_f64().unwrap_or(0.0) as f32]))
            .collect();
        let idx: Vec<usize> = idx.iter().map(|x| x.as_u64().unwrap_or(u64::MAX) as usize).collect();
        let default_mat = e["materialIds"].as_array().and_then(|a| a.first()).and_then(Value::as_str).and_then(|s| ids.get(s)).copied().unwrap_or(0);
        let groups: Vec<(usize, usize, usize)> = match mesh["groups"].as_array().filter(|g| !g.is_empty()) {
            Some(g) => g
                .iter()
                .map(|x| {
                    let mat = x["materialId"].as_str().and_then(|s| ids.get(s)).copied().unwrap_or(default_mat);
                    (x["start"].as_u64().unwrap_or(0) as usize, x["count"].as_u64().unwrap_or(0) as usize, mat)
                })
                .collect(),
            None => vec![(0, idx.len(), default_mat)],
        };
        for (start, count, mat) in groups {
            let end = (start + count).min(idx.len());
            if start >= end {
                continue;
            }
            for t in idx[start..end].chunks_exact(3) {
                if t.iter().any(|&i| i >= pts.len()) {
                    continue;
                }
                let p = [pts[t[0]], pts[t[1]], pts[t[2]]];
                let c = cross(sub(p[1], p[0]), sub(p[2], p[0]));
                if dot(c, c) < 1e-14 {
                    continue; // triângulo degenerado
                }
                out.push(Tri { p, n: norm(c), mat });
            }
        }
    }
    out
}

fn bounds(tris: &[Tri]) -> (V3, V3) {
    let mut lo = [f32::MAX; 3];
    let mut hi = [f32::MIN; 3];
    for t in tris {
        for p in &t.p {
            for k in 0..3 {
                lo[k] = lo[k].min(p[k]);
                hi[k] = hi[k].max(p[k]);
            }
        }
    }
    if tris.is_empty() {
        return ([-1.0; 3], [1.0; 3]);
    }
    (lo, hi)
}

/// Câmera com base ortonormal; `d` é a profundidade ao longo da direção de visão.
struct Camera {
    pos: V3,
    right: V3,
    up: V3,
    fwd: V3,
    perspective: bool,
    tan_half: f32,
    half_h: f32,
    aspect: f32,
    near: f32,
}

fn vec3(v: &Value) -> Option<V3> {
    Some([num(v, "x")?, num(v, "y")?, num(v, "z")?])
}

impl Camera {
    fn look(pos: V3, target: V3, up_hint: V3, perspective: bool, fov_y: f32, ortho_h: f32, near: f32, aspect: f32) -> Camera {
        let fwd = norm(sub(target, pos));
        let mut right = cross(fwd, up_hint);
        if dot(right, right) < 1e-10 {
            right = cross(fwd, [0.0, 1.0, 0.0]); // olhando para cima ou para baixo, o "para cima" dado é inútil
        }
        let right = norm(right);
        let up = norm(cross(right, fwd));
        Camera { pos, right, up, fwd, perspective, tan_half: (fov_y * 0.5).tan().max(1e-4), half_h: (ortho_h * 0.5).max(1e-3), aspect, near: near.max(0.02) }
    }

    fn from_json(c: &Value, aspect: f32) -> Option<Camera> {
        let pos = vec3(&c["position"])?;
        let target = vec3(&c["target"])?;
        let up = vec3(&c["up"]).unwrap_or([0.0, 0.0, 1.0]);
        let persp = c["projection"].as_str() != Some("orthographic");
        Some(Camera::look(pos, target, up, persp, num(c, "fovY").unwrap_or(0.8), num(c, "orthoHeight").unwrap_or(10.0), num(c, "near").unwrap_or(0.05), aspect))
    }

    /// Vista 3/4 que enquadra a caixa da cena (quando o Hestia ainda não mandou câmera).
    fn framing(lo: V3, hi: V3, aspect: f32) -> Camera {
        let c = mul(add(lo, hi), 0.5);
        let r = (dot(sub(hi, lo), sub(hi, lo)).sqrt() * 0.5).max(1.0);
        let fov = 0.8f32;
        let dist = r / (fov * 0.5).sin() * 1.1;
        let dir = norm([1.0, -1.2, 0.8]);
        Camera::look(add(c, mul(dir, dist)), c, [0.0, 0.0, 1.0], true, fov, 10.0, 0.05, aspect)
    }

    fn view(&self, p: V3) -> V3 {
        let r = sub(p, self.pos);
        [dot(r, self.right), dot(r, self.up), dot(r, self.fwd)]
    }

    /// (x de tela, y de tela, chave de profundidade: maior = mais perto).
    fn project(&self, v: V3, w: f32, h: f32) -> V3 {
        let (nx, ny, key) = if self.perspective {
            (v[0] / (v[2] * self.tan_half * self.aspect), v[1] / (v[2] * self.tan_half), 1.0 / v[2])
        } else {
            (v[0] / (self.half_h * self.aspect), v[1] / self.half_h, -v[2])
        };
        [(nx * 0.5 + 0.5) * w, (0.5 - ny * 0.5) * h, key]
    }

    fn depth_of(&self, key: f32) -> f32 {
        if self.perspective {
            1.0 / key
        } else {
            -key
        }
    }

    fn unproject(&self, px: f32, py: f32, d: f32, w: f32, h: f32) -> V3 {
        let nx = px / w * 2.0 - 1.0;
        let ny = 1.0 - py / h * 2.0;
        let (vx, vy) = if self.perspective {
            (nx * d * self.tan_half * self.aspect, ny * d * self.tan_half)
        } else {
            (nx * self.half_h * self.aspect, ny * self.half_h)
        };
        add(add(add(self.pos, mul(self.right, vx)), mul(self.up, vy)), mul(self.fwd, d))
    }
}

/// Recorta o triângulo (em coordenadas da vista) contra o plano próximo. Devolve 0, 3 ou 4 vértices.
fn clip_near(v: [V3; 3], near: f32) -> Vec<V3> {
    let mut out = Vec::with_capacity(4);
    for i in 0..3 {
        let (a, b) = (v[i], v[(i + 1) % 3]);
        let (ina, inb) = (a[2] >= near, b[2] >= near);
        if ina {
            out.push(a);
        }
        if ina != inb {
            let t = (near - a[2]) / (b[2] - a[2]);
            out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, near]);
        }
    }
    out
}

/// Rasteriza um triângulo em coordenadas de tela; chama `f(x, y, z)` por pixel coberto, com `z` interpolado.
fn raster_tri(sp: [V3; 3], w: usize, h: usize, mut f: impl FnMut(usize, usize, f32)) {
    let area = (sp[1][0] - sp[0][0]) * (sp[2][1] - sp[0][1]) - (sp[2][0] - sp[0][0]) * (sp[1][1] - sp[0][1]);
    if area.abs() < 1e-9 {
        return;
    }
    let min_x = sp.iter().map(|p| p[0]).fold(f32::MAX, f32::min).floor().max(0.0) as usize;
    let max_x = (sp.iter().map(|p| p[0]).fold(f32::MIN, f32::max).ceil().min(w as f32 - 1.0)).max(-1.0);
    let min_y = sp.iter().map(|p| p[1]).fold(f32::MAX, f32::min).floor().max(0.0) as usize;
    let max_y = (sp.iter().map(|p| p[1]).fold(f32::MIN, f32::max).ceil().min(h as f32 - 1.0)).max(-1.0);
    if max_x < 0.0 || max_y < 0.0 {
        return;
    }
    let (max_x, max_y) = (max_x as usize, max_y as usize);
    let inv = 1.0 / area;
    for y in min_y..=max_y {
        for x in min_x..=max_x {
            let (px, py) = (x as f32 + 0.5, y as f32 + 0.5);
            let w0 = ((sp[1][0] - px) * (sp[2][1] - py) - (sp[2][0] - px) * (sp[1][1] - py)) * inv;
            let w1 = ((sp[2][0] - px) * (sp[0][1] - py) - (sp[0][0] - px) * (sp[2][1] - py)) * inv;
            let w2 = 1.0 - w0 - w1;
            if w0 < 0.0 || w1 < 0.0 || w2 < 0.0 {
                continue;
            }
            f(x, y, w0 * sp[0][2] + w1 * sp[1][2] + w2 * sp[2][2]);
        }
    }
}

/// Projeta o triângulo pela câmera (com recorte no plano próximo) e rasteriza.
fn raster_camera(cam: &Camera, tri: &Tri, w: usize, h: usize, mut f: impl FnMut(usize, usize, f32)) {
    let v = [cam.view(tri.p[0]), cam.view(tri.p[1]), cam.view(tri.p[2])];
    let poly = clip_near(v, cam.near);
    if poly.len() < 3 {
        return;
    }
    let s: Vec<V3> = poly.iter().map(|p| cam.project(*p, w as f32, h as f32)).collect();
    for i in 1..s.len() - 1 {
        raster_tri([s[0], s[i], s[i + 1]], w, h, &mut f);
    }
}

/// Mapa de sombra ortográfico do sol.
struct ShadowMap {
    right: V3,
    up: V3,
    fwd: V3,
    min: [f32; 3],
    size: usize,
    scale_x: f32,
    scale_y: f32,
    texel: f32,
    depth: Vec<f32>,
}

impl ShadowMap {
    fn build(tris: &[Tri], sun: V3, lo: V3, hi: V3) -> ShadowMap {
        let fwd = mul(sun, -1.0);
        let hint = if fwd[2].abs() > 0.99 { [0.0, 1.0, 0.0] } else { [0.0, 0.0, 1.0] };
        let right = norm(cross(fwd, hint));
        let up = norm(cross(right, fwd));
        let (mut mn, mut mx) = ([f32::MAX; 3], [f32::MIN; 3]);
        for i in 0..8 {
            let c = [if i & 1 == 0 { lo[0] } else { hi[0] }, if i & 2 == 0 { lo[1] } else { hi[1] }, if i & 4 == 0 { lo[2] } else { hi[2] }];
            let l = [dot(c, right), dot(c, up), dot(c, fwd)];
            for k in 0..3 {
                mn[k] = mn[k].min(l[k]);
                mx[k] = mx[k].max(l[k]);
            }
        }
        let size = 2048usize;
        let (ex, ey) = ((mx[0] - mn[0]).max(1e-3), (mx[1] - mn[1]).max(1e-3));
        let texel = ex.max(ey) / size as f32;
        let mut sm = ShadowMap { right, up, fwd, min: mn, size, scale_x: size as f32 / ex, scale_y: size as f32 / ey, texel, depth: vec![f32::MAX; size * size] };
        for t in tris {
            let sp = [sm.to_map(t.p[0]), sm.to_map(t.p[1]), sm.to_map(t.p[2])];
            let size = sm.size;
            let depth = &mut sm.depth;
            raster_tri(sp, size, size, |x, y, z| {
                let c = &mut depth[y * size + x];
                if z < *c {
                    *c = z;
                }
            });
        }
        sm
    }

    /// (x do mapa, y do mapa, profundidade ao longo do raio do sol).
    fn to_map(&self, p: V3) -> V3 {
        let l = [dot(p, self.right), dot(p, self.up), dot(p, self.fwd)];
        [(l[0] - self.min[0]) * self.scale_x, (l[1] - self.min[1]) * self.scale_y, l[2]]
    }

    /// Fração de luz do sol que chega ao ponto (0 = sombra total), com PCF 3x3.
    fn lit(&self, p: V3, n: V3) -> f32 {
        let q = self.to_map(add(p, mul(n, self.texel * 1.5)));
        let bias = self.texel * 2.0 + 0.01;
        let (cx, cy) = (q[0].floor() as i64, q[1].floor() as i64);
        let (mut lit, mut total) = (0.0, 0.0);
        for dy in -1..=1i64 {
            for dx in -1..=1i64 {
                let (x, y) = (cx + dx, cy + dy);
                total += 1.0;
                if x < 0 || y < 0 || x >= self.size as i64 || y >= self.size as i64 {
                    lit += 1.0;
                    continue;
                }
                if q[2] - bias <= self.depth[y as usize * self.size + x as usize] {
                    lit += 1.0;
                }
            }
        }
        lit / total
    }
}

struct Light {
    sun: V3,
}

fn shade(light: &Light, shadow: Option<&ShadowMap>, mat: &Mat, p: V3, n: V3, view_dir: V3) -> V3 {
    let ndotl = dot(n, light.sun).max(0.0);
    let vis = if ndotl > 0.0 { shadow.map_or(1.0, |s| s.lit(p, n)) } else { 0.0 };
    let amb = SKY_AMBIENT * (0.5 + 0.5 * n[2]) + GROUND_AMBIENT * (0.5 - 0.5 * n[2]);
    let mut c = mul(mat.albedo, SUN_INTENSITY * ndotl * vis + amb);
    if mat.gloss > 0.0 && ndotl > 0.0 {
        let h = norm(add(light.sun, mul(view_dir, -1.0)));
        let spec = dot(n, h).max(0.0).powf(10.0 + 200.0 * mat.gloss) * mat.gloss * 0.5 * SUN_INTENSITY * ndotl * vis;
        c = add(c, [spec, spec, spec]);
    }
    c
}

/// ACES (aproximação de Narkowicz) e codificação sRGB, de 0 a 255.
fn tonemap_srgb(x: f32, exposure: f32) -> u8 {
    let v = (x * exposure).max(0.0);
    let t = ((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14)).clamp(0.0, 1.0);
    let s = if t <= 0.003_130_8 { 12.92 * t } else { 1.055 * t.powf(1.0 / 2.4) - 0.055 };
    (s * 255.0 + 0.5).clamp(0.0, 255.0) as u8
}

fn background(y: usize, h: usize) -> V3 {
    let t = y as f32 / h.max(1) as f32; // 0 no topo, 1 embaixo
    let top = [0.35, 0.55, 0.95];
    let hor = [0.85, 0.9, 1.0];
    add(mul(top, 1.0 - t), mul(hor, t))
}

pub fn render(entities: &BTreeMap<String, Value>, materials: &BTreeMap<String, Value>, overrides: &Map<String, Value>, camera: Option<&Value>, o: &Options) -> Frame {
    let t0 = Instant::now();
    let (width, height) = (o.width.clamp(16, 4096), o.height.clamp(16, 4096));
    let ss = o.ssaa.clamp(1, 3);
    let (w, h) = (width * ss, height * ss);
    let aspect = width as f32 / height as f32;
    let (mats, ids) = load_materials(materials, overrides);
    let tris = collect_triangles(entities, &ids);
    let (lo, hi) = bounds(&tris);
    let cam = camera.and_then(|c| Camera::from_json(c, aspect)).unwrap_or_else(|| Camera::framing(lo, hi, aspect));

    let az = o.sun_azimuth_deg.to_radians();
    let el = o.sun_elevation_deg.clamp(1.0, 90.0).to_radians();
    let sun = norm([az.sin() * el.cos(), az.cos() * el.cos(), el.sin()]);
    let light = Light { sun };
    let opaque: Vec<usize> = (0..tris.len()).filter(|&i| mats[tris[i].mat].opacity >= 0.99).collect();
    let glass: Vec<usize> = (0..tris.len()).filter(|&i| mats[tris[i].mat].opacity < 0.99 && mats[tris[i].mat].opacity > 0.0).collect();

    let shadow = if o.shadows && !opaque.is_empty() {
        let casters: Vec<Tri> = opaque.iter().map(|&i| Tri { p: tris[i].p, n: tris[i].n, mat: tris[i].mat }).collect();
        Some(ShadowMap::build(&casters, sun, lo, hi))
    } else {
        None
    };

    // Passe de geometria: identificador e profundidade (chave: maior = mais perto).
    let mut id = vec![u32::MAX; w * h];
    let mut depth = vec![f32::NEG_INFINITY; w * h];
    for &i in &opaque {
        raster_camera(&cam, &tris[i], w, h, |x, y, z| {
            let k = y * w + x;
            if z > depth[k] {
                depth[k] = z;
                id[k] = i as u32;
            }
        });
    }

    // Sombreamento dos pixels opacos e fundo.
    let mut hdr = vec![[0.0f32; 3]; w * h];
    for y in 0..h {
        for x in 0..w {
            let k = y * w + x;
            if id[k] == u32::MAX {
                hdr[k] = background(y, h);
                continue;
            }
            let t = &tris[id[k] as usize];
            let d = cam.depth_of(depth[k]);
            let p = cam.unproject(x as f32 + 0.5, y as f32 + 0.5, d, w as f32, h as f32);
            let view_dir = if cam.perspective { norm(sub(p, cam.pos)) } else { cam.fwd };
            let n = if dot(t.n, view_dir) > 0.0 { mul(t.n, -1.0) } else { t.n };
            hdr[k] = shade(&light, shadow.as_ref(), &mats[t.mat], p, n, view_dir);
        }
    }

    // Translúcidos: mistura sobre o que já está desenhado, sem escrever profundidade e sem projetar sombra.
    for &i in &glass {
        let t = &tris[i];
        let m = &mats[t.mat];
        raster_camera(&cam, t, w, h, |x, y, z| {
            let k = y * w + x;
            if z <= depth[k] {
                return;
            }
            let d = cam.depth_of(z);
            let p = cam.unproject(x as f32 + 0.5, y as f32 + 0.5, d, w as f32, h as f32);
            let view_dir = if cam.perspective { norm(sub(p, cam.pos)) } else { cam.fwd };
            let n = if dot(t.n, view_dir) > 0.0 { mul(t.n, -1.0) } else { t.n };
            let c = shade(&light, None, m, p, n, view_dir);
            let a = m.opacity;
            hdr[k] = add(mul(hdr[k], 1.0 - a), mul(c, a));
        });
    }

    // Média do supersampling, tonemap e saída.
    let mut rgba = vec![255u8; width * height * 4];
    let inv = 1.0 / (ss * ss) as f32;
    for y in 0..height {
        for x in 0..width {
            let mut acc = [0.0f32; 3];
            for sy in 0..ss {
                for sx in 0..ss {
                    let c = hdr[(y * ss + sy) * w + x * ss + sx];
                    for ch in 0..3 {
                        acc[ch] += c[ch];
                    }
                }
            }
            let o4 = (y * width + x) * 4;
            for ch in 0..3 {
                rgba[o4 + ch] = tonemap_srgb(acc[ch] * inv, o.exposure);
            }
        }
    }
    Frame { width, height, rgba, triangles: tris.len(), ms: t0.elapsed().as_millis() }
}

// ---- PNG sem dependências (deflate "armazenado": sem compressão, sempre válido) ------------------------------------

fn crc32(data: &[u8]) -> u32 {
    let mut table = [0u32; 256];
    for (n, slot) in table.iter_mut().enumerate() {
        let mut c = n as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
        }
        *slot = c;
    }
    let mut c = 0xFFFF_FFFFu32;
    for &b in data {
        c = table[((c ^ b as u32) & 0xFF) as usize] ^ (c >> 8);
    }
    c ^ 0xFFFF_FFFF
}

fn adler32(data: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for &x in data {
        a = (a + x as u32) % 65521;
        b = (b + a) % 65521;
    }
    (b << 16) | a
}

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let mut body = kind.to_vec();
    body.extend_from_slice(data);
    out.extend_from_slice(&body);
    out.extend_from_slice(&crc32(&body).to_be_bytes());
}

/// Codifica RGBA de 8 bits em PNG.
pub fn encode_png(width: usize, height: usize, rgba: &[u8]) -> Vec<u8> {
    let mut raw = Vec::with_capacity((width * 4 + 1) * height);
    for row in rgba.chunks_exact(width * 4) {
        raw.push(0); // filtro "nenhum"
        raw.extend_from_slice(row);
    }
    let mut z = vec![0x78, 0x01];
    let mut blocks = raw.chunks(65535).peekable();
    if blocks.peek().is_none() {
        z.extend_from_slice(&[1, 0, 0, 0xFF, 0xFF]);
    }
    while let Some(b) = blocks.next() {
        z.push(u8::from(blocks.peek().is_none()));
        z.extend_from_slice(&(b.len() as u16).to_le_bytes());
        z.extend_from_slice(&(!(b.len() as u16)).to_le_bytes());
        z.extend_from_slice(b);
    }
    z.extend_from_slice(&adler32(&raw).to_be_bytes());
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&(width as u32).to_be_bytes());
    ihdr.extend_from_slice(&(height as u32).to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]); // 8 bits, RGBA
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"IDAT", &z);
    chunk(&mut out, b"IEND", &[]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn quad(id: &str, corners: [[f64; 3]; 4], material: &str) -> (String, Value) {
        let positions: Vec<f64> = corners.iter().flatten().copied().collect();
        (
            id.to_owned(),
            json!({
                "id": id, "kind": "floor", "visible": true, "materialIds": [material],
                "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
                "mesh": { "positions": positions, "indices": [0,1,2, 0,2,3], "groups": [{ "start": 0, "count": 6, "materialId": material }], "hash": "h" },
            }),
        )
    }

    fn branco() -> BTreeMap<String, Value> {
        BTreeMap::from([("m".to_owned(), json!({ "id": "m", "color": "#ffffff", "gloss": 0, "opacity": 1 }))])
    }

    fn cam_topo() -> Value {
        json!({
            "projection": "orthographic",
            "position": { "x": 0, "y": 0, "z": 20 }, "target": { "x": 0, "y": 0, "z": 0 }, "up": { "x": 0, "y": 1, "z": 0 },
            "fovY": 0.8, "orthoHeight": 12, "near": 0.1, "far": 100
        })
    }

    fn pixel(f: &Frame, x: usize, y: usize) -> [u8; 3] {
        let i = (y * f.width + x) * 4;
        [f.rgba[i], f.rgba[i + 1], f.rgba[i + 2]]
    }

    fn opcoes(el: f32) -> Options {
        Options { width: 160, height: 160, sun_azimuth_deg: 90.0, sun_elevation_deg: el, exposure: 0.6, shadows: true, ssaa: 1 }
    }

    fn perto(a: u8, b: u8) {
        assert!((a as i32 - b as i32).abs() <= 2, "{a} longe de {b}");
    }

    #[test]
    fn piso_branco_com_sol_a_pino_vale_245() {
        // radiância 1,0*(3,0*1 + 0,3) = 3,3; exposição 0,6 → 1,98; ACES → 0,91368; sRGB → 245 (valor feito à mão)
        let ents = BTreeMap::from([quad("p", [[-5.0, -5.0, 0.0], [5.0, -5.0, 0.0], [5.0, 5.0, 0.0], [-5.0, 5.0, 0.0]], "m")]);
        let f = render(&ents, &branco(), &Map::new(), Some(&cam_topo()), &opcoes(90.0));
        assert_eq!(f.triangles, 2);
        for c in pixel(&f, 80, 80) {
            perto(c, 245);
        }
    }

    #[test]
    fn sombra_de_placa_a_45_graus_e_so_luz_ambiente() {
        // placa em z=1 cobrindo x de 0 a 2; sol a leste, 45°: a sombra cai em x de -1 a 1.
        // Em x=-0,5 (visível, na sombra): 0,6*0,3 = 0,18 → 141. Em x=-3 (ao sol): 0,6*(3*sen45°+0,3) = 1,4528 → 240.
        let ents = BTreeMap::from([
            quad("piso", [[-5.0, -5.0, 0.0], [5.0, -5.0, 0.0], [5.0, 5.0, 0.0], [-5.0, 5.0, 0.0]], "m"),
            quad("placa", [[0.0, -5.0, 1.0], [2.0, -5.0, 1.0], [2.0, 5.0, 1.0], [0.0, 5.0, 1.0]], "m"),
        ]);
        let f = render(&ents, &branco(), &Map::new(), Some(&cam_topo()), &opcoes(45.0));
        // altura visível 12 m em 160 px: 13,33 px por metro; centro em x=80 → x=-0,5 m é 73
        for c in pixel(&f, 73, 80) {
            perto(c, 141);
        }
        for c in pixel(&f, 40, 80) {
            perto(c, 240);
        }
    }

    #[test]
    fn fundo_e_cena_vazia_nao_quebram() {
        let f = render(&BTreeMap::new(), &BTreeMap::new(), &Map::new(), None, &opcoes(45.0));
        assert_eq!((f.width, f.height, f.triangles), (160, 160, 0));
        assert_eq!(f.rgba.len(), 160 * 160 * 4);
        assert_eq!(pixel(&f, 5, 5)[2] > pixel(&f, 5, 5)[0], true); // céu azulado
    }

    #[test]
    fn substituicao_de_cor_do_hestia_vale_na_imagem() {
        let ents = BTreeMap::from([quad("p", [[-5.0, -5.0, 0.0], [5.0, -5.0, 0.0], [5.0, 5.0, 0.0], [-5.0, 5.0, 0.0]], "m")]);
        let mut ov = Map::new();
        ov.insert("m".into(), json!({ "color": "#ff0000" }));
        let f = render(&ents, &branco(), &ov, Some(&cam_topo()), &opcoes(90.0));
        let p = pixel(&f, 80, 80);
        assert!(p[0] > 200 && p[1] < 20 && p[2] < 20, "{p:?}");
    }

    #[test]
    fn png_tem_assinatura_e_crc_do_iend_conhecido() {
        let png = encode_png(2, 1, &[255, 0, 0, 255, 0, 255, 0, 255]);
        assert_eq!(&png[..8], &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]);
        // o CRC do chunk IEND (sem dados) é o valor clássico AE 42 60 82
        assert_eq!(&png[png.len() - 4..], &[0xAE, 0x42, 0x60, 0x82]);
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        assert_eq!(adler32(b"Wikipedia"), 0x11E6_0398);
    }
}
