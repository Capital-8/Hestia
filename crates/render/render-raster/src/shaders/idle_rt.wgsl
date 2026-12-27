// Indireta por raio da prévia PARADA (concatenado após `pathtrace.wgsl`: mesmas luzes, mesmo céu, mesmo vidro).
//
// Não é traçado de caminhos progressivo na tela: a prévia segue sendo raster (luz direta, sombras, materiais) e
// só troca duas parcelas que o raster não enxerga:
//   * difusa: coleta final por célula 2×2 (raio no hemisfério → luz direta no ponto atingido → segundo rebote →
//     sondas DDGI), sempre filtrada por à-trous antes de aparecer — nunca há grão na tela;
//   * especular: o que o vidro, a água e o piso polido refletem de verdade (casa fora da tela, beiral, céu visto).
//
// `pt.counts.z` = quadro do repouso; cada quadro visita 1 pixel de cada bloco 4×4. O acumulador guarda
// `[0, w·h)` = especular e `[w·h, …)` = difusa, em (média rgb, nº de amostras).

const IDLE_BLOCK: u32 = 4u;
const IDLE_CELL: u32 = 2u;
// Rugosidade até a qual o reflexo é traçado com transição contínua (sem salto em 0,59).
const IDLE_SPEC_MAX_ROUGHNESS: f32 = 0.92;
const IDLE_SPEC_FADE_START: f32 = 0.74;
// Sem vizinho da mesma superfície abaixo deste peso, o pixel traça a própria amostra (`cs_idle_surface_resolve`).
const IDLE_COVER_MIN_WEIGHT: f32 = 0.05;
const IDLE_FILL_DIFFUSE_RAYS: u32 = 2u;
const IDLE_FILL_SPEC_RAYS: u32 = 2u;
const IDLE_GLASS_RAYS: u32 = 2u;
// Traço próprio: três superfícies guardadas por pixel (o jitter alterna entre face, lateral e fundo); passadas estas visitas, a média
// fica e o pixel para de traçar.
const IDLE_FILL_SLOTS: u32 = 3u;
const IDLE_FILL_SLOT_WORDS: u32 = 4u;
// Memória esparsa: só os pixels que traçam (peças finas) ocupam registro; 1 registro a cada 2 pixels.
const IDLE_FILL_RECORD_WORDS: u32 = 1u + IDLE_FILL_SLOTS * IDLE_FILL_SLOT_WORDS;
const IDLE_FILL_PIXELS_PER_RECORD: u32 = 2u;
const IDLE_FILL_PROBES: u32 = 16u;
const IDLE_FILL_NONE: u32 = 0xFFFFFFFFu;
const IDLE_FILL_CONVERGED: u32 = 16u;
// Amostras difusas por célula que contam como coleta completa (igual a `ddgi_composite.wgsl`).
const IDLE_FULL_SAMPLES: f32 = 8.0;
const IDLE_SPEC_WEIGHT_STEPS: f32 = 15.0;
const IDLE_MAX_STEPS: u32 = 10u;
const IDLE_DIFFUSE_BOUNCES: u32 = 2u;
const IDLE_SPEC_BOUNCES: u32 = 1u;

@group(3) @binding(0) var idle_spec_out: texture_storage_2d<rgba16float, write>;
@group(3) @binding(1) var idle_diff_out: texture_storage_2d<rgba16float, write>;
@group(3) @binding(2) var idle_filter_in: texture_2d<f32>;
// Camada opaca (o que está atrás do vidro também reflete); a outra guarda só a lâmina da frente.
@group(3) @binding(3) var idle_opaque_out: texture_storage_2d<rgba16float, write>;
// Superfície a que cada média acumulada pertence. O jitter do TAA faz o mesmo pixel ver ora a face de uma peça
// fina, ora a lateral, ora o fundo; sem esta guia a média misturava as três e era lida como se fosse a do quadro.
// Pixel `i`: `4i` = distâncias (opaco, vidro), `+1` = normal geométrica, `+2` = rugosidade + visitas, `+3` = normal.
// Célula difusa `c`: `4wh + 2c` = distância, `+1` = normal geométrica.
@group(3) @binding(4) var<storage, read_write> idle_guide: array<u32>;
@group(3) @binding(5) var idle_spec_in: texture_2d<f32>;
// Reflexo secundário em vidro abaixo deste Fresnel é desprezado (sorteá-lo só trocaria 8 % de luz por grão).
const IDLE_SECOND_FRESNEL_MIN: f32 = 0.15;

// Ordem dos 16 pixels do bloco: os 4 primeiros caem um em cada célula 2×2 (a difusa fecha uma volta em 4 quadros).
fn idle_block_offset(frame: u32) -> vec2<u32> {
    var order = array<u32, 16>(0u, 10u, 2u, 8u, 5u, 15u, 7u, 13u, 1u, 11u, 3u, 9u, 4u, 14u, 6u, 12u);
    let k = order[frame & 15u];
    return vec2<u32>(k & 3u, k >> 2u);
}

// Consulta relaxada de DDGI só para a prévia parada: elimina o degrau duro no reflexo do piso sem alterar a captura.
fn idle_eval_ddgi_cache(world_pos: vec3<f32>, normal: vec3<f32>, geom_n: vec3<f32>, view: vec3<f32>) -> vec4<f32> {
    let min_step = min(min(pt_ddgi.grid_spacing.x, pt_ddgi.grid_spacing.y), pt_ddgi.grid_spacing.z);
    let sample_pos = world_pos + geom_n * min(min_step * 0.05, 0.05);
    let rel = (sample_pos - pt_ddgi.grid_origin.xyz) / max(pt_ddgi.grid_spacing.xyz, vec3<f32>(1e-4));
    let max_coord = vec3<f32>(pt_ddgi.grid_counts.xyz) - vec3<f32>(1.0);
    let fade = clamp(min(min(min(rel.x, rel.y), rel.z), min(min(max_coord.x - rel.x, max_coord.y - rel.y), max_coord.z - rel.z)), 0.0, 1.0);
    if (fade < 0.25 || pt_ddgi.grid_counts.x < 2u || pt_ddgi.grid_counts.y < 2u || pt_ddgi.grid_counts.z < 2u) {
        return vec4<f32>(0.0);
    }

    let base = clamp(vec3<i32>(floor(rel)), vec3<i32>(0), vec3<i32>(pt_ddgi.grid_counts.xyz) - vec3<i32>(2));
    let alpha = clamp(rel - vec3<f32>(base), vec3<f32>(0.0), vec3<f32>(1.0));
    let gx = i32(pt_ddgi.grid_counts.x);
    let gy = i32(pt_ddgi.grid_counts.y);
    let oct_n = pt_oct_encode(normalize(normal));
    let irrad_cols = max(pt_ddgi.atlas.x, 1u);
    let irrad_rows = max(pt_ddgi.atlas.y, 1u);
    let irrad_tile = max(pt_ddgi.atlas.z, 1u);
    let depth_tile = max(pt_ddgi.atlas.w, 1u);
    let inv_irrad_size = vec2<f32>(1.0 / f32(irrad_cols * irrad_tile), 1.0 / f32(irrad_rows * irrad_tile));
    let u_n = 1.0 + (oct_n.x * 0.5 + 0.5) * f32(max(irrad_tile - 2u, 1u));
    let v_n = 1.0 + (oct_n.y * 0.5 + 0.5) * f32(max(irrad_tile - 2u, 1u));
    let depth_inner = max(depth_tile - 2u, 1u);

    var sum_irr = vec3<f32>(0.0);
    var sum_w = 0.0;
    for (var i = 0u; i < 8u; i = i + 1u) {
        let off = vec3<i32>(i32(i & 1u), i32((i >> 1u) & 1u), i32((i >> 2u) & 1u));
        let p_coord = base + off;
        let probe_idx = u32((p_coord.z * gy + p_coord.y) * gx + p_coord.x);
        let po = pt_probe_offsets[probe_idx];
        if (po.w <= 0.5) {
            continue;
        }
        let probe_pos = pt_ddgi.grid_origin.xyz + vec3<f32>(p_coord) * pt_ddgi.grid_spacing.xyz + po.xyz;
        let unbias_to_probe = probe_pos - world_pos;
        let dir_unbias = select(normal, unbias_to_probe / max(length(unbias_to_probe), 1e-4), dot(unbias_to_probe, unbias_to_probe) > 1e-8);
        let bias_to_probe = probe_pos - sample_pos;
        let dist = length(bias_to_probe);
        let dir_bias = select(-dir_unbias, -bias_to_probe / dist, dist > 1e-4);

        let trilinear = select(1.0 - alpha.x, alpha.x, off.x == 1)
            * select(1.0 - alpha.y, alpha.y, off.y == 1)
            * select(1.0 - alpha.z, alpha.z, off.z == 1);
        let side_t = clamp((dot(dir_unbias, geom_n) + 0.002) / 0.012, 0.0, 1.0);
        let plane_gate = side_t * side_t * (3.0 - 2.0 * side_t);
        let smooth_back = max(dot(dir_unbias, normal) * 0.5 + 0.5, 0.0);
        var w = (smooth_back * smooth_back) * plane_gate;

        let oct_d = pt_oct_encode(normalize(dir_bias));
        let col_d = probe_idx % irrad_cols;
        let row_d = probe_idx / irrad_cols;
        let u_d = 1.0 + (oct_d.x * 0.5 + 0.5) * f32(depth_inner);
        let v_d = 1.0 + (oct_d.y * 0.5 + 0.5) * f32(depth_inner);
        let uv_d = vec2<f32>(f32(col_d * depth_tile) + u_d, f32(row_d * depth_tile) + v_d)
            / vec2<f32>(f32(irrad_cols * depth_tile), f32(irrad_rows * depth_tile));
        let moments = textureSampleLevel(pt_ddgi_depth, sky_oct_sampler, uv_d, 0.0).rg;
        let raw_var = max(moments.y - moments.x * moments.x, 0.0);
        if (dist > moments.x + 0.12 && raw_var < 0.08) {
            continue;
        }
        if (dist > moments.x) {
            let variance = max(raw_var, 0.012);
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
        if (dist >= moments.x - 0.15 || raw_var >= 0.04) {
            let vis_o = world_pos + geom_n * 0.003;
            let to_probe = probe_pos - vis_o;
            let d_probe = length(to_probe);
            if (d_probe > 0.015) {
                let vis_tr = traverse(vis_o, to_probe / d_probe, 1e-4, d_probe - 0.008, true);
                if (vis_tr.hit.prim != MISS) {
                    continue;
                }
            }
        }
        let col_i = probe_idx % irrad_cols;
        let row_i = probe_idx / irrad_cols;
        let uv_i = vec2<f32>(f32(col_i * irrad_tile) + u_n, f32(row_i * irrad_tile) + v_n) * inv_irrad_size;
        let irr_enc = max(textureSampleLevel(pt_ddgi_irrad, sky_oct_sampler, uv_i, 0.0).rgb, vec3<f32>(0.0));
        sum_irr = sum_irr + (irr_enc * irr_enc) * w;
        sum_w = sum_w + w;
    }
    if (sum_w <= 1e-5) {
        return vec4<f32>(0.0);
    }
    return vec4<f32>(sum_irr / sum_w, sum_w);
}

// Radiância que chega por `dir0`: atravessa/reflete vidro como a captura e termina nas sondas DDGI.
fn idle_radiance(origin0: vec3<f32>, dir0: vec3<f32>, specular: bool, lod: f32, lamps_visible: bool, rng: ptr<function, u32>) -> vec3<f32> {
    let clamp_ind = max(pt.lighting.z * 0.55, 16.0);
    let clamp_emi = max(pt.lighting.z * (PT_EMISSIVE_INDIRECT_CLAMP / 24.0), PT_EMISSIVE_INDIRECT_CLAMP);
    let gi_gain = clamp(pt.sky_horizon.w, 0.0, 2.0);
    let max_bounces = select(IDLE_DIFFUSE_BOUNCES, IDLE_SPEC_BOUNCES, specular);
    let has_glass = (pt.flags.w & PT_FLAG_HAS_GLASS) != 0u;
    var origin = origin0;
    var dir = dir0;
    var thr = vec3<f32>(1.0);
    var rad = vec3<f32>(0.0);
    var sigma = vec3<f32>(0.0);
    var seen = specular && lod < 1.5;
    var bounces = 0u;
    for (var step = 0u; step < IDLE_MAX_STEPS; step = step + 1u) {
        let tr = traverse(origin, dir, 1e-4, PT_MAX_DIST, false);
        var dist = PT_MAX_DIST;
        var hit_tri = false;
        var hit_ground = false;
        if (tr.hit.prim != MISS) {
            dist = tr.hit.t;
            hit_tri = true;
        }
        if (pt.sun_dir.w > 0.5 && dir.z < -1e-5) {
            let tg = (PT_GROUND_Z_M - origin.z) / dir.z;
            if (tg > 1e-3 && tg < dist) {
                dist = tg;
                hit_tri = false;
                hit_ground = true;
            }
        }
        if (sigma.x + sigma.y + sigma.z > 0.0) {
            thr = thr * exp(-sigma * dist);
        }
        if (!hit_tri && !hit_ground) {
            if (seen) {
                rad = rad + pt_clamp_firefly(thr * pt_sky_specular(dir, lod), pt.lighting.z);
            } else {
                rad = rad + pt_clamp_firefly(thr * pt_sky_miss(dir), clamp_ind);
            }
            break;
        }
        let p = origin + dir * dist;
        var n = vec3<f32>(0.0, 0.0, 1.0);
        var albedo = pt.ground_color.rgb;
        var metal = 0.0;
        var rough = clamp(pt.ground_color.w, PT_ROUGHNESS_FLOOR, 1.0);
        if (hit_tri) {
            let surf = tri_surfaces[tr.hit.prim];
            let face_n = surf.normal_pad.xyz;
            let from_back = dot(dir, face_n) > 0.0;
            if (has_glass && pt_is_glass(surf)) {
                if (pt_is_fabric(surf)) {
                    // Voil: trama aberta + a fração difusa transmitida, sem desviar o raio.
                    let open = (1.0 - surf.albedo_metal.a) * PT_FABRIC_OPEN_PER_TRANSPARENCY;
                    let spread = clamp(surf.emissive_flags.w - PT_FABRIC_CLASS_BASE, 0.0, 1.0);
                    thr = thr * (vec3<f32>(open) + surf.albedo_metal.rgb * (spread * (1.0 - open)));
                    origin = p + dir * PT_RAY_BIAS_M;
                    continue;
                }
                let water = pt_is_water(surf);
                var gn = face_n;
                if (water) {
                    gn = pt_water_up_normal(surf, p);
                }
                let back = dot(dir, gn) > 0.0;
                let on = select(gn, -gn, back);
                let thin = pt_is_thin_glass(surf);
                let ior = pt_glass_ior(surf);
                let f0 = pow((1.0 - ior) / (1.0 + ior), 2.0);
                let f1 = pt_f_schlick(abs(dot(dir, on)), vec3<f32>(f0)).x;
                let fresnel = select(f1, (2.0 * f1) / (1.0 + f1), thin && !water);
                let skip_refl = specular && fresnel < IDLE_SECOND_FRESNEL_MIN;
                if (skip_refl) {
                    thr = thr * (1.0 - fresnel);
                }
                if (!skip_refl && pt_rand(rng) < fresnel) {
                    dir = reflect(dir, on);
                    origin = p + on * PT_RAY_BIAS_M;
                } else if (thin) {
                    thr = thr * pt_glass_tint(surf);
                    origin = p + dir * PT_RAY_BIAS_M;
                } else {
                    let refr = refract(dir, on, select(1.0 / ior, ior, back));
                    if (dot(refr, refr) < 1e-6) {
                        dir = reflect(dir, on);
                        origin = p + on * PT_RAY_BIAS_M;
                    } else {
                        dir = normalize(refr);
                        origin = p - on * PT_RAY_BIAS_M;
                        if (!back) {
                            thr = thr * pt_glass_tint(surf);
                        }
                        if (water) {
                            sigma = select(surf.albedo_metal.rgb, vec3<f32>(0.0), back);
                        }
                    }
                }
                continue;
            }
            if (from_back && abs(surf.emissive_flags.w) <= 0.5) {
                break;
            }
            n = select(face_n, -face_n, from_back);
            albedo = surf.albedo_metal.rgb;
            metal = surf.albedo_metal.a;
            rough = clamp(surf.normal_pad.w, PT_ROUGHNESS_FLOOR, 1.0);
            // Difusor de luminária com fonte própria (`w < -0,5`): já entra como luz direta.
            if (surf.emissive_flags.w >= -0.5 || lamps_visible) {
                rad = rad + pt_clamp_firefly(thr * surf.emissive_flags.rgb, clamp_emi);
            }
        }
        let f0s = pt_f0_de(albedo, metal, PT_GBUFFER_SPECULAR_UNORM);
        let direct = pt_eval_direct_nee(p, n, n, -dir, albedo, f0s, rough, metal, vec3<f32>(0.0), false, true, rng);
        let b_dir = pt_clamp_firefly(thr * direct, clamp_ind);
        if (!specular || !lamps_visible) {
            let bl = pt_luma(b_dir);
            rad = rad + mix(vec3<f32>(bl), b_dir, 0.82);
        } else {
            rad = rad + b_dir;
        }
        let diffuse = albedo * (1.0 - metal);
        bounces = bounces + 1u;
        if (!specular && bounces >= 1u) {
            let gi_mid = idle_eval_ddgi_cache(p, n, n, -dir);
            if (gi_mid.w > 0.15) {
                var g_c = pt_clamp_firefly(thr * diffuse * gi_gain * gi_mid.rgb, clamp_ind);
                let gl = pt_luma(g_c);
                g_c = mix(vec3<f32>(gl), g_c, 0.82);
                rad = rad + g_c;
                break;
            }
        }
        if (bounces >= max_bounces) {
            let gi = idle_eval_ddgi_cache(p, n, n, -dir);
            if (gi.w > 1e-5) {
                var g_c = pt_clamp_firefly(thr * diffuse * gi_gain * gi.rgb, clamp_ind);
                if (!specular || !lamps_visible) {
                    let gl = pt_luma(g_c);
                    g_c = mix(vec3<f32>(gl), g_c, 0.82);
                }
                rad = rad + g_c;
                break;
            }
            if (specular || bounces >= 3u) {
                break;
            }
        }
        origin = p + n * PT_RAY_BIAS_M;
        if (metal > 0.5) {
            thr = thr * albedo;
            dir = reflect(dir, n);
        } else {
            thr = thr * diffuse * gi_gain;
            dir = pt_cosine_hemisphere(pt_rand(rng), pt_rand(rng), n);
        }
        seen = false;
    }
    return rad;
}

struct IdleSurface {
    valid: bool,
    pos: vec3<f32>,
    n: vec3<f32>,
    geom_n: vec3<f32>,
    view: vec3<f32>,
};

fn idle_world(coord: vec2<i32>, depth: f32) -> vec3<f32> {
    let uv = (vec2<f32>(coord) + vec2<f32>(0.5)) / vec2<f32>(f32(pt.counts.x), f32(pt.counts.y));
    let clip = pt.inv_view_proj * vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth, 1.0);
    return clip.xyz / clip.w;
}

fn idle_surface(coord: vec2<i32>) -> IdleSurface {
    var out: IdleSurface;
    let depth = textureLoad(gbuffer_depth, coord, 0);
    if (depth <= 0.0) {
        return out;
    }
    out.valid = true;
    out.pos = idle_world(coord, depth);
    out.view = normalize(pt.camera_pos.xyz - out.pos);
    out.n = normalize(textureLoad(gbuffer_normal_rough, coord, 0).xyz);
    out.geom_n = pt_oct_decode(textureLoad(gbuffer_geom_normal, coord, 0).xy);
    if (dot(out.geom_n, out.view) < 0.0) {
        out.geom_n = -out.geom_n;
    }
    out.n = pt_orient_and_clamp_normal(out.n, out.geom_n, out.view);
    return out;
}

// Reflexo da lâmina da frente (vidro liso ou água): radiância e distância da câmera; 0 = não há lâmina.
// O subpixel é próprio da visita: o do TAA tem o mesmo período da ordem do bloco, e cada pixel via sempre a mesma
// posição — o reflexo de peças finas saía pontilhado em vez de promediado.
fn idle_glass(coord: vec2<i32>, visit_idx: u32, rng: ptr<function, u32>) -> vec4<f32> {
    if ((pt.flags.w & PT_FLAG_HAS_GLASS) == 0u) {
        return vec4<f32>(0.0);
    }
    var sum = vec3<f32>(0.0);
    var hits = 0.0;
    var dist = 0.0;
    for (var k = 0u; k < IDLE_GLASS_RAYS; k = k + 1u) {
        let sub = pt_lds2(u32(coord.y) * pt.counts.x + u32(coord.x), visit_idx * IDLE_GLASS_RAYS + k, 2u);
        let uv = (vec2<f32>(coord) + sub) / vec2<f32>(f32(pt.counts.x), f32(pt.counts.y));
        let q = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
        let near = pt.inv_view_proj * vec4<f32>(q, 1.0, 1.0);
        let far = pt.inv_view_proj * vec4<f32>(q, 0.1, 1.0);
        let ro = near.xyz / near.w;
        let rd = normalize(far.xyz / far.w - ro);
        let g = traverse(ro, rd, 1e-3, PT_MAX_DIST, false);
        if (g.hit.prim == MISS || !pt_is_glass(tri_surfaces[g.hit.prim])) {
            continue;
        }
        let surf = tri_surfaces[g.hit.prim];
        // Vidro fosco e tecido espalham: ficam com o caminho do raster.
        if (pt_is_fabric(surf) || surf.normal_pad.w > 0.5) {
            continue;
        }
        let p = ro + rd * g.hit.t;
        let d = length(p - pt.camera_pos.xyz);
        if (hits > 0.0 && !idle_same_pane(d, dist)) {
            continue;
        }
        var n = surf.normal_pad.xyz;
        if (pt_is_water(surf)) {
            n = pt_water_up_normal(surf, p);
        }
        if (dot(n, rd) > 0.0) {
            n = -n;
        }
        sum = sum + idle_radiance(p + n * PT_RAY_BIAS_M, reflect(rd, n), true, 0.0, true, rng);
        hits = hits + 1.0;
        dist = d;
    }
    return select(vec4<f32>(0.0), vec4<f32>(sum / max(hits, 1.0), dist), hits > 0.0);
}

// Mesma lâmina, pela distância à câmera (a água vista de raspão varia muito dentro do pixel).
fn idle_same_pane(a: f32, b: f32) -> bool {
    return abs(a - b) < 0.03 + 0.04 * b;
}

// Radiância especular média do lobo GGX em `rays` direções estratificadas.
fn idle_specular_lobe(s: IdleSurface, rough: f32, seed: u32, first: u32, rays: u32, rng: ptr<function, u32>) -> vec3<f32> {
    let origin = s.pos + s.geom_n * pt_primary_bias(s.pos, pt.camera_pos.xyz);
    let clamp_spec = max(pt.lighting.z * 0.65, 24.0);
    var sum = vec3<f32>(0.0);
    for (var ri = 0u; ri < rays; ri = ri + 1u) {
        let ur = pt_lds2(seed, first + ri, 1u);
        let qs = select(ur, vec2<f32>((f32(ri & 1u) + ur.x) * 0.5, (f32(ri >> 1u) + ur.y) * 0.5), rays == 4u);
        let hk = pt_ggx_sample_vndf(qs.x, qs.y, rough * rough, s.n, s.view);
        let dk = reflect(-s.view, hk);
        if (dot(dk, s.geom_n) <= 0.0 || dot(dk, s.n) <= 0.0) {
            continue;
        }
        sum = sum + pt_clamp_firefly(idle_radiance(origin, dk, true, rough * 5.0, false, rng), clamp_spec);
    }
    return sum / f32(rays);
}

fn idle_no_specular(coord: vec2<i32>) -> bool {
    let mat = textureLoad(gbuffer_material, coord, 0);
    return (u32(round(mat.a * 255.0)) & 1u) != 0u && mat.r <= 0.0 && textureLoad(gbuffer_ext, coord, 0).r <= 0.0;
}

// Reflexo da superfície opaca polida do G-buffer (mesmo atrás de vidro); 0 = fosca ou céu.
fn idle_opaque(coord: vec2<i32>, s: IdleSurface, visit_idx: u32, rng: ptr<function, u32>) -> vec4<f32> {
    if (!s.valid) {
        return vec4<f32>(0.0);
    }
    let rough = idle_surface_rough(coord);
    if (rough >= IDLE_SPEC_MAX_ROUGHNESS || idle_no_specular(coord)) {
        return vec4<f32>(0.0);
    }
    let px_seed = u32(coord.y) * pt.counts.x + u32(coord.x);
    let rad = idle_specular_lobe(s, rough, px_seed, visit_idx * 4u, 4u, rng);
    return vec4<f32>(rad, length(s.pos - pt.camera_pos.xyz));
}

// Duas distâncias em log2 de 16 bits (erro relativo < 0,02 %).
fn idle_pack_dists(d: vec2<f32>) -> u32 {
    let q = vec2<u32>(clamp(log2(vec2<f32>(1.0) + max(d, vec2<f32>(0.0))) * 4095.9375 + 0.5, vec2<f32>(0.0), vec2<f32>(65535.0)));
    return q.x | (q.y << 16u);
}

fn idle_unpack_dists(v: u32) -> vec2<f32> {
    return exp2(vec2<f32>(f32(v & 0xFFFFu), f32(v >> 16u)) / 4095.9375) - vec2<f32>(1.0);
}

fn idle_guide_cell(idx: u32) -> u32 {
    return pt.counts.x * pt.counts.y * 4u + idx * 2u;
}

// Ponto à distância `dist` da câmera no centro do pixel `coord`, com a normal guardada na guia.
fn idle_guide_surface(coord: vec2<i32>, dist: f32, normal_bits: u32) -> IdleSurface {
    var out: IdleSurface;
    if (dist <= 0.0) {
        return out;
    }
    out.valid = true;
    let dir = normalize(idle_world(coord, 0.5) - pt.camera_pos.xyz);
    out.pos = pt.camera_pos.xyz + dir * dist;
    out.view = -dir;
    out.geom_n = pt_oct_decode(unpack2x16snorm(normal_bits));
    out.n = out.geom_n;
    return out;
}

// Superfície dona da média especular do pixel.
fn idle_opaque_owner(coord: vec2<i32>, dist: f32) -> IdleSurface {
    let g = (u32(coord.y) * pt.counts.x + u32(coord.x)) * 4u;
    var out = idle_guide_surface(coord, dist, idle_guide[g + 1u]);
    out.n = pt_oct_decode(unpack2x16snorm(idle_guide[g + 3u]));
    return out;
}

// Superfície dona da média difusa da célula (na captura não há jitter: é a do próprio G-buffer).
fn idle_cell_owner(cell: vec2<i32>) -> IdleSurface {
    if (pt.flags.y != 0u) {
        return idle_surface(cell * i32(IDLE_CELL));
    }
    let cw = (pt.counts.x + 1u) / IDLE_CELL;
    let g = idle_guide_cell(u32(cell.y) * cw + u32(cell.x));
    return idle_guide_surface(cell * i32(IDLE_CELL), bitcast<f32>(idle_guide[g]), idle_guide[g + 1u]);
}

// Mesma face: normal alinhada e ponto no plano (folga de um pixel visto de lado).
fn idle_same_surface(a: IdleSurface, b: IdleSurface) -> bool {
    if (!a.valid || !b.valid || dot(a.geom_n, b.geom_n) < 0.9) {
        return false;
    }
    let dist = length(a.pos - pt.camera_pos.xyz);
    return abs(dot(a.pos - b.pos, a.geom_n)) < 0.006 + 0.004 * dist;
}

// Peso do reflexo traçado sobre o ambiente pré-filtrado, por rugosidade (igual a `ssr_composite.wgsl`).
fn idle_traced_weight(rough: f32) -> f32 {
    return 1.0 - smoothstep(IDLE_SPEC_FADE_START, IDLE_SPEC_MAX_ROUGHNESS, rough);
}

// Duas camadas especulares por pixel em inteiros de 15 bits (log2) dentro da mantissa de um f32 normal
// (45 bits no total em vec2<f32>, sem exigir extensão float16 do dispositivo).
const IDLE_PACK_LOG_MAX: f32 = 16.0;
const IDLE_PACK_Q_MAX: f32 = 32767.0;

fn idle_pack(c: vec3<f32>) -> vec2<f32> {
    let clamped = clamp(c, vec3<f32>(0.0), vec3<f32>(65535.0));
    let q = vec3<u32>(clamp(
        log2(vec3<f32>(1.0) + clamped) * (IDLE_PACK_Q_MAX / IDLE_PACK_LOG_MAX) + 0.5,
        vec3<f32>(0.0),
        vec3<f32>(IDLE_PACK_Q_MAX),
    ));
    let ux = 0x3F800000u | q.r | ((q.b & 0xFFu) << 15u);
    let uy = 0x3F800000u | q.g | ((q.b >> 8u) << 15u);
    return vec2<f32>(bitcast<f32>(ux), bitcast<f32>(uy));
}

fn idle_unpack(v: vec2<f32>) -> vec3<f32> {
    let ux = bitcast<u32>(v.x);
    let uy = bitcast<u32>(v.y);
    let qr = ux & 0x7FFFu;
    let qg = uy & 0x7FFFu;
    let qb = ((ux >> 15u) & 0xFFu) | (((uy >> 15u) & 0x7Fu) << 8u);
    return exp2(vec3<f32>(f32(qr), f32(qg), f32(qb)) * (IDLE_PACK_LOG_MAX / IDLE_PACK_Q_MAX)) - vec3<f32>(1.0);
}

@compute @workgroup_size(8, 8, 1)
fn cs_idle_trace(@builtin(global_invocation_id) gid: vec3<u32>) {
    let w = pt.counts.x;
    let h = pt.counts.y;
    let frame = pt.counts.z;
    // `tile.y` = primeira linha de blocos da fatia deste quadro (telas grandes varrem a tela em várias fatias).
    let base = (gid.xy + vec2<u32>(0u, pt.tile.y)) * IDLE_BLOCK;
    if (base.x >= w || base.y >= h) {
        return;
    }
    let off = idle_block_offset(frame);
    let px = min(base + off, vec2<u32>(w - 1u, h - 1u));
    var rng = pt_pcg_hash((px.y * w + px.x) ^ ((frame + 1u) * 1664525u + 1013904223u));

    // Coleta da captura (`flags.y = 1`): só a difusa; os reflexos ficam com o traceador.
    if (pt.flags.y == 0u) {
    // Especular: 1 visita a cada 16 quadros por pixel; na 1ª volta o valor preenche o resto do bloco.
    let here = idle_surface(vec2<i32>(px));
    let glass = idle_glass(vec2<i32>(px), frame / 16u, &rng);
    let opaque = idle_opaque(vec2<i32>(px), here, frame / 16u, &rng);
    let s_idx = px.y * w + px.x;
    let g_idx = s_idx * 4u;
    // Média só entre visitas que viram a mesma superfície; visita a outra peça não altera a guardada.
    var g_mean = glass.rgb;
    var g_dist = glass.w;
    var g_n = select(0u, 1u, glass.w > 0.0);
    var o_mean = opaque.rgb;
    var o_dist = opaque.w;
    var o_n = select(0u, 1u, opaque.w > 0.0);
    var o_normal = pack2x16snorm(pt_oct_encode(here.geom_n));
    var o_shading = pack2x16snorm(pt_oct_encode(here.n));
    var o_rough = idle_surface_rough(vec2<i32>(px));
    if (frame >= 16u) {
        let prev = accum[s_idx];
        let dists = idle_unpack_dists(idle_guide[g_idx]);
        let info = idle_guide[g_idx + 2u];
        let prev_g = (info >> 24u) & 0xFFu;
        let prev_o = (info >> 16u) & 0xFFu;
        if (prev_g > 0u) {
            g_mean = idle_unpack(prev.xy);
            g_n = prev_g;
            if (glass.w > 0.0 && idle_same_pane(glass.w, dists.y)) {
                g_n = min(prev_g + 1u, 255u);
                g_mean = mix(g_mean, glass.rgb, 1.0 / f32(g_n));
            }
            g_dist = dists.y;
        }
        if (prev_o > 0u) {
            let owner = idle_guide_surface(vec2<i32>(px), dists.x, idle_guide[g_idx + 1u]);
            o_mean = idle_unpack(prev.zw);
            o_n = prev_o;
            if (opaque.w > 0.0 && idle_same_surface(here, owner)) {
                o_n = min(prev_o + 1u, 255u);
                o_mean = mix(o_mean, opaque.rgb, 1.0 / f32(o_n));
            }
            o_dist = dists.x;
            o_normal = idle_guide[g_idx + 1u];
            o_shading = idle_guide[g_idx + 3u];
            o_rough = f32(info & 0xFFFFu) / 65535.0;
        }
    }
    accum[s_idx] = vec4<f32>(idle_pack(g_mean), idle_pack(o_mean));
    idle_guide[g_idx] = idle_pack_dists(vec2<f32>(o_dist, g_dist));
    idle_guide[g_idx + 1u] = o_normal;
    idle_guide[g_idx + 2u] = (g_n << 24u) | (o_n << 16u) | u32(clamp(o_rough, 0.0, 1.0) * 65535.0 + 0.5);
    idle_guide[g_idx + 3u] = o_shading;
    if (frame < 16u) {
        for (var k = frame + 1u; k < 16u; k = k + 1u) {
            let q = base + idle_block_offset(k);
            if (q.x < w && q.y < h && (frame == 0u || all(q / IDLE_CELL == px / IDLE_CELL))) {
                textureStore(idle_spec_out, vec2<i32>(q), vec4<f32>(g_mean, g_dist));
                let sq = idle_surface(vec2<i32>(q));
                let q_rough = idle_surface_rough(vec2<i32>(q));
                let q_ok = opaque.w > 0.0 && here.valid && sq.valid
                    && dot(sq.n, here.n) > 0.92
                    && abs(dot(sq.pos - here.pos, here.geom_n)) < 0.08
                    && abs(q_rough - o_rough) < 0.15;
                if (q_ok) {
                    let q_dist = length(sq.pos - pt.camera_pos.xyz);
                    let gq = (q.y * w + q.x) * 4u;
                    idle_guide[gq] = idle_pack_dists(vec2<f32>(q_dist, g_dist));
                    idle_guide[gq + 1u] = pack2x16snorm(pt_oct_encode(sq.geom_n));
                    idle_guide[gq + 2u] = u32(clamp(q_rough, 0.0, 1.0) * 65535.0 + 0.5);
                    idle_guide[gq + 3u] = pack2x16snorm(pt_oct_encode(sq.n));
                    textureStore(idle_opaque_out, vec2<i32>(q), vec4<f32>(o_mean, q_dist));
                }
            }
        }
    }
    textureStore(idle_spec_out, vec2<i32>(px), vec4<f32>(pt_sanitize_rgb(g_mean), g_dist));
    textureStore(idle_opaque_out, vec2<i32>(px), vec4<f32>(pt_sanitize_rgb(o_mean), o_dist));

    }

    // Difusa: célula 2×2 do pixel, sempre no mesmo pixel representante e na mesma superfície (guia).
    let cell = px / IDLE_CELL;
    let cw = (w + 1u) / IDLE_CELL;
    let rep = vec2<i32>(cell * IDLE_CELL);
    let s = idle_surface(rep);
    var d_out = vec4<f32>(0.0);
    let d_idx = w * h + cell.y * cw + cell.x;
    let still = pt.flags.y != 0u;
    let first = frame < 4u || (!still && accum[d_idx].w <= 0.0);
    let cg = idle_guide_cell(cell.y * cw + cell.x);
    let owner_ok = still || first || idle_same_surface(s, idle_cell_owner(vec2<i32>(cell)));
    if (first) {
        // Zera a célula: sem superfície agora, a 1ª visita válida a ocupa.
        accum[d_idx] = vec4<f32>(0.0);
    }
    if (!owner_ok) {
        d_out = accum[d_idx];
    } else if (s.valid) {
        let d_prev = accum[d_idx];
        let d_n = select(d_prev.w, 0.0, first);
        let cell_seed = cell.y * cw + cell.x;
        let o_bias = s.pos + s.geom_n * pt_primary_bias(s.pos, pt.camera_pos.xyz);
        var sum_d = vec3<f32>(0.0);
        for (var ri = 0u; ri < 4u; ri = ri + 1u) {
            let ur = pt_lds2(cell_seed, u32(d_n) * 4u + ri, 0u);
            let qs = vec2<f32>((f32(ri & 1u) + ur.x) * 0.5, (f32(ri >> 1u) + ur.y) * 0.5);
            let dir_k = pt_cosine_hemisphere(qs.x, qs.y, s.geom_n);
            sum_d = sum_d + idle_radiance(o_bias, dir_k, false, 0.0, false, &rng);
        }
        let rad = sum_d * 0.25;
        let mean = select(mix(d_prev.rgb, rad, 1.0 / (d_n + 1.0)), rad, first);
        accum[d_idx] = vec4<f32>(mean, d_n + 1.0);
        d_out = vec4<f32>(min(mean, vec3<f32>(PT_HDR_F16_MAX)), d_n + 1.0);
        if (!still && first) {
            idle_guide[cg] = bitcast<u32>(length(s.pos - pt.camera_pos.xyz));
            idle_guide[cg + 1u] = pack2x16snorm(pt_oct_encode(s.geom_n));
        }
    }
    if (frame == 0u) {
        let c0 = base / IDLE_CELL;
        for (var k = 0u; k < 4u; k = k + 1u) {
            let ck = c0 + vec2<u32>(k & 1u, k >> 1u);
            if (!still && any(ck != cell) && ck.x < cw && ck.y * IDLE_CELL < h) {
                let sk = idle_surface(vec2<i32>(ck * IDLE_CELL));
                let gk = idle_guide_cell(ck.y * cw + ck.x);
                idle_guide[gk] = bitcast<u32>(select(0.0, length(sk.pos - pt.camera_pos.xyz), sk.valid));
                idle_guide[gk + 1u] = pack2x16snorm(pt_oct_encode(select(vec3<f32>(0.0, 0.0, 1.0), sk.geom_n, sk.valid)));
            }
            textureStore(idle_diff_out, vec2<i32>(c0 + vec2<u32>(k & 1u, k >> 1u)), vec4<f32>(d_out.rgb, d_out.a * 0.25));
        }
    }
    textureStore(idle_diff_out, vec2<i32>(cell), d_out);
}

// Filtro à-trous guiado pela geometria (3×3 com furo 1, 2, 4, 8 e 16): tira o ruído da coleta antes da composição.
@compute @workgroup_size(8, 8, 1)
fn cs_idle_filter(@builtin(global_invocation_id) gid: vec3<u32>) {
    idle_filter(gid, 1);
}
@compute @workgroup_size(8, 8, 1)
fn cs_idle_filter_2(@builtin(global_invocation_id) gid: vec3<u32>) {
    idle_filter(gid, 2);
}
@compute @workgroup_size(8, 8, 1)
fn cs_idle_filter_4(@builtin(global_invocation_id) gid: vec3<u32>) {
    idle_filter(gid, 4);
}
@compute @workgroup_size(8, 8, 1)
fn cs_idle_filter_8(@builtin(global_invocation_id) gid: vec3<u32>) {
    idle_filter(gid, 8);
}
@compute @workgroup_size(8, 8, 1)
fn cs_idle_filter_16(@builtin(global_invocation_id) gid: vec3<u32>) {
    idle_filter(gid, 16);
}

fn idle_filter(gid: vec3<u32>, stride: i32) {
    let dims = vec2<i32>(textureDimensions(idle_filter_in));
    let c = vec2<i32>(gid.xy);
    if (c.x >= dims.x || c.y >= dims.y) {
        return;
    }
    let center = textureLoad(idle_filter_in, c, 0);
    let s = idle_cell_owner(c);
    if (!s.valid || center.a <= 0.0) {
        textureStore(idle_diff_out, c, center);
        return;
    }
    // Tolerância de plano proporcional à distância (um texel da célula em ~3 px).
    let cam_dist = length(s.pos - pt.camera_pos.xyz);
    let tol = 0.006 + 0.004 * cam_dist;
    let occ_bias = min(0.014 + 0.0008 * cam_dist, 0.035);
    // Escala o alcance efetivo dos passos largos em telas maiores que 720p (evita manchas em QHD sem adicionar passes).
    let res_scale = clamp(f32(pt.counts.x) / 1280.0, 1.0, 2.0);
    let eff_stride = select(stride, i32(round(f32(stride) * res_scale)), stride >= 4);
    let d_sigma = (1.8 + 0.12 * f32(eff_stride));
    let d_sigma2 = d_sigma * d_sigma;
    let center_rgb = pt_sanitize_rgb(center.rgb);
    // Filtro linear imparcial: no 1º passe limita outliers usando a média dos vizinhos imediatos (não só o centro).
    var outlier_cap = pt.lighting.z * 0.5;
    if (stride == 1) {
        var nb_l = max(pt_luma(center_rgb), 0.0);
        var nb_c = 1.0;
        for (var r = 0u; r < 4u; r = r + 1u) {
            let ro = select(vec2<i32>(0, select(-1, 1, (r & 1u) != 0u)), vec2<i32>(select(-1, 1, (r & 1u) != 0u), 0), r < 2u);
            let rp = clamp(c + ro, vec2<i32>(0), dims - vec2<i32>(1));
            let rt = textureLoad(idle_filter_in, rp, 0);
            if (rt.a > 0.0) {
                nb_l = nb_l + max(pt_luma(pt_sanitize_rgb(rt.rgb)), 0.0);
                nb_c = nb_c + 1.0;
            }
        }
        outlier_cap = max((nb_l / nb_c) * 4.5, pt.lighting.z * 0.08);
    }
    var sum = center_rgb * 4.0;
    var sum_n = center.a * 4.0;
    var w_sum = 4.0;
    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            if (dx == 0 && dy == 0) {
                continue;
            }
            let q = c + vec2<i32>(dx, dy) * eff_stride;
            if (q.x < 0 || q.y < 0 || q.x >= dims.x || q.y >= dims.y) {
                continue;
            }
            let t = textureLoad(idle_filter_in, q, 0);
            if (t.a <= 0.0) {
                continue;
            }
            let sq = idle_cell_owner(q);
            if (!sq.valid) {
                continue;
            }
            let plane = abs(dot(sq.pos - s.pos, s.geom_n));
            let w_n = pow(max(dot(sq.geom_n, s.geom_n), 0.0), 32.0);
            let w_k = select(1.0, 2.0, dx == 0 || dy == 0);
            let d_world = length(sq.pos - s.pos);
            let w_dist = exp(-(d_world * d_world) / d_sigma2);
            let w = w_k * w_n * exp(-plane / tol) * w_dist;
            if (w <= 1e-4) {
                continue;
            }
            if (eff_stride >= 2) {
                let mid_c = (c + q) / 2;
                let sm = idle_cell_owner(mid_c);
                let sm_dist = select(cam_dist, length(sm.pos - pt.camera_pos.xyz), sm.valid);
                let is_fg_occluder = sm.valid && sm_dist < cam_dist - 0.35;
                if (!is_fg_occluder && (!sm.valid || dot(sm.geom_n, s.geom_n) < 0.7 || abs(dot(sm.pos - s.pos, s.geom_n)) > tol * 2.5)) {
                    continue;
                }
            }
            let p_a = s.pos + s.geom_n * occ_bias;
            let p_b = sq.pos + sq.geom_n * occ_bias;
            let ab = p_b - p_a;
            let ab_d = length(ab);
            if (ab_d > 0.025) {
                let occ = traverse(p_a, ab / ab_d, 1e-4, ab_d - 0.008, true);
                if (occ.hit.prim != MISS) {
                    continue;
                }
            }
            let trgb = pt_sanitize_rgb(t.rgb);
            let tl = pt_luma(trgb);
            let t_safe = select(trgb, trgb * select(1.0, outlier_cap / max(tl, 1e-4), tl > outlier_cap), stride == 1);
            sum = sum + t_safe * w;
            sum_n = sum_n + t.a * w;
            w_sum = w_sum + w;
        }
    }
    let rgb = pt_sanitize_rgb(sum / w_sum);
    textureStore(idle_diff_out, c, vec4<f32>(min(rgb, vec3<f32>(PT_HDR_F16_MAX)), sum_n / w_sum));
}

fn idle_surface_rough(coord: vec2<i32>) -> f32 {
    var rough = clamp(textureLoad(gbuffer_normal_rough, coord, 0).w, PT_ROUGHNESS_FLOOR, 1.0);
    let ext = textureLoad(gbuffer_ext, coord, 0);
    if (ext.r > 0.05) {
        rough = min(rough, max(ext.g * ext.g, PT_ROUGHNESS_FLOOR));
    }
    return rough;
}

fn idle_owner_rough(coord: vec2<i32>) -> f32 {
    return f32(idle_guide[(u32(coord.y) * pt.counts.x + u32(coord.x)) * 4u + 2u] & 0xFFFFu) / 65535.0;
}

// Filtro à-trous determinístico guiado por plano geométrico, distância no mundo, normal e rugosidade.
@compute @workgroup_size(8, 8, 1)
fn cs_idle_spec_filter_1(@builtin(global_invocation_id) gid: vec3<u32>) {
    idle_spec_filter(gid, 1);
}
@compute @workgroup_size(8, 8, 1)
fn cs_idle_spec_filter_2(@builtin(global_invocation_id) gid: vec3<u32>) {
    idle_spec_filter(gid, 2);
}
@compute @workgroup_size(8, 8, 1)
fn cs_idle_spec_filter_4(@builtin(global_invocation_id) gid: vec3<u32>) {
    idle_spec_filter(gid, 4);
}
@compute @workgroup_size(8, 8, 1)
fn cs_idle_spec_filter_8(@builtin(global_invocation_id) gid: vec3<u32>) {
    idle_spec_filter(gid, 8);
}

fn idle_spec_filter(gid: vec3<u32>, stride: i32) {
    let dims = vec2<i32>(textureDimensions(idle_filter_in));
    let c = vec2<i32>(gid.xy);
    if (c.x >= dims.x || c.y >= dims.y) {
        return;
    }
    let center = textureLoad(idle_filter_in, c, 0);
    if (center.a <= 0.0) {
        textureStore(idle_opaque_out, c, center);
        return;
    }
    let rough = idle_owner_rough(c);
    let stride_gain = select(
        select(
            select(smoothstep(0.03, 0.09, rough), smoothstep(0.05, 0.14, rough), stride >= 4),
            smoothstep(0.08, 0.20, rough),
            stride >= 8,
        ),
        smoothstep(0.015, 0.045, rough),
        stride == 1,
    );
    if (stride_gain <= 1e-3) {
        textureStore(idle_opaque_out, c, center);
        return;
    }
    let s = idle_opaque_owner(c, center.a);
    if (!s.valid) {
        textureStore(idle_opaque_out, c, center);
        return;
    }
    let cam_dist = length(s.pos - pt.camera_pos.xyz);
    let tol = (0.012 + 0.005 * cam_dist) * (1.0 + 1.8 * rough);
    let sigma_w = (0.35 + 0.14 * f32(stride)) * (0.6 + 1.8 * rough) + 0.04 * cam_dist;
    let sigma_w2 = sigma_w * sigma_w;
    let n_exp = mix(48.0, 8.0, clamp(rough, 0.0, 1.0));
    let center_rgb = max(center.rgb, vec3<f32>(0.0));
    var spec_cap = pt.lighting.z * 0.5;
    if (stride == 1) {
        var nb_l = pt_luma(center_rgb);
        var nb_c = 1.0;
        for (var r = 0u; r < 4u; r = r + 1u) {
            let ro = select(vec2<i32>(0, select(-1, 1, (r & 1u) != 0u)), vec2<i32>(select(-1, 1, (r & 1u) != 0u), 0), r < 2u);
            let rp = clamp(c + ro, vec2<i32>(0), dims - vec2<i32>(1));
            let rt = textureLoad(idle_filter_in, rp, 0);
            if (rt.a > 0.0) {
                nb_l = nb_l + max(pt_luma(rt.rgb), 0.0);
                nb_c = nb_c + 1.0;
            }
        }
        spec_cap = max((nb_l / nb_c) * 4.5, pt.lighting.z * 0.15);
    }
    var sum = center_rgb * 4.0;
    var w_sum = 4.0;
    for (var dy = -1; dy <= 1; dy = dy + 1) {
        for (var dx = -1; dx <= 1; dx = dx + 1) {
            if (dx == 0 && dy == 0) {
                continue;
            }
            let q = c + vec2<i32>(dx, dy) * stride;
            if (q.x < 0 || q.y < 0 || q.x >= dims.x || q.y >= dims.y) {
                continue;
            }
            let t = textureLoad(idle_filter_in, q, 0);
            if (t.a <= 0.0) {
                continue;
            }
            let sq = idle_opaque_owner(q, t.a);
            if (!sq.valid) {
                continue;
            }
            let rq = idle_owner_rough(q);
            let plane = abs(dot(sq.pos - s.pos, s.geom_n));
            let d_world = length(sq.pos - s.pos);
            let w_n = pow(max(dot(sq.n, s.n), 0.0), n_exp) * pow(max(dot(sq.geom_n, s.geom_n), 0.0), 16.0);
            let w_r = exp(-abs(rq - rough) * 16.0);
            let w_d = exp(-(d_world * d_world) / sigma_w2);
            let w_k = select(1.0, 2.0, dx == 0 || dy == 0);
            let w = w_k * w_n * exp(-plane / tol) * w_r * w_d * stride_gain;
            if (w <= 1e-4) {
                continue;
            }
            let trgb = max(t.rgb, vec3<f32>(0.0));
            let tl = max(pt_luma(trgb), 0.0);
            let t_safe = select(trgb, trgb * select(1.0, spec_cap / max(tl, 1e-4), tl > spec_cap), stride == 1);
            sum = sum + t_safe * w;
            w_sum = w_sum + w;
        }
    }
    let out_rgb = sum / w_sum;
    textureStore(idle_opaque_out, c, vec4<f32>(min(out_rgb, vec3<f32>(PT_HDR_F16_MAX)), center.a));
}

// Coleta da captura em resolução cheia da coleta: irradiância reamostrada no plano do pixel + distância da câmera
// e normal geométrica (guias com que o bloco da captura escolhe os vizinhos certos).
@compute @workgroup_size(8, 8, 1)
fn cs_idle_resolve(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= pt.counts.x || gid.y >= pt.counts.y) {
        return;
    }
    let coord = vec2<i32>(gid.xy);
    let s = idle_surface(coord);
    var irr = vec3<f32>(0.0);
    var w_sum = 0.0;
    if (s.valid) {
        let dims = vec2<i32>(textureDimensions(idle_filter_in));
        let dist = length(s.pos - pt.camera_pos.xyz);
        let tol = 0.006 + 0.004 * dist;
        let f = vec2<f32>(coord) * 0.5;
        let base = vec2<i32>(floor(f));
        for (var i = 0; i < 9; i = i + 1) {
            let off = vec2<i32>(i % 3 - 1, i / 3 - 1);
            let c = clamp(base + off, vec2<i32>(0), dims - vec2<i32>(1));
            let t = textureLoad(idle_filter_in, c, 0);
            let q = idle_surface(c * i32(IDLE_CELL));
            if (t.a <= 0.0 || !q.valid) {
                continue;
            }
            let tent = max(vec2<f32>(1.5) - abs(vec2<f32>(off) - (f - floor(f))), vec2<f32>(0.0));
            let w = tent.x * tent.y * pow(max(dot(q.geom_n, s.geom_n), 0.0), 16.0) * exp(-abs(dot(q.pos - s.pos, s.geom_n)) / tol);
            irr = irr + t.rgb * w;
            w_sum = w_sum + w;
        }
        if (w_sum > 1e-3) {
            textureStore(idle_spec_out, coord, vec4<f32>(irr / w_sum, dist));
            textureStore(idle_opaque_out, coord, vec4<f32>(s.geom_n, 1.0));
            return;
        }
    }
    textureStore(idle_spec_out, coord, vec4<f32>(0.0));
    textureStore(idle_opaque_out, coord, vec4<f32>(0.0));
}

// Entrega da prévia parada, em resolução cheia e para a superfície que ESTE quadro mostra em cada pixel:
//   * `idle_diff_out`: irradiância; alfa = amostras (até 8) + 16 × peso do reflexo traçado em 15 passos;
//   * `idle_opaque_out`: reflexo; alfa 1 = reamostrado dos vizinhos, 2 = traçado aqui em qualquer rugosidade.
// Peças mais finas que a grade (lateral de ripa, quina de perfil) não têm vizinho da própria face. Para elas o
// ambiente sem oclusão vazava céu; aqui o próprio pixel traça. As direções são as mesmas na tela toda a cada
// quadro (nunca há grão) e a média temporal do repouso as integra.
@compute @workgroup_size(8, 8, 1)
fn cs_idle_surface_resolve(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= pt.counts.x || gid.y >= pt.counts.y) {
        return;
    }
    let coord = vec2<i32>(gid.xy);
    let s = idle_surface(coord);
    if (!s.valid) {
        textureStore(idle_diff_out, coord, vec4<f32>(0.0));
        textureStore(idle_opaque_out, coord, vec4<f32>(0.0));
        return;
    }
    let dist = length(s.pos - pt.camera_pos.xyz);
    // `tile.z = 1`: a coleta fechou; o traço próprio só entra depois, para nenhum quadro somar os dois custos.
    let can_fill = pt.tile.z != 0u;

    // Difusa: 3×3 células donas da mesma face.
    let cells = vec2<i32>(textureDimensions(idle_filter_in));
    let tol = 0.004 + 0.002 * dist;
    let max_sep = 0.35 + 0.03 * dist;
    let f = vec2<f32>(coord) * 0.5;
    let base = vec2<i32>(floor(f));
    var irr = vec3<f32>(0.0);
    var n_sum = 0.0;
    var w_sum = 0.0;
    for (var i = 0; i < 9; i = i + 1) {
        let off = vec2<i32>(i % 3 - 1, i / 3 - 1);
        let c = clamp(base + off, vec2<i32>(0), cells - vec2<i32>(1));
        let t = textureLoad(idle_filter_in, c, 0);
        if (t.a <= 0.0) {
            continue;
        }
        let q = idle_cell_owner(c);
        if (!q.valid || dot(q.geom_n, s.geom_n) < 0.72 || length(q.pos - s.pos) > max_sep) {
            continue;
        }
        let tent = max(vec2<f32>(1.5) - abs(vec2<f32>(off) - (f - floor(f))), vec2<f32>(0.0));
        let w = tent.x * tent.y * pow(max(dot(q.geom_n, s.geom_n), 0.0), 24.0) * exp(-abs(dot(q.pos - s.pos, s.geom_n)) / tol);
        irr = irr + t.rgb * w;
        n_sum = n_sum + t.a * w;
        w_sum = w_sum + w;
    }
    let fill = can_fill && w_sum < IDLE_COVER_MIN_WEIGHT;
    var samples = 0.0;
    if (w_sum > 1e-3) {
        irr = irr / w_sum;
        samples = min(n_sum / w_sum, IDLE_FULL_SAMPLES);
    }

    // Especular: 3×3 pixels donos da mesma face.
    let rough = idle_surface_rough(coord);
    var spec = vec4<f32>(0.0);
    var spec_weight = 0.0;
    var need_spec = false;
    if (!idle_no_specular(coord)) {
        var need = fill;
        if (!fill) {
            if (rough < IDLE_SPEC_MAX_ROUGHNESS) {
                let dims = vec2<i32>(textureDimensions(idle_spec_in));
                let n_exp = mix(48.0, 12.0, rough);
                var sw = 0.0;
                for (var i = 0; i < 9; i = i + 1) {
                    let off = vec2<i32>(i % 3 - 1, i / 3 - 1);
                    let q = coord + off;
                    if (q.x < 0 || q.y < 0 || q.x >= dims.x || q.y >= dims.y) {
                        continue;
                    }
                    let t = textureLoad(idle_spec_in, q, 0);
                    if (t.a <= 0.0) {
                        continue;
                    }
                    let o = idle_opaque_owner(q, t.a);
                    if (dot(o.geom_n, s.geom_n) < 0.72) {
                        continue;
                    }
                    let d2 = off.x * off.x + off.y * off.y;
                    let w = select(select(0.25, 1.0, d2 == 0), 0.08, d2 == 2)
                        * pow(max(dot(o.geom_n, s.geom_n), 0.0), 24.0)
                        * pow(max(dot(o.n, s.n), 0.0), n_exp)
                        * exp(-abs(dot(o.pos - s.pos, s.geom_n)) / (tol * 2.0))
                        * exp(-abs(idle_owner_rough(q) - rough) * 14.0);
                    spec = spec + vec4<f32>(max(t.rgb, vec3<f32>(0.0)) * w, 0.0);
                    sw = sw + w;
                }
                if (sw > 1e-2) {
                    spec = vec4<f32>(spec.rgb / sw, 1.0);
                    spec_weight = idle_traced_weight(rough);
                } else {
                    spec = vec4<f32>(0.0);
                    need = can_fill;
                }
            } else {
                need = can_fill && w_sum < IDLE_COVER_MIN_WEIGHT * 2.0;
            }
        }
        need_spec = need;
    }
    if (!can_fill) {
        // Coleta em andamento: o cache do traço próprio começa limpo quando ela fechar.
        let r = u32(coord.y) * pt.counts.x + u32(coord.x);
        if (r < idle_fill_records()) {
            let base_w = idle_fill_record_base(r);
            for (var k = 0u; k < IDLE_FILL_RECORD_WORDS; k = k + 1u) {
                idle_guide[base_w + k] = 0u;
            }
        }
    } else if (fill || need_spec) {
        let own = idle_fill(coord, s, rough, dist);
        if (fill) {
            irr = own.diffuse;
            samples = IDLE_FULL_SAMPLES;
        }
        if (need_spec) {
            spec = vec4<f32>(own.specular, 2.0);
            spec_weight = 1.0;
        }
    }
    let q_weight = floor(spec_weight * IDLE_SPEC_WEIGHT_STEPS + 0.5);
    textureStore(idle_diff_out, coord, vec4<f32>(pt_sanitize_rgb(irr), samples + 16.0 * q_weight));
    textureStore(idle_opaque_out, coord, vec4<f32>(pt_sanitize_rgb(spec.rgb), spec.a));
}

struct IdleFill {
    diffuse: vec3<f32>,
    specular: vec3<f32>,
};

fn idle_fill_records() -> u32 {
    return max(pt.counts.x * pt.counts.y / IDLE_FILL_PIXELS_PER_RECORD, 1u);
}

fn idle_fill_record_base(r: u32) -> u32 {
    let cw = (pt.counts.x + 1u) / IDLE_CELL;
    let ch = (pt.counts.y + 1u) / IDLE_CELL;
    return pt.counts.x * pt.counts.y * 4u + cw * ch * 2u + r * IDLE_FILL_RECORD_WORDS;
}

// Registro do pixel (sondagem linear a partir do hash). Sem registro, reserva um vazio e devolve NONE neste quadro:
// só o dono escreve dados, então dois pixels que disputam o mesmo registro nunca misturam médias.
fn idle_fill_find(coord: vec2<i32>) -> u32 {
    let key = u32(coord.y) * pt.counts.x + u32(coord.x) + 1u;
    let n = idle_fill_records();
    let h = pt_pcg_hash(key) % n;
    var free = IDLE_FILL_NONE;
    for (var k = 0u; k < IDLE_FILL_PROBES; k = k + 1u) {
        let base = idle_fill_record_base((h + k) % n);
        let owner = idle_guide[base];
        if (owner == key) {
            return base;
        }
        if (owner == 0u && free == IDLE_FILL_NONE) {
            free = base;
        }
    }
    if (free != IDLE_FILL_NONE) {
        idle_guide[free] = key;
    }
    return IDLE_FILL_NONE;
}

// Cor HDR em 32 bits (expoente comum, 9 bits por canal).
fn idle_pack_rgb9e5(c: vec3<f32>) -> u32 {
    let v = clamp(c, vec3<f32>(0.0), vec3<f32>(65408.0));
    let m = max(max(v.x, v.y), v.z);
    let e = clamp(floor(log2(max(m, 1e-12))) + 1.0, -15.0, 16.0);
    var scale = exp2(9.0 - e);
    var q = vec3<u32>(min(round(v * scale), vec3<f32>(511.0)));
    return q.x | (q.y << 9u) | (q.z << 18u) | (u32(e + 15.0) << 27u);
}

fn idle_unpack_rgb9e5(p: u32) -> vec3<f32> {
    let e = f32(p >> 27u) - 15.0;
    let q = vec3<f32>(f32(p & 511u), f32((p >> 9u) & 511u), f32((p >> 18u) & 511u));
    return q * exp2(e - 9.0);
}

// Traço próprio com memória: média por superfície até convergir; depois só lê.
fn idle_fill(coord: vec2<i32>, s: IdleSurface, rough: f32, dist: f32) -> IdleFill {
    let rec = idle_fill_find(coord);
    let base_w = rec + 1u;
    let n_bits = pack2x16snorm(pt_oct_encode(s.geom_n));
    var slot = IDLE_FILL_SLOTS;
    var weakest = 0u;
    var weakest_n = 0xFFFFFFFFu;
    for (var k = 0u; k < IDLE_FILL_SLOTS && rec != IDLE_FILL_NONE; k = k + 1u) {
        let w0 = base_w + k * IDLE_FILL_SLOT_WORDS;
        let tag = idle_guide[w0];
        let n = tag & 0xFFFFu;
        if (n > 0u) {
            let sd = idle_unpack_dists(tag >> 16u).x;
            if (idle_same_surface(s, idle_guide_surface(coord, sd, idle_guide[w0 + 1u]))) {
                slot = k;
            }
        }
        if (n < weakest_n) {
            weakest_n = n;
            weakest = k;
        }
    }
    var out: IdleFill;
    var n = 0u;
    if (slot < IDLE_FILL_SLOTS) {
        let w0 = base_w + slot * IDLE_FILL_SLOT_WORDS;
        n = idle_guide[w0] & 0xFFFFu;
        out.diffuse = idle_unpack_rgb9e5(idle_guide[w0 + 2u]);
        out.specular = idle_unpack_rgb9e5(idle_guide[w0 + 3u]);
        if (n >= IDLE_FILL_CONVERGED) {
            return out;
        }
    } else {
        slot = weakest;
    }
    // Sequência própria da superfície (índice de visita), igual na tela toda: sem grão.
    var rng = pt_pcg_hash(n * 1664525u + 1013904223u);
    let origin = s.pos + s.geom_n * pt_primary_bias(s.pos, pt.camera_pos.xyz);
    var d = vec3<f32>(0.0);
    for (var ri = 0u; ri < IDLE_FILL_DIFFUSE_RAYS; ri = ri + 1u) {
        let u = pt_lds2(0u, n * IDLE_FILL_DIFFUSE_RAYS + ri, 0u);
        d = d + idle_radiance(origin, pt_cosine_hemisphere(u.x, u.y, s.geom_n), false, 0.0, false, &rng);
    }
    d = d / f32(IDLE_FILL_DIFFUSE_RAYS);
    var sp = vec3<f32>(0.0);
    if (!idle_no_specular(coord)) {
        sp = idle_specular_lobe(s, rough, 1u, n * IDLE_FILL_SPEC_RAYS, IDLE_FILL_SPEC_RAYS, &rng);
    }
    let inv = 1.0 / f32(n + 1u);
    out.diffuse = mix(out.diffuse, d, inv);
    out.specular = mix(out.specular, sp, inv);
    if (rec == IDLE_FILL_NONE) {
        return out;
    }
    let w0 = base_w + slot * IDLE_FILL_SLOT_WORDS;
    idle_guide[w0] = (idle_pack_dists(vec2<f32>(dist, 0.0)) << 16u) | (n + 1u);
    idle_guide[w0 + 1u] = n_bits;
    idle_guide[w0 + 2u] = idle_pack_rgb9e5(out.diffuse);
    idle_guide[w0 + 3u] = idle_pack_rgb9e5(out.specular);
    return out;
}

// Saiu do repouso: zera os alvos (alfa 0 = quem compõe volta a DDGI + SSR).
@compute @workgroup_size(8, 8, 1)
fn cs_idle_clear(@builtin(global_invocation_id) gid: vec3<u32>) {
    textureStore(idle_spec_out, vec2<i32>(gid.xy), vec4<f32>(0.0));
    textureStore(idle_opaque_out, vec2<i32>(gid.xy), vec4<f32>(0.0));
    let diff_dims = textureDimensions(idle_diff_out);
    if (gid.x < diff_dims.x && gid.y < diff_dims.y) {
        textureStore(idle_diff_out, vec2<i32>(gid.xy), vec4<f32>(0.0));
    }
}
