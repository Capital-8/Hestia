// F5.4: `beauty = radiância do traço × albedo`, a entrada demodulada do denoiser do GI.
//
// O `gi_trace` devolve a radiância **sem albedo** (a média das cores dos raios) e a confiança em
// `a`. O denoiser demodula `beauty / albedo` no temporal e reaplica o albedo na remodulação; por
// isso a entrada precisa ser `radiância × albedo`, sem tocar na confiança.

struct BeautyParams {
    // x, y: resolução do traço; z, w: 0.
    sizes: vec4<u32>,
};

@group(0) @binding(0) var<uniform> p: BeautyParams;

@group(1) @binding(0) var raw_radiance: texture_2d<f32>;
@group(1) @binding(1) var albedo_tex: texture_2d<f32>;
@group(1) @binding(2) var beauty_out: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn cs_beauty(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= p.sizes.x || id.y >= p.sizes.y) {
        return;
    }
    let coord = vec2<i32>(id.xy);
    let raw = textureLoad(raw_radiance, coord, 0);
    let albedo = textureLoad(albedo_tex, coord, 0).rgb;
    textureStore(beauty_out, coord, vec4<f32>(raw.rgb * albedo, raw.a));
}
