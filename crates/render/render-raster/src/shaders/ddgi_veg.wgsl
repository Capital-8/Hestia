// Vegetação vista pelos raios das sondas. Sem ela a sonda enxerga chão ensolarado e céu aberto onde há
// copas, e a luz indireta dos troncos vira o rebatimento puro da grama.
// Concatenado com `rt_core.wgsl`, `veg_tlas.wgsl` e `ddgi_trace.wgsl`; substitui `ddgi_veg_stub.wgsl`.

@group(3) @binding(0) var<uniform> pt_tlas_params: PtTlasParams;
@group(3) @binding(1) var<storage, read> pt_veg_nodes: array<Node>;
@group(3) @binding(2) var<storage, read> pt_tlas_instances: array<PtTlasInstance>;
@group(3) @binding(3) var<storage, read> pt_blas_tris: array<Tri>;
@group(3) @binding(4) var<storage, read> pt_blas_surfaces: array<GpuTriSurface>;
@group(3) @binding(5) var<storage, read> pt_alpha_uvs: array<PtTriAlphaUv>;
@group(3) @binding(6) var pt_alpha_atlas: texture_2d_array<f32>;
@group(3) @binding(7) var pt_alpha_sampler: sampler;

fn ddgi_veg_any(origin: vec3<f32>, dir: vec3<f32>, max_t: f32) -> bool {
    return pt_tlas_any(origin, dir, 1e-4, max_t);
}

fn ddgi_veg_closest(origin: vec3<f32>, dir: vec3<f32>, max_t: f32) -> DdgiVegHit {
    let veg = pt_tlas_closest(origin, dir, 1e-4, max_t);
    if (veg.hit.prim == MISS) {
        return DdgiVegHit(false, max_t, vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(0.0), 0.0);
    }
    let s = pt_veg_surface(veg);
    var transmission = 0.0;
    // Mesma classe de folhagem do traçado de caminhos (`emissive_flags.w` entre -11,5 e -9,5).
    if (s.emissive_flags.w >= -11.5 && s.emissive_flags.w <= -9.5) {
        transmission = clamp(-s.emissive_flags.w - 10.0, 0.0, 1.0);
    }
    return DdgiVegHit(true, veg.hit.t, s.normal_pad.xyz, s.albedo_metal.rgb * (1.0 - s.albedo_metal.a), transmission);
}
