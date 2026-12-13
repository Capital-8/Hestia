// 0.2.9 — céu em camadas: cúmulos baixos (volumétricos, base plana, topos em couve-flor), altocúmulos
// esparsos (laje fina) e cirros altos (lâmina 2D fibrosa e translúcida), com iluminação física
// aproximada (espalhamento múltiplo por oitavas, prata no contraluz, base escura, cor quente no
// pôr do sol) e sombra no chão coerente com as mesmas densidades.
//
// Este arquivo é concatenado DEPOIS de `clouds.wgsl` (usa o uniforme `frame`, o ruído de
// `cloud_noise.wgsl`, `noise2/fbm2`, `shape_value`, `detail_at`, `erode_coverage`, `hg`, `sun_octaves`,
// `powder_factor`, `slab_interval`, `horizon_fade`, `normalize3`). Só é executado com
// `frame.cirrus.z > 0,5` (opcional no projeto; ausente = o céu de antes, intacto).
//
// Campos do uniforme reaproveitados (os `w` livres; o tamanho de 240 B não muda):
//   cirrus.z = modo em camadas (1), cirrus.w = quantidade de altocúmulos (0..1);
//   (sun_light.w, sky_light.w, sky_light_top.w) = razão do sol RGB na altitude dos cirros sobre o sol
//   da laje baixa (o sol alto é mais branco/brilhante com o sol rasante);
//   ground_light.w = ângulo de um pixel/texel em rad (filtro de detalhe por distância).

// fonte: calibração visual 0.2.9 — alturas e escalas das camadas (m).
const LY_CU_SCALE_M: f32 = 4200.0;
const LY_CU_DOMAIN_M: f32 = 5200.0;
const LY_CU_SIGMA: f32 = 0.14;
const LY_ALTO_BASE_M: f32 = 4300.0;
const LY_ALTO_THICK_M: f32 = 500.0;
const LY_ALTO_SIGMA: f32 = 0.030;
const LY_CIRRUS_H_M: f32 = 9500.0;
const LY_SEED_A: u32 = 20241u;
const LY_SEED_B: u32 = 31013u;
const LY_SEED_C: u32 = 4177u;
const LY_SEED_D: u32 = 88771u;
const LY_SEED_E: u32 = 1999u;
const LY_MAX_DISTANCE_M: f32 = 40000.0;
const LY_AMBIENT_GAIN: f32 = 1.4;
// Perspectiva aérea do céu em camadas (m⁻¹): nuvens a 15–30 km se dissolvem na névoa do horizonte.
const LY_AERIAL_EXTINCTION: f32 = 0.000055;
// Fade do horizonte do céu em camadas: sin(7°).
const LY_HORIZON_SIN: f32 = 0.1219;
// Prévia ao vivo (1/4 da resolução, 1/16 dos texels por quadro): marcha de luz mais curta, mesma aparência geral.
var<private> ly_live: bool = false;

fn ly_rot(p: vec2<f32>, c: f32, s: f32) -> vec2<f32> {
    return vec2<f32>(p.x * c - p.y * s, p.x * s + p.y * c);
}

// --- Cúmulos: mapa de cobertura/tipo 2D + volume 3D de forma (Perlin-Worley) erodido por Worley fino ---
//
// Técnica clássica de nuvens volumétricas em tempo real: a cobertura e o tipo vêm de um mapa 2D
// de baixa frequência; a forma 3D é o Perlin-Worley pré-calculado (textura 128³) remapeado pelo seu
// próprio fBm de Worley; um gradiente de altura por tipo dá a base plana e o topo arredondado; a borda
// é erodida pelo Worley de alta frequência (textura 32³) deformado pelo curl. Nada é extrudado em
// coluna: as laterais e o topo nascem do volume 3D (sem paredes retas nem terraços).

// Espessura útil da camada baixa (m): cúmulos reais têm 1–2 km; espessuras menores do projeto ainda valem.
fn ly_thick() -> f32 {
    return max(frame.cloud.y, 2400.0);
}

fn ly_remap(x: f32, lo: f32, hi: f32) -> f32 {
    return clamp((x - lo) / max(hi - lo, 1e-4), 0.0, 1.0);
}

// Mapa de cobertura/tipo em `xy`: (cobertura 0..1, tipo 0 = raso/estrato .. 1 = cúmulo alto).
fn ly_cu_column(xy: vec2<f32>, h_rel: f32, fw: f32) -> vec2<f32> {
    let amount = frame.cloud.z;
    if (amount < 0.02) {
        return vec2<f32>(0.0);
    }
    let unused = h_rel + fw;
    let off = vec2<f32>(frame.cloud_offset.x, frame.cloud_offset.y);
    let q = (xy + off) / LY_CU_SCALE_M;
    let warp = vec2<f32>(noise2(q * 0.9 + vec2<f32>(3.1, 7.7), LY_SEED_C), noise2(q * 0.9 + vec2<f32>(9.3, 1.2), LY_SEED_D)) - vec2<f32>(0.5);
    let qw = q + warp * 0.8;
    let evo = frame.cirrus.y * 0.00004;
    // Peso equilibrado entre a escala grande e a média: a fração de céu coberto fica estável ao longo do dia.
    let m = fbm2(qw * 0.55, LY_SEED_A, 3u) * 0.5 + fbm2(qw * 1.7 + vec2<f32>(5.0 + evo, 2.0 - 0.6 * evo), LY_SEED_B, 3u) * 0.5;
    // Limiar calibrado para cobertura ≈ quantidade; borda larga (o volume 3D recorta o resto).
    // Curva não linear: "poucas" fica esparsa e "parcial"/"manhã" bem cobertas.
    let thr = 0.62 - 0.58 * pow(amount, 1.2);
    let overcast = smoothstep(0.6, 0.95, amount);
    // Teto da cobertura: só o nublado fecha o céu; no resto o volume 3D sempre abre buracos.
    // 0.2.9 — tarde contra o sol (sol entre ~7° e ~34°, fora do poente): bancos mais abertos com céu azul visível.
    let aft = smoothstep(0.12, 0.24, frame.sun_dir.z) * (1.0 - smoothstep(0.44, 0.58, frame.sun_dir.z));
    var cov = ly_remap(m, thr - 0.06 + 0.17 * aft, thr + 0.26 + 0.05 * aft) * 0.80;
    // Nublado: camada contínua (a cobertura só ondula), o volume 3D faz as ondulações da base.
    cov = mix(cov, 0.86 + 0.14 * ly_remap(m, 0.3, 0.7), overcast);
    let t_raw = fbm2(qw * 0.35 + vec2<f32>(1.3, 8.1), LY_SEED_E, 2u);
    // Tipo: de cúmulos rasos a torres (variação grande de tamanho); onde a cobertura é alta a nuvem cresce.
    let typ = clamp(mix(0.15 + 1.0 * ly_remap(t_raw, 0.25, 0.7) * (0.35 + 0.65 * cov), 0.30, overcast), 0.0, 1.0);
    return vec2<f32>(cov, typ);
}

// Gradiente de altura por tipo: base plana (rampa curta), topo arredondado cuja altura cresce com o tipo.
fn ly_height_gradient(hf: f32, typ: f32) -> f32 {
    let top = mix(0.22, 1.0, typ);
    let bottom = smoothstep(0.0, 0.06, hf);
    let crown = 1.0 - smoothstep(top * 0.35, top, hf);
    return bottom * crown;
}

// Densidade dos cúmulos (m⁻¹). `fw` = largura de um pixel (m) na distância do ponto: o detalhe só entra
// quando o pixel o resolve (sem granulado nem serrilhado no horizonte).
fn ly_cu_density(p: vec3<f32>, col: vec2<f32>, fw: f32, fine: bool) -> f32 {
    let hf = (p.z - frame.cloud.x) / ly_thick();
    if (col.x <= 0.0 || hf <= 0.0 || hf >= 1.0) {
        return 0.0;
    }
    let grad = ly_height_gradient(hf, col.y);
    if (grad <= 0.0) {
        return 0.0;
    }
    let off = vec2<f32>(frame.cloud_offset.x, frame.cloud_offset.y);
    let evo_z = fract(frame.cirrus.y * CLOUD_EVOLVE_SHAPE_Z_RATE);
    // Forma: período de 5,2 km (Worley em 8/16/32 células ≈ 650/325/160 m); leve inclinação com a altura
    // (topos empurrados pelo vento) contínua, sem degraus.
    let skew = hf * 260.0;
    let d = vec3<f32>((p.x + off.x + skew) / LY_CU_DOMAIN_M, (p.y + off.y) / LY_CU_DOMAIN_M, p.z / LY_CU_DOMAIN_M + evo_z);
    let s = sample_cloud_shape(d);
    var low = 0.625 * s.g + 0.25 * s.b + 0.125 * s.a;
    var pw = s.r;
    // Segunda oitava da forma (3,1× mais fina, girada): bolhas de ~100–200 m que quebram o aspecto liso.
    if (fw < 200.0) {
        let d2 = vec3<f32>(d.y * 3.1 + 0.37, -d.x * 3.1 + 0.11, d.z * 3.1 + 0.53);
        let s2 = sample_cloud_shape(d2);
        let k = 1.0 - smoothstep(60.0, 200.0, fw);
        pw = mix(pw, 0.62 * s.r + 0.38 * s2.r, k);
        low = mix(low, 0.6 * low + 0.4 * (0.625 * s2.g + 0.25 * s2.b + 0.125 * s2.a), k);
    }
    var base = ly_remap(pw, -(1.0 - low) * 0.9, 1.0);
    // Relevo orgânico na base (sem custo extra): quebra o aspecto chapado olhando de baixo a 45°.
    let base_sculpt = mix(smoothstep(0.0, 0.14, hf + 0.09 * (low - 0.45)), 1.0, smoothstep(0.55, 0.92, frame.cloud.z));
    // Cobertura afinando com a altura (torres mais estreitas que a base).
    let cov = col.x * mix(1.0, 0.82, hf);
    base = ly_remap(base * grad * base_sculpt, 1.0 - cov, 1.0);
    // Contraste: a nuvem real tem borda definida (sem véu fino espalhado).
    base = smoothstep(0.0, 0.30, base) * base;
    if (base <= 0.0) {
        return 0.0;
    }
    if (fine) {
        let vis = 1.0 - smoothstep(45.0, 160.0, fw);
        if (vis > 0.0) {
            let curl = sample_cloud_curl(vec2<f32>(d.x * 2.0, d.y * 2.0 + evo_z));
            let dd = vec3<f32>(d.x * 9.0 + curl.x * 0.35, d.y * 9.0 + curl.y * 0.35, d.z * 9.0 + hf * 0.6);
            let det_s = sample_cloud_detail(dd);
            var det = 0.625 * det_s.r + 0.25 * det_s.g + 0.125 * det_s.b;
            // Terceira escala (3× mais fina) quando a nuvem está perto: couve-flor nítida sem degraus em 2560×1440.
            let vis3 = 1.0 - smoothstep(10.0, 45.0, fw);
            if (vis3 > 0.0) {
                let dd3 = vec3<f32>(dd.y * 3.1 + 0.21, -dd.x * 3.1 + 0.57, dd.z * 3.1 + 0.33);
                let d3 = sample_cloud_detail(dd3);
                det = mix(det, 0.62 * det + 0.38 * (0.625 * d3.r + 0.25 * d3.g + 0.125 * d3.b), vis3);
                let vis4 = 1.0 - smoothstep(2.5, 10.0, fw);
                if (vis4 > 0.0) {
                    let d4 = sample_cloud_detail(vec3<f32>(dd3.y * 2.5 + 0.71, -dd3.x * 2.5 + 0.13, dd3.z * 2.5 + 0.47));
                    det = mix(det, 0.80 * det + 0.20 * (0.625 * d4.r + 0.25 * d4.g + 0.125 * d4.b), vis4);
                }
            }
            // Base: bordas fiapentas (Worley invertido); topo: bolhas (Worley).
            let dm = mix(det, 1.0 - det, clamp(hf * 4.0, 0.0, 1.0));
            let ero = mix(0.48, 0.66, clamp(hf * 2.0, 0.0, 1.0)) + 0.04 * vis3;
            base = ly_remap(base, dm * ero * vis, 1.0);
        }
    }
    return LY_CU_SIGMA * base;
}

// Profundidade ótica até o sol: 6 amostras num cone com passos crescentes + uma amostra longa.
fn ly_cu_light_tau(p: vec3<f32>, sun: vec3<f32>, steps: u32, j: f32) -> f32 {
    if (sun.z <= -0.05) {
        return 0.0;
    }
    let base = frame.cloud.x;
    let top = base + ly_thick();
    let up = select(vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(1.0, 0.0, 0.0), abs(sun.z) > 0.9);
    let ax = normalize(cross(sun, up));
    let ay = cross(sun, ax);
    var tau = 0.0;
    var t = 0.0;
    var step = 30.0;
    let n = max(steps, 3u);
    for (var k = 0u; k < n; k++) {
        let a = (f32(k) + j) * 2.39996;
        let r = step * 0.5 * (f32(k) + j) / f32(n);
        let q = p + sun * (t + step * (0.5 + 0.3 * (j - 0.5))) + (ax * cos(a) + ay * sin(a)) * r;
        if (q.z >= top || q.z < base) {
            break;
        }
        let col = ly_cu_column(vec2<f32>(q.x, q.y), 0.0, 100.0);
        // As duas primeiras amostras usam o detalhe: o relevo de couve-flor faz sombra em si mesmo.
        tau += ly_cu_density(q, col, select(100.0, 20.0, k < 2u), k < 2u) * step;
        t += step;
        step *= 1.55;
    }
    // Amostra longa (sombra das torres vizinhas).
    let qf = p + sun * (t + 900.0);
    if (qf.z < top && qf.z >= base) {
        let col = ly_cu_column(vec2<f32>(qf.x, qf.y), 0.0, 300.0);
        tau += ly_cu_density(qf, col, 300.0, false) * 900.0;
    }
    return tau;
}

// Espalhamento múltiplo do céu em camadas: extinção cai 0,35^i e o espalhamento 0,62^i.
fn ly_sun_octaves(tau: f32, phases: array<vec3<f32>, CLOUD_MS_OCTAVES>) -> vec3<f32> {
    var sum = vec3<f32>(0.0);
    var extinction = 1.0;
    var scatter = 1.0;
    for (var octave = 0u; octave < CLOUD_MS_OCTAVES; octave++) {
        sum += scatter * sun_attenuation(tau * extinction) * phases[octave];
        extinction *= 0.28;
        scatter *= 0.78;
    }
    return sum;
}

// Crepúsculo: o céu do zênite é azul-esverdeado; as nuvens recebem a luz quente/neutra do horizonte.
fn ly_dusk(sky: vec3<f32>) -> vec3<f32> {
    let dusk = 1.0 - smoothstep(0.0, 0.14, frame.sun_dir.z);
    return mix(sky, vec3<f32>(dot(sky, vec3<f32>(0.2126, 0.7152, 0.0722))) * vec3<f32>(1.0, 0.82, 0.7), 0.7 * dusk);
}

// Luz ambiente por altura: a base recebe pouco céu (a própria nuvem o tapa) e o reflexo do chão; o topo
// recebe o céu do zênite inteiro.
fn ly_ambient(p: vec3<f32>, col: vec2<f32>) -> vec3<f32> {
    let hf = clamp((p.z - frame.cloud.x) / ly_thick(), 0.0, 1.0);
    let rel = clamp(hf / max(mix(0.32, 1.0, col.y), 0.1), 0.0, 1.0);
    // Céu sem a dessaturação do crepúsculo: com o sol baixo a sombra da nuvem fica azul-violeta limpa
    // (sem componente verde-ciano que gera manchas oliva ao misturar com a luz direta laranja).
    let low_sun_a = 1.0 - smoothstep(0.0, 0.22, frame.sun_dir.z);
    let sky_mix = mix(frame.sky_light.rgb, frame.sky_light_top.rgb, rel);
    let sky_lum = dot(sky_mix, vec3<f32>(0.2126, 0.7152, 0.0722));
    let sky_dusk = vec3<f32>(sky_lum * 0.88, sky_lum * 0.58, max(sky_mix.b * 1.15, sky_lum * 1.12));
    let sky_raw = mix(sky_mix, sky_dusk, 0.85 * low_sun_a);
    let ground_raw = frame.ground_light.rgb * (1.0 - rel) * 0.5;
    let ground = ground_raw * mix(vec3<f32>(1.0), vec3<f32>(1.25, 0.68, 0.45), low_sun_a);
    // Sob o nublado o céu azul fica tapado: a luz ambiente vira cinza neutro.
    let overcast0 = smoothstep(0.6, 0.95, frame.cloud.z);
    let sky = mix(sky_raw, vec3<f32>(dot(sky_raw, vec3<f32>(0.2126, 0.7152, 0.0722))), 0.8 * overcast0);
    // Auto-oclusão ambiente de base: no nublado e nos cúmulos parciais/poente, núcleos espessos ficam mais
    // escuros que as bordas finas, dando relevo 3D real olhando de baixo a 45°.
    let overcast = smoothstep(0.6, 0.95, frame.cloud.z);
    let thick_above = col.x * (1.0 - rel);
    let partial_occ = (1.0 - overcast) * 0.46 * smoothstep(0.18, 0.85, col.x * (0.35 + 0.65 * col.y) * (1.0 - rel));
    let occ = (1.0 - overcast * 0.55 * smoothstep(0.55, 0.95, thick_above)) * (1.0 - partial_occ);
    let low_sun = 1.0 - smoothstep(-0.02, 0.22, frame.sun_dir.z);
    // Céu do poente (horizonte em brasa) ilumina a base por baixo: coral/âmbar limpo sem excesso de verde.
    let glow = frame.sun_light.rgb * vec3<f32>(1.35, 0.42, 0.22) * 0.026 * low_sun * (0.2 + 0.8 * (1.0 - rel));
    // No poente, sombras um pouco mais profundas para contrastar com as bases em brasa sem lavar a 45°.
    let dusk_depth = mix(1.0, 0.52, low_sun_a * (1.0 - overcast));
    return (LY_AMBIENT_GAIN * CLOUD_AMBIENT * mix(1.0, 1.35, overcast) * (sky * (0.22 + 0.95 * rel * rel) * dusk_depth + ground * 0.55) + glow) * occ;
}

fn ly_footprint(t: f32) -> f32 {
    return max(frame.ground_light.w, 1e-5) * max(t, 1.0);
}

// Marcha dos cúmulos: devolve (radiância, transmitância no w), tau médio e cobertura de referência.
struct LyLayer {
    radiance: vec3<f32>,
    transmittance: f32,
    cov: f32,
    ref_lum: f32,
};

fn ly_march_cumulus(eye: vec3<f32>, dir: vec3<f32>, jitter: f32, phases: array<vec3<f32>, CLOUD_MS_OCTAVES>, mu: f32) -> LyLayer {
    var out = LyLayer(vec3<f32>(0.0), 1.0, 0.0, 0.0);
    let base = frame.cloud.x;
    let thick = ly_thick();
    let sun = normalize3(frame.sun_dir.xyz);
    let interval = slab_interval(eye, dir, base, base + thick, LY_MAX_DISTANCE_M * (1.0 + 1.5 * smoothstep(0.6, 0.95, frame.cloud.z)));
    if (interval.y <= interval.x) {
        return out;
    }
    let light_steps = select(min(frame.march.y, 8u), min(frame.march.y, 5u), ly_live);
    var t = interval.x;
    var first = true;
    var t_sum = 0.0;
    var w_sum = 0.0;
    var col = vec2<f32>(0.0);
    var col_xy = vec2<f32>(1.0e9);
    let max_iters = max(frame.march.x * 8u, 240u);
    var inside = false;
    var backed = false;
    var empty_run = 0u;
    for (var iter = 0u; iter < max_iters; iter++) {
        if (t >= interval.y || out.transmittance < 0.01) {
            break;
        }
        let coarse = select(clamp(t * 0.011, 6.0, 55.0), clamp(t * 0.018, 10.0, 85.0), ly_live);
        // Dentro da nuvem o passo é fino (a superfície não fica em degraus de um passo grosso).
        let step = select(coarse, max(coarse * 0.28, 3.0), inside);
        if (first) {
            t += jitter * coarse;
            first = false;
        }
        let p = eye + dir * t;
        let col_stride = select(18.0, 30.0, ly_live);
        if (distance(vec2<f32>(p.x, p.y), col_xy) > col_stride) {
            col = ly_cu_column(vec2<f32>(p.x, p.y), (p.z - base) / thick, ly_footprint(t));
            col_xy = vec2<f32>(p.x, p.y);
        }
        out.cov = max(out.cov, col.x);
        let hf = (p.z - base) / thick;
        if (col.x <= 0.0 || hf <= 0.0 || hf >= 1.0 || ly_height_gradient(hf, col.y) <= 0.0) {
            inside = false;
            backed = false;
            t += coarse * 2.5;
            continue;
        }
        let rho = ly_cu_density(p, col, ly_footprint(t), true);
        if (rho > 0.0004) {
            if (!inside) {
                inside = true;
                if (!backed) {
                    // Entrou: recua uma fração sorteada do passo grosso (uma vez por entrada) e refina; o
                    // sorteio por pixel espalha a posição da superfície (sem faixas regulares).
                    backed = true;
                    t = max(interval.x, t - coarse * (0.25 + 0.7 * fract(jitter * 5.17 + 0.31)));
                    continue;
                }
            }
            empty_run = 0u;
            // Sol rasante: mantém o feixe rasante dentro da camada (não aponta para fora da base) para os lóbulos
            // inferiores fazerem auto-sombra real entre si (relevo preservado no poente a 45°).
            let low_k = 1.0 - smoothstep(0.0, 0.14, sun.z);
            let hf_l = clamp((p.z - base) / thick, 0.0, 1.0);
            let under = low_k * (1.0 - smoothstep(0.0, 0.35, hf_l));
            let sun_l = normalize3(vec3<f32>(sun.x, sun.y, max(sun.z, 0.035)));
            let tau_sun = 0.52 * ly_cu_light_tau(p, sun_l, light_steps, fract(jitter * 7.31 + f32(iter) * 0.6180339));
            let sun_term = ly_sun_octaves(tau_sun, phases) * powder_factor(rho / LY_CU_SIGMA, mu);
            // Sol baixo: luz direta laranja/vermelha limpa (G baixo para não cruzar para amarelo-oliva).
            let low_sun = 1.0 - smoothstep(-0.02, 0.22, sun.z);
            let tint = mix(vec3<f32>(1.0), mix(vec3<f32>(1.82, 0.68, 0.28), vec3<f32>(2.15, 0.48, 0.20), under), low_sun);
            // 0.2.9 — contra o sol: bordas finas ganham forro prateado intenso + halo suave; miolo espesso mantém relevo.
            let fwd_sharp = pow(max(mu, 0.0), 6.0);
            let fwd_halo = pow(max(mu, 0.0), 2.5);
            let silver = (fwd_sharp * 4.5 + fwd_halo * 1.35) * out.transmittance * exp(-0.40 * tau_sun);
            // O céu em volta do sol é mais claro: lado sombreado contra o sol recebe luz difusa limpa sem chapar.
            let back_amb = 1.0 + 1.8 * max(mu, 0.0) * max(mu, 0.0);
            let under_glow = 1.35 * under * exp(-0.35 * tau_sun);
            let source = sun_term * frame.sun_light.rgb * tint * (1.0 + under_glow + silver) + ly_ambient(p, col) * back_amb;
            let extinction = exp(-rho * step);
            let weight = out.transmittance * (1.0 - extinction);
            out.radiance += source * weight;
            out.transmittance *= extinction;
            t_sum += t * weight;
            w_sum += weight;
        } else if (inside) {
            empty_run += 1u;
            if (empty_run >= 3u) {
                inside = false;
                backed = false;
                empty_run = 0u;
            }
        }
        t += step * (0.8 + 0.4 * fract(jitter * 13.37 + f32(iter) * 0.7548777));
    }
    if (w_sum > 1e-6) {
        let aerial = exp(-(t_sum / w_sum) * LY_AERIAL_EXTINCTION);
        out.radiance *= aerial;
        out.transmittance = 1.0 + (out.transmittance - 1.0) * aerial;
    }
    return out;
}

// --- Altocúmulos: laje fina com cloudlets arredondados e espaços de céu entre eles ---

fn ly_alto_column(xy: vec2<f32>) -> f32 {
    let amount = frame.cirrus.w;
    let off = vec2<f32>(frame.cloud_offset.x + frame.cloud_offset_top.x, frame.cloud_offset.y + frame.cloud_offset_top.y);
    let q = (xy + off) / 14000.0;
    let m = fbm2(q + vec2<f32>(7.0, 3.0), LY_SEED_A ^ 0x51u, 3u);
    let thr = mix(0.70, 0.36, clamp(amount, 0.0, 1.0));
    let c = clamp((m - thr) / 0.22, 0.0, 1.0);
    return c * c * (3.0 - 2.0 * c);
}

fn ly_alto_density(p: vec3<f32>, cov: f32, fw: f32) -> f32 {
    let h = (p.z - LY_ALTO_BASE_M) / LY_ALTO_THICK_M;
    if (cov <= 0.0 || h <= 0.0 || h >= 1.0) {
        return 0.0;
    }
    let off = vec2<f32>(frame.cloud_offset.x + frame.cloud_offset_top.x, frame.cloud_offset.y + frame.cloud_offset_top.y);
    // Mesma técnica dos cúmulos numa laje fina: Perlin-Worley remapeado pelo fBm de Worley, domínio
    // levemente esticado (fileiras suaves), gradiente de altura simétrico e borda erodida pelo Worley fino.
    let xy = ly_rot(vec2<f32>(p.x + off.x, p.y + off.y), 0.9063078, 0.4226183);
    let d = vec3<f32>(xy.x / 3400.0, xy.y / 2600.0, p.z / 3400.0 + fract(frame.cirrus.y * 0.00012));
    let s = sample_cloud_shape(d);
    let low = 0.625 * s.g + 0.25 * s.b + 0.125 * s.a;
    let prof = smoothstep(0.0, 0.3, h) * (1.0 - smoothstep(0.45, 1.0, h));
    var base = ly_remap(s.r, -(1.0 - low), 1.0);
    base = ly_remap(base * prof, 1.0 - cov * 0.85, 1.0);
    if (base <= 0.0) {
        return 0.0;
    }
    let vis = 1.0 - smoothstep(30.0, 140.0, fw);
    if (vis > 0.0) {
        let det_s = sample_cloud_detail(d * 7.0);
        let det = 0.625 * det_s.r + 0.25 * det_s.g + 0.125 * det_s.b;
        base = ly_remap(base, det * 0.45 * vis, 1.0);
    }
    return LY_ALTO_SIGMA * smoothstep(0.0, 0.3, base) * base * 2.0;
}

fn ly_march_alto(eye: vec3<f32>, dir: vec3<f32>, jitter: f32, phases: array<vec3<f32>, CLOUD_MS_OCTAVES>, mu: f32) -> LyLayer {
    var out = LyLayer(vec3<f32>(0.0), 1.0, 0.0, 0.0);
    // Sob nublado fechado a camada média fica escondida pelo teto baixo (sem franja clara no horizonte).
    if (frame.cirrus.w <= 0.001 || frame.cloud.z > 0.8) {
        return out;
    }
    let interval = slab_interval(eye, dir, LY_ALTO_BASE_M, LY_ALTO_BASE_M + LY_ALTO_THICK_M, 70000.0);
    if (interval.y <= interval.x) {
        return out;
    }
    let sun = normalize3(frame.sun_dir.xyz);
    let steps = 14u;
    let dt = (interval.y - interval.x) / f32(steps);
    var t_sum = 0.0;
    var w_sum = 0.0;
    for (var i = 0u; i < steps; i++) {
        if (out.transmittance < 0.01) {
            break;
        }
        let t = interval.x + (f32(i) + jitter) * dt;
        let p = eye + dir * t;
        let cov = ly_alto_column(vec2<f32>(p.x, p.y));
        let rho = ly_alto_density(p, cov, ly_footprint(t));
        if (rho > 0.0003) {
            // Luz: 3 passos até o sol dentro da laje fina.
            var tau_sun = 0.0;
            if (sun.z > 0.02) {
                let to_top = (LY_ALTO_BASE_M + LY_ALTO_THICK_M - p.z) / sun.z;
                let ls = min(to_top, 900.0) / 3.0;
                for (var k = 0u; k < 3u; k++) {
                    let q = p + sun * (f32(k) + 0.5) * ls;
                    tau_sun += ly_alto_density(q, cov, 400.0) * ls;
                }
            }
            let hh = clamp((p.z - LY_ALTO_BASE_M) / LY_ALTO_THICK_M, 0.0, 1.0);
            let sun_term = ly_sun_octaves(tau_sun, phases) * powder_factor(rho / LY_ALTO_SIGMA, mu);
            let low_sun_a = 1.0 - smoothstep(-0.02, 0.22, sun.z);
            let sky_base_a = frame.sky_light_top.rgb;
            let sky_a_lum = dot(sky_base_a, vec3<f32>(0.2126, 0.7152, 0.0722));
            let sky_a_dusk = vec3<f32>(sky_a_lum * 0.90, sky_a_lum * 0.55, max(sky_base_a.b * 1.15, sky_a_lum * 1.12));
            let sky = mix(sky_base_a, sky_a_dusk, 0.8 * low_sun_a) * mix(1.0, 1.25, hh);
            let alto_tint = mix(vec3<f32>(1.0), vec3<f32>(1.95, 0.58, 0.24), low_sun_a * (1.0 - 0.5 * hh));
            let fwd_a = pow(max(mu, 0.0), 4.0);
            let source = sun_term * frame.sun_light.rgb * alto_tint * pow(vec3<f32>(frame.sun_light.w, frame.sky_light.w, frame.sky_light_top.w), vec3<f32>(0.5)) * (1.0 + 2.0 * fwd_a * out.transmittance)
                + (1.0 + 0.9 * max(mu, 0.0) * max(mu, 0.0)) * CLOUD_AMBIENT * (sky * (0.55 + 0.45 * hh) + frame.ground_light.rgb * mix(vec3<f32>(1.0), vec3<f32>(1.3, 0.65, 0.40), low_sun_a) * 0.15 * (1.0 - hh));
            let extinction = exp(-rho * dt);
            let weight = out.transmittance * (1.0 - extinction);
            out.radiance += source * weight;
            out.transmittance *= extinction;
            t_sum += t * weight;
            w_sum += weight;
        }
        out.cov = max(out.cov, cov);
    }
    if (w_sum > 1e-6) {
        let aerial = exp(-(t_sum / w_sum) * CLOUD_AERIAL_EXTINCTION * 0.6);
        out.radiance *= aerial;
        out.transmittance = 1.0 + (out.transmittance - 1.0) * aerial;
    }
    return out;
}

// --- Cirros: lâmina 2D a ~9,5 km, fibrosa (estrias esticadas e curvadas) e translúcida ---

// Fibras do cirro numa orientação fixa (cos, sin): ruído esticado ~4:1 em 3 oitavas, cada uma girada.
fn ly_cirrus_fibers(r2: vec2<f32>, fw: f32, c: f32, sn: f32) -> f32 {
    let rr = ly_rot(r2, c, sn);
    var fib = 0.0;
    var amp = 1.0;
    var norm = 0.0;
    var f = vec2<f32>(rr.x / 4200.0, rr.y / 1000.0);
    // 0.2.9: 5 oitavas (as 2 finas só quando o pixel as resolve): a fibra termina em fiapos, sem borrão.
    for (var o = 0u; o < 5u; o++) {
        let wavelength = 1000.0 / pow(1.9, f32(o));
        if (o >= 3u && fw > 1.6 * wavelength) {
            break;
        }
        let vis = 1.0 - smoothstep(0.5 * wavelength, 1.6 * wavelength, fw);
        let n = noise2(f, LY_SEED_A + o * 977u);
        fib += amp * (vis * n + (1.0 - vis) * 0.5);
        norm += amp;
        f = ly_rot(f, 0.955, 0.296) * vec2<f32>(1.9, 1.95) + vec2<f32>(11.0, 5.0);
        amp *= 0.5;
    }
    return fib / max(norm, 1e-3);
}

// Mechas e penas de cirro: fibras lisas e levemente curvas ao longo do vento (sem espirais nem
// ondulação de impressão digital), contidas suavemente dentro da vizinhança 3×3.
fn ly_cirrus_hooks(r2: vec2<f32>, fw: f32) -> f32 {
    let cell_m = 16000.0;
    let c0 = floor(r2 / cell_m);
    var acc = 0.0;
    let vis = 1.0 - smoothstep(140.0, 480.0, fw);
    let vis2 = 1.0 - smoothstep(35.0, 150.0, fw);
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let c = c0 + vec2<f32>(f32(dx), f32(dy));
            let ci = vec2<i32>(c);
            let h1 = hash_unit(ci.x, ci.y, 1, LY_SEED_D);
            let h2 = hash_unit(ci.x, ci.y, 2, LY_SEED_D);
            let h3 = hash_unit(ci.x, ci.y, 3, LY_SEED_D);
            if (h3 > 0.50) {
                continue;
            }
            let center = (c + vec2<f32>(0.25 + 0.5 * h1, 0.25 + 0.5 * h2)) * cell_m;
            let d = r2 - center;
            let max_r = 5800.0;
            let r = length(d);
            if (r > max_r) {
                continue;
            }
            let env = 1.0 - smoothstep(max_r * 0.45, max_r, r);
            // Orientação alinhada ao fluxo dominante com variação discreta (±20°), sem redemoinhos.
            let ang = (h2 - 0.5) * 0.70;
            let p_rot = ly_rot(d, cos(ang), sin(ang));
            // Curvatura parabólica suave e longa (sem ondas periódicas).
            let bend = (h1 - 0.5) * 420.0;
            let u = p_rot.x / 2600.0;
            let py = p_rot.y - bend * u * u;
            let head = exp(-(u * u + (py / 580.0) * (py / 580.0)));
            let n1 = noise2(vec2<f32>(p_rot.x / 3400.0, py / 130.0), LY_SEED_E + u32(h1 * 97.0));
            let n2 = noise2(vec2<f32>(p_rot.x / 1800.0, py / 58.0) + vec2<f32>(5.0, 3.0), LY_SEED_A + u32(h2 * 83.0));
            let ridge = 1.0 - abs(2.0 * n2 - 1.0);
            let fib = mix(0.45, mix(n1, 0.40 * n1 + 0.60 * ridge * ridge, vis2), vis);
            acc = max(acc, env * head * smoothstep(0.32, 0.78, fib));
        }
    }
    return acc;
}

fn ly_cirrus_tau(dir: vec3<f32>) -> f32 {
    let amount = frame.cirrus.x;
    if (amount <= 0.0 || dir.z <= 0.0) {
        return 0.0;
    }
    let off = vec2<f32>(frame.cloud_offset.x + frame.cloud_offset_cirrus.x, frame.cloud_offset.y + frame.cloud_offset_cirrus.y);
    let dist = LY_CIRRUS_H_M / max(dir.z, 0.012);
    let plane = vec2<f32>(dir.x, dir.y) * dist + off * 1.3;
    // Largura do pixel projetada no plano (esticada pela inclinação).
    let fw = max(frame.ground_light.w, 1e-5) * dist / max(dir.z, 0.05);
    let rp = ly_rot(plane, CIRRUS_ROT_COS, CIRRUS_ROT_SIN);
    // Deformação de domínio suave em grande escala: fibras levemente curvas sem ondas em redemoinho.
    let w1 = vec2<f32>(fbm2(rp / 36000.0 + vec2<f32>(1.7, 9.2), LY_SEED_C ^ 0x77u, 2u), fbm2(rp / 36000.0 + vec2<f32>(6.1, 2.7), LY_SEED_D ^ 0x33u, 2u)) - vec2<f32>(0.5);
    let r1 = rp + w1 * 1500.0;
    let w2 = vec2<f32>(noise2(r1 / 9500.0 + vec2<f32>(4.1, 2.3), LY_SEED_A ^ 0x19u), noise2(r1 / 9500.0 + vec2<f32>(8.8, 5.3), LY_SEED_B ^ 0x6du)) - vec2<f32>(0.5);
    let r2 = r1 + w2 * 140.0;
    // Manchas (presença controlada pela quantidade) com borda longa e difusa.
    let band = fbm2(r1 / 26000.0 + vec2<f32>(3.3, 5.5), LY_SEED_E ^ 0x11u, 3u);
    let thr = mix(0.80, 0.30, clamp(amount, 0.0, 1.0));
    // 0.2.9 — bordas que se desfazem em tufos e fiapos (ruído isotrópico em 3 escalas, só quando o pixel o
    // resolve): sem a borda longa e lisa que parecia borrão de movimento.
    let visf = 1.0 - smoothstep(40.0, 200.0, fw);
    let brk = fbm2(r2 / 300.0 + vec2<f32>(2.3, 7.1), LY_SEED_A ^ 0x55u, 3u);
    let blob = smoothstep(thr, thr + 0.22, band + (brk - 0.5) * 0.12 * visf);
    if (band < thr - 0.12) {
        return 0.0;
    }
    // Rumo das fibras: duas orientações fixas misturadas por um ruído lento (girar o domínio por um ângulo
    // variável em torno da origem esticaria as fibras sem limite longe dela).
    let mixw = smoothstep(0.35, 0.65, fbm2(r1 / 40000.0 + vec2<f32>(0.3, 0.9), LY_SEED_C, 2u));
    let fa = ly_cirrus_fibers(r2, fw, 1.0, 0.0);
    let fb = ly_cirrus_fibers(r2, fw, 0.6216, 0.7833);
    let fib = mix(fa, fb, mixw);
    let strands = smoothstep(0.45, 0.70, fib) * mix(1.0, 0.35 + 0.65 * smoothstep(0.30, 0.62, brk), 0.6 * visf);
    // Tufos (cabeças das vírgulas) e falhas ao longo da fibra.
    let tuft = fbm2(r2 / 3600.0 + vec2<f32>(8.0, 1.0), LY_SEED_B ^ 0x2du, 3u);
    let gaps = smoothstep(0.38, 0.72, tuft);
    let veil = 0.012 + 0.04 * amount;
    let hooks = ly_cirrus_hooks(r2, fw) * smoothstep(thr - 0.12, thr + 0.1, band);
    return (blob * (veil + 0.65 * (0.2 + 0.8 * strands) * gaps) + 1.1 * hooks) * (0.7 + 1.0 * amount);
}

fn ly_cirrus_result(dir: vec3<f32>, phases: array<vec3<f32>, CLOUD_MS_OCTAVES>) -> RayResult {
    let tau = ly_cirrus_tau(dir);
    if (tau <= 0.0) {
        return RayResult(vec3<f32>(0.0), 1.0, 0.0, 0.0, 0.0, 0.0);
    }
    let ratio = vec3<f32>(frame.sun_light.w, frame.sky_light.w, frame.sky_light_top.w);
    let sun_light = sun_octaves(0.002, phases);
    // Gelo: dispersão quase só para a frente, mas fina o bastante para brilhar de todo lado.
    // Sol baixo: o gelo alto recebe o sol avermelhado/laranja pela atmosfera (sem tom oliva/pálido).
    let low_sun = 1.0 - smoothstep(0.0, 0.24, frame.sun_dir.z);
    let tint = mix(vec3<f32>(1.0), vec3<f32>(1.88, 0.62, 0.34), low_sun);
    let sky_ci_lum = dot(frame.sky_light_top.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let sky_ci = mix(frame.sky_light_top.rgb, vec3<f32>(sky_ci_lum * 0.95, sky_ci_lum * 0.56, max(frame.sky_light_top.b, sky_ci_lum * 1.12)), 0.8 * low_sun);
    let source = sun_light * frame.sun_light.rgb * ratio * 1.75 * tint + CLOUD_AMBIENT * sky_ci * 1.7;
    let t = exp(-tau);
    return RayResult(source * (1.0 - t), t, 0.0, tau, 0.0, 0.0);
}

fn march_layers(eye: vec3<f32>, dir: vec3<f32>, jitter: f32) -> RayResult {
    let sun = normalize3(frame.sun_dir.xyz);
    let mu = dot(dir, sun);
    var phases: array<vec3<f32>, CLOUD_MS_OCTAVES>;
    for (var octave = 0u; octave < CLOUD_MS_OCTAVES; octave++) {
        phases[octave] = phase_octave(mu, octave);
    }
    var out = RayResult(vec3<f32>(0.0), 1.0, 0.0, 0.0, 0.0, 0.0);
    if (dir.z <= 0.0) {
        return out;
    }
    let fade = smooth_ramp(clamp(dir.z / LY_HORIZON_SIN, 0.0, 1.0));
    let cu = ly_march_cumulus(eye, dir, jitter, phases, mu);
    let al = ly_march_alto(eye, dir, fract(jitter * 7.13 + 0.37), phases, mu);
    let ci = ly_cirrus_result(dir, phases);
    // Ordem de baixo para cima: cúmulos, altocúmulos, cirros.
    out.radiance = cu.radiance + cu.transmittance * (al.radiance + al.transmittance * ci.radiance);
    out.transmittance = cu.transmittance * al.transmittance * ci.transmittance;
    out.cumulus_tau = -log(max(mix(1.0, cu.transmittance * al.transmittance, fade), 1e-4));
    out.cirrus_tau = ci.cirrus_tau * fade;
    out.base_cov = clamp(max(cu.cov, al.cov * 0.7), 0.0, 1.0) * fade;
    if (fade > 0.001) {
        let mid_p = vec3<f32>(0.0, 0.0, frame.cloud.x + 0.5 * ly_thick());
        let ref_rgb = frame.sun_light.rgb * 0.15 + ly_ambient(mid_p, vec2<f32>(1.0, 1.0));
        out.ref_lum = (0.2126 * ref_rgb.r + 0.7152 * ref_rgb.g + 0.0722 * ref_rgb.b) * fade;
    }
    // 0.2.9 — olhando para cima (~45°): saturação e relevo suaves sem recorte duro de canal (evita
    // manchas verde-oliva e posterização em alta resolução).
    let up_k = smoothstep(0.25, 0.75, dir.z) * (1.0 - smoothstep(0.6, 0.95, frame.cloud.z));
    if (up_k > 0.0) {
        let lum = dot(out.radiance, vec3<f32>(0.2126, 0.7152, 0.0722));
        if (lum > 1e-6) {
            let low = 1.0 - smoothstep(-0.02, 0.22, sun.z);
            let sat = 1.0 + up_k * (0.08 + 0.38 * low);
            let grey = vec3<f32>(lum);
            let min_c = min(out.radiance.r, min(out.radiance.g, out.radiance.b));
            // Limita o ganho de saturação para nenhum canal bater em zero abruptamente.
            let max_sat = select(sat, min(sat, lum / max(lum - min_c, 1e-5)), min_c < lum);
            out.radiance = grey + (out.radiance - grey) * max_sat;
        }
    }
    out.radiance *= fade;
    out.transmittance = mix(1.0, out.transmittance, fade);
    if (out.radiance.x != out.radiance.x || out.radiance.y != out.radiance.y || out.radiance.z != out.radiance.z || out.transmittance != out.transmittance) {
        out.radiance = vec3<f32>(3000.0, 0.0, 0.0);
        out.transmittance = 0.0;
    }
    return out;
}

// Sombra no chão: cúmulos (marcha curta no feixe do sol), altocúmulos e cirros num produto só.
fn ly_shadow_at(point: vec3<f32>, sun: vec3<f32>) -> f32 {
    if (sun.z <= 0.02) {
        return 1.0;
    }
    var tau = 0.0;
    let base = frame.cloud.x;
    let top = base + ly_thick();
    let iv = slab_interval(point, sun, base, top, 60000.0);
    if (iv.y > iv.x) {
        let n = 28u;
        let dt = (iv.y - iv.x) / f32(n);
        for (var i = 0u; i < n; i++) {
            let q = point + sun * (iv.x + (f32(i) + 0.5) * dt);
            let col = ly_cu_column(vec2<f32>(q.x, q.y), 0.0, 150.0);
            tau += ly_cu_density(q, col, 120.0, false) * dt;
        }
    }
    if (frame.cirrus.w > 0.001) {
        let iva = slab_interval(point, sun, LY_ALTO_BASE_M, LY_ALTO_BASE_M + LY_ALTO_THICK_M, 90000.0);
        if (iva.y > iva.x) {
            let n = 6u;
            let dt = (iva.y - iva.x) / f32(n);
            for (var i = 0u; i < n; i++) {
                let q = point + sun * (iva.x + (f32(i) + 0.5) * dt);
                tau += ly_alto_density(q, ly_alto_column(vec2<f32>(q.x, q.y)), 150.0) * dt;
            }
        }
    }
    tau += ly_cirrus_tau(sun) * 0.5;
    return clamp(exp(-tau), 0.0, 1.0);
}
