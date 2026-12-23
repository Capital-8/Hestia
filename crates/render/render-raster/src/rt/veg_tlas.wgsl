// Travessia da vegetação instanciada (TLAS + BLAS com recorte por alfa), comum ao traçado de caminhos e ao
// traço das sondas. Quem inclui declara os vínculos `pt_tlas_params`, `pt_veg_nodes`, `pt_tlas_instances`,
// `pt_blas_tris`, `pt_alpha_uvs`, `pt_alpha_atlas` e `pt_alpha_sampler`.

struct PtTlasParams {
    instance_count: u32,
    tlas_node_count: u32,
    static_alpha_offset: u32,
    static_alpha_count: u32,
};

struct PtTlasInstance {
    inv_model: mat4x4<f32>,
    model: mat4x4<f32>,
    tint_flags: vec4<f32>,
    offsets: vec4<u32>,
};

struct PtTriAlphaUv {
    uv0: vec2<f32>,
    uv1: vec2<f32>,
    uv2: vec2<f32>,
    layer_cutoff: vec2<f32>,
};

fn pt_alpha_passes(rec: PtTriAlphaUv, u: f32, v: f32) -> bool {
    if (rec.layer_cutoff.x < 0.0) {
        return true;
    }
    let w = 1.0 - u - v;
    let uv = rec.uv0 * w + rec.uv1 * u + rec.uv2 * v;
    let a = textureSampleLevel(pt_alpha_atlas, pt_alpha_sampler, uv, i32(round(rec.layer_cutoff.x)), 0.0).a;
    return a >= rec.layer_cutoff.y;
}

fn pt_blas_closest(node_off: u32, tri_off: u32, alpha_off: u32, origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> Hit {
    var best = Hit(max_t, MISS, 0.0, 0.0);
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, STACK_SIZE>;
    var sp = 1u;
    stack[0] = 0u;
    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;
        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let tri = pt_blas_tris[tri_off + index + i];
                let h = tri_hit(tri, origin, dir, t_min, best.t);
                if (h.x >= 0.0 && h.x < best.t && pt_alpha_passes(pt_alpha_uvs[alpha_off + tri.prim], h.y, h.z)) {
                    best = Hit(h.x, tri.prim, h.y, h.z);
                }
            }
            continue;
        }
        let node = pt_veg_nodes[node_off + index];
        let nl = slab(node.left_min, node.left_max, origin, inv_dir, best.t);
        var nr = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            nr = slab(node.right_min, node.right_max, origin, inv_dir, best.t);
        }
        let el = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let er = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;
        if (nl >= 0.0 && nr >= 0.0) {
            if (nl <= nr) {
                stack[sp] = er;
                stack[sp + 1u] = el;
            } else {
                stack[sp] = el;
                stack[sp + 1u] = er;
            }
            sp = sp + 2u;
        } else if (nl >= 0.0) {
            stack[sp] = el;
            sp = sp + 1u;
        } else if (nr >= 0.0) {
            stack[sp] = er;
            sp = sp + 1u;
        }
    }
    return best;
}

fn pt_blas_any(node_off: u32, tri_off: u32, alpha_off: u32, origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> bool {
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, STACK_SIZE>;
    var sp = 1u;
    stack[0] = 0u;
    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;
        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let tri = pt_blas_tris[tri_off + index + i];
                let h = tri_hit(tri, origin, dir, t_min, max_t);
                if (h.x >= 0.0 && pt_alpha_passes(pt_alpha_uvs[alpha_off + tri.prim], h.y, h.z)) {
                    return true;
                }
            }
            continue;
        }
        let node = pt_veg_nodes[node_off + index];
        let nl = slab(node.left_min, node.left_max, origin, inv_dir, max_t);
        var nr = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            nr = slab(node.right_min, node.right_max, origin, inv_dir, max_t);
        }
        let el = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let er = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;
        if (nl >= 0.0 && nr >= 0.0) {
            if (nl <= nr) {
                stack[sp] = er;
                stack[sp + 1u] = el;
            } else {
                stack[sp] = el;
                stack[sp + 1u] = er;
            }
            sp = sp + 2u;
        } else if (nl >= 0.0) {
            stack[sp] = el;
            sp = sp + 1u;
        } else if (nr >= 0.0) {
            stack[sp] = er;
            sp = sp + 1u;
        }
    }
    return false;
}

fn pt_tlas_any(origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> bool {
    if (pt_tlas_params.instance_count == 0u || pt_tlas_params.tlas_node_count == 0u) {
        return false;
    }
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, STACK_SIZE>;
    var sp = 1u;
    stack[0] = 0u;
    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;
        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let inst = pt_tlas_instances[index + i];
                let lo = (inst.inv_model * vec4<f32>(origin, 1.0)).xyz;
                let ld = (inst.inv_model * vec4<f32>(dir, 0.0)).xyz;
                if (pt_blas_any(inst.offsets.x, inst.offsets.y, inst.offsets.w, lo, ld, t_min, max_t)) {
                    return true;
                }
            }
            continue;
        }
        let node = pt_veg_nodes[index];
        let nl = slab(node.left_min, node.left_max, origin, inv_dir, max_t);
        var nr = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            nr = slab(node.right_min, node.right_max, origin, inv_dir, max_t);
        }
        let el = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let er = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;
        if (nl >= 0.0 && nr >= 0.0) {
            if (nl <= nr) {
                stack[sp] = er;
                stack[sp + 1u] = el;
            } else {
                stack[sp] = el;
                stack[sp + 1u] = er;
            }
            sp = sp + 2u;
        } else if (nl >= 0.0) {
            stack[sp] = el;
            sp = sp + 1u;
        } else if (nr >= 0.0) {
            stack[sp] = er;
            sp = sp + 1u;
        }
    }
    return false;
}

struct PtVegHit {
    hit: Hit,
    instance: u32,
};

// Folha ou tronco mais próximo antes de `max_t` (`hit.prim == MISS` se não houver).
fn pt_tlas_closest(origin: vec3<f32>, dir: vec3<f32>, t_min: f32, max_t: f32) -> PtVegHit {
    var best = PtVegHit(Hit(max_t, MISS, 0.0, 0.0), 0u);
    if (pt_tlas_params.instance_count == 0u || pt_tlas_params.tlas_node_count == 0u) {
        return best;
    }
    let inv_dir = vec3<f32>(safe_inv(dir.x), safe_inv(dir.y), safe_inv(dir.z));
    var stack: array<u32, STACK_SIZE>;
    var sp = 1u;
    stack[0] = 0u;
    while (sp > 0u) {
        sp = sp - 1u;
        let entry = stack[sp];
        let count = entry >> ENTRY_COUNT_SHIFT;
        let index = entry & ENTRY_INDEX_MASK;
        if (count > 0u) {
            for (var i = 0u; i < count; i = i + 1u) {
                let inst = pt_tlas_instances[index + i];
                let lo = (inst.inv_model * vec4<f32>(origin, 1.0)).xyz;
                let ld = (inst.inv_model * vec4<f32>(dir, 0.0)).xyz;
                let bh = pt_blas_closest(inst.offsets.x, inst.offsets.y, inst.offsets.w, lo, ld, t_min, best.hit.t);
                if (bh.prim != MISS && bh.t < best.hit.t) {
                    best = PtVegHit(bh, index + i);
                }
            }
            continue;
        }
        let node = pt_veg_nodes[index];
        let nl = slab(node.left_min, node.left_max, origin, inv_dir, best.hit.t);
        var nr = -1.0;
        if (node.right_count != 0u || node.right_child != 0u) {
            nr = slab(node.right_min, node.right_max, origin, inv_dir, best.hit.t);
        }
        let el = (node.left_count << ENTRY_COUNT_SHIFT) | node.left_child;
        let er = (node.right_count << ENTRY_COUNT_SHIFT) | node.right_child;
        if (nl >= 0.0 && nr >= 0.0) {
            if (nl <= nr) {
                stack[sp] = er;
                stack[sp + 1u] = el;
            } else {
                stack[sp] = el;
                stack[sp + 1u] = er;
            }
            sp = sp + 2u;
        } else if (nl >= 0.0) {
            stack[sp] = el;
            sp = sp + 1u;
        } else if (nr >= 0.0) {
            stack[sp] = er;
            sp = sp + 1u;
        }
    }
    return best;
}

// Superfície do acerto, com o tom da instância e a normal levada ao mundo.
fn pt_veg_surface(veg: PtVegHit) -> GpuTriSurface {
    let inst = pt_tlas_instances[veg.instance];
    var s = pt_blas_surfaces[inst.offsets.z + veg.hit.prim];
    s.albedo_metal = vec4<f32>(s.albedo_metal.rgb * inst.tint_flags.rgb, s.albedo_metal.a);
    let wn = (transpose(inst.inv_model) * vec4<f32>(s.normal_pad.xyz, 0.0)).xyz;
    let wn_len = length(wn);
    s.normal_pad = vec4<f32>(select(vec3<f32>(0.0, 0.0, 1.0), wn / wn_len, wn_len > 1e-6), s.normal_pad.w);
    return s;
}
