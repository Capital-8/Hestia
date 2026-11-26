//! Ritmo da prévia fluida (ficha W33c).
//!
//! Simula o laço real da prévia a 1920×1080: 240 quadros com a câmera orbitando, **4 paradas**
//! alternando 0,5↔1,0 por eixo, a leitura assíncrona do `ldr` (`run_preview_frame` +
//! `poll_preview_readback`) e a serialização do quadro `ws`. Imprime a mediana/p95/pior do tempo
//! de quadro, o fps mediano e a luminância média do céu por quadro para provar que as nuvens e a
//! exposição não piscam na troca de resolução (variação entre quadros consecutivos ≤ 3/255).
//!
//! **Uso (só o coordenador roda — precisa de GPU):**
//! `cargo run --release -p render-service --example previa_ritmo`
//!
//! Código de saída **2** se a variação de luminância passar de 3/255 (com nuvens ligadas).

use std::f32::consts::TAU;
use std::path::PathBuf;
use std::time::Instant;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_service::frame_graph::FrameGraph;
use render_service::preview::header::Geometry;
use render_service::preview::ws;

/// Largura cheia da prévia da v1.
const LARGURA: u32 = 1_920;
/// Altura cheia da prévia da v1.
const ALTURA: u32 = 1_080;
/// Quadros medidos com a câmera orbitando (ficha W33c).
const QUADROS: usize = 240;
/// Quadros de aquecimento antes da medida (cache de nuvens e exposição convergirem).
const AQUECIMENTO: usize = 60;
/// Paradas em que a resolução troca entre 0,5 e 1,0 por eixo.
const PARADAS: [usize; 4] = [60, 120, 180, 239];
/// Limite de variação da luminância média do céu entre quadros consecutivos (3/255).
// fonte: ficha W33c (2026-11-26) — limite de cintilação aceito no checkpoint visual.
const LIMITE_LUMINANCIA: f32 = 3.0 / 255.0;

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let raw = std::fs::read_to_string(root.join("tests/render/reference/scenes/REF-praca-v1.json")).expect("REF-praca-v1.json");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let base: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let mut settings: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");
    // Nuvens ligadas e vento parado: a cintilação medida é da troca de resolução, não da deriva.
    settings.atmosphere.clouds.density = 0.4;
    settings.atmosphere.time_of_day = 12.0;
    settings.atmosphere.wind.strength = 0.0;

    let cheia = Geometry::with_format(LARGURA, ALTURA, Geometry::preview_1080p().format, Geometry::preview_1080p().color_space).expect("geometria 1920×1080");
    let mut graph = FrameGraph::new(cheia.width, cheia.height).expect("GpuContext");
    let adaptador = graph.adapter().clone();
    if adaptador.is_software {
        eprintln!("aviso: adaptador de software ({}) — os tempos não servem como orçamento de GPU", adaptador.name);
    }

    let mut camera = base.camera;
    let alvo = camera.target;
    let raio = ((camera.position.x - alvo.x).powi(2) + (camera.position.y - alvo.y).powi(2)).sqrt().max(1.0);
    let z = camera.position.z;
    let angulo0 = (camera.position.y - alvo.y).atan2(camera.position.x - alvo.x);

    let mut escala = 1.0_f32;
    let mut frame_id: u32 = 0;
    let mut tempos = Vec::with_capacity(QUADROS);
    let mut luminancias = Vec::with_capacity(QUADROS);

    println!(
        "previa_ritmo: {QUADROS} quadros + {AQUECIMENTO} de aquecimento em {}×{} ({}) com nuvens (densidade 0,4)",
        cheia.width, cheia.height, adaptador.name
    );

    for indice in 0..(AQUECIMENTO + QUADROS) {
        if PARADAS.contains(&indice) {
            escala = if (escala - 1.0).abs() < f32::EPSILON { 0.5 } else { 1.0 };
            graph.resize(
                (cheia.width as f32 * escala).round().max(1.0) as u32,
                (cheia.height as f32 * escala).round().max(1.0) as u32,
            );
        }

        // Câmera orbitando uma volta a cada 240 quadros (passo lento: 1,5°/quadro) para a
        // luminância do céu variar pelo movimento, não por um salto de exposição.
        let angulo = angulo0 + TAU * (indice as f32 / 240.0);
        camera.position.x = alvo.x + raio * angulo.cos();
        camera.position.y = alvo.y + raio * angulo.sin();
        camera.position.z = z;

        let inicio = Instant::now();
        // W33c: publica o quadro N−1 já pronto e só então submete o N (sem esperar a GPU).
        let pronto = graph.poll_preview_readback().expect("leitura do anel");
        if let Some(quadro) = pronto {
            let geometry = Geometry::with_format(quadro.width, quadro.height, cheia.format, cheia.color_space).expect("geometria do quadro");
            frame_id = frame_id.wrapping_add(1);
            let bytes = ws::encode(frame_id, geometry, &quadro.pixels).expect("serialização ws");
            std::hint::black_box(bytes);
            if indice >= AQUECIMENTO {
                luminancias.push(luminancia_ceu(&quadro.pixels, quadro.width, quadro.height));
            }
        }
        graph.run_preview_frame(&base, &camera, &settings).expect("quadro da prévia");
        let tempo = inicio.elapsed().as_secs_f64() * 1_000.0;
        if indice >= AQUECIMENTO {
            tempos.push(tempo);
        }
    }

    tempos.sort_by(f64::total_cmp);
    let mediana = tempos[tempos.len() / 2];
    let p95 = tempos[((tempos.len() as f64 * 0.95).ceil() as usize).saturating_sub(1).min(tempos.len() - 1)];
    let pior = tempos[tempos.len() - 1];
    let fps_mediano = 1_000.0 / mediana.max(f64::MIN_POSITIVE);
    let maior_salto = luminancias.windows(2).map(|par| (par[1] - par[0]).abs()).fold(0.0_f32, f32::max);
    let media_luminancia = luminancias.iter().sum::<f32>() / luminancias.len().max(1) as f32;

    println!("fps mediano {fps_mediano:.1}  p50 {mediana:.2} ms  p95 {p95:.2} ms  pior {pior:.2} ms");
    println!(
        "luminância média do céu {media_luminancia:.2}/255  maior salto entre quadros {:.3}/255 (limite {:.3})",
        maior_salto * 255.0,
        LIMITE_LUMINANCIA * 255.0
    );
    if maior_salto > LIMITE_LUMINANCIA {
        eprintln!("FALHA: a luminância piscou mais de 3/255 na troca de resolução/nuvens");
        std::process::exit(2);
    }
}

/// Luminância média (média dos canais R,G,B) do terço superior da imagem, onde fica o céu.
fn luminancia_ceu(pixels: &[u8], width: u32, height: u32) -> f32 {
    let top_pixels = (width as usize) * (height as usize / 3);
    let soma: f32 = pixels
        .chunks_exact(4)
        .take(top_pixels)
        .map(|p| (f32::from(p[0]) + f32::from(p[1]) + f32::from(p[2])) / 3.0)
        .sum();
    soma / top_pixels.max(1) as f32 / 255.0
}
