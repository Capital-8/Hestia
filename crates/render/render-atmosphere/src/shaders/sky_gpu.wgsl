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
    visual_scales: vec4<f32>,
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
    // Horizonte diurno suave e azul celeste natural, evitando faixa plana ciano no horizonte.
    let morning_sun = smoothstep(0.45, 0.68, sun.z);
    let w_low = smoothstep(-0.04, 0.02, dir.z) * (1.0 - smoothstep(0.14, 0.44, dir.z)) * sun_ok;
    let l_low = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let hor_clean = mix(rgb * vec3<f32>(0.76, 0.92, 1.24), l_low * vec3<f32>(0.68, 0.94, 1.38), 0.52 + 0.18 * morning_sun);
    let base = mix(rgb, hor_clean, mix(0.58, 0.76, morning_sun) * w_low);
    // Zênite e faixa média diurna: azul cerúleo natural preservando o gradiente atmosférico.
    let w = smoothstep(0.08, 0.62, dir.z) * sun_ok;
    let tuned = base * vec3<f32>(0.80, 0.94, 1.15);
    let lum = dot(tuned, vec3<f32>(0.2126, 0.7152, 0.0722));
    let sat = vec3<f32>(lum) + (tuned - vec3<f32>(lum)) * (1.34 + 0.20 * clean);
    return mix(base, max(sat, vec3<f32>(0.0)) * 0.84, 0.82 * w);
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

/// Distância angular normalizada `(r_disk, px, py)` no plano tangente da Lua para um raio angular dado.
fn moon_disk_coords_radius(dir: vec3<f32>, moon_r: f32) -> vec3<f32> {
    let moon_d = normalize(astro.moon_dir_rad.xyz);
    if (moon_r <= 0.0 || dot(dir, moon_d) < 0.94) {
        return vec3<f32>(100.0, 0.0, 0.0);
    }
    let dv = flatten_offset_horiz(dir, moon_d, astro.moon_right_flat.w);
    let px = dot(dv, astro.moon_right_flat.xyz) / moon_r;
    let py = dot(dv, astro.moon_up_phase.xyz) / moon_r;
    return vec3<f32>(sqrt(px * px + py * py), px, py);
}

/// Distância angular normalizada `(r_disk, px, py)` no plano tangente do disco visual da Lua.
fn moon_disk_coords(dir: vec3<f32>) -> vec3<f32> {
    return moon_disk_coords_radius(dir, astro.moon_dir_rad.w);
}

fn sample_moon_trilinear(tex: texture_2d<f32>, uv: vec2<f32>, lod: f32) -> vec4<f32> {
    let l0 = floor(lod);
    let l1 = min(l0 + 1.0, 8.0);
    let frac = lod - l0;
    let c0 = textureSampleLevel(tex, lut_sampler, uv, l0);
    let c1 = textureSampleLevel(tex, lut_sampler, uv, l1);
    return mix(c0, c1, frac);
}

/// Disco solar visual (`radius_phys * sun_scale`) com fluxo integrado conservado, escurecimento cromático
/// de limbo e aréola/coroa ancoradas estritamente no raio físico 1×.
fn sun_disk(dir: vec3<f32>) -> vec3<f32> {
    let astro_on = astro.night_params.w > 0.5;
    let sun = select(normalize(sky.sun_dir.xyz), normalize(astro.sun_true_rad.xyz), astro_on && astro.sun_true_rad.w > 0.0);
    let radius_phys = select(sky.geometry.x, astro.sun_true_rad.w, astro_on && astro.sun_true_rad.w > 0.0);
    let sun_scale = select(1.0, max(astro.visual_scales.y, 1.0), astro_on);
    let radius_vis = radius_phys * sun_scale;
    let flatten = select(1.0, astro.eclipse_extra.z, astro_on);
    let near_sun = dot(dir, sun) > 0.94;
    let dv_flat = select(dir - sun * dot(dir, sun), flatten_offset_horiz(dir, sun, flatten), near_sun && flatten < 0.999);
    // Ângulo ao centro do sol sem o erro de `acos` perto de 0: `θ = 2·asin(|d − s| / 2)` (ou achatado perto do disco).
    let theta_sph = 2.0 * asin(clamp(0.5 * length(dir - sun), 0.0, 1.0));
    let theta = select(theta_sph, length(dv_flat), near_sun && flatten < 0.999);
    let omega_phys = PI * radius_phys * radius_phys;
    let t = sun_transmittance(clamp(sun.z, -1.0, 1.0));
    // Mantém o fluxo do disco idêntico mesmo com disco ampliado (incluindo teto f16, preservando bloom/exposição).
    let max_disk_cd = 65504.0 / 7.5e-5;
    let base_phys = sun_illuminance() * t / omega_phys;
    let disk_scale_k = sun_scale * sun_scale;
    var base_disk = select(base_phys, min(base_phys, vec3<f32>(max_disk_cd)) / disk_scale_k, sun_scale > 1.001);
    let exp_gain = sky.geometry.w;
    if (sun_scale > 1.001 && exp_gain > 0.0) {
        let base_lum = max(dot(base_disk, vec3<f32>(0.2126, 0.7152, 0.0722)), 1e-6);
        let post_lum = base_lum * 7.5e-5 * exp_gain;
        // Só no disco ampliado (>1×): ancora o centro em ~5,2 pós-exposição para centro luminoso e limbo quente sem chapar branco.
        let own_base = base_disk * (5.2 / max(post_lum, 1e-6));
        let blend_scale = smoothstep(1.0, 1.5, sun_scale);
        base_disk = mix(base_disk, own_base, blend_scale);
    }
    let x_vis = theta / max(radius_vis, 1e-5);
    let x_phys = theta / max(radius_phys, 1e-5);
    var disk_rgb = vec3<f32>(0.0);
    if (x_vis < 1.0) {
        let mu = sqrt(max(1.0 - x_vis * x_vis, 0.0));
        // Escurecimento de limbo cromático realista (mais vermelho na borda) para disco solar ampliado ou 1×.
        let u_rgb = mix(vec3<f32>(SUN_LIMB_U), vec3<f32>(0.55, 0.80, 0.96), smoothstep(1.0, 2.0, sun_scale));
        let mu_eff = mix(mu, pow(mu, 0.85), smoothstep(1.0, 2.0, sun_scale));
        let limb_rgb = (vec3<f32>(1.0) - u_rgb * (1.0 - mu_eff)) / (vec3<f32>(1.0) - u_rgb / 3.0);
        let edge = 1.0 - smoothstep(0.91, 1.0, x_vis);
        disk_rgb = base_disk * limb_rgb * edge;
    }
    let obsc = select(0.0, clamp(astro.eclipse_extra.y, 0.0, 1.0), astro_on);
    var halo_rgb = vec3<f32>(0.0);
    if (x_phys >= 1.0 && x_phys < SUN_AUREOLE_RANGE && x_vis >= 1.0) {
        let unc = clamp(1.0 - obsc, 0.0, 1.0);
        let level_halo = unc * SUN_AUREOLE_EDGE * pow(1.0 / x_phys, SUN_AUREOLE_POWER) * (1.0 - smoothstep(0.7 * SUN_AUREOLE_RANGE, SUN_AUREOLE_RANGE, x_phys));
        halo_rgb = base_phys * level_halo;
    }
    var unoccluded = 1.0;
    var corona = vec3<f32>(0.0);
    let moon_phys_r = select(astro.moon_dir_rad.w, astro.visual_scales.z, astro.visual_scales.z > 0.0);
    if (astro_on && moon_phys_r > 0.0 && dot(dir, normalize(astro.moon_dir_rad.xyz)) > 0.96) {
        let mc = moon_disk_coords_radius(dir, moon_phys_r);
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
    let occ_disk = select(1.0, unoccluded, sun_scale <= 1.001);
    return (disk_rgb * occ_disk + halo_rgb * unoccluded + corona) * hor_fade;
}

/// Renderiza o disco lunar completo (albedo, relevo em espaço tangente, fotometria de regolito, luz cinérea e eclipses) + máscara em `a`.
fn moon_disk_eval(dir: vec3<f32>, aa_hint: f32, px_norm: f32) -> vec4<f32> {
    if (astro.night_params.w < 0.5 || astro.moon_dir_rad.w <= 0.0) {
        return vec4<f32>(0.0);
    }
    let mc = moon_disk_coords(dir);
    if (mc.x > 1.015 + aa_hint) {
        return vec4<f32>(0.0);
    }
    let disk_mask = 1.0 - smoothstep(1.0 - aa_hint, 1.0 + aa_hint * 0.5, mc.x);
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
    let tex_w = f32(textureDimensions(moon_albedo_tex).x);
    let texels_per_px = tex_w * (px_norm / TAU);
    let mip_lod = clamp(log2(max(texels_per_px, 1.0)) - 0.75, 0.0, 5.0);
    let nm_lod = max(mip_lod - 0.85, 0.0);
    let albedo = sample_moon_trilinear(moon_albedo_tex, uv, mip_lod).rgb;
    let nm_rgba = sample_moon_trilinear(moon_normal_tex, uv, nm_lod);
    let nm = nm_rgba.xyz * 2.0 - vec3<f32>(1.0);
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
    // Sombreamento próprio pelo mapa de altura ao redor do terminador com o mapa HD carregado (> 1×).
    var relief_shadow = 1.0;
    if (tex_w > 1500.0 && astro.visual_scales.x > 1.001 && mu_i_smooth > -0.015 && mu_i_smooth < 0.55) {
        let h0 = nm_rgba.a;
        let s_u = dot(sun_d, t_vec);
        let s_v = dot(sun_d, b_vec);
        let s_n = max(mu_i_smooth, 0.045);
        let dir_uv = vec2<f32>(s_u / TAU, -s_v / PI);
        let dir_len = max(length(dir_uv), 1e-6);
        let step_uv = dir_uv * min(0.0024 / 6.0 / dir_len, 0.00035 / s_n);
        let slope_k = s_n * 4.8;
        var occ = 0.0;
        for (var si = 1u; si <= 6u; si = si + 1u) {
            let suv = uv + step_uv * f32(si);
            let sh = sample_moon_trilinear(moon_normal_tex, suv, nm_lod).a;
            let dh = (sh - h0) - slope_k * (f32(si) / 6.0);
            occ = max(occ, smoothstep(0.012, 0.16, dh));
        }
        let edge_fade = smoothstep(-0.005, 0.055, mu_i_smooth) * (1.0 - smoothstep(0.18, 0.52, mu_i_smooth));
        relief_shadow = 1.0 - 0.80 * occ * edge_fade;
    }
    let mu_i = max(mu_i_bump, 0.0) * geom_term * relief_shadow;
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

    var solar_lit = albedo * regolith * MOON_SURFACE_BASE * eclipse_rgb;
    var earthshine = albedo * vec3<f32>(0.74, 0.92, 1.28) * (2.2 * astro.night_params.z * (0.65 + 0.35 * pz));
    let moon_exp_gain = sky.geometry.w;
    if (moon_exp_gain > 0.0) {
        let to_post = 7.5e-5 * moon_i * moon_exp_gain;
        let lit_peak_post = 0.22 * MOON_SURFACE_BASE * max(max(eclipse_rgb.r, eclipse_rgb.g), eclipse_rgb.b) * to_post;
        if (lit_peak_post > 1.25) {
            // Compressão tonal própria da face iluminada à noite (sem alterar a luz nem eclipses/lua diurna): preserva mares e crateras no disco ampliado.
            let target_peak = 1.25 + 0.55 * (1.0 - exp(-(lit_peak_post - 1.25) * 0.14));
            solar_lit *= target_peak / lit_peak_post;
            let es_peak_post = 0.22 * 2.2 * astro.night_params.z * to_post;
            if (es_peak_post > 0.22 * target_peak) {
                earthshine *= (0.22 * target_peak) / es_peak_post;
            }
        }
    }
    // Oculta atrás do horizonte e atenua com a transmitância atmosférica do caminho até o olho + faixa diferencial de extinção no horizonte.
    let hor_occ = smoothstep(-0.006, 0.003, dir.z);
    let t_moon = sun_transmittance(clamp(dir.z, -0.02, 1.0));
    let hor_ext = exp(-vec3<f32>(0.12, 0.34, 0.72) * (1.0 / max(dir.z * 32.0 + 0.14, 0.14) - 0.12) * (1.0 - smoothstep(0.0, 0.12, dir.z)));
    let rad = (solar_lit + earthshine) * moon_i * t_moon * hor_ext * hor_occ * disk_mask;
    return vec4<f32>(rad, disk_mask * hor_occ);
}

struct NightSkySplit {
    atmos: vec3<f32>,
    moon_halo: vec3<f32>,
};

/// Espalhamento atmosférico noturno alimentado pela Lua + penumbra terrestre sem lua, separado do brilho circunlunar.
/// `neutral_ibl = true` (usado no mapa octaédrico de iluminação indireta) mantém a luz lunar ambiente neutra para não azular paredes claras.
fn night_sky_radiance_split(dir: vec3<f32>, sun: vec3<f32>, neutral_ibl: bool) -> NightSkySplit {
    if (astro.night_params.w < 0.5) {
        return NightSkySplit(vec3<f32>(0.0), vec3<f32>(0.0));
    }
    var out = vec3<f32>(0.0);
    var halo_out = vec3<f32>(0.0);
    let moon_d = normalize(astro.moon_dir_rad.xyz);
    let moon_lux = astro.night_params.x;
    let moon_scale = moon_lux / SUN_TOA_ILLUMINANCE_LUX;
    let moon_gate = smoothstep(-0.18, 0.02, moon_d.z);
    if (astro.moon_dir_rad.w > 0.0 && moon_scale > 0.0 && moon_gate > 0.0) {
        let mu_m = clamp(moon_d.z, MU_S_MIN, 1.0);
        let elev_k = smoothstep(0.03, 0.55, max(dir.z, 0.0));
        let sky_grad_col = select(
            mix(vec3<f32>(0.68, 0.80, 1.02), vec3<f32>(0.42, 0.56, 0.92), elev_k) * mix(1.10, 0.55, elev_k),
            mix(vec3<f32>(0.94, 0.96, 1.00), vec3<f32>(0.88, 0.91, 0.96), elev_k) * mix(1.05, 0.70, elev_k),
            neutral_ibl,
        );
        let m_scat = sky_radiance(mu_m, dir.z, dot(dir, moon_d)) * (moon_scale * moon_gate * 1.15) * sky_grad_col;
        out += m_scat;
        let blue_vis = mix(vec3<f32>(0.016, 0.022, 0.034), vec3<f32>(0.008, 0.012, 0.021), elev_k);
        let blue_ibl = mix(vec3<f32>(0.012, 0.013, 0.015), vec3<f32>(0.006, 0.007, 0.008), elev_k);
        let night_ground_haze = smoothstep(-0.14, 0.06, dir.z);
        let moon_blue_fill = select(blue_vis, blue_ibl, neutral_ibl) * clamp(moon_lux / 0.27, 0.0, 1.5) * mix(0.18, 1.0, night_ground_haze);
        out += moon_blue_fill * moon_gate;
        // Faixa sutil de extinção perto do horizonte sem criar degrau visível em dir.z = 0.
        let low_m = 1.0 - smoothstep(0.0, 0.16, max(moon_d.z, 0.0));
        let twi_haze = smoothstep(-0.18, -0.04, sun.z) * (1.0 - smoothstep(-0.01, 0.06, sun.z));
        let ext_band = exp(-max(dir.z, 0.0) * 90.0) * smoothstep(-0.04, 0.01, dir.z) * low_m;
        let forward_m = pow(max(dot(dir, moon_d), 0.0), 4.0);
        let hor_red = mix(vec3<f32>(0.18, 0.10, 0.12), vec3<f32>(0.42, 0.13, 0.06), forward_m);
        out += hor_red * (ext_band * (0.16 + 0.90 * twi_haze) * moon_gate);
        let twi_blue = vec3<f32>(0.025, 0.080, 0.240) * smoothstep(-0.04, 0.032, dir.z) * twi_haze * low_m;
        out += twi_blue * moon_gate;
        // Auréola circunlunar sutil fixa ao tamanho físico real 1× (sem pontas nem lavagem de céu).
        let moon_phys_r = select(astro.moon_dir_rad.w, astro.visual_scales.z, astro.visual_scales.z > 0.0);
        let mc = moon_disk_coords_radius(dir, moon_phys_r);
        let halo_r = select(
            2.0 * asin(clamp(0.5 * length(dir - moon_d), 0.0, 1.0)) / max(moon_phys_r, 1e-4),
            mc.x,
            dot(dir, moon_d) > 0.94,
        );
        let halo_scale = clamp(moon_lux / 0.278, 0.0, 1.5);
        if (halo_r > 0.96 && halo_r < 8.0 && halo_scale > 1e-4) {
            let t_m = sun_transmittance(clamp(moon_d.z, -0.02, 1.0));
            let base_m = (MOON_SURFACE_BASE * 0.0016 * halo_scale) * t_m * vec3<f32>(0.96, 0.97, 1.00);
            let halo = 0.012 * exp(-max(halo_r - 1.0, 0.0) * 2.6) * exp(-max(halo_r - 1.0, 0.0) * 4.4) * smoothstep(0.96, 1.04, halo_r) * (1.0 - smoothstep(1.6, 2.6, halo_r));
            halo_out = base_m * halo * moon_gate;
        }
    }
    // Luminescência atmosférica noturna residual com transição contínua no horizonte (sem faixa de mar).
    let night_gate = smoothstep(-0.02, -0.16, sun.z);
    let hor_up = mix(0.28, 1.0, smoothstep(-0.12, 0.05, dir.z));
    let elev_air = smoothstep(0.02, 0.55, max(dir.z, 0.0));
    let airglow_vis = mix(vec3<f32>(0.068, 0.092, 0.145), vec3<f32>(0.036, 0.054, 0.092), elev_air);
    let airglow_col = select(airglow_vis, vec3<f32>(0.052, 0.058, 0.068), neutral_ibl);
    out += airglow_col * (night_gate * hor_up);
    if (dir.z < 0.0) {
        out *= mix(1.0, 0.35, smoothstep(0.0, -0.18, dir.z));
    }
    return NightSkySplit(out, halo_out);
}

fn night_sky_radiance(dir: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    let s = night_sky_radiance_split(dir, sun, true);
    return s.atmos + s.moon_halo;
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
    let r = mix(0.024, 0.050, fract(rnd.x * 13.7));
    if (d > r * 2.2) {
        return vec3<f32>(0.0);
    }
    let profile = exp(-(d * d) / (r * r * 0.34));
    let mag = pow(fract(rnd.y * 19.3), 2.8);
    let tint_k = fract(rnd.z * 23.1);
    let col = mix(vec3<f32>(0.78, 0.88, 1.20), vec3<f32>(1.18, 0.96, 0.74), tint_k);
    return col * (profile * (0.04 + 0.96 * mag) * amp);
}

/// Campo estelar pontual procedural (apenas em `fs_sky`, suprimido pelo disco da Lua e pelo céu diurno).
fn star_field(dir: vec3<f32>, sky_lum: f32, moon_mask: f32) -> vec3<f32> {
    let star_b = astro.night_params.y;
    if (astro.night_params.w < 0.5 || star_b <= 0.0 || moon_mask > 0.98) {
        return vec3<f32>(0.0);
    }
    let vis = (1.0 - smoothstep(0.03, 0.25, sky_lum)) * smoothstep(0.0, 0.05, dir.z) * (1.0 - moon_mask);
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
    var s = star_layer(uv01, face, 88.0, 1u, 0.20, 5.0);
    s += star_layer(uv01, face, 180.0, 2u, 0.28 + 0.14 * galactic, 2.0);
    s += star_layer(uv01, face, 350.0, 3u, 0.22 + 0.24 * galactic, 0.65);
    let t_star = sun_transmittance(clamp(dir.z, 0.01, 1.0));
    return s * (vis * star_b) * t_star;
}

// Poente e crepúsculo fotograficamente equilibrados: ouro/damasco no horizonte solar, rosa/coral suave
// na faixa média, azul-índigo limpo no zênite e faixa anti-solar rosada natural.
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
    let octa_gate = select(1.0, 0.14 * (1.0 - smoothstep(0.03, 0.22, h)) * dome_gate, is_octa);
    let k_sun = k_sky * octa_gate;
    let twi_zone = twilight_horizon * (1.0 - dome_gate) * select(1.0, 0.10, is_octa);
    let rgb_twi = mix(rgb, lum * vec3<f32>(1.45, 0.86, 0.52), 0.52 * twi_zone);
    let rgb_clean = vec3<f32>(rgb_twi.r, min(rgb_twi.g, mix(rgb_twi.g, rgb_twi.b * 0.90 + rgb_twi.r * 0.10, (1.0 - dome_gate) * 0.55)), rgb_twi.b);
    if (k_sun <= 0.0) {
        return rgb_clean;
    }
    let clean_base = vec3<f32>(rgb_clean.r, min(rgb_clean.g, mix(rgb_clean.g, rgb_clean.b * 0.88 + rgb_clean.r * 0.12, k_sun * 0.55)), rgb_clean.b);
    let warm_hor = vec3<f32>(1.32, 0.98, 0.70);
    let warm_mid = vec3<f32>(1.22, 0.94, 0.76);
    let warm_hi = mix(vec3<f32>(0.50, 0.64, 1.12), vec3<f32>(0.76, 0.62, 0.86), pow(toward, 1.5));
    let hue_solar = mix(mix(warm_hor, warm_mid, smoothstep(0.0, 0.28, h)), warm_hi, smoothstep(0.20, 0.60, h));
    let hue_anti = mix(vec3<f32>(1.26, 0.86, 0.74), vec3<f32>(0.44, 0.58, 1.12), smoothstep(0.04, 0.36, h));
    let hue = mix(hue_anti, hue_solar, smoothstep(0.12, 0.72, toward));
    let k = k_sun * (1.0 - 0.18 * smoothstep(0.20, 0.80, h)) * mix(0.68, 0.94, toward);
    let glow_band = 1.0 + 0.08 * k_sun * pow(toward, 1.4) * (1.0 - smoothstep(0.06, 0.34, h));
    let zenith_deep = mix(1.0, 0.82, k_sun * smoothstep(0.35, 0.85, h));
    return mix(clean_base, lum * hue * glow_band * zenith_deep, 0.38 * k);
}

fn sunset_warmth(rgb: vec3<f32>, dir: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    return sunset_warmth_impl(rgb, dir, sun, false);
}

// Luz do céu na cena: sem tingimento extra para manter interiores e brancos equilibrados.
fn ibl_sunset_tint(rgb: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    let _unused = sun.z;
    return rgb;
}

// Céu exibido (sem disco solar/lunar nem estrelas): a tela (`fs_sky`) e o mapa do céu visto por vidros e
// espelhos (`fs_sky_seen`) usam esta MESMA função, para o reflexo ter a cor do céu que aparece na imagem.
struct SkySeen {
    rgb: vec3<f32>,
    moon_halo: vec3<f32>,
};

fn sky_seen_radiance(dir: vec3<f32>, sun: vec3<f32>) -> SkySeen {
    let below_day = dir.z < 0.0 && sun.z > -0.04;
    let eval_dir = select(dir, normalize(vec3<f32>(dir.x, dir.y, 0.004)), below_day);
    var sky_rgb: vec3<f32>;
    if (sky.sun_dir.w > 0.5) {
        sky_rgb = sample_nishita(eval_dir, sun);
    } else {
        sky_rgb = sky_radiance(clamp(sun.z, -1.0, 1.0), eval_dir.z, dot(eval_dir, sun));
    }
    sky_rgb = sunset_warmth(layered_zenith(sky_rgb, eval_dir, sun), eval_dir, sun);
    sky_rgb = sky_boost(sky_rgb, sun);
    if (sky.sun_dir.w > 0.5 || sky_look().z > 0.5) {
        let hor_soft = 1.0 - smoothstep(0.0, 0.11, max(eval_dir.z, 0.0));
        let hor_l = dot(sky_rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        sky_rgb = mix(sky_rgb, vec3<f32>(hor_l) * vec3<f32>(1.01, 0.99, 0.96), 0.58 * hor_soft);
    }
    if (below_day) {
        let down_t = smoothstep(0.0, -0.06, dir.z);
        let l_haze = dot(sky_rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        sky_rgb = mix(sky_rgb, vec3<f32>(l_haze) * 0.5 + sky_rgb * 0.5, 0.5 * down_t);
        sky_rgb *= mix(1.0, 0.42, smoothstep(0.0, -0.20, dir.z));
    }
    var moon_halo = vec3<f32>(0.0);
    if (astro.night_params.w > 0.5) {
        let sun_dep_deg = max(-asin(clamp(sun.z, -1.0, 1.0)) * 57.29578 - 1.0, 0.0);
        let t_n = clamp(sun_dep_deg / 11.0, 0.0, 1.0);
        let r_night = t_n * t_n * (3.0 - 2.0 * t_n);
        let ref_pre = exp2(9.85 * r_night);
        let twi_fade = clamp(pow(max(1.0 - r_night, 0.0), 0.75) / ref_pre, 0.0, 1.0);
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
        let night_split = night_sky_radiance_split(dir, sun, false);
        sky_rgb += night_split.atmos;
        moon_halo = night_split.moon_halo;
    }
    return SkySeen(sky_rgb, moon_halo);
}

@fragment
fn fs_sky(in: VsOut) -> @location(0) vec4<f32> {
    let dir = sky_direction(in.position.xy);
    let moon_px_norm = length(fwidth(dir)) / max(astro.moon_dir_rad.w, 1e-4);
    let moon_aa = clamp(moon_px_norm * 0.75, 0.012, 0.14);
    let sun = normalize(sky.sun_dir.xyz);
    let seen = sky_seen_radiance(dir, sun);
    let sky_rgb = seen.rgb;
    let moon_halo = seen.moon_halo;
    let moon = moon_disk_eval(dir, moon_aa, moon_px_norm);
    let sky_lum = dot(sky_rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let stars = star_field(dir, sky_lum, moon.a);
    let celestial = stars + moon.rgb + moon_halo + sun_disk(dir);
    let radiance = sky_rgb + celestial;
    let l_tot = dot(radiance, vec3<f32>(0.2126, 0.7152, 0.0722));
    let l_cel = dot(celestial, vec3<f32>(0.2126, 0.7152, 0.0722));
    let cel_frac = select(0.0, clamp(l_cel / l_tot, 0.0, 1.0), l_tot > 1e-12);
    return vec4<f32>(radiance, cel_frac);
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
        let sun_dep_deg = max(-asin(clamp(sun.z, -1.0, 1.0)) * 57.29578 - 1.0, 0.0);
        let t_n = clamp(sun_dep_deg / 11.0, 0.0, 1.0);
        let r_night = t_n * t_n * (3.0 - 2.0 * t_n);
        let ref_pre = exp2(9.85 * r_night);
        let twi_fade = clamp(pow(max(1.0 - r_night, 0.0), 0.75) / ref_pre, 0.0, 1.0);
        let obsc = clamp(astro.eclipse_extra.y, 0.0, 1.0);
        let ecl_dim = select(1.0, max(1.0 - 0.9985 * pow(obsc, 1.35), 0.0015), obsc > 0.001);
        sky_rgb *= twi_fade * ecl_dim;
        sky_rgb += night_sky_radiance(dir, sun);
    }
    let radiance = sky_rgb * sky.geometry.w;
    return vec4<f32>(min(radiance, vec3<f32>(65504.0)), 1.0);
}

// Mapa do céu visto: hemisfério superior em octaedro (mesma parametrização do cache de nuvens,
// `clouds_cache::direction_to_uv`), radiância exibida já na escala do raster (`sky.geometry.w`).
// Alimenta só reflexo especular e transmissão de vidro; a luz difusa continua no `fs_sky_octa`.
@fragment
fn fs_sky_seen(in: VsOut) -> @location(0) vec4<f32> {
    let uv = in.position.xy * sky.screen.zw;
    let ab = uv * 2.0 - vec2<f32>(1.0);
    let o = vec2<f32>(0.5 * (ab.x + ab.y), 0.5 * (ab.x - ab.y));
    let dir = normalize(vec3<f32>(o, max(1.0 - abs(o.x) - abs(o.y), 1e-4)));
    let seen = sky_seen_radiance(dir, normalize(sky.sun_dir.xyz));
    let radiance = (seen.rgb + seen.moon_halo) * sky.geometry.w;
    return vec4<f32>(clamp(radiance, vec3<f32>(0.0), vec3<f32>(65504.0)), 1.0);
}
