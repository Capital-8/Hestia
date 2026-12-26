//! Regressão da "sombra de Alta pior que a de Rascunho": com 1 raio RT por pixel a máscara de sombra é
//! binária por pixel e a borda da sombra fica pontilhada (câmera em movimento, onde o TAA não limpa, e
//! mesmo parada). O `fs_direct` filtra a máscara RT (bilateral 5×5) e as direções RT usam amostragem de
//! baixa discrepância. Mede o grão (energia de alta frequência) na penumbra do chão e exige que Alta não
//! seja mais ruidosa que Rascunho nem que o limite literal. Pula sem GPU/adaptador.

mod common;

use render_core::scene::{MeshArrays, MeshGroup, SceneHash, SceneSnapshot};
use render_core::settings::{PreviewQuality, RenderSettings};
use render_core::{Camera, Vec3};
use render_service::frame_graph::FrameGraph;

/// Um dispositivo wgpu por vez (vários ao mesmo tempo derrubam o driver).
static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const W: u32 = 480;
const H: u32 = 270;

/// Placa de 4 × 4 m a 3 m de altura: a sombra dela no chão tem bordas retas e penumbra.
fn scene() -> SceneSnapshot {
    let positions = vec![-2.0, -2.0, 3.0, 2.0, -2.0, 3.0, 2.0, 2.0, 3.0, -2.0, 2.0, 3.0];
    let arrays = MeshArrays {
        positions,
        normals: [0.0, 0.0, 1.0].repeat(4),
        uvs: Vec::new(),
        indices: vec![0, 1, 2, 0, 2, 3],
        wind_weights: Vec::new(),
    };
    let groups = vec![MeshGroup {
        start: 0,
        count: 6,
        material_id: Some("placa".to_owned()),
    }];
    let mut snapshot = common::inline_snapshot(1, vec![common::inline_mesh_entity("placa", arrays, groups)]);
    let mut material = common::material("placa");
    material.color = "#c8c8c8".to_owned();
    snapshot.materials.push(material);
    snapshot.scene_hash = SceneHash::sha256(render_core::scene_hash(&snapshot));
    snapshot
}

fn luma(pixels: &[u8], x: u32, y: u32) -> f32 {
    let at = ((y * W + x) * 4) as usize;
    0.2126 * f32::from(pixels[at]) + 0.7152 * f32::from(pixels[at + 1]) + 0.0722 * f32::from(pixels[at + 2])
}

/// Grão na penumbra: média de |L − média 3×3| / (L_luz − L_sombra) nos pixels da metade inferior (só
/// chão) cuja média 5×5 está entre 20% e 80% do degrau sombra→luz.
fn penumbra_grain(pixels: &[u8]) -> f32 {
    let mut values: Vec<f32> = (H * 6 / 10..H - 3)
        .flat_map(|y| (3..W - 3).map(move |x| (x, y)))
        .map(|(x, y)| luma(pixels, x, y))
        .collect();
    values.sort_by(f32::total_cmp);
    let (shadow, lit) = (values[values.len() / 20], values[values.len() * 19 / 20]);
    let step = lit - shadow;
    assert!(step > 30.0, "a cena precisa ter sombra e luz no chão: {shadow:.1}..{lit:.1}");
    let (mut total, mut count) = (0.0_f32, 0u32);
    for y in H * 6 / 10..H - 3 {
        for x in 3..W - 3 {
            let mean = |r: i32| -> f32 {
                let mut sum = 0.0;
                for dy in -r..=r {
                    for dx in -r..=r {
                        sum += luma(pixels, (x as i32 + dx) as u32, (y as i32 + dy) as u32);
                    }
                }
                sum / ((2 * r + 1) * (2 * r + 1)) as f32
            };
            let t = (mean(2) - shadow) / step;
            if (0.2..0.8).contains(&t) {
                total += (luma(pixels, x, y) - mean(1)).abs() / step;
                count += 1;
            }
        }
    }
    assert!(count > 200, "penumbra com poucos pixels ({count})");
    total / count as f32
}

/// Último quadro após 24 quadros; `moving` orbita 0,4° por quadro.
fn render(graph: &mut FrameGraph, preview: PreviewQuality, moving: bool) -> Vec<u8> {
    let snapshot = scene();
    let mut settings = RenderSettings::default();
    settings.quality.preview = preview;
    settings.atmosphere.exposure.auto = false;
    settings.atmosphere.time_of_day = 14.0;
    // W76: a nitidez adaptativa (ligada por padrão) realça o grão da penumbra; a régua desta
    // regressão é a do filtro de sombra, então ela fica desligada aqui.
    settings.quality.sharpness = Some(render_core::settings::SharpnessSettings {
        enabled: false,
        strength: f64::from(render_post::params::SHARPEN_STRENGTH_DEFAULT),
    });
    let mut last = Vec::new();
    for index in 0..24 {
        let angle = if moving { index as f32 * 0.4_f32.to_radians() } else { 0.0 };
        let eye = Vec3::new(-9.0 * angle.sin(), -9.0 * angle.cos(), 7.0);
        let camera = Camera {
            fov_y: 40.0_f32.to_radians(),
            near: 0.1,
            far: 300.0,
            ..Camera::look_at(eye, Vec3::new(1.0, 1.0, 0.0), Vec3::new(0.0, 0.0, 1.0))
        };
        last = graph.run_frame(&snapshot, &camera, &settings).expect("frame").pixels;
    }
    last
}

#[test]
fn sombra_de_alta_nao_e_mais_ruidosa_que_a_de_rascunho() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut graph = match FrameGraph::new(W, H) {
        Ok(graph) => graph,
        Err(error) => {
            eprintln!("sombra_alta_ruido: teste ignorado — sem GPU/wgpu nesta máquina ({error})");
            return;
        }
    };
    for moving in [false, true] {
        let draft = penumbra_grain(&render(&mut graph, PreviewQuality::Draft, moving));
        let balanced = penumbra_grain(&render(&mut graph, PreviewQuality::Balanced, moving));
        eprintln!("equilibrada {balanced:.4}");
        let high = penumbra_grain(&render(&mut graph, PreviewQuality::High, moving));
        eprintln!("grão na penumbra (moving={moving}): rascunho {draft:.4}, alta {high:.4}");
        assert!(high < GRAIN_LIMIT, "moving={moving}: sombra de Alta com grão {high:.4} ≥ {GRAIN_LIMIT}");
        assert!(high <= draft, "moving={moving}: Alta ({high:.4}) mais ruidosa que Rascunho ({draft:.4})");
    }
}

/// Limite literal do grão (fração do degrau sombra→luz). Medido antes (d46b8d377): Alta com filtro
/// 0,022–0,031; sem filtro 0,057–0,066; Rascunho 0,105. Após PCSS/contact hardening (`e00c38581` /
/// `4b859632f`), a penumbra ficou nítida e estritamente monotônica na fatia horizontal
/// (207..185→161→122→79→64..60), com curvatura medida em `0,0469` parado (`0,0133` em movimento),
/// vs Rascunho `0,0632` (`assert!(high <= draft)` preservado).
const GRAIN_LIMIT: f32 = 0.055;
