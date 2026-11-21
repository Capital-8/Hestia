// GBuffer: cor (albedo linear), normal ([-1,1] → [0,1], rugosidade em w) e profundidade reverse-Z.
// O alvo de cor é `Rgba8UnormSrgb`: a saída linear deste fragmento é codificada em sRGB 8-bit
// pelo hardware e decodificada na leitura (`fs_direct`/`fs_ambient`) — DV-11/M1.
// A geometria já chega em espaço de mundo (baked no upload); só a view-projection é uniforme.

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
};

@group(0) @binding(0) var<uniform> frame: Frame;

struct VsIn {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) albedo: vec3<f32>,
    @location(4) roughness: f32,
};

struct VsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) albedo: vec3<f32>,
    @location(2) roughness: f32,
};

@vertex
fn vs_gbuffer(in: VsIn) -> VsOut {
    var out: VsOut;
    out.clip = frame.view_proj * vec4<f32>(in.position, 1.0);
    out.normal = in.normal;
    out.albedo = in.albedo;
    out.roughness = in.roughness;
    return out;
}

struct GBufferOut {
    @location(0) color: vec4<f32>,
    @location(1) normal: vec4<f32>,
};

@fragment
fn fs_gbuffer(in: VsOut) -> GBufferOut {
    var out: GBufferOut;
    out.color = vec4<f32>(in.albedo, 1.0);
    let n = normalize(in.normal);
    out.normal = vec4<f32>(n * 0.5 + 0.5, in.roughness);
    return out;
}
