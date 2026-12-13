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

@group(0) @binding(0) var<uniform> sky: SkyFrame;
@group(1) @binding(0) var rayleigh_lut: texture_2d_array<f32>;
@group(1) @binding(1) var mie_lut: texture_2d_array<f32>;
@group(1) @binding(2) var sky_multi_lut: texture_2d_array<f32>;
@group(1) @binding(3) var transmittance_tex: texture_2d<f32>;
@group(1) @binding(4) var lut_sampler: sampler;
@group(1) @binding(5) var nishita_tex: texture_2d<f32>;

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
    // Em dia limpo no céu em camadas, reduz suavemente a névoa esbranquiçada de múltiplo espalhamento no alto.
    let clean = select(0.0, clamp((1.0 - look.x) / 0.75, 0.0, 1.0), look.z > 0.5);
    let multi_k = 1.0 - 0.30 * clean * smoothstep(0.10, 0.65, mu) * smoothstep(0.10, 0.30, mu_s);
    return (rayleigh * phase_rayleigh(nu) + mie * phase_mie(nu) * look.x + multi_raw * multi_k) * LUT_HDR_SCALE;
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

// Zênite do céu em camadas mais azul e saturado em dia limpo com o sol alto (o pôr do sol não muda).
fn layered_zenith(rgb: vec3<f32>, dir: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    let look = sky_look();
    if (look.z < 0.5) {
        return rgb;
    }
    let clean = clamp((1.2 - look.x) / 0.95, 0.0, 1.0);
    let w = smoothstep(0.08, 0.68, dir.z) * smoothstep(0.12, 0.32, sun.z) * (0.45 + 0.55 * clean);
    // Tira o excesso esbranquiçado/ciano para um azul cerúleo/cobalto vivo como nas fotos de dia limpo.
    let tuned = rgb * vec3<f32>(0.82, 0.92, 1.12);
    let lum = dot(tuned, vec3<f32>(0.2126, 0.7152, 0.0722));
    let sat = vec3<f32>(lum) + (tuned - vec3<f32>(lum)) * (1.38 + 0.25 * clean);
    return mix(rgb, max(sat, vec3<f32>(0.0)) * 0.76, 0.85 * w);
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

/// Disco solar físico (`E_c · T_sun / Ω`) com limbo escurecido, borda suavizada em ~0,02° e aréola circunsolar.
fn sun_disk(dir: vec3<f32>) -> vec3<f32> {
    let sun = normalize(sky.sun_dir.xyz);
    let radius = sky.geometry.x;
    // Ângulo ao centro do sol sem o erro de `acos` perto de 0: `θ = 2·asin(|d − s| / 2)`.
    let theta = 2.0 * asin(clamp(0.5 * length(dir - sun), 0.0, 1.0));
    let omega = PI * radius * radius;
    let t = sun_transmittance(clamp(sun.z, -1.0, 1.0));
    let base = sun_illuminance() * t / omega;
    let x = theta / radius;
    var level = 0.0;
    if (x < 1.0) {
        let mu = sqrt(max(1.0 - x * x, 0.0));
        let limb = (1.0 - SUN_LIMB_U * (1.0 - mu)) / (1.0 - SUN_LIMB_U / 3.0);
        // Borda suave (~0,02°, 9 % do raio) em vez de um degrau.
        let edge = 1.0 - smoothstep(0.91, 1.0, x);
        level = limb * edge;
    }
    if (x >= 1.0 && x < SUN_AUREOLE_RANGE) {
        // Fecha em zero no alcance máximo para não deixar degrau.
        level = SUN_AUREOLE_EDGE * pow(1.0 / x, SUN_AUREOLE_POWER) * (1.0 - smoothstep(0.7 * SUN_AUREOLE_RANGE, SUN_AUREOLE_RANGE, x));
    }
    return base * level;
}

// 0.2.9 — pôr/nascer do sol: horizonte dourado/âmbar e céu alto com faixas saturadas laranja/vermelho,
// transitando para púrpura/azul crepuscular limpo (sem mistura cinza-oliva no lado oposto ao sol).
// Só atua com o sol abaixo de ~11° no céu em camadas (meio-dia e céu de sempre intocados).
fn sunset_warmth(rgb: vec3<f32>, dir: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    // Só no céu em camadas: projetos com o céu de sempre ficam bit a bit iguais.
    if (sky_look().z < 0.5) {
        return rgb;
    }
    let low = 1.0 - smoothstep(-0.02, 0.20, sun.z);
    let night = smoothstep(-0.12, -0.04, sun.z);
    let k_sun = low * night;
    if (k_sun <= 0.0) {
        return rgb;
    }
    let toward = 0.5 + 0.5 * dot(normalize(vec2<f32>(dir.x, dir.y) + vec2<f32>(1e-5, 0.0)), normalize(vec2<f32>(sun.x, sun.y) + vec2<f32>(1e-5, 0.0)));
    let h = max(dir.z, 0.0);
    // Faixas horizontais sutis de espalhamento no céu crepuscular voltado ao sol (evita fundo liso ou lavado).
    let strata = 1.0 + 0.14 * sin(h * 34.0 + toward * 2.2) * exp(-h * 3.2) * (0.35 + 0.65 * toward);
    // Do lado oposto ao sol, neutraliza o excesso de verde do Rayleigh antes de aquecer, evitando faixa oliva.
    let lum = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let clean_base = vec3<f32>(rgb.r, min(rgb.g, mix(rgb.g, rgb.b * 0.86 + rgb.r * 0.14, k_sun * 0.75)), rgb.b);
    // Paleta solar: âmbar vivo no horizonte -> laranja-vermelho saturado a 15–40° -> laranja-rosado limpo no alto (sem arroxeado/acinzentado).
    let warm_hor = vec3<f32>(2.45, 0.86, 0.14);
    let warm_mid = vec3<f32>(2.55, 0.52, 0.20);
    let warm_hi = mix(vec3<f32>(1.78, 0.56, 0.42), vec3<f32>(2.32, 0.54, 0.36), toward);
    let hue_solar = mix(mix(warm_hor, warm_mid, smoothstep(0.02, 0.24, h)), warm_hi, smoothstep(0.24, 0.78, h));
    // Lado oposto ao sol: pêssego-dourado baixo transitando para azul crepuscular limpo sem oliva nem roxo pesado.
    let hue_anti = mix(vec3<f32>(1.72, 0.72, 0.46), vec3<f32>(0.82, 0.62, 1.10), smoothstep(0.04, 0.42, h));
    let hue = mix(hue_anti, hue_solar, smoothstep(0.05, 0.70, toward));
    let band = 1.0 - 0.14 * smoothstep(0.0, mix(0.75, 1.25, toward), h);
    let k = k_sun * band * mix(0.78, 1.0, toward);
    // Faixas horizontais de brilho quente voltadas ao sol sem escurecer nem acinzentar o alto a 45°.
    let glow_band = 1.0 + 0.32 * k_sun * pow(toward, 1.3) * smoothstep(0.03, 0.20, h) * (1.0 - smoothstep(0.35, 0.72, h));
    let zenith_deep = mix(1.0, 0.88, k_sun * smoothstep(0.42, 0.88, h));
    return mix(clean_base, lum * hue * strata * glow_band * zenith_deep, 0.96 * k);
}

// 0.2.9 — luz do céu na cena (só a captura do IBL): no poente o céu inteiro banha a cena de luz dourada,
// não só a faixa do horizonte. Mesmo portão do `sunset_warmth` (céu em camadas, sol abaixo de ~13°).
fn ibl_sunset_tint(rgb: vec3<f32>, sun: vec3<f32>) -> vec3<f32> {
    if (sky_look().z < 0.5) {
        return rgb;
    }
    let k = (1.0 - smoothstep(0.017, 0.225, sun.z)) * smoothstep(-0.12, -0.04, sun.z);
    if (k <= 0.0) {
        return rgb;
    }
    let lum = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    return mix(rgb, lum * vec3<f32>(1.92, 1.04, 0.22), 0.80 * k);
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
    let radiance = sky_rgb + sun_disk(dir);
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
    sky_rgb = ibl_sunset_tint(sunset_warmth(layered_zenith(sky_rgb, dir, sun), dir, sun), sun);
    let radiance = sky_rgb * sky.geometry.w;
    return vec4<f32>(min(radiance, vec3<f32>(65504.0)), 1.0);
}
