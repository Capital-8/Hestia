// Grade (W13d): nitidez contra o TAA, correção de cor e vinheta, tudo em linear antes do tonemap.
// Três etapas na ordem canônica bloom → nitidez → tonemap (`SPEC-POST-AA-LENTE §5.5`, C14), com a
// correção de cor da cadeia §6.1 movida para antes do ACES (`SPEC-COLOR-MANAGEMENT §7.3 item 9`):
//   1. `fs_sharpen`:  unsharp de 5 taps, `out = max(0, c·(1+k) − k·blur4)`; `k = 0` devolve `c`.
//   2. `fs_grade`:    balanço de branco → lift/gamma/gain → contraste no pivô de 18 % →
//                     saturação Rec.709 → vibrance. Cada controle neutro é pulado (identidade).
//   3. `fs_vignette`: `v = 1 − smoothstep(inner, outer, |2·(uv−0,5)·aspecto|)`; força 0 desliga.
// HDR linear `Rgba16Float` entra e sai; o ACES/exposição continuam no `tonemap`.
// Espelho em CPU com a mesma matemática e a mesma ordem: `src/grade_cpu.rs`.

struct Grade {
    // x = nitidez k; yzw = ganho do balanço de branco (linear, 1 = neutro).
    sharpen_white: vec4<f32>,
    // x = contraste (1 = neutro), y = saturação (1 = neutro), z = vibrance (0 = neutro).
    look: vec4<f32>,
    // rgb = lift somado em linear (0 = neutro).
    lift: vec4<f32>,
    // rgb = gama de potência (1 = neutro): `c' = (c·gain + lift)^(1/gamma)`.
    gamma: vec4<f32>,
    // rgb = ganho multiplicativo do CDL (1 = neutro).
    gain: vec4<f32>,
    // (inner, outer, força, 0) da vinheta; força 0 = desligada.
    vignette: vec4<f32>,
};

@group(0) @binding(0) var<uniform> grade: Grade;
@group(1) @binding(0) var color_in: texture_2d<f32>;

// spec: SPEC-COLOR-MANAGEMENT §7.4 T7 — cinza de 18 % (pivô do contraste).
const PIVOT: f32 = 0.18;
// spec: SPEC-COLOR-MANAGEMENT §7.2 item 1 — espaço de trabalho linear-sRGB/D65, luma Rec.709.
const LUMA = vec3<f32>(0.2126, 0.7152, 0.0722);

struct VsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_grade(@builtin(vertex_index) index: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

// `textureLoad` com borda replicada (a vizinhança da nitidez não existe fora da tela).
fn load_clamped(coord: vec2<i32>, hi: vec2<i32>) -> vec4<f32> {
    return textureLoad(color_in, clamp(coord, vec2<i32>(0), hi), 0);
}

// spec: SPEC-POST-AA-LENTE §5.5 — unsharp de 5 taps `max(0, c·(1+k) − k·blur4)`, sem peso de luma.
fn sharpen(c: vec3<f32>, up: vec3<f32>, down: vec3<f32>, left: vec3<f32>, right: vec3<f32>, amount: f32) -> vec3<f32> {
    if (amount <= 0.0) {
        return c;
    }
    let blur4 = 0.25 * (up + down + left + right);
    return max(vec3<f32>(0.0), c * (1.0 + amount) - amount * blur4);
}

@fragment
fn fs_sharpen(in: VsOut) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(in.position.xy);
    let hi = vec2<i32>(textureDimensions(color_in)) - vec2<i32>(1);
    let c = textureLoad(color_in, coord, 0);
    let up = load_clamped(coord + vec2<i32>(0, -1), hi).rgb;
    let down = load_clamped(coord + vec2<i32>(0, 1), hi).rgb;
    let left = load_clamped(coord + vec2<i32>(-1, 0), hi).rgb;
    let right = load_clamped(coord + vec2<i32>(1, 0), hi).rgb;
    return vec4<f32>(sharpen(c.rgb, up, down, left, right, grade.sharpen_white.x), c.a);
}

// spec: SPEC-POST-AA-LENTE §6.1 — correção de cor em linear, antes do ACES; cada passo neutro é pulado.
fn color_grade(c: vec3<f32>) -> vec3<f32> {
    var x = c;
    // 1. Balanço de branco: ganho por canal em linear.
    if (any(grade.sharpen_white.yzw != vec3<f32>(1.0))) {
        x = x * grade.sharpen_white.yzw;
    }
    // 2. Lift/gamma/gain (estilo ASC CDL): `pow(max(c·gain + lift, 0), 1/gamma)`.
    if (any(grade.lift.rgb != vec3<f32>(0.0)) || any(grade.gain.rgb != vec3<f32>(1.0)) || any(grade.gamma.rgb != vec3<f32>(1.0))) {
        x = max(x * grade.gain.rgb + grade.lift.rgb, vec3<f32>(0.0));
        if (any(grade.gamma.rgb != vec3<f32>(1.0))) {
            x = pow(x, vec3<f32>(1.0) / grade.gamma.rgb);
        }
    }
    // 3. Contraste em torno do cinza de 18 %: `pivô·(c/pivô)^contraste` (o 18 % é ponto fixo).
    if (grade.look.x != 1.0) {
        x = PIVOT * pow(max(x, vec3<f32>(0.0)) / PIVOT, vec3<f32>(grade.look.x));
    }
    // 4. Saturação em linear (Rec.709).
    if (grade.look.y != 1.0) {
        let l = dot(x, LUMA);
        x = mix(vec3<f32>(l), x, grade.look.y);
    }
    // 5. Vibrance: realça a saturação das cores menos saturadas e poupa as já saturadas.
    if (grade.look.z != 0.0) {
        let l = dot(x, LUMA);
        let hi = max(x.r, max(x.g, x.b));
        let lo = min(x.r, min(x.g, x.b));
        let sat = select(0.0, (hi - lo) / hi, hi > 0.0);
        let factor = 1.0 + grade.look.z * (1.0 - sat);
        x = mix(vec3<f32>(l), x, factor);
    }
    return x;
}

@fragment
fn fs_grade(in: VsOut) -> @location(0) vec4<f32> {
    let c = textureLoad(color_in, vec2<i32>(in.position.xy), 0);
    return vec4<f32>(color_grade(c.rgb), c.a);
}

// spec: SPEC-POST-AA-LENTE §6.1 — `v = 1 − smoothstep(inner, outer, |2·(uv−0,5)·aspecto|)`, `c ·= v`.
@fragment
fn fs_vignette(in: VsOut) -> @location(0) vec4<f32> {
    let c = textureLoad(color_in, vec2<i32>(in.position.xy), 0);
    let weight = grade.vignette.z;
    if (weight <= 0.0) {
        return c;
    }
    let size = vec2<f32>(textureDimensions(color_in));
    let uv = in.position.xy / size * 2.0 - vec2<f32>(1.0);
    let d = length(vec2<f32>(uv.x * (size.x / size.y), uv.y));
    let v = 1.0 - smoothstep(grade.vignette.x, grade.vignette.y, d);
    return vec4<f32>(c.rgb * mix(1.0, v, weight), c.a);
}
