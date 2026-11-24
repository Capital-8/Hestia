// Motion blur próprio da W13c (`SPEC-POST-AA-LENTE §4`). Três computes 8×8:
//   1. `cs_classify`: por tile de 20×20, 20 amostras R2; guarda direção (sinal dobrado em y),
//      magnitude máxima e mínima do tile.
//   2. `cs_dilate`: 3×3 que propaga a direção da maior magnitude e o menor mínimo.
//   3. `cs_filter`: 7 taps ao longo da velocidade; caminho barato (média com jitter ξ) ou cone
//      com rejeição por profundidade e similaridade de velocidade.
// Espelho em CPU na mesma ordem de operações: `src/motion_blur_cpu.rs`.

const TILE: u32 = 20u;
const SAMPLES: u32 = 20u;
const TAP_RADIUS: i32 = 3;
const TAPS: u32 = 7u;
const LOCAL_SIZE: u32 = 8u;
const R2_X: f32 = 0.7548777;
const R2_Y: f32 = 0.5698403;
const HASH_SEED_X: u32 = 0x9e3779b9u;
const HASH_SEED_Y: u32 = 0x85ebca6bu;
const HASH_MUL_1: u32 = 0x7feb352du;
const HASH_MUL_2: u32 = 0x846ca68bu;
const VELOCITY_LIMIT: f32 = 1.0e6;
const FAR: f32 = 1.0e30;
const EPSILON: f32 = 1.0e-6;

struct MotionBlur {
    screen: vec4<f32>,
    motion: vec4<f32>,
    filter_cfg: vec4<f32>,
    depth: vec4<f32>,
};

@group(0) @binding(0) var<uniform> mb: MotionBlur;

// Grupo 1 (layouts por passe, como o `gi_trace`): binding 0 = velocidade (classify e filter).
@group(1) @binding(0) var velocity_tex: texture_2d<f32>;
@group(1) @binding(1) var tile_a_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(2) var tile_a_in: texture_2d<f32>;
@group(1) @binding(3) var tile_b_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(4) var tile_b_in: texture_2d<f32>;
@group(1) @binding(5) var color_tex: texture_2d<f32>;
@group(1) @binding(6) var depth_tex: texture_depth_2d;
@group(1) @binding(7) var color_out: texture_storage_2d<rgba16float, write>;

fn hash_u32(h0: u32) -> u32 {
    var h = h0;
    h = h ^ (h >> 16u);
    h = h * HASH_MUL_1;
    h = h ^ (h >> 15u);
    h = h * HASH_MUL_2;
    h = h ^ (h >> 16u);
    return h;
}

fn hash_pixel(pixel: vec2<u32>, seed: u32) -> u32 {
    return hash_u32(pixel.x ^ (pixel.y * seed));
}

fn tap_jitter(pixel: vec2<u32>) -> f32 {
    return f32(hash_pixel(pixel, HASH_SEED_X) & 0x00ffffffu) / 16777216.0;
}

fn tile_jitter(pixel: vec2<u32>) -> vec2<f32> {
    let h = hash_pixel(pixel, HASH_SEED_Y);
    return vec2<f32>(f32(h & 0xffffu) / 65536.0, f32(h >> 16u) / 65536.0);
}

fn sanitize_velocity(v: vec2<f32>) -> vec2<f32> {
    if (v.x != v.x || v.y != v.y) {
        return vec2<f32>(0.0);
    }
    return clamp(v, vec2<f32>(-VELOCITY_LIMIT), vec2<f32>(VELOCITY_LIMIT));
}

fn velocity_pixels(raw: vec2<f32>) -> vec2<f32> {
    let v = sanitize_velocity(raw);
    return vec2<f32>(-v.x * mb.screen.x, -v.y * mb.screen.y) * mb.motion.x;
}

fn length2(v: vec2<f32>) -> f32 {
    return sqrt(v.x * v.x + v.y * v.y);
}

fn fold_direction(v: vec2<f32>) -> vec2<f32> {
    let l = length2(v);
    if (!(l > EPSILON)) {
        return vec2<f32>(0.5, 0.0);
    }
    var d = v / l;
    if (d.y < 0.0) {
        d = -d;
    }
    return vec2<f32>(0.5 * d.x + 0.5, d.y);
}

fn sample_color(pos: vec2<f32>) -> vec4<f32> {
    let size = vec2<i32>(textureDimensions(color_tex));
    let base = floor(pos);
    let f = pos - base;
    let x0 = clamp(i32(base.x), 0, size.x - 1);
    let y0 = clamp(i32(base.y), 0, size.y - 1);
    let x1 = clamp(i32(base.x) + 1, 0, size.x - 1);
    let y1 = clamp(i32(base.y) + 1, 0, size.y - 1);
    let a = textureLoad(color_tex, vec2<i32>(x0, y0), 0);
    let b = textureLoad(color_tex, vec2<i32>(x1, y0), 0);
    let c = textureLoad(color_tex, vec2<i32>(x0, y1), 0);
    let d = textureLoad(color_tex, vec2<i32>(x1, y1), 0);
    let top = a + (b - a) * f.x;
    let bottom = c + (d - c) * f.x;
    return top + (bottom - top) * f.y;
}

fn sample_depth(pos: vec2<f32>) -> f32 {
    let size = vec2<i32>(textureDimensions(depth_tex));
    let p = clamp(vec2<i32>(floor(pos + vec2<f32>(0.5))), vec2<i32>(0), size - 1);
    return textureLoad(depth_tex, p, 0);
}

fn velocity_at(pos: vec2<f32>) -> vec2<f32> {
    let size = vec2<i32>(textureDimensions(velocity_tex));
    let p = clamp(vec2<i32>(floor(pos + vec2<f32>(0.5))), vec2<i32>(0), size - 1);
    return textureLoad(velocity_tex, p, 0).xy;
}

fn linear_depth(raw: f32) -> f32 {
    if (mb.depth.x == 0.0 || raw != raw || abs(raw) > FAR || raw <= 0.0) {
        return FAR;
    }
    let z = -mb.depth.x / (raw - mb.depth.y);
    if (z != z || abs(z) > FAR) {
        return FAR;
    }
    return z;
}

fn depth_visibility(z_center: f32, z_sample: f32) -> f32 {
    let center_far = !(z_center < FAR);
    let sample_far = !(z_sample < FAR);
    if (center_far && sample_far) {
        return 1.0;
    }
    if (center_far || sample_far) {
        return 0.0;
    }
    let tolerance = mb.filter_cfg.y;
    if (tolerance <= 0.0) {
        if (abs(z_sample - z_center) <= EPSILON) {
            return 1.0;
        }
        return 0.0;
    }
    let scale = max(abs(z_center), EPSILON);
    return clamp(1.0 - abs(z_sample - z_center) / (tolerance * scale), 0.0, 1.0);
}

fn depth_tie(a: f32, b: f32) -> bool {
    let a_far = !(a < FAR);
    let b_far = !(b < FAR);
    if (a_far && b_far) {
        return true;
    }
    if (a_far || b_far) {
        return false;
    }
    return abs(a - b) <= mb.filter_cfg.y * max(max(abs(a), abs(b)), EPSILON);
}

fn tile_grid() -> vec2<u32> {
    return vec2<u32>(u32(ceil(mb.screen.x / f32(TILE))), u32(ceil(mb.screen.y / f32(TILE))));
}

@compute @workgroup_size(LOCAL_SIZE, LOCAL_SIZE)
fn cs_classify(@builtin(global_invocation_id) gid: vec3<u32>) {
    let tiles = tile_grid();
    if (gid.x >= tiles.x || gid.y >= tiles.y) {
        return;
    }
    let size = vec2<i32>(textureDimensions(velocity_tex));
    let origin = vec2<i32>(gid.xy) * i32(TILE);
    var max_len = 0.0;
    var max_vec = vec2<f32>(0.0);
    var min_len = FAR;
    for (var i = 0u; i < SAMPLES; i = i + 1u) {
        let fi = f32(i);
        let ox = min(u32(floor(fract(fi * R2_X) * f32(TILE))), TILE - 1u);
        let oy = min(u32(floor(fract(fi * R2_Y) * f32(TILE))), TILE - 1u);
        let p = clamp(origin + vec2<i32>(i32(ox), i32(oy)), vec2<i32>(0), size - 1);
        let v = velocity_pixels(textureLoad(velocity_tex, p, 0).xy);
        let len = min(length2(v), mb.motion.y);
        if (len > max_len) {
            max_len = len;
            max_vec = v;
        }
        min_len = min(min_len, len);
    }
    let encoded = fold_direction(max_vec);
    textureStore(tile_a_out, vec2<i32>(gid.xy), vec4<f32>(encoded, max_len, min_len));
}

@compute @workgroup_size(LOCAL_SIZE, LOCAL_SIZE)
fn cs_dilate(@builtin(global_invocation_id) gid: vec3<u32>) {
    let tiles = tile_grid();
    if (gid.x >= tiles.x || gid.y >= tiles.y) {
        return;
    }
    let p = vec2<i32>(gid.xy);
    let center = textureLoad(tile_a_in, p, 0);
    var best_xy = center.xy;
    var best_z = center.z;
    var min_w = center.w;
    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            let q = clamp(p + vec2<i32>(dx, dy), vec2<i32>(0), vec2<i32>(tiles) - 1);
            let t = textureLoad(tile_a_in, q, 0);
            if (t.z > best_z) {
                best_z = t.z;
                best_xy = t.xy;
            }
            min_w = min(min_w, t.w);
        }
    }
    textureStore(tile_b_out, p, vec4<f32>(best_xy, best_z, min_w));
}

@compute @workgroup_size(LOCAL_SIZE, LOCAL_SIZE)
fn cs_filter(@builtin(global_invocation_id) gid: vec3<u32>) {
    let size = vec2<i32>(textureDimensions(color_tex));
    if (i32(gid.x) >= size.x || i32(gid.y) >= size.y) {
        return;
    }
    let coord = vec2<i32>(gid.xy);
    let center = textureLoad(color_tex, coord, 0);
    if (mb.filter_cfg.z < 0.5) {
        textureStore(color_out, coord, center);
        return;
    }

    let center_px = velocity_pixels(textureLoad(velocity_tex, coord, 0).xy);
    let len_center = min(length2(center_px), mb.motion.y);
    if (!(len_center > mb.motion.z)) {
        textureStore(color_out, coord, center);
        return;
    }

    let eta = tile_jitter(vec2<u32>(coord));
    let jitter = (eta - vec2<f32>(0.5)) * 2.0 * mb.motion.w;
    let jp = clamp(vec2<f32>(coord) + jitter, vec2<f32>(0.0), vec2<f32>(size - 1));
    let tile_size = vec2<i32>(textureDimensions(tile_b_in));
    let tile_coord = clamp(vec2<i32>(floor(jp / f32(TILE))), vec2<i32>(0), tile_size - 1);
    let tile = textureLoad(tile_b_in, tile_coord, 0);
    if (!(tile.z > mb.motion.z)) {
        textureStore(color_out, coord, center);
        return;
    }

    var dir = vec2<f32>(2.0 * tile.x - 1.0, tile.y);
    let dir_len = length2(dir);
    if (dir_len > EPSILON) {
        dir = dir / dir_len;
    } else {
        dir = center_px / max(len_center, EPSILON);
    }
    let min_len = min(tile.w, len_center);
    let xi = tap_jitter(vec2<u32>(coord));
    let radius = clamp(i32(mb.filter_cfg.x), 1, TAP_RADIUS);
    let taps = u32(2 * radius + 1);
    let step = len_center / f32(radius);
    let center_pos = vec2<f32>(coord);

    if (len_center - min_len < 1.0) {
        var sum = vec4<f32>(0.0);
        for (var k = -radius; k <= radius; k = k + 1) {
            let offset = (f32(k) + xi) * step;
            sum = sum + sample_color(center_pos + dir * offset);
        }
        textureStore(color_out, coord, sum / f32(taps));
        return;
    }

    let z_center = linear_depth(sample_depth(center_pos));
    let has_depth = mb.depth.x != 0.0;
    var colors: array<vec4<f32>, TAPS>;
    var weights: array<f32, TAPS>;
    var depths: array<f32, TAPS>;
    for (var slot = 0u; slot < taps; slot = slot + 1u) {
        let k = i32(slot) - radius;
        let offset = (f32(k) + xi) * step;
        let pos = center_pos + dir * offset;
        colors[slot] = sample_color(pos);
        let z_sample = linear_depth(sample_depth(pos));
        depths[slot] = z_sample;
        let sample_px = velocity_pixels(velocity_at(pos));
        let len_sample = min(length2(sample_px), mb.motion.y);
        let vis_speed = clamp(1.0 - abs(len_sample - len_center) / max(len_center, 1.0), 0.0, 1.0);
        let vis_depth = select(1.0, depth_visibility(z_center, z_sample), has_depth);
        let cone = f32(radius + 1 - abs(k)) / f32(radius + 1);
        weights[slot] = max(cone * vis_speed * vis_depth, 0.0);
    }

    if (has_depth) {
        for (var k = 1; k <= radius; k = k + 1) {
            let ip = u32(k + radius);
            let im = u32(radius - k);
            if (depth_tie(depths[ip], depths[im])) {
                let average = 0.5 * (weights[ip] + weights[im]);
                weights[ip] = average;
                weights[im] = average;
            }
        }
    }

    var sum = vec4<f32>(0.0);
    var weight_sum = 0.0;
    for (var slot = 0u; slot < taps; slot = slot + 1u) {
        let w = weights[slot];
        if (w != w || abs(w) > FAR) {
            continue;
        }
        weight_sum = weight_sum + w;
        sum = sum + colors[slot] * w;
    }
    if (!(weight_sum > EPSILON)) {
        textureStore(color_out, coord, center);
        return;
    }
    textureStore(color_out, coord, sum / weight_sum);
}
