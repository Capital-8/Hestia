// Foco automático do DOF (W21b, `SPEC-POST-AA-LENTE §3.2`): um único compute 1×1 lê a
// profundidade do pixel central, reconstrói a profundidade linear reverse-Z e grava o foco num
// alvo `R32Float` 1×1. Sem readback para a CPU: o `cs_upsample`/`cs_coc_tiles` do DOF leem o valor
// direto da textura. `0` bruto ou denominador nulo (céu) caem no foco padrão.

struct Autofocus {
    // (a, b, 0, 0) de `linear = −a/(raw − b)`; o mesmo par da câmera.
    depth_ab: vec4<f32>,
};

@group(0) @binding(0) var<uniform> autofocus: Autofocus;
@group(1) @binding(0) var depth_tex: texture_depth_2d;
@group(1) @binding(1) var focus_out: texture_storage_2d<r32float, write>;

const FAR_M: f32 = 1.0e30;
const DENOM_EPS: f32 = 1.0e-6;
const MIN_FOCUS_M: f32 = 0.1;
const MAX_FOCUS_M: f32 = 1000.0;
const FALLBACK_M: f32 = 10.0;

@compute @workgroup_size(1, 1)
fn cs_autofocus() {
    let dims = textureDimensions(depth_tex);
    let center = vec2<i32>(i32(dims.x / 2u), i32(dims.y / 2u));
    let raw = textureLoad(depth_tex, center, 0);
    var focus = FALLBACK_M;
    let denominator = raw - autofocus.depth_ab.y;
    if (raw > 0.0 && abs(denominator) >= DENOM_EPS) {
        let linear = -autofocus.depth_ab.x / denominator;
        if (linear > 0.0 && linear < FAR_M) {
            focus = linear;
        }
    }
    focus = clamp(focus, MIN_FOCUS_M, MAX_FOCUS_M);
    textureStore(focus_out, vec2<i32>(0, 0), vec4<f32>(focus, 0.0, 0.0, 1.0));
}
