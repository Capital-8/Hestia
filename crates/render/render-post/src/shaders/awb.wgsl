// Balanço de branco automático (G-foto): gray-world ponderado por luminância ignorando céu
// (depth == 0) e fontes emissivas/estouradas. Três passes compute leves sobre grade 4×4 pixels:
//   cs_clear      (1 thread): zera os 4 acumuladores atômicos;
//   cs_accumulate (8×8 por grupo): soma R/G/B/peso ponderados em ponto fixo;
//   cs_solve      (1 thread): resolve ganho normalizado por Rec.709 com adaptação suave.

struct AwbUniform {
    // x = retention, y = reset_or_fresh (1 = aplica direto), z = luma_max, w = channel_max.
    params: vec4<f32>,
    // x = fração da dominante preservada no resultado (0 = neutraliza tudo).
    extra: vec4<f32>,
}

@group(0) @binding(0) var<uniform> awb: AwbUniform;
// [0] = sum_r, [1] = sum_g, [2] = sum_b, [3] = sum_w em ponto fixo.
@group(0) @binding(1) var<storage, read_write> accum: array<atomic<u32>, 4>;
// Ganho anterior adaptado em espaço RGB.
@group(0) @binding(2) var<storage, read_write> state: array<f32, 4>;
// Ganho aplicado copiado para o uniform do TonemapPass.
@group(0) @binding(3) var<storage, read_write> result: array<f32, 4>;

@group(1) @binding(0) var hdr_tex: texture_2d<f32>;
@group(1) @binding(1) var depth_tex: texture_depth_2d;

const REC709_LUMA: vec3<f32> = vec3<f32>(0.2126, 0.7152, 0.0722);
const LUMA_MIN: f32 = 0.005;
const FIXED_SCALE: f32 = 128.0;
const GAIN_MIN: f32 = 0.75;
const GAIN_MAX: f32 = 1.35;

var<workgroup> wg_r: atomic<u32>;
var<workgroup> wg_g: atomic<u32>;
var<workgroup> wg_b: atomic<u32>;
var<workgroup> wg_w: atomic<u32>;

@compute @workgroup_size(1, 1, 1)
fn cs_clear() {
    atomicStore(&accum[0], 0u);
    atomicStore(&accum[1], 0u);
    atomicStore(&accum[2], 0u);
    atomicStore(&accum[3], 0u);
}

@compute @workgroup_size(8, 8, 1)
fn cs_accumulate(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    if (li == 0u) {
        atomicStore(&wg_r, 0u);
        atomicStore(&wg_g, 0u);
        atomicStore(&wg_b, 0u);
        atomicStore(&wg_w, 0u);
    }
    workgroupBarrier();

    let hdr_dims = textureDimensions(hdr_tex);
    let px = gid.xy * 4u + vec2<u32>(1u);
    if (px.x < hdr_dims.x && px.y < hdr_dims.y) {
        let depth_dims = textureDimensions(depth_tex);
        let d_uv = (vec2<f32>(px) + 0.5) / vec2<f32>(max(hdr_dims, vec2<u32>(1u)));
        let d_px = clamp(vec2<i32>(d_uv * vec2<f32>(depth_dims)), vec2<i32>(0), vec2<i32>(depth_dims) - vec2<i32>(1));
        let depth_raw = textureLoad(depth_tex, d_px, 0);
        if (depth_raw > 0.0) {
            let rgb = textureLoad(hdr_tex, vec2<i32>(px), 0).rgb;
            let bits = bitcast<vec3<u32>>(rgb);
            if (all((bits & vec3<u32>(0x7f800000u)) != vec3<u32>(0x7f800000u))) {
                let c = max(rgb, vec3<f32>(0.0));
                let max_c = max(c.r, max(c.g, c.b));
                let luma = dot(c, REC709_LUMA);
                if (luma > LUMA_MIN && luma < awb.params.z && max_c < awb.params.w) {
                    let min_c = min(c.r, min(c.g, c.b));
                    let chroma = select(0.0, (max_c - min_c) / max_c, max_c > 1.0e-4);
                    let neutral_w = clamp(1.0 - 0.65 * chroma, 0.2, 1.0);
                    let luma_w = clamp(luma / (luma + 0.15), 0.05, 1.0);
                    let w = neutral_w * luma_w;
                    let norm_rgb = (c / max(luma, 1.0e-4)) * w;
                    atomicAdd(&wg_r, u32(clamp(norm_rgb.r * FIXED_SCALE, 0.0, 2048.0)));
                    atomicAdd(&wg_g, u32(clamp(norm_rgb.g * FIXED_SCALE, 0.0, 2048.0)));
                    atomicAdd(&wg_b, u32(clamp(norm_rgb.b * FIXED_SCALE, 0.0, 2048.0)));
                    atomicAdd(&wg_w, u32(clamp(w * FIXED_SCALE, 1.0, 512.0)));
                }
            }
        }
    }
    workgroupBarrier();

    if (li == 0u) {
        let total_w = atomicLoad(&wg_w);
        if (total_w > 0u) {
            atomicAdd(&accum[0], atomicLoad(&wg_r));
            atomicAdd(&accum[1], atomicLoad(&wg_g));
            atomicAdd(&accum[2], atomicLoad(&wg_b));
            atomicAdd(&accum[3], total_w);
        }
    }
}

@compute @workgroup_size(1, 1, 1)
fn cs_solve() {
    let w_total = atomicLoad(&accum[3]);
    let has_prev = state[3] > 0.5 && awb.params.y < 0.5;
    var wanted = vec3<f32>(1.0);
    if (w_total > 16u) {
        let wf = f32(w_total);
        let avg = vec3<f32>(
            f32(atomicLoad(&accum[0])) / wf,
            f32(atomicLoad(&accum[1])) / wf,
            f32(atomicLoad(&accum[2])) / wf,
        );
        let avg_luma = dot(avg, REC709_LUMA);
        if (avg_luma > 1.0e-4) {
            var gain = clamp(vec3<f32>(avg_luma) / max(avg, vec3<f32>(1.0e-4)), vec3<f32>(GAIN_MIN), vec3<f32>(GAIN_MAX));
            // Só temperatura (azul-amarelo): o verde segue a média geométrica de R e B, sem corrigir o matiz verde-magenta.
            gain.g = sqrt(gain.r * gain.b);
            let gluma = max(dot(gain, REC709_LUMA), 1.0e-4);
            wanted = gain / gluma;
        }
    } else if (has_prev) {
        wanted = vec3<f32>(state[0], state[1], state[2]);
    }

    var final_gain = wanted;
    if (has_prev) {
        let prev = vec3<f32>(state[0], state[1], state[2]);
        final_gain = mix(wanted, prev, clamp(awb.params.x, 0.0, 0.99));
        let fluma = max(dot(final_gain, REC709_LUMA), 1.0e-4);
        final_gain /= fluma;
    }

    if (awb.params.y < 0.5) {
        state[0] = final_gain.r;
        state[1] = final_gain.g;
        state[2] = final_gain.b;
        state[3] = 1.0;
    }
    var out_gain = final_gain;
    if (awb.extra.x > 0.0) {
        out_gain = mix(final_gain, vec3<f32>(1.0), clamp(awb.extra.x, 0.0, 1.0));
        out_gain /= max(dot(out_gain, REC709_LUMA), 1.0e-4);
    }
    result[0] = out_gain.r;
    result[1] = out_gain.g;
    result[2] = out_gain.b;
    result[3] = 1.0;
}
