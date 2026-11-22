// Passeios de tela cheia na ordem canônica: sky-atmosphere → direct-lighting-materials →
// ambient-ibl-ssao. O `ambient` também compõe o fundo do céu onde a profundidade é far (0,0 no
// reverse-Z), e a soma direta+ambiente é aditiva na mesma alocação HDR (aliasing declarado).
//
// Reduções da F1 (ver DESVIOS.md): céu é gradiente analítico + disco solar, sem LUT; a luz é um
// directional Lambert; o ambiente é uma constante hemisférica (sem IBL/SSAO).
// `gbuffer_albedo` é um alvo `Rgba8UnormSrgb`: `textureLoad` devolve o albedo já decodificado para
// linear (M1/DV-11), então o produto de luz acontece em linear sem `pow(2.2)` extra.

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

@group(0) @binding(0) var<uniform> frame: Frame;
@group(1) @binding(0) var gbuffer_albedo: texture_2d<f32>;
@group(1) @binding(1) var gbuffer_normal_rough: texture_2d<f32>;
@group(1) @binding(2) var gbuffer_depth: texture_depth_2d;
@group(1) @binding(3) var sky_color: texture_2d<f32>;
@group(1) @binding(4) var sky_irradiance: texture_2d<f32>;
// Ainda sem uso (PBR é a F2.3): r metalness, g specular, b shading model, a flags.
@group(1) @binding(5) var gbuffer_material: texture_2d<f32>;

struct VsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_screen(@builtin(vertex_index) index: u32) -> VsOut {
    // Triângulo que cobre a tela: (-1,-1), (3,-1), (-1,3).
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

fn screen_coord(pixel: vec2<f32>) -> vec2<i32> {
    return vec2<i32>(clamp(pixel, vec2<f32>(0.0), frame.screen.xy - vec2<f32>(1.0)));
}

fn sky_direction(pixel: vec2<f32>) -> vec3<f32> {
    let uv = pixel * frame.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let far_clip = vec4<f32>(ndc, 0.0, 1.0);
    let world = frame.inv_view_proj * far_clip;
    return normalize(world.xyz / world.w - frame.camera_pos.xyz);
}

fn sky_radiance(dir: vec3<f32>) -> vec3<f32> {
    let t = clamp(dir.z * 0.5 + 0.5, 0.0, 1.0);
    var color = mix(frame.sky_horizon.rgb, frame.sky_zenith.rgb, pow(t, 0.65));
    let sun_cos = max(dot(dir, normalize(frame.sun_dir.xyz)), 0.0);
    // Disco + halo: números do modelo reduzido da F1, não uma LUT de atmosfera.
    let disk = smoothstep(0.9995, 0.99985, sun_cos);
    let halo = pow(sun_cos, 350.0) * 0.6;
    color += frame.sun_color.rgb * (disk * 18.0 + halo);
    return color;
}

@fragment
fn fs_sky(in: VsOut) -> @location(0) vec4<f32> {
    let dir = sky_direction(in.position.xy);
    return vec4<f32>(sky_radiance(dir), 1.0);
}

fn linear_depth(depth: f32) -> f32 {
    // z_view = a / (d − b); distância positiva é −z_view (SPEC-CAMERA §4.3).
    let denominator = depth - frame.depth_ab.y;
    if (abs(denominator) < 1e-8) {
        return 1e30;
    }
    return -frame.depth_ab.x / denominator;
}

@fragment
fn fs_direct(in: VsOut) -> @location(0) vec4<f32> {
    let coord = screen_coord(in.position.xy);
    let depth = textureLoad(gbuffer_depth, coord, 0);
    if (depth <= 0.0) {
        return vec4<f32>(0.0, 0.0, 0.0, 1.0);
    }
    let normal = normalize(textureLoad(gbuffer_normal_rough, coord, 0).xyz);
    let albedo = textureLoad(gbuffer_albedo, coord, 0).rgb;
    let sun = normalize(frame.sun_dir.xyz);
    let n_dot_l = max(dot(normal, sun), 0.0);
    // Lambert sem BRDF final (F2); a irradiância do céu entra só como preenchimento declarado.
    let sky_fill = textureLoad(sky_irradiance, vec2<i32>(0, 0), 0).rgb * 0.08;
    let direct = albedo * (frame.sun_color.rgb * n_dot_l + sky_fill);
    // Atenuação atmosférica mínima por distância, para o horizonte não ficar chapado.
    let distance = linear_depth(depth);
    let haze = 1.0 - exp(-distance * 0.0025);
    let color = mix(direct, frame.sky_horizon.rgb, clamp(haze, 0.0, 0.85) * 0.5);
    return vec4<f32>(color, 1.0);
}

@fragment
fn fs_ambient(in: VsOut) -> @location(0) vec4<f32> {
    let coord = screen_coord(in.position.xy);
    let depth = textureLoad(gbuffer_depth, coord, 0);
    if (depth <= 0.0) {
        // Fundo: a radiação do céu pintada pelo nó sky-atmosphere.
        return vec4<f32>(textureLoad(sky_color, coord, 0).rgb, 1.0);
    }
    let normal = normalize(textureLoad(gbuffer_normal_rough, coord, 0).xyz);
    let albedo = textureLoad(gbuffer_albedo, coord, 0).rgb;
    let irradiance = textureLoad(sky_irradiance, vec2<i32>(0, 0), 0).rgb;
    let hemi = 0.5 + 0.5 * clamp(normal.z, -1.0, 1.0);
    let ambient = irradiance * (frame.lighting.x * (0.5 + 0.5 * hemi));
    return vec4<f32>(albedo * ambient, 1.0);
}
