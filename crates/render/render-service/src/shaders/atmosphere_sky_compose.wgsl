// W20a — compõe o céu físico (cd/m²) com as nuvens e converte para as unidades do raster.
//
// O `SkyGpu` escreve a radiação física em `Rgba32Float` (o disco solar passa de 65 504 cd/m², o
// que estouraria o `Rgba16Float`). Aqui a radiação é multiplicada pela escala do raster uma única
// vez (`LIGHT_TO_RASTER_SCALE`, a mesma das luzes artificiais), as nuvens entram como
// `L = céu · transmitância + radiância` (`SPEC-ATMOSFERA-V2 §2.4`) e a saída é limitada ao teto do
// `Rgba16Float`. Sem nuvens (`params.y = 0`) as texturas delas não são lidas e a composição é só
// a conversão de escala.

struct ComposeFrame {
    // x = escala radiação→raster; y = nuvens (0/1); z = noite (0 de dia, 1 com o sol bem abaixo do horizonte); w livre.
    params: vec4<f32>,
};

@group(0) @binding(0) var<uniform> compose: ComposeFrame;
@group(1) @binding(0) var sky_raw: texture_2d<f32>;
@group(1) @binding(1) var cloud_radiance: texture_2d<f32>;
@group(1) @binding(2) var cloud_transmittance: texture_2d<f32>;

// spec: SPEC-COLOR-MANAGEMENT §7.2 — teto do alvo `Rgba16Float` (`HDR_F16_MAX`).
const HDR_F16_MAX: f32 = 65504.0;

struct VsOut {
    @builtin(position) position: vec4<f32>,
};

@vertex
fn vs_fullscreen(@builtin(vertex_index) index: u32) -> VsOut {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: VsOut;
    out.position = vec4<f32>(positions[index], 0.0, 1.0);
    return out;
}

@fragment
fn fs_sky_compose(in: VsOut) -> @location(0) vec4<f32> {
    let dims = textureDimensions(sky_raw);
    let coord = clamp(vec2<i32>(in.position.xy), vec2<i32>(0), vec2<i32>(dims) - vec2<i32>(1));
    var color = textureLoad(sky_raw, coord, 0).rgb * compose.params.x;
    if (compose.params.y > 0.5) {
        let transmittance = textureLoad(cloud_transmittance, coord, 0).r;
        let radiance = textureLoad(cloud_radiance, coord, 0).rgb * compose.params.x;
        color = color * transmittance + radiance;
    }
    // Céu noturno: piso azul escuro (o céu físico sem lua é preto).
    color = max(color, vec3<f32>(0.002, 0.004, 0.010) * compose.params.z);
    return vec4<f32>(min(color, vec3<f32>(HDR_F16_MAX)), 1.0);
}
