// W20a — leva a irradiância difusa 1×1 do céu físico (lx) para a interface que o `screen.wgsl` já
// consome (`Rgba32Float` 1×1, unidades do raster). O `SkyGpu` grava a irradiância física em
// `Rgba32Float`; esta conversão é a mesma escala da composição do céu dividida por π (o raster
// representa radiação lambertiana: `E/π`).

struct ScaleFrame {
    // x = E→raster; y/z/w não usados.
    params: vec4<f32>,
};

@group(0) @binding(0) var<uniform> scale: ScaleFrame;
@group(1) @binding(0) var irradiance_in: texture_2d<f32>;
@group(1) @binding(1) var irradiance_out: texture_storage_2d<rgba32float, write>;

@compute @workgroup_size(1)
fn cs_scale_irradiance() {
    let value = textureLoad(irradiance_in, vec2<i32>(0, 0), 0);
    textureStore(irradiance_out, vec2<i32>(0, 0), vec4<f32>(value.rgb * scale.params.x, 1.0));
}
