// GBuffer v3 (W24) com materiais na GPU (F2.2): seis saídas de cor + profundidade reverse-Z.
//   @location(0) albedo        Rgba8UnormSrgb  — cor linear = textura sRGB decodificada × fator (tint em linear);
//                                                `a` = AO do slot (canal R), 1,0 sem textura (W20d)
//   @location(1) normalRough   Rgba16Float     — normal de mundo `xyz` (com normal map), rugosidade `w` filtrada
//   @location(2) material      Rgba8Unorm      — metalness, emissivo R/G (log1p), 7 bits do emissivo B e
//                                                1 bit de specular desligado (W20d; specular 0,5 reconstruído no `screen.wgsl`)
//   @location(3) geomNormal    Rg16Float       — normal facetada (`cross(dpdx, dpdy)`) octaédrica
//   @location(4) velocity      Rg16Float       — `(ndc_atual − ndc_anterior) * 0,5`, y invertido
//   @location(5) ext           Rgba8Unorm      — clearcoat, √clearcoatRoughness, subsurface (W21/W24);
//                                                `a` = 1 no chão sintético (W26b); no projeto 0 ou o código de sheen (1…96)/255
// A geometria já chega em espaço de mundo (baked no upload). O material é um por draw: o índice
// vem do `instance_index` (= `first_instance` do draw) e lê a tabela `materials` (grupo 1).

struct MaterialGpu {
    // rgb: cor linear do fator; a: opacidade do fator.
    color: vec4<f32>,
    // x: roughness glTF (com piso); y: metalness (fator); z: specular (0 desliga; outro = 0,5, W20d); w: normalScale.
    params: vec4<f32>,
    // x: 1/escala (1/m); y: cos θ; z: sen θ; w: 1 = usa os UVs da malha (W9), 0 = planar em metros.
    mapping: vec4<f32>,
    // xy: offset (m); z: limiar do mask.
    offset: vec4<f32>,
    // x: mask; y: normal map; z: textura de roughness; w: bitfield (bit 0 repeat, 1 metal, 2 AO, 3 emissivo, 4 anti-tiling).
    flags: vec4<u32>,
    // rgb: cor linear do fator emissivo; a: intensidade (cd/m² = rgb · a · textura). Zero desliga (W20d).
    emissive: vec4<f32>,
    // x: clearcoat; y: clearcoatRoughness; z: subsurface; w: thickness (W21).
    ext: vec4<f32>,
    // xyz: extensões de mundo da malha (m) para ordenar U/V da projeção planar (W74); w: reservado (0).
    extents: vec4<f32>,
};

@group(1) @binding(0) var<storage, read> materials: array<MaterialGpu>;
@group(1) @binding(1) var material_sampler: sampler;
@group(1) @binding(2) var color_tex: texture_2d<f32>;
@group(1) @binding(3) var normal_tex: texture_2d<f32>;
@group(1) @binding(4) var rough_tex: texture_2d<f32>;
// W20d: metalness lê o canal B (ORM), AO o canal R e o emissivo o RGB sRGB (decodificado pelo formato).
@group(1) @binding(5) var metal_tex: texture_2d<f32>;
@group(1) @binding(6) var ao_tex: texture_2d<f32>;
@group(1) @binding(7) var emissive_tex: texture_2d<f32>;

// spec: PLANO-F2 §2.2 — piso de roughness perceptual (espelho de `params.rs::ROUGHNESS_FLOOR`).
const ROUGHNESS_FLOOR: f32 = 2e-4;
// spec: SPEC-MATERIAIS-PBR §2.5 — κ da filtragem de especular (espelho de `params.rs::ROUGHNESS_FILTER_KAPPA`).
const ROUGHNESS_FILTER_KAPPA: f32 = 0.18;
// spec: CONTRATO-CENA §3.4 (W20d) — teto da intensidade emissiva (0…1000) e denominador do log1p do GBuffer
// (ln(1 + 1000)); espelho de `params.rs::EMISSIVE_GBUFFER_LOG_MAX`.
const EMISSIVE_LOG_MAX: f32 = 6.908755;

// Radiância emissiva (cd/m²) → 0…1 em log1p, 8 bits por canal no `gbuffer.material` (W20d). Zero ⇒ 0 exato.
fn emissive_encode(value: f32) -> f32 {
    return clamp(log(1.0 + max(value, 0.0)) / EMISSIVE_LOG_MAX, 0.0, 1.0);
}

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
};

struct VsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) world: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(3) cur_clip: vec4<f32>,
    @location(4) prev_clip: vec4<f32>,
    @location(5) @interpolate(flat) material: u32,
};

@vertex
fn vs_gbuffer(in: VsIn, @builtin(instance_index) material: u32) -> VsOut {
    var out: VsOut;
    let world = vec4<f32>(in.position, 1.0);
    out.clip = frame.view_proj * world;
    out.cur_clip = out.clip;
    out.prev_clip = frame.prev_view_proj * world;
    out.world = in.position;
    out.normal = in.normal;
    out.uv = in.uv;
    out.material = material;
    return out;
}

// Aplica rotação θ, offset e 1/escala ao par planar 2D do material.
fn apply_uv_xform(p: vec2<f32>, m: MaterialGpu) -> vec2<f32> {
    let rot = vec2<f32>(p.x * m.mapping.y - p.y * m.mapping.z, p.x * m.mapping.z + p.y * m.mapping.y);
    return (rot + m.offset.xy) * m.mapping.x;
}

// Hash determinístico 2D→2D para deslocamento de ladrilhos na malha triangular (espelho CPU em `material.rs`).
fn hash22_tile(p: vec2<f32>) -> vec2<f32> {
    let s = vec2<f32>(p.x * 127.1 + p.y * 311.7, p.x * 269.5 + p.y * 183.3);
    return fract(abs(sin(s) * 43758.547));
}

// Amostra textura 2D com gradientes explícitos (`textureSampleGrad` válido fora de fluxo uniforme);
// quando `anti_tiling` está ativo, mistura 3 vértices de malha triangular com deslocamentos aleatórios.
fn sample_slot(
    tex: texture_2d<f32>,
    samp: sampler,
    uv: vec2<f32>,
    ddx: vec2<f32>,
    ddy: vec2<f32>,
    repeat: bool,
    anti_tiling: bool,
) -> vec4<f32> {
    if (!anti_tiling) {
        let uv_clamped = select(clamp(uv, vec2<f32>(0.0), vec2<f32>(1.0)), uv, repeat);
        return textureSampleGrad(tex, samp, uv_clamped, ddx, ddy);
    }
    let p = uv * 3.4641016;
    let skewed = vec2<f32>(p.x - 0.57735026 * p.y, 1.1547005 * p.y);
    let i = floor(skewed);
    let f = skewed - i;
    let v0 = i;
    let v1 = select(vec2<f32>(i.x, i.y + 1.0), vec2<f32>(i.x + 1.0, i.y), f.x > f.y);
    let v2 = i + vec2<f32>(1.0, 1.0);
    let w1 = abs(f.x - f.y);
    let w2 = min(f.x, f.y);
    let w0 = max(0.0, 1.0 - w1 - w2);
    let b = vec3<f32>(w0 * w0, w1 * w1, w2 * w2);
    let bw = b / max(b.x + b.y + b.z, 1e-6);
    let s0 = textureSampleGrad(tex, samp, uv + hash22_tile(v0), ddx, ddy);
    let s1 = textureSampleGrad(tex, samp, uv + hash22_tile(v1), ddx, ddy);
    let s2 = textureSampleGrad(tex, samp, uv + hash22_tile(v2), ddx, ddy);
    return s0 * bw.x + s1 * bw.y + s2 * bw.z;
}

fn decode_normal_sample(s: vec4<f32>, flag: u32) -> vec3<f32> {
    let xy = s.xy * 2.0 - vec2<f32>(1.0);
    if (flag == 2u) {
        let z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
        return vec3<f32>(xy, z);
    }
    return vec3<f32>(xy, s.z * 2.0 - 1.0);
}

// Perturba a normal `n` usando T/B resolvidos de derivadas de tela (sistema 2×2 independente do sinal de `dpdy`).
fn perturb_normal(
    n: vec3<f32>,
    normal_s: vec4<f32>,
    normal_flag: u32,
    dpx: vec3<f32>,
    dpy: vec3<f32>,
    duv_x: vec2<f32>,
    duv_y: vec2<f32>,
    strength: f32,
) -> vec3<f32> {
    let det = duv_x.x * duv_y.y - duv_y.x * duv_x.y;
    let inv_det = select(0.0, 1.0 / det, abs(det) > 1e-20);
    let raw_t = (duv_y.y * dpx - duv_x.y * dpy) * inv_det;
    let raw_b = (duv_x.x * dpy - duv_y.x * dpx) * inv_det;
    let ortho_t = raw_t - n * dot(raw_t, n);
    let len_t2 = dot(ortho_t, ortho_t);
    if (len_t2 <= 1e-12) {
        return n;
    }
    let t = ortho_t * inverseSqrt(len_t2);
    let ortho_b = raw_b - n * dot(raw_b, n) - t * dot(raw_b, t);
    let len_b2 = dot(ortho_b, ortho_b);
    if (len_b2 <= 1e-12) {
        return n;
    }
    let b = ortho_b * inverseSqrt(len_b2);
    let nt = decode_normal_sample(normal_s, normal_flag);
    let ts = vec3<f32>(nt.xy * strength, max(nt.z, 1e-4));
    let raw = t * ts.x + b * ts.y + n * ts.z;
    return select(n, normalize(raw), dot(raw, raw) > 1e-20);
}

// Coordenada de textura do material: planar pelo eixo dominante da normal, em metros
// (`uv = (R(θ)·p + offset) / escala`). Espelho CPU: `material::texture_uv_with_extents`.
// W74: dentro do plano da face, U recebe o eixo de maior extensão da malha — o veio acompanha o maior
// lado do painel e a espessura (eixo da normal) nunca entra no par. Extensões iguais/zero mantêm a
// ordem histórica (`y,z`; `x,z`; `x,y`).
fn world_axis(world: vec3<f32>, axis: u32) -> f32 {
    return select(select(world.x, world.y, axis == 1u), world.z, axis == 2u);
}

fn panel_uv(world: vec3<f32>, extents: vec3<f32>, first: u32, second: u32) -> vec2<f32> {
    let swap = world_axis(extents, second) > world_axis(extents, first);
    let a = world_axis(world, first);
    let b = world_axis(world, second);
    return vec2<f32>(select(a, b, swap), select(b, a, swap));
}

fn material_uv(world: vec3<f32>, n: vec3<f32>, m: MaterialGpu) -> vec2<f32> {
    let a = abs(n);
    let use_z = a.z >= a.x && a.z >= a.y;
    let use_x = !use_z && a.x >= a.y;
    let e = m.extents.xyz;
    var p = panel_uv(world, e, 0u, 2u);
    p = select(p, panel_uv(world, e, 1u, 2u), use_x);
    p = select(p, panel_uv(world, e, 0u, 1u), use_z);
    return apply_uv_xform(p, m);
}

struct GBufferOut {
    @location(0) albedo: vec4<f32>,
    @location(1) normal_rough: vec4<f32>,
    @location(2) material: vec4<f32>,
    @location(3) geom_normal: vec2<f32>,
    @location(4) velocity: vec2<f32>,
    @location(5) ext: vec4<f32>,
};

// Uniformidade: todas as derivadas e amostragens ficam fora de `if`/`discard` (o `discard` é o
// último passo). Por isso as escolhas são `select`, não desvios.
fn shade_gbuffer(in: VsOut, front: bool) -> GBufferOut {
    let m = materials[in.material];

    // Normal facetada da posição de mundo, virada para a câmera (a orientação do `cross` depende
    // do sentido de `dpdy`, então o sinal é fixado pelo lado visível).
    let dpx = dpdx(in.world);
    let dpy = dpdy(in.world);
    var gn = normalize(cross(dpx, dpy));
    gn = select(gn, -gn, dot(gn, frame.camera_pos.xyz - in.world) < 0.0);

    // Normal de sombreamento: face de trás (double-sided) usa a normal invertida.
    let n = select(normalize(in.normal), -normalize(in.normal), !front);

    // Coordenada do material e derivadas em fluxo uniforme: atalho planar 1-tap nas faces ortogonais
    // (`max(|n|) >= 0,98` ou `mesh_uv`), e projeção triplanar suave em superfícies inclinadas/curvas.
    // W74: malha com UV próprio vence a projeção (CONTRATO-CENA §2.4); a UV já vem em repetições da
    // textura, então a escala em metros do `textureMapping` vale só no caminho planar (`world`).
    let mesh_uv = m.mapping.w > 0.5;
    let repeat = (m.flags.w & 1u) != 0u;
    let anti_tiling = (m.flags.w & 16u) != 0u;

    let uv_x = apply_uv_xform(panel_uv(in.world, m.extents.xyz, 1u, 2u), m);
    let uv_y = apply_uv_xform(panel_uv(in.world, m.extents.xyz, 0u, 2u), m);
    let uv_z = apply_uv_xform(panel_uv(in.world, m.extents.xyz, 0u, 1u), m);
    let ddx_x = dpdx(uv_x);
    let ddy_x = dpdy(uv_x);
    let ddx_y = dpdx(uv_y);
    let ddy_y = dpdy(uv_y);
    let ddx_z = dpdx(uv_z);
    let ddy_z = dpdy(uv_z);

    let uv_single = select(material_uv(in.world, n, m), in.uv, mesh_uv);
    let uv_grad_in = select(uv_single, clamp(uv_single, vec2<f32>(0.0), vec2<f32>(1.0)), !repeat && !mesh_uv);
    let ddx_s = dpdx(uv_grad_in);
    let ddy_s = dpdy(uv_grad_in);

    let an = abs(n);
    let max_n = max(an.x, max(an.y, an.z));
    let use_triplanar = !mesh_uv && max_n < 0.98;

    var color_s = vec4<f32>(0.0);
    var rough_s = vec4<f32>(0.0);
    var metal_s = vec4<f32>(0.0);
    var ao_s = vec4<f32>(0.0);
    var emissive_s = vec4<f32>(0.0);
    var mapped = n;

    if (!use_triplanar) {
        let rep = repeat || mesh_uv;
        color_s = sample_slot(color_tex, material_sampler, uv_single, ddx_s, ddy_s, rep, anti_tiling);
        let normal_s = sample_slot(normal_tex, material_sampler, uv_single, ddx_s, ddy_s, rep, anti_tiling);
        rough_s = sample_slot(rough_tex, material_sampler, uv_single, ddx_s, ddy_s, rep, anti_tiling);
        metal_s = sample_slot(metal_tex, material_sampler, uv_single, ddx_s, ddy_s, rep, anti_tiling);
        ao_s = sample_slot(ao_tex, material_sampler, uv_single, ddx_s, ddy_s, rep, anti_tiling);
        emissive_s = sample_slot(emissive_tex, material_sampler, uv_single, ddx_s, ddy_s, rep, anti_tiling);
        mapped = perturb_normal(n, normal_s, m.flags.y, dpx, dpy, ddx_s, ddy_s, m.params.w);
    } else {
        let w3 = pow(an, vec3<f32>(4.0));
        let w = w3 / max(w3.x + w3.y + w3.z, 1e-6);
        var n_acc = vec3<f32>(0.0);
        if (w.x > 0.01) {
            color_s += sample_slot(color_tex, material_sampler, uv_x, ddx_x, ddy_x, repeat, anti_tiling) * w.x;
            let ns = sample_slot(normal_tex, material_sampler, uv_x, ddx_x, ddy_x, repeat, anti_tiling);
            rough_s += sample_slot(rough_tex, material_sampler, uv_x, ddx_x, ddy_x, repeat, anti_tiling) * w.x;
            metal_s += sample_slot(metal_tex, material_sampler, uv_x, ddx_x, ddy_x, repeat, anti_tiling) * w.x;
            ao_s += sample_slot(ao_tex, material_sampler, uv_x, ddx_x, ddy_x, repeat, anti_tiling) * w.x;
            emissive_s += sample_slot(emissive_tex, material_sampler, uv_x, ddx_x, ddy_x, repeat, anti_tiling) * w.x;
            n_acc += perturb_normal(n, ns, m.flags.y, dpx, dpy, ddx_x, ddy_x, m.params.w) * w.x;
        }
        if (w.y > 0.01) {
            color_s += sample_slot(color_tex, material_sampler, uv_y, ddx_y, ddy_y, repeat, anti_tiling) * w.y;
            let ns = sample_slot(normal_tex, material_sampler, uv_y, ddx_y, ddy_y, repeat, anti_tiling);
            rough_s += sample_slot(rough_tex, material_sampler, uv_y, ddx_y, ddy_y, repeat, anti_tiling) * w.y;
            metal_s += sample_slot(metal_tex, material_sampler, uv_y, ddx_y, ddy_y, repeat, anti_tiling) * w.y;
            ao_s += sample_slot(ao_tex, material_sampler, uv_y, ddx_y, ddy_y, repeat, anti_tiling) * w.y;
            emissive_s += sample_slot(emissive_tex, material_sampler, uv_y, ddx_y, ddy_y, repeat, anti_tiling) * w.y;
            n_acc += perturb_normal(n, ns, m.flags.y, dpx, dpy, ddx_y, ddy_y, m.params.w) * w.y;
        }
        if (w.z > 0.01) {
            color_s += sample_slot(color_tex, material_sampler, uv_z, ddx_z, ddy_z, repeat, anti_tiling) * w.z;
            let ns = sample_slot(normal_tex, material_sampler, uv_z, ddx_z, ddy_z, repeat, anti_tiling);
            rough_s += sample_slot(rough_tex, material_sampler, uv_z, ddx_z, ddy_z, repeat, anti_tiling) * w.z;
            metal_s += sample_slot(metal_tex, material_sampler, uv_z, ddx_z, ddy_z, repeat, anti_tiling) * w.z;
            ao_s += sample_slot(ao_tex, material_sampler, uv_z, ddx_z, ddy_z, repeat, anti_tiling) * w.z;
            emissive_s += sample_slot(emissive_tex, material_sampler, uv_z, ddx_z, ddy_z, repeat, anti_tiling) * w.z;
            n_acc += perturb_normal(n, ns, m.flags.y, dpx, dpy, ddx_z, ddy_z, m.params.w) * w.z;
        }
        mapped = select(n, normalize(n_acc), dot(n_acc, n_acc) > 1e-20);
    }
    let nf = select(n, mapped, m.flags.y != 0u);

    // Roughness: fator × canal G da textura (se houver); piso; filtragem pela variância da normal
    // (α'² = α² + min(2σ², κ)), contra o aliasing especular em superfícies curvas e texturadas.
    let rough_tex_value = mix(1.0, rough_s.g, f32(m.flags.z));
    let r = max(m.params.x * rough_tex_value, ROUGHNESS_FLOOR);
    let dnx = dpdx(nf);
    let dny = dpdy(nf);
    let variance = max(dot(dnx, dnx), dot(dny, dny));
    let alpha2 = r * r * r * r + min(2.0 * variance, ROUGHNESS_FILTER_KAPPA);
    let r_out = clamp(sqrt(sqrt(alpha2)), ROUGHNESS_FLOOR, 1.0);

    let is_foliage = (m.flags.w & 32u) != 0u;
    let r_foliage = select(r_out, clamp(r_out + 0.14, ROUGHNESS_FLOOR, 1.0), is_foliage && !front);
    let back_tint = select(vec3<f32>(1.0), vec3<f32>(1.10, 1.16, 0.94), is_foliage && !front);

    // W20d: metalness do slot (canal B) **substitui** o fator; AO do slot (canal R) multiplica só o
    // ambiente e é guardado no alfa do albedo; o emissivo é cor·intensidade·textura, em log1p.
    let has_metal = (m.flags.w & 2u) != 0u;
    let has_ao = (m.flags.w & 4u) != 0u;
    let has_emissive = (m.flags.w & 8u) != 0u;
    let metalness = select(m.params.y, clamp(metal_s.b, 0.0, 1.0), has_metal);
    let ao = select(1.0, ao_s.r, has_ao);
    let emissive_radiance = m.emissive.rgb * m.emissive.a * select(vec3<f32>(1.0), emissive_s.rgb, has_emissive);

    // O canal `a` do material guarda 7 bits do emissivo B e 1 bit de "specular desligado": o specular
    // de 0,5 do GBuffer v2 continua controlável (0 nos testes de sombra/AO) e o material de produção
    // lê exatamente o mesmo valor de antes.
    let emissive_b_bits = u32(round(emissive_encode(emissive_radiance.b) * 127.0));
    let specular_off = select(0u, 1u, m.params.z <= 0.0);

    var out: GBufferOut;
    out.albedo = vec4<f32>(color_s.rgb * m.color.rgb * back_tint, ao);
    out.normal_rough = vec4<f32>(nf, r_foliage);
    out.material = vec4<f32>(
        metalness,
        emissive_encode(emissive_radiance.r),
        emissive_encode(emissive_radiance.g),
        f32((emissive_b_bits << 1u) | specular_off) / 255.0,
    );
    // W21/W24: alvo próprio `gbuffer.ext` — r = clearcoat, g = √clearcoatRoughness (0 quando o coat
    // está desligado), b = subsurface, a = 0 (W21/W24; `fs_ground` grava 1 no chão sintético, W26b).
    let coat = clamp(m.ext.x, 0.0, 1.0);
    let coat_roughness = select(0.0, sqrt(clamp(m.ext.y, 0.0, 1.0)), coat > 0.0);
    // 0.2.9: `a` leva o código de sheen do tecido (0..96) ou código de folhagem (100..127, `código/255`;
    // nunca passa de 0,498: o chão sintético grava 1 e o GTAO testa `> 0,5`).
    let ext_code_alpha = clamp(m.extents.w, 0.0, 127.0) / 255.0;
    out.ext = vec4<f32>(coat, coat_roughness, clamp(m.ext.z, 0.0, 1.0), ext_code_alpha);
    out.geom_normal = oct_encode(gn);

    // Velocidade em UV: (ndc_atual − ndc_anterior) * 0,5, y invertido (UV cresce para baixo);
    // o jitter de cada frame é removido antes da diferença.
    let cur = in.cur_clip.xy / in.cur_clip.w - frame.jitter.xy;
    let prev = in.prev_clip.xy / in.prev_clip.w - frame.jitter.zw;
    let v = (cur - prev) * 0.5;
    out.velocity = vec2<f32>(v.x, -v.y);

    // alphaMode = mask: cobertura = alfa da textura × opacidade do fator; abaixo do limiar, descarta.
    let coverage = color_s.a * m.color.a;
    if (m.flags.x == 1u && coverage < m.offset.z) {
        discard;
    }
    return out;
}

@fragment
fn fs_gbuffer(in: VsOut, @builtin(front_facing) front: bool) -> GBufferOut {
    return shade_gbuffer(in, front);
}

// --- Chão do mundo (F2.8): máscara por profundidade ------------------------------------------------
// O chão é desenhado num segundo passe, depois do projeto. `project_depth` é a cópia da profundidade
// reverse-Z do projeto (sem o chão). Onde o projeto está a menos da tolerância (vertical) do plano do
// chão, o fragmento do chão é descartado: piso/laje/terreno coplanar aparece na visão primária sem
// z-fighting. O chão continua nas sombras (CSM/RT), que não passam por aqui.
// Espelho CPU: `render-raster/src/ground_mask.rs`.

@group(2) @binding(0) var project_depth: texture_depth_2d;

// spec: PLANO-F2 §2.8 — erro relativo da reconstrução de mundo (espelho de `params.rs::GROUND_MASK_RECON_REL_ERROR`).
const GROUND_MASK_RECON_REL_ERROR: f32 = 4e-6;

// Posição de mundo do pixel a partir da profundidade reverse-Z. Espelho de `screen.wgsl::world_from_depth`:
// o GBuffer usa a projeção com jitter do TAA e `inv_view_proj` é o inverso sem jitter.
fn world_from_depth(pixel: vec2<f32>, depth: f32) -> vec3<f32> {
    let uv = pixel * frame.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - frame.jitter.xy;
    let clip = vec4<f32>(ndc, depth, 1.0);
    let world = frame.inv_view_proj * clip;
    return world.xyz / world.w;
}

// Passo de profundidade em metros: 1 ULP do reverse-Z convertido pela derivada de z_view = a/(d − b),
// mais o erro relativo da reconstrução. Espelho de `ground_mask::depth_step_m_from_ab`.
fn depth_step_m(depth: f32) -> f32 {
    let ulp = bitcast<f32>(bitcast<u32>(depth) + 1u) - depth;
    let denominator = depth - frame.depth_ab.y;
    let z_view = abs(frame.depth_ab.x / denominator);
    return ulp * abs(frame.depth_ab.x) / (denominator * denominator) + z_view * GROUND_MASK_RECON_REL_ERROR;
}

// `true` = descartar o fragmento do chão. `depth_ab.z` = tolerância base (m); `depth_ab.w` = passos de
// profundidade; tolerância 0 desliga a máscara. Espelho de `ground_mask::masks_ground`.
fn ground_masked(clip_xy: vec2<f32>, ground_world: vec3<f32>, ground_normal: vec3<f32>) -> bool {
    let coord = vec2<i32>(clip_xy);
    let depth = textureLoad(project_depth, coord, 0);
    let pixel = vec2<f32>(coord) + vec2<f32>(0.5);
    let project_world = world_from_depth(pixel, depth);
    // Distância vertical (perpendicular ao plano do chão) do ponto do projeto ao chão.
    let separation = abs(dot(project_world - ground_world, normalize(ground_normal)));
    let tolerance = max(frame.depth_ab.z, frame.depth_ab.w * depth_step_m(depth));
    return depth > 0.0 && separation < tolerance;
}

@fragment
fn fs_ground(in: VsOut, @builtin(front_facing) front: bool) -> GBufferOut {
    let masked = ground_masked(in.clip.xy, in.world, in.normal);
    var out = shade_gbuffer(in, front);
    // W26b: marca o pixel como chão sintético (o projeto nunca escreve 1 em `ext.a`). O GTAO usa
    // essa marca para não tratar o chão como oclusor de um receptor coplanar (`ao.wgsl`).
    out.ext.a = 1.0;
    if (masked) {
        discard;
    }
    return out;
}
