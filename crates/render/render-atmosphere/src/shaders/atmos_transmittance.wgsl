// E6b — geração em compute da LUT de transmitância 256×64 (Rgba16Float), espelho de
// `bruneton_cpu::transmittance_lut`: `T(r, μ) = exp(−∫ β_ext ds)` por ponto médio. Raio que atinge
// o solo devolve 0 (§2.3). Um grupo de trabalho de 64 threads cobre 8 texels por linha.

@group(0) @binding(0) var transmittance_out: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(64)
fn cs_transmittance(@builtin(global_invocation_id) gid: vec3<u32>) {
    let x = gid.x % TRANSMITTANCE_WIDTH;
    let y = gid.x / TRANSMITTANCE_WIDTH;
    if (y >= TRANSMITTANCE_HEIGHT) {
        return;
    }
    let uv_x = (f32(x) + 0.5) / f32(TRANSMITTANCE_WIDTH);
    let uv_y = (f32(y) + 0.5) / f32(TRANSMITTANCE_HEIGHT);
    // Inversa de `transmittance_uv` (mesma conta de `bruneton_cpu::uv_to_rmu`).
    let h_atm = sqrt(R_TOP_KM * R_TOP_KM - R_BOTTOM_KM * R_BOTTOM_KM);
    let rho = ((uv_x - 0.5 / f32(TRANSMITTANCE_WIDTH)) / (1.0 - 1.0 / f32(TRANSMITTANCE_WIDTH))) * h_atm;
    let r = sqrt(rho * rho + R_BOTTOM_KM * R_BOTTOM_KM);
    let d_min = R_TOP_KM - r;
    let d_max = rho + h_atm;
    let d = d_min + ((uv_y - 0.5 / f32(TRANSMITTANCE_HEIGHT)) / (1.0 - 1.0 / f32(TRANSMITTANCE_HEIGHT))) * (d_max - d_min);
    var mu = 1.0;
    if (d > 0.0) {
        mu = clamp((R_TOP_KM * R_TOP_KM - r * r - d * d) / (2.0 * r * d), -1.0, 1.0);
    }
    var t = vec3<f32>(0.0);
    if (!hits_ground(r, mu)) {
        let dist = distance_to_top(r, mu);
        let ds = dist / f32(TRANSMITTANCE_STEPS);
        for (var i = 0u; i < TRANSMITTANCE_STEPS; i++) {
            let s = (f32(i) + 0.5) * ds;
            let r_s = sqrt(r * r + 2.0 * r * s * mu + s * s);
            t += extinction(max(r_s - R_BOTTOM_KM, 0.0)) * ds;
        }
    } else {
        t = vec3<f32>(1e9);
    }
    textureStore(transmittance_out, vec2<i32>(i32(x), i32(y)), vec4<f32>(exp(-t), 1.0));
}
