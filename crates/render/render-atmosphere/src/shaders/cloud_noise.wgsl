// W28-N1 — amostragem do ruído 3D das nuvens (forma e detalhe) e do curl 2D.
//
// As texturas são geradas uma única vez em CPU (`cloud_noise_cpu.rs`) e enviadas pelo
// `CloudNoise::new` (`cloud_noise.rs`), com filtro trilinear e `address_mode = repeat`; o período
// do campo é 1,0 em coordenadas normalizadas, então repetir não deixa costura.
//
// Este módulo é **concatenado** ao `clouds.wgsl` pela ficha N3: o grupo 0 já é o uniforme do quadro
// e o grupo 1 as saídas do compute, por isso os bindings do ruído ficam no grupo 2 (nenhum grupo
// novo além dele). Nenhum ponto de entrada mora aqui.
//
// Canais:
//   forma.r = Perlin-Worley; forma.g/b/a = Worley em 8, 16 e 32 células por domínio (o r usa um
//   fBm dessas três oitavas).
//   detalhe.rgb = Worley em 2, 4 e 8 células; detalhe.a = 1 (neutro).
//   curl.rg = curl 2D de um potencial Perlin, em [−1, 1].

@group(2) @binding(0) var cloud_shape_texture: texture_3d<f32>;
@group(2) @binding(1) var cloud_detail_texture: texture_3d<f32>;
@group(2) @binding(2) var cloud_curl_texture: texture_2d<f32>;
@group(2) @binding(3) var cloud_noise_sampler: sampler;

// Amostra a forma em `p` (período 1,0, filtro trilinear). Devolve `(Perlin-Worley, Worley4,
// Worley8, Worley16)`; a densidade da nuvem (N3) combina os canais como em `SPEC-ATMOSFERA-V2 §4.1`.
fn sample_cloud_shape(p: vec3<f32>) -> vec4<f32> {
    return textureSampleLevel(cloud_shape_texture, cloud_noise_sampler, p, 0.0);
}

// Amostra o detalhe em `p` (período maior na mesma unidade de domínio; filtro trilinear).
fn sample_cloud_detail(p: vec3<f32>) -> vec4<f32> {
    return textureSampleLevel(cloud_detail_texture, cloud_noise_sampler, p, 0.0);
}

// Amostra o curl 2D em `p` (componentes em [−1, 1]).
fn sample_cloud_curl(p: vec2<f32>) -> vec2<f32> {
    return textureSampleLevel(cloud_curl_texture, cloud_noise_sampler, p, 0.0).rg;
}
