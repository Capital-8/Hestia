// W69: arredondamento de arestas no shader (bevel estilo Enscape), sem mudar a geometria.
//
// Para cada pixel o passe lê a normal geométrica (`gbuffer.geomNormal`), a normal de sombreamento
// (`gbuffer.normalRough`) e a profundidade reverse-Z. Um anel de 8 direções é amostrado no raio do
// chanfro, que vem do raio em metros e da profundidade linear (`raio · focal_px / z`). A amostra só
// entra quando a normal geométrica muda (aresta viva) e a diferença de profundidade fica dentro do
// gate do próprio chanfro; fundo/silhueta e objetos atrás do gate são rejeitados (sem halo). A
// normal de sombreamento final é a média ponderada das normais aceitas, curvando a iluminação perto
// da aresta.
//
// Saída: `Rgba16Float` com a normal de sombreamento curvada em `xyz` e a confiança em `w`
// (`soma dos pesos / 8`, 0 = normal copiada). O consumidor é o `fs_direct`/`fs_ambient` do
// `screen.wgsl` (grupo 1, binding 8); o grafo só dispatcha com o efeito ligado — desligado, o
// binding aponta para a própria `gbuffer.normalRough`.
//
// Determinismo/TAA: direções fixas, sem ruído e sem tempo; o mesmo GBuffer produz o mesmo resultado.
// Custo: um dispatch `ceil(w/8) × ceil(h/8)` com 8 amostras por pixel (orçamento de 0,7 ms a
// 1280×720, medido na janela de GPU).
//
// Espelho CPU com valores literais: `render_raster::edges_cpu`.

struct EdgesParams {
    // x: raio em metros, y: focal em pixels, z: 1 = ligado (0 copia a normal), w: 0.
    info: vec4<f32>,
    // x, y: (a, b) de `z_view = a / (d − b)` do reverse-Z; z, w: 0.
    depth: vec4<f32>,
    // x: largura, y: altura; zw: 0.
    size: vec4<u32>,
};

@group(0) @binding(0) var<uniform> params: EdgesParams;
@group(0) @binding(1) var gbuffer_normal_rough: texture_2d<f32>;
@group(0) @binding(2) var gbuffer_geom_normal: texture_2d<f32>;
@group(0) @binding(3) var gbuffer_depth: texture_depth_2d;
@group(0) @binding(4) var edges_out: texture_storage_2d<rgba16float, write>;

// spec: ficha W69 §Objetivo — teto do raio em pixels (`params.rs::EDGES_RADIUS_MAX_PX`).
const EDGES_RADIUS_MAX_PX: f32 = 24.0;
// spec: ficha W69 §Objetivo — abaixo de meio pixel não há footprint (`params.rs::EDGES_MIN_RADIUS_PX`).
const EDGES_MIN_RADIUS_PX: f32 = 0.5;
// spec: ficha W69 §Objetivo — direções fixas do anel (`params.rs::EDGES_TAPS`).
const EDGES_TAPS: u32 = 8u;
// spec: ficha W69 §Objetivo — limiar de silhueta (`params.rs::EDGES_DEPTH_RADIUS_FACTOR`).
const EDGES_DEPTH_RADIUS_FACTOR: f32 = 4.0;
// spec: ficha W69 §Objetivo — folga relativa de profundidade (`params.rs::EDGES_DEPTH_RELATIVE_EPS`).
const EDGES_DEPTH_RELATIVE_EPS: f32 = 0.005;
// spec: ficha W69 §Objetivo — descontinuidade mínima de normal (`params.rs::EDGES_NORMAL_MIN_DN`).
const EDGES_NORMAL_MIN_DN: f32 = 0.015192;
// spec: ficha W69 §Objetivo — descontinuidade saturada de normal (`params.rs::EDGES_NORMAL_FULL_DN`).
const EDGES_NORMAL_FULL_DN: f32 = 0.292893;
// spec: ficha W69 §Objetivo — início do fade do gate de profundidade (`params.rs::EDGES_DEPTH_FADE_START`).
const EDGES_DEPTH_FADE_START: f32 = 0.5;
// spec: ficha W69 §Objetivo — intensidade da mistura (`params.rs::EDGES_BLEND_STRENGTH`).
const EDGES_BLEND_STRENGTH: f32 = 1.0;
// spec: ficha W69 §Objetivo — soma mínima de pesos (`params.rs::EDGES_WEIGHT_EPS`).
const EDGES_WEIGHT_EPS: f32 = 0.0001;
// Estrutural: lado do grupo de trabalho (espelho de `params.rs::EDGES_LOCAL_SIZE`).
const EDGES_LOCAL_SIZE: u32 = 8;

fn linear_depth(depth: f32) -> f32 {
    // z_view = a / (d − b); distância positiva é −z_view (SPEC-CAMERA §4.3).
    let denominator = depth - params.depth.y;
    if (abs(denominator) < 1e-8) {
        return 1e30;
    }
    return -params.depth.x / denominator;
}

fn sign_not_zero(v: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(select(-1.0, 1.0, v.x >= 0.0), select(-1.0, 1.0, v.y >= 0.0));
}

fn oct_decode(e: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) {
        let folded = (vec2<f32>(1.0) - abs(n.yx)) * sign_not_zero(n.xy);
        n = vec3<f32>(folded, n.z);
    }
    return normalize(n);
}

fn edge_radius_px(radius_m: f32, z: f32) -> f32 {
    if (radius_m <= 0.0 || z <= 0.0 || params.info.y <= 0.0) {
        return 0.0;
    }
    return clamp(radius_m * params.info.y / z, 0.0, EDGES_RADIUS_MAX_PX);
}

fn depth_gate_m(radius_m: f32, z: f32) -> f32 {
    return max(EDGES_DEPTH_RADIUS_FACTOR * radius_m, z * EDGES_DEPTH_RELATIVE_EPS);
}

fn depth_weight(center_depth: f32, neighbor_depth: f32, gate_m: f32) -> f32 {
    if (neighbor_depth <= 0.0 || gate_m <= 0.0) {
        return 0.0;
    }
    let delta = abs(neighbor_depth - center_depth);
    return 1.0 - smoothstep(EDGES_DEPTH_FADE_START * gate_m, gate_m, delta);
}

fn is_silhouette(center_depth: f32, neighbor_depth: f32, gate_m: f32) -> bool {
    if (neighbor_depth <= 0.0 || gate_m <= 0.0) {
        return true;
    }
    return abs(neighbor_depth - center_depth) > gate_m;
}

fn normal_weight(center_geom: vec3<f32>, neighbor_geom: vec3<f32>) -> f32 {
    let dn = 1.0 - dot(center_geom, neighbor_geom);
    return smoothstep(EDGES_NORMAL_MIN_DN, EDGES_NORMAL_FULL_DN, dn);
}

fn load_shading_normal(coord: vec2<i32>) -> vec3<f32> {
    let raw = textureLoad(gbuffer_normal_rough, coord, 0).xyz;
    if (dot(raw, raw) > 1e-8) {
        return normalize(raw);
    }
    return vec3<f32>(0.0, 0.0, 1.0);
}

@compute @workgroup_size(8, 8, 1)
fn cs_edges(@builtin(global_invocation_id) gid: vec3<u32>) {
    let size = vec2<i32>(i32(params.size.x), i32(params.size.y));
    let pixel = vec2<i32>(gid.xy);
    if (any(pixel >= size)) {
        return;
    }

    var out_normal = load_shading_normal(pixel);
    var weight = 0.0;
    let depth = textureLoad(gbuffer_depth, pixel, 0);

    // Desligado ou céu: copia a normal do centro (imagem idêntica ao caminho sem o passe).
    if (params.info.z > 0.5 && depth > 0.0) {
        let z = linear_depth(depth);
        let radius_px = edge_radius_px(params.info.x, z);
        if (radius_px >= EDGES_MIN_RADIUS_PX) {
            let gate = depth_gate_m(params.info.x, z);
            let center_geom = oct_decode(textureLoad(gbuffer_geom_normal, pixel, 0).xy);
            let last = size - vec2<i32>(1);
            var sum_w = 0.0;
            var sum_n = vec3<f32>(0.0);
            for (var i = 0u; i < EDGES_TAPS; i = i + 1u) {
                let angle = 6.283185307179586 * f32(i) / f32(EDGES_TAPS);
                let direction = vec2<f32>(cos(angle), sin(angle));
                let q = clamp(pixel + vec2<i32>(round(direction * radius_px)), vec2<i32>(0), last);
                if (all(q == pixel)) {
                    continue;
                }
                let neighbor_depth_raw = textureLoad(gbuffer_depth, q, 0);
                if (neighbor_depth_raw <= 0.0) {
                    continue;
                }
                let neighbor_depth = linear_depth(neighbor_depth_raw);
                if (is_silhouette(z, neighbor_depth, gate)) {
                    continue;
                }
                let dw = depth_weight(z, neighbor_depth, gate);
                if (dw <= 0.0) {
                    continue;
                }
                let neighbor_geom = oct_decode(textureLoad(gbuffer_geom_normal, q, 0).xy);
                let nw = normal_weight(center_geom, neighbor_geom);
                if (nw <= 0.0) {
                    continue;
                }
                let w = nw * dw;
                sum_w += w;
                sum_n += load_shading_normal(q) * w;
            }
            if (sum_w > EDGES_WEIGHT_EPS) {
                let mean = normalize(sum_n);
                out_normal = normalize(mix(out_normal, mean, EDGES_BLEND_STRENGTH));
                weight = clamp(sum_w / f32(EDGES_TAPS), 0.0, 1.0);
            }
        }
    }

    textureStore(edges_out, pixel, vec4<f32>(out_normal, weight));
}
