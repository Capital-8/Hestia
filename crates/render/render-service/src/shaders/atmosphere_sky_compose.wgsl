// W20a/W25a — compõe o céu físico (cd/m²) com as nuvens cacheadas por direção e converte para as
// unidades do raster.
//
// O `SkyGpu` escreve a radiação física em `Rgba32Float` (o disco solar passa de 65 504 cd/m², o
// que estouraria o `Rgba16Float`). Aqui a radiação é multiplicada pela escala do raster uma única
// vez (`LIGHT_TO_RASTER_SCALE`, a mesma das luzes artificiais), as nuvens entram como
// `L = céu · transmitância + radiância` (`SPEC-ATMOSFERA-V2 §2.4`) e a saída é limitada ao teto do
// `Rgba16Float`. Sem nuvens (`params.y = 0`) as texturas delas não são lidas e a composição é só
// a conversão de escala.
//
// W25a: as nuvens são um mapa equiretangular do hemisfério superior (1536×384). A direção do pixel
// vem da inversa da view-projection com `z = 0,5` (um plano intermediário; o `z = 0` do reverse-Z
// anula o `w` e destrói a direção em f32). A amostra é bilinear com contorno periódico no azimute
// (0/2π), a mesma conta de `clouds_cache::sample_bilinear`.

struct ComposeFrame {
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    // x = escala radiação→raster; y = nuvens (0/1); z = noite (0 de dia, 1 com o sol bem abaixo do horizonte); w = fator de luz das nuvens durante deslizamento.
    params: vec4<f32>,
    // W28-N4: x/y = deslocamento desde o cache exibido (m); z = altura média da laje (m); w livre.
    cloud_shift: vec4<f32>,
};

@group(0) @binding(0) var<uniform> compose: ComposeFrame;
@group(1) @binding(0) var sky_raw: texture_2d<f32>;
@group(1) @binding(1) var cloud_radiance: texture_2d<f32>;
@group(1) @binding(2) var cloud_transmittance: texture_2d<f32>;

// spec: SPEC-COLOR-MANAGEMENT §7.2 — teto do alvo `Rgba16Float` (`HDR_F16_MAX`).
const HDR_F16_MAX: f32 = 65504.0;
const TAU: f32 = 6.2831855;
const HALF_PI: f32 = 1.5707964;
// spec: SPEC-ATMOSFERA-V2 §4.1 — tan 80°: limite da reprojeção no zênite (espelho de
// `clouds_cache::CLOUD_REPROJECT_MAX_TAN`).
const CLOUD_REPROJECT_MAX_TAN: f32 = 5.6712815;
// spec: SPEC-ATMOSFERA-V2 §4.3 + W31 — alcance máximo da reprojeção planar perto do horizonte (30 km).
const CLOUD_REPROJECT_MAX_DIST_M: f32 = 30000.0;
// fonte: calibração visual W31 (2026-11-25) — correção espectral do zênite Bruneton 3-bandas
// para azul cobalto profundo em elevação alta, mantendo o horizonte e o pôr do sol intactos.
const SKY_ZENITH_MIN_Z: f32 = 0.08;
const SKY_ZENITH_MAX_Z: f32 = 0.65;
const SKY_ZENITH_TINT_R: f32 = 0.73;
const SKY_ZENITH_TINT_G: f32 = 0.66;
const SKY_ZENITH_TINT_B: f32 = 0.81;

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

// Direção do raio do pixel reconstruída com um plano intermediário (`z = 0,5`), não com o far clip.
fn sky_ray(pixel: vec2<f32>, dims: vec2<u32>) -> vec3<f32> {
    let uv = pixel / vec2<f32>(dims);
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let world = compose.inv_view_proj * vec4<f32>(ndc, 0.5, 1.0);
    return normalize(world.xyz / world.w - compose.camera_pos.xyz);
}

// Direção → (u, v) equiretangular do hemisfério: `u` dá a volta no azimute e `v = sqrt(clamp(dir.z, 0, 1))`
// concentra texels perto do horizonte (espelho de `clouds_cache::direction_to_uv`).
fn sky_uv(dir: vec3<f32>) -> vec2<f32> {
    var u = atan2(dir.y, dir.x) / TAU + 0.5;
    if (u >= 1.0) {
        u -= 1.0;
    }
    if (u < 0.0) {
        u += 1.0;
    }
    return vec2<f32>(u, sqrt(clamp(dir.z, 0.0, 1.0)));
}

// W28-N4 + reprojeção planar 3D W31: projeta o raio no plano `z = layer_m`, soma `shift_m`
// atenuado no horizonte e reconverte em `(u, v)`. Espelho de `clouds_cache::reproject_uv`.
fn cloud_uv(dir: vec3<f32>, shift_m: vec2<f32>, layer_m: f32) -> vec2<f32> {
    let uv = sky_uv(dir);
    if (dir.z <= 0.0 || dot(shift_m, shift_m) <= 1e-8) {
        return uv;
    }
    let z_clamped = clamp(dir.z, 0.0, 1.0);
    let horizon_w = smoothstep(0.0, 0.08, z_clamped);
    let eff_shift = shift_m * horizon_w;
    if (dot(eff_shift, eff_shift) <= 1e-10) {
        return uv;
    }
    let h_len = length(dir.xy);
    let layer = max(layer_m, 1.0);
    let r_slab = layer * h_len / max(z_clamped, 0.02);
    let dist_xy = min(r_slab, CLOUD_REPROJECT_MAX_DIST_M);
    let z_coord = select(layer, dist_xy * z_clamped / max(h_len, 1e-4), r_slab > CLOUD_REPROJECT_MAX_DIST_M);
    let xy_dir = select(vec2<f32>(0.0), dir.xy / max(h_len, 1e-5), h_len > 1e-5);
    let p_xy = xy_dir * dist_xy + eff_shift;
    return sky_uv(normalize(vec3<f32>(p_xy.x, p_xy.y, z_coord)));
}

// Texel com contorno periódico em `x` e borda fixa em `y` (mapa `Rgba32Float`, sem sampler).
fn cloud_texel(tex: texture_2d<f32>, x: i32, y: i32) -> vec4<f32> {
    let dims = vec2<i32>(textureDimensions(tex));
    let wrapped = ((x % dims.x) + dims.x) % dims.x;
    return textureLoad(tex, vec2<i32>(wrapped, clamp(y, 0, dims.y - 1)), 0);
}

// Bilinear com contorno periódico no azimute: sem costura em 0/2π. Espelho de
// `clouds_cache::sample_bilinear`.
fn sample_cloud(tex: texture_2d<f32>, uv: vec2<f32>) -> vec4<f32> {
    let dims = vec2<f32>(textureDimensions(tex));
    let x = uv.x * dims.x - 0.5;
    let y = clamp(uv.y, 0.0, 1.0) * dims.y - 0.5;
    let base = vec2<i32>(floor(vec2<f32>(x, y)));
    let frac = vec2<f32>(x, y) - floor(vec2<f32>(x, y));
    let t00 = cloud_texel(tex, base.x, base.y);
    let t10 = cloud_texel(tex, base.x + 1, base.y);
    let t01 = cloud_texel(tex, base.x, base.y + 1);
    let t11 = cloud_texel(tex, base.x + 1, base.y + 1);
    return mix(mix(t00, t10, frac.x), mix(t01, t11, frac.x), frac.y);
}

@fragment
fn fs_sky_compose(in: VsOut) -> @location(0) vec4<f32> {
    let dims = textureDimensions(sky_raw);
    let coord = clamp(vec2<i32>(in.position.xy), vec2<i32>(0), vec2<i32>(dims) - vec2<i32>(1));
    var color = textureLoad(sky_raw, coord, 0).rgb * compose.params.x;
    let dir = sky_ray(in.position.xy, dims);
    let zenith_t = smoothstep(SKY_ZENITH_MIN_Z, SKY_ZENITH_MAX_Z, max(dir.z, 0.0)) * (1.0 - compose.params.z);
    let sky_tint = mix(vec3<f32>(1.0), vec3<f32>(SKY_ZENITH_TINT_R, SKY_ZENITH_TINT_G, SKY_ZENITH_TINT_B), zenith_t);
    color *= sky_tint;
    if (compose.params.y > 0.5) {
        let uv = cloud_uv(dir, compose.cloud_shift.xy, compose.cloud_shift.z);
        let transmittance = sample_cloud(cloud_transmittance, uv).r;
        let radiance = sample_cloud(cloud_radiance, uv).rgb * compose.params.x * compose.params.w;
        color = color * transmittance + radiance;
    }
    // Céu noturno: piso azul escuro (o céu físico sem lua é preto).
    color = max(color, vec3<f32>(0.002, 0.004, 0.010) * compose.params.z);
    return vec4<f32>(min(color, vec3<f32>(HDR_F16_MAX)), 1.0);
}
