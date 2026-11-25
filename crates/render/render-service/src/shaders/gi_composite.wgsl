// F5.5 (composição): soma a irradiância indireta do GI ao ambiente difuso do HDR.
//
// O denoiser do GI entrega a irradiância filtrada **sem albedo** (média de radiância dos raios, que
// para amostragem cosseno é `E/π`). A saída difusa de Lambert é `albedo/π · E = albedo · mean(L)`;
// portanto a contribuição é `albedo·(1−metalness)·irradiância`, com o `1/π` aplicado uma única vez
// (na própria definição de irradiância do traço). O passe é aditivo sobre o `hdr` já composto por
// `fs_direct` + `fs_ambient` e só roda com o GI ligado; desligado, não existe passe nem pixel.
//
// A irradiância pode estar em meia resolução (preset `balanced`): é amostrada com filtro linear.

struct CompositeParams {
    // x, y: resolução cheia; z, w: 1/largura, 1/altura.
    screen: vec4<f32>,
};

@group(0) @binding(0) var<uniform> p: CompositeParams;
@group(0) @binding(1) var gi_irradiance: texture_2d<f32>;
@group(0) @binding(2) var gi_sampler: sampler;
@group(0) @binding(3) var gbuffer_albedo: texture_2d<f32>;
@group(0) @binding(4) var gbuffer_material: texture_2d<f32>;
@group(0) @binding(5) var gbuffer_depth: texture_depth_2d;

@vertex
fn vs_composite(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    let corner = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
    return vec4<f32>(corner * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn fs_composite(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(position.xy);
    // Fundo (céu) não recebe GI difusa: o nó `gi-trace` devolve confiança 1 e radiância 0 ali.
    if (textureLoad(gbuffer_depth, coord, 0) <= 0.0) {
        return vec4<f32>(0.0, 0.0, 0.0, 0.0);
    }
    let uv = position.xy * p.screen.zw;
    let irradiance = textureSampleLevel(gi_irradiance, gi_sampler, uv, 0.0).rgb;
    let albedo = textureLoad(gbuffer_albedo, coord, 0).rgb;
    let metalness = textureLoad(gbuffer_material, coord, 0).r;
    return vec4<f32>(albedo * (1.0 - metalness) * irradiance, 0.0);
}
