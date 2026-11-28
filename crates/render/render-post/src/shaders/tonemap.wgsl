// Tonemap (F2.6a/F2.6b): exposição, saturação e vinheta em linear, depois ACES Hill (RRT+ODT).
// Ordem (SPEC-COLOR-MANAGEMENT §7.3 itens 8–10, correção em relação ao original, que faz a grade depois):
//   c = hdr · exposure → saturação (Rec.709, linear) → vinheta (linear) → ACES Hill(toneMapScale) → saturate
//   → OETF sRGB exata + dither de ½ LSB → 8 bits.
// A exposição vem do uniform: manual (`ToneParams`) ou medida pelo passe `exposure` (F2.6b, cópia no
// mesmo encoder). O bloom é somado ao HDR antes da exposição quando `tone.bloom.x > 0`
// (`SPEC-POST-AA-LENTE §2.4`); sem AA ou tint.
//
// W36 (fonte: ficha W36, 2026-11-26): o alvo `ldr.linear` (RGBA8Unorm) passa a guardar **sRGB já
// codificado com dither**. Antes o shader gravava a luz linear em 8 bits, o que deixava ~3 níveis nos
// escuros e penumbras em faixas; a conversão no `encode` chegava tarde. A OETF aqui é a mesma de
// `linear_to_srgb` (`render-post/src/encode_png.rs`). O dither gira com o índice da amostra do
// still (desloca a linha do Bayer; 4 amostras já dão média 0 e 8/16 são múltiplos do ciclo); na
// prévia o índice é 0, padrão fixo e sem cintilar.
// Espelho em CPU das mesmas fórmulas: `src/tonemap_cpu.rs`. Manter os dois idênticos.

struct Tone {
    exposure: f32,
    saturation: f32,
    vignette: f32,
    tone_map_scale: f32,
    // x = peso do bloom (`c + bloom·k`, SPEC-POST-AA-LENTE §2.4); yzw reservado.
    bloom: vec4<f32>,
    // x = índice da amostra do dither (0 na prévia; 0..N no still, cancela a média); yzw reservado.
    dither: vec4<f32>,
};

@group(0) @binding(0) var<uniform> tone: Tone;
@group(1) @binding(0) var hdr: texture_2d<f32>;
// Buffer de bloom da tela (saída do `bloom-up`); só é lido quando `tone.bloom.x > 0`.
@group(1) @binding(1) var bloom: texture_2d<f32>;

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

// ACESInput (linhas de Hill): v = M_in · c. Escrito como produtos escalares por linha.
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

// spec: SPEC-COLOR-MANAGEMENT §7.3 item 10 — OETF sRGB exata (a inversa da EOTF do upload):
// c ≤ 0,0031308 → 12,92·c; senão 1,055·c^(1/2,4) − 0,055. Mesma fórmula de `linear_to_srgb`.
fn srgb_oetf(c: f32) -> f32 {
    if (c <= 0.0031308) {
        return 12.92 * c;
    }
    return 1.055 * pow(c, 1.0 / 2.4) - 0.055;
}

// fonte: ficha W36 (2026-11-26) — Bayer 4×4 (0…15), os mesmos valores do dither do `encode_png`.
// A rotação por amostra desloca a linha (`y + s`) e mantém a coluna: as quatro colunas do Bayer somam
// o mesmo total (120/4 = 30), então 4 amostras fazem a média 0 em cada pixel. O jitter usa 8 amostras
// de Halton e o still 16, múltiplos do ciclo; com `s = 0` (prévia) o padrão é fixo.
fn bayer_index(x: u32, y: u32, sample: u32) -> u32 {
    var bayer = array<u32, 16>(
        0u, 8u, 2u, 10u,
        12u, 4u, 14u, 6u,
        3u, 11u, 1u, 9u,
        15u, 7u, 13u, 5u
    );
    return bayer[((y + sample) % 4u) * 4u + (x % 4u)];
}

// Deslocamento em LSB no intervalo [−0,5, +0,4375] (média 0 nas 16 posições).
// fonte: ficha W36 (2026-11-26) — dither de ½ LSB antes da quantização.
fn dither_lsb(x: u32, y: u32, sample: u32) -> f32 {
    return (f32(bayer_index(x, y, sample)) + 0.5) / 16.0 - 0.5;
}

// OETF + dither + quantização em 8 bits, devolvida como float no passo 1/255 para o alvo
// `Rgba8Unorm` guardar exatamente o nível (o arredondamento é feito aqui, não pelo hardware).
fn encode_srgb_8(linear: vec3<f32>, dither: f32) -> vec3<f32> {
    let encoded = vec3<f32>(srgb_oetf(linear.x), srgb_oetf(linear.y), srgb_oetf(linear.z));
    let level = floor(encoded * 255.0 + vec3<f32>(dither) + vec3<f32>(0.5)) / 255.0;
    return clamp(level, vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn fs_tonemap(in: VsOut) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(in.position.xy);
    var color = textureLoad(hdr, coord, 0).rgb;
    // G-upscale: RCAS leve em movimento quando a escala interna é < 100 % (`dither.y > 0`).
    // Fica fora do histórico do TAA (sem feedback) e em `[valley, peak]` (zero ringing/halo).
    if (tone.dither.y > 0.0) {
        let max_c = vec2<i32>(textureDimensions(hdr)) - 1;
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
    // spec: SPEC-POST-AA-LENTE §2.4 — peso do bloom somado ao HDR antes do tonemap. Com k = 0 a
    // textura não é lida: o caminho neutro é bit a bit o de antes.
    if (tone.bloom.x > 0.0) {
        let bloom_dim = vec2<i32>(textureDimensions(bloom));
        let hdr_dim = vec2<i32>(textureDimensions(hdr));
        if (bloom_dim.x == hdr_dim.x && bloom_dim.y == hdr_dim.y) {
            color += textureLoad(bloom, coord, 0).rgb * tone.bloom.x;
        } else {
            let bp = (vec2<f32>(coord) + 0.5) * (vec2<f32>(bloom_dim) / vec2<f32>(hdr_dim)) - 0.5;
            let b0 = clamp(vec2<i32>(floor(bp)), vec2<i32>(0), bloom_dim - 1);
            let b1 = clamp(b0 + vec2<i32>(1, 1), vec2<i32>(0), bloom_dim - 1);
            let f = clamp(bp - vec2<f32>(b0), vec2<f32>(0.0), vec2<f32>(1.0));
            let c00 = textureLoad(bloom, vec2<i32>(b0.x, b0.y), 0).rgb;
            let c10 = textureLoad(bloom, vec2<i32>(b1.x, b0.y), 0).rgb;
            let c01 = textureLoad(bloom, vec2<i32>(b0.x, b1.y), 0).rgb;
            let c11 = textureLoad(bloom, vec2<i32>(b1.x, b1.y), 0).rgb;
            let b_rgb = mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
            color += b_rgb * tone.bloom.x;
        }
    }
    color *= tone.exposure;
    // Saturação em linear (Rec.709), antes do ACES.
    let luma = dot(color, vec3<f32>(0.2126, 0.7152, 0.0722));
    color = mix(vec3<f32>(luma), color, tone.saturation);
    // Vinheta em linear, antes do ACES.
    if (tone.vignette > 0.0) {
        let size = vec2<f32>(textureDimensions(hdr));
        let uv = in.position.xy / size * 2.0 - vec2<f32>(1.0);
        let falloff = 1.0 - clamp(dot(uv, uv) * 0.25, 0.0, 1.0);
        color *= mix(1.0, falloff, tone.vignette);
    }
    // Saturação com k > 1 pode deixar canal negativo: o ACES espera luz não negativa.
    let ldr = aces_hill(max(color, vec3<f32>(0.0)), tone.tone_map_scale);
    // W36: OETF sRGB exata + dither de ½ LSB antes de quantizar em 8 bits. A prévia usa sempre a
    // amostra 0 (padrão fixo); o still incrementa `dither.x` por amostra e a média cancela o ruído.
    let sample = u32(tone.dither.x);
    let offset = dither_lsb(u32(coord.x), u32(coord.y), sample);
    return vec4<f32>(encode_srgb_8(ldr, offset), 1.0);
}
