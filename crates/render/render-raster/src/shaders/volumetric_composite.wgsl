// W58 — composição dos raios de sol volumétricos sobre o HDR (blend: dst·srcAlpha + src).
// Composição: HDR = HDR · transmitância + inscattering (upsample bilinear da meia resolução).
@group(0) @binding(0) var vol_tex: texture_2d<f32>;
@group(0) @binding(1) var vol_sampler: sampler;

struct VolVsOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_vol_composite(@builtin(vertex_index) index: u32) -> VolVsOut {
    var positions = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
    let p = positions[index];
    var out: VolVsOut;
    out.position = vec4<f32>(p, 0.0, 1.0);
    out.uv = vec2<f32>(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    return out;
}

@fragment
fn fs_vol_composite(in: VolVsOut) -> @location(0) vec4<f32> {
    return textureSample(vol_tex, vol_sampler, in.uv);
}
