// F5.1/F5.4: empacota o GBuffer do quadro para o traço e o denoiser do GI.
//
// O GBuffer guarda profundidade em `Depth32Float` e materiais em `Rgba8Unorm`/`Rgba8UnormSrgb`, mas
// o traço (`gi_trace.wgsl`) lê `texture_2d<f32>` e o denoiser (`denoise_temporal.wgsl`) espera
// `R32Float` (profundidade linear bruta), `Rgba16Float` (normal/albedo) e `R32Uint` (material).
// Este compute converte uma vez, na resolução do traço (cheia ou meia), sem `write_texture` em
// `Depth32Float` (proibido pelo wgpu).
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

@compute @workgroup_size(8, 8)
fn cs_pack(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= p.sizes.x || id.y >= p.sizes.y) {
        return;
    }
    let coord = vec2<i32>(id.xy);
    // Centro do texel de meia resolução em coordenadas da tela cheia (nearest downsample). A borda é
    // limitada às dimensões do GBuffer (tela ímpar não lê fora do quadro).
    let dims = vec2<i32>(textureDimensions(gbuffer_depth)) - vec2<i32>(1);
    let full = min(coord * i32(p.sizes.z) + vec2<i32>(i32(p.sizes.z / 2u)), dims);
    let raw = textureLoad(gbuffer_depth, full, 0);
    let normal = textureLoad(gbuffer_normal, full, 0);
    let material = textureLoad(gbuffer_material, full, 0);
    let albedo = textureLoad(gbuffer_albedo, full, 0);
    textureStore(depth_out, coord, vec4<f32>(raw, 0.0, 0.0, 0.0));
    textureStore(normal_out, coord, vec4<f32>(normal.xyz, 1.0));
    textureStore(material_out, coord, vec4<u32>(pack_material(material), 0u, 0u, 0u));
    textureStore(albedo_out, coord, vec4<f32>(albedo.rgb, 1.0));
}
