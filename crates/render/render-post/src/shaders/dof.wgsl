// DOF da ficha W13b (`SPEC-POST-AA-LENTE §3.2–§3.6`). Cinco computes de tela cheia, sem frame graph:
// classificação por tiles de 16 px → presort near/far em meia resolução → gather de 33 amostras →
// mediana 3×3 → upsample com clamp perceptual. Espelho em CPU: `src/dof_cpu.rs` (mesma matemática e
// mesma ordem de operações). Focus peaking (§3.7) fica fora.
//
// O CoC é em pixels da resolução cheia; presort e gather rodam na meia resolução, então o passo em
// texels da meia resolução é `CoC/2`. A profundidade chega crua em reverse-Z (`0` = céu).

struct Dof {
    // (largura, altura, 1/largura, 1/altura) da resolução cheia.
    screen: vec4<f32>,
    // (foco m, comprimento focal m, número f, altura do sensor m).
    lens: vec4<f32>,
    // (força do CoC px, raio máximo px, CoC mínimo px, sigma do clamp).
    coc: vec4<f32>,
    // (a, b, 0, ligado): linear = -a/(raw - b).
    depth_ab: vec4<f32>,
    // (cos, sin, 0, 0) da orientação do kernel.
    kernel: vec4<f32>,
};

@group(0) @binding(0) var<uniform> dof: Dof;

@group(1) @binding(0) var input_color: texture_2d<f32>;
@group(1) @binding(1) var depth_tex: texture_depth_2d;
@group(1) @binding(2) var tiles_in: texture_2d<f32>;
@group(1) @binding(3) var down_in: texture_2d<f32>;
@group(1) @binding(4) var presort_in: texture_2d<f32>;
@group(1) @binding(5) var filtered_in: texture_2d<f32>;
@group(1) @binding(6) var median_in: texture_2d<f32>;
@group(1) @binding(7) var tiles_out: texture_storage_2d<rgba32float, write>;
@group(1) @binding(8) var down_out: texture_storage_2d<rgba32float, write>;
@group(1) @binding(9) var presort_out: texture_storage_2d<rgba32float, write>;
@group(1) @binding(10) var filtered_out: texture_storage_2d<rgba32float, write>;
@group(1) @binding(11) var median_out: texture_storage_2d<rgba32float, write>;
@group(1) @binding(12) var out_color: texture_storage_2d<rgba16float, write>;
// W21b: foco automático (1×1, `R32Float`); `depth_ab.z > 0,5` troca o foco manual pelo do texel.
@group(1) @binding(13) var autofocus_tex: texture_2d<f32>;

const TILE: i32 = 16;
const TILE_SAMPLES: u32 = 20u;
const PRESORT_TAPS: u32 = 8u;
const GATHER_TAP_COUNT: u32 = 33u;
const GATHER_TAPS_F: f32 = 33.0;
const PI: f32 = 3.1415927;
const R2_X: f32 = 0.7548777;
const R2_Y: f32 = 0.5698403;
const HALF_SCALE: f32 = 0.5;
const COVERAGE_SCALE: f32 = 3.0;
const BAND_CAP: f32 = 2.5;
const MIN_FOCUS_MULT: f32 = 5.0;
const PSF_CAP: f32 = 0.6366198;
const PSF_RADIUS_CLAMP: f32 = 0.7071;
const DENOM_EPS: f32 = 1.0e-6;
const WEIGHT_EPS: f32 = 1.0e-6;
const FAR_M: f32 = 1.0e30;

// Anéis do gather da v1: centro + 8 taps em r = 0,5 + 24 taps em r = 1,0; `.z` guarda o raio do anel.
const TAPS: array<vec3<f32>, 33> = array<vec3<f32>, 33>(
    vec3<f32>(0.000000000, 0.000000000, 0.000000000),
    vec3<f32>(0.500000000, 0.000000000, 0.500000000),
    vec3<f32>(0.353553391, 0.353553391, 0.500000000),
    vec3<f32>(0.000000000, 0.500000000, 0.500000000),
    vec3<f32>(-0.353553391, 0.353553391, 0.500000000),
    vec3<f32>(-0.500000000, 0.000000000, 0.500000000),
    vec3<f32>(-0.353553391, -0.353553391, 0.500000000),
    vec3<f32>(-0.000000000, -0.500000000, 0.500000000),
    vec3<f32>(0.353553391, -0.353553391, 0.500000000),
    vec3<f32>(1.000000000, 0.000000000, 1.000000000),
    vec3<f32>(0.965925826, 0.258819045, 1.000000000),
    vec3<f32>(0.866025404, 0.500000000, 1.000000000),
    vec3<f32>(0.707106781, 0.707106781, 1.000000000),
    vec3<f32>(0.500000000, 0.866025404, 1.000000000),
    vec3<f32>(0.258819045, 0.965925826, 1.000000000),
    vec3<f32>(0.000000000, 1.000000000, 1.000000000),
    vec3<f32>(-0.258819045, 0.965925826, 1.000000000),
    vec3<f32>(-0.500000000, 0.866025404, 1.000000000),
    vec3<f32>(-0.707106781, 0.707106781, 1.000000000),
    vec3<f32>(-0.866025404, 0.500000000, 1.000000000),
    vec3<f32>(-0.965925826, 0.258819045, 1.000000000),
    vec3<f32>(-1.000000000, 0.000000000, 1.000000000),
    vec3<f32>(-0.965925826, -0.258819045, 1.000000000),
    vec3<f32>(-0.866025404, -0.500000000, 1.000000000),
    vec3<f32>(-0.707106781, -0.707106781, 1.000000000),
    vec3<f32>(-0.500000000, -0.866025404, 1.000000000),
    vec3<f32>(-0.258819045, -0.965925826, 1.000000000),
    vec3<f32>(-0.000000000, -1.000000000, 1.000000000),
    vec3<f32>(0.258819045, -0.965925826, 1.000000000),
    vec3<f32>(0.500000000, -0.866025404, 1.000000000),
    vec3<f32>(0.707106781, -0.707106781, 1.000000000),
    vec3<f32>(0.866025404, -0.500000000, 1.000000000),
    vec3<f32>(0.965925826, -0.258819045, 1.000000000),
);

fn screen_i() -> vec2<i32> {
    return vec2<i32>(dof.screen.xy);
}

fn half_size(full: vec2<i32>) -> vec2<i32> {
    return (full + vec2<i32>(1, 1)) / vec2<i32>(2, 2);
}

fn tile_size(full: vec2<i32>) -> vec2<i32> {
    return (full + vec2<i32>(TILE - 1, TILE - 1)) / vec2<i32>(TILE, TILE);
}

fn linear_depth(raw: f32) -> f32 {
    if (raw <= 0.0) {
        return FAR_M;
    }
    let denominator = raw - dof.depth_ab.y;
    if (abs(denominator) < DENOM_EPS) {
        return FAR_M;
    }
    return -dof.depth_ab.x / denominator;
}

// Foco do frame: manual (`lens.x`) ou automático (`depth_ab.z > 0,5`, texel central da W21b).
fn focus_m() -> f32 {
    if (dof.depth_ab.z > 0.5) {
        return textureLoad(autofocus_tex, vec2<i32>(0, 0), 0).x;
    }
    return dof.lens.x;
}

// Positivo = atrás do plano de foco (far); negativo = à frente (near).
fn signed_coc(z: f32) -> f32 {
    if (dof.coc.x <= 0.0 || !(z > 0.0) || z >= FAR_M) {
        return 0.0;
    }
    let focus = focus_m();
    let denominator = z * (focus - dof.lens.y);
    if (abs(denominator) < DENOM_EPS) {
        return 0.0;
    }
    return clamp(dof.coc.x * (z - focus) / denominator, -dof.coc.y, dof.coc.y);
}

// Energia do disco de bokeh: min(1/(π·r²), 2/π), com cap explícito para CPU e GPU arredondarem igual.
fn psf(radius: f32) -> f32 {
    let r = max(radius, PSF_RADIUS_CLAMP);
    return min(1.0 / (PI * r * r), PSF_CAP);
}

fn rotate(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(dof.kernel.x * v.x - dof.kernel.y * v.y, dof.kernel.y * v.x + dof.kernel.x * v.y);
}

// Peso do lado near do tile: smoothstep de (maxZ − z) pela banda em metros (1 no mais próximo);
// sem banda (`< 1e-6`) devolve 0,5 (o tile não separa lados).
fn near_weight(tile: vec4<f32>, z: f32) -> f32 {
    let span = max(tile.x - tile.z, 0.0);
    let band = min(BAND_CAP, span * 0.5);
    if (band <= DENOM_EPS) {
        return 0.5;
    }
    let t = clamp((tile.x - z) / band, 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

@compute @workgroup_size(8, 8)
fn cs_coc_tiles(@builtin(global_invocation_id) gid: vec3<u32>) {
    let full = screen_i();
    let tiles = tile_size(full);
    if (gid.x >= u32(tiles.x) || gid.y >= u32(tiles.y)) {
        return;
    }
    var max_z = 0.0;
    var max_coc = 0.0;
    var min_z = FAR_M;
    for (var i = 0u; i < TILE_SAMPLES; i++) {
        let r2 = fract(vec2<f32>(f32(i) * R2_X, f32(i) * R2_Y));
        let offset = vec2<i32>(floor(r2 * f32(TILE)));
        let p = clamp(vec2<i32>(gid.xy) * TILE + offset, vec2<i32>(0, 0), full - vec2<i32>(1, 1));
        let z = linear_depth(textureLoad(depth_tex, p, 0));
        let c = abs(signed_coc(z));
        max_z = max(max_z, z);
        max_coc = max(max_coc, c);
        min_z = min(min_z, z);
    }
    min_z = max(min_z, focus_m() * MIN_FOCUS_MULT);
    textureStore(tiles_out, gid.xy, vec4<f32>(max_z, max_coc, min_z, 1.0));
}

@compute @workgroup_size(8, 8)
fn cs_presort(@builtin(global_invocation_id) gid: vec3<u32>) {
    let full = screen_i();
    let half = half_size(full);
    if (gid.x >= u32(half.x) || gid.y >= u32(half.y)) {
        return;
    }
    let p = vec2<i32>(gid.xy);
    let fc = clamp(p * vec2<i32>(2, 2), vec2<i32>(0, 0), full - vec2<i32>(1, 1));
    let z0 = linear_depth(textureLoad(depth_tex, fc, 0));
    let tile = textureLoad(tiles_in, fc / vec2<i32>(TILE, TILE), 0);
    let wn0 = near_weight(tile, z0);
    let wf0 = 1.0 - wn0;
    let c0 = signed_coc(z0);
    let psf0 = psf(abs(c0));
    let center = textureLoad(input_color, fc, 0).rgb;
    let step = max(1.0, abs(c0) * HALF_SCALE / COVERAGE_SCALE);
    var far_c = vec3<f32>(0.0, 0.0, 0.0);
    var far_w = 0.0;
    var near_c = vec3<f32>(0.0, 0.0, 0.0);
    var near_w = 0.0;
    for (var i = 0u; i < PRESORT_TAPS; i++) {
        let angle = f32(i) * (PI / 4.0);
        let offset = vec2<i32>(rotate(vec2<f32>(cos(angle), sin(angle))) * step);
        let q = clamp(fc + offset, vec2<i32>(0, 0), full - vec2<i32>(1, 1));
        let zs = linear_depth(textureLoad(depth_tex, q, 0));
        let cs = signed_coc(zs);
        let wn = near_weight(tile, zs);
        let ps = psf(abs(cs));
        let color = textureLoad(input_color, q, 0).rgb;
        far_c += color * (ps * (1.0 - wn));
        far_w += ps * (1.0 - wn);
        near_c += color * (ps * wn);
        near_w += ps * wn;
    }
    let far_avg = select(center, far_c / max(far_w, WEIGHT_EPS), far_w > WEIGHT_EPS);
    let near_avg = select(center, near_c / max(near_w, WEIGHT_EPS), near_w > WEIGHT_EPS);
    let down = mix(far_avg, near_avg, wn0);
    textureStore(down_out, p, vec4<f32>(down, 1.0));
    textureStore(presort_out, p, vec4<f32>(c0, psf0 * wf0, psf0 * wn0, 1.0));
}

@compute @workgroup_size(8, 8)
fn cs_gather(@builtin(global_invocation_id) gid: vec3<u32>) {
    let full = screen_i();
    let half = half_size(full);
    if (gid.x >= u32(half.x) || gid.y >= u32(half.y)) {
        return;
    }
    let p = vec2<i32>(gid.xy);
    let pre0 = textureLoad(presort_in, p, 0);
    let c0 = pre0.x;
    let center = textureLoad(down_in, p, 0).rgb;
    if (abs(c0) < dof.coc.z) {
        textureStore(filtered_out, p, vec4<f32>(center, 1.0));
        return;
    }
    let step_norm = COVERAGE_SCALE / max(abs(c0), DENOM_EPS);
    var far_c = vec3<f32>(0.0, 0.0, 0.0);
    var far_a = 0.0;
    var near_c = vec3<f32>(0.0, 0.0, 0.0);
    var near_a = 0.0;
    for (var i = 0u; i < GATHER_TAP_COUNT; i++) {
        let tap = TAPS[i];
        let offset = vec2<i32>(rotate(tap.xy) * (abs(c0) * HALF_SCALE));
        let q = p + offset;
        if (q.x < 0 || q.y < 0 || q.x >= half.x || q.y >= half.y) {
            continue;
        }
        let pre = textureLoad(presort_in, q, 0);
        let cov = clamp(abs(pre.x) * step_norm - tap.z + 1.0, 0.0, 1.0);
        let wf = pre.y * cov;
        let wn = pre.z * cov;
        let color = textureLoad(down_in, q, 0).rgb;
        far_c += color * wf;
        far_a += wf;
        near_c += color * wn;
        near_a += wn;
    }
    let far_avg = select(center, far_c / max(far_a, WEIGHT_EPS), far_a > WEIGHT_EPS);
    let near_avg = select(center, near_c / max(near_a, WEIGHT_EPS), near_a > WEIGHT_EPS);
    let alpha = clamp(near_a / max(psf(abs(c0)) * GATHER_TAPS_F, WEIGHT_EPS), 0.0, 1.0);
    let filtered = mix(far_avg, near_avg, alpha);
    textureStore(filtered_out, p, vec4<f32>(filtered, 1.0));
}

// Mediana exata de 9 (ordenação por inserção) de um canal da textura filtrada.
fn median9(coord: vec2<i32>, half: vec2<i32>, component: u32) -> f32 {
    var values: array<f32, 9>;
    for (var i = 0u; i < 9u; i++) {
        let d = vec2<i32>(i32(i % 3u) - 1, i32(i / 3u) - 1);
        let q = clamp(coord + d, vec2<i32>(0, 0), half - vec2<i32>(1, 1));
        values[i] = textureLoad(filtered_in, q, 0)[component];
    }
    for (var i = 1u; i < 9u; i++) {
        let x = values[i];
        var j = i;
        loop {
            if (j == 0u || values[j - 1u] <= x) {
                break;
            }
            values[j] = values[j - 1u];
            j = j - 1u;
        }
        values[j] = x;
    }
    return values[4];
}

@compute @workgroup_size(8, 8)
fn cs_median(@builtin(global_invocation_id) gid: vec3<u32>) {
    let full = screen_i();
    let half = half_size(full);
    if (gid.x >= u32(half.x) || gid.y >= u32(half.y)) {
        return;
    }
    let p = vec2<i32>(gid.xy);
    let tile = textureLoad(tiles_in, clamp(p * vec2<i32>(2, 2) / vec2<i32>(TILE, TILE), vec2<i32>(0, 0), tile_size(full) - vec2<i32>(1, 1)), 0);
    let filtered = textureLoad(filtered_in, p, 0).rgb;
    if (tile.y < dof.coc.z) {
        textureStore(median_out, p, vec4<f32>(filtered, 1.0));
        return;
    }
    let out = vec3<f32>(median9(p, half, 0u), median9(p, half, 1u), median9(p, half, 2u));
    textureStore(median_out, p, vec4<f32>(out, 1.0));
}

// Clamp perceptual do filtrado contra a média ± sigma·desvio da vizinhança 3×3 (em meia resolução).
fn clamp_perceptual(coord: vec2<i32>, half: vec2<i32>, sigma: f32) -> vec3<f32> {
    let center = textureLoad(median_in, coord, 0).rgb;
    if (sigma <= 0.0) {
        return center;
    }
    var m1 = vec3<f32>(0.0, 0.0, 0.0);
    var m2 = vec3<f32>(0.0, 0.0, 0.0);
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let q = clamp(coord + vec2<i32>(dx, dy), vec2<i32>(0, 0), half - vec2<i32>(1, 1));
            let s = textureLoad(median_in, q, 0).rgb;
            m1 += s;
            m2 += s * s;
        }
    }
    let mu = m1 / 9.0;
    let deviation = sqrt(max(m2 / 9.0 - mu * mu, vec3<f32>(0.0, 0.0, 0.0)));
    return clamp(center, mu - sigma * deviation, mu + sigma * deviation);
}

@compute @workgroup_size(8, 8)
fn cs_upsample(@builtin(global_invocation_id) gid: vec3<u32>) {
    let full = screen_i();
    if (gid.x >= u32(full.x) || gid.y >= u32(full.y)) {
        return;
    }
    let p = vec2<i32>(gid.xy);
    let sharp = textureLoad(input_color, p, 0);
    if (dof.depth_ab.w < 0.5) {
        textureStore(out_color, p, sharp);
        return;
    }
    let half = half_size(full);
    let hp = clamp(p / vec2<i32>(2, 2), vec2<i32>(0, 0), half - vec2<i32>(1, 1));
    let filtered = clamp_perceptual(hp, half, dof.coc.w);
    let tile = textureLoad(tiles_in, clamp(p / vec2<i32>(TILE, TILE), vec2<i32>(0, 0), tile_size(full) - vec2<i32>(1, 1)), 0);
    let blend = clamp(tile.y - 1.0, 0.0, 1.0);
    let blended = blend * blend * (3.0 - 2.0 * blend);
    let out = mix(sharp.rgb, filtered, blended);
    textureStore(out_color, p, vec4<f32>(out, sharp.a));
}
