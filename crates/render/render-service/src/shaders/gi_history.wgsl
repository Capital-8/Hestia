// F5.1: histórico do traço do GI (`hdr.history` do quadro anterior).
//
// O traço lê a cor do quadro anterior no ponto do acerto. O histórico é mantido na resolução do
// traço (fator `sizes.z` = 1, 2 ou 4): em resolução cheia é cópia texel a texel; em meia/quarto é a
// média do bloco `s × s` correspondente. O mesmo passe inicializa o histórico no primeiro
// quadro/reset (lendo o HDR atual de iluminação direta).

struct HistoryParams {
    // x, y: resolução do histórico (= resolução do traço); z: fator (1, 2 ou 4); w: 0.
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
    let dims = vec2<i32>(textureDimensions(hdr_in)) - vec2<i32>(1);
    let factor = i32(p.sizes.z);
    var value: vec4<f32>;
    if (factor <= 1) {
        value = textureLoad(hdr_in, min(coord, dims), 0);
    } else {
        // Média do bloco `factor × factor` (2×2 em meia, 4×4 em um quarto de resolução).
        let base = coord * factor;
        var sum = vec4<f32>(0.0);
        for (var dy = 0; dy < factor; dy = dy + 1) {
            for (var dx = 0; dx < factor; dx = dx + 1) {
                sum = sum + textureLoad(hdr_in, min(base + vec2<i32>(dx, dy), dims), 0);
            }
        }
        value = sum / f32(factor * factor);
    }
    textureStore(history_out, coord, vec4<f32>(value.rgb, 1.0));
}
