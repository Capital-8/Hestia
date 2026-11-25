// F5.1: histórico do traço do GI (`hdr.history` do quadro anterior).
//
// O traço lê a cor do quadro anterior no ponto do acerto. Para o traço em meia resolução, o
// histórico é reduzido por média 2×2; em resolução cheia, é cópia exata texel a texel. O mesmo
// passe inicializa o histórico no primeiro quadro/reset (lendo o HDR atual de iluminação direta).

struct HistoryParams {
    // x, y: resolução do histórico (= resolução do traço); z: fator (1 ou 2); w: 0.
    sizes: vec4<u32>,
};

@group(0) @binding(0) var<uniform> p: HistoryParams;

@group(1) @binding(0) var hdr_in: texture_2d<f32>;
@group(1) @binding(1) var history_out: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn cs_history(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= p.sizes.x || id.y >= p.sizes.y) {
        return;
    }
    let coord = vec2<i32>(id.xy);
    var value: vec4<f32>;
    let dims = vec2<i32>(textureDimensions(hdr_in)) - vec2<i32>(1);
    if (p.sizes.z == 1u) {
        value = textureLoad(hdr_in, min(coord, dims), 0);
    } else {
        let base = coord * 2;
        let c00 = textureLoad(hdr_in, min(base, dims), 0);
        let c10 = textureLoad(hdr_in, min(base + vec2<i32>(1, 0), dims), 0);
        let c01 = textureLoad(hdr_in, min(base + vec2<i32>(0, 1), dims), 0);
        let c11 = textureLoad(hdr_in, min(base + vec2<i32>(1, 1), dims), 0);
        value = (c00 + c10 + c01 + c11) * 0.25;
    }
    textureStore(history_out, coord, vec4<f32>(value.rgb, 1.0));
}
