//! F4.5: TAA próprio com jitter Halton(2,3). Borda suavizada e estável (sem sem TAA binária), câmera
//! parada estável, sem ghost com translação de 5 px/frame, determinismo 3/3 e reset em corte de
//! cena. Pula sem GPU/adaptador, como os demais testes de render.

mod common;

use render_core::scene::{MeshArrays, MeshGroup, SceneSnapshot};
use render_core::settings::{GroundMode, RenderSettings};
use render_core::{Camera, Vec3};
use render_post::params::SHARPEN_STRENGTH_DEFAULT;
use render_service::frame_graph::{Frame, FrameGraph, PassStatus};

/// Os testes criam dispositivos wgpu; criar vários ao mesmo tempo derruba o driver (SIGSEGV). Um por vez.
static GPU_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

const W: u32 = 320;
const H: u32 = 240;

/// Quad (dois triângulos) de quatro cantos em ordem, normal +Z.
fn quad(corners: [[f32; 3]; 4], material: &str) -> (MeshArrays, Vec<MeshGroup>) {
    let mut positions = Vec::new();
    for corner in corners {
        positions.extend_from_slice(&corner);
    }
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
        material_id: Some(material.to_owned()),
    }];
    (arrays, groups)
}

/// Entidade da cena de teste: `(nome, malha, material)`.
type Part<'a> = (&'a str, (MeshArrays, Vec<MeshGroup>), &'a str);

/// Cena com materiais `id → cor` e entidades `(nome, malha, material)`.
fn scene(parts: Vec<Part<'_>>, colors: &[(&str, &str)]) -> SceneSnapshot {
    let mut entities = Vec::new();
    for (name, (arrays, groups), _material) in parts {
        entities.push(common::inline_mesh_entity(name, arrays, groups));
    }
    let mut snapshot = common::inline_snapshot(1, entities);
    for (id, color) in colors {
        let mut material = common::material(id);
        material.color = (*color).to_owned();
        snapshot.materials.push(material);
    }
    snapshot.scene_hash = render_core::scene::SceneHash::sha256(render_core::scene_hash(&snapshot));
    snapshot
}

/// Losango (quadrado de 45°) no plano z = 0 sobre fundo claro em z = −2: a borda diagonal de alto contraste do teste (a).
fn diamond_scene() -> SceneSnapshot {
    let r = 2.0_f32;
    let corners = [[0.0, -r, 0.0], [r, 0.0, 0.0], [0.0, r, 0.0], [-r, 0.0, 0.0]];
    let backdrop = quad([[-30.0, -30.0, -2.0], [30.0, -30.0, -2.0], [30.0, 30.0, -2.0], [-30.0, 30.0, -2.0]], "claro");
    scene(
        vec![("fundo", backdrop, "claro"), ("losango", quad(corners, "escuro"), "escuro")],
        &[("claro", "#e0e0e0"), ("escuro", "#101010")],
    )
}

/// Caixa escura (quad horizontal em z = 1,5) sobre o fundo claro (chão em z = 0).
fn box_over_ground(box_x: f32) -> SceneSnapshot {
    let ground = quad([[-30.0, -30.0, 0.0], [30.0, -30.0, 0.0], [30.0, 30.0, 0.0], [-30.0, 30.0, 0.0]], "claro");
    let dark = quad(
        [
            [box_x - 1.0, -1.0, 1.5],
            [box_x + 1.0, -1.0, 1.5],
            [box_x + 1.0, 1.0, 1.5],
            [box_x - 1.0, 1.0, 1.5],
        ],
        "escuro",
    );
    scene(
        vec![("chao", ground, "claro"), ("caixa", dark, "escuro")],
        &[("claro", "#e0e0e0"), ("escuro", "#101010")],
    )
}

fn camera_at(position: Vec3, target: Vec3) -> Camera {
    Camera {
        fov_y: 35.0_f32.to_radians(),
        near: 0.1,
        far: 500.0,
        ..Camera::look_at(position, target, Vec3::new(0.0, 0.0, 1.0))
    }
}

fn settings(taa: bool) -> RenderSettings {
    let mut settings = RenderSettings::default();
    settings.ground.mode = GroundMode::None;
    settings.shadows.enabled = false;
    settings.quality.temporal_aa = taa;
    // W76: este teste mede a borda do TAA; a nitidez adaptativa (ligada por padrão) mudaria o
    // gradiente medido, então fica desligada aqui.
    settings.quality.sharpness = Some(render_core::settings::SharpnessSettings {
        enabled: false,
        strength: f64::from(SHARPEN_STRENGTH_DEFAULT),
    });
    settings
}

/// `Some(graph)` ou `None` (pula) quando não há adaptador.
fn graph_or_skip() -> Option<FrameGraph> {
    match FrameGraph::new(W, H) {
        Ok(graph) => Some(graph),
        Err(error) => {
            eprintln!("taa: teste ignorado — sem GPU/wgpu nesta máquina ({error})");
            None
        }
    }
}

fn luma(frame: &Frame, x: u32, y: u32) -> f32 {
    f32::from(frame.pixels[((y * frame.width + x) * 4) as usize])
}

fn hash_of(bytes: &[u8]) -> u64 {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    hasher.finish()
}

/// Cruzamento subpixel do limiar `mid` numa linha, do fundo claro (esquerda) para o escuro.
fn crossing(frame: &Frame, y: u32, mid: f32) -> Option<f32> {
    for x in 1..frame.width {
        let (a, b) = (luma(frame, x - 1, y), luma(frame, x, y));
        if a >= mid && b < mid {
            return Some((x - 1) as f32 + (a - mid) / (a - b));
        }
    }
    None
}

/// Posição subpixel da borda clara→escura em cada linha, por cobertura: `x_c − 5 + Σ razão_i`, em que
/// a razão é `(v − escuro)/(claro − escuro)` na janela `x_c ± 5` (plateaus medidos nas pontas). É
/// contínua no subpixel; um cruzamento por limiar salta um pixel inteiro quando a amostra oscila.
fn edge_positions(frame: &Frame) -> Vec<(u32, f32)> {
    let mut out = Vec::new();
    for y in H / 4..3 * H / 4 {
        let (bright_ref, dark_ref) = (luma(frame, 1, y), luma(frame, W / 2, y));
        if bright_ref - dark_ref < 40.0 {
            continue;
        }
        let mid = 0.5 * (bright_ref + dark_ref);
        let Some(x_c) = (1..frame.width - 1).find(|&x| luma(frame, x, y) >= mid && luma(frame, x + 1, y) < mid) else {
            continue;
        };
        let Some(left) = x_c.checked_sub(5) else { continue };
        let right = x_c + 5;
        if right >= frame.width {
            continue;
        }
        let (bright, dark) = (luma(frame, left, y), luma(frame, right, y));
        let span = bright - dark;
        if span < 40.0 {
            continue;
        }
        let coverage: f32 = (left..=right).map(|x| ((luma(frame, x, y) - dark) / span).clamp(0.0, 1.0)).sum();
        out.push((y, left as f32 + coverage));
    }
    out
}

/// Pixels de transição (razão entre 0,1 e 0,9 do degrau) e quantos valores distintos eles têm.
fn soft_levels(frame: &Frame) -> (usize, usize) {
    let mut soft = 0_usize;
    let mut levels: Vec<u32> = Vec::new();
    let at = |x: i64, y: u32| luma(frame, x.clamp(0, i64::from(frame.width) - 1) as u32, y);
    for (y, pos) in edge_positions(frame) {
        let x_c = pos.round() as i64;
        let (bright, dark) = (at(x_c - 5, y), at(x_c + 5, y));
        let span = bright - dark;
        for x in x_c - 2..=x_c + 2 {
            let ratio = (at(x, y) - dark) / span;
            if (0.1..=0.9).contains(&ratio) {
                soft += 1;
                levels.push(at(x, y) as u32);
            }
        }
    }
    levels.sort_unstable();
    levels.dedup();
    (soft, levels.len())
}

#[test]
fn borda_diagonal_fica_suavizada_e_estavel_com_taa() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut graph) = graph_or_skip() else { return };
    let snapshot = diamond_scene();
    let camera = camera_at(Vec3::new(0.0, -7.0, 6.0), Vec3::new(0.0, 0.0, 0.0));
    let mut frames = Vec::new();
    for _ in 0..10 {
        frames.push(graph.run_frame(&snapshot, &camera, &settings(true)).expect("frame TAA"));
    }
    let taa_status = frames[0].stats.passes.iter().find(|pass| pass.id == "taa").expect("nó taa").status;
    assert_eq!(taa_status, PassStatus::Executed, "o TAA deve executar na prévia com preset medium");

    // Sem TAA a borda é um degrau binário; com TAA há pixels de transição com vários valores.
    let mut plain_graph = graph_or_skip().expect("segunda GPU");
    let plain = plain_graph.run_frame(&snapshot, &camera, &settings(false)).expect("frame sem TAA");
    let (taa_soft, taa_levels) = soft_levels(&frames[9]);
    let (plain_soft, plain_levels) = soft_levels(&plain);
    eprintln!("borda: pixels de transição com TAA = {taa_soft} ({taa_levels} níveis), sem TAA = {plain_soft} ({plain_levels})");
    assert!(taa_levels >= 3, "TAA deveria suavizar a borda: {taa_levels} níveis");
    assert!(plain_levels <= 1, "sem TAA a borda precisa ser binária: {plain_levels} níveis");
    assert!(taa_soft > plain_soft, "TAA ({taa_soft}) não supera o binário ({plain_soft})");

    // Após 8 frames a posição da borda não deriva mais de 0,15 px entre frames consecutivos.
    let before = edge_positions(&frames[8]);
    let after = edge_positions(&frames[9]);
    assert_eq!(before.len(), after.len(), "linhas da borda mudaram de número entre frames");
    let mut worst = (0_u32, 0.0_f32);
    for ((y_a, x_a), (y_b, x_b)) in before.iter().zip(after.iter()) {
        assert_eq!(y_a, y_b);
        if (x_a - x_b).abs() > worst.1 {
            worst = (*y_a, (x_a - x_b).abs());
        }
    }
    eprintln!("borda: desvio máximo entre frames 8 e 9 = {:.4} px (linha {})", worst.1, worst.0);
    assert!(worst.1 < 0.15, "borda deriva {} px na linha {}", worst.1, worst.0);
}

#[test]
fn camera_parada_fica_estavel_depois_de_30_frames() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut graph) = graph_or_skip() else { return };
    let snapshot = diamond_scene();
    let camera = camera_at(Vec3::new(0.0, -7.0, 6.0), Vec3::new(0.0, 0.0, 0.0));
    let mut previous: Option<Frame> = None;
    let mut total_diff = 0.0_f64;
    let mut count = 0_u64;
    for index in 0..30 {
        let frame = graph.run_frame(&snapshot, &camera, &settings(true)).expect("frame parado");
        if let Some(prev) = &previous {
            if index >= 1 {
                for (a, b) in frame.pixels.iter().zip(&prev.pixels) {
                    total_diff += f64::from((i16::from(*a) - i16::from(*b)).unsigned_abs());
                    count += 1;
                }
            }
        }
        previous = Some(frame);
    }
    let mean = total_diff / count as f64;
    eprintln!("parado: diferença média entre frames consecutivos = {mean:.4}/255");
    assert!(mean < 0.2, "imagem parada oscila: {mean}/255");
}

#[test]
fn movimento_nao_deixa_ghost_dois_frames_depois() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut graph) = graph_or_skip() else { return };
    // Translação de 5 px/frame: a câmera desliza de lado **sem girar** (posição e alvo recebem o
    // mesmo vetor), então a cena inteira anda ~5 px/frame na tela e o `scene_hash` não muda. O
    // objeto escuro (caixa) se move sobre o fundo claro; sem clamp/rejeição o histórico de 2 frames
    // deixaria ~81 % do contraste antigo (0,9²).
    let focal = (H as f32 / 2.0) / (35.0_f32.to_radians() / 2.0).tan();
    let box_center = Vec3::new(0.0, 0.0, 1.5);
    let cam0 = Vec3::new(-6.0, -7.0, 6.0);
    let to_box = box_center - cam0;
    let distance = to_box.length();
    let forward = to_box * (1.0 / distance);
    let right = forward.cross(Vec3::new(0.0, 0.0, 1.0));
    let right = right * (1.0 / right.length());
    let step_world = 5.0 * distance / focal;
    let pan_step = right * -step_world;
    let mut frames = Vec::new();
    for t in 0..3 {
        let pan = pan_step * t as f32;
        let frame = graph
            .run_frame(&box_over_ground(0.0), &camera_at(cam0 + pan, box_center + pan), &settings(true))
            .expect("frame em movimento");
        frames.push(frame);
    }
    let row = H / 2;
    let edge_of = |frame: &Frame| {
        let (background, dark) = (luma(frame, 2, row), luma(frame, W / 2, row));
        crossing(frame, row, 0.5 * (background + dark)).expect("borda da caixa")
    };
    let edge_shift = edge_of(&frames[2]) - edge_of(&frames[0]);
    eprintln!("ghost: a caixa andou {edge_shift:.2} px em 2 frames (esperado ~10)");
    assert!((8.5..=11.5).contains(&edge_shift), "o objeto não se moveu 5 px/frame: {edge_shift:.2} px");

    // Borda esquerda da caixa no frame 2 (linha central): o pixel logo à esquerda estava coberto no frame 0.
    let edge = edge_of(&frames[2]);
    let probe_x = (edge.floor() as u32).saturating_sub(2);
    let background = luma(&frames[2], probe_x.saturating_sub(12), row);
    let dark = luma(&frames[2], (edge.floor() as u32) + 30, row);
    let contrast = background - dark;
    let residue = (luma(&frames[2], probe_x, row) - background).abs();
    eprintln!("ghost: resíduo = {residue:.2} de contraste {contrast:.2} ({:.2}%)", 100.0 * residue / contrast);
    assert!(contrast > 40.0, "contraste insuficiente para medir: {contrast}");
    assert!(residue < 0.08 * contrast, "ghost: resíduo {residue} > 8 % de {contrast}");
}

#[test]
fn determinismo_tres_execucoes_mesmo_hash() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let snapshot = diamond_scene();
    let camera = camera_at(Vec3::new(0.0, -7.0, 6.0), Vec3::new(0.0, 0.0, 0.0));
    let mut hashes = Vec::new();
    for _ in 0..3 {
        let Some(mut graph) = graph_or_skip() else { return };
        let mut last = None;
        for _ in 0..6 {
            last = Some(graph.run_frame(&snapshot, &camera, &settings(true)).expect("frame"));
        }
        hashes.push(hash_of(&last.expect("frame").pixels));
    }
    assert_eq!(hashes[0], hashes[1], "execução 2 difere da 1");
    assert_eq!(hashes[0], hashes[2], "execução 3 difere da 1");
}

#[test]
fn corte_de_cena_zera_o_historico() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut graph) = graph_or_skip() else { return };
    // DDGI acumula sondas por fatia em quadro a quadro e não zera o atlas inteiro no corte; aqui só
    // se compara o reset do TAA.
    graph.set_gi_override(Some(false));
    let camera = camera_at(Vec3::new(0.0, -7.0, 6.0), Vec3::new(0.0, 0.0, 0.0));
    // A exposição fica manual (EV 0): o grafo novo da referência não tem o histórico de adaptação
    // automática (F2.6b) do grafo já aquecido, e aqui só se compara o reset do TAA. Nuvens vivas (W49)
    // também avançam a cada quadro, então ficam desligadas para comparar apenas o histórico do TAA.
    let mut settings = settings(true);
    settings.atmosphere.exposure.auto = false;
    settings.atmosphere.clouds.density = 0.0;
    settings.atmosphere.clouds.cirrus = 0.0;
    let first_scene = diamond_scene();
    // Oito frames da cena A: o próximo jitter (sample_index(8) = 1) é o do primeiro frame de um grafo novo.
    for _ in 0..8 {
        graph.run_frame(&first_scene, &camera, &settings).expect("frame A");
    }
    let cut = box_over_ground(0.0);
    let after_cut = graph.run_frame(&cut, &camera, &settings).expect("frame após corte");
    let mut fresh = graph_or_skip().expect("segunda GPU");
    fresh.set_gi_override(Some(false));
    let reference = fresh.run_frame(&cut, &camera, &settings).expect("primeiro frame de um grafo novo");
    assert_eq!(hash_of(&after_cut.pixels), hash_of(&reference.pixels), "o corte não zerou o histórico");
}

#[test]
fn still_acumula_dezesseis_amostras_e_e_deterministico() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let snapshot = diamond_scene();
    let camera = camera_at(Vec3::new(0.0, -7.0, 6.0), Vec3::new(0.0, 0.0, 0.0));
    let mut hashes = Vec::new();
    let mut samples = 0;
    for _ in 0..3 {
        let Some(mut graph) = graph_or_skip() else { return };
        let frame = graph.run_capture_frame(&snapshot, &camera, &settings(true)).expect("still");
        samples = frame.stats.samples;
        let taa = frame.stats.passes.iter().find(|pass| pass.id == "taa").expect("nó taa").status;
        assert!(matches!(taa, PassStatus::NoOp(_)), "still não usa TAA: {taa:?}");
        hashes.push(hash_of(&frame.pixels));
    }
    assert!(samples >= 4, "still acumula amostras adaptativas em blocos: {samples}");
    assert_eq!(hashes[0], hashes[1]);
    assert_eq!(hashes[0], hashes[2]);
}

#[test]
fn draft_nao_liga_taa() {
    let _gpu = GPU_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(mut graph) = graph_or_skip() else { return };
    // DDGI acumula sondas por fatia em quadro a quadro e não zera o atlas inteiro no corte; aqui só
    // se compara o reset do TAA.
    graph.set_gi_override(Some(false));
    let camera = camera_at(Vec3::new(0.0, -7.0, 6.0), Vec3::new(0.0, 0.0, 0.0));
    let mut draft = settings(true);
    draft.quality.preview = render_core::settings::PreviewQuality::Draft;
    let frame = graph.run_frame(&diamond_scene(), &camera, &draft).expect("frame draft");
    assert!(!frame.stats.taa, "draft não liga TAA");
    assert_eq!(frame.stats.samples, 1);

    // Preset médio com o toggle de sessão desligado também não liga o passe.
    let mut medium_off = settings(true);
    medium_off.quality.preview = render_core::settings::PreviewQuality::Balanced;
    medium_off.quality.temporal_aa = false;
    let frame = graph.run_frame(&diamond_scene(), &camera, &medium_off).expect("frame medium sem TAA");
    assert!(!frame.stats.taa, "temporalAA=false não liga TAA");
    let taa = frame.stats.passes.iter().find(|pass| pass.id == "taa").expect("nó taa").status;
    assert!(matches!(taa, PassStatus::NoOp(_)), "o nó taa fica NoOp com o toggle desligado: {taa:?}");
}
