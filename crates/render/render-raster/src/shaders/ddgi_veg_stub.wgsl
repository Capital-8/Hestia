// Cena sem vegetação instanciada (ou dispositivo sem vínculos suficientes): os raios das sondas só veem o
// BVH e o chão.

fn ddgi_veg_any(origin: vec3<f32>, dir: vec3<f32>, max_t: f32) -> bool {
    return false;
}

fn ddgi_veg_closest(origin: vec3<f32>, dir: vec3<f32>, max_t: f32) -> DdgiVegHit {
    return DdgiVegHit(false, max_t, vec3<f32>(0.0, 0.0, 1.0), vec3<f32>(0.0), 0.0);
}
