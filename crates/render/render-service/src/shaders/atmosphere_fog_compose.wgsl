// W20a — aplica a névoa/perspectiva aérea ao HDR antes dos pós.
//
// `FogGpu` (W15b) grava `rgb` = radiância em-espalhada (cd/m² físico) e `a` = transmitância no
// buffer de saída. O HDR do raster está nas unidades de `LIGHT_TO_RASTER_SCALE`; a composição
// `cena · T + L·escala` é feita aqui, em cópia ping-pong (o HDR é lido por uma cópia e escrito de
// volta), com o resultado limitado ao teto do `Rgba16Float`.

struct ComposeFrame {
    // x = escala radiação→raster; y/z/w não usados.
    params: vec4<f32>,
};

@group(0) @binding(0) var<uniform> compose: ComposeFrame;
@group(1) @binding(0) var scene_hdr: texture_2d<f32>;
@group(1) @binding(1) var fog_result: texture_2d<f32>;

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
fn fs_fog_compose(in: VsOut) -> @location(0) vec4<f32> {
    let dims = textureDimensions(scene_hdr);
    let coord = clamp(vec2<i32>(in.position.xy), vec2<i32>(0), vec2<i32>(dims) - vec2<i32>(1));
    let scene = textureLoad(scene_hdr, coord, 0).rgb;
    let fog = textureLoad(fog_result, coord, 0);
    let color = scene * fog.a + fog.rgb * compose.params.x;
    return vec4<f32>(min(color, vec3<f32>(HDR_F16_MAX)), 1.0);
}
