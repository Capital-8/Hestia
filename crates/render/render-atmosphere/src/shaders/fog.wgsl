// W15b — névoa de altura exponencial e perspectiva aérea sobre a profundidade linear. A referência
// é `fog_cpu.rs` (mesma matemática); o módulo é independente do frame graph — o coordenador liga
// depois. Saída: `rgb` = radiância em-espalhada (cd/m² linear) e `a` = transmitância; o ligador
// compõe `cena · a + rgb`. Profundidade reverse-Z (`0` = céu, que sai identidade).
//
// Desvios declarados: perfil exponencial ancorado no chão (base = 0; o contrato não expõe
// `fog_base`) em vez da laje do Enscape, sem jitter e só com o espalhamento simples do sol.

const PI: f32 = 3.14159265358979;

// spec: SPEC-ATMOSFERA-V2 §2.2 — anisotropia da fase de Henyey–Greenstein da névoa (g = 0,8).
const FOG_PHASE_G: f32 = 0.8;
// spec: SPEC-ATMOSFERA-V2 §7.2 — passos quando `fog_steps = 0` (auto), dentro da faixa 8…128.
const FOG_STEPS_DEFAULT: u32 = 32u;
// spec: SPEC-ATMOSFERA-V2 §7.2 — teto de passos da névoa (128).
const FOG_STEPS_MAX: f32 = 128.0;
// spec: SPEC-ATMOSFERA-V2 §7.2 — altura mínima da camada (1 m; evita divisão por zero).
const FOG_HEIGHT_MIN_M: f32 = 1.0;
// spec: SPEC-ATMOSFERA-V2 §7.2 — altura máxima da camada (500 m).
const FOG_HEIGHT_MAX_M: f32 = 500.0;

struct FogFrame {
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    sun_irradiance: vec4<f32>,
    fog: vec4<f32>,
    screen: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: FogFrame;
@group(1) @binding(0) var depth_tex: texture_depth_2d;
@group(1) @binding(1) var result_tex: texture_storage_2d<rgba32float, write>;

/// Fase de Henyey–Greenstein (`SPEC-ATMOSFERA-V2 §2.2`).
fn hg_phase(mu: f32, g: f32) -> f32 {
    let g2 = g * g;
    let denom = max(1e-4, 1.0 + g2 - 2.0 * g * mu);
    return (1.0 - g2) / (4.0 * PI * pow(denom, 1.5));
}

/// Densidade exponencial na altitude (o chão corta o perfil).
fn density_at(h_m: f32, rho0: f32, scale: f32) -> f32 {
    return rho0 * exp(-max(h_m, 0.0) / scale);
}

@compute @workgroup_size(8, 8, 1)
fn cs_fog(@builtin(global_invocation_id) id: vec3<u32>) {
    let dims = vec2<u32>(frame.screen.xy);
    if (id.x >= dims.x || id.y >= dims.y) {
        return;
    }
    let identity = vec4<f32>(0.0, 0.0, 0.0, 1.0);
    let rho0 = frame.fog.x;
    let depth = textureLoad(depth_tex, vec2<i32>(id.xy), 0);
    if (rho0 <= 0.0 || depth <= 0.0) {
        textureStore(result_tex, id.xy, identity);
        return;
    }

    let uv = (vec2<f32>(id.xy) + 0.5) * frame.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let world = frame.inv_view_proj * vec4<f32>(ndc, depth, 1.0);
    let delta = world.xyz / world.w - frame.camera_pos.xyz;
    let distance = length(delta);
    if (!(distance > 0.0) || !(distance < 1e30)) {
        textureStore(result_tex, id.xy, identity);
        return;
    }

    let dir = delta / distance;
    let sun = normalize(frame.sun_dir.xyz);
    let mu = dot(dir, sun);
    let phase = hg_phase(mu, FOG_PHASE_G);
    let scale = clamp(frame.fog.y, FOG_HEIGHT_MIN_M, FOG_HEIGHT_MAX_M);
    let steps = u32(clamp(frame.fog.z, 1.0, FOG_STEPS_MAX));
    let dt = distance / f32(steps);

    var tau = 0.0;
    var radiance = vec3<f32>(0.0);
    for (var i = 0u; i < steps; i++) {
        let t_mid = (f32(i) + 0.5) * dt;
        let h_mid = frame.camera_pos.z + dir.z * t_mid;
        let rho = density_at(h_mid, rho0, scale);
        let tau_step = rho * dt;
        let view_transmittance = exp(-(tau + 0.5 * tau_step));
        radiance += frame.sun_irradiance.rgb * (view_transmittance * tau_step * phase);
        tau += tau_step;
    }
    textureStore(result_tex, id.xy, vec4<f32>(radiance, exp(-tau)));
}
