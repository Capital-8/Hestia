// Gramado 3D instanciado em GPU sobre materiais com propriedade `grama` habilitada.
// Cada instância desenha uma lâmina curva com 5 triângulos (15 vértices), recebendo a cor/textura
// do material hospedeiro, vento suave coerente e translucidez foliar.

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

struct GrassUniform {
    // xy: dir, z: strength, w: time_s
    wind: vec4<f32>,
    prev_wind: vec4<f32>,
    // xyz: camera_pos, w: fade_start_m
    fade: vec4<f32>,
    // x: fade_end_m, y: roughness, z: subsurface, w: unused
    misc: vec4<f32>,
    // x: gust (0..1), y: loop_sec (0 = contínuo), zw: reservado
    wind_extra: vec4<f32>,
};

struct GrassBladeGpu {
    // xyz: base world position, w: height_m
    pos_h: vec4<f32>,
    // x: cos_yaw, y: sin_yaw, z: bend, w: half_width_m
    geom: vec4<f32>,
    // rgb: linear base color from host material + texture, a: dry factor 0..1
    color_dry: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;
@group(1) @binding(0) var<uniform> grass_u: GrassUniform;
@group(1) @binding(1) var<storage, read> blades: array<GrassBladeGpu>;

// spec: vegetação 0.3.0 §3 — constantes de geometria, sombreamento e vento do gramado 3D.
const GRASS_TAU: f32 = 6.283185307179586;
const GRASS_FOLIAGE_EXT_CODE: f32 = 100.0;
const GRASS_ROUGHNESS_FLOOR: f32 = 2e-4;
const GRASS_WIND_FREQ_MAIN: f32 = 2.3;
const GRASS_WIND_FREQ_GUST: f32 = 3.4;
const GRASS_WIND_SPATIAL_K1: f32 = 1.15;
const GRASS_WIND_SPATIAL_K2: f32 = 2.1;
const GRASS_WIND_SWAY_SCALE: f32 = 0.36;
const GRASS_ROOT_DARKEN: f32 = 0.44;
const GRASS_TIP_BRIGHTEN: f32 = 1.16;
const GRASS_DRY_TINT: vec3<f32> = vec3<f32>(0.58, 0.44, 0.19);
const GRASS_BACK_TINT: vec3<f32> = vec3<f32>(1.08, 1.12, 0.94);

fn sign_not_zero(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

fn oct_encode(n: vec3<f32>) -> vec2<f32> {
    var p = n.xy / (abs(n.x) + abs(n.y) + abs(n.z));
    if (n.z < 0.0) {
        p = (vec2<f32>(1.0) - abs(p.yx)) * sign_not_zero(p);
    }
    return p;
}

// Tabela da lâmina em 5 triângulos (15 vértices): (largura normalizada, altura t).
fn blade_vertex_uv(vid: u32) -> vec2<f32> {
    // 4 níveis: t = 0.0 (w=1.0), t = 0.32 (w=0.80), t = 0.66 (w=0.45), t = 1.0 (w=0.0).
    switch (vid) {
        case 0u: { return vec2<f32>(-1.0, 0.0); }
        case 1u: { return vec2<f32>(1.0, 0.0); }
        case 2u: { return vec2<f32>(-0.80, 0.32); }

        case 3u: { return vec2<f32>(1.0, 0.0); }
        case 4u: { return vec2<f32>(0.80, 0.32); }
        case 5u: { return vec2<f32>(-0.80, 0.32); }

        case 6u: { return vec2<f32>(-0.80, 0.32); }
        case 7u: { return vec2<f32>(0.80, 0.32); }
        case 8u: { return vec2<f32>(-0.45, 0.66); }

        case 9u: { return vec2<f32>(0.80, 0.32); }
        case 10u: { return vec2<f32>(0.45, 0.66); }
        case 11u: { return vec2<f32>(-0.45, 0.66); }

        case 12u: { return vec2<f32>(-0.45, 0.66); }
        case 13u: { return vec2<f32>(0.45, 0.66); }
        default: { return vec2<f32>(0.0, 1.0); }
    }
}

fn quantize_omega(base_omega: f32, loop_sec: f32) -> f32 {
    if (loop_sec > 1e-4) {
        let cycles = max(round(base_omega * loop_sec / GRASS_TAU), 1.0);
        return GRASS_TAU * cycles / loop_sec;
    }
    return base_omega;
}

fn eval_gust_factor(world_xy: vec2<f32>, dir: vec2<f32>, t: f32, gust_amount: f32, loop_sec: f32) -> f32 {
    let g = clamp(gust_amount, 0.0, 1.0);
    if (g <= 1e-5) {
        return 1.0;
    }
    let perp = vec2<f32>(-dir.y, dir.x);
    let along = dot(world_xy, dir);
    let cross_v = dot(world_xy, perp);
    let omega_t = quantize_omega(0.95, loop_sec);
    let omega_c = quantize_omega(0.42, loop_sec);
    let wave = sin(along * 0.14 - t * omega_t + sin(cross_v * 0.09 + t * omega_c) * 0.8);
    return 1.0 + g * 0.70 * wave;
}

fn grass_wind_disp(root: vec3<f32>, t_h: f32, h: f32, w: vec4<f32>, extra: vec4<f32>) -> vec3<f32> {
    if (w.z <= 1e-4 || t_h <= 0.02) {
        return vec3<f32>(0.0);
    }
    let loop_sec = extra.y;
    let proj = dot(root.xy, w.xy);
    let gust = eval_gust_factor(root.xy, w.xy, w.w, extra.x, loop_sec);
    let om1 = quantize_omega(GRASS_WIND_FREQ_MAIN, loop_sec);
    let om2 = quantize_omega(GRASS_WIND_FREQ_GUST, loop_sec);
    let wave = 0.65 * sin(proj * GRASS_WIND_SPATIAL_K1 - w.w * om1)
        + 0.35 * cos(root.x * GRASS_WIND_SPATIAL_K2 - root.y * 1.4 + w.w * om2);
    // Vento forte deita a grama em ondas na direção predominante.
    let lean = min(w.z * w.z * 0.22, 0.55) * gust;
    let osc = (0.35 + 0.65 * wave) * w.z * GRASS_WIND_SWAY_SCALE * gust;
    let amp = (lean + osc) * h * (t_h * t_h);
    let dip = -0.38 * abs(amp) * t_h;
    return vec3<f32>(w.xy * amp, dip);
}

struct VsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) world: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
    @location(3) t_h: f32,
    @location(4) dry: f32,
    @location(5) cur_clip: vec4<f32>,
    @location(6) prev_clip: vec4<f32>,
};

@vertex
fn vs_grass(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> VsOut {
    let b = blades[iid];
    let dist = length(b.pos_h.xyz - grass_u.fade.xyz);
    let fade_t = 1.0 - smoothstep(grass_u.fade.w, grass_u.misc.x, dist);
    let uv = blade_vertex_uv(vid);
    let t_h = uv.y;

    var out: VsOut;
    if (fade_t <= 0.002) {
        out.clip = vec4<f32>(0.0, 0.0, 0.0, 1.0);
        out.world = b.pos_h.xyz;
        out.normal = vec3<f32>(0.0, 0.0, 1.0);
        out.color = b.color_dry.rgb;
        out.t_h = 0.0;
        out.dry = b.color_dry.a;
        out.cur_clip = out.clip;
        out.prev_clip = out.clip;
        return out;
    }

    let h = b.pos_h.w * mix(0.25, 1.0, fade_t);
    let half_w = b.geom.w * (1.0 + 0.55 * smoothstep(4.0, 18.0, dist)) * sqrt(fade_t);
    let dir_xy = vec2<f32>(b.geom.x, b.geom.y);
    let side_xy = vec2<f32>(-b.geom.y, b.geom.x);

    let bend = b.geom.z * (t_h * t_h) * h;
    let base_local = vec3<f32>(
        side_xy * (uv.x * half_w) + dir_xy * bend,
        t_h * h * (1.0 - 0.22 * b.geom.z * (t_h * t_h)),
    );

    let w_cur = grass_wind_disp(b.pos_h.xyz, t_h, h, grass_u.wind, grass_u.wind_extra);
    var w_prev = w_cur;
    if (!all(grass_u.prev_wind == grass_u.wind)) {
        w_prev = grass_wind_disp(b.pos_h.xyz, t_h, h, grass_u.prev_wind, grass_u.wind_extra);
    }

    let world = b.pos_h.xyz + base_local + w_cur;
    let prev_world = b.pos_h.xyz + base_local + w_prev;

    // Normal inclinada suavemente ao longo da curva + leve arredondamento transversal para pegar o sol.
    let slope_dir = normalize(vec3<f32>(
        -dir_xy.x * (0.35 + b.geom.z * t_h) + side_xy.x * (uv.x * 0.22),
        -dir_xy.y * (0.35 + b.geom.z * t_h) + side_xy.y * (uv.x * 0.22),
        0.92,
    ));

    out.clip = frame.view_proj * vec4<f32>(world, 1.0);
    out.world = world;
    out.normal = slope_dir;
    out.color = b.color_dry.rgb;
    out.t_h = t_h;
    out.dry = b.color_dry.a;
    out.cur_clip = out.clip;
    out.prev_clip = frame.prev_view_proj * vec4<f32>(prev_world, 1.0);
    return out;
}

struct GBufferOut {
    @location(0) albedo: vec4<f32>,
    @location(1) normal_rough: vec4<f32>,
    @location(2) material: vec4<f32>,
    @location(3) geom_normal: vec2<f32>,
    @location(4) velocity: vec2<f32>,
    @location(5) ext: vec4<f32>,
};

@fragment
fn fs_grass(in: VsOut, @builtin(front_facing) front: bool) -> GBufferOut {
    let grad = mix(GRASS_ROOT_DARKEN, GRASS_TIP_BRIGHTEN, pow(clamp(in.t_h, 0.0, 1.0), 0.75));
    let dry_col = mix(in.color, in.color * 0.35 + GRASS_DRY_TINT * 0.65, clamp(in.dry, 0.0, 1.0));
    let back_tint = select(vec3<f32>(1.0), GRASS_BACK_TINT, !front);
    let albedo = clamp(dry_col * grad * back_tint, vec3<f32>(0.0), vec3<f32>(1.0));

    let n_raw = normalize(in.normal);
    let n = select(n_raw, normalize(vec3<f32>(-n_raw.xy, abs(n_raw.z))), !front);
    var gn = vec3<f32>(0.0, 0.0, 1.0);
    let dpx = dpdx(in.world);
    let dpy = dpdy(in.world);
    let c = cross(dpx, dpy);
    if (dot(c, c) > 1e-16) {
        gn = normalize(c);
        gn = select(gn, -gn, dot(gn, frame.camera_pos.xyz - in.world) < 0.0);
    }

    let rough_base = clamp(grass_u.misc.y, GRASS_ROUGHNESS_FLOOR, 1.0);
    let rough_tip = mix(rough_base + 0.10, rough_base, clamp(in.t_h, 0.0, 1.0));
    let r_out = select(rough_tip, clamp(rough_tip + 0.12, GRASS_ROUGHNESS_FLOOR, 1.0), !front);

    var out: GBufferOut;
    out.albedo = vec4<f32>(albedo, mix(0.78, 1.0, in.t_h));
    out.normal_rough = vec4<f32>(n, clamp(r_out, GRASS_ROUGHNESS_FLOOR, 1.0));
    out.material = vec4<f32>(0.0, 0.0, 0.0, 0.0);
    out.geom_normal = oct_encode(gn);

    let cur = in.cur_clip.xy / in.cur_clip.w - frame.jitter.xy;
    let prev = in.prev_clip.xy / in.prev_clip.w - frame.jitter.zw;
    let v = (cur - prev) * 0.5;
    out.velocity = vec2<f32>(v.x, -v.y);

    let ext_code_alpha = clamp(GRASS_FOLIAGE_EXT_CODE, 0.0, 127.0) / 255.0;
    out.ext = vec4<f32>(0.0, 0.0, clamp(grass_u.misc.z, 0.0, 1.0), ext_code_alpha);
    return out;
}
