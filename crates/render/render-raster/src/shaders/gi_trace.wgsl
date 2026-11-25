// F5.1: traço do GI em espaço de tela (SPEC-GI-RT-SOMBRAS §2). Espelho linha a linha de
// `gi_trace_cpu.rs`; as constantes abaixo batem com `params.rs` (teste em `tests/shader_validate.rs`).
//
// Pontos de entrada (computes 8×8):
//   1. `cs_hiz_init`: nível 0 da hierarquia = profundidade linear (min = max = linear).
//   2. `cs_hiz_down`: nível l a partir de l − 1 (min da linear mais próxima, max da mais distante, 2×2).
//   3. `cs_trace`: `counts.x` raios cosseno por pixel; saída `rgb` = média das cores dos raios
//      **resolvidos** (dividida pelo número de acertos, não pelos raios) e `a` = confiança (fração
//      resolvida na tela). Céu/sem normal: (0,0,0,1). Cada amostra é limitada a `GI_MAX_RADIANCE`
//      antes de entrar na soma (clamp/firefly).
//
// Travessia: a reta do raio é projetada na tela (`s(u)` linear em `u`, com `1/w` linear em `u`);
// cada passo anda até a borda da célula do nível atual. Se a faixa de profundidade do raio no
// trecho não encosta na faixa [mín, máx + espessura] da célula, nada na célula é atingido: avança
// (e sobe de nível). Se encosta, desce; no nível 0 é um acerto, salvo o pixel de partida.

const GI_THICKNESS_BASE_M: f32 = 0.03;
const GI_THICKNESS_PER_DEPTH: f32 = 0.005;
const GI_ORIGIN_OFFSET_M: f32 = 0.002;
const GI_ORIGIN_OFFSET_PER_DEPTH: f32 = 0.0001;
// spec: ficha W26a §Objetivo (limite de radiância por amostra) — teto por amostra (2× o céu claro e a
// superfície branca ao sol pleno; corta o disco solar e o realce especular do sol). Espelho de `GI_MAX_RADIANCE`.
const GI_MAX_RADIANCE: f32 = 2.0e4;
const GI_FAR_LINEAR_M: f32 = 1.0e30;
const GI_LOCAL_SIZE: u32 = 8u;
const GI_EPS_U: f32 = 1e-5;
const GI_BIG: f32 = 1e30;
const GI_TAU: f32 = 6.28318530717959;

struct GiFrame {
    view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    prev_view_proj: mat4x4<f32>,
    jitter: vec4<f32>,
    depth_ab: vec4<f32>,
    screen: vec4<f32>,
    counts: vec4<u32>,
    seed: vec4<u32>,
    geom: vec4<f32>,
    geom2: vec4<f32>,
};

@group(0) @binding(0) var<uniform> gi: GiFrame;

// Grupo 1 de construção (`cs_hiz_init`, `cs_hiz_down`): entrada e nível de destino.
@group(1) @binding(0) var hiz_src: texture_2d<f32>;
@group(1) @binding(1) var hiz_dst: texture_storage_2d<rgba32float, write>;

// Grupo 1 do traço (`cs_trace`).
@group(1) @binding(2) var depth_raw: texture_2d<f32>;
@group(1) @binding(3) var normal_rough: texture_2d<f32>;
@group(1) @binding(4) var history: texture_2d<f32>;
@group(1) @binding(5) var hiz: texture_2d<f32>;
@group(1) @binding(6) var gi_out: texture_storage_2d<rgba16float, write>;

struct TraceHit {
    hit: bool,
    q: vec2<i32>,
};

struct Reproj {
    ok: bool,
    q: vec2<i32>,
};

fn linear_depth(raw: f32) -> f32 {
    if (raw <= 0.0) {
        return GI_FAR_LINEAR_M;
    }
    return -gi.depth_ab.x / (raw - gi.depth_ab.y);
}

fn thickness_at(z: f32) -> f32 {
    return GI_THICKNESS_BASE_M + GI_THICKNESS_PER_DEPTH * z;
}

// Profundidade do ponto em `u` (parâmetro linear na tela) a partir de `1/w` linear em `u`.
fn depth_at_u(w0: f32, w1: f32, u: f32) -> f32 {
    return 1.0 / ((1.0 - u) / w0 + u / w1);
}

// Posição em pixels (y para baixo) de um ponto de clip.
fn screen_px(c: vec4<f32>) -> vec2<f32> {
    let ndc = c.xy / c.w;
    return vec2<f32>((ndc.x * 0.5 + 0.5) * gi.screen.x, (0.5 - ndc.y * 0.5) * gi.screen.y);
}

// Posição de mundo de um pixel (centro) com profundidade bruta; sem jitter (ver `ao.wgsl`).
fn world_from_pixel(q: vec2<i32>, raw: f32) -> vec3<f32> {
    let uv = (vec2<f32>(q) + vec2<f32>(0.5, 0.5)) * gi.screen.zw;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0) - gi.jitter.xy;
    let w = gi.inv_view_proj * vec4<f32>(ndc, raw, 1.0);
    return w.xyz / w.w;
}

fn ign(p: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y));
}

// Números em [0,1) do raio `k` do pixel `q`: rotação por pixel (IGN) mais sequência R2 e semente do quadro.
fn ray_numbers(q: vec2<i32>, k: u32) -> vec2<f32> {
    let g = ign(vec2<f32>(q));
    let seed = f32(gi.seed.x) * 0.6180339887;
    let kf = f32(k) + 0.5;
    let a = fract(g + kf * 0.7548776662 + seed);
    let b = fract(g * 0.5 + 0.25 + kf * 0.5698402910 + seed * 0.3819660113);
    return vec2<f32>(a, b);
}

// Direção cosseno no hemisfério de `n` (base de Duff et al. 2017, sem ramo).
fn cosine_direction(n: vec3<f32>, uu: vec2<f32>) -> vec3<f32> {
    let sgn = select(-1.0, 1.0, n.z >= 0.0);
    let a = -1.0 / (sgn + n.z);
    let b = n.x * n.y * a;
    let t = vec3<f32>(1.0 + sgn * n.x * n.x * a, sgn * b, -sgn * n.x);
    let bt = vec3<f32>(b, sgn + n.y * n.y * a, -n.y);
    let r = sqrt(uu.x);
    let phi = GI_TAU * uu.y;
    let local = vec3<f32>(r * cos(phi), r * sin(phi), sqrt(max(0.0, 1.0 - uu.x)));
    return normalize(t * local.x + bt * local.y + n * local.z);
}

fn trace_ray(origin: vec3<f32>, dir: vec3<f32>) -> TraceHit {
    var miss: TraceHit;
    let near_w = -gi.depth_ab.x;
    let p1 = origin + dir * gi.geom.x;
    var c0 = gi.view_proj * vec4<f32>(origin, 1.0);
    var c1 = gi.view_proj * vec4<f32>(p1, 1.0);
    if (c0.w <= near_w) {
        return miss;
    }
    if (c1.w < near_w) {
        let t = (c0.w - near_w) / (c0.w - c1.w);
        c1 = mix(c0, c1, t);
    }
    let s0 = screen_px(c0);
    let s1 = screen_px(c1);
    let w0 = c0.w;
    let w1 = c1.w;
    let d = s1 - s0;
    let start_px = vec2<i32>(floor(s0));
    let max_level = i32(gi.counts.w);
    var level = i32(gi.counts.z);
    var u = 0.0;
    var steps = 0u;
    let screen_size = vec2<f32>(gi.screen.xy);
    loop {
        if (steps >= gi.counts.y || u >= 1.0) {
            break;
        }
        steps = steps + 1u;
        let p = s0 + d * u;
        if (p.x < 0.0 || p.y < 0.0 || p.x >= screen_size.x || p.y >= screen_size.y) {
            break;
        }
        let pe = s0 + d * min(u + GI_EPS_U, 1.0);
        let cell_px = f32(1u << u32(level));
        let dims = vec2<i32>(textureDimensions(hiz, level));
        let cc = clamp(vec2<i32>(floor(pe / cell_px)), vec2<i32>(0, 0), dims - vec2<i32>(1, 1));
        let ccf = vec2<f32>(cc);
        var ux = GI_BIG;
        if (d.x > 0.0) {
            ux = ((ccf.x + 1.0) * cell_px - s0.x) / d.x;
        } else if (d.x < 0.0) {
            ux = (ccf.x * cell_px - s0.x) / d.x;
        }
        var uy = GI_BIG;
        if (d.y > 0.0) {
            uy = ((ccf.y + 1.0) * cell_px - s0.y) / d.y;
        } else if (d.y < 0.0) {
            uy = (ccf.y * cell_px - s0.y) / d.y;
        }
        let un = min(max(min(min(ux, uy), 1.0), u + GI_EPS_U), 1.0);
        let za = depth_at_u(w0, w1, u);
        let zb = depth_at_u(w0, w1, un);
        let zmin = min(za, zb);
        let zmax = max(za, zb);
        let hz = textureLoad(hiz, cc, level).rg;
        let overlap = zmax >= hz.r && zmin <= hz.g + thickness_at(hz.g);
        if (overlap) {
            if (level > 0) {
                level = level - 1;
                continue;
            }
            if (all(cc == start_px)) {
                u = un;
                continue;
            }
            // Só acerta face que olha para o raio (dot < 0): evita o raio rasante que "acerta" o próprio piso.
            let nh = textureLoad(normal_rough, cc, 0).xyz;
            if (dot(dir, nh) >= 0.0) {
                u = un;
                continue;
            }
            var hit: TraceHit;
            hit.hit = true;
            hit.q = cc;
            return hit;
        }
        u = un;
        if (level < max_level) {
            level = level + 1;
        }
    }
    return miss;
}

// Pixel do quadro quente onde o ponto do acerto `q` aparecia no quadro anterior (sem jitter).
fn reproject(q: vec2<i32>) -> Reproj {
    var out: Reproj;
    let raw = textureLoad(depth_raw, q, 0).r;
    if (raw <= 0.0) {
        return out;
    }
    let world = world_from_pixel(q, raw);
    let pc = gi.prev_view_proj * vec4<f32>(world, 1.0);
    if (pc.w <= 0.0) {
        return out;
    }
    let p = screen_px(pc);
    let pi = vec2<i32>(floor(p));
    let screen_size = vec2<i32>(gi.screen.xy);
    if (pi.x < 0 || pi.y < 0 || pi.x >= screen_size.x || pi.y >= screen_size.y) {
        return out;
    }
    out.ok = true;
    out.q = pi;
    return out;
}

fn shade_pixel(q: vec2<i32>) -> vec4<f32> {
    let raw = textureLoad(depth_raw, q, 0).r;
    let nr = textureLoad(normal_rough, q, 0).xyz;
    let nl = length(nr);
    if (raw <= 0.0 || nl < 1e-6) {
        return vec4<f32>(0.0, 0.0, 0.0, 1.0);
    }
    let n = nr / nl;
    let lin = linear_depth(raw);
    let origin = world_from_pixel(q, raw) + n * (GI_ORIGIN_OFFSET_M + GI_ORIGIN_OFFSET_PER_DEPTH * lin);
    let rays = gi.counts.x;
    var acc = vec3<f32>(0.0, 0.0, 0.0);
    var hits = 0u;
    for (var k = 0u; k < rays; k = k + 1u) {
        let dir = cosine_direction(n, ray_numbers(q, k));
        let hit = trace_ray(origin, dir);
        if (hit.hit) {
            let rp = reproject(hit.q);
            if (rp.ok) {
                // Clamp/firefly por amostra: uma única leitura do HDR do quadro anterior não pode valer
                // mais que `GI_MAX_RADIANCE` (o disco solar, o realce especular do sol e a média do bloco
                // de 4×4 texels na borda do céu passam disso e viravam pontos/pachos brancos presos no
                // histórico temporal).
                acc = acc + clamp(textureLoad(history, rp.q, 0).rgb, vec3<f32>(0.0), vec3<f32>(GI_MAX_RADIANCE));
                hits = hits + 1u;
            }
        }
    }
    // Média dos raios **resolvidos**: dividir por `rays` (raio que erra contando zero) escalava a
    // irradiância pela taxa de acerto do pixel, que varia de 0 a 1 em poucos texels e deixava manchas
    // escuras de baixa frequência. A confiança `a` continua sendo a fração resolvida, e o F5.2 compõe
    // `a · rgb + (1 − a) · L_bvh` com a cor do miss.
    let inv = 1.0 / max(f32(hits), 1.0);
    return vec4<f32>(acc * inv, f32(hits) / f32(rays));
}

@compute @workgroup_size(GI_LOCAL_SIZE, GI_LOCAL_SIZE)
fn cs_hiz_init(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(hiz_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let q = vec2<i32>(gid.xy);
    let lin = linear_depth(textureLoad(hiz_src, q, 0).r);
    textureStore(hiz_dst, q, vec4<f32>(lin, lin, 0.0, 0.0));
}

@compute @workgroup_size(GI_LOCAL_SIZE, GI_LOCAL_SIZE)
fn cs_hiz_down(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(hiz_dst);
    if (gid.x >= dims.x || gid.y >= dims.y) {
        return;
    }
    let src_dims = vec2<i32>(textureDimensions(hiz_src));
    let base = vec2<i32>(gid.xy) * 2;
    var mn = GI_BIG;
    var mx = 0.0;
    for (var dy = 0; dy < 2; dy = dy + 1) {
        for (var dx = 0; dx < 2; dx = dx + 1) {
            let c = min(base + vec2<i32>(dx, dy), src_dims - vec2<i32>(1, 1));
            let v = textureLoad(hiz_src, c, 0).rg;
            mn = min(mn, v.r);
            mx = max(mx, v.g);
        }
    }
    textureStore(hiz_dst, vec2<i32>(gid.xy), vec4<f32>(mn, mx, 0.0, 0.0));
}

@compute @workgroup_size(GI_LOCAL_SIZE, GI_LOCAL_SIZE)
fn cs_trace(@builtin(global_invocation_id) gid: vec3<u32>) {
    let size = vec2<u32>(u32(gi.screen.x), u32(gi.screen.y));
    if (gid.x >= size.x || gid.y >= size.y) {
        return;
    }
    let q = vec2<i32>(gid.xy);
    textureStore(gi_out, q, shade_pixel(q));
}
