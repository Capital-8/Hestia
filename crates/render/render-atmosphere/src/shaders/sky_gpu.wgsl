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

struct AstroFrame {
    moon_dir_rad: vec4<f32>,
    moon_right_flat: vec4<f32>,
    moon_up_phase: vec4<f32>,
    sun_true_rad: vec4<f32>,
    eclipse_shadow: vec4<f32>,
    eclipse_extra: vec4<f32>,
    night_params: vec4<f32>,
};

@group(0) @binding(0) var<uniform> sky: SkyFrame;
@group(1) @binding(0) var rayleigh_lut: texture_2d_array<f32>;
@group(1) @binding(1) var mie_lut: texture_2d_array<f32>;
@group(1) @binding(2) var sky_multi_lut: texture_2d_array<f32>;
@group(1) @binding(3) var transmittance_tex: texture_2d<f32>;
@group(1) @binding(4) var lut_sampler: sampler;
@group(1) @binding(5) var nishita_tex: texture_2d<f32>;
@group(1) @binding(6) var<uniform> astro: AstroFrame;
@group(1) @binding(7) var moon_albedo_tex: texture_2d<f32>;
@group(1) @binding(8) var moon_normal_tex: texture_2d<f32>;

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
    let look = sky_look();
    let rayleigh = sample_lut(rayleigh_lut, mu_s, mu, nu);
    let mie = sample_lut(mie_lut, mu_s, mu, nu);
    let multi_raw = sample_lut(sky_multi_lut, mu_s, mu, nu);
    // Em dia limpo no céu em camadas, reduz suavemente a névoa esbranquiçada de múltiplo espalhamento no alto e no horizonte.
    let clean = select(0.0, clamp((1.0 - look.x) / 0.75, 0.0, 1.0), look.z > 0.5);
    let multi_k = 1.0 - 0.35 * clean * smoothstep(0.04, 0.65, mu) * smoothstep(0.10, 0.30, mu_s);
    let hor_clean = 1.0 - 0.58 * clean * (1.0 - smoothstep(0.0, 0.32, mu)) * smoothstep(0.18, 0.42, mu_s);
    return (rayleigh * phase_rayleigh(nu) + mie * phase_mie(nu) * look.x * hor_clean + multi_raw * multi_k) * LUT_HDR_SCALE;
}

// 0.2.9 — visual do céu em camadas, empacotado em `camera_pos.w` (`1,0` = céu de sempre, bit a bit):
// devolve (escala do Mie pela névoa, realce 0..1, 1 = céu em camadas).
fn sky_look() -> vec3<f32> {
    let w = sky.camera_pos.w;
    if (w < 1.5) {
        return vec3<f32>(1.0, 0.0, 0.0);
    }
    let v = w - 2.0;
    let boost_q = floor(v / 1000.0 + 0.0001);
    let haze = (v - boost_q * 1000.0) / 100.0;
    // Névoa 0,5 = a de sempre; 0 = dia muito limpo (um quarto do Mie); 1 = enevoado (o dobro).
    let mie_k = select(mix(0.25, 1.0, haze / 0.5), mix(1.0, 2.0, (haze - 0.5) / 0.5), haze > 0.5);
    return vec3<f32>(mie_k, boost_q / 100.0, 1.0);
}

// Zênite do céu em camadas mais azul e saturado em dia limpo com o sol alto (e horizonte azul claro limpo).
fn layered_zenith(rgb: vec3<f32>, dir: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    let look = sky_look();
    if (look.z < 0.5) {
        return rgb;
    }
    let clean = clamp((1.2 - look.x) / 0.95, 0.0, 1.0);
    let sun_ok = smoothstep(0.14, 0.36, sun.z) * (0.45 + 0.55 * clean);
    // Horizonte diurno: troca o bege/cinza-arroxeado por azul celeste limpo (mais forte com sol alto da manhã/meio-dia).
    let morning_sun = smoothstep(0.45, 0.68, sun.z);
    let w_low = smoothstep(-0.04, 0.01, dir.z) * (1.0 - smoothstep(0.16, 0.46, dir.z)) * sun_ok;
    let l_low = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let hor_clean = mix(rgb * vec3<f32>(0.62, 0.88, 1.38), l_low * vec3<f32>(0.48, 0.90, 1.65), 0.72 + 0.22 * morning_sun);
    let base = mix(rgb, hor_clean, mix(0.86, 0.99, morning_sun) * w_low);
    // Zênite e faixa média diurna: azul cerúleo/cobalto vivo como nas fotos de dia limpo.
    let w = smoothstep(0.08, 0.62, dir.z) * sun_ok;
    let tuned = base * vec3<f32>(0.76, 0.92, 1.18);
    let lum = dot(tuned, vec3<f32>(0.2126, 0.7152, 0.0722));
    let sat = vec3<f32>(lum) + (tuned - vec3<f32>(lum)) * (1.46 + 0.25 * clean);
    return mix(base, max(sat, vec3<f32>(0.0)) * 0.78, 0.88 * w);
}

// Realce só do céu visto (não entra na luz da cena): saturação e contraste em torno do céu a 30°.
fn sky_boost(rgb: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    let b = sky_look().y;
    if (b <= 0.0) {
        return rgb;
    }
    let lum = max(dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722)), 1e-6);
    let ref_rgb = sky_radiance(clamp(sun.z, -1.0, 1.0), 0.5, 0.5 * sun.z);
    let ref_lum = max(dot(ref_rgb, vec3<f32>(0.2126, 0.7152, 0.0722)), 1e-6);
    let new_lum = ref_lum * pow(lum / ref_lum, 1.0 + 0.35 * b);
    let sat = vec3<f32>(lum) + (rgb - vec3<f32>(lum)) * (1.0 + 0.80 * b);
    return max(sat, vec3<f32>(0.0)) * (new_lum / lum);
}

/// Céu Nishita assado uma vez em textura equiretangular (Δazimute ∈ [0, π], elevação ∈ [−π/2, +π/2]).
fn sample_nishita(dir: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    let elev = asin(clamp(dir.z, -1.0, 1.0));
    let len_d = length(dir.xy);
    let len_s = length(sun.xy);
    let cos_az = select(1.0, clamp(dot(dir.xy, sun.xy) / (len_d * len_s), -1.0, 1.0), len_d > 1e-6 && len_s > 1e-6);
    let u = clamp(acos(cos_az) / PI, 0.0, 1.0);
    let v = clamp((elev + 0.5 * PI) / PI, 0.0, 1.0);
    return textureSampleLevel(nishita_tex, lut_sampler, vec2<f32>(u, v), 0.0).rgb * LUT_HDR_SCALE;
}

/// Transmitância da LUT na altitude dos olhos (mesma consulta de `transmittance_uv`).
fn sun_transmittance(mu_s: f32) -> vec3<f32> {
    let r = R_BOTTOM_KM + EYE_ALTITUDE_KM;
    let uv = transmittance_uv(r, mu_s);
    return textureSampleLevel(transmittance_tex, lut_sampler, uv, 0.0).rgb;
}

// Escurecimento de limbo do disco solar: `I(μ) = 1 − u (1 − μ)`, `μ = √(1 − (θ/R)²)`. `u ≈ 0,6` no visível; o
// disco médio vale `1 − u/3`, então dividir por ele mantém a iluminância `E` do sol (só redistribui no disco).
const SUN_LIMB_U: f32 = 0.6;
// Aréola circunsolar (espalhamento frontal dos aerossóis): radiância relativa ao disco na borda e queda em lei de
// potência `(R/θ)^p`. Pequena (0,04 % na borda): o disco passa de 1e9 cd/m², então até ~17 raios o valor já passa do teto do
// `Rgba16Float` e satura; só a cauda externa (abaixo do teto) desenha o halo suave em volta do sol.
const SUN_AUREOLE_EDGE: f32 = 0.0004;
const SUN_AUREOLE_POWER: f32 = 2.2;
// Alcance máximo da aréola em raios solares (além disso o céu do espalhamento já domina).
const SUN_AUREOLE_RANGE: f32 = 60.0;
const TAU: f32 = 6.28318530718;
// Fator de superfície do regolito lunar em plena luz solar (calibrado para ~0,28 lx no topo da atmosfera em lua cheia).
const MOON_SURFACE_BASE: f32 = 22000.0;

fn flatten_offset_horiz(dir: vec3<f32>, center: vec3<f32>, flatten: f32) -> vec3<f32> {
    let dv = dir - center * dot(dir, center);
    if (flatten >= 0.999) {
        return dv;
    }
    let up_proj = vec3<f32>(0.0, 0.0, 1.0) - center * center.z;
    let up_len = length(up_proj);
    let up_h = select(vec3<f32>(0.0, 1.0, 0.0), up_proj / max(up_len, 1e-6), up_len > 1e-4);
    let v_comp = dot(dv, up_h);
    return dv + up_h * (v_comp * (1.0 / max(flatten, 0.45) - 1.0));
}

/// Distância angular normalizada `(r_disk, px, py)` no plano tangente da Lua (com achatamento no horizonte).
fn moon_disk_coords(dir: vec3<f32>) -> vec3<f32> {
    let moon_d = normalize(astro.moon_dir_rad.xyz);
    let moon_r = astro.moon_dir_rad.w;
    if (moon_r <= 0.0 || dot(dir, moon_d) < 0.96) {
        return vec3<f32>(100.0, 0.0, 0.0);
    }
    let dv = flatten_offset_horiz(dir, moon_d, astro.moon_right_flat.w);
    let px = dot(dv, astro.moon_right_flat.xyz) / moon_r;
    let py = dot(dv, astro.moon_up_phase.xyz) / moon_r;
    return vec3<f32>(sqrt(px * px + py * py), px, py);
}

/// Disco solar físico (`E_c · T_sun / Ω`) com tamanho real, achatamento, limbo escurecido, eclipse solar e coroa.
fn sun_disk(dir: vec3<f32>) -> vec3<f32> {
    let astro_on = astro.night_params.w > 0.5;
    let sun = select(normalize(sky.sun_dir.xyz), normalize(astro.sun_true_rad.xyz), astro_on && astro.sun_true_rad.w > 0.0);
    let radius = select(sky.geometry.x, astro.sun_true_rad.w, astro_on && astro.sun_true_rad.w > 0.0);
    let flatten = select(1.0, astro.eclipse_extra.z, astro_on);
    let near_sun = dot(dir, sun) > 0.99;
    let dv_flat = select(dir - sun * dot(dir, sun), flatten_offset_horiz(dir, sun, flatten), near_sun && flatten < 0.999);
    // Ângulo ao centro do sol sem o erro de `acos` perto de 0: `θ = 2·asin(|d − s| / 2)` (ou achatado perto do disco).
    let theta_sph = 2.0 * asin(clamp(0.5 * length(dir - sun), 0.0, 1.0));
    let theta = select(theta_sph, length(dv_flat), near_sun && flatten < 0.999);
    let omega = PI * radius * radius;
    let t = sun_transmittance(clamp(sun.z, -1.0, 1.0));
    let base = sun_illuminance() * t / omega;
    let x = theta / max(radius, 1e-5);
    var level = 0.0;
    if (x < 1.0) {
        let mu = sqrt(max(1.0 - x * x, 0.0));
        let limb = (1.0 - SUN_LIMB_U * (1.0 - mu)) / (1.0 - SUN_LIMB_U / 3.0);
        let edge = 1.0 - smoothstep(0.91, 1.0, x);
        level = limb * edge;
    }
    let obsc = select(0.0, clamp(astro.eclipse_extra.y, 0.0, 1.0), astro_on);
    if (x >= 1.0 && x < SUN_AUREOLE_RANGE) {
        let unc = clamp(1.0 - obsc, 0.0, 1.0);
        level = unc * SUN_AUREOLE_EDGE * pow(1.0 / x, SUN_AUREOLE_POWER) * (1.0 - smoothstep(0.7 * SUN_AUREOLE_RANGE, SUN_AUREOLE_RANGE, x));
    }
    var unoccluded = 1.0;
    var corona = vec3<f32>(0.0);
    if (astro_on && astro.moon_dir_rad.w > 0.0 && dot(dir, normalize(astro.moon_dir_rad.xyz)) > 0.96) {
        let mc = moon_disk_coords(dir);
        unoccluded = smoothstep(0.988, 1.004, mc.x);
        // Coroa solar e cromosfera concentram-se em ~1–2 diâmetros solares (queda rápida ~100× em 1 raio) sobre fundo escuro.
        if (obsc > 0.85 && mc.x >= 0.992) {
            let tot_k = pow(smoothstep(0.85, 0.995, obsc), 2.2);
            let phi = atan2(mc.z, mc.y);
            let radial_r = max(mc.x - 1.0, 0.0);
            let phi_b = phi + 0.08 * sin(2.0 * phi) * radial_r;
            let angs = array<f32, 7>(0.18, 0.76, 1.52, -0.34, -1.28, 2.58, -2.42);
            let sigs = array<f32, 7>(0.09, 0.07, 0.13, 0.08, 0.11, 0.08, 0.12);
            let lens = array<f32, 7>(0.95, 1.35, 0.75, 1.18, 0.85, 1.25, 0.80);
            let amps = array<f32, 7>(0.42, 0.28, 0.50, 0.34, 0.38, 0.30, 0.45);
            var rays = 0.0;
            for (var si = 0u; si < 7u; si = si + 1u) {
                var dphi = abs(phi_b - angs[si]);
                dphi = min(dphi, TAU - dphi);
                let w = sigs[si] * (1.0 + 0.08 * radial_r);
                let prof = exp(-(dphi * dphi) / (2.0 * w * w));
                rays += amps[si] * prof * exp(-radial_r * (4.2 / lens[si]));
            }
            let polar_mask = smoothstep(0.58, 0.94, abs(sin(phi)));
            let plumes = polar_mask * (0.18 * pow(0.5 + 0.5 * cos(phi * 19.0 + 0.4), 3.0) + 0.11 * pow(0.5 + 0.5 * cos(phi * 31.0 - 1.1), 4.0)) * exp(-radial_r * 5.2);
            let inner_ring = 1.45 * exp(-radial_r * 11.5) + 0.32 * exp(-radial_r * 5.0);
            let outer_fade = 1.0 - smoothstep(2.6, 4.2, mc.x);
            let k_corona = (inner_ring + rays + plumes) * outer_fade;
            let prom = (exp(-pow(min(abs(phi - 0.82), TAU - abs(phi - 0.82)) / 0.042, 2.0))
                      + exp(-pow(min(abs(phi + 1.95), TAU - abs(phi + 1.95)) / 0.035, 2.0)) * 0.85
                      + exp(-pow(min(abs(phi - 2.35), TAU - abs(phi - 2.35)) / 0.038, 2.0)) * 0.70) * exp(-radial_r * 32.0);
            let chromo = (exp(-radial_r * 46.0) * smoothstep(0.96, 1.0, obsc)) * vec3<f32>(1.95, 0.36, 2.35)
                       + prom * smoothstep(0.98, 1.0, obsc) * vec3<f32>(2.3, 0.34, 1.65);
            let corona_rad = (vec3<f32>(0.98, 1.00, 1.06) * k_corona + chromo) * (2400.0 * tot_k) * t;
            corona = corona_rad * smoothstep(0.992, 1.005, mc.x);
        }
    }
    let hor_fade = select(1.0, smoothstep(-0.04, -0.004, sun.z) * smoothstep(-0.03, 0.002, dir.z), astro_on);
    return (base * level * unoccluded + corona) * hor_fade;
}

/// Renderiza o disco lunar completo (albedo, relevo em espaço tangente, fotometria de regolito, luz cinérea e eclipses) + máscara em `a`.
fn moon_disk_eval(dir: vec3<f32>) -> vec4<f32> {
    if (astro.night_params.w < 0.5 || astro.moon_dir_rad.w <= 0.0) {
        return vec4<f32>(0.0);
    }
    let mc = moon_disk_coords(dir);
    if (mc.x > 1.015) {
        return vec4<f32>(0.0);
    }
    let disk_mask = 1.0 - smoothstep(0.985, 1.005, mc.x);
    if (disk_mask <= 0.0) {
        return vec4<f32>(0.0);
    }
    let moon_d = normalize(astro.moon_dir_rad.xyz);
    let moon_i = max(astro.eclipse_extra.w, 0.0);
    let scale_c = min(1.0, 0.998 / max(mc.x, 1e-6));
    let px = mc.y * scale_c;
    let py = mc.z * scale_c;
    let pz = sqrt(max(1.0 - px * px - py * py, 0.0));
    let n_sphere = normalize(astro.moon_right_flat.xyz * px + astro.moon_up_phase.xyz * py - moon_d * pz);
    let lon = atan2(px, pz);
    let lat = asin(clamp(py, -1.0, 1.0));
    let uv = vec2<f32>(0.5 + lon / TAU, 0.5 - lat / PI);
    let albedo = textureSampleLevel(moon_albedo_tex, lut_sampler, uv, 0.0).rgb;
    let nm = textureSampleLevel(moon_normal_tex, lut_sampler, uv, 0.0).xyz * 2.0 - vec3<f32>(1.0);
    let t_raw = astro.moon_right_flat.xyz * pz + moon_d * px;
    let t_len = length(t_raw);
    let t_vec = select(astro.moon_right_flat.xyz, t_raw / max(t_len, 1e-6), t_len > 1e-4);
    let b_vec = normalize(cross(n_sphere, t_vec));
    let bump_k = 0.72 * smoothstep(0.05, 0.30, pz);
    let n_lit = normalize(n_sphere + (t_vec * nm.x + b_vec * nm.y) * bump_k);

    let sun_d = normalize(astro.sun_true_rad.xyz);
    let mu_i_smooth = dot(n_sphere, sun_d);
    let mu_i_bump = dot(n_lit, sun_d);
    let mu_r = max(dot(n_sphere, -dir), 0.04);
    let geom_term = smoothstep(-0.014, 0.024, mu_i_smooth);
    let mu_i = max(mu_i_bump, 0.0) * geom_term;
    let phase_deg = acos(clamp(dot(moon_d, -sun_d), -1.0, 1.0)) * (180.0 / PI);
    let opposition = 1.0 + 0.45 * exp(-phase_deg / 9.0);
    let regolith = (mu_i / max(mu_i + 0.52 * mu_r + 0.018, 1e-4)) * opposition;

    // Sombra e penumbra da Terra na superfície lunar durante eclipses.
    var eclipse_rgb = vec3<f32>(1.0);
    let umbra_r = astro.eclipse_shadow.w;
    let penumbra_r = astro.eclipse_extra.x;
    if (penumbra_r > 1e-5) {
        let shadow_axis = normalize(astro.eclipse_shadow.xyz);
        let dv_unflat = flatten_offset_horiz(dir, moon_d, astro.moon_right_flat.w);
        let p_celest = normalize(moon_d + dv_unflat);
        let sep_shadow = 2.0 * asin(clamp(0.5 * length(p_celest - shadow_axis), 0.0, 1.0));
        if (sep_shadow < penumbra_r) {
            let pen_f = smoothstep(umbra_r * 0.96, max(penumbra_r, umbra_r + 1e-4), sep_shadow);
            let pen_shade = 0.28 + 0.72 * pen_f;
            let umb_k = 1.0 - smoothstep(umbra_r * 0.88, umbra_r * 1.05, sep_shadow);
            let umb_core = clamp(1.0 - sep_shadow / max(umbra_r, 1e-4), 0.0, 1.0);
            let umb_edge = clamp(sep_shadow / max(umbra_r, 1e-4), 0.0, 1.0);
            let limb_bright = pow(smoothstep(0.52, 1.0, umb_edge), 2.2);
            // ~10^-4 da lua cheia antes da exposição: centro vermelho-escuro profundo, meio vermelho-cobre e borda próxima ao limite da umbra mais clara.
            let copper = mix(vec3<f32>(0.00028, 0.000032, 0.0000035), vec3<f32>(0.000080, 0.0000070, 0.0000010), umb_core * 0.92)
                       + vec3<f32>(0.00125, 0.00024, 0.000032) * limb_bright;
            eclipse_rgb = mix(vec3<f32>(pen_shade), copper, umb_k);
        }
    }

    let solar_lit = albedo * regolith * MOON_SURFACE_BASE * eclipse_rgb;
    let earthshine = albedo * vec3<f32>(0.74, 0.92, 1.28) * (2.2 * astro.night_params.z * (0.65 + 0.35 * pz));
    // Oculta atrás do horizonte e atenua com a transmitância atmosférica do caminho até o olho + faixa diferencial de extinção no horizonte.
    let hor_occ = smoothstep(-0.006, 0.003, dir.z);
    let t_moon = sun_transmittance(clamp(dir.z, -0.02, 1.0));
    let hor_ext = exp(-vec3<f32>(0.12, 0.34, 0.72) * (1.0 / max(dir.z * 32.0 + 0.14, 0.14) - 0.12) * (1.0 - smoothstep(0.0, 0.12, dir.z)));
    let rad = (solar_lit + earthshine) * moon_i * t_moon * hor_ext * hor_occ * disk_mask;
    return vec4<f32>(rad, disk_mask * hor_occ);
}

/// Espalhamento atmosférico noturno alimentado pela Lua + brilho circunlunar + penumbra terrestre sem lua.
fn night_sky_radiance(dir: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    if (astro.night_params.w < 0.5) {
        return vec3<f32>(0.0);
    }
    var out = vec3<f32>(0.0);
    let moon_d = normalize(astro.moon_dir_rad.xyz);
    let moon_lux = astro.night_params.x;
    let moon_scale = moon_lux / SUN_TOA_ILLUMINANCE_LUX;
    let moon_gate = smoothstep(-0.18, 0.02, moon_d.z);
    if (astro.moon_dir_rad.w > 0.0 && moon_scale > 0.0 && moon_gate > 0.0) {
        let mu_m = clamp(moon_d.z, MU_S_MIN, 1.0);
        let elev_k = smoothstep(0.03, 0.55, max(dir.z, 0.0));
        let sky_grad_col = mix(vec3<f32>(0.68, 0.82, 1.12), vec3<f32>(0.20, 0.42, 1.42), elev_k) * mix(1.05, 0.45, elev_k);
        let m_scat = sky_radiance(mu_m, dir.z, dot(dir, moon_d)) * (moon_scale * moon_gate * 0.50) * sky_grad_col;
        out += m_scat;
        // Faixa avermelhada de extinção só rente ao horizonte (< 0,7°), subindo rápido para céu azul-escuro de crepúsculo.
        let low_m = 1.0 - smoothstep(0.0, 0.16, max(moon_d.z, 0.0));
        let twi_haze = smoothstep(-0.18, -0.04, sun.z) * (1.0 - smoothstep(-0.01, 0.06, sun.z));
        let ext_band = exp(-max(dir.z, 0.0) * 165.0) * smoothstep(-0.004, 0.003, dir.z) * low_m;
        let forward_m = pow(max(dot(dir, moon_d), 0.0), 4.0);
        let hor_red = mix(vec3<f32>(0.90, 0.35, 0.25), vec3<f32>(3.6, 0.95, 0.32), forward_m);
        out += hor_red * (ext_band * (0.25 + 1.25 * twi_haze) * moon_gate);
        let twi_blue = vec3<f32>(0.35, 0.95, 2.85) * smoothstep(0.002, 0.024, dir.z) * twi_haze * low_m;
        out += twi_blue * moon_gate;
        // Auréola circunlunar sutil em ar limpo (zera quando a lua escurece em eclipses totais).
        let mc = moon_disk_coords(dir);
        let halo_r = select(
            2.0 * asin(clamp(0.5 * length(dir - moon_d), 0.0, 1.0)) / max(astro.moon_dir_rad.w, 1e-4),
            mc.x,
            dot(dir, moon_d) > 0.96,
        );
        let halo_scale = clamp(moon_lux / 0.278, 0.0, 1.5);
        if (halo_r > 0.98 && halo_r < 28.0 && halo_scale > 1e-4) {
            let t_m = sun_transmittance(clamp(moon_d.z, -0.02, 1.0));
            let base_m = (MOON_SURFACE_BASE * 0.045 * halo_scale) * t_m;
            let halo = 0.000018 * pow(1.0 / max(halo_r, 1.0), 2.8) * (1.0 - smoothstep(14.0, 28.0, halo_r)) * smoothstep(0.98, 1.06, halo_r);
            out += base_m * halo * moon_gate;
        }
    }
    // Luminescência atmosférica noturna residual quando o crepúsculo acabou e há céu acima do horizonte.
    let night_gate = 1.0 - smoothstep(-0.31, -0.14, sun.z);
    let hor_up = smoothstep(-0.02, 0.06, dir.z);
    let airglow_band = 1.0 + 0.45 * exp(-max(dir.z, 0.0) * 5.5);
    out += vec3<f32>(0.00014, 0.00021, 0.00034) * (night_gate * hor_up * airglow_band);
    return out;
}

fn hash_u32(x: u32) -> u32 {
    var v = x * 747796405u + 2891336453u;
    v = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
    return (v >> 22u) ^ v;
}

fn hash3(cell: vec2<i32>, face: u32, layer: u32) -> vec3<f32> {
    let s0 = bitcast<u32>(cell.x) * 1973u + bitcast<u32>(cell.y) * 9277u + face * 26699u + layer * 48611u;
    let h1 = hash_u32(s0);
    let h2 = hash_u32(h1 + 17u);
    let h3 = hash_u32(h2 + 53u);
    return vec3<f32>(f32(h1 & 65535u), f32(h2 & 65535u), f32(h3 & 65535u)) / 65535.0;
}

fn star_layer(uv_face: vec2<f32>, face: u32, scale: f32, layer: u32, density: f32, amp: f32) -> vec3<f32> {
    let p = uv_face * scale;
    let cell = vec2<i32>(floor(p));
    let f = fract(p);
    let rnd = hash3(cell, face, layer);
    if (rnd.x > density) {
        return vec3<f32>(0.0);
    }
    let center = vec2<f32>(0.22 + 0.56 * rnd.y, 0.22 + 0.56 * rnd.z);
    let d = length(f - center);
    let r = mix(0.032, 0.068, fract(rnd.x * 13.7));
    if (d > r * 2.2) {
        return vec3<f32>(0.0);
    }
    let profile = exp(-(d * d) / (r * r * 0.38));
    let mag = pow(fract(rnd.y * 19.3), 2.8);
    let tint_k = fract(rnd.z * 23.1);
    let col = mix(vec3<f32>(0.76, 0.87, 1.24), vec3<f32>(1.24, 0.94, 0.68), tint_k);
    return col * (profile * (0.04 + 0.96 * mag) * amp);
}

/// Campo estelar pontual procedural (apenas em `fs_sky`, suprimido pelo disco da Lua e pelo céu diurno).
fn star_field(dir: vec3<f32>, sky_lum: f32, moon_mask: f32) -> vec3<f32> {
    let star_b = astro.night_params.y;
    if (astro.night_params.w < 0.5 || star_b <= 0.0 || moon_mask > 0.98) {
        return vec3<f32>(0.0);
    }
    let vis = (1.0 - smoothstep(0.004, 0.075, sky_lum)) * smoothstep(-0.005, 0.05, dir.z) * (1.0 - moon_mask);
    if (vis <= 0.0) {
        return vec3<f32>(0.0);
    }
    let ad = abs(dir);
    var face = 0u;
    var uv = vec2<f32>(0.0);
    if (ad.x >= ad.y && ad.x >= ad.z) {
        face = select(1u, 0u, dir.x >= 0.0);
        uv = dir.yz / ad.x;
    } else if (ad.y >= ad.x && ad.y >= ad.z) {
        face = select(3u, 2u, dir.y >= 0.0);
        uv = dir.xz / ad.y;
    } else {
        face = select(5u, 4u, dir.z >= 0.0);
        uv = dir.xy / ad.z;
    }
    let uv01 = uv * 0.5 + 0.5;
    let galactic = exp(-pow(dot(dir, normalize(vec3<f32>(0.42, -0.78, 0.46))), 2.0) * 14.0);
    var s = star_layer(uv01, face, 88.0, 1u, 0.20, 0.42);
    s += star_layer(uv01, face, 180.0, 2u, 0.28 + 0.14 * galactic, 0.14);
    s += star_layer(uv01, face, 350.0, 3u, 0.22 + 0.24 * galactic, 0.040);
    let t_star = sun_transmittance(clamp(dir.z, 0.01, 1.0));
    return s * (vis * star_b) * t_star;
}

// 0.2.9 — pôr/nascer do sol: horizonte dourado/âmbar e céu alto com faixas saturadas laranja/vermelho,
// transitando para púrpura/azul crepuscular limpo. Abaixo do horizonte (`sun.z < 0`) fica só uma faixa baixa
// crepuscular no horizonte solar sem tingir paredes/chão/teto da cena no mapa octaédrico (`is_octa`).
fn sunset_warmth_impl(rgb: vec3<f32>, dir: vec3<f32>, sun: vec3<f32>, is_octa: bool) -> vec3<f32> {
    if (sky_look().z < 0.5) {
        return rgb;
    }
    let toward = 0.5 + 0.5 * dot(normalize(vec2<f32>(dir.x, dir.y) + vec2<f32>(1e-5, 0.0)), normalize(vec2<f32>(sun.x, sun.y) + vec2<f32>(1e-5, 0.0)));
    let h = max(dir.z, 0.0);
    let lum = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let low = 1.0 - smoothstep(-0.02, 0.20, sun.z);
    // Quando o sol já se pôs (`sun.z < +0.02`), mantém só um brilho âmbar estreito no horizonte solar.
    let dome_gate = smoothstep(-0.015, 0.025, sun.z);
    let twilight_horizon = smoothstep(-0.06, -0.005, sun.z) * (1.0 - dome_gate) * (1.0 - smoothstep(0.01, 0.16, h)) * pow(toward, 1.4);
    let k_sky = low * (dome_gate + 0.65 * twilight_horizon);
    // Na captura octaédrica (IBL / iluminação indireta de interiores e cenas) mantém o céu quase neutro
    // para que tetos, paredes e o crepúsculo não fiquem laranja/vermelho chapados.
    let octa_gate = select(1.0, 0.14 * (1.0 - smoothstep(0.03, 0.22, h)) * dome_gate, is_octa);
    let k_sun = k_sky * octa_gate;
    // Transição crepuscular limpa do horizonte dourado para azul-ardósia escuro no alto (zero faixa esverdeada).
    let twi_zone = twilight_horizon * (1.0 - dome_gate) * select(1.0, 0.10, is_octa);
    let rgb_twi = mix(rgb, lum * vec3<f32>(1.65, 0.78, 0.34), 0.55 * twi_zone);
    let rgb_clean = vec3<f32>(rgb_twi.r, min(rgb_twi.g, mix(rgb_twi.g, rgb_twi.b * 0.90 + rgb_twi.r * 0.10, (1.0 - dome_gate) * 0.65)), rgb_twi.b);
    if (k_sun <= 0.0) {
        return rgb_clean;
    }
    let strata = 1.0 + 0.16 * sin(h * 30.0 + toward * 2.0) * exp(-h * 2.1) * (0.35 + 0.65 * toward);
    let clean_base = vec3<f32>(rgb_clean.r, min(rgb_clean.g, mix(rgb_clean.g, rgb_clean.b * 0.86 + rgb_clean.r * 0.14, k_sun * 0.75)), rgb_clean.b);
    let warm_hor = vec3<f32>(2.48, 0.98, 0.05);
    let warm_mid = vec3<f32>(3.05, 0.50, 0.02);
    let warm_hi = mix(vec3<f32>(0.36, 0.22, 0.56), vec3<f32>(3.35, 0.26, 0.01), pow(toward, 1.2));
    let hue_solar = mix(mix(warm_hor, warm_mid, smoothstep(0.02, 0.22, h)), warm_hi, smoothstep(0.18, 0.76, h));
    let hue_anti = mix(vec3<f32>(1.68, 0.74, 0.46), vec3<f32>(0.50, 0.46, 1.05), smoothstep(0.04, 0.42, h));
    let hue = mix(hue_anti, hue_solar, smoothstep(0.05, 0.68, toward));
    let band = 1.0 - 0.12 * smoothstep(0.0, mix(0.75, 1.25, toward), h);
    let k = k_sun * band * mix(0.78, 1.0, toward);
    let glow_band = 1.0 + 0.58 * k_sun * pow(toward, 1.15) * smoothstep(0.02, 0.18, h) * (1.0 - smoothstep(0.62, 0.92, h));
    let zenith_deep = mix(1.0, 0.68, k_sun * smoothstep(0.38, 0.88, h));
    return mix(clean_base, lum * hue * strata * glow_band * zenith_deep, 0.96 * k);
}

fn sunset_warmth(rgb: vec3<f32>, dir: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    return sunset_warmth_impl(rgb, dir, sun, false);
}

// 0.2.9 — luz do céu na cena (só a captura do IBL): sem tingimento extra para manter tetos/sombras naturais
// em interiores, deixando o dourado para a luz direta do sol que entra pelas aberturas.
fn ibl_sunset_tint(rgb: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    let _unused = sun.z;
    return rgb;
}

@fragment
fn fs_sky(in: VsOut) -> @location(0) vec4<f32> {
    let dir = sky_direction(in.position.xy);
    let sun = normalize(sky.sun_dir.xyz);
    var sky_rgb: vec3<f32>;
    if (sky.sun_dir.w > 0.5) {
        sky_rgb = sample_nishita(dir, sun);
    } else {
        sky_rgb = sky_radiance(clamp(sun.z, -1.0, 1.0), dir.z, dot(dir, sun));
    }
    sky_rgb = sunset_warmth(layered_zenith(sky_rgb, dir, sun), dir, sun);
    sky_rgb = sky_boost(sky_rgb, sun);
    if (astro.night_params.w > 0.5) {
        let twi_fade = smoothstep(-0.26, -0.07, sun.z);
        let obsc = clamp(astro.eclipse_extra.y, 0.0, 1.0);
        let ecl_dim = select(1.0, max(1.0 - 0.99984 * pow(obsc, 1.35), 0.00016), obsc > 0.001);
        sky_rgb *= twi_fade * ecl_dim;
        // Crepúsculo náutico/oposto ao poente: mantém azul-escuro profundo em vez de marrom ou roxo.
        if (sun.z < -0.025) {
            let anti_sun = clamp(0.5 - 0.5 * dot(normalize(vec2<f32>(dir.x, dir.y) + vec2<f32>(1e-5, 0.0)), normalize(vec2<f32>(sun.x, sun.y) + vec2<f32>(1e-5, 0.0))), 0.0, 1.0);
            let k_twi = smoothstep(-0.025, -0.075, sun.z) * anti_sun + smoothstep(-0.06, -0.15, sun.z) * (1.0 - anti_sun);
            let s_lum = dot(sky_rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
            let up_blue = smoothstep(0.005, 0.045, max(dir.z, 0.0));
            sky_rgb = mix(sky_rgb, s_lum * vec3<f32>(0.08, 0.32, 1.24) * 0.62, 0.98 * k_twi * mix(0.65, 1.0, up_blue));
        }
        if (obsc > 0.88) {
            let ecl_lum = dot(sky_rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
            sky_rgb = mix(sky_rgb, ecl_lum * vec3<f32>(0.30, 0.50, 1.25), 0.75 * smoothstep(0.88, 1.0, obsc));
            let ecl_hor = (1.0 - smoothstep(0.0, 0.24, max(dir.z, 0.0))) * smoothstep(0.88, 1.0, obsc);
            sky_rgb += vec3<f32>(2.4, 0.95, 0.28) * (ecl_hor * smoothstep(-0.02, 0.05, dir.z));
        }
        sky_rgb += night_sky_radiance(dir, sun);
    }
    let moon = moon_disk_eval(dir);
    let sky_lum = dot(sky_rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let stars = star_field(dir, sky_lum, moon.a);
    let radiance = sky_rgb + stars + moon.rgb + sun_disk(dir);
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
    var sky_rgb: vec3<f32>;
    if (sky.sun_dir.w > 0.5) {
        sky_rgb = sample_nishita(dir, sun);
    } else {
        sky_rgb = sky_radiance(clamp(sun.z, -1.0, 1.0), dir.z, dot(dir, sun));
    }
    sky_rgb = sunset_warmth_impl(layered_zenith(sky_rgb, dir, sun), dir, sun, true);
    if (astro.night_params.w > 0.5) {
        let twi_fade = smoothstep(-0.14, -0.02, sun.z);
        let obsc = clamp(astro.eclipse_extra.y, 0.0, 1.0);
        let ecl_dim = select(1.0, max(1.0 - 0.99984 * pow(obsc, 1.35), 0.00016), obsc > 0.001);
        sky_rgb *= twi_fade * ecl_dim;
        if (sun.z < -0.025) {
            let k_twi = smoothstep(-0.025, -0.10, sun.z);
            let s_lum = dot(sky_rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
            sky_rgb = mix(sky_rgb, s_lum * vec3<f32>(0.12, 0.34, 1.15) * 0.45, 0.95 * k_twi);
        }
        sky_rgb += night_sky_radiance(dir, sun);
    }
    let radiance = sky_rgb * sky.geometry.w;
    return vec4<f32>(min(radiance, vec3<f32>(65504.0)), 1.0);
}
