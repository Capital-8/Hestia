// E6b — irradiância difusa média e oclusão do sol em 1×1 (o valor que hoje é fixo no frame graph).
// `rgb` = irradiância difusa do céu no plano horizontal (Σ_{k=1..4} E_k, sem a direta do sol), em
// unidades da tabela (lx); `a` = oclusão atmosférica do disco solar (janela do terminador, 0..1).
// A oclusão por geometria (telhado/prédio) continua sendo da frente de sombras; aqui só entra a
// visibilidade do sol pela atmosfera, coerente com `bruneton_cpu::sun_transmittance`.

struct SkyFrame {
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    screen: vec4<f32>,
    geometry: vec4<f32>,
};

@group(0) @binding(0) var<uniform> sky: SkyFrame;
@group(1) @binding(0) var<storage, read> e_buf: array<vec4<f32>>;
@group(1) @binding(1) var irradiance_out: texture_storage_2d<rgba32float, write>;

/// Consulta bilinear na grade `(r, μ_s)` da irradiância de cada ordem.
fn consulta_e(base: u32, r_km: f32, mu_s: f32) -> vec3<f32> {
    let fr = multi_fracao_r(r_km);
    let fs_ = fracao_linear(mu_s, MULT_MU_S);
    let r0 = lower_index(fr, MULT_R);
    let s0 = lower_index(fs_, MULT_MU_S);
    let tr = fr - f32(r0);
    let ts = fs_ - f32(s0);
    var out_color = vec3<f32>(0.0);
    for (var a = 0u; a < 2u; a++) {
        let ir = select(r0, r0 + 1u, a == 1u);
        let wr = select(1.0 - tr, tr, a == 1u);
        for (var c = 0u; c < 2u; c++) {
            let is_ = select(s0, s0 + 1u, c == 1u);
            let ws = select(1.0 - ts, ts, c == 1u);
            out_color += wr * ws * e_buf[base + ir * MULT_MU_S + is_].xyz;
        }
    }
    return out_color;
}

@compute @workgroup_size(1)
fn cs_sun_occlusion() {
    let mu_s = clamp(sky.sun_dir.z, -1.0, 1.0);
    let r = R_BOTTOM_KM + EYE_ALTITUDE_KM;
    var diffuse = vec3<f32>(0.0);
    for (var k = 1u; k <= ORDERS_MAX; k++) {
        diffuse += consulta_e(k * E_LEN, r, mu_s);
    }
    let a = (R_BOTTOM_KM / r) * SUN_RADIUS_TERMINATOR_RAD;
    let x = clamp((mu_s - horizon_mu(r)) / (2.0 * a) + 0.5, 0.0, 1.0);
    let visibility = x * x * (3.0 - 2.0 * x);
    textureStore(irradiance_out, vec2<i32>(0, 0), vec4<f32>(diffuse, visibility));
}
