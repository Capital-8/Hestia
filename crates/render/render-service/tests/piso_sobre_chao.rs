//! Regressão da "textura do piso brigando com a do mundo": o plano do chão sintético fica em Z = 0,
//! a mesma cota do topo do piso do Térreo, e os dois competiam em profundidade (z-fighting, pior
//! com o jitter do TAA). O chão do mundo precisa ficar sempre atrás de qualquer superfície do
//! projeto. Pula sem GPU/adaptador.
//!
//! Desde a máscara por profundidade (`docs/render/PISO-MASCARA.md`) o chão nem é desenhado na visão
//! primária onde o projeto está a menos de 2 cm dele. Os testes cobrem: várias distâncias (com `far`
//! grande), TAA ligado/desligado, o terreno `project` com `entityId`, e a borda de laje (sem vão nem
//! vazamento). Todos são de GPU e ficam `#[ignore]`: rodam só na validação de qualidade
//! (`cargo test -p render-service --test piso_sobre_chao -- --ignored --test-threads=1`).

mod common;

use render_core::scene::{MeshArrays, MeshGroup, SceneHash, SceneSnapshot, Terrain};
use render_core::settings::{GroundMode, RenderSettings};
use render_core::{Camera, Vec3};
use render_service::frame_graph::FrameGraph;
use render_service::ground::{ground_plane, GROUND_ENTITY_ID};

/// Um dispositivo wgpu por vez (vários ao mesmo tempo derrubam o driver).
static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const W: u32 = 320;
const H: u32 = 180;

/// Piso de 40 × 40 m cujo topo está exatamente em z = 0 (cota do chão do mundo).
fn scene() -> SceneSnapshot {
    let positions = vec![-20.0, -20.0, 0.0, 20.0, -20.0, 0.0, 20.0, 20.0, 0.0, -20.0, 20.0, 0.0];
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
        material_id: Some("piso".to_owned()),
    }];
    let mut snapshot = common::inline_snapshot(1, vec![common::inline_mesh_entity("piso", arrays, groups)]);
    let mut material = common::material("piso");
    material.color = "#c04030".to_owned();
    snapshot.materials.push(material);
    snapshot.scene_hash = SceneHash::sha256(render_core::scene_hash(&snapshot));
    snapshot
}

fn center_pixel(pixels: &[u8]) -> [u8; 3] {
    let at = (((H / 2) * W + W / 2) * 4) as usize;
    [pixels[at], pixels[at + 1], pixels[at + 2]]
}

/// Maior diferença por canal numa janela 9 × 9 em torno do centro entre dois quadros.
fn window_max_diff(a: &[u8], b: &[u8]) -> u8 {
    let mut worst = 0u8;
    for y in (H / 2 - 4)..=(H / 2 + 4) {
        for x in (W / 2 - 4)..=(W / 2 + 4) {
            let at = ((y * W + x) * 4) as usize;
            for c in 0..3 {
                worst = worst.max(a[at + c].abs_diff(b[at + c]));
            }
        }
    }
    worst
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn piso_na_cota_do_chao_do_mundo_nao_briga_em_profundidade() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut graph = match FrameGraph::new(W, H) {
        Ok(graph) => graph,
        Err(error) => {
            eprintln!("piso_sobre_chao: teste ignorado — sem GPU/wgpu nesta máquina ({error})");
            return;
        }
    };
    graph.set_gi_override(Some(false));
    graph.set_ssr_override(Some(false));
    let snapshot = scene();
    // (posição da câmera): ~6 m (de cima), ~25 m e ~90 m (rasante), todas olhando o centro do piso.
    let cameras = [Vec3::new(0.0, -2.0, 6.0), Vec3::new(0.0, -22.0, 12.0), Vec3::new(0.0, -85.0, 30.0)];
    for (index, eye) in cameras.iter().enumerate() {
        let camera = Camera {
            fov_y: 40.0_f32.to_radians(),
            near: 0.1,
            far: 1000.0,
            ..Camera::look_at(*eye, Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 0.0, 1.0))
        };
        for taa in [false, true] {
            let mut settings = RenderSettings::default();
            settings.atmosphere.exposure.auto = false;
            settings.quality.temporal_aa = taa;
            // Mede a máscara, não o pós: sem bloom (o brilho legítimo do chão claro somaria ~3/255 ao piso).
            settings.atmosphere.grade.bloom = 0.0;
            settings.atmosphere.clouds.density = 0.0;
            settings.atmosphere.clouds.cirrus = 0.0;

            // Referência: o mesmo piso sem chão do mundo.
            settings.ground.mode = GroundMode::None;
            let reference = graph.run_frame(&snapshot, &camera, &settings).expect("frame sem chão").pixels;
            let expected = center_pixel(&reference);
            assert!(expected[0] > expected[2] + 20, "o piso deve ser avermelhado: {expected:?}");

            // Com o chão do mundo (padrão): 3 quadros consecutivos = 3 jitters diferentes.
            settings.ground.mode = GroundMode::Project;
            for jitter in 0..3 {
                let frame = graph.run_frame(&snapshot, &camera, &settings).expect("frame com chão").pixels;
                let got = center_pixel(&frame);
                for c in 0..3 {
                    assert!(
                        got[c].abs_diff(expected[c]) <= 2,
                        "câmera {index} taa={taa} jitter {jitter}: piso {got:?} ≠ referência {expected:?} (chão do mundo vazou)"
                    );
                }
                let diff = window_max_diff(&frame, &reference);
                assert!(
                    diff <= 2,
                    "câmera {index} taa={taa} jitter {jitter}: janela central difere {diff}/255 da referência"
                );
            }
        }
    }
}

// --- Máscara por profundidade: distância grande, terreno `project`, borda de laje ---------------

fn graph_or_skip(name: &str) -> Option<FrameGraph> {
    match FrameGraph::new(W, H) {
        Ok(mut graph) => {
            graph.set_gi_override(Some(false));
            graph.set_ssr_override(Some(false));
            Some(graph)
        }
        Err(error) => {
            eprintln!("{name}: teste ignorado — sem GPU/wgpu nesta máquina ({error})");
            None
        }
    }
}

fn settings_for(mode: GroundMode, taa: bool) -> RenderSettings {
    let mut settings = RenderSettings::default();
    settings.atmosphere.exposure.auto = false;
    settings.quality.temporal_aa = taa;
    settings.ground.mode = mode;
    // Estes testes medem a máscara de profundidade do chão, não o pós: o bloom (padrão 0,1, ligado em W14a)
    // soma o brilho legítimo do chão claro por cima do piso e mudaria os pixels comparados em ~3/255.
    settings.atmosphere.grade.bloom = 0.0;
    settings.atmosphere.clouds.density = 0.0;
    settings.atmosphere.clouds.cirrus = 0.0;
    settings
}

fn camera_at(eye: Vec3, target: Vec3, far: f32) -> Camera {
    Camera {
        fov_y: 40.0_f32.to_radians(),
        near: 0.1,
        far,
        ..Camera::look_at(eye, target, Vec3::new(0.0, 0.0, 1.0))
    }
}

fn finish(mut snapshot: SceneSnapshot) -> SceneSnapshot {
    snapshot.scene_hash = SceneHash::sha256(render_core::scene_hash(&snapshot));
    snapshot
}

/// Caixa alinhada aos eixos com faces próprias (24 vértices, normais por face), um único grupo.
fn box_arrays(min: [f32; 3], max: [f32; 3]) -> MeshArrays {
    let [x0, y0, z0] = min;
    let [x1, y1, z1] = max;
    // (normal, quatro cantos em sentido anti-horário visto de fora)
    let faces: [([f32; 3], [[f32; 3]; 4]); 6] = [
        ([0.0, 0.0, 1.0], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]),
        ([0.0, 0.0, -1.0], [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]]),
        ([0.0, -1.0, 0.0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]),
        ([0.0, 1.0, 0.0], [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]]),
        ([-1.0, 0.0, 0.0], [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]]),
        ([1.0, 0.0, 0.0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]),
    ];
    let mut arrays = MeshArrays {
        positions: Vec::new(),
        normals: Vec::new(),
        uvs: Vec::new(),
        indices: Vec::new(),
        wind_weights: Vec::new(),
    };
    for (normal, corners) in faces {
        let base = (arrays.positions.len() / 3) as u32;
        for corner in corners {
            arrays.positions.extend_from_slice(&corner);
            arrays.normals.extend_from_slice(&normal);
        }
        arrays.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
    arrays
}

fn single_group(index_count: usize, material: &str) -> Vec<MeshGroup> {
    vec![MeshGroup {
        start: 0,
        count: index_count as u32,
        material_id: Some(material.to_owned()),
    }]
}

fn colored_material(id: &str, color: &str) -> render_core::scene::SceneMaterial {
    let mut material = common::material(id);
    material.color = color.to_owned();
    material
}

/// Laje de 10 × 10 m, topo em z = 0 e 30 cm de espessura (borda visível), sobre o chão do mundo.
fn slab_scene() -> SceneSnapshot {
    let arrays = box_arrays([-5.0, -5.0, -0.3], [5.0, 5.0, 0.0]);
    let groups = single_group(arrays.indices.len(), "laje");
    let mut snapshot = common::inline_snapshot(1, vec![common::inline_mesh_entity("laje", arrays, groups)]);
    snapshot.materials.push(colored_material("laje", "#c04030"));
    finish(snapshot)
}

/// Piso de `half` metros de meia-largura com o topo em z = 0 (para câmeras distantes).
fn big_floor_scene(half: f32) -> SceneSnapshot {
    let positions = vec![-half, -half, 0.0, half, -half, 0.0, half, half, 0.0, -half, half, 0.0];
    let arrays = MeshArrays {
        positions,
        normals: [0.0, 0.0, 1.0].repeat(4),
        uvs: Vec::new(),
        indices: vec![0, 1, 2, 0, 2, 3],
        wind_weights: Vec::new(),
    };
    let mut snapshot = common::inline_snapshot(1, vec![common::inline_mesh_entity("piso", arrays, single_group(6, "piso"))]);
    snapshot.materials.push(colored_material("piso", "#c04030"));
    finish(snapshot)
}

/// Rampa de terreno (`terrain.entityId`): z = 0,05·y, de −1,5 m (y = −30) a +1,5 m (y = +30),
/// cruzando a cota do chão do mundo em y = 0.
fn ramp_terrain_scene() -> SceneSnapshot {
    let positions = vec![-30.0, -30.0, -1.5, 30.0, -30.0, -1.5, 30.0, 30.0, 1.5, -30.0, 30.0, 1.5];
    let slope_normal = {
        let length = (0.05_f32 * 0.05 + 1.0).sqrt();
        [0.0, -0.05 / length, 1.0 / length]
    };
    let arrays = MeshArrays {
        positions,
        normals: slope_normal.repeat(4),
        uvs: Vec::new(),
        indices: vec![0, 1, 2, 0, 2, 3],
        wind_weights: Vec::new(),
    };
    let mut entity = common::inline_mesh_entity("terreno", arrays, single_group(6, "terra"));
    entity.kind = "terrain".to_owned();
    let mut snapshot = common::inline_snapshot(1, vec![entity]);
    snapshot.materials.push(colored_material("terra", "#3f7a2a"));
    snapshot.terrain = Terrain {
        entity_id: Some("terreno".to_owned()),
        ..Terrain::default()
    };
    finish(snapshot)
}

/// Referência do chão **sem máscara**: o mesmo plano que o modo `plane` gera, mas como entidade comum
/// da cena (passa pelo passe do projeto, com o rebaixamento de 1 cm). Renderizada com `GroundMode::None`.
fn with_ground_as_project_entity(scene: &SceneSnapshot, settings: &RenderSettings, far: f32) -> SceneSnapshot {
    let plan = ground_plane(settings, scene, far);
    let mut entity = plan.entity.expect("plano do chão");
    entity.id = format!("{GROUND_ENTITY_ID}.ref");
    let mut out = scene.clone();
    out.entities.push(entity);
    out.materials.push(plan.material.expect("material do chão"));
    finish(out)
}

fn pixel_at(pixels: &[u8], x: u32, y: u32) -> [u8; 3] {
    let at = ((y * W + x) * 4) as usize;
    [pixels[at], pixels[at + 1], pixels[at + 2]]
}

/// Pixel (x, y) onde o ponto de mundo cai (sem jitter), ou `None` fora da tela.
fn project_to_pixel(camera: &Camera, point: Vec3) -> Option<(u32, u32)> {
    let vp = camera.view_projection(W as f32 / H as f32, true)?;
    let clip = vp.mul_vec4([point.x, point.y, point.z, 1.0]);
    if clip[3] <= 0.0 {
        return None;
    }
    let (ndc_x, ndc_y) = (clip[0] / clip[3], clip[1] / clip[3]);
    let (px, py) = ((ndc_x * 0.5 + 0.5) * W as f32, (0.5 - ndc_y * 0.5) * H as f32);
    (px >= 4.0 && py >= 4.0 && px < (W - 4) as f32 && py < (H - 4) as f32).then_some((px as u32, py as u32))
}

/// Quantos pixels diferem mais que `threshold` (em algum canal) entre dois quadros.
fn differing_pixels(a: &[u8], b: &[u8], threshold: u8) -> usize {
    a.chunks_exact(4)
        .zip(b.chunks_exact(4))
        .filter(|(p, q)| (0..3).any(|c| p[c].abs_diff(q[c]) > threshold))
        .count()
}

/// Mesmo piso em z = 0, câmeras bem distantes e `far` grande (a precisão da profundidade cai com a
/// distância): o chão do mundo não pode vazar sobre o piso, com TAA ligado e desligado.
#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn piso_na_cota_do_chao_com_camera_distante_e_far_grande() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut graph) = graph_or_skip("piso_sobre_chao distante") else { return };
    let snapshot = big_floor_scene(400.0);
    // (olho, far): ~280 m, ~700 m e ~1,6 km do centro, todas de cima (o piso de 800 m cobre o centro).
    let cases = [
        (Vec3::new(0.0, -250.0, 120.0), 3_000.0),
        (Vec3::new(0.0, -600.0, 350.0), 3_000.0),
        (Vec3::new(0.0, -1_200.0, 1_000.0), 5_000.0),
    ];
    for (index, (eye, far)) in cases.iter().enumerate() {
        let camera = camera_at(*eye, Vec3::new(0.0, 0.0, 0.0), *far);
        for taa in [false, true] {
            let mut settings = settings_for(GroundMode::None, taa);
            let reference = graph.run_frame(&snapshot, &camera, &settings).expect("frame sem chão").pixels;
            let expected = center_pixel(&reference);
            assert!(expected[0] > expected[2] + 20, "o piso deve ser avermelhado: {expected:?}");

            settings.ground.mode = GroundMode::Project;
            for jitter in 0..4 {
                let frame = graph.run_frame(&snapshot, &camera, &settings).expect("frame com chão").pixels;
                let diff = window_max_diff(&frame, &reference);
                assert!(
                    diff <= 2,
                    "câmera {index} (far {far}) taa={taa} jitter {jitter}: janela central difere {diff}/255 (chão vazou)"
                );
            }
        }
    }
}

/// Terreno do projeto como `terrain.entityId`: em `project` não há plano (o terreno é o chão) e o
/// quadro é idêntico ao de `none`; em `plane` o plano é mascarado onde a rampa está a menos de 2 cm
/// dele, cobre a rampa abaixo do nível e some atrás da rampa acima do nível.
#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn terreno_project_com_entity_id_cobre_o_chao_so_onde_esta_acima_ou_coplanar() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut graph) = graph_or_skip("piso_sobre_chao terreno") else { return };
    let snapshot = ramp_terrain_scene();
    let far = 1_000.0;

    // 1) `project` com terreno presente: nada de plano, idêntico a `none`.
    let wide = camera_at(Vec3::new(0.0, -25.0, 25.0), Vec3::new(0.0, 0.0, 0.0), far);
    let none = graph.run_frame(&snapshot, &wide, &settings_for(GroundMode::None, false)).expect("none").pixels;
    let project = graph
        .run_frame(&snapshot, &wide, &settings_for(GroundMode::Project, false))
        .expect("project")
        .pixels;
    let diff = differing_pixels(&none, &project, 0);
    assert_eq!(
        diff, 0,
        "`project` com terreno presente difere de `none` em {diff} px (não deveria haver plano)"
    );

    // 2) `plane` com o terreno presente (plano a −1 cm, rampa cruzando z = 0). Referência B = chão como
    // entidade comum (sem máscara); referência N = sem chão.
    let settings = settings_for(GroundMode::Plane, false);
    let with_ref = with_ground_as_project_entity(&snapshot, &settings, far);
    let masked = graph.run_frame(&snapshot, &wide, &settings).expect("plane mascarado").pixels;
    let unmasked = graph
        .run_frame(&with_ref, &wide, &settings_for(GroundMode::None, false))
        .expect("chão comum")
        .pixels;
    let bare = graph
        .run_frame(&snapshot, &wide, &settings_for(GroundMode::None, false))
        .expect("sem chão")
        .pixels;

    // Rampa 50 cm ABAIXO do chão (y = −10): o chão cobre a rampa (igual à referência sem máscara).
    let (x, y) = project_to_pixel(&wide, Vec3::new(0.0, -10.0, -0.5)).expect("ponto abaixo do nível na tela");
    let (got, want, rampa) = (pixel_at(&masked, x, y), pixel_at(&unmasked, x, y), pixel_at(&bare, x, y));
    assert!(
        (0..3).all(|c| got[c].abs_diff(want[c]) <= 2),
        "rampa abaixo do nível: {got:?} ≠ chão comum {want:?}"
    );
    assert!(
        (0..3).any(|c| got[c].abs_diff(rampa[c]) > 8),
        "rampa abaixo do nível: o chão deveria cobrir a rampa ({got:?} = {rampa:?})"
    );

    // Rampa 50 cm ACIMA do chão (y = +10): a rampa cobre o chão.
    let (x, y) = project_to_pixel(&wide, Vec3::new(0.0, 10.0, 0.5)).expect("ponto acima do nível na tela");
    let (got, want, rampa) = (pixel_at(&masked, x, y), pixel_at(&unmasked, x, y), pixel_at(&bare, x, y));
    assert!(
        (0..3).all(|c| got[c].abs_diff(want[c]) <= 2 && got[c].abs_diff(rampa[c]) <= 2),
        "rampa acima do nível: {got:?} / {want:?} / {rampa:?}"
    );

    // Faixa coplanar: rampa em y = −0,4 m está a 1 cm ABAIXO do chão (z = −0,02 contra −0,01). Com a
    // máscara (|Δ| < 2 cm) a rampa aparece; a referência sem máscara mostra o chão.
    let close = camera_at(Vec3::new(0.0, -3.0, 12.0), Vec3::new(0.0, -0.4, -0.02), far);
    let masked = graph.run_frame(&snapshot, &close, &settings).expect("faixa mascarada").pixels;
    let bare = graph
        .run_frame(&snapshot, &close, &settings_for(GroundMode::None, false))
        .expect("faixa sem chão")
        .pixels;
    let (x, y) = project_to_pixel(&close, Vec3::new(0.0, -0.4, -0.02)).expect("faixa coplanar na tela");
    let (got, rampa) = (pixel_at(&masked, x, y), pixel_at(&bare, x, y));
    assert!(
        (0..3).all(|c| got[c].abs_diff(rampa[c]) <= 2),
        "faixa coplanar: a rampa deveria aparecer ({got:?} ≠ {rampa:?})"
    );
}

/// Borda da laje (30 cm de espessura, topo em z = 0 sobre o chão a −1 cm): com a máscara o quadro é
/// o mesmo da referência com o chão como entidade comum — sem vão (céu/preto), sem vazamento do
/// chão sobre o topo e sem perder a sombra de contato (o chão segue na CSM e no BVH do RT).
#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn borda_de_laje_sem_vao_nem_vazamento_e_com_sombra_de_contato() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut graph) = graph_or_skip("piso_sobre_chao borda") else { return };
    let snapshot = slab_scene();
    let far = 1_000.0;
    let cameras = [
        // de cima, sobre a quina; oblíqua e quase rasante, mostrando a face lateral da laje.
        camera_at(Vec3::new(4.0, -9.0, 14.0), Vec3::new(4.0, -5.0, 0.0), far),
        camera_at(Vec3::new(12.0, -14.0, 6.0), Vec3::new(5.0, -5.0, 0.0), far),
        camera_at(Vec3::new(2.0, -40.0, 2.5), Vec3::new(0.0, -5.0, 0.0), far),
    ];
    for (index, camera) in cameras.iter().enumerate() {
        for shadows in [true, false] {
            let mut settings = settings_for(GroundMode::Plane, false);
            settings.shadows.enabled = shadows;
            let reference_scene = with_ground_as_project_entity(&snapshot, &settings, far);
            let mut reference_settings = settings.clone();
            reference_settings.ground.mode = GroundMode::None;

            let masked = graph.run_frame(&snapshot, camera, &settings).expect("chão mascarado").pixels;
            let reference = graph.run_frame(&reference_scene, camera, &reference_settings).expect("chão comum").pixels;
            // Faixa ESPERADA da máscara: com a tolerância de 2 cm, a face lateral da laje aparece até ~2 cm abaixo do nível do
            // chão (na referência o chão a cobre). É o mesmo mecanismo que mostra o terreno coplanar 1 cm abaixo (V28), não vão.
            // Medido na GPU (2026-11-23): câmera 1 = 82 px (0,14 %), os mesmos com e sem sombra, todos ESCUROS (face da laje em
            // sombra), 39 idênticos ao quadro SEM chão; cameras 0 e 2 = 0 px. Um vão ou vazamento real seria dezenas de vezes maior.
            let differing = differing_pixels(&masked, &reference, 3);
            let allowed = (W * H * 3 / 1000) as usize; // 0,3 %: o dobro da faixa medida
            assert!(
                differing <= allowed,
                "câmera {index} sombras={shadows}: {differing} px diferem da referência sem máscara (permitido {allowed}): vão, vazamento ou sombra perdida"
            );
            // Vazamento do chão claro sobre o topo da laje (ou vão mostrando o fundo) = pixel MAIS CLARO que a referência.
            // A faixa esperada só escurece (face lateral em sombra): nenhum pixel pode clarear mais de 40 em algum canal.
            let mais_claros = masked
                .chunks_exact(4)
                .zip(reference.chunks_exact(4))
                .filter(|(p, q)| (0..3).any(|c| p[c] > q[c].saturating_add(40)))
                .count();
            assert_eq!(
                mais_claros, 0,
                "câmera {index} sombras={shadows}: {mais_claros} px mais claros que a referência (vazamento do chão ou vão)"
            );
        }
    }
}

/// Câmera dentro da tolerância de 2 cm: topo do piso 1,5 cm ACIMA e 1,5 cm ABAIXO do chão. O primeiro
/// aparece sempre; o segundo também (|Δ| < 2 cm, máscara), sem cintilar entre quadros jitterados.
#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn piso_a_poucos_milimetros_do_chao_aparece_estavel_com_taa() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut graph) = graph_or_skip("piso_sobre_chao milimetros") else {
        return;
    };
    let camera = camera_at(Vec3::new(0.0, -12.0, 9.0), Vec3::new(0.0, 0.0, 0.0), 1_000.0);
    for top in [0.015_f32, -0.025] {
        // topo em `top` m; o chão fica em −0,01 m: Δ = +2,5 cm (acima, vence por profundidade) e −1,5 cm (mascarado).
        let positions = vec![-20.0, -20.0, top, 20.0, -20.0, top, 20.0, 20.0, top, -20.0, 20.0, top];
        let arrays = MeshArrays {
            positions,
            normals: [0.0, 0.0, 1.0].repeat(4),
            uvs: Vec::new(),
            indices: vec![0, 1, 2, 0, 2, 3],
            wind_weights: Vec::new(),
        };
        let mut snapshot = common::inline_snapshot(1, vec![common::inline_mesh_entity("piso", arrays, single_group(6, "piso"))]);
        snapshot.materials.push(colored_material("piso", "#c04030"));
        let snapshot = finish(snapshot);
        let mut settings = settings_for(GroundMode::None, true);
        let reference = graph.run_frame(&snapshot, &camera, &settings).expect("sem chão").pixels;
        settings.ground.mode = GroundMode::Project;
        let expected = center_pixel(&reference);
        // `top = −2,5 cm` está 1,5 cm abaixo do chão: mascarado ⇒ piso visível; `+1,5 cm` está acima ⇒ piso visível.
        for jitter in 0..4 {
            let frame = graph.run_frame(&snapshot, &camera, &settings).expect("com chão").pixels;
            let diff = window_max_diff(&frame, &reference);
            assert!(
                diff <= 2,
                "topo {top} m jitter {jitter}: centro {:?} ≠ {expected:?} ({diff}/255)",
                center_pixel(&frame)
            );
        }
    }
}
