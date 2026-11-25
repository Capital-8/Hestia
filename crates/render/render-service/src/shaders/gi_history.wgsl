// F5.1: histórico do traço do GI (`hdr.history` do quadro anterior).
//
// O traço lê a cor do quadro anterior no ponto do acerto. O histórico é mantido na resolução do
// traço (fator `sizes.z` = 1, 2 ou 4): em resolução cheia é cópia texel a texel; em meia/quarto é a
// média do bloco `s × s` correspondente — **só dos texels de geometria**. O texel de fundo (céu) é
// excluído: o traço nunca resolve um raio no céu (no Hi-Z o céu tem mínimo = máximo = longe, e a
// faixa do raio nunca o alcança), e a radância do céu (4–10 mil cd/m², e o disco solar, 1,6e9) entrar
// na média de um texel de parede na silhueta virava um ponto branco preso no histórico.
//
// O mesmo passe inicializa o histórico no primeiro quadro/reset (lendo o HDR atual de iluminação
// direta). Bloco sem nenhum texel de geometria: grava 0 (não é amostrado por ninguém).

struct HistoryParams {
    // x, y: resolução do histórico (= resolução do traço); z: fator (1, 2 ou 4); w: 0.
    sizes: vec4<u32>,
};

@group(0) @binding(0) var<uniform> p: HistoryParams;

@group(1) @binding(0) var hdr_in: texture_2d<f32>;
@group(1) @binding(1) var depth_in: texture_depth_2d;
@group(1) @binding(2) var history_out: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn cs_history(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= p.sizes.x || id.y >= p.sizes.y) {
        return;
    }
    let coord = vec2<i32>(id.xy);
    let dims = vec2<i32>(textureDimensions(hdr_in)) - vec2<i32>(1);
    let factor = i32(p.sizes.z);
    var sum = vec3<f32>(0.0);
    var count = 0.0;
    if (factor <= 1) {
        let c = min(coord, dims);
        if (textureLoad(depth_in, c, 0) > 0.0) {
            sum = textureLoad(hdr_in, c, 0).rgb;
            count = 1.0;
        }
    } else {
        // Média do bloco `factor × factor` (2×2 em meia, 4×4 em um quarto de resolução), só geometria.
        let base = coord * factor;
        for (var dy = 0; dy < factor; dy = dy + 1) {
            for (var dx = 0; dx < factor; dx = dx + 1) {
                let c = min(base + vec2<i32>(dx, dy), dims);
                // Profundidade bruta reverse-Z: 0 = céu/fundo.
                if (textureLoad(depth_in, c, 0) > 0.0) {
                    sum = sum + textureLoad(hdr_in, c, 0).rgb;
                    count = count + 1.0;
                }
            }
        }
    }
    let value = select(vec3<f32>(0.0), sum / count, count > 0.0);
    textureStore(history_out, coord, vec4<f32>(value, 1.0));
}
