// Passe de profundidade do CSM (F2.4): só a posição de mundo; a view-projection é a da cascata
// (ortográfica, reverse-Z). Sem corte de faces: paredes finas projetam dos dois lados e um sólido
// apoiado no piso continua ocluindo (o corte da face da frente sumiria com o contato).
//
// W63: o bias do caster é gravado aqui, em unidades de profundidade (reverse-Z), e não pelo
// rasterizador — o sinal e a unidade de `Depth32Float` mudam por driver. `bias.x` = constante em
// texels da cascata (m/depth_range) e `bias.y` = `slopeScale`, multiplicado pelo `max(|dFdx|,|dFdy|)`
// da profundidade (1 pixel = 1 texel do mapa): é a variação do plano dentro do texel na origem.
// O bias constante do receptor em `screen.wgsl` continua cobrindo a precisão/quantização; este
// empurra o próprio plano para longe do sol, que é o que elimina a acne de faces rasantes grandes.

struct ShadowPass {
    view_proj: mat4x4<f32>,
    // x: constante em profundidade (texel/depth_range), y: slopeScale, zw: reservado.
    bias: vec4<f32>,
};

@group(0) @binding(0) var<uniform> pass_data: ShadowPass;

struct ShadowVsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) depth: f32,
};

struct ShadowFsOut {
    @builtin(frag_depth) depth: f32,
};

@vertex
fn vs_shadow(@location(0) position: vec3<f32>) -> ShadowVsOut {
    let clip = pass_data.view_proj * vec4<f32>(position, 1.0);
    var out: ShadowVsOut;
    // A luz é ortográfica (`w = 1`), então `clip.z` já é a profundidade NDC reverse-Z.
    out.clip = clip;
    out.depth = clip.z / clip.w;
    return out;
}

@fragment
fn fs_shadow(in: ShadowVsOut) -> ShadowFsOut {
    let slope = max(abs(dpdx(in.depth)), abs(dpdy(in.depth)));
    let bias = pass_data.bias.x + pass_data.bias.y * slope;
    var out: ShadowFsOut;
    // Reverse-Z: subtrair afasta o caster do sol (nunca aproxima).
    out.depth = clamp(in.depth - bias, 0.0, 1.0);
    return out;
}
