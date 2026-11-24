// E6b — passe de céu físico: reconstrução da direção de visão, LUT de céu combinada (espalhamento
// simples + múltiplo) e disco solar analítico. A direção do sol vem de `SkyParams` (uniform), nunca
// do frame graph; o módulo é independente e o coordenador liga depois.
//
// A LUT `sky_view` é 2D em camadas (x = μ_s, y = μ, camada = ν) em Rgba32Float: a interpolação é
// manual (`textureLoad`, 8 taps) porque `Rgba32Float` não é filtrável sem a feature
// `FLOAT32_FILTERABLE`. Abaixo do horizonte a LUT devolve a radiância espalhada até o solo, como a
// referência em CPU (sem refletância do chão). O disco solar usa a transmitância da LUT:
// `L_disco = E_c · T_sun / Ω`, `Ω = π · raio²`, raio de 0,2665° (ficha E6a).

struct SkyFrame {
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    screen: vec4<f32>,
    geometry: vec4<f32>,
};

@group(0) @binding(0) var<uniform> sky: SkyFrame;
@group(1) @binding(0) var sky_view: texture_2d_array<f32>;
@group(1) @binding(1) var transmittance_tex: texture_2d<f32>;
@group(1) @binding(2) var transmittance_sampler: sampler;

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

/// Amostra trilinear da LUT de céu combinada nos nós `(μ_s, μ, ν)`.
fn lookup_sky(mu_s: f32, mu: f32, nu: f32) -> vec3<f32> {
    let fx = clamp((mu_s - MU_S_MIN) / (1.0 - MU_S_MIN), 0.0, 1.0) * f32(SCATTER_MU_S - 1u);
    let fy = (clamp(mu, -1.0, 1.0) * 0.5 + 0.5) * f32(SCATTER_MU - 1u);
    let fz = (clamp(nu, -1.0, 1.0) * 0.5 + 0.5) * f32(SCATTER_NU - 1u);
    let x0 = lower_index(fx, SCATTER_MU_S);
    let y0 = lower_index(fy, SCATTER_MU);
    let z0 = lower_index(fz, SCATTER_NU);
    let tx = fx - f32(x0);
    let ty = fy - f32(y0);
    let tz = fz - f32(z0);
    var out_color = vec3<f32>(0.0);
    for (var a = 0u; a < 2u; a++) {
        let ix = select(x0, x0 + 1u, a == 1u);
        let wx = select(1.0 - tx, tx, a == 1u);
        for (var b = 0u; b < 2u; b++) {
            let iy = select(y0, y0 + 1u, b == 1u);
            let wy = select(1.0 - ty, ty, b == 1u);
            for (var c = 0u; c < 2u; c++) {
                let iz = select(z0, z0 + 1u, c == 1u);
                let wz = select(1.0 - tz, tz, c == 1u);
                let value = textureLoad(sky_view, vec2<i32>(i32(ix), i32(iy)), i32(iz), 0).xyz;
                out_color += wx * wy * wz * value;
            }
        }
    }
    return out_color;
}

/// Transmitância da LUT na altitude dos olhos (mesma consulta de `transmittance_uv`).
fn sun_transmittance(mu_s: f32) -> vec3<f32> {
    let r = R_BOTTOM_KM + EYE_ALTITUDE_KM;
    let uv = transmittance_uv(r, mu_s);
    return textureSampleLevel(transmittance_tex, transmittance_sampler, uv, 0.0).rgb;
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
    let radiance = lookup_sky(clamp(sun.z, -1.0, 1.0), dir.z, dot(dir, sun)) + sun_disk(dir);
    return vec4<f32>(radiance, 1.0);
}
