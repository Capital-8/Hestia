// E6b — combina as tabelas numa LUT de céu pronta (μ_s × μ × ν, mesma grade 32×16×8 do
// espalhamento simples) na altitude dos olhos e gera a irradiância 64×16. O céu da GPU amostra a LUT
// combinada (1 fetch trilinear + disco), sem refazer a integração por pixel.
//
// `sky_view = inscatter_single + Σ_{n=2..4} S_n(eye)` (sem o termo de solo, igual a
// `bruneton_cpu::sky_radiance_cpu`, que não soma a radiância refletida pelo chão).
// `irradiance = direct_irradiance + Σ_{k=1..4} E_k` (igual a `bruneton_cpu::irradiance_lut`).

@group(0) @binding(0) var inscatter_tex: texture_2d_array<f32>;
@group(0) @binding(1) var<storage, read> tab4: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> e_buf: array<vec4<f32>>;
@group(0) @binding(3) var skyview_out: texture_storage_2d_array<rgba32float, write>;
@group(0) @binding(4) var irradiance_out: texture_storage_2d<rgba32float, write>;
@group(0) @binding(5) var transmittance_tex: texture_2d<f32>;
@group(0) @binding(6) var transmittance_sampler: sampler;

fn sample_transmittance(r_km: f32, mu: f32) -> vec3<f32> {
    return textureSampleLevel(transmittance_tex, transmittance_sampler, transmittance_uv(r_km, mu), 0.0).rgb;
}

/// Transmitância do Sol com o suavizado do terminador (§2.3).
fn sun_transmittance(r_km: f32, mu_s: f32) -> vec3<f32> {
    let a = (R_BOTTOM_KM / r_km) * SUN_RADIUS_TERMINATOR_RAD;
    let x = clamp((mu_s - horizon_mu(r_km)) / (2.0 * a) + 0.5, 0.0, 1.0);
    let window = x * x * (3.0 - 2.0 * x);
    if (window <= 0.0) {
        return vec3<f32>(0.0);
    }
    return sample_transmittance(r_km, max(mu_s, -1.0)) * window;
}

/// Consulta multilinear 4D em `(r, μ, μ_s, ν)`, convertendo `ν` para `ν_p` no ponto.
fn consulta4(base: u32, r_km: f32, mu: f32, mu_s: f32, nu: f32) -> vec3<f32> {
    let den = sqrt(max(0.0, 1.0 - mu * mu)) * sqrt(max(0.0, 1.0 - mu_s * mu_s));
    var nup = 0.0;
    if (den > 1e-12) {
        nup = clamp((nu - mu * mu_s) / den, -1.0, 1.0);
    }
    let fr = multi_fracao_r(r_km);
    let fm = fracao_linear(mu, MULT_MU);
    let fs_ = fracao_linear(mu_s, MULT_MU_S);
    let fq = fracao_linear(nup, MULT_NU);
    let r0 = lower_index(fr, MULT_R);
    let m0 = lower_index(fm, MULT_MU);
    let s0 = lower_index(fs_, MULT_MU_S);
    let q0 = lower_index(fq, MULT_NU);
    let tr = fr - f32(r0);
    let tm = fm - f32(m0);
    let ts = fs_ - f32(s0);
    let tq = fq - f32(q0);
    var out_color = vec3<f32>(0.0);
    for (var a = 0u; a < 2u; a++) {
        let ir = select(r0, r0 + 1u, a == 1u);
        let wr = select(1.0 - tr, tr, a == 1u);
        for (var b = 0u; b < 2u; b++) {
            let im = select(m0, m0 + 1u, b == 1u);
            let wm = select(1.0 - tm, tm, b == 1u);
            for (var c = 0u; c < 2u; c++) {
                let is_ = select(s0, s0 + 1u, c == 1u);
                let ws = select(1.0 - ts, ts, c == 1u);
                for (var d = 0u; d < 2u; d++) {
                    let iq = select(q0, q0 + 1u, d == 1u);
                    let wq = select(1.0 - tq, tq, d == 1u);
                    out_color += wr * wm * ws * wq * tab4[base + multi_index(ir, im, is_, iq)].xyz;
                }
            }
        }
    }
    return out_color;
}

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

@compute @workgroup_size(64)
fn cs_skyview(@builtin(global_invocation_id) gid: vec3<u32>) {
    let flat = gid.x;
    if (flat >= SCATTER_MU_S * SCATTER_MU * SCATTER_NU) {
        return;
    }
    let i_nu = flat % SCATTER_NU;
    let t1 = flat / SCATTER_NU;
    let i_mu = t1 % SCATTER_MU;
    let i_ms = t1 / SCATTER_MU;
    let mu_s = MU_S_MIN + (1.0 - MU_S_MIN) * f32(i_ms) / f32(SCATTER_MU_S - 1u);
    let mu = -1.0 + 2.0 * f32(i_mu) / f32(SCATTER_MU - 1u);
    let nu = -1.0 + 2.0 * f32(i_nu) / f32(SCATTER_NU - 1u);
    let r = R_BOTTOM_KM + EYE_ALTITUDE_KM;
    var radiance = textureLoad(inscatter_tex, vec2<i32>(i32(i_ms), i32(i_mu)), i32(i_nu), 0).xyz;
    for (var n = 2u; n <= ORDERS_MAX; n++) {
        radiance += consulta4(n * MULT_LEN, r, mu, mu_s, nu);
    }
    textureStore(skyview_out, vec2<i32>(i32(i_ms), i32(i_mu)), i32(i_nu), vec4<f32>(radiance, 1.0));
}

@compute @workgroup_size(64)
fn cs_irradiance(@builtin(global_invocation_id) gid: vec3<u32>) {
    let flat = gid.x;
    if (flat >= IRRADIANCE_WIDTH * IRRADIANCE_HEIGHT) {
        return;
    }
    let x = flat % IRRADIANCE_WIDTH;
    let y = flat / IRRADIANCE_WIDTH;
    let mu_s = 2.0 * f32(x) / f32(IRRADIANCE_WIDTH - 1u) - 1.0;
    let altitude_km = (R_TOP_KM - R_BOTTOM_KM) * f32(y) / f32(IRRADIANCE_HEIGHT - 1u);
    let r = R_BOTTOM_KM + altitude_km;
    let direct = sun_illuminance() * sun_transmittance(r, mu_s) * max(mu_s, 0.0);
    var indirect = vec3<f32>(0.0);
    for (var k = 1u; k <= ORDERS_MAX; k++) {
        indirect += consulta_e(k * E_LEN, r, mu_s);
    }
    textureStore(irradiance_out, vec2<i32>(i32(x), i32(y)), vec4<f32>(direct + indirect, 1.0));
}
