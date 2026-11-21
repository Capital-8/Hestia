// Tonemap mínimo da F1: exposição manual + ACES (Narkowicz) + saturação + vinheta.
// O destino é `ldr.linear` em `Rgba8Unorm`; a OETF sRGB e o PNG acontecem no `encode`, fora do
// frame time (`SPEC-POST-AA-LENTE §9.2`). Sem exposição automática, bloom, grade ou AA na F1.

struct Tone {
    exposure: f32,
    saturation: f32,
    vignette: f32,
    pad: f32,
};

@group(0) @binding(0) var<uniform> tone: Tone;
@group(1) @binding(0) var hdr: texture_2d<f32>;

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

fn aces_narkowicz(color: vec3<f32>) -> vec3<f32> {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((color * (a * color + b)) / (color * (c * color + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn fs_tonemap(in: VsOut) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(in.position.xy);
    let hdr_linear = textureLoad(hdr, coord, 0).rgb * tone.exposure;
    var color = aces_narkowicz(hdr_linear);
    let luma = dot(color, vec3<f32>(0.2126, 0.7152, 0.0722));
    color = mix(vec3<f32>(luma), color, tone.saturation);
    if (tone.vignette > 0.0) {
        let size = vec2<f32>(textureDimensions(hdr));
        let uv = in.position.xy / size * 2.0 - vec2<f32>(1.0);
        let falloff = 1.0 - clamp(dot(uv, uv) * 0.25, 0.0, 1.0);
        color *= mix(1.0, falloff, tone.vignette);
    }
    // `ldr.linear`: sem OETF aqui; o encode aplica sRGB e dither.
    return vec4<f32>(clamp(color, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
