// Destaque de material no palco (conta-gotas). Dois passes sem tocar a cena nem os materiais:
//   1. `vs_mask`/`fs_mask`: redesenha só os grupos de índices do material destacado numa máscara R8,
//      com o teste de profundidade feito à mão contra `gbuffer.depth` (tolerância relativa), de modo que
//      só o que aparece na imagem entra na máscara.
//   2. `vs_compose`/`fs_compose`: lê a máscara e mistura verde translúcido (pulso) e contorno por
//      cima do `ldr`. Preenchimento = dentro da máscara; contorno = anel de ~2 px dos dois lados.

struct Frame {
    view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    sun_dir: vec4<f32>,
    sun_color: vec4<f32>,
    sky_zenith: vec4<f32>,
    sky_horizon: vec4<f32>,
    depth_ab: vec4<f32>,
    lighting: vec4<f32>,
    screen: vec4<f32>,
    prev_view_proj: mat4x4<f32>,
    jitter: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;
@group(1) @binding(0) var scene_depth: texture_depth_2d;

struct VsIn {
    @location(0) position: vec3<f32>,
};

struct MaskOut {
    @builtin(position) clip: vec4<f32>,
};

fn linear_depth(d: f32) -> f32 {
    let denominator = d - frame.depth_ab.y;
    if (abs(denominator) < 1e-8) {
        return 1e30;
    }
    return -frame.depth_ab.x / denominator;
}

@vertex
fn vs_mask(in: VsIn) -> MaskOut {
    var out: MaskOut;
    out.clip = frame.view_proj * vec4<f32>(in.position, 1.0);
    return out;
}

@fragment
fn fs_mask(in: MaskOut) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(in.clip.xy);
    let stored = textureLoad(scene_depth, coord, 0);
    // Reverse-Z: 0 é o far (céu). Sem geometria opaca no pixel, não há o que destacar.
    if (stored <= 0.0) {
        discard;
    }
    let mine = linear_depth(in.clip.z);
    let theirs = linear_depth(stored);
    // Mesma superfície do GBuffer (ou à frente por ruído de ponto flutuante): tolerância de 0,3 % + 2 mm.
    if (mine > theirs * 1.003 + 0.002) {
        discard;
    }
    return vec4<f32>(1.0, 0.0, 0.0, 1.0);
}

struct ComposeParams {
    // x: opacidade do preenchimento, y: opacidade do contorno, z: espessura (px de tela), w: 0.
    amounts: vec4<f32>,
    // rgb: cor do destaque (sRGB), a: 0.
    color: vec4<f32>,
    // x,y: tamanho do ldr; z,w: tamanho da máscara.
    size: vec4<f32>,
};

@group(0) @binding(0) var<uniform> params: ComposeParams;
@group(0) @binding(1) var mask: texture_2d<f32>;

struct ScreenOut {
    @builtin(position) pos: vec4<f32>,
};

@vertex
fn vs_compose(@builtin(vertex_index) index: u32) -> ScreenOut {
    var corners = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
    var out: ScreenOut;
    out.pos = vec4<f32>(corners[index], 0.0, 1.0);
    return out;
}

fn mask_at(screen_px: vec2<f32>) -> f32 {
    let scale = params.size.zw / params.size.xy;
    let limit = vec2<i32>(params.size.zw) - vec2<i32>(1);
    let p = clamp(vec2<i32>(screen_px * scale), vec2<i32>(0), limit);
    return textureLoad(mask, p, 0).r;
}

@fragment
fn fs_compose(in: ScreenOut) -> @location(0) vec4<f32> {
    let here = in.pos.xy;
    let inside = mask_at(here);
    let r = params.amounts.z;
    var lo = inside;
    var hi = inside;
    for (var i = 0; i < 8; i = i + 1) {
        let a = f32(i) * 0.785398163;
        let m = mask_at(here + vec2<f32>(cos(a), sin(a)) * r);
        lo = min(lo, m);
        hi = max(hi, m);
    }
    // Contorno: pixel de borda (algum vizinho difere do centro), dos dois lados da silhueta.
    let edge = select(0.0, 1.0, hi - lo > 0.5);
    let alpha = max(inside * params.amounts.x, edge * params.amounts.y);
    if (alpha <= 0.0) {
        discard;
    }
    return vec4<f32>(params.color.rgb, alpha);
}
