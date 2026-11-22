// GBuffer v2 (F2.1): cinco saídas de cor + profundidade reverse-Z.
//   @location(0) albedo        Rgba8UnormSrgb  — saída linear; o hardware codifica sRGB (DV-11/M1)
//   @location(1) normalRough   Rgba16Float     — normal de mundo `xyz` (sem `*0,5+0,5`), rugosidade em `w`
//   @location(2) material      Rgba8Unorm      — metalness, specular, shading model (0), flags (0)
//   @location(3) geomNormal    Rg16Float       — normal facetada (`cross(dpdx, dpdy)`) octaédrica
//   @location(4) velocity      Rg16Float       — `(ndc_atual − ndc_anterior) * 0,5`, y invertido
// A geometria já chega em espaço de mundo (baked no upload); só as view-projections são uniformes.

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
    // (jitter atual xy, jitter anterior zw) em NDC; zero até o TAA (F4).
    jitter: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;

// Octaédrica: (0,0,1)→(0,0), (1,0,0)→(1,0), (0,1,0)→(0,1), (0,0,-1)→(1,1). Espelho de `octahedral.rs`.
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

fn oct_decode(e: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) {
        let folded = (vec2<f32>(1.0) - abs(n.yx)) * sign_not_zero(n.xy);
        n = vec3<f32>(folded, n.z);
    }
    return normalize(n);
}

struct VsIn {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) albedo: vec3<f32>,
    @location(4) roughness: f32,
    @location(5) metalness: f32,
    @location(6) specular: f32,
};

struct VsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) albedo: vec3<f32>,
    @location(2) roughness: f32,
    @location(3) metalness: f32,
    @location(4) specular: f32,
    @location(5) world: vec3<f32>,
    @location(6) cur_clip: vec4<f32>,
    @location(7) prev_clip: vec4<f32>,
};

@vertex
fn vs_gbuffer(in: VsIn) -> VsOut {
    var out: VsOut;
    let world = vec4<f32>(in.position, 1.0);
    out.clip = frame.view_proj * world;
    out.cur_clip = out.clip;
    out.prev_clip = frame.prev_view_proj * world;
    out.world = in.position;
    out.normal = in.normal;
    out.albedo = in.albedo;
    out.roughness = in.roughness;
    out.metalness = in.metalness;
    out.specular = in.specular;
    return out;
}

struct GBufferOut {
    @location(0) albedo: vec4<f32>,
    @location(1) normal_rough: vec4<f32>,
    @location(2) material: vec4<f32>,
    @location(3) geom_normal: vec2<f32>,
    @location(4) velocity: vec2<f32>,
};

@fragment
fn fs_gbuffer(in: VsOut) -> GBufferOut {
    var out: GBufferOut;
    out.albedo = vec4<f32>(in.albedo, 1.0);
    let n = normalize(in.normal);
    out.normal_rough = vec4<f32>(n, in.roughness);
    out.material = vec4<f32>(in.metalness, in.specular, 0.0, 0.0);

    // Normal facetada da posição de mundo, virada para a câmera (a orientação do `cross` depende
    // do sentido de `dpdy`, então o sinal é fixado pelo lado visível).
    var gn = normalize(cross(dpdx(in.world), dpdy(in.world)));
    if (dot(gn, frame.camera_pos.xyz - in.world) < 0.0) {
        gn = -gn;
    }
    out.geom_normal = oct_encode(gn);

    // Velocidade em UV: (ndc_atual − ndc_anterior) * 0,5, y invertido (UV cresce para baixo);
    // o jitter de cada frame é removido antes da diferença.
    let cur = in.cur_clip.xy / in.cur_clip.w - frame.jitter.xy;
    let prev = in.prev_clip.xy / in.prev_clip.w - frame.jitter.zw;
    let v = (cur - prev) * 0.5;
    out.velocity = vec2<f32>(v.x, -v.y);
    return out;
}
