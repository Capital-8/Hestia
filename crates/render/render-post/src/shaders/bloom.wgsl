// Bloom barato (W39) com a mesma aparência do W13a (SPEC-POST-AA-LENTE §2.2–§2.3):
// `cs_prefilter` reduz a cor da tela à metade com uma única busca bilinear (média 2×2), já com o
// limiar e a média de Karis; `cs_down` faz a cadeia de 13 taps de Jimenez/COD a partir da metade;
// `cs_up` faz o tent 3×3 com quatro buscas bilineares (±0,5 texel, peso 0,25 cada) e a mistura
// entre níveis; `cs_up_final` leva a metade à tela com uma busca bilinear. Espelho em CPU:
// `src/bloom_cpu.rs` (mesma ordem de operações e mesmos literais). Quem compõe
// `c + bloom·intensity` é o tonemap (`§2.4`): este shader não aplica o peso.
//
// Ordem do kernel na CPU (`BLOOM_OFFSETS`): 4 cantos ±1, 4 diagonais ±2, 4 axiais ±2 (texels da
// fonte); centro com peso 0,125. Os offsets são em texels da fonte (textureSampleLevel com filtro
// linear devolve a média 2×2 no texel central do destino).

struct Bloom {
    // (limiar, knee, blend, raio)
    shape: vec4<f32>,
    // (aplicar limiar no prefilter, 0, 0, 0)
    flags: vec4<u32>,
};

@group(0) @binding(0) var<uniform> bloom: Bloom;
@group(1) @binding(0) var source_tex: texture_2d<f32>;
@group(1) @binding(1) var source_sampler: sampler;
@group(1) @binding(2) var dst_tex: texture_storage_2d<rgba16float, write>;
@group(1) @binding(3) var blend_tex: texture_2d<f32>;

// spec: SPEC-POST-AA-LENTE §2.2 — k = 1e-4 na média de Karis.
const KARIS_K: f32 = 0.0001;
// spec: SPEC-POST-AA-LENTE §2.2 — equação efetiva: centro 0,125.
const W_CENTER: f32 = 0.125;
// spec: SPEC-POST-AA-LENTE §2.2 — cantos ±1 com 0,125 cada.
const W_CORNER: f32 = 0.125;
// spec: SPEC-POST-AA-LENTE §2.2 — axiais ±2 com 0,0625 cada.
const W_AXIAL: f32 = 0.0625;
// spec: SPEC-POST-AA-LENTE §2.2 — diagonais ±2 com 0,03125 cada.
const W_DIAGONAL: f32 = 0.03125;
// spec: SPEC-POST-AA-LENTE §2.3 — tent 3×3 (centro 4/16, arestas 2/16, diagonais 1/16) em quatro
// buscas bilineares de peso 0,25; o kernel inteiro soma 1.
const W_TENT: f32 = 0.25;
// spec: SPEC-POST-AA-LENTE §2.2 — FIX_INFINITE_FLOATS satura em ±65504.
const FLOAT_MAX: f32 = 65504.0;

const CORNERS: array<vec2<f32>, 4> = array<vec2<f32>, 4>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(1.0, -1.0),
    vec2<f32>(-1.0, 1.0),
    vec2<f32>(1.0, 1.0),
);
const DIAGONALS: array<vec2<f32>, 4> = array<vec2<f32>, 4>(
    vec2<f32>(-2.0, -2.0),
    vec2<f32>(2.0, -2.0),
    vec2<f32>(-2.0, 2.0),
    vec2<f32>(2.0, 2.0),
);
const AXIALS: array<vec2<f32>, 4> = array<vec2<f32>, 4>(
    vec2<f32>(-2.0, 0.0),
    vec2<f32>(2.0, 0.0),
    vec2<f32>(0.0, -2.0),
    vec2<f32>(0.0, 2.0),
);
const TENT_TAPS: array<vec2<f32>, 4> = array<vec2<f32>, 4>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(1.0, -1.0),
    vec2<f32>(-1.0, 1.0),
    vec2<f32>(1.0, 1.0),
);

fn luma(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn sanitize(c: vec3<f32>) -> vec3<f32> {
    let finite = vec3<f32>(
        select(c.x, 0.0, c.x != c.x),
        select(c.y, 0.0, c.y != c.y),
        select(c.z, 0.0, c.z != c.z),
    );
    return clamp(finite, vec3<f32>(-FLOAT_MAX), vec3<f32>(FLOAT_MAX));
}

fn karis(c: vec3<f32>) -> vec3<f32> {
    return c / (1.0 + luma(c) * KARIS_K);
}

// Limiar suave em luminância: degrau quando knee = 0, `smoothstep` quando knee > 0.
fn threshold_weight(value_luma: f32) -> f32 {
    if (bloom.shape.y <= 0.0) {
        if (value_luma > bloom.shape.x) { return 1.0; }
        return 0.0;
    }
    return smoothstep(bloom.shape.x, bloom.shape.x + bloom.shape.y, value_luma);
}

// Um tap do downsample de 13: satura não finitos e aplica a média de Karis.
fn tap(uv: vec2<f32>) -> vec3<f32> {
    return karis(sanitize(textureSampleLevel(source_tex, source_sampler, uv, 0.0).rgb));
}

fn tent_upsample(uv: vec2<f32>) -> vec3<f32> {
    let texel = vec2<f32>(1.0) / vec2<f32>(textureDimensions(source_tex));
    // Raio 1,0 = 0,5 texel da fonte: as quatro buscas bilineares reconstroem o tent 3×3.
    let t = texel * (bloom.shape.w * 0.5);
    var tent = textureSampleLevel(source_tex, source_sampler, uv + TENT_TAPS[0] * t, 0.0).rgb;
    tent += textureSampleLevel(source_tex, source_sampler, uv + TENT_TAPS[1] * t, 0.0).rgb;
    tent += textureSampleLevel(source_tex, source_sampler, uv + TENT_TAPS[2] * t, 0.0).rgb;
    tent += textureSampleLevel(source_tex, source_sampler, uv + TENT_TAPS[3] * t, 0.0).rgb;
    return tent * W_TENT;
}

// Primeiro nível: tela cheia → metade em uma busca bilinear (média 2×2), com limiar e Karis.
@compute @workgroup_size(8, 8, 1)
fn cs_prefilter(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<u32>(textureDimensions(dst_tex));
    if (any(id.xy >= size)) {
        return;
    }
    let uv = (vec2<f32>(id.xy) + vec2<f32>(0.5)) / vec2<f32>(size);
    var c = sanitize(textureSampleLevel(source_tex, source_sampler, uv, 0.0).rgb);
    if (bloom.flags.x == 1u) {
        c = c * threshold_weight(luma(c));
    }
    textureStore(dst_tex, id.xy, vec4<f32>(sanitize(karis(c)), 1.0));
}

// Níveis 1..n−1: downsample de 13 taps (Jimenez/COD) a partir da metade.
@compute @workgroup_size(8, 8, 1)
fn cs_down(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<u32>(textureDimensions(dst_tex));
    if (any(id.xy >= size)) {
        return;
    }
    let uv = (vec2<f32>(id.xy) + vec2<f32>(0.5)) / vec2<f32>(size);
    let texel = vec2<f32>(1.0) / vec2<f32>(textureDimensions(source_tex));
    var acc = tap(uv) * W_CENTER;
    for (var q = 0u; q < 4u; q++) {
        acc += tap(uv + CORNERS[q] * texel) * W_CORNER;
        acc += tap(uv + DIAGONALS[q] * texel) * W_DIAGONAL;
        acc += tap(uv + AXIALS[q] * texel) * W_AXIAL;
    }
    textureStore(dst_tex, id.xy, vec4<f32>(sanitize(acc), 1.0));
}

// Upsample encadeado: tent 3×3 e `mix(tent, BlendSource[mesmo texel], blend)` (`§2.3`).
@compute @workgroup_size(8, 8, 1)
fn cs_up(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<u32>(textureDimensions(dst_tex));
    if (any(id.xy >= size)) {
        return;
    }
    let uv = (vec2<f32>(id.xy) + vec2<f32>(0.5)) / vec2<f32>(size);
    let tent = tent_upsample(uv);
    let blended = mix(sanitize(tent), sanitize(textureLoad(blend_tex, vec2<i32>(id.xy), 0).rgb), bloom.shape.z);
    textureStore(dst_tex, id.xy, vec4<f32>(sanitize(blended), 1.0));
}

// Nível 0 (metade) → tela cheia: uma busca bilinear basta para o halo já suavizado.
@compute @workgroup_size(8, 8, 1)
fn cs_up_final(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<u32>(textureDimensions(dst_tex));
    if (any(id.xy >= size)) {
        return;
    }
    let uv = (vec2<f32>(id.xy) + vec2<f32>(0.5)) / vec2<f32>(size);
    let bloom_color = textureSampleLevel(source_tex, source_sampler, uv, 0.0).rgb;
    textureStore(dst_tex, id.xy, vec4<f32>(sanitize(bloom_color), 1.0));
}
