// E6b — espalhamento simples (Rayleigh + Mie) na altitude dos olhos, grade reduzida 32×16×8 de
// (μ_s, μ, ν). Espelho de `bruneton_cpu::inscatter_table`/`inscatter_single`: substituição
// `s = d·u²`, `SCATTER_STEPS` passos, transmitância do sol amostrada na LUT. Saída em cd/m² RGB
// linear (Rgba32Float, textura 2D em camadas: x = μ_s, y = μ, camada = ν).

@group(0) @binding(0) var transmittance_tex: texture_2d<f32>;
@group(0) @binding(1) var transmittance_sampler: sampler;
@group(0) @binding(2) var inscatter_out: texture_storage_2d_array<rgba32float, write>;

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

/// Valor do nó `(i_ms, i_mu, i_nu)` da tabela de espalhamento (μ_s uniforme em [MU_S_MIN, 1]).
fn scatter_node(i_ms: u32, i_mu: u32, i_nu: u32) -> vec3<f32> {
    let mu_s = MU_S_MIN + (1.0 - MU_S_MIN) * f32(i_ms) / f32(SCATTER_MU_S - 1u);
    let mu = -1.0 + 2.0 * f32(i_mu) / f32(SCATTER_MU - 1u);
    let nu = -1.0 + 2.0 * f32(i_nu) / f32(SCATTER_NU - 1u);
    let r = R_BOTTOM_KM + EYE_ALTITUDE_KM;
    let d = select(distance_to_top(r, mu), distance_to_ground(r, mu), hits_ground(r, mu));
    if (d <= 0.0) {
        return vec3<f32>(0.0);
    }
    let e = sun_illuminance();
    let p_r = phase_rayleigh(nu);
    let p_m = phase_mie(nu);
    let n = f32(SCATTER_STEPS);
    var tau = vec3<f32>(0.0);
    var out_color = vec3<f32>(0.0);
    for (var i = 0u; i < SCATTER_STEPS; i++) {
        let u0 = f32(i) / n;
        let u1 = f32(i + 1u) / n;
        let s = d * 0.5 * (u0 * u0 + u1 * u1);
        let ds = d * (u1 * u1 - u0 * u0);
        let r_s = sqrt(r * r + 2.0 * r * s * mu + s * s);
        let h = max(r_s - R_BOTTOM_KM, 0.0);
        let rho = densities(h);
        let ext = extinction(h);
        // μ_s no ponto: r_s·μ_s,i = r·μ_s + s·ν (projeção do sol na vertical local).
        let mu_s_i = clamp((r * mu_s + s * nu) / r_s, -1.0, 1.0);
        let t_sun = sun_transmittance(r_s, mu_s_i);
        let seg = ext * ds;
        let t_view = exp(-(tau + 0.5 * seg));
        let beta_s = BETA_RAYLEIGH * rho.x * p_r + vec3<f32>(BETA_MIE_SCATTER_KM) * rho.y * p_m;
        out_color += t_view * beta_s * e * t_sun * ds;
        tau += seg;
    }
    return out_color;
}

@compute @workgroup_size(64)
fn cs_inscatter(@builtin(global_invocation_id) gid: vec3<u32>) {
    let flat = gid.x;
    if (flat >= SCATTER_MU_S * SCATTER_MU * SCATTER_NU) {
        return;
    }
    let i_nu = flat % SCATTER_NU;
    let t1 = flat / SCATTER_NU;
    let i_mu = t1 % SCATTER_MU;
    let i_ms = t1 / SCATTER_MU;
    let value = scatter_node(i_ms, i_mu, i_nu);
    textureStore(inscatter_out, vec2<i32>(i32(i_ms), i32(i_mu)), i32(i_nu), vec4<f32>(value, 1.0));
}
