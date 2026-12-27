// Gramado 3D instanciado em GPU sobre materiais com `grassEnabled`.
// Cada instância é um tufo; cada folha dele são 3 triângulos (9 vértices). A forma é a mesma de `grass/tuft.rs`.
// Cor e textura vêm do material hospedeiro; ao longe o tufo chega na cor do chão.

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
    // x: fade_end_m, y: roughness, z: subsurface, w: cor do chão sob a grama
    misc: vec4<f32>,
    // x: gust (0..1), y: loop_sec (0 = contínuo), zw: reservado
    wind_extra: vec4<f32>,
};

struct GrassBladeGpu {
    // xyz: base world position, w: height_m
    pos_h: vec4<f32>,
    // x: yaw, y: tuft radius_m, z: bend, w: half_width_m
    geom: vec4<f32>,
    // rgb: linear base color from host material + texture, a: dry factor 0..1
    color_dry: vec4<f32>,
    // xy: direção até a borda vizinha, z: distância livre, w: subida do solo em x
    edge: vec4<f32>,
    // x: sorteio do tufo, y: claridade da mancha, z: folha simples, w: subida do solo em y
    extra: vec4<f32>,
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
const GRASS_DRY_TINT: vec3<f32> = vec3<f32>(1.55, 1.05, 0.45);
const GRASS_BACK_TINT: vec3<f32> = vec3<f32>(1.0, 1.04, 0.95);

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

fn hash_u32(x: u32) -> u32 {
    let s = x * 747796405u + 2891336453u;
    let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
    return (w >> 22u) ^ w;
}

fn hash01(x: u32) -> f32 {
    return bitcast<f32>(0x3f800000u | (hash_u32(x) >> 9u)) - 1.0;
}

// (lado em meias larguras, altura `t`) dos 9 vértices de uma folha.
fn leaf_vertex(vid: u32) -> vec2<f32> {
    switch (vid) {
        case 0u: { return vec2<f32>(-1.0, 0.0); }
        case 1u, 3u: { return vec2<f32>(1.0, 0.0); }
        case 2u, 5u, 6u: { return vec2<f32>(-0.7, 0.55); }
        case 4u, 7u: { return vec2<f32>(0.7, 0.55); }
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
    // x: altura na folha, y: folha deitada, z: quanto já passou para o chão
    @location(3) shade: vec3<f32>,
    @location(4) dry: f32,
    @location(5) cur_clip: vec4<f32>,
    @location(6) prev_clip: vec4<f32>,
};

@vertex
fn vs_grass(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> VsOut {
    let b = blades[iid];
    let d = length(b.pos_h.xyz - grass_u.fade.xyz);
    let longe = smoothstep(grass_u.fade.w, grass_u.misc.x, d);
    // Tufo distante: um triângulo por folha, com a mesma área dos três.
    var j = vid / 9u;
    var uv = leaf_vertex(vid % 9u);
    if (b.extra.z > 0.5) {
        j = vid / 3u;
        let k = vid % 3u;
        uv = vec2<f32>(select(select(1.25, -1.25, k == 0u), 0.0, k == 2u), select(0.0, 1.0, k == 2u));
    }
    let t_h = uv.y;

    // Mesmas contas de `grass/field.rs` e `grass/tuft.rs`: densidade, folhas e largura contínuas na distância.
    let densidade = pow(4.0 / max(d, 4.0), 1.8);
    let folhas = clamp(13.0 - (d - 5.0) * 0.7, 7.0, 13.0);
    let vivo = clamp((1.25 * densidade - b.extra.x) / (0.25 * densidade), 0.0, 1.0);
    let tamanho = vivo * clamp(folhas - f32(j), 0.0, 1.0);
    let alarga = min(pow(densidade, -0.5), 3.5);
    let estica = min(pow(densidade, -0.2), 1.8);

    let yaw = b.geom.x;
    let seed = hash_u32(bitcast<u32>(yaw) ^ (j * 1597334677u));
    let r1 = hash01(seed);
    let r2 = hash01(seed ^ 0x68e31da4u);
    let r3 = hash01(seed ^ 0x243f6a88u);
    let r4 = hash01(seed ^ 0x85a308d3u);
    let ang = yaw + f32(j) * 2.399963 + (r1 - 0.5) * 0.8;
    let low = j % 3u == 2u;
    let ang_raiz = ang + (r3 - 0.5) * 2.0;
    let raio = b.geom.y * sqrt(r2) * alarga;
    let h = b.pos_h.w * (1.0 - 0.7 * longe) * tamanho;
    let bend = b.geom.z;
    var height: f32;
    var lean: f32;
    var largura: f32;
    if (low) {
        height = h * (0.18 + 0.2 * r4);
        lean = h * (0.7 + 0.45 * r1);
        largura = 2.0 + 1.0 * smoothstep(5.0, 11.0, d);
    } else {
        let comp = h * (0.65 + 0.45 * r4);
        height = comp * (1.0 - 0.25 * bend);
        lean = comp * (0.45 + 0.65 * bend) * (0.6 + 0.8 * r1);
        largura = 1.0;
    }
    lean = lean * estica;
    let half_w = b.geom.w * (0.8 + 0.4 * r3) * largura * alarga * sqrt(tamanho);
    let dir_xy = vec2<f32>(cos(ang), sin(ang));
    let side_xy = vec2<f32>(-dir_xy.y, dir_xy.x);
    var off = vec2<f32>(cos(ang_raiz), sin(ang_raiz)) * raio;
    // Junto de uma borda a folha chega a ela e dobra só um pouco por cima.
    let limite = b.edge.z + 0.015;
    let sobra = dot(off, b.edge.xy) - limite;
    if (sobra > 0.0) {
        off = off - b.edge.xy * sobra;
    }
    let para_borda = dot(dir_xy, b.edge.xy) * lean;
    let folga = limite - dot(off, b.edge.xy);
    if (para_borda > folga) {
        lean = lean * clamp(folga / para_borda, 0.0, 1.0);
    }
    // As folhas acompanham a encosta.
    let subida = vec2<f32>(b.edge.w, b.extra.w);
    let root = b.pos_h.xyz + vec3<f32>(off, dot(off, subida));
    var along = lean * t_h * t_h;
    var z = height * t_h;
    if (low) {
        along = lean * t_h;
        z = height * t_h * (2.0 - t_h);
    }
    let plano = dir_xy * along + side_xy * (uv.x * half_w);
    let base_local = vec3<f32>(plano, z + dot(plano, subida));

    let w_cur = grass_wind_disp(root, t_h, height, grass_u.wind, grass_u.wind_extra);
    var w_prev = w_cur;
    if (!all(grass_u.prev_wind == grass_u.wind)) {
        w_prev = grass_wind_disp(root, t_h, height, grass_u.prev_wind, grass_u.wind_extra);
    }
    let world = root + base_local + w_cur;
    let prev_world = root + base_local + w_prev;

    // Normal quase vertical (folhas vizinhas recebem luz parecida); ao longe vira a do chão.
    var tilt = -dir_xy * (0.3 + bend * t_h * 0.6) + side_xy * (uv.x * 0.22);
    if (low) {
        tilt = tilt * 0.4;
    }

    var out: VsOut;
    out.clip = frame.view_proj * vec4<f32>(world, 1.0);
    out.world = world;
    out.normal = normalize(vec3<f32>(tilt * 0.5 * (1.0 - longe), 0.95));
    // Ao longe o tufo perde a mancha clara/escura e chega na cor do solo.
    out.color = b.color_dry.rgb / mix(1.0, b.extra.y, longe);
    out.shade = vec3<f32>(t_h, select(0.0, 1.0, low), longe);
    out.dry = select(0.0, 0.45 * (1.0 - longe), hash01(seed ^ 0x03707344u) < b.color_dry.a);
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
    let t = clamp(in.shade.x, 0.0, 1.0);
    let folha = select(0.4 + 0.78 * t, 0.45 + 0.4 * t, in.shade.y > 0.5);
    let longe = clamp(in.shade.z, 0.0, 1.0);
    let grad = mix(folha, grass_u.misc.w, longe);
    // Palha na mesma claridade da folha: seca muda o matiz, não o contraste.
    let luz = dot(in.color, vec3<f32>(0.3, 0.6, 0.1));
    let dry_col = mix(in.color, GRASS_DRY_TINT * luz, clamp(in.dry, 0.0, 1.0));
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
    let rough_tip = clamp(rough_base + 0.10 * (1.0 - t), 0.85, 1.0);
    let r_out = select(rough_tip, clamp(rough_tip + 0.12, GRASS_ROUGHNESS_FLOOR, 1.0), !front);

    var out: GBufferOut;
    out.albedo = vec4<f32>(albedo, mix(mix(0.65, 1.0, t), 1.0, longe));
    out.normal_rough = vec4<f32>(n, clamp(r_out, GRASS_ROUGHNESS_FLOOR, 1.0));
    out.material = vec4<f32>(0.0, 0.0, 0.0, 0.0);
    out.geom_normal = oct_encode(gn);

    let cur = in.cur_clip.xy / in.cur_clip.w - frame.jitter.xy;
    let prev = in.prev_clip.xy / in.prev_clip.w - frame.jitter.zw;
    let v = (cur - prev) * 0.5;
    out.velocity = vec2<f32>(v.x, -v.y);

    let ext_code_alpha = clamp(GRASS_FOLIAGE_EXT_CODE, 0.0, 127.0) / 255.0;
    out.ext = vec4<f32>(0.0, 0.0, clamp(grass_u.misc.z * (1.0 - longe), 0.0, 1.0), ext_code_alpha);
    return out;
}
