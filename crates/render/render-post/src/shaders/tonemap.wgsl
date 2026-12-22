// Tonemap (F2.6a/F2.6b + W36 + G-upscale + G-foto):
// Exposição, AWB, tonemap local HDR (bilateral ¼), saturação e vinheta em linear; depois ACES Hill
// ou AgX; look por LUT 3D 16³; grão de filme estável + OETF sRGB com dither Bayer ½ LSB.
// Espelhos em CPU: `src/tonemap_cpu.rs` e `src/photo_cpu.rs`.

struct Tone {
    exposure: f32,
    saturation: f32,
    vignette: f32,
    tone_map_scale: f32,
    // x = peso do bloom (`c + bloom·k`, SPEC-POST-AA-LENTE §2.4); yzw reservado.
    bloom: vec4<f32>,
    // x = índice da amostra do dither; y = RCAS (G-upscale); z > 0.5 desliga dither Bayer no TAA convergido; w reservado.
    dither: vec4<f32>,
    // G-foto: ganho RGB do balanço de branco automático (`[1, 1, 1, 1]` quando desligado).
    awb_gain: vec4<f32>,
    // G-foto: [local_tonemap, tone_curve (0=ACES, 1=AgX), look_strength, film_grain].
    photo: vec4<f32>,
    // G-foto: [chromatic_aberration, lens_flare, grain_seed, 0].
    lens_fx: vec4<f32>,
};

@group(0) @binding(0) var<uniform> tone: Tone;
@group(1) @binding(0) var hdr: texture_2d<f32>;
@group(1) @binding(1) var bloom: texture_2d<f32>;
@group(1) @binding(2) var base_luma: texture_2d<f32>;
@group(1) @binding(3) var look_lut: texture_3d<f32>;
@group(1) @binding(4) var linear_sampler: sampler;

struct VsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_tonemap(@builtin(vertex_index) index: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

// ACESInput (linhas de Hill): v = M_in · c.
fn aces_input(c: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(
        dot(c, vec3<f32>(0.59719, 0.35458, 0.04823)),
        dot(c, vec3<f32>(0.07600, 0.90834, 0.01566)),
        dot(c, vec3<f32>(0.02840, 0.13383, 0.83777)),
    );
}

// ACESOutput (linhas de Hill): c = M_out · f.
fn aces_output(f: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(
        dot(f, vec3<f32>(1.60475, -0.53108, -0.07367)),
        dot(f, vec3<f32>(-0.10208, 1.10813, -0.00605)),
        dot(f, vec3<f32>(-0.00327, -0.07276, 1.07602)),
    );
}

// Fit RRT+ODT de Hill, por canal.
fn aces_fit(v: vec3<f32>) -> vec3<f32> {
    return (v * (v + vec3<f32>(0.0245786)) - vec3<f32>(0.000090537))
        / (v * (0.983729 * v + vec3<f32>(0.432951)) + vec3<f32>(0.238081));
}

// ACES Hill com escala de entrada explícita: v = scale · c; saída saturada em [0, 1].
fn aces_hill(c: vec3<f32>, scale: f32) -> vec3<f32> {
    return clamp(aces_output(aces_fit(aces_input(c * scale))), vec3<f32>(0.0), vec3<f32>(1.0));
}

// Sigmóide algébrica monotônica em dois ramos usada na curva AgX (`x ∈ [0, 1]`).
fn agx_default_contrast_approx(x: vec3<f32>) -> vec3<f32> {
    let pivot = 0.39088076;
    let slope_lo = 6.9195757;
    let slope_hi = 5.171509;
    let p_lo = 1.4197605;
    let p_hi = 1.6450202;
    let offset_y = 0.45320612;
    let scale_lo = 0.5262708;
    let scale_hi = 0.7191902;
    let dx = x - vec3<f32>(pivot);
    let t_lo = slope_lo * max(-dx, vec3<f32>(0.0));
    let t_hi = slope_hi * max(dx, vec3<f32>(0.0));
    let d_lo = pow(vec3<f32>(1.0) + pow(max(t_lo, vec3<f32>(1.0e-7)), vec3<f32>(p_lo)), vec3<f32>(1.0 / p_lo));
    let d_hi = pow(vec3<f32>(1.0) + pow(max(t_hi, vec3<f32>(1.0e-7)), vec3<f32>(p_hi)), vec3<f32>(1.0 / p_hi));
    let branch_lo = vec3<f32>(offset_y) - scale_lo * (t_lo / d_lo);
    let branch_hi = vec3<f32>(offset_y) + scale_hi * (t_hi / d_hi);
    return select(branch_hi, branch_lo, dx < vec3<f32>(0.0));
}

// Curva fílmica AgX clean-room calibrada para Blender 4.5 (`docs/render-agx-licenca.md`).
// Espelho exato de `photo_cpu::agx_tonemap`.
fn agx_tonemap(linear_rgb: vec3<f32>) -> vec3<f32> {
    let c = max(linear_rgb, vec3<f32>(0.0));
    let inset = vec3<f32>(
        dot(c, vec3<f32>(0.7125325, 0.22743192, 0.06003555)),
        dot(c, vec3<f32>(0.0876332, 0.7929110, 0.119455786)),
        dot(c, vec3<f32>(0.06430607, 0.12571885, 0.8099751)),
    );
    let min_ev = -12.473931;
    let max_ev = 12.526069;
    let log_v = clamp(log2(max(inset, vec3<f32>(1.0e-10))), vec3<f32>(min_ev), vec3<f32>(max_ev));
    let norm = (log_v - min_ev) / (max_ev - min_ev);
    let encoded = agx_default_contrast_approx(norm);
    let outset = vec3<f32>(
        dot(encoded, vec3<f32>(1.3799130, -0.29603424, -0.08387876)),
        dot(encoded, vec3<f32>(-0.1170011, 1.1614559, -0.044454814)),
        dot(encoded, vec3<f32>(-0.110904456, -0.1681866, 1.2790911)),
    );
    return pow(clamp(outset, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(2.4));
}

// Amostragem bilinear manual de `hdr` para aberração cromática subpixel sem exigir sampler filtrável em hdr.
fn load_hdr_bilinear(uv: vec2<f32>, hdr_dim: vec2<i32>) -> vec3<f32> {
    let p = uv * vec2<f32>(hdr_dim) - 0.5;
    let max_c = hdr_dim - 1;
    let p0 = clamp(vec2<i32>(floor(p)), vec2<i32>(0), max_c);
    let p1 = clamp(p0 + vec2<i32>(1, 1), vec2<i32>(0), max_c);
    let f = clamp(p - vec2<f32>(p0), vec2<f32>(0.0), vec2<f32>(1.0));
    let c00 = textureLoad(hdr, vec2<i32>(p0.x, p0.y), 0).rgb;
    let c10 = textureLoad(hdr, vec2<i32>(p1.x, p0.y), 0).rgb;
    let c01 = textureLoad(hdr, vec2<i32>(p0.x, p1.y), 0).rgb;
    let c11 = textureLoad(hdr, vec2<i32>(p1.x, p1.y), 0).rgb;
    return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}

fn load_bloom_bilinear(coord: vec2<i32>, bloom_dim: vec2<i32>, hdr_dim: vec2<i32>) -> vec3<f32> {
    if (bloom_dim.x == hdr_dim.x && bloom_dim.y == hdr_dim.y) {
        return textureLoad(bloom, clamp(coord, vec2<i32>(0), bloom_dim - 1), 0).rgb;
    }
    let bp = (vec2<f32>(coord) + 0.5) * (vec2<f32>(bloom_dim) / vec2<f32>(hdr_dim)) - 0.5;
    let b0 = clamp(vec2<i32>(floor(bp)), vec2<i32>(0), bloom_dim - 1);
    let b1 = clamp(b0 + vec2<i32>(1, 1), vec2<i32>(0), bloom_dim - 1);
    let f = clamp(bp - vec2<f32>(b0), vec2<f32>(0.0), vec2<f32>(1.0));
    let c00 = textureLoad(bloom, vec2<i32>(b0.x, b0.y), 0).rgb;
    let c10 = textureLoad(bloom, vec2<i32>(b1.x, b0.y), 0).rgb;
    let c01 = textureLoad(bloom, vec2<i32>(b0.x, b1.y), 0).rgb;
    let c11 = textureLoad(bloom, vec2<i32>(b1.x, b1.y), 0).rgb;
    return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}

// spec: SPEC-COLOR-MANAGEMENT §7.3 item 10 — OETF sRGB exata.
fn srgb_oetf(c: f32) -> f32 {
    if (c <= 0.0031308) {
        return 12.92 * c;
    }
    return 1.055 * pow(c, 1.0 / 2.4) - 0.055;
}

fn bayer_index(x: u32, y: u32, sample: u32) -> u32 {
    var bayer = array<u32, 16>(
        0u, 8u, 2u, 10u,
        12u, 4u, 14u, 6u,
        3u, 11u, 1u, 9u,
        15u, 7u, 13u, 5u
    );
    return bayer[((y + sample) % 4u) * 4u + (x % 4u)];
}

fn dither_lsb(x: u32, y: u32, sample: u32) -> f32 {
    return (f32(bayer_index(x, y, sample)) + 0.5) / 16.0 - 0.5;
}

fn encode_srgb_8(linear: vec3<f32>, dither: f32) -> vec3<f32> {
    let encoded = vec3<f32>(srgb_oetf(linear.x), srgb_oetf(linear.y), srgb_oetf(linear.z));
    let level = floor(encoded * 255.0 + vec3<f32>(dither) + vec3<f32>(0.5)) / 255.0;
    return clamp(level, vec3<f32>(0.0), vec3<f32>(1.0));
}

// --- Efeitos de lente do sol ------------------------------------------------------------------------------
// Constantes em "pixels de 1080p" (escalam com a altura da imagem). Amplitudes em unidades do HDR (antes da exposição),
// relativas ao pico do sol no quadro (a mesma ordem de 1e4 que o disco tem depois do f16).
const LENS_SUN_MIN_LUMA: f32 = 120.0;
const LENS_SUN_FULL_LUMA: f32 = 4000.0;
const LENS_SUN_PEAK_CAP: f32 = 15000.0;
const LENS_GLARE_CORE_PX: f32 = 5.0;
const LENS_GLARE_GAIN: f32 = 3.5;
const LENS_SPIKE_GAIN: f32 = 9.0e-3;
const LENS_GHOST_GAIN: f32 = 0.50e-4;
const LENS_BLADES_LINES: u32 = 3u;
const LENS_PI: f32 = 3.14159265;

fn luma709(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

// Brilho ponderado do disco solar (centro + 4 vizinhos): evita vazar reflexo quando uma nuvem tapa parte do disco.
fn sun_probe(sun_px: vec2<f32>, hdr_dim: vec2<i32>, scale_px: f32) -> vec3<f32> {
    let max_c = hdr_dim - 1;
    let step = max(2.0 * scale_px, 1.0);
    var acc = vec3<f32>(0.0);
    for (var k = 0; k < 5; k = k + 1) {
        var off = vec2<f32>(0.0);
        var w = 0.40;
        if (k == 1) { off = vec2<f32>(step, 0.0); w = 0.15; }
        if (k == 2) { off = vec2<f32>(-step, 0.0); w = 0.15; }
        if (k == 3) { off = vec2<f32>(0.0, step); w = 0.15; }
        if (k == 4) { off = vec2<f32>(0.0, -step); w = 0.15; }
        let c = clamp(vec2<i32>(round(sun_px + off)), vec2<i32>(0), max_c);
        acc += max(textureLoad(hdr, c, 0).rgb, vec3<f32>(0.0)) * w;
    }
    return acc;
}

fn sun_lens_effects(frag: vec2<f32>, size: vec2<f32>, hdr_dim: vec2<i32>) -> vec3<f32> {
    let flare = tone.lens_fx.y;
    // Controles separados (empacotados em `dither.w`, 8 bits cada): brilho, estrela e reflexos; 0,5/0,5/0,25 é o padrão.
    let packed = u32(tone.dither.w);
    let glow_k = 1.2 * f32(packed & 255u) / 255.0;
    let star_k = f32((packed >> 8u) & 255u) / 255.0;
    let ghost_k = f32((packed >> 16u) & 255u) / 255.0;
    let sun_px = vec2<f32>(tone.bloom.y * 0.5 + 0.5, 0.5 - tone.bloom.z * 0.5) * size;
    // Sol fora do quadro: sem amostra de brilho (e atrás de borda não há como saber se está visível).
    if (any(sun_px < vec2<f32>(0.0)) || any(sun_px >= size)) {
        return vec3<f32>(0.0);
    }
    let scale_px = max(size.y / 1080.0, 0.25);
    let probe = sun_probe(sun_px, hdr_dim, scale_px);
    let l_sun = luma709(probe);
    if (l_sun < LENS_SUN_MIN_LUMA) {
        return vec3<f32>(0.0);
    }
    let vis = clamp((log2(l_sun) - log2(LENS_SUN_MIN_LUMA)) / (log2(LENS_SUN_FULL_LUMA) - log2(LENS_SUN_MIN_LUMA)), 0.0, 1.0);
    let peak = min(l_sun, LENS_SUN_PEAK_CAP);
    let tint = probe / max(l_sun, 1.0e-4);
    let d = (frag - sun_px) / scale_px;
    let r = length(d);

    // Glare: núcleo + halo largo em lei de potência (PSF radial da lente).
    let q = r / LENS_GLARE_CORE_PX;
    let glare = peak * LENS_GLARE_GAIN * flare * glow_k * pow(1.0 + q * q, -1.5);

    // Pontas de difração: LENS_BLADES_LINES retas pelo sol (6 pontas), giro fixo à câmera.
    // Comprimento da estrela cresce com o controle (padrão curto); atrás de nuvem fina a estrela cai antes do halo.
    let star_len = 5.0 + 14.0 * star_k;
    var spikes = 0.0;
    // Direções fixas (15°, 75°, 135°): evita trigonometria por pixel.
    var dirs = array<vec2<f32>, 3>(vec2<f32>(0.9659258, 0.2588190), vec2<f32>(0.2588190, 0.9659258), vec2<f32>(-0.7071068, 0.7071068));
    for (var k = 0u; k < LENS_BLADES_LINES; k = k + 1u) {
        let u = dirs[k];
        let along = abs(dot(d, u));
        let perp = abs(d.x * u.y - d.y * u.x);
        let width = 0.9 + 0.012 * along;
        // Longe do eixo da ponta a contribuição é nula: pula exp/pow na imensa maioria dos pixels.
        if (perp < 4.5 * width) {
            let core = 1.0 - exp(-along / 6.0);
            spikes += exp(-(perp * perp) / (2.0 * width * width)) * core * pow(1.0 + along / star_len, -2.6);
        }
    }
    let spike_term = peak * LENS_SPIKE_GAIN * flare * (1.2 * star_k) * spikes * vis;

    // Reflexos de lente (ghosts) ao longo da reta imagem→sol; mais fortes com o sol perto da borda.
    let center = 0.5 * size;
    let axis = sun_px - center;
    let edge = smoothstep(0.15, 0.9, length(axis / (0.5 * size)));
    var ghosts = vec3<f32>(0.0);
    var ts = array<f32, 5>(-0.55, -0.22, 0.4, 0.78, -1.25);
    var rs = array<f32, 5>(34.0, 62.0, 24.0, 90.0, 48.0);
    var cs = array<vec3<f32>, 5>(
        vec3<f32>(1.0, 0.55, 0.30),
        vec3<f32>(0.45, 0.9, 0.6),
        vec3<f32>(0.5, 0.6, 1.0),
        vec3<f32>(1.0, 0.8, 0.4),
        vec3<f32>(0.75, 0.45, 1.0),
    );
    for (var i = 0u; i < 5u; i = i + 1u) {
        let gp = center + axis * ts[i];
        let gr = rs[i] * scale_px;
        let gd = length(frag - gp) / gr;
        if (gd < 1.0) {
            let disc = 1.0 - smoothstep(0.75, 1.0, gd);
            let rim = smoothstep(0.4, 0.95, gd);
            ghosts += cs[i] * disc * (0.15 + 0.45 * rim);
        }
    }
    let max_c = hdr_dim - 1;
    let clear_r = 10.0 * scale_px;
    var l_ring = 0.0;
    for (var j = 0; j < 4; j = j + 1) {
        var roff = vec2<f32>(clear_r, 0.0);
        if (j == 1) { roff = vec2<f32>(-clear_r, 0.0); }
        if (j == 2) { roff = vec2<f32>(0.0, clear_r); }
        if (j == 3) { roff = vec2<f32>(0.0, -clear_r); }
        let rc = clamp(vec2<i32>(round(sun_px + roff)), vec2<i32>(0), max_c);
        l_ring += luma709(max(textureLoad(hdr, rc, 0).rgb, vec3<f32>(0.0))) * 0.25;
    }
    let clear_sky = smoothstep(LENS_SUN_MIN_LUMA * 2.0, LENS_SUN_FULL_LUMA * 0.75, l_ring);
    let ghost_vis = pow(smoothstep(0.60, 1.0, vis), 3.0) * clear_sky;
    let ghost_term = ghosts * (peak * LENS_GHOST_GAIN * flare * ghost_k * (0.35 + 0.65 * edge)) * ghost_vis;

    return (tint * (glare + spike_term) + ghost_term) * vis;
}


// Raios de luz em tela (opcional, `lens_fx.w` = força 0..1): desfoque radial do céu claro em direção ao sol. O que bloqueia
// (parede, móvel ou nuvem espessa) é mais escuro que o céu e fica de fora da máscara, então os raios nascem das frestas.
// Só com o sol à frente da câmera; quando nuvem tapa o disco, sonda frestas ao redor do sol sem ativar em interior escuro.
const GODRAY_TAPS: i32 = 56;
const GODRAY_RANGE: f32 = 0.90;
const GODRAY_DECAY: f32 = 0.978;
const GODRAY_GAIN: f32 = 3.6;
const GODRAY_SKY_LO: f32 = 0.14;
const GODRAY_SKY_HI: f32 = 0.38;

fn god_rays(frag: vec2<f32>, size: vec2<f32>, hdr_dim: vec2<i32>) -> vec3<f32> {
    let strength = tone.lens_fx.w;
    let sun_px = vec2<f32>(tone.bloom.y * 0.5 + 0.5, 0.5 - tone.bloom.z * 0.5) * size;
    let margin = 0.5 * size;
    if (any(sun_px < -margin) || any(sun_px >= size + margin)) {
        return vec3<f32>(0.0);
    }
    let scale_px = max(size.y / 1080.0, 0.25);
    let lo = GODRAY_SKY_LO / max(tone.exposure, 1.0e-6);
    let hi = GODRAY_SKY_HI / max(tone.exposure, 1.0e-6);
    let cap = 0.65 / max(tone.exposure, 1.0e-6);
    var vis = 0.6;
    if (all(sun_px >= vec2<f32>(0.0)) && all(sun_px < size)) {
        let l_sun = luma709(sun_probe(sun_px, hdr_dim, scale_px));
        let vis_direct = clamp((log2(max(l_sun, 1.0)) - log2(LENS_SUN_MIN_LUMA)) / (log2(LENS_SUN_FULL_LUMA) - log2(LENS_SUN_MIN_LUMA)), 0.0, 1.0);
        // Se uma nuvem espessa tampa o sol, as brechas/borda prateada em volta do disco alimentam os raios.
        let max_c = hdr_dim - 1;
        var ring_luma = 0.0;
        let ring_r1 = 48.0 * scale_px;
        let ring_r2 = 115.0 * scale_px;
        let ring_r3 = 185.0 * scale_px;
        let ring_dirs = array<vec2<f32>, 8>(
            vec2<f32>(1.0, 0.0),
            vec2<f32>(0.7071, 0.7071),
            vec2<f32>(0.0, 1.0),
            vec2<f32>(-0.7071, 0.7071),
            vec2<f32>(-1.0, 0.0),
            vec2<f32>(-0.7071, -0.7071),
            vec2<f32>(0.0, -1.0),
            vec2<f32>(0.7071, -0.7071),
        );
        for (var k = 0u; k < 8u; k = k + 1u) {
            let p1 = clamp(vec2<i32>(round(sun_px + ring_dirs[k] * ring_r1)), vec2<i32>(0), max_c);
            let p2 = clamp(vec2<i32>(round(sun_px + ring_dirs[k] * ring_r2)), vec2<i32>(0), max_c);
            let p3 = clamp(vec2<i32>(round(sun_px + ring_dirs[k] * ring_r3)), vec2<i32>(0), max_c);
            ring_luma = max(ring_luma, luma709(max(textureLoad(hdr, p1, 0).rgb, vec3<f32>(0.0))));
            ring_luma = max(ring_luma, luma709(max(textureLoad(hdr, p2, 0).rgb, vec3<f32>(0.0))));
            ring_luma = max(ring_luma, luma709(max(textureLoad(hdr, p3, 0).rgb, vec3<f32>(0.0))));
        }
        let vis_ring = smoothstep(lo, hi, ring_luma) * 0.95;
        vis = max(vis_direct, vis_ring);
    }
    if (vis <= 0.0) {
        return vec3<f32>(0.0);
    }
    let to_sun = sun_px - frag;
    let dist = length(to_sun);
    let falloff = pow(clamp(1.0 - dist / (size.y * 1.45), 0.0, 1.0), 1.35);
    if (falloff <= 0.0) {
        return vec3<f32>(0.0);
    }
    let max_c = hdr_dim - 1;
    let step = to_sun * (GODRAY_RANGE / f32(GODRAY_TAPS));
    // Jitter por pixel quebra o degrau das amostras sem custo de passes extras.
    let jit = fract(52.9829189 * fract(dot(frag, vec2<f32>(0.06711056, 0.00583715))));
    var pos = frag + step * jit;
    var acc = vec3<f32>(0.0);
    var weight = 1.0;
    for (var i = 0; i < GODRAY_TAPS; i = i + 1) {
        let c = clamp(vec2<i32>(pos), vec2<i32>(0), max_c);
        let t = max(textureLoad(hdr, c, 0).rgb, vec3<f32>(0.0));
        let l = luma709(t);
        let m = smoothstep(lo, hi, l);
        acc += t * (min(1.0, cap / max(l, 1.0e-4)) * m * weight);
        weight = weight * GODRAY_DECAY;
        pos = pos + step;
    }
    return acc * (strength * GODRAY_GAIN * falloff * vis / f32(GODRAY_TAPS));
}

@fragment
fn fs_tonemap(in: VsOut) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(in.position.xy);
    let hdr_dim = vec2<i32>(textureDimensions(hdr));
    let size = vec2<f32>(hdr_dim);
    let hdr_raw = textureLoad(hdr, coord, 0).rgb;
    var color = vec3<f32>(
        select(0.0, hdr_raw.x, hdr_raw.x >= 0.0 && hdr_raw.x <= 1.0e30),
        select(0.0, hdr_raw.y, hdr_raw.y >= 0.0 && hdr_raw.y <= 1.0e30),
        select(0.0, hdr_raw.z, hdr_raw.z >= 0.0 && hdr_raw.z <= 1.0e30),
    );

    // Aberração cromática radial sutil nas bordas (G-foto): 0 = desligada.
    if (tone.lens_fx.x > 1.0e-4) {
        let uv01 = in.position.xy / max(size, vec2<f32>(1.0));
        let delta = uv01 - vec2<f32>(0.5);
        let r2 = dot(delta, delta);
        let shift = 0.0045 * tone.lens_fx.x * r2 * 2.0;
        let uv_r = clamp(uv01 + delta * shift, vec2<f32>(0.0), vec2<f32>(1.0));
        let uv_b = clamp(uv01 - delta * shift, vec2<f32>(0.0), vec2<f32>(1.0));
        color.r = load_hdr_bilinear(uv_r, hdr_dim).r;
        color.b = load_hdr_bilinear(uv_b, hdr_dim).b;
    }

    // G-upscale: RCAS leve em movimento quando a escala interna é < 100 % (`dither.y > 0`).
    if (tone.dither.y > 0.0) {
        let max_c = hdr_dim - 1;
        let c = max(color, vec3<f32>(0.0));
        let n = max(textureLoad(hdr, clamp(coord + vec2<i32>(0, -1), vec2<i32>(0), max_c), 0).rgb, vec3<f32>(0.0));
        let s = max(textureLoad(hdr, clamp(coord + vec2<i32>(0, 1), vec2<i32>(0), max_c), 0).rgb, vec3<f32>(0.0));
        let e = max(textureLoad(hdr, clamp(coord + vec2<i32>(1, 0), vec2<i32>(0), max_c), 0).rgb, vec3<f32>(0.0));
        let w = max(textureLoad(hdr, clamp(coord + vec2<i32>(-1, 0), vec2<i32>(0), max_c), 0).rgb, vec3<f32>(0.0));
        let peak = max(max(n, s), max(max(e, w), c));
        let valley = min(min(n, s), min(min(e, w), c));
        let contrast = clamp((peak - valley) / max(peak, vec3<f32>(1e-4)), vec3<f32>(0.0), vec3<f32>(1.0));
        let sharp_w = -0.1875 * tone.dither.y * (1.0 - contrast * 0.5);
        color = clamp((c + sharp_w * (n + s + e + w)) / max(1.0 + 4.0 * sharp_w, vec3<f32>(1e-4)), valley, peak);
    }

    // spec: SPEC-POST-AA-LENTE §2.4 — peso do bloom somado ao HDR antes do tonemap.
    if (tone.bloom.x > 0.0) {
        let bloom_dim = vec2<i32>(textureDimensions(bloom));
        color += load_bloom_bilinear(coord, bloom_dim, hdr_dim) * tone.bloom.x;
    }

    let dither_z_bits = u32(max(tone.dither.z, 0.0) + 0.5);
    let suppress_dither = (dither_z_bits & 1u) != 0u;
    let night_look = clamp(f32((dither_z_bits >> 1u) & 255u) / 255.0, 0.0, 1.0);
    let hl_compress = clamp(f32((dither_z_bits >> 9u) & 255u) / 255.0, 0.0, 1.0);
    let warm_wb = clamp(f32((dither_z_bits >> 17u) & 127u) / 127.0, 0.0, 1.0);

    // Efeitos de lente do sol (G-foto, `lensFlare`): glare, pontas de difração e reflexos ao longo do eixo imagem→sol. Dependem
    // do ângulo do sol à câmera (`bloom.yzw` = sol em NDC e raio do disco; `ToneParams::with_sun_fx`) e do brilho que o
    // sol realmente tem no quadro (sol atrás de parede ou de nuvem espessa não gera nada). Em cenas noturnas (`night_look > 0`),
    // nunca aplica o fallback de estrela de 6 pontas sobre a Lua.
    if (tone.lens_fx.w > 1.0e-4 && tone.bloom.w > 0.0) {
        color += god_rays(in.position.xy, size, hdr_dim);
    }
    if (tone.lens_fx.y > 1.0e-4 && tone.bloom.w > 0.0) {
        color += sun_lens_effects(in.position.xy, size, hdr_dim);
    } else if (tone.lens_fx.y > 1.0e-4 && night_look <= 0.0) {
        let bloom_dim = vec2<i32>(textureDimensions(bloom));
        let dirs = array<vec2<f32>, 6>(
            vec2<f32>(1.0, 0.0),
            vec2<f32>(0.5, 0.8660254),
            vec2<f32>(-0.5, 0.8660254),
            vec2<f32>(-1.0, 0.0),
            vec2<f32>(-0.5, -0.8660254),
            vec2<f32>(0.5, -0.8660254),
        );
        let scale_px = max(f32(hdr_dim.y) / 1080.0, 0.5);
        var flare_acc = vec3<f32>(0.0);
        for (var d = 0u; d < 6u; d = d + 1u) {
            let dir = dirs[d];
            for (var s = 1; s <= 3; s = s + 1) {
                let dist_px = f32(s * s) * 3.5 * scale_px;
                let tap_coord = coord + vec2<i32>(round(dir * dist_px));
                let tap = load_bloom_bilinear(tap_coord, bloom_dim, hdr_dim);
                let l_tap = dot(tap, vec3<f32>(0.2126, 0.7152, 0.0722));
                let l_exp = l_tap * tone.exposure;
                if (l_exp > 2.5) {
                    let w_falloff = 1.0 / f32(s * 2);
                    flare_acc += tap * ((l_exp - 2.5) / max(l_exp, 1.0e-4)) * w_falloff;
                }
            }
        }
        color += flare_acc * (0.045 * tone.lens_fx.y);
    }

    color *= tone.exposure;
    color *= tone.awb_gain.rgb;

    // Aparência perceptual noturna (mesópica/escotópica) opcional em cenas de baixa luminância.
    if (night_look > 0.0) {
        let luma_n = dot(max(color, vec3<f32>(0.0)), vec3<f32>(0.2126, 0.7152, 0.0722));
        let mesopic_w = night_look * (1.0 - smoothstep(0.08, 0.38, luma_n));
        let rod_lum = dot(max(color, vec3<f32>(0.0)), vec3<f32>(0.08, 0.62, 0.30));
        let rod_tint = rod_lum * vec3<f32>(0.56, 0.82, 1.44);
        color = mix(color, rod_tint, 0.44 * mesopic_w);
    }

    // Balanço de branco parcial para luz artificial quente (~2700 K): parede branca fica branca levemente
    // quente sem alterar azul do céu noturno nem ciano da piscina.
    if (warm_wb > 1.0e-4) {
        let cl_wb = max(color, vec3<f32>(0.0));
        let wb_peak = max(cl_wb.r, max(cl_wb.g, cl_wb.b));
        if (wb_peak > 1.0e-6) {
            let warm_w = smoothstep(0.05, 0.45, (cl_wb.r - cl_wb.b) / wb_peak);
            let wb_tint = cl_wb * vec3<f32>(0.76, 1.00, 1.58);
            let wb_l = dot(cl_wb, vec3<f32>(0.2126, 0.7152, 0.0722));
            let wb_nl = max(dot(wb_tint, vec3<f32>(0.2126, 0.7152, 0.0722)), 1.0e-6);
            color = mix(cl_wb, wb_tint * (wb_l / wb_nl), warm_wb * warm_w);
        }
    }

    // Compressão regional de claros (item 1/4): comprime apenas regiões superexpostas (interiores acesos
    // à noite, horizonte claro do poente, áreas lavadas ao sol) preservando textura local, emissores, Lua e sombras.
    if (hl_compress > 1.0e-4) {
        let cl_hl = max(color, vec3<f32>(0.0));
        let luma_hl = dot(cl_hl, vec3<f32>(0.2126, 0.7152, 0.0722));
        let peak_hl = max(luma_hl, max(cl_hl.r, max(cl_hl.g, cl_hl.b)));
        if (peak_hl > 1.0e-6) {
            let uv01_hl = clamp(in.position.xy / max(size, vec2<f32>(1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
            let exp_log = log2(max(tone.exposure, 1.0e-4));
            let base_wide_z = textureSampleLevel(base_luma, linear_sampler, uv01_hl, 0.0).z + exp_log;
            let region_gate = smoothstep(-4.0, -1.8, base_wide_z);
            if (region_gate > 1.0e-4) {
                let log_p = log2(max(peak_hl, 1.0e-4));
                let b_dims = vec2<i32>(textureDimensions(base_luma));
                let bp = uv01_hl * vec2<f32>(b_dims) - vec2<f32>(0.5);
                let b0 = vec2<i32>(floor(bp));
                let bf = clamp(bp - vec2<f32>(b0), vec2<f32>(0.0), vec2<f32>(1.0));
                let max_b = b_dims - vec2<i32>(1);
                var base_acc = 0.0;
                var base_w = 0.0;
                for (var by = 0; by <= 1; by = by + 1) {
                    let wy = select(1.0 - bf.y, bf.y, by == 1);
                    for (var bx = 0; bx <= 1; bx = bx + 1) {
                        let wx = select(1.0 - bf.x, bf.x, bx == 1);
                        let bc = clamp(b0 + vec2<i32>(bx, by), vec2<i32>(0), max_b);
                        let bv = textureLoad(base_luma, bc, 0).y + exp_log;
                        let diff = bv - log_p;
                        let wr = exp(-0.5 * (diff * diff) / (0.95 * 0.95));
                        let w = wx * wy * wr;
                        base_acc += bv * w;
                        base_w += w;
                    }
                }
                let base_peak = select(log_p, base_acc / max(base_w, 1.0e-6), base_w > 1.0e-6);
                let knee = -0.58;
                if (base_peak > knee) {
                    let excess = base_peak - knee;
                    let headroom = mix(2.0, 0.62, hl_compress);
                    let base_out = knee + excess / (1.0 + excess / headroom);
                    let detail = log_p - base_peak;
                    var detail_out: f32;
                    if (detail < 0.0) {
                        detail_out = detail * (1.0 + 0.12 * hl_compress);
                    } else {
                        let d_diff = detail / (1.0 + detail * 0.72 * hl_compress);
                        // Junto a arestas escuras contra o céu claro, `base_peak` cai pela média
                        // borrada; sem este teto o detalhe positivo gerava halo acima do céu plano.
                        let flat_ex = max(log_p - knee, 0.0);
                        let flat_out = knee + flat_ex / (1.0 + flat_ex / headroom);
                        let d_diff_clamped = select(d_diff, min(d_diff, max(flat_out - base_out, 0.0)), log_p > knee);
                        let t_em = smoothstep(2.0, 3.2, detail);
                        detail_out = mix(d_diff_clamped, min(detail, 3.8), t_em);
                    }
                    let gain_hl = clamp(exp2((base_out + detail_out) - log_p), 0.02, 1.0);
                    color *= mix(1.0, gain_hl, region_gate);
                }
            }
        }
    }

    // Tonemap local (G-foto): equilibra janelas e sombras usando a camada base log2(L) em ¼.
    if (tone.photo.x > 1.0e-4) {
        let uv01 = clamp(in.position.xy / max(size, vec2<f32>(1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
        let luma_lt = dot(max(color, vec3<f32>(0.0)), vec3<f32>(0.2126, 0.7152, 0.0722));
        if (luma_lt > 1.0e-6) {
            let log_l = log2(max(luma_lt, 1.0e-4));
            let base_raw = textureSampleLevel(base_luma, linear_sampler, uv01, 0.0).x;
            let base_log = base_raw + log2(max(tone.exposure, 1.0e-4));
            let detail = log_l - base_log;
            let compress = 1.0 - 0.55 * tone.photo.x;
            let mid_log = -2.4739312;
            let base_out = mid_log + (base_log - mid_log) * compress;
            let detail_out = detail * (1.0 + 0.12 * tone.photo.x);
            let gain = clamp(exp2((base_out + detail_out) - log_l), 0.25, 4.0);
            color *= gain;
        }
    }

    // Saturação em linear (Rec.709), antes da curva tonal.
    let luma = dot(color, vec3<f32>(0.2126, 0.7152, 0.0722));
    color = mix(vec3<f32>(luma), color, tone.saturation);

    // Vinheta em linear, antes da curva tonal.
    if (tone.vignette > 0.0) {
        let uv = in.position.xy / size * 2.0 - vec2<f32>(1.0);
        let falloff = 1.0 - clamp(dot(uv, uv) * 0.25, 0.0, 1.0);
        color *= mix(1.0, falloff, tone.vignette);
    }

    let safe_linear = max(color, vec3<f32>(0.0));
    var ldr = aces_hill(safe_linear, tone.tone_map_scale);
    if (tone.photo.y >= 0.5) {
        ldr = agx_tonemap(safe_linear);
    }

    let sample = u32(tone.dither.x);
    let offset = select(dither_lsb(u32(coord.x), u32(coord.y), sample), 0.0, suppress_dither);

    // Caminho neutro estrito (W36) quando Look e Grão estão desligados.
    if (tone.photo.z <= 1.0e-4 && tone.photo.w <= 1.0e-4) {
        return vec4<f32>(encode_srgb_8(ldr, offset), 1.0);
    }

    var srgb = vec3<f32>(srgb_oetf(ldr.x), srgb_oetf(ldr.y), srgb_oetf(ldr.z));
    if (tone.photo.z > 1.0e-4) {
        let lut_coord = clamp(srgb, vec3<f32>(0.0), vec3<f32>(1.0)) * (15.0 / 16.0) + (0.5 / 16.0);
        let graded = textureSampleLevel(look_lut, linear_sampler, lut_coord, 0.0).rgb;
        srgb = mix(srgb, graded, clamp(tone.photo.z, 0.0, 1.0));
    }
    if (tone.photo.w > 1.0e-4) {
        let seed_shift = 5.588238 * (tone.lens_fx.z % 64.0);
        let fx = f32(coord.x) + seed_shift;
        let fy = f32(coord.y) + seed_shift;
        let ign = fract(52.982918 * fract(0.06711056 * fx + 0.00583715 * fy));
        let l_srgb = dot(srgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        let env = clamp(4.0 * l_srgb * (1.0 - l_srgb), 0.15, 1.0);
        let grain = (ign - 0.5) * 2.0 * 0.035 * tone.photo.w * env;
        srgb += vec3<f32>(grain);
    }
    let level = floor(srgb * 255.0 + vec3<f32>(offset) + vec3<f32>(0.5)) / 255.0;
    return vec4<f32>(clamp(level, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
