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

// Regime contínuo de nuvens no céu em camadas (reutiliza `cloud_regime_at`/`regime_weights` de `clouds.wgsl`).
fn ly_cu_regime(xy: vec2<f32>) -> vec2<f32> {
    let off = vec2<f32>(frame.cloud_offset.x, frame.cloud_offset.y);
    return cloud_regime_at(vec3<f32>(xy.x, xy.y, frame.cloud.x), off);
}

// Mapa de cobertura/tipo/regime em `xy`: (cobertura 0..1, tipo 0..1, regime 0..1, fray 0..1).
fn ly_cu_column_ext(xy: vec2<f32>, h_rel: f32, fw: f32) -> vec4<f32> {
    let amount = frame.cloud.z;
    if (amount < 0.02) {
        return vec4<f32>(0.0);
    }
    let unused = h_rel + fw;
    let off = vec2<f32>(frame.cloud_offset.x, frame.cloud_offset.y);
    let q = (xy + off) / LY_CU_SCALE_M;
    let warp = vec2<f32>(noise2(q * 0.9 + vec2<f32>(3.1, 7.7), LY_SEED_C), noise2(q * 0.9 + vec2<f32>(9.3, 1.2), LY_SEED_D)) - vec2<f32>(0.5);
    let qw = q + warp * 0.8;
    let evo = frame.cirrus.y * 0.00004;
    let m = fbm2(qw * 0.55, LY_SEED_A, 3u) * 0.5 + fbm2(qw * 1.7 + vec2<f32>(5.0 + evo, 2.0 - 0.6 * evo), LY_SEED_B, 3u) * 0.5;
    let wisp = clamp(frame.cloud_offset_cirrus.z, 0.0, 1.0);
    var eff_amount = amount;
    var regime_typ_bias = 0.0;
    var reg = vec2<f32>(0.0);
    if (wisp > 0.0) {
        reg = ly_cu_regime(xy);
        let rw = regime_weights(reg.x);
        let overcast_damp = 1.0 - 0.90 * smoothstep(0.68, 0.90, amount);
        let spread = wisp * (0.40 * rw.w + 0.14 * rw.z) * overcast_damp;
        eff_amount = clamp(amount * (1.0 + spread * (1.0 - 0.5 * amount)), 0.0, 1.0);
        regime_typ_bias = wisp * (-0.30 * rw.z - 0.16 * rw.y + 0.12 * rw.x) * overcast_damp;
    }
    let thr = 0.62 - 0.58 * pow(eff_amount, 1.2);
    let overcast = smoothstep(0.6, 0.95, amount);
    let aft = smoothstep(0.12, 0.24, frame.sun_dir.z) * (1.0 - smoothstep(0.44, 0.58, frame.sun_dir.z));
    var cov = ly_remap(m, thr - 0.06 + 0.05 * aft, thr + 0.26 + 0.02 * aft) * 0.80;
    cov = mix(cov, 0.91 + 0.09 * ly_remap(m, 0.25, 0.75), overcast);
    let t_raw = fbm2(qw * 0.35 + vec2<f32>(1.3, 8.1), LY_SEED_E, 2u);
    let ov_typ = mix(0.32, 0.96, ly_remap(0.55 * m + 0.45 * t_raw, 0.28, 0.74));
    let typ = clamp(mix(0.15 + 1.0 * ly_remap(t_raw, 0.25, 0.7) * (0.35 + 0.65 * cov) + regime_typ_bias, ov_typ, overcast), 0.0, 1.0);
    return vec4<f32>(cov, typ, reg.x, reg.y);
}

fn ly_cu_column(xy: vec2<f32>, h_rel: f32, fw: f32) -> vec2<f32> {
    return ly_cu_column_ext(xy, h_rel, fw).xy;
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
fn ly_cu_density_ext(p: vec3<f32>, col_ext: vec4<f32>, fw: f32, fine: bool) -> f32 {
    let col = col_ext.xy;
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
    // Segunda oitava da forma (3,1× mais fina, girada): bolhas de ~100–200 m para couve-flor em torre.
    if (fw < 200.0) {
        let d2 = vec3<f32>(d.y * 3.1 + 0.37, -d.x * 3.1 + 0.11, d.z * 3.1 + 0.53);
        let s2 = sample_cloud_shape(d2);
        let k = 1.0 - smoothstep(60.0, 200.0, fw);
        pw = mix(pw, 0.42 * s.r + 0.58 * s2.r, k);
        low = mix(low, 0.42 * low + 0.58 * (0.625 * s2.g + 0.25 * s2.b + 0.125 * s2.a), k);
    }
    var base = ly_remap(pw, -(1.0 - low) * 0.9, 1.0);
    // Relevo orgânico na base (lóbulos em couve-flor visíveis de baixo a 45° tanto em cúmulos quanto no nublado).
    let overcast = smoothstep(0.6, 0.95, frame.cloud.z);
    let clear_sculpt = smoothstep(0.0, 0.20, hf + 0.22 * (low - 0.42));
    let ov_sculpt = smoothstep(0.0, 0.16, hf + 0.14 * (low - 0.42));
    let base_sculpt = mix(clear_sculpt, ov_sculpt, overcast);
    // Cobertura afinando com a altura (torres mais estreitas que a base).
    let cov = col.x * mix(1.0, 0.82, hf);
    base = ly_remap(base * grad * base_sculpt, 1.0 - cov, 1.0);
    let wisp = clamp(frame.cloud_offset_cirrus.z, 0.0, 1.0);
    var sigma_scale = 1.0;
    var w_smoky = 0.0;
    var w_lacy = 0.0;
    var fray = 0.0;
    if (wisp <= 0.0) {
        // Via legada bit a bit: borda definida (sem véu fino espalhado).
        base = smoothstep(0.0, 0.30, base) * base;
    } else {
        let rw = regime_weights(col_ext.z);
        w_smoky = rw.w;
        w_lacy = rw.y;
        fray = col_ext.w;
        let ov_damp = 1.0 - 0.90 * smoothstep(0.68, 0.90, frame.cloud.z);
        let sharp_base = smoothstep(0.0, 0.30, base) * base;
        let wispy_base = pow(max(base, 0.0), 0.72) * 0.55;
        base = mix(sharp_base, wispy_base, wisp * clamp(w_smoky + 0.55 * w_lacy, 0.0, 1.0) * ov_damp);
        let raw_sigma = rw.x + 0.36 * rw.y + 0.16 * rw.z + 0.042 * rw.w;
        let damped_sigma = mix(raw_sigma, 1.0, 1.0 - ov_damp);
        sigma_scale = mix(1.0, damped_sigma, wisp);
    }
    if (base <= 0.0) {
        return 0.0;
    }
    if (fine) {
        let vis = 1.0 - smoothstep(45.0, 160.0, fw);
        if (vis > 0.0) {
            let curl = sample_cloud_curl(vec2<f32>(d.x * 2.0, d.y * 2.0 + evo_z));
            let curl_amp = 0.12 * (1.0 + wisp * (0.65 * w_smoky + 0.30 * w_lacy + 0.35 * fray));
            let dd = vec3<f32>(d.x * 9.0 + curl.x * curl_amp, d.y * 9.0 + curl.y * curl_amp, d.z * 9.0 + hf * 0.6);
            let det_s = sample_cloud_detail(dd);
            var det = 0.625 * det_s.r + 0.25 * det_s.g + 0.125 * det_s.b;
            // Terceira e quarta escalas para couve-flor em torre cheia de lóbulos nítidos em 45°.
            let vis3 = 1.0 - smoothstep(10.0, 45.0, fw);
            if (vis3 > 0.0) {
                let dd3 = vec3<f32>(dd.y * 3.1 + 0.21, -dd.x * 3.1 + 0.57, dd.z * 3.1 + 0.33);
                let d3 = sample_cloud_detail(dd3);
                det = mix(det, 0.48 * det + 0.52 * (0.625 * d3.r + 0.25 * d3.g + 0.125 * d3.b), vis3);
            }
            let dm = 1.0 - det;
            let extra_ero = wisp * (0.16 * w_smoky + 0.10 * w_lacy + 0.14 * fray * (1.0 - smoothstep(0.15, 0.65, base)));
            let ero = mix(0.46, 0.62, clamp(hf * 2.0, 0.0, 1.0)) + 0.08 * vis3 + extra_ero;
            let edge_ero = 1.0 - 0.58 * smoothstep(0.32, 0.80, base);
            base = ly_remap(base, dm * ero * edge_ero * vis, 1.0);
            if (cloud_capture_detail && fw < 25.0) {
                let vis4 = (1.0 - smoothstep(2.5, 16.0, fw)) * smoothstep(0.05, 0.35, base) * (1.0 - smoothstep(0.35, 0.72, base));
                if (vis4 > 0.005) {
                    let dd4 = vec3<f32>(dd.x * 2.2 + 0.41, dd.y * 2.2 - 0.29, dd.z * 2.2 + 0.73);
                    let d4 = sample_cloud_detail(dd4);
                    let hf4 = (0.625 * d4.r + 0.25 * d4.g + 0.125 * d4.b) - 0.5;
                    base = clamp(base + hf4 * 0.13 * vis4, 0.0, 1.0);
                }
            }
        }
    }
    return LY_CU_SIGMA * sigma_scale * base;
}

fn ly_cu_density(p: vec3<f32>, col: vec2<f32>, fw: f32, fine: bool) -> f32 {
    let wisp = clamp(frame.cloud_offset_cirrus.z, 0.0, 1.0);
    let reg = select(vec2<f32>(0.0), ly_cu_regime(vec2<f32>(p.x, p.y)), wisp > 0.0);
    return ly_cu_density_ext(p, vec4<f32>(col.x, col.y, reg.x, reg.y), fw, fine);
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
    var step = select(14.0, 26.0, ly_live);
    let growth = select(1.75, 2.15, ly_live);
    let n = select(min(max(steps, 3u), 6u), min(max(steps, 3u), 4u), ly_live);
    let j_eff = select(j, 0.5, ly_live);
    for (var k = 0u; k < n; k++) {
        let a = (f32(k) + j_eff) * 2.39996;
        let r = step * 0.5 * (f32(k) + j_eff) / f32(n);
        let q_axis = p + sun * (t + step * (0.5 + 0.3 * (j_eff - 0.5)));
        if (q_axis.z >= top || q_axis.z < base) {
            break;
        }
        var q = q_axis + (ax * cos(a) + ay * sin(a)) * r;
        q.z = clamp(q.z, base + 2.0, top - 2.0);
        let col = ly_cu_column(vec2<f32>(q.x, q.y), 0.0, select(100.0, 260.0, ly_live));
        // Na captura, só a primeira amostra usa o detalhe; na prévia ao vivo pula curl/detalhe na luz.
        let use_fine = !ly_live && (k == 0u);
        let sample_fw = select(select(100.0, 20.0, k == 0u), 260.0, ly_live);
        tau += ly_cu_density(q, col, sample_fw, use_fine) * step;
        if (tau > 5.0) {
            break;
        }
        t += step;
        step *= growth;
    }
    // Amostra longa (sombra das torres vizinhas); na prévia cobre 480 m contíguos sem ponto cego.
    if (!ly_live || tau < 3.5) {
        let far_dist = select(900.0, 820.0, ly_live);
        var qf = p + sun * (t + far_dist);
        if (qf.z < top && qf.z >= base) {
            qf.z = clamp(qf.z, base + 2.0, top - 2.0);
            let col = ly_cu_column(vec2<f32>(qf.x, qf.y), 0.0, 300.0);
            tau += ly_cu_density(qf, col, 300.0, false) * far_dist;
        }
    }
    return tau;
}

// Espalhamento múltiplo do céu em camadas: cúmulos diurnos limpos têm albedo ~1 (espalhamento alto),
// enquanto nuvens contra o sol e bases do poente concentram luz só perto da superfície iluminada.
fn ly_sun_octaves(tau: f32, phases: array<vec3<f32>, CLOUD_MS_OCTAVES>) -> vec3<f32> {
    var sum = vec3<f32>(0.0);
    var extinction = 1.0;
    var scatter = 1.0;
    for (var octave = 0u; octave < CLOUD_MS_OCTAVES; octave++) {
        sum += scatter * sun_attenuation(tau * extinction) * phases[octave];
        extinction *= 0.34;
        scatter *= 0.72;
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
    // Crepúsculo/poente: aquece o ambiente das sombras das nuvens (R bem acima de G e sem matar a luminância),
    // evitando que nuvens escuras no HDR caiam para cinza-amarelado/oliva após o tonemap.
    let overcast = smoothstep(0.6, 0.95, frame.cloud.z);
    let moon_night = 1.0 - smoothstep(2.0, 15.0, dot(frame.sun_light.rgb, vec3<f32>(0.2126, 0.7152, 0.0722)));
    let low_sun_a = (1.0 - smoothstep(0.0, 0.22, frame.sun_dir.z)) * (1.0 - moon_night);
    let high_sun_clear = smoothstep(0.50, 0.68, frame.sun_dir.z) * (1.0 - overcast) * (1.0 - moon_night);
    let sky_mix = mix(frame.sky_light.rgb, frame.sky_light_top.rgb, rel);
    let sky_lum = dot(sky_mix, vec3<f32>(0.2126, 0.7152, 0.0722));
    // Poente com contraste natural: base fria lavanda-ardósia contrastando com bordas aquecidas pelo sol.
    let sky_dusk = mix(
        vec3<f32>(sky_lum * 0.66, sky_lum * 0.46, max(sky_mix.b * 0.85, sky_lum * 0.64)),
        vec3<f32>(sky_lum * 0.95, sky_lum * 0.54, max(sky_mix.b * 0.90, sky_lum * 0.80)),
        rel,
    );
    let sky_raw = mix(sky_mix, sky_dusk, 0.65 * low_sun_a);
    let ground_raw = frame.ground_light.rgb * (1.0 - rel) * 0.5;
    let ground = ground_raw * mix(vec3<f32>(1.0), vec3<f32>(1.12, 0.82, 0.64), low_sun_a) * (1.0 - 0.65 * overcast);
    // Sob o nublado o céu azul fica tapado: luz ambiente fria cinza-chumbo pesada (nunca bege/lavado).
    let ov_lead = vec3<f32>(sky_lum * 0.82, sky_lum * 0.89, sky_lum * 1.02);
    let sky = mix(sky_raw, ov_lead, 0.88 * overcast);
    // Auto-oclusão volumétrica equilibrada: relevo definido no sol alto e poente sem núcleos chapados.
    let thick_above = col.x * (1.0 - rel);
    let occ_k = mix(0.46, 0.26, high_sun_clear);
    let partial_occ = (1.0 - overcast) * occ_k * smoothstep(0.16, 0.82, col.x * (0.35 + 0.65 * col.y) * (1.0 - rel));
    let occ_ov = 1.0 - overcast * 0.58 * smoothstep(0.22, 0.86, col.x * (0.40 + 0.60 * col.y) * (1.0 - rel));
    let occ_dusk = 1.0 - 0.54 * low_sun_a * (1.0 - overcast) * smoothstep(0.22, 0.72, col.x);
    let occ = (1.0 - overcast * 0.48 * smoothstep(0.55, 0.95, thick_above)) * (1.0 - partial_occ) * occ_ov * occ_dusk;
    let low_sun = (1.0 - smoothstep(-0.05, 0.22, frame.sun_dir.z)) * (1.0 - moon_night);
    let dusk_twilight = smoothstep(-0.10, -0.02, frame.sun_dir.z);
    let dusk_thin = 1.0 - 0.78 * smoothstep(0.18, 0.64, col.x);
    let glow = (frame.sun_light.rgb * vec3<f32>(1.35, 0.72, 0.36) * 0.008 + sky_lum * vec3<f32>(1.10, 0.68, 0.58) * 0.016 * dusk_twilight) * low_sun * (0.2 + 0.8 * (1.0 - rel)) * dusk_thin;
    let dusk_depth = mix(mix(1.0, 0.26, low_sun_a * (1.0 - overcast)), 0.28, moon_night);
    let base_floor = mix(mix(0.22, 0.58, high_sun_clear), 0.18, overcast);
    let day_lift = mix(1.0, 1.85, high_sun_clear);
    let sky_day = mix(sky, vec3<f32>(sky_lum * 0.96, sky_lum * 1.04, max(sky.b, sky_lum * 1.18)), 0.52 * high_sun_clear);
    return (LY_AMBIENT_GAIN * CLOUD_AMBIENT * mix(1.0, 0.64, overcast) * day_lift * (sky_day * (base_floor + 0.90 * rel * rel) * dusk_depth + ground * 0.55) + glow) * occ;
}

fn ly_footprint(t: f32) -> f32 {
    return max(frame.ground_light.w, 1e-5) * max(t, 1.0);
}

// Marcha dos cúmulos: devolve (radiância, transmitância após perspectiva aérea, cobertura, ref_lum, transmitância bruta, tau bruto).
struct LyLayer {
    radiance: vec3<f32>,
    transmittance: f32,
    cov: f32,
    ref_lum: f32,
    raw_t: f32,
    raw_tau: f32,
};

fn ly_march_cumulus(eye: vec3<f32>, dir: vec3<f32>, jitter: f32, phases: array<vec3<f32>, CLOUD_MS_OCTAVES>, mu: f32) -> LyLayer {
    var out = LyLayer(vec3<f32>(0.0), 1.0, 0.0, 0.0, 1.0, 0.0);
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
    var col_ext = vec4<f32>(0.0);
    var col = vec2<f32>(0.0);
    var col_xy = vec2<f32>(1.0e9);
    let max_iters = select(clamp(frame.march.x * 4u, 110u, 180u), clamp(frame.march.x * 2u, 36u, 88u), ly_live);
    let move_scale = select(1.0, clamp(64.0 / f32(max(frame.march.x, 16u)), 1.0, 2.5), ly_live);
    var inside = false;
    var backed = false;
    var empty_run = 0u;
    for (var iter = 0u; iter < max_iters; iter++) {
        if (t >= interval.y || out.transmittance < 0.01) {
            break;
        }
        let coarse = select(clamp(t * 0.013, 8.0, 64.0), clamp(t * 0.022 * move_scale, 14.0, 120.0 * move_scale), ly_live);
        // Dentro da nuvem o passo é fino na captura sem exceder o orçamento de GPU; na prévia segue o orçamento leve.
        let fine_step = select(max(coarse * 0.38, 6.0), max(coarse * 0.52, 10.0), ly_live);
        let step = select(coarse, fine_step, inside);
        if (first) {
            t += jitter * coarse;
            first = false;
        }
        let p = eye + dir * t;
        let col_stride = select(24.0, 30.0, ly_live);
        if (distance(vec2<f32>(p.x, p.y), col_xy) > col_stride) {
            col_ext = ly_cu_column_ext(vec2<f32>(p.x, p.y), (p.z - base) / thick, ly_footprint(t));
            col = col_ext.xy;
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
        let rho = ly_cu_density_ext(p, col_ext, ly_footprint(t), true);
        if (rho > 0.0004) {
            if (!inside) {
                inside = true;
                if (!backed) {
                    // Entrou: recua uma fração sorteada do passo grosso (uma vez por entrada) e refina; o
                    // sorteio por pixel espalha a posição da superfície (sem faixas regulares).
                    backed = true;
                    let back_f = select(0.25 + 0.7 * fract(jitter * 5.17 + 0.31), 0.45 + 0.1 * fract(jitter * 5.17 + 0.31), ly_live);
                    t = max(interval.x, t - coarse * back_f);
                    continue;
                }
            }
            empty_run = 0u;
            // Sol rasante: mantém o feixe rasante dentro da camada (não aponta para fora da base) para os lóbulos
            // inferiores fazerem auto-sombra real entre si (relevo preservado no poente a 45°).
            let low_k = 1.0 - smoothstep(0.0, 0.14, sun.z);
            let hf_l = clamp((p.z - base) / thick, 0.0, 1.0);
            let under = low_k * (1.0 - smoothstep(0.0, 0.35, hf_l));
            let overcast = smoothstep(0.6, 0.95, frame.cloud.z);
            let moon_night_cu = 1.0 - smoothstep(2.0, 15.0, dot(frame.sun_light.rgb, vec3<f32>(0.2126, 0.7152, 0.0722)));
            let sun_l = normalize3(vec3<f32>(sun.x, sun.y, max(sun.z, 0.035)));
            let low_sun = (1.0 - smoothstep(-0.02, 0.22, sun.z)) * (1.0 - moon_night_cu);
            let near_fade = 1.0 - smoothstep(14000.0, 26000.0, t);
            let near_drama = 1.0 - smoothstep(5500.0, 11500.0, t);
            let fwd = smoothstep(0.50, 0.92, mu);
            let back_dramatic = fwd * (1.0 - smoothstep(0.45, 0.62, sun.z)) * (1.0 - low_sun) * (1.0 - overcast) * near_drama;
            let day_white = smoothstep(0.48, 0.66, sun.z) * (1.0 - overcast) * (1.0 - moon_night_cu);
            let tau_k = mix(mix(mix(mix(0.46, 0.32, day_white), 1.25, low_sun), 1.25, back_dramatic), 1.35, overcast);
            let tau_sun_raw = tau_k * ly_cu_light_tau(p, sun_l, light_steps, fract(jitter * 7.31 + f32(iter) * 0.6180339)) + 0.18 * rho * step;
            let tau_sun = tau_sun_raw * mix(1.0, 2.30, select(0.0, low_sun, ly_live));
            let sun_term = ly_sun_octaves(tau_sun, phases) * powder_factor(rho / LY_CU_SIGMA, mu);
            // Sol alto: cristas brancas brilhantes preservando relevo; sol baixo: bordas laranja vivo e miolos escuros.
            let crest = exp(-0.45 * tau_sun);
            let tint = mix(vec3<f32>(1.0 + 0.65 * day_white * crest), mix(vec3<f32>(1.95, 0.82, 0.34), vec3<f32>(2.15, 0.72, 0.26), under), low_sun);
            // Contra o sol: borda prateada branca estourada só na borda externa em dia/tarde (zero no pôr do sol -> zero faíscas).
            let fwd_core = pow(max(mu, 0.0), 26.0);
            let fwd_rim = pow(max(mu, 0.0), 8.0);
            let rho_ok = smoothstep(0.0012, 0.009, rho);
            let silver_day = smoothstep(0.06, 0.22, sun.z) * (1.0 - moon_night_cu);
            let edge_thin = exp(-0.92 * tau_sun) * pow(max(out.transmittance, 0.0), 1.30) * rho_ok * near_fade;
            let silver_raw = (fwd_core * 95.0 + fwd_rim * 38.0) * edge_thin * silver_day * (1.0 - 0.65 * day_white * (1.0 - smoothstep(0.92, 0.99, mu))) * (1.0 - overcast);
            let silver_k = select(silver_raw, min(silver_raw, 10.0), ly_live);
            let silver = silver_k * vec3<f32>(1.15, 1.18, 1.25);
            let back_amb = mix(vec3<f32>(1.0), vec3<f32>(0.68, 0.78, 0.96), back_dramatic);
            let core_dark = 1.0 - 0.78 * back_dramatic * smoothstep(0.40, 2.0, tau_sun);
            let dusk_core_dark = 1.0 - mix(0.54, 0.68, smoothstep(0.22, 0.58, dir.z)) * low_sun * (1.0 - overcast) * smoothstep(0.14, 1.05, tau_sun);
            let ov_belly = 1.0 - overcast * 0.36 * smoothstep(0.40, 0.92, col.x * col.y);
            let sun_eff = mix(sun_term, min(sun_term, vec3<f32>(0.88)), low_sun);
            let under_glow = 0.48 * under * exp(-1.65 * tau_sun);
            let lobe_relief = (0.64 + 0.64 * smoothstep(0.0, 0.055, rho)) * (0.55 + 0.45 * exp(-0.25 * min(tau_sun, 8.0)));
            let deep_ms = day_white * (0.78 + 0.32 * smoothstep(0.0, 0.70, hf_l)) * (0.52 + 0.48 * exp(-0.18 * min(tau_sun, 10.0))) * lobe_relief;
            let live_dusk_cap = mix(1.0, select(0.62, 0.32, ly_live), low_sun);
            var direct_body = sun_eff * frame.sun_light.rgb * tint * (1.0 + under_glow) * core_dark * dusk_core_dark * live_dusk_cap + deep_ms * frame.sun_light.rgb * vec3<f32>(0.98, 0.99, 1.02);
            if (ly_live && low_sun > 0.01) {
                let db_lum = dot(direct_body, vec3<f32>(0.2126, 0.7152, 0.0722));
                direct_body = direct_body / (1.0 + db_lum * 0.14 * low_sun);
            }
            let amb_relief = mix(1.0, lobe_relief, day_white * 0.65);
            let amb_dusk_live = mix(1.0, 0.50, select(0.0, low_sun, ly_live));
            let source = direct_body + sun_eff * frame.sun_light.rgb * silver * dusk_core_dark + ly_ambient(p, col) * amb_relief * back_amb * core_dark * ov_belly * amb_dusk_live;
            let extinction = exp(-rho * step);
            let weight = out.transmittance * (1.0 - extinction);
            out.radiance += source * weight;
            out.transmittance *= extinction;
            out.raw_t *= extinction;
            out.raw_tau += rho * step;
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
    if (out.transmittance < 0.01) {
        out.raw_tau = max(out.raw_tau, 16.0);
        out.raw_t = 0.0;
    }
    if (w_sum > 1e-6) {
        let low_up_aerial = 1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.22, sun.z)) * smoothstep(0.15, 0.45, dir.z);
        let aerial = exp(-(t_sum / w_sum) * LY_AERIAL_EXTINCTION * low_up_aerial);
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
    var out = LyLayer(vec3<f32>(0.0), 1.0, 0.0, 0.0, 1.0, 0.0);
    // Sob nublado fechado a camada média fica escondida pelo teto baixo (sem franja clara no horizonte).
    if (frame.cirrus.w <= 0.001 || frame.cloud.z > 0.8) {
        return out;
    }
    let interval = slab_interval(eye, dir, LY_ALTO_BASE_M, LY_ALTO_BASE_M + LY_ALTO_THICK_M, 70000.0);
    if (interval.y <= interval.x) {
        return out;
    }
    let sun = normalize3(frame.sun_dir.xyz);
    let steps = select(14u, 6u, ly_live);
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
            if (sun.z > -0.05) {
                let sun_la = normalize3(vec3<f32>(sun.x, sun.y, max(sun.z, 0.035)));
                let to_top = (LY_ALTO_BASE_M + LY_ALTO_THICK_M - p.z) / sun_la.z;
                let ls = min(to_top, 900.0) / 3.0;
                for (var k = 0u; k < 3u; k++) {
                    let q = p + sun_la * (f32(k) + 0.5) * ls;
                    tau_sun += ly_alto_density(q, cov, 400.0) * ls;
                }
            }
            tau_sun += 0.18 * rho * dt;
            let hh = clamp((p.z - LY_ALTO_BASE_M) / LY_ALTO_THICK_M, 0.0, 1.0);
            let sun_term = ly_sun_octaves(tau_sun, phases) * powder_factor(rho / LY_ALTO_SIGMA, mu);
            let sun_eff_a = mix(sun_term, min(sun_term, vec3<f32>(0.78)), 0.75);
            let moon_night_a = 1.0 - smoothstep(2.0, 15.0, dot(frame.sun_light.rgb, vec3<f32>(0.2126, 0.7152, 0.0722)));
            let low_sun_a = (1.0 - smoothstep(-0.02, 0.22, sun.z)) * (1.0 - moon_night_a);
            let sky_base_a = frame.sky_light_top.rgb;
            let sky_a_lum = dot(sky_base_a, vec3<f32>(0.2126, 0.7152, 0.0722));
            let sky_a_dusk = vec3<f32>(sky_a_lum * 0.68, sky_a_lum * 0.66, max(sky_base_a.b * 0.92, sky_a_lum * 0.88));
            let sky = mix(sky_base_a, sky_a_dusk, 0.65 * low_sun_a) * mix(1.0, 1.25, hh);
            let alto_tint = mix(vec3<f32>(1.0), vec3<f32>(1.75, 0.74, 0.30), low_sun_a * (1.0 - 0.45 * hh));
            let fwd_a = pow(max(mu, 0.0), 4.0);
            let alto_amb_scale = mix(mix(1.0, 0.35, low_sun_a), 0.28, moon_night_a);
            let alto_ratio = min(pow(vec3<f32>(frame.sun_light.w, frame.sky_light.w, frame.sky_light_top.w), vec3<f32>(0.5)), vec3<f32>(2.2));
            let source = sun_eff_a * frame.sun_light.rgb * alto_tint * alto_ratio * (1.0 + 0.85 * fwd_a * out.transmittance)
                + (1.0 + 0.9 * max(mu, 0.0) * max(mu, 0.0)) * CLOUD_AMBIENT * alto_amb_scale * (sky * (0.55 + 0.45 * hh) + frame.ground_light.rgb * mix(vec3<f32>(1.0), vec3<f32>(1.15, 0.50, 0.35), low_sun_a) * 0.15 * (1.0 - hh));
            let extinction = exp(-rho * dt);
            let weight = out.transmittance * (1.0 - extinction);
            out.radiance += source * weight;
            out.transmittance *= extinction;
            out.raw_t *= extinction;
            out.raw_tau += rho * dt;
            t_sum += t * weight;
            w_sum += weight;
        }
        out.cov = max(out.cov, cov);
    }
    if (out.transmittance < 0.01) {
        out.raw_tau = max(out.raw_tau, 16.0);
        out.raw_t = 0.0;
    }
    if (w_sum > 1e-6) {
        let aerial = exp(-(t_sum / w_sum) * CLOUD_AERIAL_EXTINCTION * 0.6);
        out.radiance *= aerial;
        out.transmittance = 1.0 + (out.transmittance - 1.0) * aerial;
    }
    return out;
}

// --- Cirros: lâmina 2D a ~9,5 km, fibrosa (estrias esticadas e curvadas) e translúcida ---

// Fibras do cirro: duas famílias sedosas com curvatura suave pelo vento (sem anéis nem redemoinhos).
fn ly_cirrus_fibers_dir(r2: vec2<f32>, fw: f32) -> f32 {
    var fib = 0.0;
    var amp = 1.0;
    var norm = 0.0;
    var f = vec2<f32>(r2.x / 2600.0, r2.y / 1050.0);
    let max_oct = select(5u, 6u, cloud_capture_detail && fw < 95.0);
    for (var o = 0u; o < max_oct; o++) {
        let wavelength = 1050.0 / pow(2.0, f32(o));
        if (o >= 3u && o < 5u && fw > 1.5 * wavelength) {
            break;
        }
        let vis_w = select(1.5 * wavelength, max(0.90 * wavelength, 36.0), o == 5u && cloud_capture_detail);
        let vis = 1.0 - smoothstep(0.35 * wavelength, vis_w, fw);
        let n = noise2(f, LY_SEED_A + o * 977u);
        let ridge = pow(1.0 - abs(2.0 * n - 1.0), 1.9);
        let rw = select(0.40, 0.68, o >= 2u);
        let val = select(n, mix(n, ridge, rw), o >= 1u);
        let oct_amp = select(amp, amp * 1.15, o == 5u && cloud_capture_detail);
        fib += oct_amp * (vis * val + (1.0 - vis) * 0.5);
        norm += oct_amp;
        f = ly_rot(f, 0.9703, 0.2419) * vec2<f32>(1.96, 2.02) + vec2<f32>(13.0, 7.0);
        amp *= 0.56;
    }
    return fib / max(norm, 1e-3);
}

fn ly_cirrus_fibers(r2: vec2<f32>, fw: f32) -> f32 {
    let f0 = ly_cirrus_fibers_dir(r2, fw);
    let r_alt = ly_rot(r2 + vec2<f32>(1900.0, -700.0), 0.8480, 0.5299);
    let f1 = ly_cirrus_fibers_dir(r_alt, fw);
    return mix(f0, f1, 0.42);
}

// Plumas em pena/gancho de cirro em grade 2×2: ângulo quase alinhado ao vento com espinha curva e barbas oblíquas.
fn ly_cirrus_hooks(r2: vec2<f32>, fib: f32, fw: f32) -> f32 {
    let cell_m = 24000.0;
    let c0 = floor(r2 / cell_m - vec2<f32>(0.5));
    let vis_q = 1.0 - smoothstep(25.0, 120.0, fw);
    let oct_q = select(3u, 2u, ly_live);
    var acc = 0.0;
    for (var k = 0; k < 4; k++) {
        let c = c0 + vec2<f32>(f32(k & 1), f32(k >> 1u));
        let ci = vec2<i32>(c);
        let h1 = hash_unit(ci.x, ci.y, 1, LY_SEED_D);
        let h2 = hash_unit(ci.x, ci.y, 2, LY_SEED_D);
        let h3 = hash_unit(ci.x, ci.y, 3, LY_SEED_D);
        if (h3 > 0.52) {
            continue;
        }
        let center = (c + vec2<f32>(0.36 + 0.28 * h1, 0.36 + 0.28 * h2)) * cell_m;
        let d = r2 - center;
        let max_r = 0.45 * cell_m;
        let r = length(d);
        if (r > max_r) {
            continue;
        }
        let env = 1.0 - smoothstep(max_r * 0.35, max_r, r);
        let ang = (h2 - 0.5) * 0.55;
        let p_rot = ly_rot(d, cos(ang), sin(ang));
        let u = p_rot.x / 5200.0;
        let curve = (h1 - 0.5) * 420.0 * u * u;
        let py = p_rot.y - curve;
        let w_spine = mix(420.0, 2100.0, smoothstep(-0.85, 0.75, u));
        var barb = 0.5;
        var fine_h = 0.5;
        if (vis_q > 0.01) {
            barb = fbm2(vec2<f32>(p_rot.x / 2800.0 - abs(py) * 0.0005, py / 280.0), LY_SEED_B ^ 0x63u, oct_q);
            let hn = noise2(vec2<f32>(p_rot.x / 1900.0 - abs(py) * 0.0004, py / 160.0), LY_SEED_A ^ 0x91u);
            fine_h = pow(1.0 - abs(2.0 * hn - 1.0), 1.9);
        }
        let d_edge = abs(py) / max(w_spine, 1.0) + (barb - 0.5) * 0.62 * vis_q;
        let shape = (1.0 - smoothstep(0.14, 1.15, d_edge)) * smoothstep(-1.05, -0.20, u) * (1.0 - smoothstep(0.35, 1.25, u));
        let hair = mix(0.55, 0.32 + 0.78 * smoothstep(0.22, 0.78, barb * 0.55 + fine_h * 0.45), vis_q);
        acc = max(acc, env * shape * hair * (0.28 + 0.72 * smoothstep(0.24, 0.76, fib)));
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
    // Curvatura transversal limitada (sem campos angulares rotativos que criam espirais fechadas).
    let bend_y = (fbm2(vec2<f32>(rp.x / 46000.0, rp.y / 64000.0) + vec2<f32>(1.7, 9.2), LY_SEED_C ^ 0x77u, 2u) - 0.5) * 4200.0;
    let bend_x = (fbm2(vec2<f32>(rp.x / 52000.0, rp.y / 48000.0) + vec2<f32>(6.1, 2.7), LY_SEED_D ^ 0x33u, 2u) - 0.5) * 2600.0;
    let r1 = vec2<f32>(rp.x + bend_x, rp.y + bend_y);
    let rip = (fbm2(vec2<f32>(r1.x / 18000.0, r1.y / 14000.0) + vec2<f32>(4.4, 2.1), LY_SEED_A ^ 0x41u, 2u) - 0.5) * 650.0;
    let r2 = vec2<f32>(r1.x + rip * 0.35, r1.y + rip);
    let band_a = fbm2(vec2<f32>(r1.x / 52000.0, r1.y / 24000.0) + vec2<f32>(3.3, 5.5), LY_SEED_E ^ 0x11u, 3u);
    let band_b = fbm2(vec2<f32>(r1.x / 22000.0, r1.y / 11000.0) + vec2<f32>(7.1, 1.9), LY_SEED_B ^ 0x67u, 3u);
    let band = 0.65 * band_a + 0.35 * band_b;
    let thr = mix(0.74, 0.38, clamp(amount, 0.0, 1.0));
    if (band < thr - 0.16) {
        return 0.0;
    }
    let visf = 1.0 - smoothstep(40.0, 200.0, fw);
    let brk = fbm2(vec2<f32>(r2.x / 2400.0, r2.y / 1400.0) + vec2<f32>(2.3, 7.1), LY_SEED_A ^ 0x55u, 3u);
    let blob = smoothstep(thr - 0.02, thr + 0.24, band + (brk - 0.5) * 0.08 * visf);
    let fib = ly_cirrus_fibers(r2, fw);
    let strands = pow(smoothstep(0.32, 0.66, fib), 1.15) * mix(1.0, 0.45 + 0.55 * smoothstep(0.28, 0.72, brk), 0.55 * visf);
    let tuft = fbm2(vec2<f32>(r2.x / 9200.0, r2.y / 6400.0) + vec2<f32>(8.0, 1.0), LY_SEED_B ^ 0x2du, 3u);
    let gaps = smoothstep(0.28, 0.72, tuft);
    let low_sun_ci = 1.0 - smoothstep(0.0, 0.22, frame.sun_dir.z);
    let hooks = ly_cirrus_hooks(r2, fib, fw) * smoothstep(thr - 0.14, thr + 0.10, band) * (1.0 - 0.78 * low_sun_ci);
    let up_day_ci = mix(1.0, 1.95, smoothstep(0.30, 0.72, dir.z) * smoothstep(0.18, 0.35, frame.sun_dir.z));
    let low_twi = 1.0 - smoothstep(-0.02, 0.04, frame.sun_dir.z);
    let twi_fade = 1.0 - 0.45 * low_twi;
    let dusk_ci = 1.0 - 0.28 * (1.0 - smoothstep(0.0, 0.20, frame.sun_dir.z)) * smoothstep(0.15, 0.45, dir.z);
    return (blob * 0.76 * strands * gaps * up_day_ci + 0.95 * hooks) * (0.75 + 1.05 * amount) * twi_fade * dusk_ci;
}

fn ly_cirrus_result(dir: vec3<f32>, phases: array<vec3<f32>, CLOUD_MS_OCTAVES>) -> RayResult {
    let tau = ly_cirrus_tau(dir);
    if (tau <= 0.0) {
        return RayResult(vec3<f32>(0.0), 1.0, 0.0, 0.0, 0.0, 0.0);
    }
    let ratio = vec3<f32>(frame.sun_light.w, frame.sky_light.w, frame.sky_light_top.w);
    let sun_light = sun_octaves(0.002, phases);
    // Sol baixo sem sair do horizonte mantém laranja nos cirros; abaixo de zero ou sob luz lunar preserva cor neutra/fria.
    let moon_night = 1.0 - smoothstep(2.0, 15.0, dot(frame.sun_light.rgb, vec3<f32>(0.2126, 0.7152, 0.0722)));
    let low_sun = (1.0 - smoothstep(0.0, 0.24, frame.sun_dir.z)) * smoothstep(-0.04, 0.02, frame.sun_dir.z) * (1.0 - moon_night);
    let tint = mix(vec3<f32>(1.0), vec3<f32>(1.95, 0.74, 0.30), low_sun);
    let sky_ci_lum = dot(frame.sky_light_top.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let sky_ci = mix(frame.sky_light_top.rgb, vec3<f32>(sky_ci_lum * 0.95, sky_ci_lum * 0.56, max(frame.sky_light_top.b, sky_ci_lum * 1.12)), 0.8 * low_sun);
    let night_ci_scale = mix(1.0, 0.24, moon_night);
    let night_ci_tint = mix(vec3<f32>(1.0), vec3<f32>(0.76, 0.88, 1.18), moon_night);
    let source = (sun_light * frame.sun_light.rgb * ratio * 1.75 * tint + CLOUD_AMBIENT * sky_ci * 1.7) * night_ci_scale * night_ci_tint;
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
    // Ordem de baixo para cima: cúmulos, altocúmulos e cirros usando transmitância bruta (sem diluição
    // por perspectiva aérea), evitando que cirros vazem através de nuvens espessas.
    out.radiance = cu.radiance + cu.raw_t * (al.radiance + al.raw_t * ci.radiance);
    out.transmittance = cu.transmittance * al.transmittance * ci.transmittance;
    out.cumulus_tau = (cu.raw_tau + al.raw_tau) * fade;
    out.cirrus_tau = ci.cirrus_tau * fade;
    out.base_cov = clamp(max(cu.cov, al.cov * 0.7), 0.0, 1.0) * fade;
    // Coroa difrativa colada ao disco lunar (poucos graus) + halo de 22° fino e fraco só com cirrostrato.
    let moon_night_top = 1.0 - smoothstep(2.0, 15.0, dot(frame.sun_light.rgb, vec3<f32>(0.2126, 0.7152, 0.0722)));
    if (moon_night_top > 0.01 && sun.z > -0.02 && mu > 0.85) {
        let theta = acos(clamp(mu, -1.0, 1.0));
        var corona_rgb = vec3<f32>(0.0);
        let eff_water = out.cumulus_tau + 0.45 * out.cirrus_tau;
        let thin_water = eff_water * exp(-eff_water * 1.15);
        if (theta < 0.115 && thin_water > 1e-4) {
            let aureole = exp(-pow(theta / 0.020, 1.8)) * vec3<f32>(1.12, 0.98, 0.78) * 2.4;
            let ring_env = smoothstep(0.014, 0.026, theta) * (1.0 - smoothstep(0.062, 0.108, theta)) * exp(-theta * 18.0);
            let orders = 0.5 + 0.5 * vec3<f32>(cos(theta * 105.0 - 2.6), cos(theta * 128.0 - 2.6), cos(theta * 156.0 - 2.6));
            corona_rgb += (aureole + orders * (1.35 * ring_env)) * thin_water;
        }
        if (out.cirrus_tau > 0.015 && abs(theta - 0.384) < 0.05) {
            let ci_thin = out.cirrus_tau * exp(-out.cirrus_tau * 1.1);
            let h22 = smoothstep(0.362, 0.382, theta) * exp(-pow((theta - 0.384) / 0.014, 2.0));
            let h22_col = mix(vec3<f32>(1.08, 0.96, 0.88), vec3<f32>(0.95, 0.98, 1.04), smoothstep(0.378, 0.398, theta));
            corona_rgb += h22_col * (h22 * 0.55 * ci_thin);
        }
        out.radiance += corona_rgb * frame.sun_light.rgb * (2.6 * moon_night_top);
    }
    if (fade > 0.001) {
        let mid_p = vec3<f32>(0.0, 0.0, frame.cloud.x + 0.5 * ly_thick());
        let ref_rgb = frame.sun_light.rgb * 0.15 + ly_ambient(mid_p, vec2<f32>(1.0, 1.0));
        out.ref_lum = (0.2126 * ref_rgb.r + 0.7152 * ref_rgb.g + 0.0722 * ref_rgb.b) * fade;
    }
    // 0.2.9 — olhando para cima (~45°): saturação e relevo suaves sem recorte duro de canal (evita
    // manchas verde-oliva e posterização em alta resolução).
    let up_k = smoothstep(0.25, 0.75, dir.z) * (1.0 - smoothstep(0.6, 0.95, frame.cloud.z)) * (1.0 - moon_night_top);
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
        let n = 12u;
        let dt = (iv.y - iv.x) / f32(n);
        for (var i = 0u; i < n; i++) {
            let q = point + sun * (iv.x + (f32(i) + 0.5) * dt);
            let col_ext = ly_cu_column_ext(vec2<f32>(q.x, q.y), 0.0, 300.0);
            tau += ly_cu_density_ext(q, col_ext, 300.0, false) * dt;
            if (tau > 5.0) {
                break;
            }
        }
    }
    if (frame.cirrus.w > 0.001 && tau < 5.0) {
        let iva = slab_interval(point, sun, LY_ALTO_BASE_M, LY_ALTO_BASE_M + LY_ALTO_THICK_M, 90000.0);
        if (iva.y > iva.x) {
            let n = 4u;
            let dt = (iva.y - iva.x) / f32(n);
            for (var i = 0u; i < n; i++) {
                let q = point + sun * (iva.x + (f32(i) + 0.5) * dt);
                tau += ly_alto_density(q, ly_alto_column(vec2<f32>(q.x, q.y)), 300.0) * dt;
                if (tau > 5.0) {
                    break;
                }
            }
        }
    }
    tau += 0.08 * frame.cirrus.x;
    return clamp(exp(-tau), 0.0, 1.0);
}
