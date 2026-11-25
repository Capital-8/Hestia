// E6b/W18d — passe de céu físico: reconstrução da direção de visão, tabelas de espalhamento
// simples **sem fase** (Rayleigh e Mie separados), múltiplo espalhamento e disco solar analítico.
// A direção do sol vem de `SkyParams` (uniform), nunca do frame graph.
//
// A fase é aplicada **por pixel** com o ν exato (`SPEC-ATMOSFERA-V2 §2.4`/§8.3): as tabelas
// guardam só a radiância integrada, porque o lobo frontal de Mie (g = 0,8) não é representável na
// grade de ν e a interpolação do valor com fase superestimava o céu perto do sol (ficha W18d).
//
// As tabelas são 2D em camadas (x = μ_s, y = μ com warp concentrado no horizonte, camada = ν) em
// Rgba16Float, filtráveis: o hardware faz bilinear em (μ_s, μ) e o shader mistura as duas camadas
// de ν. Abaixo do horizonte a tabela devolve a radiância espalhada até o solo, como a referência em
// CPU (sem refletância do chão). O disco solar usa a transmitância da LUT:
// `L_disco = E_c · T_sun / Ω`, `Ω = π · raio²`, raio de 0,2665° (ficha E6a).

struct SkyFrame {
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    screen: vec4<f32>,
    geometry: vec4<f32>,
};

@group(0) @binding(0) var<uniform> sky: SkyFrame;
@group(1) @binding(0) var rayleigh_lut: texture_2d_array<f32>;
@group(1) @binding(1) var mie_lut: texture_2d_array<f32>;
@group(1) @binding(2) var sky_multi_lut: texture_2d_array<f32>;
@group(1) @binding(3) var transmittance_tex: texture_2d<f32>;
@group(1) @binding(4) var lut_sampler: sampler;

struct VsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_fullscreen(@builtin(vertex_index) index: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

/// Direção de mundo do pixel (mesma convenção Z-up e reverse-Z de `screen.wgsl`).
fn sky_direction(pixel: vec2<f32>) -> vec3<f32> {
    let uv = pixel * sky.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let far_clip = vec4<f32>(ndc, 0.0, 1.0);
    let world = sky.inv_view_proj * far_clip;
    return normalize(world.xyz / world.w - sky.camera_pos.xyz);
}

/// Amostra uma tabela (μ_s, μ, ν): bilinear em (μ_s, μ) pelo hardware + mistura manual em ν.
fn sample_lut(lut: texture_2d_array<f32>, mu_s: f32, mu: f32, nu: f32) -> vec3<f32> {
    let fx = clamp((mu_s - MU_S_MIN) / (1.0 - MU_S_MIN), 0.0, 1.0) * f32(SCATTER_MU_S - 1u);
    let fy = scatter_mu_frac(mu);
    let fz = (clamp(nu, -1.0, 1.0) * 0.5 + 0.5) * f32(SCATTER_NU - 1u);
    let z0 = lower_index(fz, SCATTER_NU);
    let tz = fz - f32(z0);
    let uv = vec2<f32>((fx + 0.5) / f32(SCATTER_MU_S), (fy + 0.5) / f32(SCATTER_MU));
    let a = textureSampleLevel(lut, lut_sampler, uv, i32(z0), 0.0).xyz;
    let b = textureSampleLevel(lut, lut_sampler, uv, i32(z0 + 1u), 0.0).xyz;
    return mix(a, b, tz);
}

/// Radiância do céu (cd/m²): single sem fase × fase exata + múltiplo espalhamento.
/// As LUTs guardam `L/HDR_SCALE` (Rgba16Float); a escala é desfeita aqui, uma vez.
fn sky_radiance(mu_s: f32, mu: f32, nu: f32) -> vec3<f32> {
    let rayleigh = sample_lut(rayleigh_lut, mu_s, mu, nu);
    let mie = sample_lut(mie_lut, mu_s, mu, nu);
    let multi = sample_lut(sky_multi_lut, mu_s, mu, nu);
    return (rayleigh * phase_rayleigh(nu) + mie * phase_mie(nu) + multi) * LUT_HDR_SCALE;
}

/// Transmitância da LUT na altitude dos olhos (mesma consulta de `transmittance_uv`).
fn sun_transmittance(mu_s: f32) -> vec3<f32> {
    let r = R_BOTTOM_KM + EYE_ALTITUDE_KM;
    let uv = transmittance_uv(r, mu_s);
    return textureSampleLevel(transmittance_tex, lut_sampler, uv, 0.0).rgb;
}

/// Disco solar: `E_c · T_sun / Ω` dentro do raio angular, borda suavizada em ~0,02°.
fn sun_disk(dir: vec3<f32>) -> vec3<f32> {
    let sun = normalize(sky.sun_dir.xyz);
    let cos_angle = dot(dir, sun);
    let radius = sky.geometry.x;
    let cos_radius = cos(radius);
    let edge = smoothstep(cos_radius - 2e-6, cos_radius, cos_angle);
    if (edge <= 0.0) {
        return vec3<f32>(0.0);
    }
    let omega = PI * radius * radius;
    let t = sun_transmittance(clamp(sun.z, -1.0, 1.0));
    return sun_illuminance() * t / omega * edge;
}

@fragment
fn fs_sky(in: VsOut) -> @location(0) vec4<f32> {
    let dir = sky_direction(in.position.xy);
    let sun = normalize(sky.sun_dir.xyz);
    let radiance = sky_radiance(clamp(sun.z, -1.0, 1.0), dir.z, dot(dir, sun)) + sun_disk(dir);
    return vec4<f32>(radiance, 1.0);
}

// W21 — captura octaédrica para o IBL: mesma radiância do `fs_sky` sem o disco solar (o sol direto
// continua no `fs_direct`, sem dupla contagem) e já na escala do raster (`sky.geometry.w`, que o
// `fs_sky` ignora). O alvo é `Rgba16Float` 128²; o teto do formato evita `inf` perto do sol.
fn sign_not_zero(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

fn oct_decode(e: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) {
        let folded = (vec2<f32>(1.0) - abs(n.yx)) * sign_not_zero(n.xy);
        n = vec3<f32>(folded, n.z);
    }
    return normalize(n);
}

@fragment
fn fs_sky_octa(in: VsOut) -> @location(0) vec4<f32> {
    let uv = in.position.xy * sky.screen.zw;
    let dir = oct_decode(uv * 2.0 - 1.0);
    let sun = normalize(sky.sun_dir.xyz);
    let radiance = sky_radiance(clamp(sun.z, -1.0, 1.0), dir.z, dot(dir, sun)) * sky.geometry.w;
    return vec4<f32>(min(radiance, vec3<f32>(65504.0)), 1.0);
}
