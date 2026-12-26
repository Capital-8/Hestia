//! Roteiro de estresse da prévia ao vivo (ficha render-estabilidade item 6).
//!
//! Carrega uma cena grande (referência + luminárias extras), simula 30 minutos de câmera em
//! movimento e edições pontuais de elementos, e registra tempo de quadro, memória de GPU e
//! reinícios do grafo. Imprime um resumo e devolve código 2 quando algum critério de
//! `docs/render/ESTRESSE-PREVIA.md` não é atendido.
//!
//! **GPU:** rode só na validação de qualidade, nunca no portão de testes:
//! `cargo run --release -p render-service --example estresse_previa -- --minutos 30 [--passo-ms 1000] [--luzes 300] [--cena pasta]`

use std::path::PathBuf;
use std::time::Instant;

#[path = "estresse_previa/vivo.rs"]
mod vivo;

use render_core::scene::{SceneLight, SceneSnapshot};
use render_core::settings::RenderSettings;
use render_service::frame_graph::FrameGraph;

/// Critério de aprovação: nenhum quadro pode passar deste tempo (ms).
pub const LIMITE_QUADRO_MS: f64 = 200.0;
/// Critério de aprovação: crescimento máximo da memória de GPU após o aquecimento (%).
pub const LIMITE_CRESCIMENTO_MEMORIA_PCT: f64 = 10.0;
/// Critério de aprovação: nenhum reinício do grafo por perda de GPU em 30 min.
pub const LIMITE_REINICIOS: u64 = 0;

struct Config {
    minutos: u64,
    passo_ms: u64,
    luzes: usize,
    cena: Option<PathBuf>,
    largura: u32,
    altura: u32,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            minutos: 30,
            passo_ms: 1_000,
            luzes: 300,
            cena: None,
            largura: 1_280,
            altura: 720,
        }
    }
}

fn parse_args() -> Config {
    let mut cfg = Config::default();
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--minutos" => cfg.minutos = args.next().and_then(|v| v.parse().ok()).unwrap_or(cfg.minutos),
            "--passo-ms" => cfg.passo_ms = args.next().and_then(|v| v.parse().ok()).unwrap_or(cfg.passo_ms).max(1),
            "--luzes" => cfg.luzes = args.next().and_then(|v| v.parse().ok()).unwrap_or(cfg.luzes),
            "--largura" => cfg.largura = args.next().and_then(|v| v.parse().ok()).unwrap_or(cfg.largura).max(64),
            "--altura" => cfg.altura = args.next().and_then(|v| v.parse().ok()).unwrap_or(cfg.altura).max(64),
            "--cena" => cfg.cena = args.next().map(PathBuf::from),
            outro => eprintln!("argumento desconhecido ignorado: {outro}"),
        }
    }
    cfg
}

fn carregar_cena(cfg: &Config) -> (SceneSnapshot, RenderSettings) {
    let raiz = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let (mut snapshot, settings): (SceneSnapshot, RenderSettings) = if let Some(pasta) = &cfg.cena {
        let cena = std::fs::read_to_string(pasta.join("cena.json")).expect("cena.json da pasta");
        let valor: serde_json::Value = serde_json::from_str(&cena).expect("JSON da cena");
        let settings_raw = std::fs::read_to_string(pasta.join("settings.json")).expect("settings.json");
        let settings_val: serde_json::Value = serde_json::from_str(&settings_raw).expect("JSON dos settings");
        let settings = serde_json::from_value(settings_val.get("settings").cloned().unwrap_or(settings_val)).expect("settings");
        (serde_json::from_value(valor["snapshot"].clone()).expect("snapshot"), settings)
    } else {
        let raw = std::fs::read_to_string(raiz.join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena de referência");
        let valor: serde_json::Value = serde_json::from_str(&raw).expect("JSON da referência");
        let settings: RenderSettings =
            serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings padrão");
        (serde_json::from_value(valor["snapshot"].clone()).expect("snapshot"), settings)
    };
    // Cena grande: acrescenta luminárias distribuídas em grade para exercitar lista de luzes e sombras.
    let lado = (cfg.luzes as f64).sqrt().ceil().max(1.0) as usize;
    for i in 0..cfg.luzes {
        let x = (i % lado) as f64 * 1.2 - (lado as f64) * 0.6;
        let y = (i / lado) as f64 * 1.2 - (lado as f64) * 0.6;
        let luz: SceneLight = serde_json::from_value(serde_json::json!({
            "id": format!("luz:estresse{i:03}"),
            "kind": "point",
            "position": { "x": x, "y": y, "z": 2.6 },
            "color": "#fff1dd",
            "intensity": 28.0,
            "unit": "cd"
        }))
        .expect("luz do estresse");
        snapshot.lights.push(luz);
    }
    (snapshot, settings)
}

fn percentil(valores: &mut [f64], q: f64) -> f64 {
    if valores.is_empty() {
        return 0.0;
    }
    valores.sort_by(f64::total_cmp);
    let idx = ((valores.len() as f64 * q).ceil() as usize).saturating_sub(1).min(valores.len() - 1);
    valores[idx]
}

struct Resumo {
    quadros: u64,
    aquecimento_ms: f64,
    quadro0_ms: f64,
    tempo_max_ms: f64,
    tempo_max_pos_q0_ms: f64,
    tempo_p50_ms: f64,
    tempo_p95_ms: f64,
    tempo_p99_ms: f64,
    memoria_inicio_mib: f64,
    memoria_fim_mib: f64,
    memoria_pico_mib: f64,
    crescimento_memoria_pct: f64,
    reinicios: u64,
}

fn executar(cfg: &Config) -> Resumo {
    let (mut snapshot, settings) = carregar_cena(cfg);
    let duracao_ms = cfg.minutos.saturating_mul(60_000);
    let passos = (duracao_ms / cfg.passo_ms).max(1) as u64;
    let base_camera = snapshot.camera;
    let mut graph = FrameGraph::new(cfg.largura, cfg.altura).expect("grafo da prévia");
    let adaptador = graph.adapter().clone();
    if adaptador.is_software {
        eprintln!("aviso: adaptador de software; os números não valem como orçamento de GPU");
    }
    let warm_t0 = Instant::now();
    graph.warm_preview_resources(&snapshot, &base_camera, &settings);
    let aquecimento_ms = warm_t0.elapsed().as_secs_f64() * 1_000.0;
    let mut tempos = Vec::with_capacity(passos.min(100_000) as usize);
    let mut reinicios = 0_u64;
    let mut memoria_inicio = 0.0_f64;
    let mut memoria_fim = 0.0_f64;
    let mut memoria_pico = 0.0_f64;
    let aquecimento = passos.min(30);

    for passo in 0..passos {
        let t_s = (passo * cfg.passo_ms) as f32 / 1_000.0;
        let camera = {
            let mut c = base_camera;
            let angulo = t_s * 0.12;
            let raio = 18.0_f32.max(((base_camera.position.x - base_camera.target.x).powi(2) + (base_camera.position.y - base_camera.target.y).powi(2)).sqrt());
            c.position.x = base_camera.target.x + raio * angulo.cos();
            c.position.y = base_camera.target.y + raio * angulo.sin();
            c.position.z = base_camera.position.z.max(4.0) + 1.5 * (t_s * 0.07).sin();
            c.target = base_camera.target;
            c
        };
        // Edição ao vivo periódica: move uma luminária e muda a intensidade de outra a cada 10 passos.
        if passo % 10 == 0 && !snapshot.lights.is_empty() {
            let i = (passo as usize / 10) % snapshot.lights.len();
            snapshot.lights[i].position.z = 2.2 + 0.4 * ((passo / 10) % 3) as f32;
            snapshot.lights[i].intensity = 28.0 + ((passo / 10) % 5) as f32 * 3.0;
            snapshot.revision += 1;
        }

        let inicio = Instant::now();
        let resultado = graph.run_preview_frame(&snapshot, &camera, &settings);
        let ms = inicio.elapsed().as_secs_f64() * 1_000.0;
        match resultado {
            Ok(frame) => {
                let memoria = frame.stats.working_set_mib as f64;
                if passo < aquecimento {
                    memoria_inicio = memoria;
                }
                memoria_fim = memoria;
                memoria_pico = memoria_pico.max(memoria);
                tempos.push(ms);
            }
            Err(erro) => {
                // Perda de GPU/erro do grafo: conta reinício e recria o grafo, mantendo cena/câmera.
                reinicios += 1;
                eprintln!("passo {passo}: grafo reiniciado após erro: {erro}");
                graph = FrameGraph::new(cfg.largura, cfg.altura).expect("recriar grafo");
            }
        }
    }

    let quadro0_ms = tempos.first().copied().unwrap_or(0.0);
    let tempo_max_ms = tempos.iter().copied().fold(0.0_f64, f64::max);
    let tempo_max_pos_q0_ms = tempos.iter().skip(1).copied().fold(0.0_f64, f64::max);
    let mut ordenados = tempos.clone();
    let tempo_p50_ms = percentil(&mut ordenados, 0.50);
    let tempo_p95_ms = percentil(&mut ordenados, 0.95);
    let tempo_p99_ms = percentil(&mut ordenados, 0.99);
    let crescimento_memoria_pct = if memoria_inicio > 0.0 {
        ((memoria_fim - memoria_inicio) / memoria_inicio * 100.0).max(0.0)
    } else {
        0.0
    };
    Resumo {
        quadros: tempos.len() as u64,
        aquecimento_ms,
        quadro0_ms,
        tempo_max_ms,
        tempo_max_pos_q0_ms,
        tempo_p50_ms,
        tempo_p95_ms,
        tempo_p99_ms,
        memoria_inicio_mib: memoria_inicio,
        memoria_fim_mib: memoria_fim,
        memoria_pico_mib: memoria_pico,
        crescimento_memoria_pct,
        reinicios,
    }
}

fn main() {
    // `--vegetacao <cena.json>`: roteiro em tempo real (ver `vivo`), separado do simulado.
    if std::env::args().any(|a| a == "--vegetacao") {
        std::process::exit(vivo::main());
    }
    let cfg = parse_args();
    let resumo = executar(&cfg);
    println!(
        "estresse_previa: {} minutos simulados ({} quadros, {}×{})",
        cfg.minutos, resumo.quadros, cfg.largura, cfg.altura
    );
    println!("aquecimento pré-laço: {:.2} ms · quadro 0: {:.2} ms", resumo.aquecimento_ms, resumo.quadro0_ms);
    println!(
        "quadro: p50 {:.2} ms · p95 {:.2} ms · p99 {:.2} ms · pior {:.2} ms · pior após q0 {:.2} ms (limite {:.0} ms)",
        resumo.tempo_p50_ms, resumo.tempo_p95_ms, resumo.tempo_p99_ms, resumo.tempo_max_ms, resumo.tempo_max_pos_q0_ms, LIMITE_QUADRO_MS
    );
    println!(
        "memória de GPU: início {:.1} MiB · fim {:.1} MiB · pico {:.1} MiB · crescimento {:.1} % (limite {:.0} %)",
        resumo.memoria_inicio_mib, resumo.memoria_fim_mib, resumo.memoria_pico_mib, resumo.crescimento_memoria_pct, LIMITE_CRESCIMENTO_MEMORIA_PCT
    );
    println!("reinícios: {} (limite {})", resumo.reinicios, LIMITE_REINICIOS);

    let mut falhas = Vec::new();
    if resumo.tempo_max_ms > LIMITE_QUADRO_MS {
        falhas.push(format!("quadro de {:.1} ms acima de {:.0} ms", resumo.tempo_max_ms, LIMITE_QUADRO_MS));
    }
    if resumo.crescimento_memoria_pct > LIMITE_CRESCIMENTO_MEMORIA_PCT {
        falhas.push(format!(
            "memória cresceu {:.1} % acima de {:.0} %",
            resumo.crescimento_memoria_pct, LIMITE_CRESCIMENTO_MEMORIA_PCT
        ));
    }
    if resumo.reinicios > LIMITE_REINICIOS {
        falhas.push(format!("{} reinício(s) de GPU", resumo.reinicios));
    }
    if !falhas.is_empty() {
        eprintln!("FALHA no critério de aprovação: {}", falhas.join("; "));
        std::process::exit(2);
    }
    println!("APROVADO no critério de aprovação");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "gpu: roda só na validação de qualidade"]
    fn estresse_previa_gpu() {
        let cfg = Config {
            minutos: 1,
            passo_ms: 1_000,
            ..Config::default()
        };
        let _ = executar(&cfg);
    }
}
