// E6b — múltiplo espalhamento (Bruneton & Neyret 2008, §5) na grade reduzida 8×12×8×4 de
// (r, μ, μ_s, ν_p), mesma recorrência de `multiplo.rs`:
//   S_n = ∫ T·J_n ds,  J_n = β_R·ρ_R·I_R + β_M·ρ_M·I_M,
//   I_R/I_M = ∫ P(ω·ω') L_{n−1}(ω') dω' (quadratura determinística da esfera),
//   E_n(r, μ_s) = ∫_{hemisfério} S_n dω,  T_solo = exp(−∫β_ext ds).
// A ordem 1 vem do raio único (`cs_order1`); as ordens 2..=4 repetem esfera → raio → irradiância.
//
// Buffer `tab4` (array de vec4, linha-maior `multi_index`): ordem n de S em `n·MULT_LEN`,
// I_R em `(5+n)·MULT_LEN`, I_M em `(10+n)·MULT_LEN` (as posições 0, 5 e 10 não são usadas).
// `e_buf`: E_n em `n·E_LEN`. `tg_buf`: transmitância até o solo em `multi_index(r, μ)`.

@group(0) @binding(0) var transmittance_tex: texture_2d<f32>;
@group(0) @binding(1) var transmittance_sampler: sampler;
@group(0) @binding(2) var<storage, read_write> tab4: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> e_buf: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> tg_buf: array<vec4<f32>>;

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

/// Iluminância direta do sol sobre um plano horizontal (lx), igual a `direct_irradiance`.
fn direct_irradiance(altitude_km: f32, mu_s: f32) -> vec3<f32> {
    let r = R_BOTTOM_KM + altitude_km;
    return sun_illuminance() * sun_transmittance(r, mu_s) * max(mu_s, 0.0);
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

/// Consulta bilinear na grade `(r, μ_s)` das irradiâncias `E_n`.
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

/// Consulta bilinear na grade `(r, μ)` da transmitância até o solo.
fn consulta_tg(r_km: f32, mu: f32) -> vec3<f32> {
    let fr = multi_fracao_r(r_km);
    let fm = fracao_linear(mu, MULT_MU);
    let r0 = lower_index(fr, MULT_R);
    let m0 = lower_index(fm, MULT_MU);
    let tr = fr - f32(r0);
    let tm = fm - f32(m0);
    var out_color = vec3<f32>(0.0);
    for (var a = 0u; a < 2u; a++) {
        let ir = select(r0, r0 + 1u, a == 1u);
        let wr = select(1.0 - tr, tr, a == 1u);
        for (var b = 0u; b < 2u; b++) {
            let im = select(m0, m0 + 1u, b == 1u);
            let wm = select(1.0 - tm, tm, b == 1u);
            out_color += wr * wm * tg_buf[ir * MULT_MU + im].xyz;
        }
    }
    return out_color;
}

/// Termo do solo da ordem `k`: `T_solo · A/π · E_{k−1}(R_b)` (zero sem solo).
fn solo(k: u32, r_km: f32, mu: f32, mu_s: f32, nu: f32) -> vec3<f32> {
    if (!hits_ground(r_km, mu)) {
        return vec3<f32>(0.0);
    }
    let d = distance_to_ground(r_km, mu);
    if (d <= 0.0) {
        return vec3<f32>(0.0);
    }
    let mu_sg = clamp((r_km * mu_s + d * nu) / R_BOTTOM_KM, -1.0, 1.0);
    var e = vec3<f32>(0.0);
    if (k == 1u) {
        e = direct_irradiance(0.0, mu_sg);
    } else {
        e = consulta_e((k - 1u) * E_LEN, R_BOTTOM_KM, mu_sg);
    }
    return consulta_tg(r_km, mu) * (ALBEDO_SOLO / PI) * e;
}

/// Radiância de ordem `k` (espalhada + solo) numa direção.
fn lfull(k: u32, r_km: f32, mu: f32, mu_s: f32, nu: f32) -> vec3<f32> {
    return consulta4(k * MULT_LEN, r_km, mu, mu_s, nu) + solo(k, r_km, mu, mu_s, nu);
}

fn node_of(flat: u32) -> vec4<f32> {
    // Devolve (r, μ, μ_s, ν) do índice linear `flat`.
    let i_nu = flat % MULT_NU;
    let t1 = flat / MULT_NU;
    let i_ms = t1 % MULT_MU_S;
    let t2 = t1 / MULT_MU_S;
    let i_mu = t2 % MULT_MU;
    let i_r = t2 / MULT_MU;
    let mu = multi_mu_no(i_mu);
    let mu_s = multi_mu_s_no(i_ms);
    let sx = sqrt(max(0.0, 1.0 - mu * mu));
    let ss = sqrt(max(0.0, 1.0 - mu_s * mu_s));
    let nu = mu * mu_s + sx * ss * multi_nu_p_no(i_nu);
    return vec4<f32>(R_BOTTOM_KM + multi_altitude_km(i_r), mu, mu_s, nu);
}

// --- Transmitância até o solo (T_solo) -------------------------------------------------------

@compute @workgroup_size(64)
fn cs_tg(@builtin(global_invocation_id) gid: vec3<u32>) {
    let flat = gid.x;
    if (flat >= TG_LEN) {
        return;
    }
    let i_mu = flat % MULT_MU;
    let i_r = flat / MULT_MU;
    let r = R_BOTTOM_KM + multi_altitude_km(i_r);
    let mu = multi_mu_no(i_mu);
    var tau = vec3<f32>(0.0);
    if (hits_ground(r, mu)) {
        let d = distance_to_ground(r, mu);
        if (d > 0.0) {
            let ds = d / f32(TG_STEPS);
            for (var i = 0u; i < TG_STEPS; i++) {
                let s = (f32(i) + 0.5) * ds;
                let r_s = sqrt(r * r + 2.0 * r * s * mu + s * s);
                tau += extinction(max(r_s - R_BOTTOM_KM, 0.0)) * ds;
            }
        }
    }
    tg_buf[flat] = vec4<f32>(exp(-tau), 0.0);
}

// --- Ordem 1: raio único (espalhamento com fase, sem solo) e sua irradiância ------------------

@compute @workgroup_size(64)
fn cs_order1(@builtin(global_invocation_id) gid: vec3<u32>) {
    let flat = gid.x;
    if (flat >= MULT_LEN) {
        return;
    }
    let node = node_of(flat);
    let r = node.x;
    let mu = node.y;
    let mu_s = node.z;
    let nu = node.w;
    let d = select(distance_to_top(r, mu), distance_to_ground(r, mu), hits_ground(r, mu));
    var out_color = vec3<f32>(0.0);
    if (d > 0.0) {
        let e = sun_illuminance();
        let p_r = phase_rayleigh(nu);
        let p_m = phase_mie(nu);
        let n = f32(ORDER1_STEPS);
        var tau = vec3<f32>(0.0);
        for (var i = 0u; i < ORDER1_STEPS; i++) {
            let u0 = f32(i) / n;
            let u1 = f32(i + 1u) / n;
            let s = d * 0.5 * (u0 * u0 + u1 * u1);
            let ds = d * (u1 * u1 - u0 * u0);
            let r_s = sqrt(r * r + 2.0 * r * s * mu + s * s);
            let h = max(r_s - R_BOTTOM_KM, 0.0);
            let rho = densities(h);
            let ext = extinction(h);
            let mu_s_i = clamp((r * mu_s + s * nu) / r_s, -1.0, 1.0);
            let t_sun = sun_transmittance(r_s, mu_s_i);
            let seg = ext * ds;
            let t_view = exp(-(tau + 0.5 * seg));
            let j = e * t_sun * (BETA_RAYLEIGH * rho.x * p_r + vec3<f32>(BETA_MIE_SCATTER_KM) * rho.y * p_m);
            out_color += t_view * j * ds;
            tau += seg;
        }
    }
    tab4[MULT_LEN + flat] = vec4<f32>(out_color, 0.0);
}

/// Irradiância `E_n` da ordem `n` no plano horizontal (hemisfério superior, sem solo).
fn e_table(n: u32, flat: u32) {
    let i_ms = flat % MULT_MU_S;
    let i_r = flat / MULT_MU_S;
    let r = R_BOTTOM_KM + multi_altitude_km(i_r);
    let mu_s = multi_mu_s_no(i_ms);
    let ss = sqrt(max(0.0, 1.0 - mu_s * mu_s));
    var acc = vec3<f32>(0.0);
    for (var a = 0u; a < QUAD_E_MU; a++) {
        let mu = (f32(a) + 0.5) / f32(QUAD_E_MU);
        let sx = sqrt(max(0.0, 1.0 - mu * mu));
        for (var q = 0u; q < QUAD_E_PHI; q++) {
            let ph = (f32(q) + 0.5) * 2.0 * PI / f32(QUAD_E_PHI);
            let nu = mu * mu_s + sx * ss * cos(ph);
            let w = (mu / f32(QUAD_E_MU)) * (2.0 * PI / f32(QUAD_E_PHI));
            acc += w * consulta4(n * MULT_LEN, r, mu, mu_s, nu);
        }
    }
    e_buf[n * E_LEN + flat] = vec4<f32>(acc, 0.0);
}

@compute @workgroup_size(64)
fn cs_e1(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x < E_LEN) {
        e_table(1u, gid.x);
    }
}

// --- Ordens 2..=4: quadratura da esfera, raio da fonte e irradiância --------------------------

/// Integrais `∫P_R L_{n−1}` e `∫P_M L_{n−1}` sobre a esfera, no nó `(r, μ, μ_s, ν)`.
fn esfera(n: u32, flat: u32) {
    let node = node_of(flat);
    let r = node.x;
    let mu = node.y;
    let mu_s = node.z;
    let nu = node.w;
    let sx = sqrt(max(0.0, 1.0 - mu * mu));
    let ss = sqrt(max(0.0, 1.0 - mu_s * mu_s));
    let den = sx * ss;
    var nup = 0.0;
    if (den > 1e-12) {
        nup = clamp((nu - mu * mu_s) / den, -1.0, 1.0);
    }
    let a = ss * nup;
    let bb = ss * sqrt(max(0.0, 1.0 - nup * nup));
    let dth = PI / f32(QUAD_THETA);
    let dph = 2.0 * PI / f32(QUAD_PHI);
    var ir = vec3<f32>(0.0);
    var im = vec3<f32>(0.0);
    for (var i = 0u; i < QUAD_THETA; i++) {
        let th = (f32(i) + 0.5) * dth;
        let sn = sin(th);
        let cs = cos(th);
        for (var j = 0u; j < QUAD_PHI; j++) {
            let ph = (f32(j) + 0.5) * dph;
            let sp = sin(ph);
            let cp = cos(ph);
            let mu_p = cs * mu - sn * cp * sx;
            let nu_p = cs * nu + sn * cp * (mu * a - sx * mu_s) + sn * sp * bb;
            let l = lfull(n - 1u, r, mu_p, mu_s, nu_p);
            let w = sn * dth * dph;
            ir += w * phase_rayleigh(cs) * l;
            im += w * phase_mie(cs) * l;
        }
    }
    tab4[(5u + n) * MULT_LEN + flat] = vec4<f32>(ir, 0.0);
    tab4[(10u + n) * MULT_LEN + flat] = vec4<f32>(im, 0.0);
}

/// Ordens 2..=4: `∫ T·J_n ds` com `J_n = β_R·ρ_R·I_R + β_M·ρ_M·I_M`.
fn raio_fonte(n: u32, flat: u32) {
    let node = node_of(flat);
    let r = node.x;
    let mu = node.y;
    let mu_s = node.z;
    let nu = node.w;
    let d = select(distance_to_top(r, mu), distance_to_ground(r, mu), hits_ground(r, mu));
    var out_color = vec3<f32>(0.0);
    if (d > 0.0) {
        let nn = f32(ORDER_N_STEPS);
        var tau = vec3<f32>(0.0);
        for (var i = 0u; i < ORDER_N_STEPS; i++) {
            let u0 = f32(i) / nn;
            let u1 = f32(i + 1u) / nn;
            let s = d * 0.5 * (u0 * u0 + u1 * u1);
            let ds = d * (u1 * u1 - u0 * u0);
            let r_s = sqrt(r * r + 2.0 * r * s * mu + s * s);
            let h = max(r_s - R_BOTTOM_KM, 0.0);
            let rho = densities(h);
            let ext = extinction(h);
            let mu_l = clamp((r * mu + s) / r_s, -MU_LIM, MU_LIM);
            let mu_s_l = clamp((r * mu_s + s * nu) / r_s, -1.0, 1.0);
            let ir = consulta4((5u + n) * MULT_LEN, r_s, mu_l, mu_s_l, nu);
            let im = consulta4((10u + n) * MULT_LEN, r_s, mu_l, mu_s_l, nu);
            let seg = ext * ds;
            let t_view = exp(-(tau + 0.5 * seg));
            let j = BETA_RAYLEIGH * rho.x * ir + vec3<f32>(BETA_MIE_SCATTER_KM) * rho.y * im;
            out_color += t_view * j * ds;
            tau += seg;
        }
    }
    tab4[n * MULT_LEN + flat] = vec4<f32>(out_color, 0.0);
}

@compute @workgroup_size(64)
fn cs_sphere2(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x < MULT_LEN) { esfera(2u, gid.x); }
}
@compute @workgroup_size(64)
fn cs_sphere3(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x < MULT_LEN) { esfera(3u, gid.x); }
}
@compute @workgroup_size(64)
fn cs_sphere4(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x < MULT_LEN) { esfera(4u, gid.x); }
}
@compute @workgroup_size(64)
fn cs_ray2(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x < MULT_LEN) { raio_fonte(2u, gid.x); }
}
@compute @workgroup_size(64)
fn cs_ray3(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x < MULT_LEN) { raio_fonte(3u, gid.x); }
}
@compute @workgroup_size(64)
fn cs_ray4(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x < MULT_LEN) { raio_fonte(4u, gid.x); }
}
@compute @workgroup_size(64)
fn cs_e2(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x < E_LEN) { e_table(2u, gid.x); }
}
@compute @workgroup_size(64)
fn cs_e3(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x < E_LEN) { e_table(3u, gid.x); }
}
@compute @workgroup_size(64)
fn cs_e4(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x < E_LEN) { e_table(4u, gid.x); }
}
