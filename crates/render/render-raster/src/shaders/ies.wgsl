// Perfil IES nas luzes (W22a, `ies_lights.rs` e `ies_cpu.rs`).
//
// O módulo não declara bindings: quem liga no frame graph declara, no grupo que escolher, a textura
// `texture_2d_array<f32>` (`R16Float`, 128 × 64, uma camada por perfil) e chama
//
//   let ies = ies_profile_factor(ies_texture, sample.l, light.dir_cone.xyz, light.info.w);
//   let incident = sample.radiance * ies;   // `info.w == 0` ⇒ fator 1.0 (sem perfil, igual a hoje)
//
// `l` é a direção unitária superfície → luz; `axis` é o eixo de emissão da luz (o eixo do cone no
// spot, `dir` na luz de área, o `(0,0,-1)` da pontual). O fator é a candela **normalizada pelo pico**
// (0…1, ver `render_core::ies`), então o perfil multiplica a incidência sem mudar a fotometria
// absoluta, que continua na `intensity` da luz (§8.7).
//
// Convenção da textura (a mesma de `ies_lights::ies_grid`): linha 0 = θ = 0 (eixo de emissão), última
// linha = θ = 180; colunas = azimute 0…360 periódico. A interpolação é bilinear com grampo vertical e
// volta no azimute, na forma `a + (b − a)·t` — que devolve `a` exato quando as pontas são iguais
// (perfil isotrópico ⇒ 1.0, cena sem perfil bit a bit a de hoje).

// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.7 — textura 128 × 64 (azimute × polar); espelho de `params.rs`.
const IES_TEXTURE_WIDTH: u32 = 128u;
const IES_TEXTURE_HEIGHT: u32 = 64u;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §3.1 — o LM-63 dá θ em 0…180° e o azimute em 0…360°.
const IES_POLAR_RANGE_DEG: f32 = 180.0;
const IES_AZIMUTH_RANGE_DEG: f32 = 360.0;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §3.2 — ângulos do LM-63 em graus; a direção entra em radianos.
const IES_RAD_TO_DEG: f32 = 57.29577951308232;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.2 — base ortonormal determinística; limiar do eixo (espelho de
// `AREA_LIGHT_AXIS_Z_EPS`, o mesmo de `area_lights.wgsl`).
const IES_AXIS_Z_EPS: f32 = 0.999;
// Abaixo disto a direção/o eixo é degenerado e o perfil não se aplica (fator 1.0).
const IES_DIR_EPS: f32 = 1.0e-6;

struct IesBasis {
    right: vec3<f32>,
    up: vec3<f32>,
}

// A mesma base de `area_light_basis`: referência +z trocada por +y perto do eixo.
fn ies_basis(axis: vec3<f32>) -> IesBasis {
    var reference = vec3<f32>(0.0, 0.0, 1.0);
    if (abs(axis.z) > IES_AXIS_Z_EPS) {
        reference = vec3<f32>(0.0, 1.0, 0.0);
    }
    let right = normalize(cross(reference, axis));
    let up = cross(axis, right);
    return IesBasis(right, up);
}

// `a + (b − a)·t` preserva o valor quando as pontas são iguais (o `mix` do WGSL não garante isso).
fn ies_lerp(a: f32, b: f32, t: f32) -> f32 {
    return a + (b - a) * t;
}

// Leitura com volta periódica no azimute e grampo no polo.
fn ies_texel(tex: texture_2d_array<f32>, coord: vec2<i32>, layer: i32) -> f32 {
    let width = i32(IES_TEXTURE_WIDTH);
    let height = i32(IES_TEXTURE_HEIGHT);
    let x = ((coord.x % width) + width) % width;
    let y = clamp(coord.y, 0, height - 1);
    return textureLoad(tex, vec2<i32>(x, y), layer, 0).x;
}

// Fator normalizado do perfil (0…1) na direção `l`; `layer_plus_one == 0` ⇒ sem perfil ⇒ exatamente 1.0.
fn ies_profile_factor(tex: texture_2d_array<f32>, l: vec3<f32>, axis_in: vec3<f32>, layer_plus_one: u32) -> f32 {
    if (layer_plus_one == 0u) {
        return 1.0;
    }
    let l_len = length(l);
    if (!(l_len > IES_DIR_EPS)) {
        return 1.0;
    }
    let axis_len = length(axis_in);
    if (!(axis_len > IES_DIR_EPS)) {
        return 1.0;
    }
    let axis = axis_in / axis_len;
    // Direção da luz para o ponto (o eixo do perfil aponta para onde ela emite).
    let d = -(l / l_len);
    let cosine = clamp(dot(d, axis), -1.0, 1.0);
    let theta = acos(cosine) * IES_RAD_TO_DEG;
    let basis = ies_basis(axis);
    let phi_raw = atan2(dot(d, basis.up), dot(d, basis.right)) * IES_RAD_TO_DEG;
    var phi = phi_raw;
    if (phi < 0.0) {
        phi = phi + IES_AZIMUTH_RANGE_DEG;
    }
    let u = clamp(phi / IES_AZIMUTH_RANGE_DEG, 0.0, 1.0);
    let v = clamp(theta / IES_POLAR_RANGE_DEG, 0.0, 1.0);
    let fx = u * f32(IES_TEXTURE_WIDTH);
    let fy = v * f32(IES_TEXTURE_HEIGHT - 1u);
    let x0 = i32(floor(fx));
    let y0 = i32(floor(fy));
    let tx = fx - floor(fx);
    let ty = fy - floor(fy);
    let layer = i32(layer_plus_one - 1u);
    let v00 = ies_texel(tex, vec2<i32>(x0, y0), layer);
    let v10 = ies_texel(tex, vec2<i32>(x0 + 1, y0), layer);
    let v01 = ies_texel(tex, vec2<i32>(x0, y0 + 1), layer);
    let v11 = ies_texel(tex, vec2<i32>(x0 + 1, y0 + 1), layer);
    let top = ies_lerp(v00, v10, tx);
    let bottom = ies_lerp(v01, v11, tx);
    return clamp(ies_lerp(top, bottom, ty), 0.0, 1.0);
}
