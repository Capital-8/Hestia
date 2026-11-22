// Passe de profundidade do CSM (F2.4): só a posição de mundo; a view-projection é a da cascata
// (ortográfica, reverse-Z). Sem corte de faces: paredes finas projetam dos dois lados. O bias do
// receptor fica em `screen.wgsl` (normal geométrica + constante + inclinação), não aqui.

struct ShadowPass {
    view_proj: mat4x4<f32>,
};

@group(0) @binding(0) var<uniform> pass_data: ShadowPass;

@vertex
fn vs_shadow(@location(0) position: vec3<f32>) -> @builtin(position) vec4<f32> {
    return pass_data.view_proj * vec4<f32>(position, 1.0);
}
