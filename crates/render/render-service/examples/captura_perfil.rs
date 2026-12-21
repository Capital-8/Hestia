//! Perfil por etapa da captura de imagem (ficha render-perfil).
//!
//! **GPU: roda só na validação de qualidade** — abre dispositivo gráfico real; não é um teste.
//!
//! Recebe um `scene.snapshot`, um nível (`Rascunho`, `Boa`, `Alta`, `Máxima`) e uma resolução
//! (`1080p`, `QHD`), roda a captura still N vezes pelo mesmo caminho do job, imprime a tabela
//! agregada e grava o JSON no caminho informado.
//!
//! Uso:
//! `cargo run --release -p render-service --example captura_perfil -- <scene.snapshot> <nivel> <resolucao> <saida.json> [--repeticoes N] [--amostras N] [--modo frio|app] [--salvar-png caminho.png]`
//!
//! `--modo frio` (padrão) cria um grafo novo por repetição (captura fria). `--modo app` cria um
//! único renderer/grafo reutilizado entre as capturas: antes roda alguns quadros de prévia, depois
//! o aquecimento real (o mesmo caminho de `capture_warmup`) e então mede "captura 1 depois do
//! aquecimento" e "captura 2", imprimindo a tabela por etapa de cada uma.
//!
//! Exemplo com a cena de referência existente:
//! `cargo run --release -p render-service --example captura_perfil -- tests/render/reference/scenes/REF-praca-v1.json Alta 1080p /tmp/captura-perfil.json --repeticoes 3`

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_protocol::render::{Camera as WireCamera, CapturePreset, OutputSpec, StillFormat};
use render_protocol::{Envelope, RenderSettings, StillRequest};
use render_service::capture_warmup::{executar_aquecimento, PedidoAquecimento};
use render_service::frame_graph::FrameGraph;
use render_service::job::{run_still_with, CancelToken, GpuStillRenderer, LiveOutput, OutputPolicy, StillOutcome, StopToken};
use render_service::perfil_etapas::RegistrarEtapas;
use render_service::preview_render::camera_to_core;
use serde_json::{json, Value};

const ESQUEMA: &str = "hestia.perfil-captura/1";

fn normalizar(texto: &str) -> String {
    texto
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'Á' | 'À' | 'Â' | 'Ã' => 'a',
            'é' | 'ê' | 'É' | 'Ê' => 'e',
            'í' | 'Í' => 'i',
            'ó' | 'ô' | 'õ' | 'Ó' | 'Ô' | 'Õ' => 'o',
            'ú' | 'ü' | 'Ú' | 'Ü' => 'u',
            outro => outro.to_ascii_lowercase(),
        })
        .collect()
}

fn nivel_de_captura(texto: &str) -> Result<(CapturePreset, &'static str), String> {
    match normalizar(texto).as_str() {
        "rascunho" => Ok((CapturePreset::Draft, "Rascunho")),
        "boa" => Ok((CapturePreset::Medium, "Boa")),
        "alta" => Ok((CapturePreset::High, "Alta")),
        "maxima" | "captura" => Ok((CapturePreset::Capture, "Máxima")),
        outro => Err(format!("nível inválido {outro:?}; use Rascunho, Boa, Alta ou Máxima")),
    }
}

fn resolucao(texto: &str) -> Result<(u32, u32, &'static str), String> {
    match normalizar(texto).as_str() {
        "1080p" => Ok((1_920, 1_080, "1080p")),
        "qhd" | "1440p" => Ok((2_560, 1_440, "QHD")),
        outro => Err(format!("resolução inválida {outro:?}; use 1080p ou QHD")),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Modo {
    Frio,
    App,
}

impl Modo {
    fn como_str(self) -> &'static str {
        match self {
            Self::Frio => "frio",
            Self::App => "app",
        }
    }
}

/// Copia a imagem de uma captura medida para o caminho pedido em `--salvar-png`.
fn salvar_captura_png(origem: &std::path::Path, destino: &std::path::Path) -> Result<(), String> {
    if !origem.exists() {
        return Ok(());
    }
    if let Some(parent) = destino.parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent).map_err(|error| format!("{}: {error}", parent.display()))?;
    }
    std::fs::copy(origem, destino).map_err(|error| format!("{}: {error}", destino.display()))?;
    Ok(())
}

fn modo_de_texto(texto: &str) -> Result<Modo, String> {
    match normalizar(texto).as_str() {
        "frio" => Ok(Modo::Frio),
        "app" => Ok(Modo::App),
        outro => Err(format!("modo inválido {outro:?}; use frio ou app")),
    }
}

struct Args {
    cena: PathBuf,
    nivel: CapturePreset,
    nivel_rotulo: &'static str,
    largura: u32,
    altura: u32,
    resolucao_rotulo: &'static str,
    saida: PathBuf,
    repeticoes: u32,
    amostras: u32,
    modo: Modo,
    salvar_png: Option<PathBuf>,
    settings_path: Option<PathBuf>,
}

fn ler_args() -> Result<Args, String> {
    let mut posicionais: Vec<String> = Vec::new();
    let mut repeticoes = 3_u32;
    let mut amostras = 0_u32;
    let mut modo = Modo::Frio;
    let mut salvar_png: Option<PathBuf> = None;
    let mut settings_path: Option<PathBuf> = None;
    let mut it = std::env::args().skip(1);
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--repeticoes" | "--n" | "--reps" => {
                let valor = it.next().ok_or_else(|| format!("{arg} exige um número"))?;
                repeticoes = valor.parse::<u32>().map_err(|_| format!("{arg} inválido: {valor}"))?.max(1);
            }
            "--amostras" => {
                let valor = it.next().ok_or_else(|| "--amostras exige um número".to_owned())?;
                amostras = valor.parse::<u32>().map_err(|_| format!("--amostras inválido: {valor}"))?;
            }
            "--modo" => {
                let valor = it.next().ok_or_else(|| "--modo exige frio ou app".to_owned())?;
                modo = modo_de_texto(&valor)?;
            }
            "--salvar-png" => {
                let valor = it.next().ok_or_else(|| "--salvar-png exige um caminho".to_owned())?;
                salvar_png = Some(PathBuf::from(valor));
            }
            "--settings" => {
                let valor = it.next().ok_or_else(|| "--settings exige um caminho".to_owned())?;
                settings_path = Some(PathBuf::from(valor));
            }
            outro => posicionais.push(outro.to_owned()),
        }
    }
    if posicionais.len() != 4 {
        return Err("uso: captura_perfil <scene.snapshot> <Rascunho|Boa|Alta|Máxima> <1080p|QHD> <saida.json> [--repeticoes N] [--amostras N] [--modo frio|app] [--salvar-png caminho.png] [--settings caminho.json]".to_owned());
    }
    let (nivel, nivel_rotulo) = nivel_de_captura(&posicionais[1])?;
    let (largura, altura, resolucao_rotulo) = resolucao(&posicionais[2])?;
    Ok(Args {
        cena: PathBuf::from(&posicionais[0]),
        nivel,
        nivel_rotulo,
        largura,
        altura,
        resolucao_rotulo,
        saida: PathBuf::from(&posicionais[3]),
        repeticoes,
        amostras,
        modo,
        salvar_png,
        settings_path,
    })
}

fn carregar_cena(caminho: &Path) -> Result<SceneSnapshot, String> {
    let raw = std::fs::read_to_string(caminho).map_err(|error| format!("{}: {error}", caminho.display()))?;
    let valor: Value = serde_json::from_str(&raw).map_err(|error| format!("{}: JSON inválido: {error}", caminho.display()))?;
    let snapshot_valor = valor
        .get("snapshot")
        .ok_or_else(|| format!("{}: envelope sem `snapshot`", caminho.display()))?;
    let snapshot: SceneSnapshot = serde_json::from_value(snapshot_valor.clone()).map_err(|error| format!("{}: snapshot inválido: {error}", caminho.display()))?;
    Ok(snapshot)
}

fn main() {
    if let Err(mensagem) = executar() {
        eprintln!("captura_perfil: {mensagem}");
        std::process::exit(64);
    }
}

fn executar() -> Result<(), String> {
    let args = ler_args()?;
    let snapshot = carregar_cena(&args.cena)?;
    let camera: WireCamera = serde_json::from_value(
        serde_json::to_value(snapshot.camera).map_err(|error| format!("câmera da cena: {error}"))?,
    )
    .map_err(|error| format!("câmera da cena: {error}"))?;
    let scene_revision = u32::try_from(snapshot.revision).map_err(|error| format!("revisão da cena: {error}"))?;

    let settings: RenderSettings = if let Some(path) = &args.settings_path {
        let raw = std::fs::read_to_string(path).map_err(|error| format!("{}: {error}", path.display()))?;
        let val: Value = serde_json::from_str(&raw).map_err(|error| format!("{}: JSON inválido: {error}", path.display()))?;
        let inner = val.get("settings").cloned().unwrap_or(val);
        serde_json::from_value(inner).map_err(|error| format!("{}: settings inválidos: {error}", path.display()))?
    } else {
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json"))
            .map_err(|error| format!("settings padrão: {error}"))?
    };
    let mut settings = settings;
    settings.quality.capture = args.nivel;

    let carimbo = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| format!("relógio: {error}"))?
        .as_nanos();
    let dir_tmp = std::env::temp_dir().join(format!("hestia-perfil-captura-{}-{carimbo}", std::process::id()));
    std::fs::create_dir_all(&dir_tmp).map_err(|error| format!("{}: {error}", dir_tmp.display()))?;
    let dir_canon = std::fs::canonicalize(&dir_tmp).map_err(|error| format!("{}: {error}", dir_tmp.display()))?;
    let policy = OutputPolicy::new([dir_canon.clone()]);

    let request = StillRequest {
        envelope: Envelope {
            seq: None,
            id: Some("job_perfil".to_owned()),
            re: None,
        },
        job_id: "job_perfil".to_owned(),
        scene_revision,
        camera_rev: None,
        camera,
        settings_rev: None,
        settings,
        settings_hash: None,
        output: OutputSpec {
            dir: Some(dir_canon.display().to_string()),
            basename: "captura_perfil".to_owned(),
            width: args.largura,
            height: args.altura,
            formats: vec![StillFormat::Png],
            samples: args.amostras,
            until_stopped: false,
            alpha: false,
            layers: Vec::new(),
            layer_format: render_protocol::LayerFormat::Exr,
            object_id_map: false,
        },
        deterministic: true,
        seed: 42,
        deadline_ms: 3_600_000,
    };

    let cancel = CancelToken::new();
    let stop = StopToken::new();
    let live = LiveOutput::default();
    let mut acumulado = RegistrarEtapas::novo();
    let mut execucoes: Vec<Value> = Vec::new();
    let mut capturas_app: Vec<Value> = Vec::new();
    let mut adaptador: Option<(String, String, bool)> = None;

    if args.modo == Modo::App {
        let core_settings: CoreSettings = serde_json::from_value(
            serde_json::to_value(&request.settings).map_err(|error| format!("settings: {error}"))?,
        )
        .map_err(|error| format!("settings canônicos: {error}"))?;
        let core_camera = camera_to_core(&request.camera)?;
        // Prévia: alguns quadros ao vivo, como a sessão faria antes do clique.
        let mut preview = FrameGraph::new(1_920, 1_080).map_err(|error| format!("grafo da prévia: {error}"))?;
        for quadro in 0..3 {
            let _ = preview
                .run_preview_frame(&snapshot, &core_camera, &core_settings)
                .map_err(|error| format!("quadro {quadro} da prévia: {error}"))?;
        }
        if adaptador.is_none() {
            let info = preview.adapter();
            adaptador = Some((info.name.clone(), info.backend.clone(), info.is_software));
        }
        let nuvens = preview.cloud_preview_snapshot();
        let exposure_ev = preview.preview_exposure_ev();
        drop(preview);

        // Aquecimento real: o mesmo caminho de `capture_warmup` usado pela sessão.
        let pedido = PedidoAquecimento {
            largura: 1_920,
            altura: 1_080,
            cena: Arc::new(snapshot.clone()),
            camera: core_camera,
            settings: core_settings,
            nuvens,
        };
        let aquecimento_t0 = Instant::now();
        let warm_graph = executar_aquecimento(&pedido, &|| false).ok_or_else(|| "aquecimento da captura falhou".to_owned())?;
        println!("aquecimento da captura: {:.1} ms", aquecimento_t0.elapsed().as_secs_f64() * 1_000.0);

        // Um único renderer/grafo reutilizado nas duas capturas medidas.
        let mut renderer = GpuStillRenderer::new_with_preview_and_graph(nuvens, exposure_ev, Some(warm_graph));
        for (indice, rotulo) in ["captura 1 depois do aquecimento", "captura 2"].into_iter().enumerate() {
            let mut pedido = request.clone();
            pedido.output.basename = format!("captura_perfil_app_{}", indice + 1);
            let outcome = run_still_with(
                &pedido,
                &snapshot,
                &policy,
                &mut renderer,
                &cancel,
                &stop,
                &live,
                &mut |_| {},
            );
            match outcome {
                StillOutcome::Done(done) => {
                    if indice == 1 {
                        if let Some(destino) = args.salvar_png.as_ref() {
                            salvar_captura_png(&dir_canon.join("captura_perfil_app_2.png"), destino)?;
                        }
                    }
                    let relatorio = done
                        .stats
                        .perfil_etapas
                        .as_ref()
                        .and_then(RegistrarEtapas::de_json)
                        .ok_or_else(|| format!("{rotulo}: done sem perfilEtapas"))?;
                    println!("{rotulo}: {:.1} ms", done.stats.ms);
                    println!("{}", relatorio.tabela());
                    println!();
                    acumulado.fundir(&relatorio);
                    execucoes.push(relatorio.json());
                    capturas_app.push(json!({
                        "rotulo": rotulo,
                        "execucao": indice + 1,
                        "ms": done.stats.ms,
                        "perfil": relatorio.json(),
                    }));
                }
                StillOutcome::Failed(erro) => {
                    let _ = std::fs::remove_dir_all(&dir_tmp);
                    return Err(format!("{rotulo} falhou: {:?}: {}", erro.code, erro.message));
                }
            }
        }
    } else {
        for execucao in 1..=args.repeticoes {
            let mut renderer = GpuStillRenderer::new(None);
            // Cada repetição grava num arquivo próprio: a saída nunca sobrescreve uma existente.
            let mut pedido = request.clone();
            pedido.output.basename = format!("captura_perfil_{execucao}");
            let outcome = run_still_with(
                &pedido,
                &snapshot,
                &policy,
                &mut renderer,
                &cancel,
                &stop,
                &live,
                &mut |_| {},
            );
            let grafo = renderer.take_graph();
            if adaptador.is_none() {
                if let Some(graph) = grafo.as_ref() {
                    let info = graph.adapter();
                    adaptador = Some((info.name.clone(), info.backend.clone(), info.is_software));
                }
            }
            drop(grafo);
            match outcome {
                StillOutcome::Done(done) => {
                    if execucao == 1 {
                        if let Some(destino) = args.salvar_png.as_ref() {
                            salvar_captura_png(&dir_canon.join("captura_perfil_1.png"), destino)?;
                        }
                    }
                    let relatorio = done
                        .stats
                        .perfil_etapas
                        .as_ref()
                        .and_then(RegistrarEtapas::de_json)
                        .ok_or_else(|| format!("execução {execucao}: done sem perfilEtapas"))?;
                    println!("execução {execucao}/{}: {:.1} ms", args.repeticoes, done.stats.ms);
                    acumulado.fundir(&relatorio);
                    execucoes.push(relatorio.json());
                }
                StillOutcome::Failed(erro) => {
                    let _ = std::fs::remove_dir_all(&dir_tmp);
                    return Err(format!("execução {execucao} falhou: {:?}: {}", erro.code, erro.message));
                }
            }
        }
    }

    println!();
    if args.modo == Modo::App {
        println!(
            "captura_perfil: {} | nível {} | {}x{} ({}) | modo app (prévia + aquecimento; 2 capturas)",
            args.cena.display(),
            args.nivel_rotulo,
            args.largura,
            args.altura,
            args.resolucao_rotulo
        );
    } else {
        println!(
            "captura_perfil: {} | nível {} | {}x{} ({}) | {} repetição(ões)",
            args.cena.display(),
            args.nivel_rotulo,
            args.largura,
            args.altura,
            args.resolucao_rotulo,
            args.repeticoes
        );
    }
    if let Some((nome, backend, software)) = &adaptador {
        println!("adaptador: {nome} ({backend}, software: {software})");
    }
    println!();
    println!("{}", acumulado.tabela());

    let (adapter_nome, adapter_backend, adapter_software) = adaptador.clone().unwrap_or((String::new(), String::new(), false));
    let json = json!({
        "schema": ESQUEMA,
        "cena": args.cena.display().to_string(),
        "nivel": args.nivel_rotulo,
        "resolucao": format!("{}x{}", args.largura, args.altura),
        "resolucaoRotulo": args.resolucao_rotulo,
        "repeticoes": args.repeticoes,
        "amostras": args.amostras,
        "modo": args.modo.como_str(),
        "adaptador": {
            "nome": adapter_nome,
            "backend": adapter_backend,
            "software": adapter_software,
        },
        "perfil": acumulado.json(),
        "execucoes": execucoes,
        "capturas": capturas_app,
    });
    if let Some(parent) = args.saida.parent().filter(|parent| !parent.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent).map_err(|error| format!("{}: {error}", parent.display()))?;
    }
    std::fs::write(&args.saida, serde_json::to_string_pretty(&json).map_err(|error| error.to_string())?)
        .map_err(|error| format!("{}: {error}", args.saida.display()))?;
    println!("\njson: {}", args.saida.display());
    let _ = std::fs::remove_dir_all(&dir_tmp);
    Ok(())
}
