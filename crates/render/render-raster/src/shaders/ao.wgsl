// F2.5: GTAO em meia resolução + filtro bilateral 4×4 + upsample 2×2 (SPEC-GI-RT-SOMBRAS §6.1).
// W53: o GTAO usa raio menor (0,5 m, `params.rs::AO_RADIUS_M`) para cantos e frestas e aplica o
// multi-bounce de Jimenez no fim (`gtao_multi_bounce`), com a luminância do albedo do receptor.
//
// Três passes de tela cheia, todos no nó `ambient-ibl-ssao` (a ordem de `PASS_ORDER` não muda):
//   1. `fs_gtao`: uma amostra por pixel de meia resolução; D fatias (4 ou 8) com 4 passos por lado.
//      Saída `ao_raw`: rgb = normal de visão média (bent normal, mundo), a = AO.
//   2. `fs_ao_blur`: bilateral 4×4 com peso de profundidade e de normal (em meia resolução).
//   3. `fs_ao_upsample`: 2×2 com peso bilinear e de profundidade, para a resolução cheia.
// Espelho CPU da fatia em `ao_cpu.rs` (`slice_visibility`). O AO nunca fica desligado: o plano só
// troca a resolução (`half_resolution`) e as direções (`counts.x`).
//
// Bindings: grupo 0 = `FrameUniforms` (igual ao `screen.wgsl`); grupo 1 = texturas do GBuffer (igual
// ao `screen.wgsl`); grupo 2 = `AoParams` (0) e a textura de entrada do passe (1).

struct Frame {
    view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    sun_color: vec4<f32>,
    sky_zenith: vec4<f32>,
    sky_horizon: vec4<f32>,
    depth_ab: vec4<f32>,
    lighting: vec4<f32>,
    screen: vec4<f32>,
    prev_view_proj: mat4x4<f32>,
    jitter: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;
@group(1) @binding(0) var gbuffer_albedo: texture_2d<f32>;
@group(1) @binding(1) var gbuffer_normal_rough: texture_2d<f32>;
@group(1) @binding(2) var gbuffer_depth: texture_depth_2d;
// W26b: `ext.a = 1` nos pixels do chão sintético (`gbuffer.wgsl::fs_ground`); 0 no projeto.
@group(1) @binding(7) var gbuffer_ext: texture_2d<f32>;

struct AoParams {
    // x: raio (m), y: fração do falloff, z: foco em pixels de resolução cheia, w: teto do raio (px).
    geom: vec4<f32>,
    // x: direções D, y: passos por lado, z: escala (1 = resolução cheia, 2 = meia), w: 0.
    counts: vec4<u32>,
    // x, y: tamanho da textura de AO; z, w: 0.
    sizes: vec4<u32>,
};

@group(2) @binding(0) var<uniform> ao: AoParams;
@group(2) @binding(1) var ao_input: texture_2d<f32>;

struct VsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_ao(@builtin(vertex_index) index: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

// spec: PLANO-F2 §2.5 — π (ângulos das fatias e horizontes).
const AO_PI: f32 = 3.14159265358979;

fn world_from_depth(pixel: vec2<f32>, depth: f32) -> vec3<f32> {
    let uv = pixel * frame.screen.zw;
    // O GBuffer foi rasterizado com a projeção deslocada pelo jitter do TAA (`view_proj`), mas
    // `inv_view_proj` é o inverso da projeção sem jitter: tirar o jitter do NDC devolve o ponto que a
    // profundidade realmente mediu. Sem isto o ponto sai do plano (no chão, a metros) e a sombra
    // própria (RT/CSM) e o AO piscam por quadro.
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - frame.jitter.xy;
    let clip = vec4<f32>(ndc, depth, 1.0);
    let world = frame.inv_view_proj * clip;
    return world.xyz / world.w;
}

fn linear_depth(depth: f32) -> f32 {
    let denominator = depth - frame.depth_ab.y;
    if (abs(denominator) < 1e-8) {
        return 1e30;
    }
    return -frame.depth_ab.x / denominator;
}

// Cosseno (em relação a V) do horizonte dado por um pixel vizinho, com falloff pelo alcance.
// Sem geometria (fundo) ou além do alcance, devolve −1 (céu aberto naquela direção).
//
// W26b: o chão sintético não oclui um receptor coplanar (|Δz| < tolerância da máscara, 2 cm).
// Espelho de `ground_mask::ignores_ground_occluder`; a tolerância é o `depth_ab.z` do frame.
fn ignores_ground_occluder(q: vec2<i32>, vertical_dz: f32) -> bool {
    return textureLoad(gbuffer_ext, q, 0).a > 0.5 && abs(vertical_dz) < frame.depth_ab.z;
}

fn horizon_cos(q: vec2<i32>, p: vec3<f32>, v: vec3<f32>, radius: f32, falloff: f32) -> f32 {
    let d = textureLoad(gbuffer_depth, q, 0);
    if (d <= 0.0) {
        return -1.0;
    }
    let h = world_from_depth(vec2<f32>(q) + vec2<f32>(0.5), d) - p;
    // O chão é auxiliar de visibilidade: a 1 cm do piso ele não pode escurecer o ambiente dele.
    if (ignores_ground_occluder(q, h.z)) {
        return -1.0;
    }
    let dist = length(h);
    if (dist < 1e-6) {
        return -1.0;
    }
    let c = dot(h / dist, v);
    // Peso 1 até (1 − falloff)·R e 0 a partir de R: oclusor distante não escurece (sem halo).
    let w = clamp((radius - dist) / max(radius * falloff, 1e-6), 0.0, 1.0);
    return mix(-1.0, c, w);
}

// W53: multi-bounce do GTAO (Jimenez 2016, "Practical Strategies for High-Performance SSAO").
// A cavidade devolve parte do raio que rebate no piso/parede; a curva analítica corrige a visibilidade
// pelo albedo do receptor. Espelho em `ao_cpu::gtao_multi_bounce` (testes com valores literais).
fn gtao_multi_bounce(visibility: f32, albedo: f32) -> f32 {
    let a = 2.0404 * albedo - 0.3324;
    let b = -4.7951 * albedo + 0.6417;
    let c = 2.7552 * albedo + 0.6903;
    return clamp(max(visibility, ((visibility * a + b) * visibility + c) * visibility), 0.0, 1.0);
}

@fragment
fn fs_gtao(in: VsOut) -> @location(0) vec4<f32> {
    let ao_px = vec2<u32>(in.position.xy);
    let scale = ao.counts.z;
    let full = vec2<i32>(ao_px * scale);
    let depth = textureLoad(gbuffer_depth, full, 0);
    if (depth <= 0.0) {
        return vec4<f32>(0.0, 0.0, 1.0, 1.0);
    }
    let center = vec2<f32>(full) + vec2<f32>(0.5);
    let p = world_from_depth(center, depth);
    let n = normalize(textureLoad(gbuffer_normal_rough, full, 0).xyz);
    let v = normalize(frame.camera_pos.xyz - p);
    let radius = ao.geom.x;
    let falloff = ao.geom.y;
    let focal = ao.geom.z;
    let radius_px = min(radius * focal / max(linear_depth(depth), 1e-3), ao.geom.w);
    let directions = ao.counts.x;
    let steps = ao.counts.y;
    // Rotação determinística por pixel (padrão 4×4 de 16 valores): o filtro 4×4 faz a média.
    // W62: na captura `counts.w` = índice da amostra; a rotação áurea descorrelaciona as fatias e a
    // média em LDR converge o AO. `counts.w == 0` (prévia) mantém o padrão de hoje bit a bit.
    let pattern = f32((ao_px.x & 3u) + 4u * (ao_px.y & 3u));
    let jitter = fract((pattern + 0.5) / 16.0 + f32(ao.counts.w) * 0.6180339887);
    let count = f32(directions);
    var ao_sum = 0.0;
    var bent_sum = vec3<f32>(0.0);
    for (var k = 0u; k < directions; k = k + 1u) {
        let psi = AO_PI * (f32(k) + jitter) / count;
        let dir_px = vec2<f32>(cos(psi), sin(psi));
        // Direção da fatia no mundo: projeção do passo de um pixel sobre o plano ⟂ V.
        let d1 = world_from_depth(center + dir_px, depth) - p;
        var s = d1 - v * dot(d1, v);
        let s_len = length(s);
        if (s_len < 1e-6) {
            continue;
        }
        s = s / s_len;
        // Normal da fatia e a normal projetada nela (γ = ângulo de V até N_proj, em direção a S).
        let a = cross(v, s);
        let np = n - a * dot(n, a);
        let np_len = length(np);
        if (np_len < 1e-6) {
            continue;
        }
        let gamma = atan2(dot(np, s), dot(np, v));
        var cos_pos = -1.0;
        var cos_neg = -1.0;
        for (var i = 0u; i < steps; i = i + 1u) {
            let t = (f32(i) + jitter) / f32(steps) * radius_px;
            let qp = vec2<i32>(floor(center + dir_px * t));
            let qn = vec2<i32>(floor(center - dir_px * t));
            let top_left = vec2<i32>(0);
            let bottom_right = vec2<i32>(frame.screen.xy) - vec2<i32>(1);
            cos_pos = max(cos_pos, horizon_cos(clamp(qp, top_left, bottom_right), p, v, radius, falloff));
            cos_neg = max(cos_neg, horizon_cos(clamp(qn, top_left, bottom_right), p, v, radius, falloff));
        }
        // Horizontes limitados ao hemisfério da normal; integral cosseno-ponderada (GTAO).
        let h_pos = gamma + min(acos(clamp(cos_pos, -1.0, 1.0)) - gamma, AO_PI * 0.5);
        let h_neg = gamma + max(-acos(clamp(cos_neg, -1.0, 1.0)) - gamma, -AO_PI * 0.5);
        let term_neg = -cos(2.0 * h_neg - gamma) + cos(gamma) + 2.0 * h_neg * sin(gamma);
        let term_pos = -cos(2.0 * h_pos - gamma) + cos(gamma) + 2.0 * h_pos * sin(gamma);
        let vis = 0.25 * (term_neg + term_pos);
        let weighted = np_len * vis;
        ao_sum = ao_sum + weighted;
        // Bent normal: direção média da parte visível da fatia, em V cosθ + S senθ.
        let mid = 0.5 * (h_neg + h_pos);
        bent_sum = bent_sum + weighted * (v * cos(mid) + s * sin(mid));
    }
    let visibility = clamp(ao_sum / count, 0.0, 1.0);
    // W53: a luminância linear (Rec.709) do albedo alimenta o multi-bounce (o `textureLoad` do alvo
    // `Rgba8UnormSrgb` já devolve o albedo em linear).
    let albedo = textureLoad(gbuffer_albedo, full, 0).rgb;
    let albedo_luma = dot(albedo, vec3<f32>(0.2126, 0.7152, 0.0722));
    let ao_value = gtao_multi_bounce(visibility, albedo_luma);
    let bent_len = length(bent_sum);
    let bent = select(n, bent_sum / bent_len, bent_len > 1e-6);
    return vec4<f32>(bent, ao_value);
}

// spec: SPEC-GI-RT-SOMBRAS §6.1 — bilateral 4×4: peso de profundidade (5 % da distância).
const AO_BLUR_DEPTH_FRACTION: f32 = 0.05;
// spec: SPEC-GI-RT-SOMBRAS §6.1 — bilateral 4×4: expoente do peso de normal.
const AO_BLUR_NORMAL_POWER: f32 = 8.0;
// spec: SPEC-GI-RT-SOMBRAS §6.1 — upsample 2×2: peso de profundidade (5 %).
const AO_UPSAMPLE_DEPTH_FRACTION: f32 = 0.05;

@fragment
fn fs_ao_blur(in: VsOut) -> @location(0) vec4<f32> {
    let px = vec2<i32>(in.position.xy);
    let size = vec2<i32>(vec2<u32>(ao.sizes.x, ao.sizes.y)) - vec2<i32>(1);
    let scale = i32(ao.counts.z);
    let full_c = px * scale;
    let dc = textureLoad(gbuffer_depth, full_c, 0);
    let center_value = textureLoad(ao_input, px, 0);
    if (dc <= 0.0) {
        return center_value;
    }
    let zc = linear_depth(dc);
    let nc = normalize(textureLoad(gbuffer_normal_rough, full_c, 0).xyz);
    var acc = vec4<f32>(0.0);
    var wsum = 0.0;
    for (var j = -2; j < 2; j = j + 1) {
        for (var i = -2; i < 2; i = i + 1) {
            let tp = clamp(px + vec2<i32>(i, j), vec2<i32>(0), size);
            let tf = tp * scale;
            let dt = textureLoad(gbuffer_depth, tf, 0);
            if (dt <= 0.0) {
                continue;
            }
            let zt = linear_depth(dt);
            let nt = normalize(textureLoad(gbuffer_normal_rough, tf, 0).xyz);
            let wz = clamp(1.0 - abs(zt - zc) / (zc * AO_BLUR_DEPTH_FRACTION), 0.0, 1.0);
            let wn = pow(clamp(dot(nc, nt), 0.0, 1.0), AO_BLUR_NORMAL_POWER);
            let w = wz * wn;
            acc = acc + textureLoad(ao_input, tp, 0) * w;
            wsum = wsum + w;
        }
    }
    if (wsum < 1e-6) {
        return center_value;
    }
    let out = acc / wsum;
    let bent_len = length(out.xyz);
    return vec4<f32>(select(nc, out.xyz / bent_len, bent_len > 1e-6), out.w);
}

@fragment
fn fs_ao_upsample(in: VsOut) -> @location(0) vec4<f32> {
    let p = vec2<i32>(in.position.xy);
    let dp = textureLoad(gbuffer_depth, p, 0);
    if (dp <= 0.0) {
        return vec4<f32>(0.0, 0.0, 1.0, 1.0);
    }
    let zp = linear_depth(dp);
    let scale = f32(ao.counts.z);
    let size = vec2<i32>(vec2<u32>(ao.sizes.x, ao.sizes.y)) - vec2<i32>(1);
    // Coordenada no espaço da textura de AO: o centro de cada texel cobre `scale` pixels cheios.
    let hc = (vec2<f32>(p) + 0.5) / scale - 0.5;
    let base = floor(hc);
    let f = hc - base;
    var acc = vec4<f32>(0.0);
    var wsum = 0.0;
    var acc_bil = vec4<f32>(0.0);
    var wsum_bil = 0.0;
    for (var j = 0; j < 2; j = j + 1) {
        for (var i = 0; i < 2; i = i + 1) {
            let tp = clamp(vec2<i32>(base) + vec2<i32>(i, j), vec2<i32>(0), size);
            let tf = tp * i32(scale);
            let bil = select(1.0 - f.x, f.x, i == 1) * select(1.0 - f.y, f.y, j == 1);
            let value = textureLoad(ao_input, tp, 0);
            acc_bil = acc_bil + value * bil;
            wsum_bil = wsum_bil + bil;
            let dt = textureLoad(gbuffer_depth, tf, 0);
            if (dt <= 0.0) {
                continue;
            }
            let zt = linear_depth(dt);
            let wz = clamp(1.0 - abs(zt - zp) / (zp * AO_UPSAMPLE_DEPTH_FRACTION), 0.0, 1.0);
            acc = acc + value * (bil * wz);
            wsum = wsum + bil * wz;
        }
    }
    var out = acc_bil / max(wsum_bil, 1e-6);
    if (wsum > 1e-4) {
        out = acc / wsum;
    }
    let bent_len = length(out.xyz);
    return vec4<f32>(select(vec3<f32>(0.0, 0.0, 1.0), out.xyz / bent_len, bent_len > 1e-6), out.w);
}
