//! 0.3.0 — fundo HDRI oculto (`showBackground=false`) em prévia e captura, com o mapa de estúdio.
//!
//! Cena externa (`HESTIA_CENA_HDRI`, padrão: `render-v5-ferramentas/scenes/vitrine_c_rua_dia`): o céu atrás
//! da casa tem de virar fundo liso da mesma cor na prévia e na captura, com a casa ainda iluminada e
//! refletindo o estúdio. O teste mede só a faixa do céu (topo da imagem), nunca a geometria.
//! Precisa de GPU; sem adaptador o teste avisa e sai. Variáveis: `HESTIA_TEXTURE_ROOTS` (pasta do `estudio.hdr`),
//! `HDRI_SAIDA` (pasta dos PNG) e `HESTIA_CENA_HDRI` (pasta da cena). Os `.hdr` ficam fora do git.

use std::path::{Path, PathBuf};

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_core::Camera;
use render_service::frame_graph::FrameGraph;
use serde_json::{json, Value};

fn cena_dir() -> PathBuf {
    std::env::var("HESTIA_CENA_HDRI")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("/home/dennylson/hestia-ssd/render-v5-ferramentas/scenes/vitrine_c_rua_dia"))
}

fn cena(mostrar_fundo: bool) -> (SceneSnapshot, Camera, CoreSettings) {
    let raw = std::fs::read_to_string(cena_dir().join("cena.json")).expect("cena.json");
    let envelope: Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot");
    let camera: Camera = serde_json::from_value(serde_json::to_value(&snapshot.camera).expect("câmera")).expect("câmera de núcleo");
    let raw = std::fs::read_to_string(cena_dir().join("settings.json")).expect("settings.json");
    let envelope: Value = serde_json::from_str(&raw).expect("settings");
    let mut settings = envelope["settings"].clone();
    // Exposição fixa nas duas medições: a automática reagiria ao céu e mudaria a casa (não é o que se quer medir).
    settings["atmosphere"]["exposure"]["auto"] = json!(false);
    settings["atmosphere"]["exposure"]["mode"] = json!("manual");
    settings["atmosphere"]["exposure"]["ev"] = json!(0.0);
    settings["atmosphere"]["sky"]["skybox"] = json!({
        "file": "estudio.hdr", "rotation": 0.0, "brightness": 1.0, "sunFromBrightest": true,
        "useAsLighting": true, "showBackground": mostrar_fundo
    });
    let core: CoreSettings = serde_json::from_value(settings).expect("settings canônico");
    (snapshot, camera, core)
}

/// Máscara do fundo: pixels da captura (determinística) que mudam entre "fundo visível" e "fundo oculto";
/// a iluminação e a geometria não mudam. Erodida 2 px: a borda da casa é mistura (anti-alias) e não é céu.
/// A prévia é progressiva e tem ruído, por isso a máscara vem só da captura e vale para as duas.
fn mascara_fundo(visivel: &[u8], oculto: &[u8], largura: usize, altura: usize) -> Vec<bool> {
    let bruta: Vec<bool> = visivel
        .chunks_exact(4)
        .zip(oculto.chunks_exact(4))
        .map(|(a, b)| (0..3).map(|c| (i32::from(a[c]) - i32::from(b[c])).abs()).sum::<i32>() > 40)
        .collect();
    const R: usize = 2;
    let mut interior = vec![false; bruta.len()];
    for y in R..altura.saturating_sub(R) {
        for x in R..largura.saturating_sub(R) {
            interior[y * largura + x] = (y - R..=y + R).all(|yy| (x - R..=x + R).all(|xx| bruta[yy * largura + xx]));
        }
    }
    interior
}

/// Fração dos pixels da máscara a até `tol` níveis (por canal) da média: mede se o céu é liso.
fn fracao_proxima(pixels: &[u8], mascara: &[bool], media: [f64; 3], tol: f64) -> f64 {
    let (mut dentro, mut total) = (0usize, 0usize);
    for (px, &m) in pixels.chunks_exact(4).zip(mascara) {
        if !m {
            continue;
        }
        total += 1;
        if (0..3).all(|c| (f64::from(px[c]) - media[c]).abs() <= tol) {
            dentro += 1;
        }
    }
    if total == 0 {
        0.0
    } else {
        dentro as f64 / total as f64
    }
}

/// Mediana da diferença absoluta (RGB) entre dois quadros fora da máscara.
fn mediana_diferenca_fora(a: &[u8], b: &[u8], mascara: &[bool]) -> f64 {
    let mut v: Vec<f64> = Vec::new();
    for (i, &m) in mascara.iter().enumerate() {
        if m {
            continue;
        }
        for c in 0..3 {
            v.push((f64::from(a[i * 4 + c]) - f64::from(b[i * 4 + c])).abs());
        }
    }
    if v.is_empty() {
        return 0.0;
    }
    v.sort_by(|x, y| x.partial_cmp(y).unwrap());
    v[v.len() / 2]
}

/// Média e desvio-padrão (RGB) dos pixels marcados na máscara (`marcado = true`) ou fora dela.
fn estatisticas(pixels: &[u8], mascara: &[bool], dentro: bool) -> ([f64; 3], f64, usize) {
    let mut soma = [0.0f64; 3];
    let mut quad = [0.0f64; 3];
    let mut n = 0.0f64;
    for (px, &m) in pixels.chunks_exact(4).zip(mascara) {
        if m != dentro {
            continue;
        }
        for c in 0..3 {
            let v = f64::from(px[c]);
            soma[c] += v;
            quad[c] += v * v;
        }
        n += 1.0;
    }
    if n == 0.0 {
        return ([0.0; 3], 0.0, 0);
    }
    let media = [soma[0] / n, soma[1] / n, soma[2] / n];
    let desvio: f64 = (0..3).map(|c| (quad[c] / n - media[c] * media[c]).max(0.0).sqrt()).sum::<f64>() / 3.0;
    (media, desvio, n as usize)
}

fn salvar(dir: &Path, nome: &str, largura: u32, altura: u32, rgba: &[u8]) {
    let _ = render_post::write_png_atomic_srgb_overwriting(&dir.join(nome), largura, altura, rgba);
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

#[test]
fn fundo_oculto_fica_liso_e_visivel_continua_com_a_imagem() {
    let hdri = std::env::var("HESTIA_TEXTURE_ROOTS")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("/home/dennylson/hestia-tools/hdri-030/2k"));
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
    // Ordem: visível, oculto. Em cada um, prévia e captura.
    let mut previas = Vec::new();
    let mut capturas = Vec::new();
    for mostrar in [true, false] {
        let (snap, camera, settings) = cena(mostrar);
        let previa = quadro_previa(&mut grafo, &snap, &camera, &settings);
        let (snap, camera, settings) = cena(mostrar);
        let captura = grafo.run_capture_frame(&snap, &camera, &settings).expect("quadro de captura").pixels;
        let nome = if mostrar { "fundo-visivel" } else { "fundo-oculto" };
        salvar(&saida, &format!("previa-{nome}.png"), largura, altura, &previa);
        salvar(&saida, &format!("captura-{nome}.png"), largura, altura, &captura);
        previas.push(previa);
        capturas.push(captura);
    }
    let (pv, po) = (&previas[0], &previas[1]);
    let (cv, co) = (&capturas[0], &capturas[1]);
    let mask_c = mascara_fundo(cv, co, largura as usize, altura as usize);
    let mask_p = mask_c.clone();
    let (mp_o, dp_o, np) = estatisticas(po, &mask_p, true);
    let (mc_o, dc_o, nc) = estatisticas(co, &mask_c, true);
    let (_, dp_v, _) = estatisticas(pv, &mask_p, true);
    let (_, dc_v, _) = estatisticas(cv, &mask_c, true);
    let dif_casa = mediana_diferenca_fora(cv, co, &mask_c);
    let frac_c = fracao_proxima(co, &mask_c, mc_o, 2.0);
    let frac_p = fracao_proxima(po, &mask_p, mp_o, 5.0);
    eprintln!("céu (máscara): prévia oculta {np} px média {mp_o:?} desvio {dp_o:.2} | captura oculta {nc} px média {mc_o:?} desvio {dc_o:.2}");
    eprintln!("céu visível: desvio prévia {dp_v:.2}, captura {dc_v:.2}; casa (fora da máscara, captura): mediana da diferença visível×oculto {dif_casa:.2}; céu oculto dentro de ±2 níveis: captura {frac_c:.3}, prévia (±5) {frac_p:.3}");
    assert!(np > 2000 && nc > 2000, "máscara do céu pequena demais (prévia {np}, captura {nc})");
    assert!(frac_c >= 0.97, "céu oculto na captura deve ser liso ({frac_c:.3} dentro de ±2 níveis)");
    assert!(frac_p >= 0.90, "céu oculto na prévia deve ser liso ({frac_p:.3} dentro de ±5 níveis)");
    assert!(
        dp_v > 4.0 && dc_v > 4.0,
        "céu visível deve mostrar o estúdio (desvio prévia {dp_v:.2}, captura {dc_v:.2})"
    );
    for c in 0..3 {
        assert!(
            (mp_o[c] - mc_o[c]).abs() < 10.0,
            "mesma cor do céu oculto na prévia e na captura, canal {c}: {:.1} vs {:.1}",
            mp_o[c],
            mc_o[c]
        );
    }
    assert!(
        dif_casa <= 1.0,
        "a casa deve manter iluminação e reflexos com o fundo oculto (mediana da diferença {dif_casa:.2})"
    );
}
