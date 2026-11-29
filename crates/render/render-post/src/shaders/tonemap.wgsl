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
    // x = índice da amostra do dither; y = RCAS (G-upscale); zw reservado.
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

// Polinômio de 6ª ordem da sigmóide de contraste do AgX (Benjamin Wrensch).
fn agx_default_contrast_approx(x: vec3<f32>) -> vec3<f32> {
    let x2 = x * x;
    let x4 = x2 * x2;
    return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

// Curva fílmica AgX (Troy Sobotka). Espelho exato de `photo_cpu::agx_tonemap`.
fn agx_tonemap(linear_rgb: vec3<f32>) -> vec3<f32> {
    let c = max(linear_rgb, vec3<f32>(0.0));
    let inset = vec3<f32>(
        dot(c, vec3<f32>(0.84247905, 0.0784336, 0.079223745)),
        dot(c, vec3<f32>(0.042328242, 0.87846863, 0.07916613)),
        dot(c, vec3<f32>(0.042375654, 0.0784336, 0.879143)),
    );
    let min_ev = -12.473931;
    let max_ev = 4.026069;
    let log_v = clamp(log2(max(inset, vec3<f32>(1.0e-10))), vec3<f32>(min_ev), vec3<f32>(max_ev));
    let norm = (log_v - min_ev) / (max_ev - min_ev);
    let encoded = agx_default_contrast_approx(norm);
    let outset = vec3<f32>(
        dot(encoded, vec3<f32>(1.196879, -0.09802088, -0.09902975)),
        dot(encoded, vec3<f32>(-0.05289685, 1.1519032, -0.09896118)),
        dot(encoded, vec3<f32>(-0.052971635, -0.09804345, 1.1510737)),
    );
    return pow(clamp(outset, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(2.2));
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

@fragment
fn fs_tonemap(in: VsOut) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(in.position.xy);
    let hdr_dim = vec2<i32>(textureDimensions(hdr));
    let size = vec2<f32>(hdr_dim);
    var color = textureLoad(hdr, coord, 0).rgb;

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

    // Starburst de 6 pontas em fontes muito brilhantes (G-foto): lê o buffer pré-filtrado do bloom.
    if (tone.lens_fx.y > 1.0e-4) {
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
                if (l_tap > 2.5) {
                    let w_falloff = 1.0 / f32(s * 2);
                    flare_acc += tap * ((l_tap - 2.5) / max(l_tap, 1.0e-4)) * w_falloff;
                }
            }
        }
        color += flare_acc * (0.045 * tone.lens_fx.y);
    }

    color *= tone.exposure;
    color *= tone.awb_gain.rgb;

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
    let offset = dither_lsb(u32(coord.x), u32(coord.y), sample);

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
