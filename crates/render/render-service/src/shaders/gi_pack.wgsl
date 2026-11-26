// F5.1/F5.4: empacota o GBuffer do quadro para o traço e o denoiser do GI.
//
// O GBuffer guarda profundidade em `Depth32Float` e materiais em `Rgba8Unorm`/`Rgba8UnormSrgb`, mas
// o traço (`gi_trace.wgsl`) lê `texture_2d<f32>` e o denoiser (`denoise_temporal.wgsl`) espera
// `R32Float` (profundidade linear bruta), `Rgba16Float` (normal/albedo) e `R32Uint` (material).
// Este compute converte uma vez, na resolução do traço (cheia, meia ou um quarto), sem `write_texture`
// em `Depth32Float` (proibido pelo wgpu).
//
// ## Amostra representativa do bloco (W29)
//
// Ler só o texel central do bloco `fator × fator` fazia a borda curva de esfera/cilindro virar
// degraus: um bloco que mistura parede e céu (ou duas faces) escolhia a superfície do centro, e a
// origem e a normal do raio ficavam de um lado só. Aqui as `fator²` amostras são lidas e a
// representativa é a do **cluster dominante** (mesma superfície: profundidade relativa e normal
// próximas). Bloco com qualquer geometria nunca escolhe céu (o céu não recebe GI). Empate:
// superfície mais próxima e, depois, menor índice — determinístico. O índice escolhido (0..15) vai
// em `normal.a`; o traço decodifica a posição cheia desse texel para a origem do raio.
//
// Quatro texturas de armazenamento por estágio — o teto de `Limits::default()`
// (`max_storage_textures_per_shader_stage = 4`). Formatos aceitos como `STORAGE_BINDING`:
// `R32Float`, `R32Uint` e `Rgba16Float`.

struct PackParams {
    // x, y: resolução do traço; z: fator (1 = cheia, 2 = meia, 4 = quarto); w: 0.
    sizes: vec4<u32>,
};

@group(0) @binding(0) var<uniform> p: PackParams;

@group(1) @binding(0) var gbuffer_depth: texture_depth_2d;
@group(1) @binding(1) var gbuffer_normal: texture_2d<f32>;
@group(1) @binding(2) var gbuffer_material: texture_2d<f32>;
@group(1) @binding(3) var gbuffer_albedo: texture_2d<f32>;

@group(1) @binding(4) var depth_out: texture_storage_2d<r32float, write>;
@group(1) @binding(5) var normal_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(6) var material_out: texture_storage_2d<r32uint, write>;
@group(1) @binding(7) var albedo_out: texture_storage_2d<rgba16float, write>;

// Fator máximo do traço (`medium` = 4). Estrutural: limita os vetores de amostras do bloco.
const PACK_MAX_SCALE: u32 = 4u;
const PACK_MAX_SAMPLES: u32 = 16u;
// Tolerâncias de "mesma superfície" no bloco: profundidade bruta relativa (reverse-Z, proporcional a
// 1/z) e cosseno entre normais (≈ 18°). Escolha nossa: separa faces de uma quina e mantém a mesma
// parede/laje no mesmo cluster.
// spec: ficha W29 §Objetivo — amostra representativa do bloco por cluster dominante (0,02 e 0,95).
const PACK_DEPTH_REL: f32 = 0.02;
const PACK_NORMAL_COS: f32 = 0.95;

// Identidade estável do material para a rejeição do histórico temporal: os quatro bytes do
// `gbuffer.material` (`metalness`, `specular`, `shading`, `flags`) empacotados em `u32`. O GBuffer
// não tem um índice de material dedicado; esta chave separa superfícies com parâmetros diferentes.
fn pack_material(m: vec4<f32>) -> u32 {
    let r = u32(clamp(m.r, 0.0, 1.0) * 255.0 + 0.5);
    let g = u32(clamp(m.g, 0.0, 1.0) * 255.0 + 0.5);
    let b = u32(clamp(m.b, 0.0, 1.0) * 255.0 + 0.5);
    let a = u32(clamp(m.a, 0.0, 1.0) * 255.0 + 0.5);
    return r | (g << 8u) | (b << 16u) | (a << 24u);
}

// Duas amostras do bloco são a mesma superfície? Céu só casa com céu; geometria exige profundidade
// relativa e normal próximas.
fn same_surface(raw_a: f32, n_a: vec3<f32>, raw_b: f32, n_b: vec3<f32>) -> bool {
    if ((raw_a > 0.0) != (raw_b > 0.0)) {
        return false;
    }
    if (raw_a <= 0.0) {
        return true;
    }
    let rel = abs(raw_a - raw_b) / max(raw_a, raw_b);
    if (rel > PACK_DEPTH_REL) {
        return false;
    }
    return dot(n_a, n_b) >= PACK_NORMAL_COS;
}

@compute @workgroup_size(8, 8)
fn cs_pack(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= p.sizes.x || id.y >= p.sizes.y) {
        return;
    }
    let coord = vec2<i32>(id.xy);
    let scale = clamp(p.sizes.z, 1u, PACK_MAX_SCALE);
    let count = scale * scale;
    let full_dims = vec2<i32>(textureDimensions(gbuffer_depth)) - vec2<i32>(1);
    let base = coord * i32(scale);

    var raws: array<f32, PACK_MAX_SAMPLES>;
    var normals: array<vec3<f32>, PACK_MAX_SAMPLES>;
    for (var i = 0u; i < count; i = i + 1u) {
        let off = vec2<i32>(i32(i % scale), i32(i / scale));
        let c = min(base + off, full_dims);
        raws[i] = textureLoad(gbuffer_depth, c, 0);
        let n = textureLoad(gbuffer_normal, c, 0).xyz;
        let len = length(n);
        normals[i] = select(vec3<f32>(0.0), n / len, len > 1e-6);
    }

    // Cluster dominante entre as amostras de geometria. Sem geometria (bloco de céu), fica a amostra
    // 0; a composição não desenha GI no céu.
    var best = 0u;
    var best_score = 0u;
    var found = false;
    for (var i = 0u; i < count; i = i + 1u) {
        if (raws[i] <= 0.0) {
            continue;
        }
        var score = 0u;
        for (var j = 0u; j < count; j = j + 1u) {
            if (same_surface(raws[i], normals[i], raws[j], normals[j])) {
                score = score + 1u;
            }
        }
        var better = score > best_score;
        if (found && score == best_score) {
            // Empate: superfície mais próxima (bruto reverse-Z maior) e depois menor índice.
            better = raws[i] > raws[best] || (raws[i] == raws[best] && i < best);
        }
        if (!found || better) {
            best = i;
            best_score = score;
            found = true;
        }
    }

    let chosen_off = vec2<i32>(i32(best % scale), i32(best / scale));
    let chosen = min(base + chosen_off, full_dims);
    let material = textureLoad(gbuffer_material, chosen, 0);
    let albedo = textureLoad(gbuffer_albedo, chosen, 0);
    textureStore(depth_out, coord, vec4<f32>(raws[best], 0.0, 0.0, 0.0));
    // `a` = índice da amostra cheia escolhida (0..15, exato em f16); o traço lê para a origem.
    textureStore(normal_out, coord, vec4<f32>(normals[best], f32(best)));
    textureStore(material_out, coord, vec4<u32>(pack_material(material), 0u, 0u, 0u));
    textureStore(albedo_out, coord, vec4<f32>(albedo.rgb, 1.0));
}
