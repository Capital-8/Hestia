// W15c — IBL do céu: pré-filtro GGX determinístico do mapa octaédrico do céu (7 mips, mip 6 =
// irradiância difusa) e LUT de BRDF do split-sum (x = NdotV², y = rugosidade). A referência é
// `ibl_cpu.rs` (mesma matemática; literais nos testes). Módulo independente do frame graph.
//
// `cs_prefilter` escreve um mip por dispatch (uniforme `IblParams.mip`, 0 amostras = cópia do céu);
// `cs_brdf_lut` escreve a LUT 64² com 128 amostras de baixa discrepância (sem jitter). As saídas são
// `Rgba16Float` (radiância linear) e `Rgba16Float` (A no R, B no G; os outros canais em 0 e 1) — as
// duas em 16F porque é o formato de meia precisão com `STORAGE_BINDING` garantido no wgpu básico
// (`rg16float` não serve para armazenamento). Nenhum pixel sai do crate.
//
// W54: cada amostra do pré-filtro compõe `céu · transmitância + radiância · escala` com o cache de
// direção hemisférico das nuvens (`clouds_cache`): `cloud_flags = 0` devolve o céu intacto (caminho
// de hoje) e `origin.xy` desloca o bloco do pré-filtro amortizado (mesma UV do mip inteiro).
//
// Desvios declarados: bordas do octaedro suavizadas por 1 texel do sampler bilinear; o 3º canal da
// LUT do Enscape (Fresnel difuso − 0,5) não existe nesta frente.

const PI: f32 = 3.14159265358979;

// spec: SPEC-MATERIAIS-PBR §2.3 — `mip = sqrt(r)·5`: o GGX vai do mip 0 ao mip 5.
const GGX_MIP_MAX: u32 = 5u;
// spec: SPEC-MATERIAIS-PBR §2.3 — mapa pré-filtrado com 7 mips (mip 6 = irradiância difusa).
const PREFILTER_MIPS: u32 = 7u;
// spec: SPEC-MATERIAIS-PBR §2.3 — 128 amostras GGX por texel.
const IBL_SAMPLE_COUNT: u32 = 128u;
// ficha W15c — semente fixa do jitter por texel (determinismo; 0x48455354 = "HEST").
const IBL_SEED: u32 = 0x48455354u;

struct IblParams {
    mip: u32,
    sample_count: u32,
    seed: u32,
    source_size: u32,
    // W54: (origem_x, origem_y, nuvens_ligadas, 0) do bloco amortizado.
    origin: vec4<u32>,
    // W54: (escala_radiância→working, fade_de_abertura, 0, 0).
    cloud: vec4<f32>,
};

@group(0) @binding(0) var sky_tex: texture_2d<f32>;
@group(0) @binding(1) var sky_sampler: sampler;
@group(0) @binding(2) var<uniform> params: IblParams;
// W54: cache de direção hemisférico das nuvens (`Rgba32Float`, sem filtro).
@group(0) @binding(3) var cloud_radiance_tex: texture_2d<f32>;
@group(0) @binding(4) var cloud_transmittance_tex: texture_2d<f32>;
@group(1) @binding(0) var prefiltered_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var brdf_out: texture_storage_2d<rgba16float, write>;

// ---------------------------------------------------------------------------------------------
// Octaedro (mesma convenção de `render_raster::octahedral` / `gbuffer.wgsl`)
// ---------------------------------------------------------------------------------------------

fn sign_not_zero(value: f32) -> f32 {
    return select(-1.0, 1.0, value >= 0.0);
}

fn oct_decode(encoded: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(encoded.x, encoded.y, 1.0 - abs(encoded.x) - abs(encoded.y));
    if (n.z < 0.0) {
        let folded_x = (1.0 - abs(n.y)) * sign_not_zero(n.x);
        let folded_y = (1.0 - abs(n.x)) * sign_not_zero(n.y);
        n.x = folded_x;
        n.y = folded_y;
    }
    return normalize(n);
}

fn oct_encode(n: vec3<f32>) -> vec2<f32> {
    let sum = abs(n.x) + abs(n.y) + abs(n.z);
    var point = vec2<f32>(n.x / sum, n.y / sum);
    if (n.z < 0.0) {
        let folded_x = (1.0 - abs(point.y)) * sign_not_zero(point.x);
        let folded_y = (1.0 - abs(point.x)) * sign_not_zero(point.y);
        point = vec2<f32>(folded_x, folded_y);
    }
    return point;
}

fn dir_from_uv(uv: vec2<f32>) -> vec3<f32> {
    return oct_decode(uv * 2.0 - vec2<f32>(1.0, 1.0));
}

fn uv_from_dir(dir: vec3<f32>) -> vec2<f32> {
    return oct_encode(dir) * 0.5 + vec2<f32>(0.5, 0.5);
}

fn sample_sky(dir: vec3<f32>) -> vec3<f32> {
    return textureSampleLevel(sky_tex, sky_sampler, uv_from_dir(dir), 0.0).rgb;
}

// ---------------------------------------------------------------------------------------------
// W54 — nuvens no mapa do ambiente (espelho de `clouds_cache::direction_to_uv`/`sample_bilinear`)
// ---------------------------------------------------------------------------------------------

fn cloud_uv(dir: vec3<f32>) -> vec2<f32> {
    let len = length(dir);
    let n = select(vec3<f32>(0.0, 0.0, 1.0), dir / max(len, 1e-20), len > 1e-20);
    let z = max(n.z, 0.0);
    let sum = max(abs(n.x) + abs(n.y) + z, 1e-6);
    let ox = n.x / sum;
    let oy = n.y / sum;
    return clamp(vec2<f32>(0.5 * (ox + oy) + 0.5, 0.5 * (ox - oy) + 0.5), vec2<f32>(0.0), vec2<f32>(1.0));
}

fn cloud_texel(tex: texture_2d<f32>, x: i32, y: i32) -> vec4<f32> {
    let dims = vec2<i32>(textureDimensions(tex));
    return textureLoad(tex, clamp(vec2<i32>(x, y), vec2<i32>(0), dims - vec2<i32>(1)), 0);
}

// Bilinear no mapa octaédrico hemisférico com borda fixa (todas as arestas em `dir.z = 0`).
fn sample_cloud(tex: texture_2d<f32>, uv: vec2<f32>) -> vec4<f32> {
    let dims = vec2<f32>(textureDimensions(tex));
    let x = clamp(uv.x, 0.0, 1.0) * dims.x - 0.5;
    let y = clamp(uv.y, 0.0, 1.0) * dims.y - 0.5;
    let base = vec2<i32>(floor(vec2<f32>(x, y)));
    let frac = vec2<f32>(x, y) - floor(vec2<f32>(x, y));
    let t00 = cloud_texel(tex, base.x, base.y);
    let t10 = cloud_texel(tex, base.x + 1, base.y);
    let t01 = cloud_texel(tex, base.x, base.y + 1);
    let t11 = cloud_texel(tex, base.x + 1, base.y + 1);
    return mix(mix(t00, t10, frac.x), mix(t01, t11, frac.x), frac.y);
}

// Composição `céu · T + L · escala` com o fade de abertura. Sem nuvens (`origin.z = 0`) é o céu.
fn sample_at(dir: vec3<f32>) -> vec3<f32> {
    let sky = sample_sky(dir);
    if (params.origin.z == 0u) {
        return sky;
    }
    let uv = cloud_uv(dir);
    let radiance = sample_cloud(cloud_radiance_tex, uv);
    let transmittance = sample_cloud(cloud_transmittance_tex, uv);
    let lit = sky * transmittance.r + radiance.rgb * params.cloud.x;
    return mix(sky, lit, clamp(params.cloud.y, 0.0, 1.0));
}

// ---------------------------------------------------------------------------------------------
// Sequência determinística e amostragem
// ---------------------------------------------------------------------------------------------

fn hash_u32(value_in: u32) -> u32 {
    var value = value_in;
    value = value ^ (value >> 16u);
    value = value * 0x7feb352du;
    value = value ^ (value >> 15u);
    value = value * 0x846ca68bu;
    value = value ^ (value >> 16u);
    return value;
}

fn hash01(seed: u32) -> f32 {
    return f32(hash_u32(seed)) * (1.0 / 4294967296.0);
}

fn radical_inverse_vdc(bits_in: u32) -> f32 {
    var bits = bits_in;
    bits = (bits << 16u) | (bits >> 16u);
    bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);
    bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);
    bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);
    bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);
    return f32(bits) * 2.3283064e-10;
}

fn hammersley(index: u32, count: u32, jitter: vec2<f32>) -> vec2<f32> {
    let base = vec2<f32>(f32(index) / f32(count), radical_inverse_vdc(index));
    return fract(base + jitter);
}

fn tangent_to_world(v: vec3<f32>, n: vec3<f32>) -> vec3<f32> {
    let up = select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(n.z) >= 0.999);
    let t = normalize(cross(up, n));
    let b = cross(n, t);
    return vec3<f32>(v.x * t.x + v.y * b.x + v.z * n.x, v.x * t.y + v.y * b.y + v.z * n.y, v.x * t.z + v.y * b.z + v.z * n.z);
}

fn importance_sample_ggx(xi: vec2<f32>, n: vec3<f32>, alpha: f32) -> vec3<f32> {
    let a2 = alpha * alpha;
    let phi = 2.0 * PI * xi.x;
    let cos_theta = sqrt(max((1.0 - xi.y) / (1.0 + (a2 - 1.0) * xi.y), 0.0));
    let sin_theta = sqrt(max(1.0 - cos_theta * cos_theta, 0.0));
    return tangent_to_world(vec3<f32>(sin_theta * cos(phi), sin_theta * sin(phi), cos_theta), n);
}

fn importance_sample_cosine(xi: vec2<f32>, n: vec3<f32>) -> vec3<f32> {
    let phi = 2.0 * PI * xi.x;
    let cos_theta = sqrt(max(1.0 - xi.y, 0.0));
    let sin_theta = sqrt(max(xi.y, 0.0));
    return tangent_to_world(vec3<f32>(sin_theta * cos(phi), sin_theta * sin(phi), cos_theta), n);
}

fn roughness_for_mip(mip: u32) -> f32 {
    if (mip >= GGX_MIP_MAX) {
        return 1.0;
    }
    let sqrt_r = f32(mip) / f32(GGX_MIP_MAX);
    return sqrt_r * sqrt_r;
}

fn v_smith_ggx_correlated(n_dot_l: f32, n_dot_v: f32, alpha: f32) -> f32 {
    let a2 = alpha * alpha;
    let lambda_v = n_dot_l * sqrt(n_dot_v * n_dot_v * (1.0 - a2) + a2);
    let lambda_h = n_dot_v * sqrt(n_dot_l * n_dot_l * (1.0 - a2) + a2);
    return 0.5 / (lambda_v + lambda_h);
}

fn pow5(value: f32) -> f32 {
    let squared = value * value;
    return squared * squared * value;
}

// ---------------------------------------------------------------------------------------------
// Pré-filtro (um mip por dispatch)
// ---------------------------------------------------------------------------------------------

@compute @workgroup_size(8, 8, 1)
fn cs_prefilter(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = textureDimensions(prefiltered_out);
    // W54: o bloco amortizado soma a origem; a UV continua sendo a do mip inteiro.
    let texel = vec2<u32>(id.xy) + params.origin.xy;
    if (texel.x >= size.x || texel.y >= size.y) {
        return;
    }
    let uv = (vec2<f32>(f32(texel.x), f32(texel.y)) + vec2<f32>(0.5, 0.5)) / vec2<f32>(f32(size.x), f32(size.y));
    let n = dir_from_uv(uv);
    let key = params.seed ^ (texel.x * 0x9e3779b9u) ^ (texel.y * 0x85ebca6bu) ^ (params.mip * 0xc2b2ae3du);
    let jitter = vec2<f32>(hash01(key), hash01(key ^ 0x27d4eb2fu));
    var result = vec3<f32>(0.0, 0.0, 0.0);
    if (params.sample_count == 0u) {
        // Desligado: efeito zero, cada mip reproduz o céu na direção do texel.
        result = sample_at(n);
    } else if (params.mip > GGX_MIP_MAX) {
        // Mip 6: irradiância difusa por convolução cosseno.
        var sum = vec3<f32>(0.0, 0.0, 0.0);
        for (var i = 0u; i < params.sample_count; i = i + 1u) {
            let xi = hammersley(i, params.sample_count, jitter);
            sum = sum + sample_at(importance_sample_cosine(xi, n));
        }
        result = sum / f32(params.sample_count);
    } else {
        let roughness = roughness_for_mip(params.mip);
        let alpha = roughness * roughness;
        var sum = vec3<f32>(0.0, 0.0, 0.0);
        var weight = 0.0;
        for (var i = 0u; i < params.sample_count; i = i + 1u) {
            let xi = hammersley(i, params.sample_count, jitter);
            let half = importance_sample_ggx(xi, n, alpha);
            let n_dot_h = dot(n, half);
            let light = 2.0 * n_dot_h * half - n;
            let n_dot_l = max(dot(n, light), 0.0);
            if (n_dot_l > 0.0) {
                sum = sum + sample_at(light) * n_dot_l;
                weight = weight + n_dot_l;
            }
        }
        if (weight > 0.0) {
            result = sum / weight;
        }
    }
    textureStore(prefiltered_out, texel, vec4<f32>(result, 1.0));
}

// ---------------------------------------------------------------------------------------------
// LUT de BRDF do split-sum (x = NdotV², y = rugosidade)
// ---------------------------------------------------------------------------------------------

@compute @workgroup_size(8, 8, 1)
fn cs_brdf_lut(@builtin(global_invocation_id) id: vec3<u32>) {
    let size = textureDimensions(brdf_out);
    if (id.x >= size.x || id.y >= size.y) {
        return;
    }
    let samples = params.sample_count;
    if (samples == 0u) {
        // Defensivo: a LUT é material, nunca desligada; espelho branco.
        textureStore(brdf_out, id.xy, vec4<f32>(1.0, 0.0, 0.0, 1.0));
        return;
    }
    let dims = vec2<f32>(f32(size.x), f32(size.y));
    let n_dot_v_sq = (f32(id.x) + 0.5) / dims.x;
    let n_dot_v = sqrt(n_dot_v_sq);
    let roughness = (f32(id.y) + 0.5) / dims.y;
    let alpha = roughness * roughness;
    let view = vec3<f32>(sqrt(max(1.0 - n_dot_v_sq, 0.0)), 0.0, n_dot_v);
    let normal = vec3<f32>(0.0, 0.0, 1.0);
    var sum_a = 0.0;
    var sum_b = 0.0;
    for (var i = 0u; i < samples; i = i + 1u) {
        let xi = hammersley(i, samples, vec2<f32>(0.0, 0.0));
        let half = importance_sample_ggx(xi, normal, alpha);
        let v_dot_h = max(dot(view, half), 0.0);
        let light = 2.0 * v_dot_h * half - view;
        let n_dot_l = max(light.z, 0.0);
        if (n_dot_l > 0.0) {
            let n_dot_h = max(half.z, 1e-6);
            let g_vis = 4.0 * n_dot_l * v_smith_ggx_correlated(n_dot_l, n_dot_v, alpha) * v_dot_h / n_dot_h;
            let fc = pow5(1.0 - v_dot_h);
            sum_a = sum_a + (1.0 - fc) * g_vis;
            sum_b = sum_b + fc * g_vis;
        }
    }
    textureStore(brdf_out, id.xy, vec4<f32>(sum_a / f32(samples), sum_b / f32(samples), 0.0, 1.0));
}
