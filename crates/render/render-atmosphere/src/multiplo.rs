//! Espalhamento múltiplo do espelho CPU da atmosfera (E6a2): forma 4D de Bruneton & Neyret (2008,
//! §5) em resolução reduzida.
//!
//! Tabelas em `(r, μ, μ_s, ν_p)`, com `ν = μ·μ_s + √(1−μ²)·√(1−μ_s²)·ν_p` (ν_p ∈ [−1, 1] é a
//! parametrização do ângulo de azimute relativo ao sol, sempre factível):
//! - `S_k`: radiância espalhada de ordem `k` sem a fase e sem o solo (ray integral até o solo);
//! - `I_R`, `I_M`: `∫P(ω·ω') L_{n−1}(ω') dω'` com as fases de Rayleigh e Cornette–Shanks, sobre a
//!   esfera de direções ω' (quadratura determinística);
//! - `E_k(r, μ_s)`: irradiância da ordem `k` no plano horizontal (hemisfério superior);
//! - `T_solo(r, μ)`: transmitância até o solo para rays que o atingem.
//!
//! Recorrência (ordem `n`): `J_n = β_R·ρ_R·I_R + β_M·ρ_M·I_M`, `S_n = ∫ T·J_n ds`. A radiância
//! `L_{n−1}` usada nas integrais inclui o solo: `A/π · T_solo · E_{n−1}(R_b, μ_s,solo)`, com
//! `E_0` o sol direto. A ordem 1 é o single scattering com fase, sem solo.
//!
//! Resolução (ficha E6a2 §1): r 12 (quadrática, 0..60 km), μ 20, μ_s 12, ν_p 8. A quadratura da
//! esfera é 18 × 8. Erro esperado: discretização de μ perto do horizonte e do lobo de Mie
//! (forward), ver o relatório. Valores de referência em `scratchpad/ref_e6a2b.py`.

use std::f64::consts::PI;
use std::sync::OnceLock;

use super::bruneton_cpu as b;

// spec: ficha E6a2 §1 — ordens somadas no espalhamento múltiplo (Bruneton & Neyret 2008, §5).
pub const ORDENS_MAX: usize = 4;
// spec: SPEC-ATMOSFERA-V2 §2.1 — albedo do solo (cinza).
pub const ALBEDO_SOLO: f64 = 0.1;
// ficha E6a2 §1 — grade 4D: nós de altitude (quadráticos, 0..60 km).
pub const GRADE_R: usize = 12;
// ficha E6a2 §1 — grade 4D: nós de μ (uniformes em [−1, 1]).
pub const GRADE_MU: usize = 20;
// ficha E6a2 §1 — grade 4D: nós de μ_s (uniformes em [−1, 1]).
pub const GRADE_MU_S: usize = 12;
// ficha E6a2 §1 — grade 4D: nós de ν_p (uniformes em [−1, 1]).
pub const GRADE_NU: usize = 8;
// ficha E6a2 §1 — quadratura da esfera em ω': θ em pontos médios sobre [0, π].
pub const QUAD_THETA: usize = 18;
// ficha E6a2 §1 — quadratura da esfera em ω': φ em pontos médios sobre [0, 2π).
pub const QUAD_PHI: usize = 8;
// ficha E6a2 §1 — quadratura do hemisfério superior: μ em pontos médios sobre (0, 1].
pub const QUAD_E_MU: usize = 12;
// ficha E6a2 §1 — quadratura do hemisfério superior: φ em pontos médios sobre [0, 2π).
pub const QUAD_E_PHI: usize = 8;
// ficha E6a2 §1 — passos do raio da ordem 1 nos nós da grade.
pub const PASSOS_NO: usize = 64;
// ficha E6a2 §1 — passos do raio das ordens 2..=4 nos nós da grade.
pub const PASSOS_RAIO: usize = 32;
// ficha E6a2 §1 — passos da transmitância até o solo nos nós da grade.
const PASSOS_SOLO: usize = 200;

/// Altura da grade (km): `R_t − R_b`.
const ALTURA_KM: f64 = b::R_TOP_KM - b::R_BOTTOM_KM;
/// Limite de μ nos nós (evita a singularidade de `√(1−μ²)` no zênite).
const MU_LIM: f64 = 1.0 - 1e-7;

/// Tabelas da recorrência. Índices por ordem: `s[k]`, `e[k]`, `ir[n]`, `im[n]` (posição 0 vazia).
pub struct Tabelas {
    s: Vec<Vec<[f64; 3]>>,
    e: Vec<Vec<[f64; 3]>>,
    ir: Vec<Vec<[f64; 3]>>,
    im: Vec<Vec<[f64; 3]>>,
    tg: Vec<[f64; 3]>,
}

fn idx4(i_r: usize, i_mu: usize, i_ms: usize, i_nu: usize) -> usize {
    ((i_r * GRADE_MU + i_mu) * GRADE_MU_S + i_ms) * GRADE_NU + i_nu
}

fn altitude_no(i: usize) -> f64 {
    let t = i as f64 / (GRADE_R - 1) as f64;
    ALTURA_KM * t * t
}

fn mu_no(i: usize) -> f64 {
    (-1.0 + 2.0 * i as f64 / (GRADE_MU - 1) as f64).clamp(-MU_LIM, MU_LIM)
}

fn mus_no(i: usize) -> f64 {
    -1.0 + 2.0 * i as f64 / (GRADE_MU_S - 1) as f64
}

fn nup_no(i: usize) -> f64 {
    -1.0 + 2.0 * i as f64 / (GRADE_NU - 1) as f64
}

/// Fração do índice radial (quadrático em altitude) para `r` (km).
fn fracao_r(r_km: f64) -> f64 {
    let h = (r_km - b::R_BOTTOM_KM).clamp(0.0, ALTURA_KM);
    (h / ALTURA_KM).sqrt() * (GRADE_R - 1) as f64
}

fn fracao_linear(v: f64, n: usize) -> f64 {
    ((v.clamp(-1.0, 1.0) + 1.0) * 0.5) * (n - 1) as f64
}

/// Índice inferior e peso da interpolação linear na fração `f` de `n` nós.
fn par(f: f64, n: usize) -> (usize, usize, f64) {
    let i0 = (f.floor() as usize).min(n - 2);
    (i0, i0 + 1, f - i0 as f64)
}

/// Consulta multilinear 4D em `(r, μ, μ_s, ν)`: converte `ν` para `ν_p` no ponto.
fn consulta4(tab: &[[f64; 3]], r_km: f64, mu: f64, mu_s: f64, nu: f64) -> [f64; 3] {
    let den = (1.0 - mu * mu).max(0.0).sqrt() * (1.0 - mu_s * mu_s).max(0.0).sqrt();
    let nup = if den > 1e-12 { ((nu - mu * mu_s) / den).clamp(-1.0, 1.0) } else { 0.0 };
    let (r0, r1, tr) = par(fracao_r(r_km), GRADE_R);
    let (m0, m1, tm) = par(fracao_linear(mu, GRADE_MU), GRADE_MU);
    let (s0, s1, ts) = par(fracao_linear(mu_s, GRADE_MU_S), GRADE_MU_S);
    let (q0, q1, tq) = par(fracao_linear(nup, GRADE_NU), GRADE_NU);
    let mut out = [0.0; 3];
    for (ia, wa) in [(r0, 1.0 - tr), (r1, tr)] {
        for (ib, wb) in [(m0, 1.0 - tm), (m1, tm)] {
            for (ic, wc) in [(s0, 1.0 - ts), (s1, ts)] {
                for (id, wd) in [(q0, 1.0 - tq), (q1, tq)] {
                    let w = wa * wb * wc * wd;
                    let v = tab[idx4(ia, ib, ic, id)];
                    for c in 0..3 {
                        out[c] += w * v[c];
                    }
                }
            }
        }
    }
    out
}

/// Consulta bilinear na grade `(r, μ_s)` das irradiâncias.
fn consulta_e(tab: &[[f64; 3]], r_km: f64, mu_s: f64) -> [f64; 3] {
    let (r0, r1, tr) = par(fracao_r(r_km), GRADE_R);
    let (s0, s1, ts) = par(fracao_linear(mu_s, GRADE_MU_S), GRADE_MU_S);
    let at = |i: usize, j: usize| tab[i * GRADE_MU_S + j];
    let mut out = [0.0; 3];
    for (ia, wa) in [(r0, 1.0 - tr), (r1, tr)] {
        for (ic, wc) in [(s0, 1.0 - ts), (s1, ts)] {
            let v = at(ia, ic);
            for c in 0..3 {
                out[c] += wa * wc * v[c];
            }
        }
    }
    out
}

/// Consulta bilinear na grade `(r, μ)` da transmitância até o solo.
fn consulta_tg(tab: &[[f64; 3]], r_km: f64, mu: f64) -> [f64; 3] {
    let (r0, r1, tr) = par(fracao_r(r_km), GRADE_R);
    let (m0, m1, tm) = par(fracao_linear(mu, GRADE_MU), GRADE_MU);
    let at = |i: usize, j: usize| tab[i * GRADE_MU + j];
    let mut out = [0.0; 3];
    for (ia, wa) in [(r0, 1.0 - tr), (r1, tr)] {
        for (ib, wb) in [(m0, 1.0 - tm), (m1, tm)] {
            let v = at(ia, ib);
            for c in 0..3 {
                out[c] += wa * wb * v[c];
            }
        }
    }
    out
}

/// Termo do solo da ordem `k` (lambertiano, albedo `ALBEDO_SOLO`): `T_solo · A/π · E_{k−1}(R_b)`.
/// Zero se o raio não atinge o solo (ou se a origem já está no solo, `d = 0`).
fn solo(t: &Tabelas, k: usize, r: f64, mu: f64, mu_s: f64, nu: f64) -> [f64; 3] {
    if !b::hits_ground(r, mu) {
        return [0.0; 3];
    }
    let d = b::distance_to_ground(r, mu);
    if d <= 0.0 {
        return [0.0; 3];
    }
    let mu_sg = ((r * mu_s + d * nu) / b::R_BOTTOM_KM).clamp(-1.0, 1.0);
    let e = if k == 1 {
        b::direct_irradiance(0.0, mu_sg)
    } else {
        consulta_e(&t.e[k - 1], b::R_BOTTOM_KM, mu_sg)
    };
    let tg = consulta_tg(&t.tg, r, mu);
    [0, 1, 2].map(|c| tg[c] * ALBEDO_SOLO / PI * e[c])
}

/// Radiância de ordem `k` (espalhada + solo) numa direção.
fn lfull(t: &Tabelas, k: usize, r: f64, mu: f64, mu_s: f64, nu: f64) -> [f64; 3] {
    let s = consulta4(&t.s[k], r, mu, mu_s, nu);
    let g = solo(t, k, r, mu, mu_s, nu);
    [0, 1, 2].map(|c| s[c] + g[c])
}

/// Integrais `∫P_R L_{n−1}` e `∫P_M L_{n−1}` sobre a esfera, para o nó `(r, μ, μ_s, ν)`.
/// A quadratura usa o referencial de ω: `ω = (sx, 0, μ)`, `e1 = (μ, 0, −sx)`, `e2 = (0, 1, 0)`,
/// `ω_s = (ss·ν_p, ss·√(1−ν_p²), μ_s)`; `ω' = cosθ·ω + sinθ·(cosφ·e1 + sinφ·e2)`.
fn esfera(t: &Tabelas, n: usize, r: f64, mu: f64, mu_s: f64, nu: f64) -> ([f64; 3], [f64; 3]) {
    let sx = (1.0 - mu * mu).max(0.0).sqrt();
    let ss = (1.0 - mu_s * mu_s).max(0.0).sqrt();
    let den = sx * ss;
    let nup = if den > 1e-12 { ((nu - mu * mu_s) / den).clamp(-1.0, 1.0) } else { 0.0 };
    let a = ss * nup;
    let bb = ss * (1.0 - nup * nup).max(0.0).sqrt();
    let dth = PI / QUAD_THETA as f64;
    let dph = 2.0 * PI / QUAD_PHI as f64;
    let mut ir = [0.0; 3];
    let mut im = [0.0; 3];
    for i in 0..QUAD_THETA {
        let th = (i as f64 + 0.5) * dth;
        let (sn, cs) = (th.sin(), th.cos());
        for j in 0..QUAD_PHI {
            let ph = (j as f64 + 0.5) * dph;
            let (sp, cp) = (ph.sin(), ph.cos());
            let mu_p = cs * mu - sn * cp * sx;
            let nu_p = cs * nu + sn * cp * (mu * a - sx * mu_s) + sn * sp * bb;
            let l = lfull(t, n - 1, r, mu_p, mu_s, nu_p);
            let w = sn * dth * dph;
            let (pr, pm) = (b::phase_rayleigh(cs), b::phase_mie(cs));
            for c in 0..3 {
                ir[c] += w * pr * l[c];
                im[c] += w * pm * l[c];
            }
        }
    }
    (ir, im)
}

/// Ordem 1: single scattering com fase no nó (sem solo), raio até o solo se ele for atingido.
fn raio_unico(r: f64, mu: f64, mu_s: f64, nu: f64, passos: usize) -> [f64; 3] {
    let lut = b::cached_transmittance();
    let chao = b::hits_ground(r, mu);
    let d = if chao { b::distance_to_ground(r, mu) } else { b::distance_to_top(r, mu) };
    if d <= 0.0 {
        return [0.0; 3];
    }
    let e = b::sun_illuminance_channels();
    let (pr, pm) = (b::phase_rayleigh(nu), b::phase_mie(nu));
    let n = passos as f64;
    let mut tau = [0.0; 3];
    let mut out = [0.0; 3];
    for i in 0..passos {
        let u0 = i as f64 / n;
        let u1 = (i + 1) as f64 / n;
        let s = d * 0.5 * (u0 * u0 + u1 * u1);
        let ds = d * (u1 * u1 - u0 * u0);
        let rs = (r * r + 2.0 * r * s * mu + s * s).sqrt();
        let h = (rs - b::R_BOTTOM_KM).max(0.0);
        let (rr, rm, _) = b::densities(h);
        let ext = b::extinction(h);
        let mus_s = ((r * mu_s + s * nu) / rs).clamp(-1.0, 1.0);
        let ts = b::sun_transmittance(lut, rs, mus_s);
        for c in 0..3 {
            let seg = ext[c] * ds;
            let tv = (-(tau[c] + 0.5 * seg)).exp();
            let j = e[c] * ts[c] * (b::BETA_RAYLEIGH_KM[c] * rr * pr + b::BETA_MIE_SCATTER_KM * rm * pm);
            out[c] += tv * j * ds;
            tau[c] += seg;
        }
    }
    out
}

/// Ordens 2..=4: `∫ T·J_n ds` com `J_n = β_R ρ_R I_R + β_M ρ_M I_M`, até o solo se ele for atingido.
fn raio_fonte(t: &Tabelas, n: usize, r: f64, mu: f64, mu_s: f64, nu: f64, passos: usize) -> [f64; 3] {
    let chao = b::hits_ground(r, mu);
    let d = if chao { b::distance_to_ground(r, mu) } else { b::distance_to_top(r, mu) };
    if d <= 0.0 {
        return [0.0; 3];
    }
    let nn = passos as f64;
    let mut tau = [0.0; 3];
    let mut out = [0.0; 3];
    for i in 0..passos {
        let u0 = i as f64 / nn;
        let u1 = (i + 1) as f64 / nn;
        let s = d * 0.5 * (u0 * u0 + u1 * u1);
        let ds = d * (u1 * u1 - u0 * u0);
        let rs = (r * r + 2.0 * r * s * mu + s * s).sqrt();
        let h = (rs - b::R_BOTTOM_KM).max(0.0);
        let (rr, rm, _) = b::densities(h);
        let ext = b::extinction(h);
        let mu_l = ((r * mu + s) / rs).clamp(-MU_LIM, MU_LIM);
        let mus_l = ((r * mu_s + s * nu) / rs).clamp(-1.0, 1.0);
        let ir = consulta4(&t.ir[n], rs, mu_l, mus_l, nu);
        let im = consulta4(&t.im[n], rs, mu_l, mus_l, nu);
        for c in 0..3 {
            let seg = ext[c] * ds;
            let tv = (-(tau[c] + 0.5 * seg)).exp();
            let j = b::BETA_RAYLEIGH_KM[c] * rr * ir[c] + b::BETA_MIE_SCATTER_KM * rm * im[c];
            out[c] += tv * j * ds;
            tau[c] += seg;
        }
    }
    out
}

/// Monta uma tabela 4D de `f(r, μ, μ_s, ν)` nos nós da grade (ordem de `idx4`).
fn tabela_nos<T: Send>(f: impl Fn(f64, f64, f64, f64) -> T + Sync) -> Vec<T> {
    // Cada fatia `(r, μ)` é independente: threads diferentes dão a mesma tabela, bit a bit.
    let fatias: Vec<(usize, usize)> = (0..GRADE_R).flat_map(|i_r| (0..GRADE_MU).map(move |i_m| (i_r, i_m))).collect();
    let fatia = |&(i_r, i_m): &(usize, usize)| {
        let r = b::R_BOTTOM_KM + altitude_no(i_r);
        let mu = mu_no(i_m);
        let sx = (1.0 - mu * mu).max(0.0).sqrt();
        let mut v = Vec::with_capacity(GRADE_MU_S * GRADE_NU);
        for i_s in 0..GRADE_MU_S {
            let mu_s = mus_no(i_s);
            let ss = (1.0 - mu_s * mu_s).max(0.0).sqrt();
            for i_q in 0..GRADE_NU {
                let nu = mu * mu_s + sx * ss * nup_no(i_q);
                v.push(f(r, mu, mu_s, nu));
            }
        }
        v
    };
    render_core::paralelo::mapear(&fatias, fatia).into_iter().flatten().collect()
}

/// Irradiância `E_k(r, μ_s)` da ordem `k` no plano horizontal (hemisfério superior, sem solo).
fn tabela_e(t: &Tabelas, k: usize) -> Vec<[f64; 3]> {
    let mut v = Vec::with_capacity(GRADE_R * GRADE_MU_S);
    for i_r in 0..GRADE_R {
        let r = b::R_BOTTOM_KM + altitude_no(i_r);
        for i_s in 0..GRADE_MU_S {
            let mu_s = mus_no(i_s);
            let ss = (1.0 - mu_s * mu_s).max(0.0).sqrt();
            let mut acc = [0.0; 3];
            for a in 0..QUAD_E_MU {
                let mu = (a as f64 + 0.5) / QUAD_E_MU as f64;
                let sx = (1.0 - mu * mu).max(0.0).sqrt();
                for q in 0..QUAD_E_PHI {
                    let ph = (q as f64 + 0.5) * 2.0 * PI / QUAD_E_PHI as f64;
                    let nu = mu * mu_s + sx * ss * ph.cos();
                    let w = mu / QUAD_E_MU as f64 * 2.0 * PI / QUAD_E_PHI as f64;
                    let l = consulta4(&t.s[k], r, mu, mu_s, nu);
                    for c in 0..3 {
                        acc[c] += w * l[c];
                    }
                }
            }
            v.push(acc);
        }
    }
    v
}

/// Transmitância `exp(−∫ β_ext ds)` de `(r, μ)` até o solo, nos nós `(r, μ)`; zero sem solo.
fn tabela_tg() -> Vec<[f64; 3]> {
    let mut v = Vec::with_capacity(GRADE_R * GRADE_MU);
    for i_r in 0..GRADE_R {
        let r = b::R_BOTTOM_KM + altitude_no(i_r);
        for i_m in 0..GRADE_MU {
            let mu = mu_no(i_m);
            if !b::hits_ground(r, mu) || b::distance_to_ground(r, mu) <= 0.0 {
                v.push([0.0; 3]);
                continue;
            }
            let d = b::distance_to_ground(r, mu);
            let ds = d / PASSOS_SOLO as f64;
            let mut tau = [0.0; 3];
            for i in 0..PASSOS_SOLO {
                let s = (i as f64 + 0.5) * ds;
                let rs = (r * r + 2.0 * r * s * mu + s * s).sqrt();
                let e = b::extinction((rs - b::R_BOTTOM_KM).max(0.0));
                for c in 0..3 {
                    tau[c] += e[c] * ds;
                }
            }
            v.push([0, 1, 2].map(|c| (-tau[c]).exp()));
        }
    }
    v
}

/// Gera todas as tabelas, em ordem de dependência (sem cache).
fn gera_todas() -> Tabelas {
    let mut t = Tabelas {
        s: vec![Vec::new()],
        e: vec![Vec::new()],
        ir: vec![Vec::new(), Vec::new()],
        im: vec![Vec::new(), Vec::new()],
        tg: tabela_tg(),
    };
    let s1 = tabela_nos(|r, mu, mu_s, nu| raio_unico(r, mu, mu_s, nu, PASSOS_NO));
    t.s.push(s1);
    let e1 = tabela_e(&t, 1);
    t.e.push(e1);
    for n in 2..=ORDENS_MAX {
        let fontes = tabela_nos(|r, mu, mu_s, nu| esfera(&t, n, r, mu, mu_s, nu));
        let (ir, im): (Vec<_>, Vec<_>) = fontes.into_iter().unzip();
        t.ir.push(ir);
        t.im.push(im);
        let sn = tabela_nos(|r, mu, mu_s, nu| raio_fonte(&t, n, r, mu, mu_s, nu, PASSOS_RAIO));
        t.s.push(sn);
        let en = tabela_e(&t, n);
        t.e.push(en);
    }
    t
}

fn serialize_vec3_f64(out: &mut Vec<u8>, v: &[[f64; 3]]) {
    for texel in v {
        for c in texel {
            out.extend_from_slice(&c.to_le_bytes());
        }
    }
}

fn deserialize_vec3_f64(cursor: &mut &[u8], count: usize) -> Option<Vec<[f64; 3]>> {
    let bytes_needed = count.checked_mul(24)?;
    if cursor.len() < bytes_needed {
        return None;
    }
    let (slice, rest) = cursor.split_at(bytes_needed);
    *cursor = rest;
    let mut out = Vec::with_capacity(count);
    for chunk in slice.chunks_exact(24) {
        let v = [
            f64::from_le_bytes(chunk[0..8].try_into().ok()?),
            f64::from_le_bytes(chunk[8..16].try_into().ok()?),
            f64::from_le_bytes(chunk[16..24].try_into().ok()?),
        ];
        if !v[0].is_finite() || !v[1].is_finite() || !v[2].is_finite() {
            return None;
        }
        out.push(v);
    }
    Some(out)
}

fn multiplo_payload_len() -> usize {
    let n4 = GRADE_R * GRADE_MU * GRADE_MU_S * GRADE_NU;
    let ne = GRADE_R * GRADE_MU_S;
    let ng = GRADE_R * GRADE_MU;
    let total_vec3 = ng + ORDENS_MAX * n4 + ORDENS_MAX * ne + (ORDENS_MAX - 1) * n4 * 2;
    total_vec3 * 24
}

fn encode_tabelas(t: &Tabelas) -> Vec<u8> {
    let mut out = Vec::with_capacity(multiplo_payload_len());
    serialize_vec3_f64(&mut out, &t.tg);
    for k in 1..=ORDENS_MAX {
        serialize_vec3_f64(&mut out, &t.s[k]);
        serialize_vec3_f64(&mut out, &t.e[k]);
    }
    for n in 2..=ORDENS_MAX {
        serialize_vec3_f64(&mut out, &t.ir[n]);
        serialize_vec3_f64(&mut out, &t.im[n]);
    }
    out
}

fn decode_tabelas(bytes: &[u8]) -> Option<Tabelas> {
    let n4 = GRADE_R * GRADE_MU * GRADE_MU_S * GRADE_NU;
    let ne = GRADE_R * GRADE_MU_S;
    let ng = GRADE_R * GRADE_MU;
    let mut cur = bytes;
    let tg = deserialize_vec3_f64(&mut cur, ng)?;
    let mut s = vec![Vec::new()];
    let mut e = vec![Vec::new()];
    for _ in 1..=ORDENS_MAX {
        s.push(deserialize_vec3_f64(&mut cur, n4)?);
        e.push(deserialize_vec3_f64(&mut cur, ne)?);
    }
    let mut ir = vec![Vec::new(), Vec::new()];
    let mut im = vec![Vec::new(), Vec::new()];
    for _ in 2..=ORDENS_MAX {
        ir.push(deserialize_vec3_f64(&mut cur, n4)?);
        im.push(deserialize_vec3_f64(&mut cur, n4)?);
    }
    if !cur.is_empty() {
        return None;
    }
    Some(Tabelas { s, e, ir, im, tg })
}

/// Força o cálculo das tabelas (aquecimento em segundo plano).
pub fn aquecer() {
    let _ = tabelas();
}

/// Tabelas (cache em disco + `OnceLock`, bit-idênticas).
fn tabelas() -> &'static Tabelas {
    static T: OnceLock<Tabelas> = OnceLock::new();
    T.get_or_init(|| {
        let expected_bytes = multiplo_payload_len();
        let cache_dir = crate::tables_disk_cache::disk_cache_enabled()
            .then(crate::tables_disk_cache::default_cache_dir)
            .flatten();
        let ch = crate::tables_disk_cache::multiplo_const_hash();
        if let Some(dir) = cache_dir.as_deref() {
            if let Some(bytes) = crate::tables_disk_cache::load_table_bytes(dir, "multiplo", ch, expected_bytes) {
                if let Some(t) = decode_tabelas(&bytes) {
                    return t;
                }
            }
        }
        let t = gera_todas();
        if let Some(dir) = cache_dir.as_deref() {
            crate::tables_disk_cache::store_table_bytes(dir, "multiplo", ch, &encode_tabelas(&t));
        }
        t
    })
}

/// Gera as tabelas do zero (sem cache), para medir tempo e hash em execuções repetidas.
#[must_use]
pub fn gera_tabelas_sem_cache() -> Tabelas {
    gera_todas()
}

/// Hash FNV-1a (64 bits) dos bits de todas as tabelas, para comparar execuções.
#[must_use]
pub fn hash_tabelas(t: &Tabelas) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let mut absorve = |v: &[[f64; 3]]| {
        for texel in v {
            for ch in texel {
                for byte in ch.to_bits().to_le_bytes() {
                    h ^= u64::from(byte);
                    h = h.wrapping_mul(0x0100_0000_01b3);
                }
            }
        }
    };
    for v in [&t.s, &t.e, &t.ir, &t.im] {
        for ordem in v.iter() {
            absorve(ordem);
        }
    }
    absorve(&t.tg);
    h
}

/// Radiância do termo múltiplo do céu (ordens 2..=`ORDENS_MAX`, sem solo) na altitude `altitude_m`.
#[must_use]
pub fn sky_multi_cpu(altitude_m: f32, mu: f64, mu_s: f64, nu: f64) -> [f64; 3] {
    let r = b::R_BOTTOM_KM + f64::from(altitude_m) / 1000.0;
    let t = tabelas();
    let mut out = [0.0; 3];
    for n in 2..=ORDENS_MAX {
        let l = consulta4(&t.s[n], r, mu, mu_s, nu);
        for c in 0..3 {
            out[c] += l[c];
        }
    }
    out
}

/// Radiância reunida `∫_{4π} L_n dω` (com solo) de ordem `n` na altitude `altitude_m`.
#[must_use]
pub fn radiancia_reunida_cpu(n: usize, altitude_m: f32, mu_s: f64) -> [f64; 3] {
    assert!((1..=ORDENS_MAX).contains(&n), "ordem fora de 1..=ORDENS_MAX: {n}");
    let r = b::R_BOTTOM_KM + f64::from(altitude_m) / 1000.0;
    let t = tabelas();
    let dmu = 2.0 / QUAD_THETA as f64;
    let dph = 2.0 * PI / QUAD_PHI as f64;
    let ss = (1.0 - mu_s * mu_s).max(0.0).sqrt();
    let mut out = [0.0; 3];
    for i in 0..QUAD_THETA {
        let mu = -1.0 + (i as f64 + 0.5) * dmu;
        let sx = (1.0 - mu * mu).max(0.0).sqrt();
        for j in 0..QUAD_PHI {
            let ph = (j as f64 + 0.5) * dph;
            let nu = mu * mu_s + sx * ss * ph.cos();
            let l = lfull(t, n, r, mu, mu_s, nu);
            for c in 0..3 {
                out[c] += dmu * dph * l[c];
            }
        }
    }
    out
}

/// Irradiância indireta (ordens 1..=`ORDENS_MAX`) em `(altitude, μ_s)`.
#[must_use]
pub fn irradiancia_indireta(altitude_km: f64, mu_s: f64) -> [f64; 3] {
    let t = tabelas();
    let r = b::R_BOTTOM_KM + altitude_km;
    let mut out = [0.0; 3];
    for k in 1..=ORDENS_MAX {
        let e = consulta_e(&t.e[k], r, mu_s);
        for c in 0..3 {
            out[c] += e[c];
        }
    }
    out
}

/// Irradiância difusa (céu, sem a direta) no solo: soma das ordens 1..=`ORDENS_MAX` no plano horizontal.
#[must_use]
pub fn irradiancia_difusa_solo(mu_s: f64) -> [f64; 3] {
    irradiancia_indireta(0.0, mu_s)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Valores de referência em `scratchpad/ref_e6a2b.py` (Python 3, `-I`, mesma discretização).
    // Literais, não calculados pelo código testado. Preenchidos a partir da referência.
    const SINGLE_ZENITE_SOL30_Y: f64 = 825.939867;
    const TOTAL_ZENITE_SOL30_Y: f64 = 1086.066268;
    const TOTAL_ZENITE_SOL_NO_ZENITE_90_Y: f64 = 6659.057762;
    const BR_ZENITE_SOL10: f64 = 5.207385;
    const BR_OPOSTO_SOL10: f64 = 0.755529;
    const RAZAO_G2_SOBRE_G1: [f64; 3] = [0.1242, 0.205439, 0.352485];
    const G4_SOBRE_TOTAL: [f64; 3] = [0.0016064, 0.00660508, 0.0272726];
    const DIFUSA_SOBRE_TOTAL_SOL60_Y: f64 = 0.075830;

    fn luminancia(rgb: [f64; 3]) -> f64 {
        0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
    }

    fn dentro(valor: f64, referencia: f64, tolerancia: f64) -> bool {
        (valor - referencia).abs() <= tolerancia * referencia.abs()
    }

    #[test]
    fn energia_decai_por_ordem_e_a_quarta_ordem_fica_abaixo_de_cinco_por_cento() {
        let mu_s = 30f64.to_radians().sin();
        let g: Vec<[f64; 3]> = (1..=ORDENS_MAX).map(|n| radiancia_reunida_cpu(n, 50.0, mu_s)).collect();
        for (n, par) in g.windows(2).enumerate() {
            for (c, (superior, inferior)) in par[1].iter().zip(par[0].iter()).enumerate() {
                assert!(superior < inferior, "ordem {} canal {c}", n + 2);
            }
        }
        let total: [f64; 3] = [0, 1, 2].map(|c| g.iter().map(|v| v[c]).sum());
        for c in 0..3 {
            assert!(g[ORDENS_MAX - 1][c] / total[c] < 0.05, "ordem 4 canal {c}");
            assert!(dentro(g[1][c] / g[0][c], RAZAO_G2_SOBRE_G1[c], 0.03), "razão G2/G1 canal {c}");
            assert!(dentro(g[ORDENS_MAX - 1][c] / total[c], G4_SOBRE_TOTAL[c], 0.03), "G4/total canal {c}");
        }
    }

    #[test]
    fn zenite_com_sol_30_bate_a_referencia_single_e_total() {
        let e = 30f32.to_radians();
        let sun = [e.cos(), 0.0, e.sin()];
        let single = luminancia(b::sky_radiance_single_cpu(50.0, [0.0, 0.0, 1.0], sun).map(f64::from));
        let total = luminancia(b::sky_radiance_cpu(50.0, [0.0, 0.0, 1.0], sun).map(f64::from));
        assert!(dentro(single, SINGLE_ZENITE_SOL30_Y, 0.03), "single {single}");
        assert!(dentro(total, TOTAL_ZENITE_SOL30_Y, 0.03), "total {total}");
        assert!(total > single, "o múltiplo deve somar luz ao zênite");
    }

    #[test]
    fn ceu_a_noventa_graus_do_sol_no_zenite_esta_na_faixa_fisica_com_multiplo() {
        let total = luminancia(b::sky_radiance_cpu(50.0, [1.0, 0.0, 0.0], [0.0, 0.0, 1.0]).map(f64::from));
        assert!((4_000.0..=10_000.0).contains(&total), "luminância {total} cd/m²");
        assert!(dentro(total, TOTAL_ZENITE_SOL_NO_ZENITE_90_Y, 0.03), "referência {total}");
    }

    #[test]
    fn horizonte_oposto_continua_mais_avermelhado_que_o_zenite_com_sol_10() {
        let e = 10f32.to_radians();
        let sun = [e.cos(), 0.0, e.sin()];
        let zenith = b::sky_radiance_cpu(50.0, [0.0, 0.0, 1.0], sun).map(f64::from);
        let opposite = b::sky_radiance_cpu(50.0, [-1.0, 0.0, 0.0], sun).map(f64::from);
        let br_zenith = zenith[2] / zenith[0];
        let br_opposite = opposite[2] / opposite[0];
        assert!(br_zenith > br_opposite, "B/R zênite {br_zenith} horizonte {br_opposite}");
        assert!(dentro(br_zenith, BR_ZENITE_SOL10, 0.03), "B/R zênite {br_zenith}");
        assert!(dentro(br_opposite, BR_OPOSTO_SOL10, 0.03), "B/R horizonte {br_opposite}");
    }

    #[test]
    fn irradiancia_difusa_do_solo_com_sol_60_bate_a_referencia() {
        let mu_s = 60f64.to_radians().sin();
        let difusa = luminancia(irradiancia_difusa_solo(mu_s));
        let direta = luminancia(b::direct_irradiance(0.0, mu_s));
        let razao = difusa / (difusa + direta);
        assert!(dentro(razao, DIFUSA_SOBRE_TOTAL_SOL60_Y, 0.03), "razão difusa/total {razao}");
    }

    #[test]
    fn tabelas_sao_deterministicas_em_tres_execucoes() {
        let h1 = hash_tabelas(&gera_tabelas_sem_cache());
        let h2 = hash_tabelas(&gera_tabelas_sem_cache());
        let h3 = hash_tabelas(&gera_tabelas_sem_cache());
        assert_eq!(h1, h2);
        assert_eq!(h2, h3);
    }
}
