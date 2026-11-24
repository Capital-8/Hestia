// E6b/W18d — espalhamento simples (Rayleigh e Mie) **sem a fase** na altitude dos olhos, grade
// 32×65×8 de (μ_s, μ, ν). Espelho de `bruneton_cpu::inscatter_components`/`inscatter_single`:
// substituição `s = d·u²`, `SCATTER_STEPS` passos, transmitância do sol amostrada na LUT. Saída em
// cd/m² RGB linear (Rgba16Float, texturas 2D em camadas: x = μ_s, y = μ com warp, camada = ν).
//
// A fase NÃO entra na tabela (ficha W18d): o lobo frontal de Mie (g = 0,8) não é representável na
// grade de ν (8 nodos) e a interpolação em ν do valor com fase superestimava o céu perto do sol.
// `fs_sky` aplica `P_R(ν)`/`P_M(ν)` exatos por pixel, depois de somar o múltiplo espalhamento.

struct SingleScatter {
    rayleigh: vec3<f32>,
    mie: vec3<f32>,
}

@group(0) @binding(0) var transmittance_tex: texture_2d<f32>;
@group(0) @binding(1) var transmittance_sampler: sampler;
@group(0) @binding(2) var rayleigh_out: texture_storage_2d_array<rgba16float, write>;
@group(0) @binding(3) var mie_out: texture_storage_2d_array<rgba16float, write>;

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
fn scatter_node(i_ms: u32, i_mu: u32, i_nu: u32) -> SingleScatter {
    let mu_s = MU_S_MIN + (1.0 - MU_S_MIN) * f32(i_ms) / f32(SCATTER_MU_S - 1u);
    let mu = scatter_mu_no(i_mu, SCATTER_MU);
    let nu = -1.0 + 2.0 * f32(i_nu) / f32(SCATTER_NU - 1u);
    let r = R_BOTTOM_KM + EYE_ALTITUDE_KM;
    let d = select(distance_to_top(r, mu), distance_to_ground(r, mu), hits_ground(r, mu));
    var rayleigh = vec3<f32>(0.0);
    var mie = vec3<f32>(0.0);
    if (d > 0.0) {
        let e = sun_illuminance();
        let n = f32(SCATTER_STEPS);
        var tau = vec3<f32>(0.0);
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
            rayleigh += t_view * (BETA_RAYLEIGH * rho.x) * e * t_sun * ds;
            mie += t_view * vec3<f32>(BETA_MIE_SCATTER_KM * rho.y) * e * t_sun * ds;
            tau += seg;
        }
    }
    return SingleScatter(rayleigh, mie);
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
    // Rgba16Float: guarda L/HDR_SCALE (máx. físico ~1,03e5 cd/m² > 65504); `fs_sky` desfaz.
    textureStore(rayleigh_out, vec2<i32>(i32(i_ms), i32(i_mu)), i32(i_nu), vec4<f32>(value.rayleigh / LUT_HDR_SCALE, 1.0));
    textureStore(mie_out, vec2<i32>(i32(i_ms), i32(i_mu)), i32(i_nu), vec4<f32>(value.mie / LUT_HDR_SCALE, 1.0));
}
