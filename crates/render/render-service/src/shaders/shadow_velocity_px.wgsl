// F4.4/W22b: velocidade do GBuffer (UV) → velocidade em pixels para o denoise da sombra.
//
// O `gbuffer.velocity` é `ndc_atual − ndc_anterior` em UV (`render-raster/src/gbuffer.rs`), mas o
// `shadow_denoise.wgsl` reprojeta com `prev = pixel + 0,5 − velocity` em **pixels**. Este compute
// multiplica pela resolução e grava em `Rgba16Float` (formato de armazenamento aceito; `Rg16Float`
// não é).

struct VelocityParams {
    // x, y: largura, altura; z, w: 0.
    sizes: vec4<u32>,
};

@group(0) @binding(0) var<uniform> p: VelocityParams;

@group(1) @binding(0) var velocity_uv: texture_2d<f32>;
@group(1) @binding(1) var velocity_px: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn cs_velocity(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= p.sizes.x || id.y >= p.sizes.y) {
        return;
    }
    let coord = vec2<i32>(id.xy);
    let uv = textureLoad(velocity_uv, coord, 0).xy;
    let px = uv * vec2<f32>(f32(p.sizes.x), f32(p.sizes.y));
    textureStore(velocity_px, coord, vec4<f32>(px, 0.0, 1.0));
}
