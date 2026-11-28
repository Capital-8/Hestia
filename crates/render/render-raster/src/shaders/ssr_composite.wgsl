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

const DIELECTRIC_F0_SCALE: f32 = 0.08;
const GBUFFER_SPECULAR_UNORM: f32 = 0.5019608;
const KARIS_C0: vec4<f32> = vec4<f32>(-1.0, -0.0275, -0.572, 0.022);
const KARIS_C1: vec4<f32> = vec4<f32>(1.0, 0.0425, 1.04, -0.04);
const KARIS_EXP: f32 = 9.28;
const KARIS_AB: vec2<f32> = vec2<f32>(-1.04, 1.04);
const IBL_GGX_MIP_MAX: f32 = 5.0;
const HDR_F16_MAX: f32 = 65504.0;
const PLANAR_MIRROR_MAX_ROUGHNESS: f32 = 0.08;
const PLANAR_MIRROR_MIN_METALNESS: f32 = 0.85;
const PLANAR_MATCH_DIST_M: f32 = 0.05;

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

fn sample_ssr_bilateral(coord: vec2<i32>, lin: f32, n: vec3<f32>, roughness: f32) -> vec4<f32> {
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

    var acc = vec4<f32>(0.0);
    var wsum = 0.0;
    for (var dy = 0; dy <= 1; dy = dy + 1) {
        for (var dx = 0; dx <= 1; dx = dx + 1) {
            let tq = clamp(base + vec2<i32>(dx, dy), vec2<i32>(0), trace_dims);
            let fc = clamp(tq * scale, vec2<i32>(0), full_dims);
            let tap = textureLoad(ssr_resolved, tq, 0);
            let nraw = textureLoad(gbuffer_depth, fc, 0);
            if (nraw <= 0.0) {
                continue;
            }
            let nnr = textureLoad(gbuffer_normal_rough, fc, 0);
            if (length(nnr.xyz) < 1e-6) {
                continue;
            }
            let nlin = linear_depth_px(nraw);
            let dz = abs(nlin - lin) / max(lin, 0.25);
            let dn = pow(max(dot(n, normalize(nnr.xyz)), 0.0), 8.0);
            let dr = abs(nnr.w - roughness);
            let bw = select(1.0 - frac.x, frac.x, dx == 1) * select(1.0 - frac.y, frac.y, dy == 1);
            let w = bw * exp(-dz * 10.0 - dr * 8.0) * dn;
            acc = acc + tap * w;
            wsum = wsum + w;
        }
    }
    if (wsum > 1e-5) {
        return acc / wsum;
    }
    return textureLoad(ssr_resolved, clamp(coord / scale, vec2<i32>(0), trace_dims), 0);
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
    if (roughness >= ssr.params.y || length(nr.xyz) < 1e-6) {
        discard;
    }
    let normal = normalize(nr.xyz);
    let material = textureLoad(gbuffer_material, coord, 0);
    let metalness = material.r;
    let material_alpha_bits = u32(round(material.a * 255.0));
    let specular_value = select(GBUFFER_SPECULAR_UNORM, 0.0, (material_alpha_bits & 1u) != 0u);
    if (specular_value <= 0.0 && metalness <= 0.0) {
        discard;
    }

    // 1. Espelho planar (quando o pixel cai no plano do espelho dominante detectado em CPU).
    var refl_rgb = vec3<f32>(0.0);
    var weight = 0.0;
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
            }
        }
    }

    // 2. SSR hierárquico com upsample bilateral para os demais pixels brilhantes.
    if (weight < 0.999) {
        let lin = linear_depth_px(depth);
        let ssr_sample = sample_ssr_bilateral(coord, lin, normal, roughness);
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
    let ao = clamp(ao_tex * material_ao, 0.0, 1.0);
    if (!have_world) {
        world = world_from_depth(pos.xy, depth);
    }
    let view = normalize(frame.camera_pos.xyz - world);
    let n_dot_v = max(dot(normal, view), 1e-4);
    let refl_dir = reflect(-view, normal);
    let f0 = f0_de(albedo, metalness, specular_value);
    let spec_occlusion = specular_occlusion(n_dot_v, ao, roughness);
    let ext = textureLoad(gbuffer_ext, coord, 0);
    let coat_weight = clamp(ext.r, 0.0, 1.0);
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
    if (coat_weight > 0.0) {
        let c_x = 1.0 - n_dot_v;
        let coat_fres = 0.04 + 0.96 * c_x * c_x * c_x * c_x * c_x;
        let atten = clamp(1.0 - coat_weight * coat_fres, 0.0, 1.0);
        old_spec = old_spec * atten;
        brdf_term = brdf_term * atten;
    }

    let new_spec = refl_rgb * brdf_term * spec_occlusion;
    let out = min(max(base_hdr - old_spec * weight, vec3<f32>(0.0)) + new_spec * weight, vec3<f32>(HDR_F16_MAX));
    return vec4<f32>(out, 1.0);
}
