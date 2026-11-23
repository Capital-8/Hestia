//! F2.2b: texturas de ponta a ponta. O sidecar lê o arquivo da `uri`, confere o `hash` (BLAKE3 dos
//! bytes), decodifica o PNG, sobe a cadeia de mips e o material mostra a imagem no GBuffer (albedo) e
//! no frame. Pula sem adaptador wgpu (`GpuError::NoAdapter`), como os demais testes de GPU.
//!
//! Geometria da cena: parede no plano y = 0 (normal −Y, de frente para a câmera em (0, −8, 0), olhando a
//! origem, campo vertical 0,5 rad, aspecto 1). A meia-altura no plano é 8·tan(0,25) = 2,04267 m. Os centros
//! dos quatro quadrantes do quadro caem em x = ±1,0293/±1,0134 e z = ±1,0134/±1,0293. Com `scaleMeters` =
//! 4,08534 m (um ladrilho tem 2 texels de 2,04267 m) e `offsetMeters` = (−0,00798; +0,00798), o centro de
//! cada quadrante cai no centro de um texel: o peso de bilinear vizinho fica abaixo de 0,4 %, dentro de
//! ±2/255. Textura checker 2×2 (linha 0: vermelho, azul; linha 1: azul, vermelho), v cresce para baixo.
//! Quadro: TL azul, TR vermelho, BL vermelho, BR azul.
//!
//! Os PNG são literais (gerados à mão com zlib/CRC), não produzidos pelo código testado.

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use render_core::scene::{MaterialTexture, MeshGroup, SceneEntity, SceneMaterial, SceneMesh, SceneSnapshot, SceneTexture, TextureSlot};
use render_core::settings::RenderSettings;
use render_core::{blake3_tagged, Camera, Vec3};
use render_raster::readback::read_texture;
use render_raster::texture_cpu::CpuImage;
use render_raster::{GpuContext, GpuError, MeshUploader};
use render_service::frame_graph::FrameGraph;

const SIDE: u32 = 256;
const FOV_Y: f32 = 0.5;
/// Ladrilho de 4,08534 m (dois texels de 2,04267 m) e deslocamento que centraliza os quatro quadrantes.
const TILE_M: f32 = 4.08534;
const OFFSET_M: [f32; 2] = [-0.00798, 0.00798];

/// Serializa os testes de GPU deste arquivo (vários dispositivos vivos no mesmo processo derrubaram o
/// driver Vulkan local com SIGSEGV, ver relatório F2.2; mesmo padrão de `render-raster/tests/materials.rs`).
static GPU_SERIAL: Mutex<()> = Mutex::new(());

const CHECKER_PNG: [u8; 75] = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x02, 0x08, 0x06,
    0x00, 0x00, 0x00, 0x72, 0xb6, 0x0d, 0x24, 0x00, 0x00, 0x00, 0x12, 0x49, 0x44, 0x41, 0x54, 0x78, 0xda, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x42, 0x40, 0x0c, 0x24,
    0x40, 0x2c, 0x00, 0x43, 0xce, 0x07, 0xf9, 0xe9, 0x06, 0xd5, 0x19, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];
const SWAPPED_PNG: [u8; 77] = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x02, 0x08, 0x06,
    0x00, 0x00, 0x00, 0x72, 0xb6, 0x0d, 0x24, 0x00, 0x00, 0x00, 0x14, 0x49, 0x44, 0x41, 0x54, 0x78, 0xda, 0x63, 0x60, 0x60, 0xf8, 0xff, 0xff, 0x3f, 0x90, 0x60,
    0x00, 0x13, 0x40, 0x0e, 0x00, 0x43, 0xce, 0x07, 0xf9, 0xf1, 0x7b, 0xf7, 0x28, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];
const ONE_BIT_PNG: [u8; 76] = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x02, 0x08, 0x06,
    0x00, 0x00, 0x00, 0x72, 0xb6, 0x0d, 0x24, 0x00, 0x00, 0x00, 0x13, 0x49, 0x44, 0x41, 0x54, 0x78, 0xda, 0x63, 0xf8, 0xc7, 0xc0, 0xf0, 0x1f, 0x88, 0x80, 0x18,
    0x48, 0x80, 0x58, 0x00, 0x43, 0xbd, 0x07, 0xf8, 0xac, 0xd6, 0x31, 0x83, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];

/// W8: checker 2×2 (TL azul, TR vermelho, BL vermelho, BR azul) em JPEG 4:4:4 autorais.
const CHECKER_JPEG: &[u8] = include_bytes!("../../../../tests/render/fixtures/w8/projeto/textures/xadrez-2x2-256.jpg");

const QUADRANTS: [(u32, u32, &str); 4] = [(64, 64, "TL"), (192, 64, "TR"), (64, 192, "BL"), (192, 192, "BR")];

fn lock() -> MutexGuard<'static, ()> {
    GPU_SERIAL.lock().unwrap_or_else(PoisonError::into_inner)
}

fn scratch_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("hestia-f22b-gpu-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("pasta temporária");
    dir
}

fn settings() -> RenderSettings {
    let mut settings: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");
    // F4.5: estes testes medem a amostragem exata do texel no centro do quadrante (bilinear < 0,4 %);
    // o jitter do TAA desloca a projeção em ½ px e traz a cor vizinha. O TAA fica desligado aqui.
    settings.quality.temporal_aa = false;
    settings
}

fn camera() -> Camera {
    let mut camera = Camera::look_at(Vec3::new(0.0, -8.0, 0.0), Vec3::new(0.0, 0.0, 0.0), Vec3::new(0.0, 0.0, 1.0));
    camera.fov_y = FOV_Y;
    camera.near = 0.1;
    camera.far = 80.0;
    camera
}

fn quad(corners: [[f32; 3]; 4]) -> (Vec<f32>, Vec<f32>, Vec<u32>) {
    let a = corners[0];
    let u = [corners[1][0] - a[0], corners[1][1] - a[1], corners[1][2] - a[2]];
    let v = [corners[2][0] - a[0], corners[2][1] - a[1], corners[2][2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let length = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    let n = [n[0] / length, n[1] / length, n[2] / length];
    let positions: Vec<f32> = corners.iter().flatten().copied().collect();
    let normals: Vec<f32> = (0..4).flat_map(|_| n).collect();
    (positions, normals, vec![0, 1, 2, 0, 2, 3])
}

/// Parede 16×16 m no plano y = 0, normal −Y (para a câmera), com um grupo e material `material_id`.
fn wall(material_id: &str) -> SceneEntity {
    let (positions, normals, indices) = quad([[-8.0, 0.0, -8.0], [8.0, 0.0, -8.0], [8.0, 0.0, 8.0], [-8.0, 0.0, 8.0]]);
    let mesh = SceneMesh {
        hash: "blake3:0000000000000000000000000000000000000000000000000000000000000001".to_owned(),
        vertex_count: 4,
        index_count: 6,
        positions,
        normals,
        indices,
        groups: vec![MeshGroup {
            start: 0,
            count: 6,
            material_id: Some(material_id.to_owned()),
        }],
        ..SceneMesh::default()
    };
    let mut entity = SceneEntity::new("parede", "mesh");
    entity.material_ids = vec![material_id.to_owned()];
    entity.mesh = Some(mesh);
    entity
}

fn material(id: &str, color: &str, textured: bool) -> SceneMaterial {
    let mut material = SceneMaterial::renderer_default();
    material.id = id.to_owned();
    material.color = color.to_owned();
    material.gloss = 0.5;
    if textured {
        material.textures = vec![MaterialTexture {
            slot: TextureSlot::Color,
            texture_id: "t_checker".to_owned(),
        }];
        material.texture_mapping.scale_meters = TILE_M;
        material.texture_mapping.offset_meters = OFFSET_M;
        material.texture_mapping.repeat = true;
    }
    material
}

fn texture(bytes: &[u8], uri: &str) -> SceneTexture {
    SceneTexture {
        id: "t_checker".to_owned(),
        mime: "image/png".to_owned(),
        hash: blake3_tagged(bytes),
        uri: uri.to_owned(),
        color_space: Default::default(),
        normal_convention: Default::default(),
        width: Some(2),
        height: Some(2),
    }
}

/// Textura JPEG do catálogo: 256×256, o mesmo checker 2×2 das casas do PNG de referência (W8).
fn jpeg_texture(bytes: &[u8], uri: &str) -> SceneTexture {
    SceneTexture {
        id: "t_checker".to_owned(),
        mime: "image/jpeg".to_owned(),
        hash: blake3_tagged(bytes),
        uri: uri.to_owned(),
        color_space: Default::default(),
        normal_convention: Default::default(),
        width: Some(256),
        height: Some(256),
    }
}

/// Cena: uma parede com o material `#ffffff` + checker (`textured`) ou só o fator `color`.
fn scene(color: &str, textured: Option<SceneTexture>) -> SceneSnapshot {
    let raw = include_str!("../../../../tests/render/fixtures/scene-snapshot.small.json");
    let envelope: serde_json::Value = serde_json::from_str(raw).expect("fixture JSON");
    let mut snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    snapshot.entities = vec![wall("m_parede")];
    snapshot.materials = vec![material("m_parede", color, textured.is_some())];
    snapshot.textures = textured.into_iter().collect();
    snapshot
}

fn albedo(graph: &FrameGraph) -> Vec<u8> {
    let (gpu, targets) = graph.debug_targets();
    read_texture(gpu, &targets.gbuffer_albedo.texture, SIDE, SIDE).expect("albedo do GBuffer")
}

fn pixel(bytes: &[u8], column: u32, row: u32) -> [u8; 3] {
    let offset = ((row * SIDE + column) * 4) as usize;
    [bytes[offset], bytes[offset + 1], bytes[offset + 2]]
}

fn graph() -> Option<FrameGraph> {
    match FrameGraph::new(SIDE, SIDE) {
        Ok(graph) => Some(graph),
        Err(error) => {
            eprintln!("texturas F2.2b: teste pulado — sem adaptador wgpu ({error})");
            None
        }
    }
}

#[test]
fn checker_mostra_a_cor_de_cada_casa_nos_quatro_quadrantes() {
    let _serial = lock();
    let Some(mut graph) = graph() else { return };
    let dir = scratch_dir("checker");
    std::fs::write(dir.join("checker.png"), CHECKER_PNG).expect("grava checker");
    graph.set_texture_roots(vec![dir.clone()]);
    let snapshot = scene("#ffffff", Some(texture(&CHECKER_PNG, "checker.png")));

    let frame = graph.run_frame(&snapshot, &camera(), &settings()).expect("frame");
    assert!(frame.stats.texture_warnings.is_empty(), "{:?}", frame.stats.texture_warnings);
    let albedo = albedo(&graph);
    // Esperado (sRGB, ±2/255): TL azul, TR vermelho, BL vermelho, BR azul.
    assert_pixel_within(&albedo, 64, 64, [0, 0, 255], 2, "TL");
    assert_pixel_within(&albedo, 192, 64, [255, 0, 0], 2, "TR");
    assert_pixel_within(&albedo, 64, 192, [255, 0, 0], 2, "BL");
    assert_pixel_within(&albedo, 192, 192, [0, 0, 255], 2, "BR");
    let _ = std::fs::remove_dir_all(dir);
}

fn assert_pixel_within(albedo: &[u8], column: u32, row: u32, expected: [u8; 3], tolerance: i32, label: &str) {
    let actual = pixel(albedo, column, row);
    for channel in 0..3 {
        let diff = i32::from(actual[channel]) - i32::from(expected[channel]);
        assert!(
            diff.abs() <= tolerance,
            "{label}: canal {channel} = {} (esperado {}, tolerância ±{tolerance})",
            actual[channel],
            expected[channel]
        );
    }
}

#[test]
fn checker_jpeg_mostra_a_cor_de_cada_casa_nos_quatro_quadrantes() {
    let _serial = lock();
    let Some(mut graph) = graph() else { return };
    let dir = scratch_dir("checker-jpeg");
    std::fs::write(dir.join("xadrez.jpg"), CHECKER_JPEG).expect("grava checker JPEG");
    graph.set_texture_roots(vec![dir.clone()]);
    let snapshot = scene("#ffffff", Some(jpeg_texture(CHECKER_JPEG, "xadrez.jpg")));

    let frame = graph.run_frame(&snapshot, &camera(), &settings()).expect("frame");
    assert!(frame.stats.texture_warnings.is_empty(), "{:?}", frame.stats.texture_warnings);
    let albedo = albedo(&graph);
    // JPEG 4:4:4 perde pouco: ±8/255 em sRGB cobre a quantização DCT, sem encostar na casa vizinha.
    assert_pixel_within(&albedo, 64, 64, [0, 0, 255], 8, "TL");
    assert_pixel_within(&albedo, 192, 64, [255, 0, 0], 8, "TR");
    assert_pixel_within(&albedo, 64, 192, [255, 0, 0], 8, "BL");
    assert_pixel_within(&albedo, 192, 192, [0, 0, 255], 8, "BR");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn um_bit_na_textura_muda_o_pixel_renderizado() {
    let _serial = lock();
    let Some(mut graph) = graph() else { return };
    let dir = scratch_dir("bit");
    std::fs::write(dir.join("checker.png"), CHECKER_PNG).expect("grava checker");
    graph.set_texture_roots(vec![dir.clone()]);
    graph
        .run_frame(&scene("#ffffff", Some(texture(&CHECKER_PNG, "checker.png"))), &camera(), &settings())
        .expect("frame");
    let before = pixel(&albedo(&graph), 192, 64);
    assert_eq!(before, [255, 0, 0], "TR antes");

    // Um pixel do arquivo (texel (0,0), vermelho 255 → 254): novo hash, recarga, pixel de TR muda.
    std::fs::write(dir.join("one_bit.png"), ONE_BIT_PNG).expect("grava um bit");
    graph
        .run_frame(&scene("#ffffff", Some(texture(&ONE_BIT_PNG, "one_bit.png"))), &camera(), &settings())
        .expect("frame");
    let after = pixel(&albedo(&graph), 192, 64);
    assert_ne!(before, after, "um bit de textura tem de mudar o pixel");
    assert_eq!(after, [254, 0, 0], "TR depois do bit");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn textura_trocada_com_outro_hash_recarrega_a_imagem() {
    let _serial = lock();
    let Some(mut graph) = graph() else { return };
    let dir = scratch_dir("troca");
    std::fs::write(dir.join("checker.png"), CHECKER_PNG).expect("grava checker");
    std::fs::write(dir.join("swapped.png"), SWAPPED_PNG).expect("grava trocada");
    graph.set_texture_roots(vec![dir.clone()]);
    graph
        .run_frame(&scene("#ffffff", Some(texture(&CHECKER_PNG, "checker.png"))), &camera(), &settings())
        .expect("frame");
    let frame = graph
        .run_frame(&scene("#ffffff", Some(texture(&SWAPPED_PNG, "swapped.png"))), &camera(), &settings())
        .expect("frame");
    assert!(frame.stats.texture_warnings.is_empty());
    // Checker invertido: TR passa a azul.
    assert_pixel_within(&albedo(&graph), 192, 64, [0, 0, 255], 2, "TR trocada");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn sem_textura_a_cor_e_a_do_fator() {
    let _serial = lock();
    let Some(mut graph) = graph() else { return };
    // #808080 ⇒ albedo sRGB (128, 128, 128); ±1 pelo ida-e-volta da EOTF/OETF.
    graph.run_frame(&scene("#808080", None), &camera(), &settings()).expect("frame");
    let albedo = albedo(&graph);
    for (column, row, label) in QUADRANTS {
        assert_pixel_within(&albedo, column, row, [128, 128, 128], 1, label);
    }
}

#[test]
fn textura_ausente_cai_para_o_fator_com_um_aviso_e_nao_derruba_o_frame() {
    let _serial = lock();
    let Some(mut graph) = graph() else { return };
    let dir = scratch_dir("ausente");
    graph.set_texture_roots(vec![dir.clone()]);
    let snapshot = scene("#808080", Some(texture(&CHECKER_PNG, "nao_existe.png")));
    let first = graph.run_frame(&snapshot, &camera(), &settings()).expect("frame com textura ausente");
    assert_eq!(first.stats.texture_warnings.len(), 1);
    assert_eq!(first.stats.texture_warnings[0].code, render_core::validate::WarningCode::TextureFallback);
    assert_pixel_within(&albedo(&graph), 192, 64, [128, 128, 128], 1, "TR com fator");
    // Mesmo hash no frame seguinte: sem aviso repetido.
    let second = graph.run_frame(&snapshot, &camera(), &settings()).expect("segundo frame");
    assert!(second.stats.texture_warnings.is_empty());
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn tres_renders_da_mesma_cena_com_textura_dao_os_mesmos_bytes() {
    let _serial = lock();
    let Some(mut graph) = graph() else { return };
    let dir = scratch_dir("determinismo");
    std::fs::write(dir.join("checker.png"), CHECKER_PNG).expect("grava checker");
    graph.set_texture_roots(vec![dir.clone()]);
    let snapshot = scene("#ffffff", Some(texture(&CHECKER_PNG, "checker.png")));
    let frames: Vec<Vec<u8>> = (0..3)
        .map(|_| graph.run_frame(&snapshot, &camera(), &settings()).expect("frame").pixels)
        .collect();
    assert_eq!(frames[0], frames[1]);
    assert_eq!(frames[1], frames[2]);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn orcamento_de_gpu_expulsa_a_textura_mais_antiga() {
    let _serial = lock();
    // Três texturas 2×2 RGBA8 com 2 níveis de mip = 16 + 4 = 20 bytes cada; orçamento de 40 bytes ⇒ só duas cabem.
    let mut gpu = match GpuContext::new_blocking() {
        Ok(gpu) => gpu,
        Err(GpuError::NoAdapter) => {
            eprintln!("texturas F2.2b: orçamento pulado — sem adaptador wgpu");
            return;
        }
        Err(error) => panic!("device wgpu indisponível: {error}"),
    };
    let checker = CpuImage {
        width: 2,
        height: 2,
        rgba: CHECKER_RGBA.to_vec(),
    };
    let mut uploader = MeshUploader::with_budgets(1024, 40);
    for id in ["a", "b", "c"] {
        uploader.register_image(id, checker.clone());
    }
    let mut snapshot = scene("#ffffff", None);
    snapshot.entities = ["a", "b", "c"]
        .iter()
        .enumerate()
        .map(|(index, id)| {
            let mut entity = wall(&format!("m_{id}"));
            entity.id = format!("parede_{index}");
            entity
        })
        .collect();
    snapshot.materials = ["a", "b", "c"]
        .iter()
        .map(|id| {
            let mut material = material(&format!("m_{id}"), "#ffffff", true);
            material.textures[0].texture_id = (*id).to_owned();
            material
        })
        .collect();
    uploader.upload_scene(&mut gpu, &snapshot);
    assert_eq!(uploader.texture_resident_bytes(), 40, "duas de 20 bytes; a terceira expulsou a mais antiga");
    assert!(uploader.texture_resident_bytes() <= 40);
}

const CHECKER_RGBA: [u8; 16] = [255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255, 255, 0, 0, 255];

/// Luminância média (0–255) do quadro RGBA.
fn mean_luma(pixels: &[u8]) -> f32 {
    let sum: u64 = pixels.chunks(4).map(|px| u64::from(px[0]) + u64::from(px[1]) + u64::from(px[2])).sum();
    sum as f32 / (3 * (pixels.len() / 4)) as f32
}

/// Textura em Alta (RT + TAA) com a câmera parada: o quadro não pisca nem escurece em relação a Equilibrada
/// (o jitter do TAA fazia a superfície cair em sombra própria em algumas amostras do ciclo).
#[test]
fn textura_em_alta_nao_escurece_nem_pisca_em_relacao_a_equilibrada() {
    use render_core::settings::PreviewQuality;
    let _serial = lock();
    let Some(mut graph) = graph() else { return };
    let dir = scratch_dir("alta");
    std::fs::write(dir.join("checker.png"), CHECKER_PNG).expect("grava checker");
    graph.set_texture_roots(vec![dir.clone()]);
    let snapshot = scene("#ffffff", Some(texture(&CHECKER_PNG, "checker.png")));
    let mut run = |preview: PreviewQuality| -> Vec<f32> {
        let mut s = settings();
        s.quality.preview = preview;
        s.quality.temporal_aa = true;
        s.atmosphere.exposure.auto = false;
        (0..16)
            .map(|_| mean_luma(&graph.run_frame(&snapshot, &camera(), &s).expect("frame").pixels))
            .collect()
    };
    let balanced = run(PreviewQuality::Balanced);
    let high = run(PreviewQuality::High);
    eprintln!("textura Alta: equilibrada {balanced:?}\nalta {high:?}");
    let (min, max) = high.iter().fold((f32::MAX, f32::MIN), |(lo, hi), v| (lo.min(*v), hi.max(*v)));
    assert!(max - min < 2.0, "luminância de Alta oscila {min:.2}..{max:.2}");
    let reference = balanced[15];
    assert!(
        high[15] > 0.8 * reference,
        "Alta ({:.2}) bem mais escura que Equilibrada ({reference:.2})",
        high[15]
    );
    let _ = std::fs::remove_dir_all(dir);
}
