// DDGI Composite (`vs_ddgi_composite` / `fs_ddgi_composite`): aplica a irradiância das sondas
// em resolução cheia com filtro trilinear, peso de costas suave e teste de Chebyshev, somando ao HDR.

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
    jitter: vec4<f32>,
};

struct DdgiFrame {
    grid_origin: vec4<f32>,
    grid_spacing: vec4<f32>,
    grid_counts: vec4<u32>,
    dispatch: vec4<u32>,
    params: vec4<f32>,
    bias: vec4<f32>,
    sun_dir: vec4<f32>,
    sun_color: vec4<f32>,
    sky_zenith: vec4<f32>,
    sky_horizon: vec4<f32>,
    ground_color: vec4<f32>,
    rotation: vec4<f32>,
    atlas: vec4<u32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;

@group(1) @binding(0) var gbuffer_albedo: texture_2d<f32>;
@group(1) @binding(1) var gbuffer_material: texture_2d<f32>;
@group(1) @binding(2) var gbuffer_depth: texture_depth_2d;
@group(1) @binding(3) var gbuffer_normal_rough: texture_2d<f32>;
@group(1) @binding(4) var gbuffer_geom_normal: texture_2d<f32>;
@group(1) @binding(5) var ao_texture: texture_2d<f32>;
@group(1) @binding(6) var<uniform> ambient_sh: array<vec4<f32>, 9>;
// Coleta por raio do repouso, resolução cheia (alfa = amostras + 16 × peso do reflexo traçado; 1×1 = desligado).
@group(1) @binding(7) var idle_diffuse: texture_2d<f32>;
// Onde a geometria mudou enquanto a luz mostrada ainda é a anterior: duas caixas (o que saiu e o que entrou).
struct Defasado {
    caixas: vec4<u32>,
    limites: array<vec4<f32>, 4>,
};
@group(1) @binding(8) var<uniform> defasado: Defasado;

@group(2) @binding(0) var<uniform> ddgi: DdgiFrame;
@group(2) @binding(1) var ddgi_irradiance: texture_2d<f32>;
@group(2) @binding(2) var ddgi_depth: texture_2d<f32>;
@group(2) @binding(3) var atlas_sampler: sampler;
@group(2) @binding(4) var<storage, read> probe_offsets: array<vec4<f32>>;

const PI: f32 = 3.14159265358979;
const DDGI_IRRAD_INNER: u32 = 6u;
const DDGI_DEPTH_INNER: u32 = 14u;
// spec: ficha W73 §sondas — meia-largura do teste de lado (`params.rs::DDGI_PROBE_SIDE_EPS`, espelho em `ddgi_cpu.rs`).
// A sonda atrás da face (cos ≤ −EPS) não contribui; a W64 aceitava até ~8,6° atrás pela janela `(cos+0,15)/0,20`.
const DDGI_PROBE_SIDE_EPS: f32 = 0.005;
// spec: ficha W73 §sondas (rodada 2 + fix g-027-fix) — visibilidade de céu acima da qual a sonda é externa
// (`params.rs::DDGI_EXTERNAL_PROBE_SKY_MIN`, espelho em `ddgi_cpu.rs::external_probe_blocked`).
const DDGI_EXTERNAL_PROBE_SKY_MIN: f32 = 0.1;

@vertex
fn vs_ddgi_composite(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
    let corner = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
    return vec4<f32>(corner * 2.0 - 1.0, 0.0, 1.0);
}

fn sign_nz(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

fn oct_decode_comp(e: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) {
        let folded = (vec2<f32>(1.0) - abs(n.yx)) * sign_nz(n.xy);
        n = vec3<f32>(folded, n.z);
    }
    return normalize(n);
}

fn oct_encode_comp(n: vec3<f32>) -> vec2<f32> {
    let s = max(abs(n.x) + abs(n.y) + abs(n.z), 1e-8);
    var p = n.xy / s;
    if (n.z < 0.0) {
        p = (vec2<f32>(1.0) - abs(p.yx)) * sign_nz(p);
    }
    return p;
}

fn atlas_uv_comp(probe_index: u32, dir: vec3<f32>, inner_size: u32, tile_size: u32) -> vec2<f32> {
    let cols = ddgi.atlas.x;
    let rows = ddgi.atlas.y;
    let oct = oct_encode_comp(normalize(dir));
    let col = probe_index % cols;
    let row = probe_index / cols;
    let u = 1.0 + (oct.x * 0.5 + 0.5) * f32(inner_size);
    let v = 1.0 + (oct.y * 0.5 + 0.5) * f32(inner_size);
    return vec2<f32>(
        (f32(col * tile_size) + u) / f32(cols * tile_size),
        (f32(row * tile_size) + v) / f32(rows * tile_size),
    );
}

fn world_from_depth_comp(pixel: vec2<f32>, depth: f32) -> vec3<f32> {
    let uv = pixel * frame.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - frame.jitter.xy;
    let clip = vec4<f32>(ndc, depth, 1.0);
    let world = frame.inv_view_proj * clip;
    return world.xyz / world.w;
}

fn sh9_basis_comp(n: vec3<f32>) -> array<f32, 9> {
    return array<f32, 9>(
        0.2820948,
        0.4886025 * n.y,
        0.4886025 * n.z,
        0.4886025 * n.x,
        1.0925484 * n.x * n.y,
        1.0925484 * n.y * n.z,
        0.3153916 * (3.0 * n.z * n.z - 1.0),
        1.0925484 * n.x * n.z,
        0.5462742 * (n.x * n.x - n.y * n.y),
    );
}

// O piso de preenchimento SH de céu é multiplicado pela **visibilidade do céu** do pixel. A W66 usava
// um único fator do frame (`frame.lighting.y` = 0,12), o que apagava também a luz que entra pela
// janela. A W70 interpola a visibilidade por sonda (alfa do atlas de profundidade) e a usa aqui: a
// sonda perto da janela vê mais céu que a do fundo do cômodo. Sem sondas ativas o chamador passa o
// fator do frame, que segue sendo o piso de segurança (1 no exterior; 0,12 no interior fechado).
fn sh9_fallback(bent: vec3<f32>, sky_visibility: f32) -> vec3<f32> {
    let basis = sh9_basis_comp(bent);
    var out = vec3<f32>(0.0);
    for (var k = 0u; k < 9u; k = k + 1u) {
        out = out + ambient_sh[k].xyz * basis[k];
    }
    return (max(out, vec3<f32>(0.0)) / PI) * ddgi.params.w * clamp(sky_visibility, 0.0, 1.0);
}

// Folga em volta das caixas do que mudou: cobre a superfície encostada no objeto.
const DDGI_DEFASADO_FOLGA: f32 = 0.05;

fn volume_fade(rel: vec3<f32>) -> f32 {
    let max_coord = vec3<f32>(ddgi.grid_counts.xyz) - vec3<f32>(1.0);
    let d_lo = min(min(rel.x, rel.y), rel.z);
    let d_hi = min(min(max_coord.x - rel.x, max_coord.y - rel.y), max_coord.z - rel.z);
    return clamp(min(d_lo, d_hi), 0.0, 1.0);
}

fn eval_ddgi(world_pos: vec3<f32>, normal: vec3<f32>, geom_n: vec3<f32>, view: vec3<f32>, bent: vec3<f32>) -> vec3<f32> {
    let frame_sky = clamp(frame.lighting.y, 0.0, 1.0);
    let min_step = min(min(ddgi.grid_spacing.x, ddgi.grid_spacing.y), ddgi.grid_spacing.z);
    let bias_step = min(min_step, 1.2);
    let bias_vec = (geom_n * ddgi.bias.x + view * ddgi.bias.y) * bias_step;
    let sample_pos = world_pos + bias_vec;
    let rel = (sample_pos - ddgi.grid_origin.xyz) / ddgi.grid_spacing.xyz;
    // Interior (`grid_spacing.w`): a grade fina acaba a poucos metros da câmera, no meio do cômodo. Dali em diante valem as
    // sondas da borda que o ponto enxerga; só sem nenhuma delas entra o preenchimento do céu (fim desta função).
    let fade = select(volume_fade(rel), 1.0, ddgi.grid_spacing.w > 0.5);
    if (fade <= 0.0) {
        return sh9_fallback(bent, frame_sky);
    }

    let base = clamp(vec3<i32>(floor(rel)), vec3<i32>(0), vec3<i32>(ddgi.grid_counts.xyz) - vec3<i32>(2));
    let alpha = clamp(rel - vec3<f32>(base), vec3<f32>(0.0), vec3<f32>(1.0));
    let gx = i32(ddgi.grid_counts.x);
    let gy = i32(ddgi.grid_counts.y);
    var sum_irr = vec3<f32>(0.0);
    var sum_w = 0.0;
    // Piso de emergência: média das sondas **de frente** (sem o Chebyshev), usada só quando o peso
    // final de todas some. É o que impede a face de baixo da laje de apagar quando o teste de
    // profundidade rejeita todas as sondas; a janela de frente continua barrando vazamento pela laje.
    var front_irr = vec3<f32>(0.0);
    var front_w = 0.0;
    // Interior: média das sondas de dentro voltadas para a face, mesmo sem visão direta (batente, vão atrás de móvel).
    var dentro_irr = vec3<f32>(0.0);
    var dentro_w = 0.0;
    // Ficha W70: visibilidade do céu por pixel, interpolada das oito sondas com o peso trilinear.
    var sky_sum = 0.0;
    var sky_weight = 0.0;

    let oct_n = oct_encode_comp(normalize(normal));
    let u_n = 1.0 + (oct_n.x * 0.5 + 0.5) * f32(DDGI_IRRAD_INNER);
    let v_n = 1.0 + (oct_n.y * 0.5 + 0.5) * f32(DDGI_IRRAD_INNER);
    let irrad_cols = ddgi.atlas.x;
    let inv_irrad_size = vec2<f32>(1.0 / f32(irrad_cols * ddgi.atlas.z), 1.0 / f32(ddgi.atlas.y * ddgi.atlas.z));

    var depth_samples: array<vec4<f32>, 8>;
    var gates: array<f32, 8>;
    var tris: array<f32, 8>;
    var dists: array<f32, 8>;
    var actives: array<bool, 8>;
    var min_front_sky = 1.0;
    var max_unblocked_sky = 0.0;

    for (var i = 0u; i < 8u; i = i + 1u) {
        let off = vec3<i32>(i32(i & 1u), i32((i >> 1u) & 1u), i32((i >> 2u) & 1u));
        let p_coord = base + off;
        let probe_idx = u32((p_coord.z * gy + p_coord.y) * gx + p_coord.x);
        let po = probe_offsets[probe_idx];
        if (po.w <= 0.5) {
            actives[i] = false;
            continue;
        }
        actives[i] = true;
        let probe_pos = ddgi.grid_origin.xyz + vec3<f32>(p_coord) * ddgi.grid_spacing.xyz + po.xyz;
        let unbias_to_probe = probe_pos - world_pos;
        let dir_unbias = select(normal, unbias_to_probe / max(length(unbias_to_probe), 1e-4), dot(unbias_to_probe, unbias_to_probe) > 1e-8);
        let bias_to_probe = probe_pos - sample_pos;
        let dist = length(bias_to_probe);
        let dir_bias = select(-dir_unbias, -bias_to_probe / dist, dist > 1e-4);

        // Sonda nova ou movida, com poucas passadas, pesa menos que as vizinhas assentadas (não aparece crua).
        let confidence = clamp(po.w / 4.0, 0.1, 1.0);
        let trilinear = confidence
            * select(1.0 - alpha.x, alpha.x, off.x == 1)
            * select(1.0 - alpha.y, alpha.y, off.y == 1)
            * select(1.0 - alpha.z, alpha.z, off.z == 1);
        let side_t = clamp((dot(dir_unbias, geom_n) + DDGI_PROBE_SIDE_EPS) / (2.0 * DDGI_PROBE_SIDE_EPS), 0.0, 1.0);
        let plane_gate = side_t * side_t * (3.0 - 2.0 * side_t);
        let smooth_back = max(dot(dir_unbias, normal) * 0.5 + 0.5, 0.0);
        let gate = (smooth_back * smooth_back) * plane_gate;

        let uv_d = atlas_uv_comp(probe_idx, dir_bias, DDGI_DEPTH_INNER, ddgi.atlas.w);
        let ds = textureSampleLevel(ddgi_depth, atlas_sampler, uv_d, 0.0);
        depth_samples[i] = ds;
        gates[i] = gate;
        tris[i] = trilinear;
        dists[i] = dist;
        if (gate > 1e-3 && trilinear > 1e-4) {
            let ps = clamp(ds.a, 0.0, 1.0);
            min_front_sky = min(min_front_sky, ps);
            if (dist <= ds.r) {
                max_unblocked_sky = max(max_unblocked_sky, ps);
            }
        }
    }

    let has_sky = dot(ddgi.sky_zenith.rgb + ddgi.sky_horizon.rgb, vec3<f32>(1.0)) > 0.02;
    let interior_has_closed_probe = has_sky && min_front_sky < 0.18 && (frame_sky < 0.999 || max_unblocked_sky < 0.25);

    for (var i = 0u; i < 8u; i = i + 1u) {
        if (!actives[i]) {
            continue;
        }
        let off = vec3<i32>(i32(i & 1u), i32((i >> 1u) & 1u), i32((i >> 2u) & 1u));
        let p_coord = base + off;
        let probe_idx = u32((p_coord.z * gy + p_coord.y) * gx + p_coord.x);
        let trilinear = tris[i];
        let gate = gates[i];
        let dist = dists[i];
        let depth_sample = depth_samples[i];
        let moments = depth_sample.rg;
        let probe_sky = clamp(depth_sample.a, 0.0, 1.0);

        let blocked = dist > moments.x;
        let external_blocked = interior_has_closed_probe && blocked && probe_sky > DDGI_EXTERNAL_PROBE_SKY_MIN;
        let sky_gap = probe_sky - min_front_sky;
        let exterior_wall_leak = interior_has_closed_probe && probe_sky > 0.26 && sky_gap > 0.22;
        let sky_leak_fade = select(1.0, 1.0 - smoothstep(0.12, 0.22, sky_gap), interior_has_closed_probe && probe_sky > 0.20 && sky_gap > 0.12);
        let front_weight = gate * trilinear * select(1.0, 0.0, external_blocked || exterior_wall_leak) * sky_leak_fade;

        let col_i = probe_idx % irrad_cols;
        let row_i = probe_idx / irrad_cols;
        let uv_i = vec2<f32>(f32(col_i * ddgi.atlas.z) + u_n, f32(row_i * ddgi.atlas.z) + v_n) * inv_irrad_size;
        let irr_enc = max(textureSampleLevel(ddgi_irradiance, atlas_sampler, uv_i, 0.0).rgb, vec3<f32>(0.0));
        let irr = irr_enc * irr_enc;

        if (probe_sky <= DDGI_EXTERNAL_PROBE_SKY_MIN) {
            let w_dentro = gate * (trilinear + 0.02);
            dentro_irr = dentro_irr + irr * w_dentro;
            dentro_w = dentro_w + w_dentro;
        }
        if (front_weight > 1e-6 && (!blocked || dist <= moments.x + 0.05)) {
            front_irr = front_irr + irr * front_weight;
            front_w = front_w + front_weight;
        }
        if (external_blocked || exterior_wall_leak) {
            continue;
        }
        var w = gate * sky_leak_fade;
        if (blocked) {
            let variance = max(moments.y - moments.x * moments.x, 0.012);
            let delta = dist - moments.x;
            let cheb = variance / (variance + delta * delta);
            w = w * max(cheb * cheb * cheb, 0.0);
        }

        let crush = 0.12;
        if (w < crush) {
            w = w * (w / crush);
        }
        w = w * trilinear;
        if (w <= 1e-5) {
            continue;
        }
        // W73: a visibilidade do céu por pixel usa o MESMO peso da irradiância (lado + Chebyshev + crush), não só o
        // trilinear da W70: uma sonda externa rejeitada para a luz não pode continuar definindo a visibilidade de céu.
        sky_sum = sky_sum + clamp(depth_sample.a, 0.0, 1.0) * w;
        sky_weight = sky_weight + w;
        sum_irr = sum_irr + irr * w;
        sum_w = sum_w + w;
    }

    // Só no interior de dia (`frame_sky < 1`) a visibilidade por sonda substitui o fator do frame:
    // noite e exterior mantêm o caminho anterior bit a bit (as sondas podem ver o céu noturno, mas o
    // piso da W66 já é 1 e não há o que ocluir). Sem sonda ativa, fica o fator do frame.
    let pixel_sky = select(
        frame_sky,
        clamp(sky_sum / max(sky_weight, 1e-6), 0.0, 1.0),
        frame_sky < 0.999 && sky_weight > 1e-6,
    );
    if (sum_w <= 1e-6) {
        // Nenhuma sonda sobreviveu ao peso final (Chebyshev/crush/inativas): usa a média das sondas
        // de frente, que é a luz rebatida visível do lado de dentro da laje. Sem nenhuma sonda de
        // frente, o preenchimento SH de céu no `bent` é o piso — nunca preto numa superfície que
        // recebe luz. O AO do G-buffer continua multiplicando este valor no fim do passe.
        if (front_w > 1e-6) {
            return front_irr / front_w;
        }
        if (ddgi.grid_spacing.w > 0.5 && dentro_w > 1e-6) {
            return dentro_irr / dentro_w;
        }
        return sh9_fallback(bent, pixel_sky);
    }
    let ddgi_irr = sum_irr / sum_w;
    if (fade >= 1.0) {
        return ddgi_irr;
    }
    return mix(sh9_fallback(bent, pixel_sky), ddgi_irr, fade);
}

// A luz guardada num ponto dentro do que mudou não vale (era a do vão escuro atrás do móvel, por exemplo).
// Devolve a distância, na direção dada, até sair de todas as caixas; zero para quem já está fora delas.
fn saida_das_caixas(world: vec3<f32>, dir: vec3<f32>) -> f32 {
    var percorrido = 0.0;
    for (var volta = 0u; volta < 2u; volta = volta + 1u) {
        for (var i = 0u; i < defasado.caixas.x; i = i + 1u) {
            let lo = defasado.limites[2u * i].xyz - vec3<f32>(DDGI_DEFASADO_FOLGA);
            let hi = defasado.limites[2u * i + 1u].xyz + vec3<f32>(DDGI_DEFASADO_FOLGA);
            let p = world + dir * percorrido;
            if (any(p < lo) || any(p > hi)) {
                continue;
            }
            let alvo = select(lo, hi, dir > vec3<f32>(0.0));
            let t = select(vec3<f32>(1e6), (alvo - p) / dir, abs(dir) > vec3<f32>(1e-3));
            percorrido = percorrido + max(min(t.x, min(t.y, t.z)), 0.0) + 1e-3;
        }
    }
    return percorrido;
}

// Luz do volume anterior para um ponto descoberto: interpolada a partir dos pontos da mesma superfície logo fora do
// que mudou (quatro direções no plano, a mais próxima pesa mais, então não há borda na divisa) e do primeiro ponto
// livre à frente dela. São todos lugares onde o volume ainda descreve a cena; nada é inventado.
fn luz_descoberta(world: vec3<f32>, normal: vec3<f32>, geom_n: vec3<f32>, view: vec3<f32>, bent: vec3<f32>) -> vec3<f32> {
    let apoio = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(geom_n.x) > 0.7);
    let t1 = normalize(cross(geom_n, apoio));
    let t2 = cross(geom_n, t1);
    var dirs = array<vec3<f32>, 5>(t1, -t1, t2, -t2, geom_n);
    var soma = vec3<f32>(0.0);
    var peso = 0.0;
    for (var k = 0u; k < 5u; k = k + 1u) {
        let d = saida_das_caixas(world, dirs[k]);
        if (d <= 0.0) {
            return eval_ddgi(world, normal, geom_n, view, bent);
        }
        let w = 1.0 / ((d + 0.02) * (d + 0.02));
        soma = soma + eval_ddgi(world + dirs[k] * d, normal, geom_n, view, bent) * w;
        peso = peso + w;
    }
    return soma / peso;
}

// Amostras por célula a partir das quais a coleta por raio substitui de todo as sondas.
const IDLE_DIFFUSE_FULL_SAMPLES: f32 = 8.0;

struct IdleIndirect {
    irradiance: vec3<f32>,
    // Quanto da irradiância vem da coleta por raio (o resto, das sondas).
    confidence: f32,
    // Quanto do especular ambiente já é reflexo traçado (`ssr_composite.wgsl`).
    traced_specular: f32,
};

// Coleta do repouso já resolvida por `cs_idle_surface_resolve` para a superfície que este pixel mostra.
fn idle_diffuse_at(coord: vec2<i32>) -> IdleIndirect {
    var out: IdleIndirect;
    let dims = vec2<i32>(textureDimensions(idle_diffuse));
    if (coord.x >= dims.x || coord.y >= dims.y || dims.x < 2) {
        return out;
    }
    let s = textureLoad(idle_diffuse, coord, 0);
    let steps = floor(s.a / 16.0);
    out.irradiance = s.rgb;
    out.confidence = clamp((s.a - steps * 16.0) / IDLE_DIFFUSE_FULL_SAMPLES, 0.0, 1.0);
    out.traced_specular = clamp(steps / 15.0, 0.0, 1.0);
    return out;
}

@fragment
fn fs_ddgi_composite(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let coord = vec2<i32>(clamp(position.xy, vec2<f32>(0.0), frame.screen.xy - vec2<f32>(1.0)));
    let raw = textureLoad(gbuffer_depth, coord, 0);
    if (raw <= 0.0) {
        return vec4<f32>(0.0, 0.0, 0.0, 0.0);
    }
    let normal_rough = textureLoad(gbuffer_normal_rough, coord, 0);
    let normal = normalize(normal_rough.xyz);
    let roughness = clamp(normal_rough.w, 0.0, 1.0);
    var geom_n = oct_decode_comp(textureLoad(gbuffer_geom_normal, coord, 0).xy);
    let world = world_from_depth_comp(position.xy, raw);
    let view = normalize(frame.camera_pos.xyz - world);
    if (dot(geom_n, view) < 0.0) {
        geom_n = -geom_n;
    }
    let albedo_sample = textureLoad(gbuffer_albedo, coord, 0);
    let albedo = albedo_sample.rgb;
    let material_ao = albedo_sample.a;
    let metalness = textureLoad(gbuffer_material, coord, 0).r;
    let occlusion = textureLoad(ao_texture, coord, 0);
    let gtao = mix(1.0, clamp(occlusion.a, 0.0, 1.0), 0.55);
    let ao = clamp(gtao * material_ao, 0.0, 1.0);
    let bent_len = length(occlusion.xyz);
    let bent = select(normal, occlusion.xyz / bent_len, bent_len > 1e-6);

    let idle = idle_diffuse_at(coord);
    var irradiance = idle.irradiance;
    if (idle.confidence < 0.999) {
        irradiance = mix(luz_descoberta(world, normal, geom_n, view, bent), idle.irradiance, idle.confidence);
    }
    // A coleta por raio já enxerga a oclusão do ambiente; sobra só a do próprio material.
    let ao_eff = mix(ao, material_ao, idle.confidence);
    let rough_spec_mix = 1.0 - (1.0 - roughness) * (1.0 - roughness);
    let f0_est = vec3<f32>(0.04) * (1.0 - metalness) + albedo * metalness;
    let rough_spec_gain = mix(0.35, 0.65, smoothstep(0.55, 0.70, roughness));
    // Evita contagem dupla de energia especular quando o reflexo traçado já cobre a faixa de rugosidade.
    let rough_spec = f0_est * (rough_spec_gain * rough_spec_mix * (1.0 - idle.traced_specular));
    // W68: multiplicador global da luz rebatida (`lighting.giIntensity`); 1 = comportamento anterior.
    let gi_scale = ddgi.sky_horizon.w;
    return vec4<f32>((albedo * (1.0 - metalness) + rough_spec) * irradiance * ao_eff * gi_scale, 0.0);
}
