//! 0.3.0 — fundo HDRI oculto (`showBackground=false`) em prévia e captura, com mapa de estúdio.
//!
//! Prova visual: o fundo (faixa do topo) fica liso quando oculto e continua com a imagem quando visível.
//! Precisa de GPU; sem adaptador o teste avisa e sai. Variáveis: `HESTIA_TEXTURE_ROOTS` (pasta do `estudio.hdr`)
//! e `HDRI_SAIDA` (pasta dos PNG). Os `.hdr` ficam fora do git.

use std::path::{Path, PathBuf};

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_core::Camera;
use render_service::frame_graph::FrameGraph;
use serde_json::json;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn cena(mostrar_fundo: bool) -> (SceneSnapshot, Camera, CoreSettings) {
    let raw = std::fs::read_to_string(root().join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena de referência");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot");
    let camera: Camera = serde_json::from_value(serde_json::to_value(&snapshot.camera).expect("câmera")).expect("câmera de núcleo");
    let raw = std::fs::read_to_string(root().join("tests/render/contract/fixtures/settings.default.json")).expect("settings default");
    let mut settings: serde_json::Value = serde_json::from_str(&raw).expect("settings");
    settings["atmosphere"]["sky"]["skybox"] = json!({
        "file": "estudio.hdr", "rotation": 0.0, "brightness": 1.0, "sunFromBrightest": true,
        "useAsLighting": true, "showBackground": mostrar_fundo
    });
    let core: CoreSettings = serde_json::from_value(settings).expect("settings canônico");
    (snapshot, camera, core)
}

/// Desvio-padrão médio dos canais RGB na faixa superior (fundo quando a câmera olha ao horizonte).
fn desvio_faixa_topo(pixels: &[u8], largura: usize, altura: usize) -> (f64, f64) {
    let faixa = (altura / 8).max(1);
    let mut soma = [0.0f64; 3];
    let mut quad = [0.0f64; 3];
    let mut n = 0.0f64;
    for y in 0..faixa {
        for x in 0..largura {
            let i = (y * largura + x) * 4;
            for c in 0..3 {
                let v = f64::from(pixels[i + c]);
                soma[c] += v;
                quad[c] += v * v;
            }
            n += 1.0;
        }
    }
    let media: f64 = soma.iter().sum::<f64>() / (3.0 * n);
    let desvio: f64 = (0..3).map(|c| (quad[c] / n - (soma[c] / n).powi(2)).max(0.0).sqrt()).sum::<f64>() / 3.0;
    (media, desvio)
}

/// Prévia é assíncrona: o quadro chega por `poll_preview_readback` depois de a GPU terminar.
fn quadro_previa(grafo: &mut FrameGraph, snap: &SceneSnapshot, camera: &Camera, settings: &CoreSettings) -> Vec<u8> {
    for _ in 0..12 {
        grafo.run_preview_frame(snap, camera, settings).expect("quadro de prévia");
        grafo.aguardar_gpu().expect("gpu");
        if let Some(pronto) = grafo.poll_preview_readback().expect("leitura da prévia") {
            if !pronto.pixels.is_empty() {
                return pronto.pixels;
            }
        }
    }
    panic!("prévia não entregou pixels em 12 quadros");
}

fn salvar(dir: &Path, nome: &str, largura: u32, altura: u32, rgba: &[u8]) {
    let _ = render_post::write_png_atomic_srgb_overwriting(&dir.join(nome), largura, altura, rgba);
}

#[test]
fn fundo_oculto_fica_liso_e_visivel_continua_com_a_imagem() {
    let hdri = std::env::var("HESTIA_TEXTURE_ROOTS").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from("/home/dennylson/hestia-tools/hdri-030/2k"));
    let saida = std::env::var("HDRI_SAIDA").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
    let (largura, altura) = (640u32, 360u32);
    let mut grafo = match FrameGraph::new(largura, altura) {
        Ok(g) => g,
        Err(erro) => {
            eprintln!("hdri_fundo_oculto: ignorado — sem adaptador GPU ({erro})");
            return;
        }
    };
    grafo.set_texture_roots(vec![hdri]);
    let mut medidas = Vec::new();
    for (nome, mostrar) in [("fundo-visivel", true), ("fundo-oculto", false)] {
        let (snap, camera, settings) = cena(mostrar);
        let pixels = quadro_previa(&mut grafo, &snap, &camera, &settings);
        assert_eq!(pixels.len(), (largura * altura * 4) as usize, "quadro RGBA8");
        salvar(&saida, &format!("previa-{nome}.png"), largura, altura, &pixels);
        let (media, desvio) = desvio_faixa_topo(&pixels, largura as usize, altura as usize);
        eprintln!("previa {nome}: média topo {media:.1}, desvio {desvio:.2}");
        medidas.push((nome, desvio));
        let (snap, camera, settings) = cena(mostrar);
        let captura = grafo.run_capture_frame(&snap, &camera, &settings).expect("quadro de captura");
        salvar(&saida, &format!("captura-{nome}.png"), largura, altura, &captura.pixels);
        let (media, desvio) = desvio_faixa_topo(&captura.pixels, largura as usize, altura as usize);
        eprintln!("captura {nome}: média topo {media:.1}, desvio {desvio:.2}");
    }
    let (_, oculto) = medidas[1];
    let (_, visivel) = medidas[0];
    assert!(oculto < visivel, "fundo oculto deve ter faixa do topo mais lisa ({oculto:.2} vs {visivel:.2})");
}
