// Auto-exposição (F2.6b + ficha W52): histograma de 64 bins em log2(L) sobre o HDR, ponderado
// por uma gaussiana central, e solução do multiplicador.
// Dois passes compute, nesta ordem, no mesmo encoder do frame:
//   hist_main  (16×16 por grupo): bins em memória do grupo com peso central, somados no histograma global;
//   solve_main (1 thread): percentis 40 %/90 %, EV-alvo, viés do modo, adaptação em log2 e registro do EV.
// Espelho em CPU das mesmas fórmulas: `src/exposure_cpu.rs`. Manter os dois idênticos.
//
// Convenções (SPEC-ATMOSFERA-V2 §5.2 + ficha W52): bin = floor(64·(log2(L)·0,03 + 0,556)) em [0, 63];
// o peso é gaussiano em coordenadas normalizadas por meia-largura/altura, quantizado em 1…64; a média
// log2 é entre os percentis `pct_low` (0,40) e `pct_high` (0,90 — rejeita altas luzes);
// `ev_alvo = log2(alvo/L̄) − ev`, limitado e depois somado a `key_offset` e ao viés do modo;
// multiplicador `2^ev_alvo / calibração` (igual a `1/(1,2·2^EV)` com `EV = −ev_alvo`).
// Ficha W66: no interior de dia o EV-alvo final é limitado ao teto `ev_cap` (0 desliga).
// Pixels com canal NaN/inf ou L ≤ 0 não contam.

const BINS: u32 = 64u;
// Slots extras: mínimo (guardado invertido, para usar atomicMax), máximo de chave e total sem peso.
const SLOT_MIN_INV: u32 = 64u;
const SLOT_MAX: u32 = 65u;
const SLOT_RAW: u32 = 66u;

struct ExParams {
    target_lum: f32,
    ev: f32,
    retention: f32,
    asymmetry: f32,
    ev_limit: f32,
    log2_scale: f32,
    log2_offset: f32,
    fresh: u32,
    pct_low: f32,
    pct_high: f32,
    calibration: f32,
    key_offset: f32,
    bias: f32,
    center_sigma: f32,
    center_weight_scale: f32,
    // Teto do EV aplicado (magnitude, stops) no interior de dia (W66); 0 = sem teto.
    ev_cap: f32,
};

@group(0) @binding(0) var<uniform> ex: ExParams;
// 64 bins + mínimo + máximo de log2(L) + total de pixels válidos.
@group(0) @binding(1) var<storage, read_write> hist: array<atomic<u32>, 67>;
// [0] = multiplicador anterior, [1] = 1 quando já há histórico.
@group(0) @binding(2) var<storage, read_write> state: array<f32, 2>;
// [0] = multiplicador aplicado, [1] = EV registrado, [2] = log2 da média, [3] = pixels válidos.
@group(0) @binding(3) var<storage, read_write> result: array<f32, 4>;
@group(1) @binding(0) var hdr: texture_2d<f32>;

var<workgroup> wg_bins: array<atomic<u32>, 64>;
var<workgroup> wg_min: atomic<u32>;
var<workgroup> wg_max: atomic<u32>;
var<workgroup> wg_raw: atomic<u32>;

// Peso gaussiano central (ficha W52): coordenadas normalizadas por meia-largura/altura; o centro
// pesa `center_weight_scale` e o canto `exp(−4)` dela. Mínimo 1 para a cauda nunca sumir.
fn center_weight(px: vec2<u32>, dims: vec2<u32>) -> u32 {
    let half = vec2<f32>(max(dims, vec2<u32>(1u))) * 0.5;
    let p = (vec2<f32>(px) + vec2<f32>(0.5) - half) / half;
    let r2 = dot(p, p);
    let w = exp(-r2 / (2.0 * ex.center_sigma * ex.center_sigma)) * ex.center_weight_scale;
    return u32(max(floor(w + 0.5), 1.0));
}

// Chave de um f32 que preserva a ordem numérica como u32.
fn sort_key(x: f32) -> u32 {
    let b = bitcast<u32>(x);
    if ((b & 0x80000000u) != 0u) {
        return ~b;
    }
    return b | 0x80000000u;
}

fn from_key(k: u32) -> f32 {
    if ((k & 0x80000000u) != 0u) {
        return bitcast<f32>(k & 0x7fffffffu);
    }
    return bitcast<f32>(~k);
}

fn all_finite(c: vec3<f32>) -> bool {
    let b = bitcast<vec3<u32>>(c);
    return all((b & vec3<u32>(0x7f800000u)) != vec3<u32>(0x7f800000u));
}

@compute @workgroup_size(16, 16, 1)
fn hist_main(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    if (li < BINS) {
        atomicStore(&wg_bins[li], 0u);
    }
    if (li == 0u) {
        atomicStore(&wg_min, 0u);
        atomicStore(&wg_max, 0u);
        atomicStore(&wg_raw, 0u);
    }
    workgroupBarrier();

    let dims = textureDimensions(hdr);
    if (gid.x < dims.x && gid.y < dims.y) {
        let c = textureLoad(hdr, vec2<i32>(gid.xy), 0).rgb;
        if (all_finite(c)) {
            let lum = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
            if (lum > 0.0) {
                let l2 = log2(lum);
                let u = l2 * ex.log2_scale + ex.log2_offset;
                let bin = clamp(i32(floor(u * 64.0)), 0, 63);
                atomicAdd(&wg_bins[u32(bin)], center_weight(gid.xy, dims));
                atomicAdd(&wg_raw, 1u);
                let k = sort_key(l2);
                atomicMax(&wg_min, ~k);
                atomicMax(&wg_max, k);
            }
        }
    }
    workgroupBarrier();

    if (li < BINS) {
        let n = atomicLoad(&wg_bins[li]);
        if (n > 0u) {
            atomicAdd(&hist[li], n);
        }
    }
    if (li == 0u) {
        atomicAdd(&hist[SLOT_RAW], atomicLoad(&wg_raw));
        atomicMax(&hist[SLOT_MIN_INV], atomicLoad(&wg_min));
        atomicMax(&hist[SLOT_MAX], atomicLoad(&wg_max));
    }
}

// Log2 do percentil `p`: caminha os bins até `p·total` e interpola dentro do bin; limita à
// faixa observada [lmin, lmax], então um frame uniforme devolve o log2 exato de seus pixels.
fn percentile_log2(p: f32, total: f32, lmin: f32, lmax: f32) -> f32 {
    let want = p * total;
    var before = 0.0;
    var found_bin = 0u;
    var found_frac = 1.0;
    var found = false;
    var last = 0u;
    for (var b = 0u; b < BINS; b = b + 1u) {
        let count = f32(atomicLoad(&hist[b]));
        if (count > 0.0) {
            last = b;
            if (!found && before + count >= want) {
                found_bin = b;
                found_frac = max((want - before) / count, 1.0e-30);
                found = true;
            }
            before = before + count;
        }
    }
    if (!found) {
        found_bin = last;
        found_frac = 1.0;
    }
    let low = (f32(found_bin) / 64.0 - ex.log2_offset) / ex.log2_scale;
    let width = 1.0 / (64.0 * ex.log2_scale);
    return clamp(low + found_frac * width, lmin, lmax);
}

@compute @workgroup_size(1, 1, 1)
fn solve_main() {
    var total_u = 0u;
    for (var b = 0u; b < BINS; b = b + 1u) {
        total_u = total_u + atomicLoad(&hist[b]);
    }
    let total = f32(total_u);
    let prev = state[0];
    let has_prev = state[1] > 0.5 && ex.fresh == 0u;

    // Sem pixel válido, L̄ = alvo (só o `ev` compensa).
    var log2_mean = log2(ex.target_lum);
    if (total_u > 0u) {
        let lmin = from_key(~atomicLoad(&hist[SLOT_MIN_INV]));
        let lmax = from_key(atomicLoad(&hist[SLOT_MAX]));
        let p_low = percentile_log2(ex.pct_low, total, lmin, lmax);
        let p_high = percentile_log2(ex.pct_high, total, lmin, lmax);
        log2_mean = (p_low + p_high) * 0.5;
    }
    let ev_alvo_bruto = clamp(log2(ex.target_lum) - log2_mean - ex.ev, -ex.ev_limit, ex.ev_limit) + ex.key_offset + ex.bias;
    // W66: teto do clareamento do EV **aplicado** no interior de dia (0 = sem teto). Depois do
    // desvio de calibração e do viés — é o valor final que o tonemap recebe (`EV = −ev_alvo`).
    let ev_alvo = select(ev_alvo_bruto, min(ev_alvo_bruto, ex.ev_cap), ex.ev_cap > 0.0);
    let wanted = exp2(ev_alvo) / ex.calibration;

    var m = wanted;
    if (total_u == 0u) {
        if (has_prev) {
            m = prev;
        }
    } else if (has_prev && wanted != prev) {
        // Assimetria: a cena clareou (alvo menor) ⇒ a^3,75 (olho constringe rápido e dilata devagar).
        let a = select(ex.retention, pow(ex.retention, ex.asymmetry), wanted < prev);
        m = exp2(mix(log2(wanted), log2(prev), a));
    }

    if (ex.fresh == 0u) {
        state[0] = m;
        state[1] = 1.0;
    }
    result[0] = m;
    result[1] = -log2(ex.calibration * m);
    result[2] = log2_mean;
    result[3] = f32(atomicLoad(&hist[SLOT_RAW]));
}
