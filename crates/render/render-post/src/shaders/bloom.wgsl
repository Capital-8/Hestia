// Bloom físico (W13a, SPEC-POST-AA-LENTE §2.2–§2.3): downsample de 13 taps com média de Karis e
// upsample em tent 3×3 com mistura entre níveis. Espelho em CPU: `src/bloom_cpu.rs` (mesma ordem de
// operações e mesmos literais). Quem compõe `c + bloom·intensity` é o tonemap (`§2.4`): este shader
// não aplica o peso.
//
// Ordem do kernel na CPU (`BLOOM_OFFSETS`): 4 cantos ±1, 4 diagonais ±2, 4 axiais ±2 (texels da
// fonte); centro com peso 0,125. Os offsets são em texels da fonte (textureSampleLevel com filtro
// linear devolve a média 2×2 no texel central do destino).

struct Bloom {
    // (limiar, knee, blend, raio)
    shape: vec4<f32>,
    // (aplicar limiar no primeiro nível, 0, 0, 0)
    flags: vec4<u32>,
};

@group(0) @binding(0) var<uniform> bloom: Bloom;
@group(1) @binding(0) var source_tex: texture_2d<f32>;
@group(1) @binding(1) var source_sampler: sampler;
@group(1) @binding(2) var dst_tex: texture_storage_2d<rgba16float, write>;
@group(1) @binding(3) var blend_tex: texture_2d<f32>;
// W26c: fundo do mundo no primeiro downsample. `depth <= 0` = céu; `ext.a > 0,5` = chão sintético.
@group(1) @binding(4) var gbuffer_depth: texture_depth_2d;
@group(1) @binding(5) var gbuffer_ext: texture_2d<f32>;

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
// spec: SPEC-POST-AA-LENTE §2.2 — FIX_INFINITE_FLOATS satura em ±65504.
const FLOAT_MAX: f32 = 65504.0;
// spec: SPEC-POST-AA-LENTE §2.5 — `if (depth == FAR) pixoutput.xyz *= 0.15` no `BlurDownsample`.
const BACKGROUND_ATTENUATION: f32 = 0.15;
// fonte: decisão W26c — o chão sintético é auxiliar de visibilidade, não radiação do projeto: ele
// fica fora do bloom (senão o plano enorme lavava o piso/laje/terreno coplanar que só cobre).
const SYNTHETIC_GROUND_WEIGHT: f32 = 0.0;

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

// Peso do fundo no primeiro nível do down: 1 (projeto), `BACKGROUND_ATTENUATION` (céu) ou
// `SYNTHETIC_GROUND_WEIGHT` (chão sintético, marcado em `ext.a`). Só é chamado com `flags.y = 1`;
// nos demais níveis o peso é 1.
fn background_weight(id: vec2<u32>) -> f32 {
    if (bloom.flags.y == 0u) {
        return 1.0;
    }
    // O nível 0 tem exatamente metade da tela (fonte do bloom): `id·2` é o texel de origem.
    let size = vec2<i32>(textureDimensions(gbuffer_depth));
    let src = clamp(vec2<i32>(id) * 2, vec2<i32>(0), max(size - vec2<i32>(1), vec2<i32>(0)));
    if (textureLoad(gbuffer_depth, src, 0) <= 0.0) {
        return BACKGROUND_ATTENUATION;
    }
    if (textureLoad(gbuffer_ext, src, 0).a > 0.5) {
        return SYNTHETIC_GROUND_WEIGHT;
    }
    return 1.0;
}

// Limiar suave em luminância: degrau quando knee = 0, `smoothstep` quando knee > 0.
fn threshold_weight(value_luma: f32) -> f32 {
    if (bloom.shape.y <= 0.0) {
        if (value_luma > bloom.shape.x) { return 1.0; }
        return 0.0;
    }
    return smoothstep(bloom.shape.x, bloom.shape.x + bloom.shape.y, value_luma);
}

// Um tap do downsample: satura não finitos e, só no primeiro nível, aplica o limiar antes do Karis.
fn tap(uv: vec2<f32>) -> vec3<f32> {
    var c = sanitize(textureSampleLevel(source_tex, source_sampler, uv, 0.0).rgb);
    if (bloom.flags.x == 1u) {
        c = c * threshold_weight(luma(c));
    }
    return karis(c);
}

fn tent_upsample(uv: vec2<f32>) -> vec3<f32> {
    let texel = vec2<f32>(1.0) / vec2<f32>(textureDimensions(source_tex));
    let t = texel * bloom.shape.w;
    var tent = 2.0 * textureSampleLevel(source_tex, source_sampler, uv, 0.0).rgb;
    tent += textureSampleLevel(source_tex, source_sampler, uv + vec2<f32>(t.x, 0.0), 0.0).rgb;
    tent += textureSampleLevel(source_tex, source_sampler, uv + vec2<f32>(-t.x, 0.0), 0.0).rgb;
    tent += textureSampleLevel(source_tex, source_sampler, uv + vec2<f32>(0.0, t.y), 0.0).rgb;
    tent += textureSampleLevel(source_tex, source_sampler, uv + vec2<f32>(0.0, -t.y), 0.0).rgb;
    tent *= 2.0;
    tent += textureSampleLevel(source_tex, source_sampler, uv + vec2<f32>(t.x, t.y), 0.0).rgb;
    tent += textureSampleLevel(source_tex, source_sampler, uv + vec2<f32>(-t.x, -t.y), 0.0).rgb;
    tent += textureSampleLevel(source_tex, source_sampler, uv + vec2<f32>(-t.x, t.y), 0.0).rgb;
    tent += textureSampleLevel(source_tex, source_sampler, uv + vec2<f32>(t.x, -t.y), 0.0).rgb;
    // Centro 2, arestas 1, diagonais 1, depois ×2 e ÷16: pesos 4/16, 2/16 e 1/16 (soma 1).
    return tent / 16.0;
}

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
    textureStore(dst_tex, id.xy, vec4<f32>(sanitize(acc * background_weight(id.xy)), 1.0));
}

@compute @workgroup_size(8, 8, 1)
fn cs_up(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<u32>(textureDimensions(dst_tex));
    if (any(id.xy >= size)) {
        return;
    }
    let uv = (vec2<f32>(id.xy) + vec2<f32>(0.5)) / vec2<f32>(size);
    let tent = tent_upsample(uv);
    // `§2.3`: `mix(tent, BlendSource[mesmo texel], blend)`.
    let blended = mix(sanitize(tent), sanitize(textureLoad(blend_tex, vec2<i32>(id.xy), 0).rgb), bloom.shape.z);
    textureStore(dst_tex, id.xy, vec4<f32>(sanitize(blended), 1.0));
}

@compute @workgroup_size(8, 8, 1)
fn cs_up_final(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = vec2<u32>(textureDimensions(dst_tex));
    if (any(id.xy >= size)) {
        return;
    }
    let uv = (vec2<f32>(id.xy) + vec2<f32>(0.5)) / vec2<f32>(size);
    textureStore(dst_tex, id.xy, vec4<f32>(sanitize(tent_upsample(uv)), 1.0));
}
