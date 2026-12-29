// DDGI Update (`cs_ddgi_irradiance` e `cs_ddgi_depth`): integra os raios em tiles octaédricos
// com bordas espelhadas (bilinear sem costura) e realocação suave de sondas embutidas.

struct DdgiRayHit {
    rad_dist: vec4<f32>,
    dir_pad: vec4<f32>,
};

struct DdgiFrame {
    grid_origin: vec4<f32>,
    grid_spacing: vec4<f32>,
    grid_counts: vec4<u32>,
    dispatch: vec4<u32>,
    params: vec4<f32>,
    bias: vec4<f32>,
    sun_dir: vec4<f32>,
    sun_color: vec4<f32>,
    sky_zenith: vec4<f32>,
    sky_horizon: vec4<f32>,
    ground_color: vec4<f32>,
    rotation: vec4<f32>,
    atlas: vec4<u32>,
};

@group(0) @binding(0) var<uniform> ddgi: DdgiFrame;
@group(0) @binding(1) var<storage, read> ray_hits: array<DdgiRayHit>;
@group(0) @binding(2) var<storage, read_write> probe_offsets: array<vec4<f32>>;
@group(0) @binding(3) var irradiance_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(4) var irradiance_prev: texture_2d<f32>;
@group(0) @binding(5) var depth_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(6) var depth_prev: texture_2d<f32>;

// spec: espelho de `params.rs::DDGI_BOUNCE_WARMUP_PASSES`.
const DDGI_BOUNCE_WARMUP: f32 = 3.0;
const DDGI_IRRAD_INNER: u32 = 6u;
const DDGI_IRRAD_TILE: u32 = 8u;
const DDGI_DEPTH_INNER: u32 = 14u;
const DDGI_DEPTH_TILE: u32 = 16u;
const DDGI_BACKFACE_THRESHOLD: f32 = 0.25;
const DDGI_RELOCATE_MAX_FRAC: f32 = 0.45;
// Ficha W70: alcance do raio de sonda; o miss de céu do `ddgi_trace.wgsl` grava este valor em
// `rad_dist.w`, o que permite contar as direções que veem o céu (todas as demais gravam a distância
// do acerto, e a face de costas grava um valor negativo).
const DDGI_MAX_DIST: f32 = 200.0;

var<workgroup> tile_irrad: array<vec4<f32>, 64>;
var<workgroup> tile_depth: array<vec4<f32>, 256>;
var<workgroup> tile_sky_visibility: f32;

fn oct_sign_nz(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

fn oct_decode_uv(uv_neg1_1: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(uv_neg1_1.x, uv_neg1_1.y, 1.0 - abs(uv_neg1_1.x) - abs(uv_neg1_1.y));
    if (n.z < 0.0) {
        let folded = (vec2<f32>(1.0) - abs(n.yx)) * oct_sign_nz(n.xy);
        n = vec3<f32>(folded.x, folded.y, n.z);
    }
    return normalize(n);
}

fn oct_border_source(local: vec2<u32>, inner: u32) -> vec2<u32> {
    let last = inner;
    let is_top = local.y == 0u;
    let is_bottom = local.y == inner + 1u;
    let is_left = local.x == 0u;
    let is_right = local.x == inner + 1u;
    if ((is_left || is_right) && (is_top || is_bottom)) {
        return vec2<u32>(select(1u, last, is_left), select(1u, last, is_top));
    }
    if (is_top || is_bottom) {
        return vec2<u32>(inner + 1u - local.x, select(last, 1u, is_top));
    }
    if (is_left || is_right) {
        return vec2<u32>(select(last, 1u, is_left), inner + 1u - local.y);
    }
    return local;
}

@compute @workgroup_size(8, 8, 1)
fn cs_ddgi_irradiance(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
    let local_probe = wid.x;
    if (local_probe >= ddgi.dispatch.y) {
        return;
    }
    let probe_idx = (ddgi.dispatch.x + local_probe) % ddgi.grid_counts.w;
    let cols = ddgi.atlas.x;
    let tile_coord = vec2<u32>(probe_idx % cols, probe_idx / cols) * DDGI_IRRAD_TILE;
    let texel = tile_coord + lid.xy;

    let is_inner = lid.x >= 1u && lid.x <= DDGI_IRRAD_INNER && lid.y >= 1u && lid.y <= DDGI_IRRAD_INNER;
    if (is_inner) {
        let uv_01 = (vec2<f32>(lid.xy - vec2<u32>(1u)) + vec2<f32>(0.5)) / f32(DDGI_IRRAD_INNER);
        let dir = oct_decode_uv(uv_01 * 2.0 - vec2<f32>(1.0));
        let ray_base = local_probe * ddgi.dispatch.z;
        var sum = vec3<f32>(0.0);
        var w_sum = 0.0;
        var back_count = 0u;
        for (var r = 0u; r < ddgi.dispatch.z; r = r + 1u) {
            let sample = ray_hits[ray_base + r];
            if (sample.rad_dist.w < 0.0) {
                back_count = back_count + 1u;
            }
            let ray_dir = sample.dir_pad.xyz;
            let w = max(dot(dir, ray_dir), 0.0) * sample.dir_pad.w;
            if (w > 1e-4) {
                sum = sum + sample.rad_dist.rgb * w;
                w_sum = w_sum + w;
            }
        }
        let back_frac = f32(back_count) / max(f32(ddgi.dispatch.z), 1.0);
        let prev_count = floor(abs(probe_offsets[probe_idx].w));
        let prev = textureLoad(irradiance_prev, vec2<i32>(texel), 0).rgb;
        if (back_frac > DDGI_BACKFACE_THRESHOLD) {
            let keep = select(vec3<f32>(0.0), prev, prev_count >= 1.0);
            tile_irrad[lid.y * DDGI_IRRAD_TILE + lid.x] = vec4<f32>(keep, 1.0);
        } else {
            let curr_lin = select(vec3<f32>(0.0), sum / w_sum, w_sum > 1e-5);
            let curr = sqrt(max(curr_lin, vec3<f32>(0.0)));
            // As primeiras passadas partem do volume vazio (ainda sem os rebatimentos): ficam fora da média, senão
            // o valor congelado em repouso sai escuro. Espelho de `ddgi_cpu::probe_history_weight`.
            let counted = max(prev_count - DDGI_BOUNCE_WARMUP, 0.0);
            let raw_hyst = prev_count / (prev_count + 1.0);
            let warm_hyst = select(counted / (counted + 1.0), min(raw_hyst, 0.35), prev_count < DDGI_BOUNCE_WARMUP);
            let hyst = min(warm_hyst, ddgi.params.x);
            tile_irrad[lid.y * DDGI_IRRAD_TILE + lid.x] = vec4<f32>(mix(curr, prev, hyst), 1.0);
        }
    }
    workgroupBarrier();

    if (!is_inner) {
        let src = oct_border_source(lid.xy, DDGI_IRRAD_INNER);
        tile_irrad[lid.y * DDGI_IRRAD_TILE + lid.x] = tile_irrad[src.y * DDGI_IRRAD_TILE + src.x];
    }
    textureStore(irradiance_out, vec2<i32>(texel), tile_irrad[lid.y * DDGI_IRRAD_TILE + lid.x]);
}

@compute @workgroup_size(16, 16, 1)
fn cs_ddgi_depth(@builtin(workgroup_id) wid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
    let local_probe = wid.x;
    if (local_probe >= ddgi.dispatch.y) {
        return;
    }
    let probe_idx = (ddgi.dispatch.x + local_probe) % ddgi.grid_counts.w;
    let cols = ddgi.atlas.x;
    let tile_coord = vec2<u32>(probe_idx % cols, probe_idx / cols) * DDGI_DEPTH_TILE;
    let texel = tile_coord + lid.xy;

    let is_inner = lid.x >= 1u && lid.x <= DDGI_DEPTH_INNER && lid.y >= 1u && lid.y <= DDGI_DEPTH_INNER;
    let max_d = length(ddgi.grid_spacing.xyz) * 2.0;
    if (is_inner) {
        let uv_01 = (vec2<f32>(lid.xy - vec2<u32>(1u)) + vec2<f32>(0.5)) / f32(DDGI_DEPTH_INNER);
        let dir = oct_decode_uv(uv_01 * 2.0 - vec2<f32>(1.0));
        let ray_base = local_probe * ddgi.dispatch.z;
        var sum_d = 0.0;
        var sum_d2 = 0.0;
        var w_sum = 0.0;
        let sharpness = ddgi.bias.z;
        for (var r = 0u; r < ddgi.dispatch.z; r = r + 1u) {
            let sample = ray_hits[ray_base + r];
            let d = min(abs(sample.rad_dist.w), max_d);
            let w = pow(max(dot(dir, sample.dir_pad.xyz), 0.0), sharpness);
            if (w > 1e-5) {
                sum_d = sum_d + d * w;
                sum_d2 = sum_d2 + d * d * w;
                w_sum = w_sum + w;
            }
        }
        let curr = select(vec2<f32>(max_d, max_d * max_d), vec2<f32>(sum_d / w_sum, sum_d2 / w_sum), w_sum > 1e-6);
        let prev_count = floor(abs(probe_offsets[probe_idx].w));
        let hyst = min(prev_count / (prev_count + 1.0), ddgi.params.x);
        let prev = textureLoad(depth_prev, vec2<i32>(texel), 0).rg;
        tile_depth[lid.y * DDGI_DEPTH_TILE + lid.x] = vec4<f32>(mix(curr, prev, hyst), 0.0, 1.0);
    }
    // Ficha W70: visibilidade do céu desta sonda = fração das direções que escapam sem geometria.
    // Calculada uma vez por sonda (thread 0 do tile) e gravada no alfa de todos os texels do miolo;
    // as bordas espelhadas copiam o valor junto. A composição interpola esse alfa por pixel.
    if (lid.x == 0u && lid.y == 0u) {
        let ray_base = local_probe * ddgi.dispatch.z;
        var sky_rays = 0u;
        for (var r = 0u; r < ddgi.dispatch.z; r = r + 1u) {
            if (ray_hits[ray_base + r].rad_dist.w >= DDGI_MAX_DIST - 1e-3) {
                sky_rays = sky_rays + 1u;
            }
        }
        tile_sky_visibility = f32(sky_rays) / max(f32(ddgi.dispatch.z), 1.0);
    }
    workgroupBarrier();

    if (!is_inner) {
        let src = oct_border_source(lid.xy, DDGI_DEPTH_INNER);
        tile_depth[lid.y * DDGI_DEPTH_TILE + lid.x] = tile_depth[src.y * DDGI_DEPTH_TILE + src.x];
    }
    let stored = tile_depth[lid.y * DDGI_DEPTH_TILE + lid.x];
    textureStore(depth_out, vec2<i32>(texel), vec4<f32>(stored.r, stored.g, 0.0, tile_sky_visibility));

    // Realocação gentil de sondas presas em paredes/teto (thread 0 do tile).
    if (lid.x == 0u && lid.y == 0u) {
        let ray_base = local_probe * ddgi.dispatch.z;
        var back_count = 0u;
        var closest_back_t = 1e9;
        var closest_back_dir = vec3<f32>(0.0);
        var closest_front_t = 1e9;
        var closest_front_dir = vec3<f32>(0.0);
        for (var r = 0u; r < ddgi.dispatch.z; r = r + 1u) {
            let sample = ray_hits[ray_base + r];
            let d = sample.rad_dist.w;
            if (d < 0.0) {
                back_count = back_count + 1u;
                let bt = -d * 5.0;
                if (bt < closest_back_t) {
                    closest_back_t = bt;
                    closest_back_dir = sample.dir_pad.xyz;
                }
            } else if (d < closest_front_t) {
                closest_front_t = d;
                closest_front_dir = sample.dir_pad.xyz;
            }
        }
        let prev_offset = probe_offsets[probe_idx].xyz;
        var offset = prev_offset;
        let back_frac = f32(back_count) / max(f32(ddgi.dispatch.z), 1.0);
        let limit = ddgi.grid_spacing.xyz * DDGI_RELOCATE_MAX_FRAC;
        let min_step = min(min(ddgi.grid_spacing.x, ddgi.grid_spacing.y), ddgi.grid_spacing.z);
        let min_front = clamp(min_step * 0.45, 0.28, 0.55);
        if (back_frac > DDGI_BACKFACE_THRESHOLD) {
            // Atravessa a face de costas mais próxima (o espaço livre fica do outro lado): a sonda
            // sai de dentro da laje/parede em vez de ficar inativa sem substituta.
            offset = offset + closest_back_dir * (closest_back_t + min_front);
        } else if (closest_front_t < min_front && back_count == 0u) {
            offset = offset - closest_front_dir * min(min_front - closest_front_t, min_step * 0.25);
        }
        offset = clamp(offset, -limit, limit);
        // A sonda só muda de lugar antes de a irradiância começar a contar (`DDGI_BOUNCE_WARMUP`): relocar durante a
        // média misturava amostras de dois lugares e o destino final dependia dos raios sorteados em cada visita.
        let settling = floor(abs(probe_offsets[probe_idx].w)) < DDGI_BOUNCE_WARMUP;
        if (!settling) {
            offset = prev_offset;
        }
        // Só fica inativa a sonda que continua presa: o passo limitado não chegou a atravessar a
        // face de costas (sólido mais grosso que ±0,45 do espaçamento). Uma sonda realocada para
        // fora volta a valer no mesmo passo, sem célula morta no teto/laje.
        let crossed = back_frac <= DDGI_BACKFACE_THRESHOLD || dot(offset, closest_back_dir) >= closest_back_t + 1e-3;
        let moved = offset - prev_offset;
        let reset_history = settling && back_frac > DDGI_BACKFACE_THRESHOLD && crossed && dot(moved, moved) > 4e-4;
        // 0,4: floor(0,4)=0 força hyst=0 no passo seguinte após realocar e <=0,5 oculta o cache vazio até lá.
        let next_count = select(min(floor(abs(probe_offsets[probe_idx].w)) + 1.0, 48.0), 0.4, reset_history);
        // Assentada, a sonda mantém a classificação (dentro de sólido ou não) decidida com o mesmo lugar.
        let inside = select(probe_offsets[probe_idx].w < 0.0, !crossed, settling);
        let active_state = select(next_count, -next_count, inside);
        probe_offsets[probe_idx] = vec4<f32>(offset, active_state);
    }
}
