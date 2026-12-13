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
// W25a/W31: as nuvens são um mapa octaédrico do hemisfério superior (1024×1024). A direção do
// pixel vem da inversa da view-projection com `z = 0,5` (um plano intermediário; o `z = 0` do
// reverse-Z anula o `w` e destrói a direção em f32). A amostra é bilinear com borda fixa (sem
// singularidade no zênite e com horizonte na borda, `horizon_fade = 0`).

struct ComposeFrame {
    inv_view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    // x = escala radiação→raster; y = nuvens (0/1); z = noite (0 de dia, 1 com o sol bem abaixo do horizonte); w = fator de luz das nuvens durante deslizamento.
    params: vec4<f32>,
    // W28-N4 + W31: x/y = deslocamento direto (m) ou vetor de ciclo do fluxo infinito (m); z = altura média da laje (m); w = 0 direto, ≥1 fase do fluxo infinito (1 + fract(phase)).
    cloud_shift: vec4<f32>,
    // W31 item 4: x = ganho de cúmulos, y = viés de cobertura, z = ganho de cirros, w = modo ativo (>0,5).
    cloud_live: vec4<f32>,
    // W41: x = fração do fade de abertura das nuvens (0 = céu limpo, 1 = nuvens plenas).
    // W49: y > 0,5 = nuvens vivas — as texturas são o alvo de tela (¼) e são lidas pela posição do pixel. zw livres.
    cloud_fade: vec4<f32>,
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
// Horizonte/nuvens mantidos sem tingimento cobalto artificial ao usar o modelo físico Nishita.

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

// Direção → (u, v) octaédrico do hemisfério superior (espelho de `clouds_cache::direction_to_uv`, W31).
// Sem polo nem padrão circular no zênite: `[0, 0, 1] → (0,5, 0,5)`, com amostragem isotrópica em cima.
fn sky_uv(dir: vec3<f32>) -> vec2<f32> {
    let n = normalize(dir);
    let z = max(n.z, 0.0);
    let sum = max(abs(n.x) + abs(n.y) + z, 1e-6);
    let ox = n.x / sum;
    let oy = n.y / sum;
    return vec2<f32>(
        clamp(0.5 * (ox + oy) + 0.5, 0.0, 1.0),
        clamp(0.5 * (ox - oy) + 0.5, 0.0, 1.0),
    );
}

// W28-N4 + reprojeção planar 3D W31: projeta o raio no plano `z = layer_m`, soma `shift_m`
// atenuado no horizonte e reconverte em `(u, v)` octaédrico. Espelho de `clouds_cache::reproject_uv`.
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

// Texel do mapa octaédrico (borda fixa nas 4 arestas, todas em `dir.z = 0`).
fn cloud_texel(tex: texture_2d<f32>, x: i32, y: i32) -> vec4<f32> {
    let dims = vec2<i32>(textureDimensions(tex));
    return textureLoad(tex, clamp(vec2<i32>(x, y), vec2<i32>(0), dims - vec2<i32>(1)), 0);
}

// Bilinear no mapa octaédrico. Espelho de `clouds_cache::sample_bilinear`.
fn sample_cloud(tex: texture_2d<f32>, uv: vec2<f32>) -> vec4<f32> {
    let dims = vec2<f32>(textureDimensions(tex));
    let x = clamp(uv.x, 0.0, 1.0) * dims.x - 0.5;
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
    if (compose.params.y > 0.5) {
        let fade = clamp(compose.cloud_fade.x, 0.0, 1.0);
        var rad_tex: vec4<f32>;
        var tr_tex: vec4<f32>;
        if (compose.cloud_fade.y > 0.5) {
            // W49: alvo de tela das nuvens vivas, upsample bilinear pela posição do pixel.
            let screen_uv = in.position.xy / vec2<f32>(dims);
            rad_tex = sample_cloud(cloud_radiance, screen_uv);
            tr_tex = sample_cloud(cloud_transmittance, screen_uv);
        } else if (compose.cloud_shift.w > 0.5) {
            let phase0 = fract(compose.cloud_shift.w - 1.0);
            let phase1 = fract(phase0 + 0.5);
            let s0 = (phase0 - 0.5) * compose.cloud_shift.xy;
            let s1 = (phase1 - 0.5) * compose.cloud_shift.xy;
            let w0 = 0.5 - 0.5 * cos(TAU * phase0);
            let w1 = 1.0 - w0;
            let uv0 = cloud_uv(dir, s0, compose.cloud_shift.z);
            let uv1 = cloud_uv(dir, s1, compose.cloud_shift.z);
            rad_tex = sample_cloud(cloud_radiance, uv0) * w0 + sample_cloud(cloud_radiance, uv1) * w1;
            tr_tex = sample_cloud(cloud_transmittance, uv0) * w0 + sample_cloud(cloud_transmittance, uv1) * w1;
        } else {
            let uv = cloud_uv(dir, compose.cloud_shift.xy, compose.cloud_shift.z);
            rad_tex = sample_cloud(cloud_radiance, uv);
            tr_tex = sample_cloud(cloud_transmittance, uv);
        }
        let max_c = max(color.r, max(color.g, color.b));
        let scale_bg = min(1.0, 1.4 / max(max_c, 1.0e-5));
        let sky_bg = color * scale_bg;
        let sun_excess = max(color - sky_bg, vec3<f32>(0.0));
        if (compose.cloud_live.w > 0.5) {
            let c_tau_b = tr_tex.g;
            let ci_tau_b = tr_tex.b;
            let base_cov = tr_tex.a;
            let ref_lum = rad_tex.a;
            let cumulus_gain = compose.cloud_live.x;
            let cov_shift = compose.cloud_live.y;
            let cirrus_gain = compose.cloud_live.z;
            let cov_factor = smoothstep(-0.35, 0.35, base_cov + cov_shift - 0.15);
            let eff_scale = mix(cumulus_gain, cumulus_gain * cov_factor, clamp(abs(cov_shift) * 1.4, 0.0, 1.0));
            let new_c_tau = max(0.0, c_tau_b * eff_scale);
            let new_ci_tau = max(0.0, ci_tau_b * cirrus_gain);
            let tr_live = exp(-(new_c_tau + new_ci_tau));
            // Usa opacidade bruta pré-aérea (não tr_tex.r diluído) para evitar faíscas nas bases distantes na prévia.
            let old_raw_op = max(1.0 - exp(-(c_tau_b + ci_tau_b)), 1.0e-4);
            let new_opacity = clamp(1.0 - tr_live, 0.0, 1.0);
            let rad_scale = clamp(new_opacity / old_raw_op, 0.0, 2.0);
            var rad_live = select(vec3<f32>(0.0), rad_tex.rgb * rad_scale, (c_tau_b + ci_tau_b) > 1.0e-4);
            let latent = clamp((base_cov + cov_shift - 0.28) / 0.72, 0.0, 1.0);
            let expand_w = max(0.0, latent - clamp(c_tau_b * 1.8, 0.0, 1.0)) * clamp(cov_shift * 2.0, 0.0, 1.0);
            let tr_expand = exp(-expand_w * 0.9 * max(cumulus_gain, 0.35));
            let expand_opacity = 1.0 - tr_expand;
            rad_live += vec3<f32>(ref_lum) * expand_opacity * 0.92;
            let final_tr = min(tr_live, tr_expand);
            // Atenuação Beer-Lambert real do disco e brilho solares pela espessura óptica da nuvem (sem vazar por trás de nuvens grossas).
            let sun_tr = exp(-(new_c_tau + new_ci_tau) * 1.45);
            color = mix(color, sky_bg * final_tr + sun_excess * sun_tr + rad_live * compose.params.x * compose.params.w, fade);
        } else {
            let transmittance = tr_tex.r;
            let radiance = rad_tex.rgb * compose.params.x * compose.params.w;
            let tau_sun_ray = max(tr_tex.g, 0.0) + max(tr_tex.b, 0.0);
            let sun_tr = exp(-tau_sun_ray * 1.45);
            color = mix(color, sky_bg * transmittance + sun_excess * sun_tr + radiance, fade);
        }
    }
    // Céu noturno: sem o céu astronômico físico usa piso azul escuro; com astronomia física, preserva preto real sem lua.
    if (compose.cloud_fade.z < 0.5) {
        color = max(color, vec3<f32>(0.002, 0.004, 0.010) * compose.params.z);
    }
    let safe_color = vec3<f32>(
        select(0.0, color.x, color.x >= 0.0 && color.x <= 1.0e30),
        select(0.0, color.y, color.y >= 0.0 && color.y <= 1.0e30),
        select(0.0, color.z, color.z >= 0.0 && color.z <= 1.0e30),
    );
    return vec4<f32>(min(safe_color, vec3<f32>(HDR_F16_MAX)), 1.0);
}
