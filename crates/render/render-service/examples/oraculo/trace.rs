//! Oráculo path tracer em CPU: câmera pinhole, sol com cone e céu analítico.
//!
//! O transporte é o mais simples que fecha os testes analíticos da ficha W2-E:
//! Lambert por amostragem de cosseno, GGX/Smith/Schlick apenas na luz direta do sol,
//! céu como radiância de fundo e como luz indireta. Não há clamp de fireflies; a
//! luminância máxima é registrada pela saída.

use render_atmosphere::SkyParams;
use render_core::camera::Camera;

use crate::cena::{add, cross, dot, mul, mul3, normalize, Material, Scene};

/// Meio-ângulo do cone solar em radianos, valor da ficha W2-E (0,004675 rad ≈ 0,268°),
/// próximo do raio físico do sol (≈ 0,2665°). Não é o disco do raster: o disco visível em
/// `SPEC-ATMOSFERA-V2` tem ≈ 0,52°, e o `0,004675` da spec só suaviza o terminador. Aqui
/// o cone só dá penumbra; a energia do sol vem de `sun_color`.
pub const SUN_ANGULAR_RADIUS: f32 = 0.004_675;

/// Expoente do gradiente `horizonte → zênite` do céu reduzido do raster.
// spec: SPEC-ATMOSFERA-V2 — gradiente analítico `pow(t, 0,65)` do céu reduzido.
const SKY_GRADIENT_POWER: f32 = 0.65;

const PI: f32 = std::f32::consts::PI;

/// Céu analítico do raster, sem disco solar (que entra como luz direta).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Sky {
    pub zenith: [f32; 3],
    pub horizon: [f32; 3],
}

impl Sky {
    #[cfg(test)]
    #[must_use]
    pub const fn new(zenith: [f32; 3], horizon: [f32; 3]) -> Self {
        Self { zenith, horizon }
    }

    /// Céu uniforme de radiância `radiance` (fornalha).
    #[cfg(test)]
    #[must_use]
    pub const fn uniform(radiance: f32) -> Self {
        Self {
            zenith: [radiance; 3],
            horizon: [radiance; 3],
        }
    }

    #[must_use]
    pub fn from_sky_params(params: &SkyParams) -> Self {
        Self {
            zenith: params.zenith,
            horizon: params.horizon,
        }
    }

    /// `sky_radiance` do `screen.wgsl`, sem o disco/halo do sol.
    #[must_use]
    pub fn radiance(&self, dir: [f32; 3]) -> [f32; 3] {
        if self.zenith == self.horizon {
            return self.horizon;
        }
        let t = (dir[2] * 0.5 + 0.5).clamp(0.0, 1.0);
        let weight = t.powf(SKY_GRADIENT_POWER);
        [
            self.horizon[0] * (1.0 - weight) + self.zenith[0] * weight,
            self.horizon[1] * (1.0 - weight) + self.zenith[1] * weight,
            self.horizon[2] * (1.0 - weight) + self.zenith[2] * weight,
        ]
    }
}

/// Sol direcional com cone de meio-ângulo.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Sun {
    /// Direção **para** o sol (mundo, Z-up, normalizada).
    pub direction: [f32; 3],
    /// Cor linear do sol na convenção do raster (`diffuse = albedo · sun_color · cosθ`).
    pub color: [f32; 3],
    /// Meio-ângulo do cone, em radianos.
    pub half_angle: f32,
}

impl Sun {
    #[must_use]
    pub fn new(direction: [f32; 3], color: [f32; 3], half_angle: f32) -> Self {
        Self {
            direction: normalize(direction).unwrap_or([0.0, 0.0, 1.0]),
            color,
            half_angle: half_angle.max(0.0),
        }
    }

    #[must_use]
    pub fn from_sky_params(params: &SkyParams) -> Self {
        Self::new(params.sun_direction, params.sun_color, SUN_ANGULAR_RADIUS)
    }
}

/// Câmera pinhole com a mesma convenção do raster (Z-up, `fov_y` vertical).
#[derive(Debug, Clone, Copy)]
pub struct CameraRig {
    pub position: [f32; 3],
    pub forward: [f32; 3],
    pub right: [f32; 3],
    pub up: [f32; 3],
    pub tan_half_y: f32,
    pub aspect: f32,
    pub width: u32,
    pub height: u32,
}

impl CameraRig {
    pub fn from_camera(camera: &Camera, width: u32, height: u32) -> Result<Self, String> {
        if width == 0 || height == 0 {
            return Err("resolução zero".to_owned());
        }
        let basis = camera.basis().ok_or_else(|| "câmera degenerada (basis nula)".to_owned())?;
        let tan_half_y = camera.tan_half_fov_y();
        if !tan_half_y.is_finite() || tan_half_y <= 0.0 {
            return Err("fovY inválido".to_owned());
        }
        let aspect = width as f32 / height as f32;
        Ok(Self {
            position: [camera.position.x, camera.position.y, camera.position.z],
            forward: [basis.forward.x, basis.forward.y, basis.forward.z],
            right: [basis.right.x, basis.right.y, basis.right.z],
            up: [basis.up.x, basis.up.y, basis.up.z],
            tan_half_y,
            aspect,
            width,
            height,
        })
    }

    /// Raio de um ponto de pixel contínuo (`0..width`, `0..height`).
    #[must_use]
    pub fn ray(&self, pixel_x: f32, pixel_y: f32) -> ([f32; 3], [f32; 3]) {
        let ndc_x = 2.0 * pixel_x / self.width as f32 - 1.0;
        let ndc_y = 1.0 - 2.0 * pixel_y / self.height as f32;
        let tan_half_x = self.tan_half_y * self.aspect;
        let direction = normalize(add(
            add(self.forward, mul(self.right, ndc_x * tan_half_x)),
            mul(self.up, ndc_y * self.tan_half_y),
        ))
        .unwrap_or(self.forward);
        (self.position, direction)
    }
}

/// Gerador PCG32 determinístico.
#[derive(Debug, Clone, Copy)]
pub struct Pcg32 {
    state: u64,
    increment: u64,
}

impl Pcg32 {
    #[must_use]
    pub fn new(seed: u64) -> Self {
        let mut rng = Self {
            state: 0,
            increment: (seed << 1) | 1,
        };
        rng.next_u32();
        rng.state = rng.state.wrapping_add(seed);
        rng.next_u32();
        rng
    }

    pub fn next_u32(&mut self) -> u32 {
        let old = self.state;
        self.state = old.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(self.increment);
        let xorshifted = (((old >> 18) ^ old) >> 27) as u32;
        let rot = (old >> 59) as u32;
        xorshifted.rotate_right(rot)
    }

    /// Uniforme em `[0, 1)`.
    pub fn next_f32(&mut self) -> f32 {
        (self.next_u32() >> 8) as f32 * (1.0 / 16_777_216.0)
    }
}

/// Semente determinística de `(seed, x, y, amostra)`.
#[must_use]
pub fn sample_seed(seed: u32, x: u32, y: u32, sample: u32) -> u64 {
    let mut hash = u64::from(seed);
    hash = mix64(hash ^ u64::from(x).wrapping_mul(0x9E37_79B9_7F4A_7C15));
    hash = mix64(hash ^ u64::from(y).wrapping_mul(0xBF58_476D_1CE4_E5B9));
    hash = mix64(hash ^ u64::from(sample).wrapping_mul(0x94D0_49BB_1331_11EB));
    hash
}

fn mix64(mut value: u64) -> u64 {
    value = value.wrapping_add(0x9E37_79B9_7F4A_7C15);
    value = (value ^ (value >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    value = (value ^ (value >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    value ^ (value >> 31)
}

/// Parâmetros de render.
#[derive(Debug, Clone, Copy)]
pub struct RenderConfig {
    pub width: u32,
    pub height: u32,
    pub spp: u32,
    pub bounces: u32,
    pub seed: u32,
    pub threads: usize,
}

/// Resultado em radiância linear HDR, antes de exposição/tonemap.
#[derive(Debug, Clone)]
pub struct RenderResult {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<[f32; 3]>,
    pub max_luminance: f32,
    pub mean_luminance: f32,
}

/// Luminância Rec. 709.
#[must_use]
pub fn luminance(color: [f32; 3]) -> f32 {
    0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2]
}

/// Path tracer de uma cena.
pub struct PathTracer<'a> {
    pub scene: &'a Scene,
    pub sky: Sky,
    pub sun: Option<Sun>,
    pub bounces: u32,
}

impl<'a> PathTracer<'a> {
    #[must_use]
    pub const fn new(scene: &'a Scene, sky: Sky, sun: Option<Sun>, bounces: u32) -> Self {
        Self { scene, sky, sun, bounces }
    }

    /// Radiância estimada para um raio primário.
    #[must_use]
    pub fn trace(&self, origin: [f32; 3], direction: [f32; 3], rng: &mut Pcg32) -> [f32; 3] {
        let mut radiance = [0.0; 3];
        let mut throughput = [1.0; 3];
        let mut origin = origin;
        let mut direction = normalize(direction).unwrap_or([0.0, 0.0, 1.0]);

        for bounce in 0..=self.bounces {
            let Some(hit) = self.scene.intersect(origin, direction, f32::INFINITY) else {
                radiance = add(radiance, mul3(throughput, self.sky.radiance(direction)));
                break;
            };

            let triangle = &self.scene.triangles[hit.tri as usize];
            let point = add(origin, mul(direction, hit.t));
            // Duas faces: a normal de sombreamento aponta para o lado de onde o raio veio.
            let mut normal = triangle.normal;
            if dot(normal, direction) > 0.0 {
                normal = mul(normal, -1.0);
            }
            let outgoing = mul(direction, -1.0);

            if let Some(sun) = self.sun {
                let direct = self.direct_sun(point, normal, outgoing, triangle.material, &sun, rng);
                radiance = add(radiance, mul3(throughput, direct));
            }

            if bounce == self.bounces {
                break;
            }

            // Roleta russa a partir do 3º rebatimento.
            if bounce >= 2 {
                let survival = luminance(throughput).clamp(0.1, 1.0);
                if rng.next_f32() >= survival {
                    break;
                }
                throughput = mul(throughput, 1.0 / survival);
            }

            let diffuse = mul(triangle.material.albedo, 1.0 - triangle.material.metalness);
            throughput = mul3(throughput, diffuse);
            if luminance(throughput) <= 0.0 {
                break;
            }

            direction = cosine_hemisphere(normal, rng);
            origin = add(point, mul(normal, 1e-4 + length(point) * 1e-6));
        }

        radiance
    }

    fn direct_sun(&self, point: [f32; 3], normal: [f32; 3], outgoing: [f32; 3], material: Material, sun: &Sun, rng: &mut Pcg32) -> [f32; 3] {
        let sun_dir = sample_sun_direction(sun, rng);
        let cos_theta = dot(normal, sun_dir);
        if cos_theta <= 0.0 {
            return [0.0; 3];
        }

        let shadow_origin = add(point, mul(normal, 1e-4 + length(point) * 1e-6));
        if self.scene.occluded(shadow_origin, sun_dir) {
            return [0.0; 3];
        }

        // Convenção do raster: `sun_color · π` como radiância ⇒ difusa = albedo · sun_color · cosθ.
        // O cone só dá penumbra; a energia é a do sol direcional (sem fator 1/Ω), como na prévia.
        let radiance = mul(sun.color, PI);
        let diffuse = mul(material.albedo, 1.0 - material.metalness);
        let diffuse_term = mul3(diffuse, mul(sun.color, cos_theta));
        let specular_term = mul3(specular_direct(material, normal, outgoing, sun_dir), radiance);
        add(diffuse_term, specular_term)
    }
}

/// Máscara de sombra do sol para a régua do `shadows-rt` (F4.3): por pixel, a fração dos `samples`
/// raios do cone solar não ocluídos no primeiro hit (1 = sol, 0 = umbra). Pixel sem geometria ou
/// sem `n·l > 0` vale 1, como o `shadows-rt`. Linhas independentes e semente fixa por pixel.
// Usada pelo teste de IoU do `shadows-rt` (`tests/shadows_rt.rs`, que inclui este arquivo); o binário não a chama.
#[allow(dead_code)]
#[must_use]
pub fn sun_visibility_map(scene: &Scene, camera: &CameraRig, sun: &Sun, width: u32, height: u32, samples: u32, seed: u64) -> Vec<f32> {
    let mut out = vec![1.0_f32; width as usize * height as usize];
    for y in 0..height {
        for x in 0..width {
            let (origin, direction) = camera.ray(x as f32 + 0.5, y as f32 + 0.5);
            let Some(hit) = scene.intersect(origin, direction, f32::INFINITY) else {
                continue;
            };
            let triangle = &scene.triangles[hit.tri as usize];
            let point = add(origin, mul(direction, hit.t));
            let mut normal = triangle.normal;
            if dot(normal, direction) > 0.0 {
                normal = mul(normal, -1.0);
            }
            if dot(normal, sun.direction) <= 0.0 {
                continue;
            }
            let shadow_origin = add(point, mul(normal, 1e-4 + length(point) * 1e-6));
            let mut rng = Pcg32::new(sample_seed(seed as u32, x, y, 0));
            let mut lit = 0_u32;
            for _ in 0..samples {
                let sun_dir = sample_sun_direction(sun, &mut rng);
                if !scene.occluded(shadow_origin, sun_dir) {
                    lit += 1;
                }
            }
            out[y as usize * width as usize + x as usize] = lit as f32 / samples.max(1) as f32;
        }
    }
    out
}

/// Renderiza a cena em linhas independentes. `threads` só muda a divisão de trabalho:
/// o resultado é bit a bit o mesmo para 1 ou N threads.
pub fn render(scene: &Scene, camera: &CameraRig, sky: Sky, sun: Option<Sun>, config: &RenderConfig) -> Result<RenderResult, String> {
    if config.width == 0 || config.height == 0 {
        return Err("resolução zero".to_owned());
    }
    if config.spp == 0 {
        return Err("spp zero".to_owned());
    }

    let height = config.height as usize;
    let width = config.width as usize;
    let threads = config.threads.max(1);
    let chunk_size = height.div_ceil(threads).max(1);

    let mut rows: Vec<Vec<[f32; 3]>> = (0..height).map(|_| vec![[0.0; 3]; width]).collect();

    std::thread::scope(|scope| {
        for (chunk_index, chunk) in rows.chunks_mut(chunk_size).enumerate() {
            let y_start = chunk_index * chunk_size;
            let camera = *camera;
            let config = *config;
            let tracer = PathTracer::new(scene, sky, sun, config.bounces);
            scope.spawn(move || {
                for (local_y, row) in chunk.iter_mut().enumerate() {
                    let y = (y_start + local_y) as u32;
                    for (x, pixel) in row.iter_mut().enumerate() {
                        let x = x as u32;
                        let mut sum = [0.0f32; 3];
                        for sample in 0..config.spp {
                            let mut rng = Pcg32::new(sample_seed(config.seed, x, y, sample));
                            let (jitter_x, jitter_y) = stratified_jitter(sample, config.spp, &mut rng);
                            let (origin, direction) = camera.ray(x as f32 + jitter_x, y as f32 + jitter_y);
                            let value = tracer.trace(origin, direction, &mut rng);
                            sum = add(sum, value);
                        }
                        *pixel = mul(sum, 1.0 / config.spp as f32);
                    }
                }
            });
        }
    });

    // A escrita nas linhas é exclusiva por thread, mas a leitura final é sequencial.
    let mut pixels = Vec::with_capacity(width * height);
    let mut max_luminance = 0.0f32;
    let mut sum_luminance = 0.0f64;
    for row in &rows {
        for &pixel in row {
            let lum = luminance(pixel);
            max_luminance = max_luminance.max(lum);
            sum_luminance += f64::from(lum);
            pixels.push(pixel);
        }
    }
    let mean_luminance = if pixels.is_empty() {
        0.0
    } else {
        (sum_luminance / pixels.len() as f64) as f32
    };

    Ok(RenderResult {
        width: config.width,
        height: config.height,
        pixels,
        max_luminance,
        mean_luminance,
    })
}

/// Jitter do pixel. Com `spp` quadrado perfeito, cada amostra cai numa célula de uma grade
/// `√spp × √spp` (estratificação completa). Para outros `spp`, a grade não cobre o pixel
/// (a última linha ficaria pela metade e o pixel teria viés): usa jitter aleatório puro,
/// que é não-viesado.
fn stratified_jitter(sample: u32, spp: u32, rng: &mut Pcg32) -> (f32, f32) {
    let side = (spp as f32).sqrt().round().max(1.0) as u32;
    if side * side != spp {
        return (rng.next_f32(), rng.next_f32());
    }
    let stratum_x = sample % side;
    let stratum_y = sample / side;
    let inv = 1.0 / side as f32;
    ((stratum_x as f32 + rng.next_f32()) * inv, (stratum_y as f32 + rng.next_f32()) * inv)
}

fn sample_sun_direction(sun: &Sun, rng: &mut Pcg32) -> [f32; 3] {
    if sun.half_angle <= 0.0 {
        return sun.direction;
    }
    // Uniforme no ângulo sólido do cone.
    let cos_max = sun.half_angle.cos();
    let z = 1.0 - rng.next_f32() * (1.0 - cos_max);
    let radius = (1.0 - z * z).max(0.0).sqrt();
    let phi = 2.0 * PI * rng.next_f32();
    let (tangent, bitangent) = orthonormal_basis(sun.direction);
    normalize(add(
        add(mul(tangent, radius * phi.cos()), mul(bitangent, radius * phi.sin())),
        mul(sun.direction, z),
    ))
    .unwrap_or(sun.direction)
}

fn cosine_hemisphere(normal: [f32; 3], rng: &mut Pcg32) -> [f32; 3] {
    let u1 = rng.next_f32();
    let u2 = rng.next_f32();
    let radius = u1.sqrt();
    let phi = 2.0 * PI * u2;
    let (tangent, bitangent) = orthonormal_basis(normal);
    normalize(add(
        add(mul(tangent, radius * phi.cos()), mul(bitangent, radius * phi.sin())),
        mul(normal, (1.0 - u1).max(0.0).sqrt()),
    ))
    .unwrap_or(normal)
}

fn orthonormal_basis(normal: [f32; 3]) -> ([f32; 3], [f32; 3]) {
    let helper = if normal[0].abs() > 0.9 { [0.0, 1.0, 0.0] } else { [1.0, 0.0, 0.0] };
    let tangent = normalize(cross(helper, normal)).unwrap_or([1.0, 0.0, 0.0]);
    let bitangent = cross(normal, tangent);
    (tangent, bitangent)
}

// ---------------------------------------------------------------------------
// F2.3: GGX + Smith height-correlated + Schlick.
// ---------------------------------------------------------------------------

fn specular_direct(material: Material, normal: [f32; 3], outgoing: [f32; 3], light: [f32; 3]) -> [f32; 3] {
    let cos_l = dot(normal, light);
    let cos_v = dot(normal, outgoing);
    if cos_l <= 0.0 || cos_v <= 0.0 {
        return [0.0; 3];
    }
    let half = normalize(add(light, outgoing)).unwrap_or(normal);
    let cos_h = dot(normal, half).clamp(0.0, 1.0);
    let v_dot_h = dot(outgoing, half).clamp(0.0, 1.0);

    let alpha = (material.roughness * material.roughness).max(2e-4);
    let distribution = d_ggx(cos_h, alpha);
    let visibility = v_smith_ggx_correlated(cos_v, cos_l, alpha);
    let f0 = [
        0.04 * (1.0 - material.metalness) + material.albedo[0] * material.metalness,
        0.04 * (1.0 - material.metalness) + material.albedo[1] * material.metalness,
        0.04 * (1.0 - material.metalness) + material.albedo[2] * material.metalness,
    ];
    let fresnel = f_schlick(f0, v_dot_h);
    mul(fresnel, distribution * visibility * cos_l)
}

/// `D_GGX` normalizado (Filament), sem o fator 1/π extra.
pub fn d_ggx(cos_h: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let denominator = cos_h * cos_h * (a2 - 1.0) + 1.0;
    a2 / (PI * denominator * denominator)
}

/// `V_SmithGGXCorrelated` (já inclui o 1/4).
pub fn v_smith_ggx_correlated(cos_v: f32, cos_l: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let lambda_v = cos_l * (cos_v * cos_v * (1.0 - a2) + a2).sqrt();
    let lambda_l = cos_v * (cos_l * cos_l * (1.0 - a2) + a2).sqrt();
    0.5 / (lambda_v + lambda_l)
}

/// `F_Schlick`.
pub fn f_schlick(f0: [f32; 3], v_dot_h: f32) -> [f32; 3] {
    let factor = (1.0 - v_dot_h).max(0.0).powi(5);
    [f0[0] + (1.0 - f0[0]) * factor, f0[1] + (1.0 - f0[1]) * factor, f0[2] + (1.0 - f0[2]) * factor]
}

fn length(v: [f32; 3]) -> f32 {
    dot(v, v).sqrt()
}

// ---------------------------------------------------------------------------
// Cenas sintéticas dos testes.
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cena::{Material, Scene, Triangle};
    use render_core::camera::{Camera, Projection};

    fn plane(material: Material, half: f32, z: f32) -> Scene {
        let triangles = vec![
            Triangle::new([-half, -half, z], [half, -half, z], [half, half, z], material).expect("tri 1"),
            Triangle::new([-half, -half, z], [half, half, z], [-half, half, z], material).expect("tri 2"),
        ];
        Scene::from_triangles(triangles).expect("cena do plano")
    }

    fn box_mesh(center: [f32; 3], half: f32, material: Material, out: &mut Vec<Triangle>) {
        let [cx, cy, cz] = center;
        let x0 = cx - half;
        let x1 = cx + half;
        let y0 = cy - half;
        let y1 = cy + half;
        let z0 = cz - half;
        let z1 = cz + half;
        let mut quad = |p0: [f32; 3], p1: [f32; 3], p2: [f32; 3], p3: [f32; 3]| {
            if let Some(triangle) = Triangle::new(p0, p1, p2, material) {
                out.push(triangle);
            }
            if let Some(triangle) = Triangle::new(p0, p2, p3, material) {
                out.push(triangle);
            }
        };
        // +X, -X, +Y, -Y, +Z, -Z (CCW vista de fora).
        quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
        quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
        quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
        quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
        quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
        quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
    }

    fn camera_at(position: [f32; 3], target: [f32; 3], fov_y: f32) -> Camera {
        let mut camera = Camera::look_at(
            render_core::Vec3::new(position[0], position[1], position[2]),
            render_core::Vec3::new(target[0], target[1], target[2]),
            render_core::Vec3::new(0.0, 1.0, 0.0),
        );
        camera.projection = Projection::Perspective;
        camera.fov_y = fov_y;
        camera.near = 0.1;
        camera.far = 100.0;
        camera
    }

    fn render_one(scene: &Scene, camera: &Camera, sky: Sky, sun: Option<Sun>, spp: u32, bounces: u32) -> RenderResult {
        let rig = CameraRig::from_camera(camera, 1, 1).expect("rig");
        let config = RenderConfig {
            width: 1,
            height: 1,
            spp,
            bounces,
            seed: 42,
            threads: 1,
        };
        render(scene, &rig, sky, sun, &config).expect("render")
    }

    fn magnitude(color: [f32; 3]) -> f32 {
        (color[0] + color[1] + color[2]) / 3.0
    }

    /// Espelho das fórmulas de F2.3 (não chama o código testado).
    fn expected_specular(material: Material, normal: [f32; 3], outgoing: [f32; 3], light: [f32; 3]) -> [f32; 3] {
        let cos_l = dot(normal, light);
        let cos_v = dot(normal, outgoing);
        let half = normalize(add(light, outgoing)).expect("half");
        let cos_h = dot(normal, half).clamp(0.0, 1.0);
        let v_dot_h = dot(outgoing, half).clamp(0.0, 1.0);
        let alpha = material.roughness * material.roughness;
        let a2 = alpha * alpha;
        let d = a2 / (PI * (cos_h * cos_h * (a2 - 1.0) + 1.0).powi(2));
        let v = 0.5 / (cos_l * (cos_v * cos_v * (1.0 - a2) + a2).sqrt() + cos_v * (cos_l * cos_l * (1.0 - a2) + a2).sqrt());
        let factor = (1.0 - v_dot_h).powi(5);
        let f0 = 0.04 * (1.0 - material.metalness) + material.albedo[0] * material.metalness;
        let fresnel = f0 + (1.0 - f0) * factor;
        let scale = d * v * fresnel * cos_l;
        [scale, scale, scale]
    }

    #[test]
    fn sol_em_plano_bate_com_a_formula_do_raster() {
        let material = Material::new([0.5, 0.5, 0.5], 1.0, 0.0);
        let scene = plane(material, 5.0, 0.0);
        let sun = Sun::new([0.5, 0.0, 0.866_025_4], [1.0, 1.0, 1.0], 0.0);
        let camera = camera_at([0.0, 0.0, 5.0], [0.0, 0.0, 0.0], 0.001);
        let result = render_one(&scene, &camera, Sky::uniform(0.0), Some(sun), 64, 0);

        let cos_sun = 0.866_025_4;
        let diffuse = 0.5 * cos_sun;
        let specular = expected_specular(material, [0.0, 0.0, 1.0], [0.0, 0.0, 1.0], sun.direction)[0] * PI;
        let expected = diffuse + specular;
        let got = magnitude(result.pixels[0]);
        assert!((got - expected).abs() <= expected * 0.01, "esperado {expected}, obtido {got}");
    }

    /// Esfera de raio 1 com faces planas (malha UV 24×48). Convexa: sem interreflexão.
    fn faceted_sphere(material: Material) -> Scene {
        let mut triangles = Vec::new();
        let rings = 24u32;
        let segments = 48u32;
        for ring in 0..rings {
            let theta0 = PI * ring as f32 / rings as f32;
            let theta1 = PI * (ring + 1) as f32 / rings as f32;
            for segment in 0..segments {
                let phi0 = 2.0 * PI * segment as f32 / segments as f32;
                let phi1 = 2.0 * PI * (segment + 1) as f32 / segments as f32;
                let point = |theta: f32, phi: f32| [theta.sin() * phi.cos(), theta.sin() * phi.sin(), theta.cos()];
                let p00 = point(theta0, phi0);
                let p01 = point(theta0, phi1);
                let p10 = point(theta1, phi0);
                let p11 = point(theta1, phi1);
                if let Some(triangle) = Triangle::new(p00, p01, p11, material) {
                    triangles.push(triangle);
                }
                if let Some(triangle) = Triangle::new(p00, p11, p10, material) {
                    triangles.push(triangle);
                }
            }
        }
        Scene::from_triangles(triangles).expect("esfera")
    }

    #[test]
    fn fornalha_esfera_converge_para_albedo() {
        let material = Material::new([0.5, 0.5, 0.5], 0.8, 0.0);
        let scene = faceted_sphere(material);
        let camera = camera_at([0.0, 0.0, 4.0], [0.0, 0.0, 0.0], 0.3);
        let result = render_one(&scene, &camera, Sky::uniform(1.0), None, 256, 4);
        let got = result.pixels[0][0];
        assert!((got - 0.5).abs() <= 0.5 * 0.03, "fornalha: {got}");
    }

    #[test]
    fn sombra_do_sol_zera_a_direta() {
        let material = Material::new([0.5, 0.5, 0.5], 1.0, 0.0);
        let mut triangles = vec![
            Triangle::new([-5.0, -5.0, 0.0], [5.0, -5.0, 0.0], [5.0, 5.0, 0.0], material).expect("plano 1"),
            Triangle::new([-5.0, -5.0, 0.0], [5.0, 5.0, 0.0], [-5.0, 5.0, 0.0], material).expect("plano 2"),
        ];
        box_mesh([0.0, 0.0, 1.0], 1.0, material, &mut triangles);
        let scene = Scene::from_triangles(triangles).expect("plano + caixa");
        let sun = Sun::new([0.707_106_77, 0.0, 0.707_106_77], [1.0, 1.0, 1.0], 0.0);

        let shadow_camera = camera_at([-2.0, 0.0, 5.0], [-2.0, 0.0, 0.0], 0.001);
        let lit_camera = camera_at([2.0, 0.0, 5.0], [2.0, 0.0, 0.0], 0.001);

        let shadow = render_one(&scene, &shadow_camera, Sky::uniform(0.0), Some(sun), 64, 0);
        let lit = render_one(&scene, &lit_camera, Sky::uniform(0.0), Some(sun), 64, 0);
        assert!(magnitude(shadow.pixels[0]) <= 1e-6, "sombra com sol: {:?}", shadow.pixels[0]);

        let cos_sun = 0.707_106_77;
        let expected_diffuse = 0.5 * cos_sun;
        let specular = expected_specular(material, [0.0, 0.0, 1.0], [0.0, 0.0, 1.0], sun.direction)[0] * PI;
        let expected = expected_diffuse + specular;
        let got = magnitude(lit.pixels[0]);
        assert!((got - expected).abs() <= expected * 0.02, "sol: esperado {expected}, obtido {got}");

        // Com céu, a sombra só pode vir do céu: desligar o sol não muda o pixel.
        let with_sky = render_one(&scene, &shadow_camera, Sky::uniform(0.1), Some(sun), 64, 1);
        let without_sun = render_one(&scene, &shadow_camera, Sky::uniform(0.1), None, 64, 1);
        assert!((magnitude(with_sky.pixels[0]) - magnitude(without_sun.pixels[0])).abs() <= 1e-6);
        assert!(magnitude(with_sky.pixels[0]) > 0.0, "a sombra deve receber céu");
    }

    #[test]
    fn quina_vermelha_tinge_a_parede_branca() {
        let white = Material::new([0.8, 0.8, 0.8], 1.0, 0.0);
        let red = Material::new([0.8, 0.1, 0.1], 1.0, 0.0);
        let scene = Scene::from_triangles(vec![
            // Parede branca em y = 0, normal +Y, x ∈ [0,5], z ∈ [0,2].
            Triangle::new([0.0, 0.0, 0.0], [5.0, 0.0, 0.0], [5.0, 0.0, 2.0], white).expect("branca 1"),
            Triangle::new([0.0, 0.0, 0.0], [5.0, 0.0, 2.0], [0.0, 0.0, 2.0], white).expect("branca 2"),
            // Parede vermelha em x = 0, normal +X, y ∈ [0,5], z ∈ [0,2].
            Triangle::new([0.0, 0.0, 0.0], [0.0, 5.0, 0.0], [0.0, 5.0, 2.0], red).expect("vermelha 1"),
            Triangle::new([0.0, 0.0, 0.0], [0.0, 5.0, 2.0], [0.0, 0.0, 2.0], red).expect("vermelha 2"),
        ])
        .expect("quina");

        let tracer = PathTracer::new(&scene, Sky::uniform(1.0), None, 4);
        let sample_rays = |origin: [f32; 3]| {
            let mut sum = [0.0f32; 3];
            for sample in 0..512 {
                let mut rng = Pcg32::new(sample_seed(42, 0, 0, sample));
                sum = add(sum, tracer.trace(origin, [0.0, -1.0, 0.0], &mut rng));
            }
            mul(sum, 1.0 / 512.0)
        };

        let near = sample_rays([0.3, 2.0, 1.0]);
        let far = sample_rays([3.0, 2.0, 1.0]);
        let near_ratio = near[0] / near[1];
        let far_ratio = far[0] / far[1];
        assert!(near_ratio > far_ratio + 0.03, "razão perto {near_ratio} vs longe {far_ratio}");
    }

    #[test]
    fn threads_e_sementes_deterministicas() {
        let material = Material::new([0.6, 0.5, 0.4], 0.6, 0.0);
        let mut triangles = vec![
            Triangle::new([-5.0, -5.0, 0.0], [5.0, -5.0, 0.0], [5.0, 5.0, 0.0], material).expect("plano 1"),
            Triangle::new([-5.0, -5.0, 0.0], [5.0, 5.0, 0.0], [-5.0, 5.0, 0.0], material).expect("plano 2"),
        ];
        box_mesh([0.0, 0.0, 1.0], 1.0, material, &mut triangles);
        let scene = Scene::from_triangles(triangles).expect("cena");
        let camera = Camera::look_at(
            render_core::Vec3::new(-6.0, -6.0, 5.0),
            render_core::Vec3::new(0.0, 0.0, 1.0),
            render_core::Vec3::new(0.0, 0.0, 1.0),
        );
        let rig = CameraRig::from_camera(&camera, 16, 12).expect("rig");
        let sky = Sky::new([0.2, 0.4, 0.8], [0.7, 0.8, 0.9]);
        let sun = Sun::new([0.3, 0.2, 0.9], [2.5, 2.4, 2.2], SUN_ANGULAR_RADIUS);

        let base = RenderConfig {
            width: 16,
            height: 12,
            spp: 4,
            bounces: 2,
            seed: 42,
            threads: 1,
        };
        let single = render(&scene, &rig, sky, Some(sun), &base).expect("1 thread");
        let multi = render(&scene, &rig, sky, Some(sun), &RenderConfig { threads: 4, ..base }).expect("4 threads");
        assert_eq!(single.pixels, multi.pixels, "threads mudaram o buffer");
        assert_eq!(single.max_luminance.to_bits(), multi.max_luminance.to_bits());

        let other = render(&scene, &rig, sky, Some(sun), &RenderConfig { seed: 43, ..base }).expect("outra semente");
        assert_ne!(single.pixels, other.pixels, "sementes diferentes deram o mesmo buffer");
    }

    #[test]
    fn ceu_uniforme_nao_tem_gradiente() {
        let sky = Sky::uniform(0.7);
        assert_eq!(sky.radiance([0.0, 0.0, 1.0]), [0.7, 0.7, 0.7]);
        assert_eq!(sky.radiance([0.0, 0.0, -1.0]), [0.7, 0.7, 0.7]);
    }

    fn render_one_seeded(scene: &Scene, camera: &Camera, sky: Sky, sun: Option<Sun>, spp: u32, bounces: u32, seed: u32) -> RenderResult {
        let rig = CameraRig::from_camera(camera, 1, 1).expect("rig");
        let config = RenderConfig {
            width: 1,
            height: 1,
            spp,
            bounces,
            seed,
            threads: 1,
        };
        render(scene, &rig, sky, sun, &config).expect("render")
    }

    fn stddev(values: &[f32]) -> f32 {
        let n = values.len() as f32;
        let mean = values.iter().sum::<f32>() / n;
        (values.iter().map(|v| (v - mean) * (v - mean)).sum::<f32>() / n).sqrt()
    }

    /// Plano 10×10 m, albedo 0,5, céu uniforme L = 1, sem sol: plano não se vê, então L = ρ·L = 0,5.
    #[test]
    fn plano_so_sob_ceu_uniforme_da_rho_vezes_l() {
        let material = Material::new([0.5, 0.5, 0.5], 1.0, 0.0);
        let scene = plane(material, 5.0, 0.0);
        let camera = camera_at([0.0, 0.0, 5.0], [0.0, 0.0, 0.0], 0.001);
        let result = render_one(&scene, &camera, Sky::uniform(1.0), None, 256, 4);
        let got = magnitude(result.pixels[0]);
        assert!((got - 0.5).abs() <= 0.5 * 0.01, "piso sob céu: esperado 0,5, obtido {got}");
    }

    /// Sol a 90°: difusa = 0,5·1·cos0 = 0,5; especular GGX com α = 1 e F0 = 0,04 soma 0,01
    /// (valor de referência em Python independente, `ref.py`): total 0,51.
    #[test]
    fn sol_a_pino_da_rho_cos_mais_especular() {
        let material = Material::new([0.5, 0.5, 0.5], 1.0, 0.0);
        let scene = plane(material, 5.0, 0.0);
        let sun = Sun::new([0.0, 0.0, 1.0], [1.0, 1.0, 1.0], SUN_ANGULAR_RADIUS);
        let camera = camera_at([0.0, 0.0, 5.0], [0.0, 0.0, 0.0], 0.001);
        let result = render_one(&scene, &camera, Sky::uniform(0.0), Some(sun), 256, 0);
        let got = magnitude(result.pixels[0]);
        assert!((got - 0.51).abs() <= 0.51 * 0.01, "sol a pino: esperado 0,51, obtido {got}");
    }

    /// Caixa 4×4×4 m sobre o piso, sol a 45°. Sem céu e sem rebatimento, a umbra é exatamente zero.
    /// O lado iluminado vale ρ·cos45° + especular(45°) = 0,353553 + 0,008285 = 0,361838 (Python).
    /// Com céu uniforme L = 1 e 1 rebatimento, a umbra recebe ρ·V, V = 0,809858 (visibilidade
    /// cos-ponderada do céu, integral em grade 1000×1000 com ray-box, Python).
    #[test]
    fn caixa_4m_umbra_zero_sem_ceu_e_visibilidade_do_ceu_com_referencia_python() {
        let material = Material::new([0.5, 0.5, 0.5], 1.0, 0.0);
        let mut triangles = vec![
            Triangle::new([-5.0, -5.0, 0.0], [5.0, -5.0, 0.0], [5.0, 5.0, 0.0], material).expect("plano 1"),
            Triangle::new([-5.0, -5.0, 0.0], [5.0, 5.0, 0.0], [-5.0, 5.0, 0.0], material).expect("plano 2"),
        ];
        box_mesh([0.0, 0.0, 2.0], 2.0, material, &mut triangles);
        let scene = Scene::from_triangles(triangles).expect("plano + caixa 4 m");
        let sun = Sun::new([std::f32::consts::FRAC_1_SQRT_2, 0.0, std::f32::consts::FRAC_1_SQRT_2], [1.0, 1.0, 1.0], 0.0);

        let umbra = camera_at([-4.0, 0.0, 10.0], [-4.0, 0.0, 0.0], 0.001);
        let lit = camera_at([4.0, 0.0, 10.0], [4.0, 0.0, 0.0], 0.001);

        let umbra_sun_only = render_one(&scene, &umbra, Sky::uniform(0.0), Some(sun), 64, 0);
        assert!(magnitude(umbra_sun_only.pixels[0]) <= 1e-6, "umbra com sol: {:?}", umbra_sun_only.pixels[0]);

        let lit_px = render_one(&scene, &lit, Sky::uniform(0.0), Some(sun), 64, 0);
        let got_lit = magnitude(lit_px.pixels[0]);
        assert!(
            (got_lit - 0.361_838).abs() <= 0.361_838 * 0.01,
            "lado iluminado: esperado 0,361838, obtido {got_lit}"
        );

        let umbra_sky = render_one(&scene, &umbra, Sky::uniform(1.0), None, 4096, 1);
        let got_sky = magnitude(umbra_sky.pixels[0]);
        assert!(
            (got_sky - 0.404_929).abs() <= 0.404_929 * 0.03,
            "umbra sob céu: esperado 0,404929, obtido {got_sky}"
        );
    }

    /// Esfera albedo 1,0 sob céu L = 1: convexa, então o topo vale exatamente 1,0.
    #[test]
    fn fornalha_albedo_um_converge_para_um() {
        let material = Material::new([1.0, 1.0, 1.0], 0.8, 0.0);
        let scene = faceted_sphere(material);
        let camera = camera_at([0.0, 0.0, 4.0], [0.0, 0.0, 0.0], 0.3);
        let result = render_one(&scene, &camera, Sky::uniform(1.0), None, 256, 4);
        let got = result.pixels[0][0];
        assert!((got - 1.0).abs() <= 0.02, "fornalha albedo 1: esperado 1,0, obtido {got}");
    }

    /// Piso sob céu com gradiente: a variância vem só da amostragem do cosseno. Dobrar spp
    /// deve dividir o desvio-padrão entre sementes por √2 (aceito ±15 %).
    #[test]
    fn dobrar_spp_reduz_desvio_por_raiz_de_dois() {
        let material = Material::new([0.5, 0.5, 0.5], 1.0, 0.0);
        let scene = plane(material, 5.0, 0.0);
        let sky = Sky::new([1.0, 1.0, 1.0], [0.0, 0.0, 0.0]);
        let camera = camera_at([0.0, 0.0, 5.0], [0.0, 0.0, 0.0], 0.001);
        let std_for = |spp: u32| {
            let values: Vec<f32> = (0..256u32)
                .map(|seed| magnitude(render_one_seeded(&scene, &camera, sky, None, spp, 1, seed).pixels[0]))
                .collect();
            stddev(&values)
        };
        let ratio = std_for(32) / std_for(16);
        let expected = std::f32::consts::FRAC_1_SQRT_2;
        assert!((ratio - expected).abs() <= expected * 0.15, "razão do desvio: {ratio}");
    }

    /// Com `spp` não quadrado, o jitter cobre o pixel inteiro (média de y ≈ 0,5, não ≈ 0,375).
    #[test]
    fn jitter_cobre_o_pixel_para_spp_nao_quadrado() {
        let spp = 10;
        let mut sum_y = 0.0f64;
        let mut count = 0u32;
        for seed in 0..2000u32 {
            for sample in 0..spp {
                let mut rng = Pcg32::new(sample_seed(seed, 0, 0, sample));
                let (_, jitter_y) = stratified_jitter(sample, spp, &mut rng);
                assert!((0.0..1.0).contains(&jitter_y));
                sum_y += f64::from(jitter_y);
                count += 1;
            }
        }
        let mean = sum_y / f64::from(count);
        assert!((mean - 0.5).abs() <= 0.02, "média de y do jitter: {mean}");
    }

    #[test]
    fn pcg32_repete_a_mesma_sequencia() {
        let mut a = Pcg32::new(sample_seed(42, 1, 2, 3));
        let mut b = Pcg32::new(sample_seed(42, 1, 2, 3));
        for _ in 0..32 {
            assert_eq!(a.next_u32(), b.next_u32());
        }
        let mut c = Pcg32::new(sample_seed(42, 1, 2, 4));
        assert_ne!(a.next_u32(), c.next_u32());
    }
}
