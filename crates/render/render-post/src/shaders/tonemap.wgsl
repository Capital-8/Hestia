// Tonemap (F2.6a/F2.6b): exposição, saturação e vinheta em linear, depois ACES Hill (RRT+ODT).
// Ordem (SPEC-COLOR-MANAGEMENT §7.3 itens 8–9, correção em relação ao original, que faz a grade depois):
//   c = hdr · exposure → saturação (Rec.709, linear) → vinheta (linear) → ACES Hill(toneMapScale) → saturate.
// O destino é `ldr.linear` em `Rgba8Unorm`; a OETF sRGB e o PNG acontecem no `encode`, fora do
// frame time (`SPEC-POST-AA-LENTE §9.2`). A exposição vem do uniform: manual (`ToneParams`) ou medida pelo
// passe `exposure` (F2.6b, cópia no mesmo encoder). O bloom é somado ao HDR antes da exposição
// quando `tone.bloom.x > 0` (`SPEC-POST-AA-LENTE §2.4`); sem AA ou tint.
// Espelho em CPU das mesmas fórmulas: `src/tonemap_cpu.rs`. Manter os dois idênticos.

struct Tone {
    exposure: f32,
    saturation: f32,
    vignette: f32,
    tone_map_scale: f32,
    // x = peso do bloom (`c + bloom·k`, SPEC-POST-AA-LENTE §2.4); yzw reservado.
    bloom: vec4<f32>,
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

@fragment
fn fs_tonemap(in: VsOut) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(in.position.xy);
    var color = textureLoad(hdr, coord, 0).rgb;
    // spec: SPEC-POST-AA-LENTE §2.4 — peso do bloom somado ao HDR antes do tonemap. Com k = 0 a
    // textura não é lida: o caminho neutro é bit a bit o de antes.
    if (tone.bloom.x > 0.0) {
        color += textureLoad(bloom, coord, 0).rgb * tone.bloom.x;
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
    // `ldr.linear`: sem OETF aqui; o encode aplica sRGB e dither.
    return vec4<f32>(ldr, 1.0);
}
