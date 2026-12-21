// Composição conservadora de energia do SSR + reflexo planar no HDR opaco (W51).
//
// Usa os mesmos grupos 0..2 do `fs_ambient` (`screen.wgsl`):
//   @group(0): `FrameUniforms`
//   @group(1): `texture_bind` (`gbuffer_albedo`, `gbuffer_normal_rough`, `gbuffer_depth`, `gbuffer_material`, `gbuffer_ext`)
//   @group(2): `ambient_bind` (`ao_texture`, `ibl_prefiltered`, `ibl_brdf_lut`, `ibl_sampler`)
//   @group(3): `ssr_comp_bind` (`ssr`, `hdr_base`, `ssr_resolved`, `planar_refl`, `ssr_sampler`)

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

struct SsrFrame {
    view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    depth_ab: vec4<f32>,
    full_screen: vec4<f32>,
    trace_screen: vec4<f32>,
    jitter: vec4<f32>,
    counts: vec4<u32>,
    params: vec4<f32>,
    mirror_point: vec4<f32>,
    mirror_normal: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;

@group(1) @binding(0) var gbuffer_albedo: texture_2d<f32>;
@group(1) @binding(1) var gbuffer_normal_rough: texture_2d<f32>;
@group(1) @binding(2) var gbuffer_depth: texture_depth_2d;
@group(1) @binding(5) var gbuffer_material: texture_2d<f32>;
@group(1) @binding(7) var gbuffer_ext: texture_2d<f32>;

@group(2) @binding(3) var ao_texture: texture_2d<f32>;
@group(2) @binding(6) var ibl_prefiltered: texture_2d<f32>;
@group(2) @binding(7) var ibl_brdf_lut: texture_2d<f32>;
@group(2) @binding(8) var ibl_sampler: sampler;

@group(3) @binding(0) var<uniform> ssr: SsrFrame;
@group(3) @binding(1) var hdr_base: texture_2d<f32>;
@group(3) @binding(2) var ssr_resolved: texture_2d<f32>;
@group(3) @binding(3) var planar_refl: texture_2d<f32>;
@group(3) @binding(4) var ssr_sampler: sampler;
@group(3) @binding(5) var idle_specular: texture_2d<f32>;

const DIELECTRIC_F0_SCALE: f32 = 0.08;
const GBUFFER_SPECULAR_UNORM: f32 = 0.5019608;
const KARIS_C0: vec4<f32> = vec4<f32>(-1.0, -0.0275, -0.572, 0.022);
const KARIS_C1: vec4<f32> = vec4<f32>(1.0, 0.0425, 1.04, -0.04);
const KARIS_EXP: f32 = 9.28;
const KARIS_AB: vec2<f32> = vec2<f32>(-1.04, 1.04);
const IBL_GGX_MIP_MAX: f32 = 5.0;
const HDR_F16_MAX: f32 = 65504.0;
const CLEARCOAT_F0: f32 = 0.04;
const PLANAR_MIRROR_MAX_ROUGHNESS: f32 = 0.08;
const PLANAR_MIRROR_MIN_METALNESS: f32 = 0.85;
const PLANAR_MATCH_DIST_M: f32 = 0.05;
const SSR_ROUGH_FADE_START: f32 = 0.38;
const SSR_MAX_ROUGHNESS: f32 = 0.59;
// Reflexo traçado no repouso (`idle_rt.wgsl::IDLE_SPEC_*`).
const TRACED_FADE_START: f32 = 0.74;
const TRACED_MAX_ROUGHNESS: f32 = 0.92;

@vertex
fn vs_ssr_composite(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    let corner = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
    return vec4<f32>(corner * 2.0 - 1.0, 0.0, 1.0);
}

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

fn dir_to_uv(dir: vec3<f32>) -> vec2<f32> {
    return oct_encode(normalize(dir)) * 0.5 + vec2<f32>(0.5);
}

fn sky_radiance_sem_sol(dir: vec3<f32>) -> vec3<f32> {
    let t = clamp(dir.z * 0.5 + 0.5, 0.0, 1.0);
    return mix(frame.sky_horizon.rgb, frame.sky_zenith.rgb, pow(t, 0.65));
}

fn f0_de(albedo: vec3<f32>, metalness: f32, specular: f32) -> vec3<f32> {
    return mix(vec3<f32>(DIELECTRIC_F0_SCALE * specular), albedo, metalness);
}

fn env_brdf_karis(f0: vec3<f32>, roughness: f32, ndotv: f32) -> vec3<f32> {
    let r4 = roughness * KARIS_C0 + KARIS_C1;
    let a004 = min(r4.x * r4.x, exp2(-KARIS_EXP * ndotv)) * r4.x + r4.y;
    let ab = KARIS_AB * a004 + r4.zw;
    return f0 * ab.x + vec3<f32>(ab.y);
}

fn specular_occlusion(n_dot_v: f32, ao: f32, roughness: f32) -> f32 {
    let exponent = exp2(-16.0 * roughness - 1.0);
    return clamp(pow(n_dot_v + ao, exponent) - 1.0 + ao, 0.0, 1.0);
}

// Micro-AO de frestas em resolução cheia (espelho de `screen.wgsl::micro_crevice_ao`) para conter vazamento de céu em ripados.
fn ssr_micro_crevice_ao(coord: vec2<i32>, world: vec3<f32>, n: vec3<f32>) -> f32 {
    let max_coord = vec2<i32>(frame.screen.xy) - vec2<i32>(1);
    let offs = array<vec2<i32>, 8>(
        vec2<i32>(1, 0),
        vec2<i32>(-1, 0),
        vec2<i32>(0, 1),
        vec2<i32>(0, -1),
        vec2<i32>(2, 0),
        vec2<i32>(-2, 0),
        vec2<i32>(0, 2),
        vec2<i32>(0, -2),
    );
    var conc = 0.0;
    for (var k = 0u; k < 8u; k = k + 1u) {
        let tap = clamp(coord + offs[k], vec2<i32>(0), max_coord);
        let td = textureLoad(gbuffer_depth, tap, 0);
        if (td <= 0.0) {
            continue;
        }
        let pw = world_from_depth(vec2<f32>(tap) + vec2<f32>(0.5), td);
        let dv = pw - world;
        let len2 = dot(dv, dv);
        if (len2 > 1e-6 && len2 < 0.025) {
            let elev = dot(dv, n);
            if (elev > 0.002 && elev < 0.055) {
                conc = conc + smoothstep(0.002, 0.008, elev) * (1.0 - smoothstep(0.035, 0.055, elev));
            }
        }
    }
    return clamp(1.0 - conc * (0.55 / 4.0), 0.45, 1.0);
}

fn world_from_depth(pixel: vec2<f32>, depth: f32) -> vec3<f32> {
    let uv = pixel * frame.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - frame.jitter.xy;
    let world = frame.inv_view_proj * vec4<f32>(ndc, depth, 1.0);
    return world.xyz / world.w;
}

fn linear_depth_px(raw: f32) -> f32 {
    if (raw <= 0.0) {
        return 1e30;
    }
    return -frame.depth_ab.x / (raw - frame.depth_ab.y);
}

fn effective_roughness(nr_w: f32, ext: vec4<f32>) -> f32 {
    if (ext.r > 0.05) {
        return min(nr_w, ext.g * ext.g);
    }
    return nr_w;
}

fn ssr_roughness_weight(roughness: f32) -> f32 {
    if (roughness >= SSR_MAX_ROUGHNESS) {
        return 0.0;
    }
    if (roughness <= SSR_ROUGH_FADE_START) {
        return 1.0;
    }
    return 1.0 - smoothstep(SSR_ROUGH_FADE_START, SSR_MAX_ROUGHNESS, roughness);
}

fn clearcoat_fresnel(n_dot_v: f32) -> f32 {
    let x = 1.0 - n_dot_v;
    let x2 = x * x;
    return CLEARCOAT_F0 + (1.0 - CLEARCOAT_F0) * (x2 * x2 * x);
}

fn pick_best_full_pixel(tq: vec2<i32>, scale: i32, full_dims: vec2<i32>) -> vec2<i32> {
    let base = tq * scale;
    if (scale <= 1) {
        return min(base, full_dims);
    }
    var best = min(base, full_dims);
    var best_r = 2.0;
    for (var dy = 0; dy < scale; dy = dy + 1) {
        for (var dx = 0; dx < scale; dx = dx + 1) {
            let c = min(base + vec2<i32>(dx, dy), full_dims);
            let raw = textureLoad(gbuffer_depth, c, 0);
            if (raw <= 0.0) {
                continue;
            }
            let nr = textureLoad(gbuffer_normal_rough, c, 0);
            let ext = textureLoad(gbuffer_ext, c, 0);
            let r = effective_roughness(nr.w, ext);
            if (r < best_r) {
                best_r = r;
                best = c;
            }
        }
    }
    return best;
}

fn sample_ssr_bilateral(coord: vec2<i32>, lin: f32, n: vec3<f32>, eff_rough: f32) -> vec4<f32> {
    let scale = i32(ssr.counts.x);
    if (scale <= 1) {
        let dims = vec2<i32>(textureDimensions(ssr_resolved, 0)) - vec2<i32>(1);
        return textureLoad(ssr_resolved, clamp(coord, vec2<i32>(0), dims), 0);
    }
    let trace_dims = vec2<i32>(textureDimensions(ssr_resolved, 0)) - vec2<i32>(1);
    let full_dims = vec2<i32>(frame.screen.xy) - vec2<i32>(1);
    let fcoord = (vec2<f32>(coord) + vec2<f32>(0.5)) / f32(scale) - vec2<f32>(0.5);
    let base = vec2<i32>(floor(fcoord));
    let frac = fcoord - floor(fcoord);

    var rgb_acc = vec3<f32>(0.0);
    var rgb_wsum = 0.0;
    var conf_acc = 0.0;
    var conf_wsum = 0.0;
    for (var dy = 0; dy <= 1; dy = dy + 1) {
        for (var dx = 0; dx <= 1; dx = dx + 1) {
            let tq = clamp(base + vec2<i32>(dx, dy), vec2<i32>(0), trace_dims);
            let fc = pick_best_full_pixel(tq, scale, full_dims);
            let tap = textureLoad(ssr_resolved, tq, 0);
            let nraw = textureLoad(gbuffer_depth, fc, 0);
            if (nraw <= 0.0) {
                continue;
            }
            let nnr = textureLoad(gbuffer_normal_rough, fc, 0);
            if (length(nnr.xyz) < 1e-6) {
                continue;
            }
            let next = textureLoad(gbuffer_ext, fc, 0);
            let nr_eff = effective_roughness(nnr.w, next);
            let nlin = linear_depth_px(nraw);
            let dz = abs(nlin - lin) / max(lin, 0.25);
            let dn = pow(max(dot(n, normalize(nnr.xyz)), 0.0), 12.0);
            let dr = abs(nr_eff - eff_rough);
            let bw = select(1.0 - frac.x, frac.x, dx == 1) * select(1.0 - frac.y, frac.y, dy == 1);
            let w = bw * exp(-dz * 12.0 - dr * 10.0) * dn;
            conf_acc = conf_acc + tap.a * w;
            conf_wsum = conf_wsum + w;
            if (tap.a > 1e-4) {
                let cw = w * tap.a;
                rgb_acc = rgb_acc + tap.rgb * cw;
                rgb_wsum = rgb_wsum + cw;
            }
        }
    }
    if (conf_wsum > 1e-5) {
        let out_rgb = select(vec3<f32>(0.0), rgb_acc / rgb_wsum, rgb_wsum > 1e-5);
        return vec4<f32>(out_rgb, conf_acc / conf_wsum);
    }
    return textureLoad(ssr_resolved, clamp(coord / scale, vec2<i32>(0), trace_dims), 0);
}

// Acabamento determinístico 3×3 sobre o reflexo pré-filtrado pelo passe à-trous de `idle_rt`, guiado por plano geométrico.
fn idle_specular_filtered(coord: vec2<i32>, world: vec3<f32>, n: vec3<f32>, rough: f32) -> vec4<f32> {
    let dims = vec2<i32>(textureDimensions(idle_specular));
    if (dims.x < 2) {
        return vec4<f32>(0.0);
    }
    let cam_dist = length(frame.camera_pos.xyz - world);
    let plane_tol = (0.015 + 0.006 * cam_dist) * (1.0 + 1.8 * rough);
    var sum = vec3<f32>(0.0);
    var w_sum = 0.0;
    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            let q = coord + vec2<i32>(dx, dy);
            if (q.x < 0 || q.y < 0 || q.x >= dims.x || q.y >= dims.y) {
                continue;
            }
            let s = textureLoad(idle_specular, q, 0);
            if (s.a <= 0.0) {
                continue;
            }
            let nd = textureLoad(gbuffer_depth, q, 0);
            if (nd <= 0.0) {
                continue;
            }
            let nnr = textureLoad(gbuffer_normal_rough, q, 0);
            if (dot(nnr.xyz, nnr.xyz) < 1e-6) {
                continue;
            }
            let qw = world_from_depth(vec2<f32>(q) + vec2<f32>(0.5), nd);
            let plane = abs(dot(qw - world, n));
            let next_ext = textureLoad(gbuffer_ext, q, 0);
            let qr = effective_roughness(nnr.w, next_ext);
            let d2 = dx * dx + dy * dy;
            let w_k = select(select(2.0, 4.0, d2 == 0), 1.0, d2 == 2);
            let w_n = pow(max(dot(normalize(nnr.xyz), n), 0.0), mix(16.0, 8.0, clamp(rough, 0.0, 1.0)));
            let w_r = exp(-abs(qr - rough) * 14.0);
            let w = w_k * w_n * exp(-plane / plane_tol) * w_r;
            if (w <= 1e-4) {
                continue;
            }
            sum = sum + max(s.rgb, vec3<f32>(0.0)) * w;
            w_sum = w_sum + w;
        }
    }
    if (w_sum <= 1e-4) {
        return vec4<f32>(0.0);
    }
    // Alfa 2 = o pixel traçou a própria amostra (sem vizinho da mesma face): vale em qualquer rugosidade.
    return vec4<f32>(sum / w_sum, select(1.0, 2.0, textureLoad(idle_specular, coord, 0).a > 1.5));
}

@fragment
fn fs_ssr_composite(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let max_coord = vec2<i32>(frame.screen.xy) - vec2<i32>(1);
    let coord = vec2<i32>(clamp(pos.xy, vec2<f32>(0.0), vec2<f32>(max_coord)));
    let depth = textureLoad(gbuffer_depth, coord, 0);
    if (depth <= 0.0) {
        discard;
    }
    let nr = textureLoad(gbuffer_normal_rough, coord, 0);
    let roughness = nr.w;
    let ext = textureLoad(gbuffer_ext, coord, 0);
    let eff_rough = effective_roughness(roughness, ext);
    let idle_dims = vec2<i32>(textureDimensions(idle_specular));
    let has_traced = idle_dims.x >= 2 && all(coord < idle_dims) && textureLoad(idle_specular, coord, 0).a > 0.0;
    if ((eff_rough >= ssr.params.y && !has_traced) || length(nr.xyz) < 1e-6) {
        discard;
    }
    let normal = normalize(nr.xyz);
    let material = textureLoad(gbuffer_material, coord, 0);
    let metalness = material.r;
    let material_alpha_bits = u32(round(material.a * 255.0));
    let specular_value = select(GBUFFER_SPECULAR_UNORM, 0.0, (material_alpha_bits & 1u) != 0u);
    let coat_weight = clamp(ext.r, 0.0, 1.0);
    if (specular_value <= 0.0 && metalness <= 0.0 && coat_weight <= 0.0) {
        discard;
    }

    // 1. Espelho planar (quando o pixel cai no plano do espelho dominante detectado em CPU).
    var refl_rgb = vec3<f32>(0.0);
    var weight = 0.0;
    var is_planar = false;
    var world = vec3<f32>(0.0);
    var have_world = false;
    if (ssr.mirror_point.w > 0.5 && metalness >= PLANAR_MIRROR_MIN_METALNESS && roughness <= PLANAR_MIRROR_MAX_ROUGHNESS) {
        world = world_from_depth(pos.xy, depth);
        have_world = true;
        let dist_plane = abs(dot(world - ssr.mirror_point.xyz, ssr.mirror_normal.xyz));
        let norm_align = dot(normal, ssr.mirror_normal.xyz);
        if (dist_plane <= PLANAR_MATCH_DIST_M && norm_align >= ssr.mirror_normal.w) {
            let screen_uv = (vec2<f32>(coord) + vec2<f32>(0.5)) * frame.screen.zw;
            let planar = textureSampleLevel(planar_refl, ssr_sampler, screen_uv, 0.0);
            if (planar.a > 0.5) {
                refl_rgb = planar.rgb;
                weight = 1.0;
                is_planar = true;
            }
        }
    }

    // 2. Câmera parada: reflexo traçado na cena (oclusão e objetos fora da tela corretos).
    var traced = false;
    var own_trace = false;
    if (weight < 0.999 && has_traced) {
        world = world_from_depth(pos.xy, depth);
        have_world = true;
        let t = idle_specular_filtered(coord, world, normal, eff_rough);
        if (t.a > 0.5) {
            refl_rgb = t.rgb;
            weight = 1.0;
            traced = true;
            own_trace = t.a > 1.5;
        }
    }
    // 3. SSR hierárquico com upsample bilateral para os demais pixels brilhantes.
    if (weight < 0.999 && eff_rough < ssr.params.y) {
        let lin = linear_depth_px(depth);
        let ssr_sample = sample_ssr_bilateral(coord, lin, normal, eff_rough);
        let ssr_w = clamp(ssr_sample.a, 0.0, 1.0);
        if (ssr_w > weight) {
            refl_rgb = ssr_sample.rgb;
            weight = ssr_w;
        }
    }

    if (weight <= 1e-4) {
        discard;
    }

    let base_hdr = textureLoad(hdr_base, coord, 0).rgb;
    let albedo_sample = textureLoad(gbuffer_albedo, coord, 0);
    let albedo = albedo_sample.rgb;
    let material_ao = albedo_sample.a;
    let ao_tex = clamp(textureLoad(ao_texture, coord, 0).a, 0.0, 1.0);
    if (!have_world) {
        world = world_from_depth(pos.xy, depth);
    }
    let crevice = ssr_micro_crevice_ao(coord, world, normal);
    let ao = clamp(ao_tex * material_ao * crevice, 0.0, 1.0);
    let view = normalize(frame.camera_pos.xyz - world);
    let n_dot_v = max(dot(normal, view), 1e-4);
    let refl_dir = reflect(-view, normal);
    let f0 = f0_de(albedo, metalness, specular_value);
    let spec_occlusion = specular_occlusion(n_dot_v, ao, roughness) * mix(0.45, 1.0, crevice);
    let coat_roughness = ext.g * ext.g;
    let ibl_on = frame.lighting.z > 0.5;
    // Ficha W66: mesma visibilidade do céu do `screen.wgsl`; só os termos de céu a recebem.
    let sky_visibility = clamp(frame.lighting.y, 0.0, 1.0);
    let ddgi_spec_scale = select(1.0, (1.0 - roughness) * (1.0 - roughness), frame.lighting.x <= 0.0) * sky_visibility;

    var old_spec = vec3<f32>(0.0);
    var brdf_term = vec3<f32>(0.0);
    if (ibl_on) {
        let r = clamp(roughness, 0.0, 1.0);
        let mip = clamp(round(sqrt(r) * IBL_GGX_MIP_MAX), 0.0, IBL_GGX_MIP_MAX);
        let prefiltered = textureSampleLevel(ibl_prefiltered, ibl_sampler, dir_to_uv(refl_dir), mip).rgb;
        let ab = textureSampleLevel(ibl_brdf_lut, ibl_sampler, vec2<f32>(n_dot_v * n_dot_v, r), 0.0).rg;
        brdf_term = f0 * ab.x + vec3<f32>(ab.y);
        old_spec = prefiltered * brdf_term * spec_occlusion * ddgi_spec_scale;
    } else {
        brdf_term = env_brdf_karis(f0, roughness, n_dot_v);
        old_spec = sky_radiance_sem_sol(refl_dir) * brdf_term * spec_occlusion * ddgi_spec_scale;
    }

    var old_coat = vec3<f32>(0.0);
    var coat_brdf = vec3<f32>(0.0);
    if (coat_weight > 0.0) {
        let atten = clamp(1.0 - coat_weight * clearcoat_fresnel(n_dot_v), 0.0, 1.0);
        old_spec = old_spec * atten;
        brdf_term = brdf_term * atten;

        var coat_env = sky_radiance_sem_sol(refl_dir);
        coat_brdf = env_brdf_karis(vec3<f32>(CLEARCOAT_F0), coat_roughness, n_dot_v);
        if (ibl_on) {
            let coat_mip = clamp(round(sqrt(coat_roughness) * IBL_GGX_MIP_MAX), 0.0, IBL_GGX_MIP_MAX);
            coat_env = textureSampleLevel(ibl_prefiltered, ibl_sampler, dir_to_uv(refl_dir), coat_mip).rgb;
            let coat_ab = textureSampleLevel(ibl_brdf_lut, ibl_sampler, vec2<f32>(n_dot_v * n_dot_v, coat_roughness), 0.0).rg;
            coat_brdf = vec3<f32>(CLEARCOAT_F0 * coat_ab.x + coat_ab.y);
        }
        old_coat = coat_weight * coat_env * coat_brdf * spec_occlusion * sky_visibility;
    }

    let eff_rw = max(ssr_roughness_weight(eff_rough), 1e-4);
    let rough_clean = 1.0 - smoothstep(0.38, 0.58, roughness);
    var base_w = select(weight * rough_clean * clamp(ssr_roughness_weight(roughness) / eff_rw, 0.0, 1.0), weight, is_planar);
    var coat_w = select(weight * clamp(ssr_roughness_weight(coat_roughness) / eff_rw, 0.0, 1.0), weight, is_planar);
    if (traced) {
        base_w = select(1.0 - smoothstep(TRACED_FADE_START, TRACED_MAX_ROUGHNESS, roughness), 1.0, own_trace);
        coat_w = select(1.0 - smoothstep(TRACED_FADE_START, TRACED_MAX_ROUGHNESS, coat_roughness), 1.0, own_trace);
    }

    let spec_energy = mix(1.0, ddgi_spec_scale, smoothstep(0.25, 0.50, roughness));
    // O traço já contém a oclusão: nada de oclusão especular nem de desconto de energia por cima.
    let new_base = refl_rgb * brdf_term * select(spec_occlusion * spec_energy, 1.0, traced);
    let new_coat = coat_weight * refl_rgb * coat_brdf * select(spec_occlusion, 1.0, traced);
    let replaced = (new_base - old_spec) * base_w + (new_coat - old_coat) * coat_w;
    let out = min(max(base_hdr + replaced, vec3<f32>(0.0)), vec3<f32>(HDR_F16_MAX));
    return vec4<f32>(out, 1.0);
}
