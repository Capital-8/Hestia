// Nitidez adaptativa depois do TAA (ficha W76): CAS por contraste (algoritmo público da AMD),
// em HDR linear (`Rgba16Float`), antes do tonemap/saída.
//
// 1. O peso local vem de `sqrt(mn/mx)` — a forma publicada para LDR (`min(mn, 2 − mx)/mx`) cresce
//    para negativo no HDR, então o passe usa a razão, que coincide com ela enquanto `mx ≤ 1` e é
//    invariante à exposição. O mínimo/máximo incluem o centro: um pico de ruído isolado reduz o
//    próprio peso.
// 2. Um piso de contraste relativo (2 %, rampa até 4 %) zera o afiamento em chapados e ruído de
//    baixa amplitude; bordas de contraste total também caem a zero (sem halo/ringing).
// 3. A força do painel é modulada pelo movimento: o α do TAA (`min(α_max, α_parado + α_px·px)`)
//    cresce com a velocidade, então em movimento o histórico pesa menos e o afiamento usa a força
//    cheia; parado fica em 75 %. A captura still força o caso parado (uniform.w = 0).
//
// Espelho em CPU com a mesma matemática: `src/sharpen_cpu.rs`.

struct Sharpen {
    // x = força base do painel (0…1); y = fator parado; z = fator movimento;
    // w = 1 quando a prévia modula pelo movimento (0 na captura still).
    strength: vec4<f32>,
};

@group(0) @binding(0) var<uniform> sharpen: Sharpen;
@group(1) @binding(0) var color_in: texture_2d<f32>;
@group(1) @binding(1) var velocity_in: texture_2d<f32>;

// spec: ficha F4.5 §2 — α do TAA parado, por pixel de movimento e teto (espelho de params.rs).
const TAA_ALPHA_STILL: f32 = 0.1;
const TAA_ALPHA_PER_PX: f32 = 0.1;
const TAA_ALPHA_MAX: f32 = 0.5;
// spec: ficha W76 §força — nunca afiar ruído: piso de contraste relativo local (2 %).
const SHARPEN_NOISE_FLOOR: f32 = 0.02;
// spec: AMD FidelityFX CAS (algoritmo público) — pico = −1/mix(8, 5, força).
const CAS_PEAK_WEAK: f32 = 8.0;
const CAS_PEAK_STRONG: f32 = 5.0;
// spec: ficha W76 §força — guarda do divisor do CAS no HDR.
const SIGNAL_EPS: f32 = 0.000001;
// fonte: ficha G-profissional (item f) — rampa de razão HDR para desligar CAS em bordas de janela/especular.
const SHARPEN_HDR_EDGE_RATIO_START: f32 = 4.0;
const SHARPEN_HDR_EDGE_RATIO_END: f32 = 12.0;
// fonte: ficha G-profissional (item f) — limites relativos ao centro para impedir ringing preto e fireflies.
const SHARPEN_UNDERSHOOT_FLOOR: f32 = 0.65;
const SHARPEN_OVERSHOOT_CEIL: f32 = 1.35;

struct VsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_sharpen(@builtin(vertex_index) index: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

fn smoothstep_local(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

// Contraste relativo local `(mx − mn)/mx`, invariante à exposição.
fn local_contrast(minimum: f32, maximum: f32) -> f32 {
    if (maximum <= 0.0) {
        return 0.0;
    }
    return clamp((maximum - minimum) / maximum, 0.0, 1.0);
}

// Peso local do CAS (forma publicada adaptada ao HDR) atrás do piso de ruído.
fn contrast_weight(minimum: f32, maximum: f32) -> f32 {
    if (maximum <= SIGNAL_EPS) {
        return 0.0;
    }
    let amplitude = sqrt(clamp(max(minimum, 0.0) / maximum, 0.0, 1.0));
    let gate = smoothstep_local(SHARPEN_NOISE_FLOOR, SHARPEN_NOISE_FLOOR * 2.0, local_contrast(minimum, maximum));
    return amplitude * gate;
}

// Força efetiva: parado = fator parado (0,75); em movimento (α do TAA no teto) = força cheia.
fn motion_strength(base: f32, motion_px: f32, still_factor: f32, motion_factor: f32) -> f32 {
    let alpha = clamp(TAA_ALPHA_STILL + TAA_ALPHA_PER_PX * max(motion_px, 0.0), TAA_ALPHA_STILL, TAA_ALPHA_MAX);
    let weight = clamp((alpha - TAA_ALPHA_STILL) / (TAA_ALPHA_MAX - TAA_ALPHA_STILL), 0.0, 1.0);
    return base * mix(still_factor, motion_factor, weight);
}

// CAS com guarda cromático e teto HDR: usa peso único (mínimo entre canais) para não inverter
// matizes e atenua/limita transições de alto alcance (borda de janela/especular sem halo preto).
fn sharpen_pixel(center: vec3<f32>, north: vec3<f32>, south: vec3<f32>, east: vec3<f32>, west: vec3<f32>, amount: f32) -> vec3<f32> {
    if (amount <= 0.0) {
        return center;
    }
    let strength = clamp(amount, 0.0, 1.0);
    let peak = -1.0 / mix(CAS_PEAK_WEAK, CAS_PEAK_STRONG, strength);
    let mn = min(min(min(north, south), min(east, west)), center);
    let mx = max(max(max(north, south), max(east, west)), center);
    let w_rgb = vec3<f32>(
        contrast_weight(mn.r, mx.r),
        contrast_weight(mn.g, mx.g),
        contrast_weight(mn.b, mx.b),
    );
    let max_c = max(mx.r, max(mx.g, mx.b));
    let min_c = max(min(mn.r, min(mn.g, mn.b)), SIGNAL_EPS);
    let hdr_edge_keep = 1.0 - smoothstep_local(SHARPEN_HDR_EDGE_RATIO_START, SHARPEN_HDR_EDGE_RATIO_END, max_c / min_c);
    let w_eff = min(w_rgb.r, min(w_rgb.g, w_rgb.b)) * hdr_edge_keep * peak;
    let raw = (w_eff * (north + south + east + west) + center) / (1.0 + 4.0 * w_eff);
    let lo = max(center * SHARPEN_UNDERSHOOT_FLOOR, vec3<f32>(0.0));
    let hi = max(center * SHARPEN_OVERSHOOT_CEIL, lo);
    return clamp(raw, lo, hi);
}

// `textureLoad` com borda replicada (a vizinhança não existe fora da tela).
fn load_clamped(coord: vec2<i32>, hi: vec2<i32>) -> vec4<f32> {
    return textureLoad(color_in, clamp(coord, vec2<i32>(0), hi), 0);
}

@fragment
fn fs_sharpen(in: VsOut) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(in.position.xy);
    let size = vec2<i32>(textureDimensions(color_in));
    let hi = size - vec2<i32>(1);
    let c = textureLoad(color_in, coord, 0);
    // Captura (w = 0) usa a força "parado"; a prévia modula pela velocidade do GBuffer.
    var amount = sharpen.strength.x * sharpen.strength.y;
    if (sharpen.strength.w > 0.5) {
        let v = textureLoad(velocity_in, coord, 0).xy;
        let motion_px = length(v * vec2<f32>(size));
        amount = motion_strength(sharpen.strength.x, motion_px, sharpen.strength.y, sharpen.strength.z);
    }
    let north = load_clamped(coord + vec2<i32>(0, -1), hi).rgb;
    let south = load_clamped(coord + vec2<i32>(0, 1), hi).rgb;
    let east = load_clamped(coord + vec2<i32>(1, 0), hi).rgb;
    let west = load_clamped(coord + vec2<i32>(-1, 0), hi).rgb;
    return vec4<f32>(sharpen_pixel(c.rgb, north, south, east, west, amount), c.a);
}
