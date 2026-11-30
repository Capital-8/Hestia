//! Binário `hestia-renderer` — sidecar nativo do renderizador Hestia (`ARQUITETURA-RUST §3`).
//!
//! Sobe sob demanda, imprime `ready` em uma linha JSON no stdout (canal de supervisão), escuta só
//! `127.0.0.1` com porta efêmera e exige o token de pareamento. O token **nunca** é impresso: o
//! stdout recebe apenas o evento `token_created` com o caminho do arquivo `0600`.
//!
//! `--preview-shm` não existe: o nome do segmento vem de `HESTIA_PREVIEW_SHM`
//! (`ARQUITETURA-RUST §3.8`). `--bench`/`--headless` não anunciam prévia.

use std::path::Path;
use std::sync::Arc;

use render_service::host::{event, init_preview, limits_for, Host, PREVIEW_SHM_ENV};
use render_service::lifecycle::{self, Args, ParseOutcome, Shutdown};
use render_service::log::Logger;
use render_service::security::bind_addr;
use render_service::{auth, bench, AuthMode};
use serde_json::json;

fn main() {
    // Tabelas do céu da CPU (~2,5 s) em segundo plano desde a subida do processo (pré-aquecimento do app).
    render_atmosphere::aquecer_tabelas_cpu_em_segundo_plano();
    std::process::exit(run());
}

fn run() -> i32 {
    let args = match lifecycle::parse_env() {
        Ok(ParseOutcome::Run(args)) => args,
        Ok(ParseOutcome::Help) => {
            println!("{}", lifecycle::usage());
            return 0;
        }
        Err(message) => {
            eprintln!("erro: {message}");
            return 2;
        }
    };

    if args.bench {
        return run_bench(&args);
    }

    let logger = open_logger(&args);
    if let Some(scene) = &args.scene_file {
        match std::fs::metadata(scene) {
            Ok(meta) => logger.info("lifecycle", &format!("--scene-file {scene:?}: {} bytes (carga de cena é da F1.18)", meta.len())),
            Err(e) => {
                logger.error("lifecycle", &format!("--scene-file {scene:?} ilegível: {e}"));
                eprintln!("erro: --scene-file {scene:?}: {e}");
                return 2;
            }
        }
    }

    let mode = match load_auth(&args, &logger) {
        Ok(mode) => mode,
        Err(message) => {
            logger.error("auth", &message);
            eprintln!("erro: {message}");
            return 2;
        }
    };
    if args.allow_no_origin {
        eprintln!("AVISO: --allow-no-origin aceita clientes sem Origin. Só para desenvolvimento e testes.");
        logger.warn("security", "--allow-no-origin ativo");
    }

    let preview_name = std::env::var(PREVIEW_SHM_ENV).ok();
    let preview = init_preview(args.headless, preview_name.as_deref());
    let shutdown = Shutdown::new();
    let mut host = Host::new(
        args.clone(),
        mode,
        preview.clone(),
        Arc::clone(&logger),
        shutdown.clone(),
        limits_for(args.max_frame_mb),
    );

    let listener = match host.bind() {
        Ok(listener) => listener,
        Err(e) => {
            logger.error("host", &format!("não foi possível escutar em {}: {e}", bind_addr(args.port)));
            event(json!({"t":"fatal","code":"bind_failed","message":e.to_string()}));
            eprintln!("erro: não foi possível escutar em {}: {e}", bind_addr(args.port));
            return 1;
        }
    };
    let Ok(local) = listener.local_addr() else {
        logger.error("host", "listener sem endereço local");
        return 1;
    };
    let port = local.port();

    // `ready` é a única linha que o supervisor precisa: porta, pid e versão (`ARQUITETURA §3.2`).
    event(json!({
        "t": "ready",
        "port": port,
        "pid": std::process::id(),
        "version": env!("CARGO_PKG_VERSION"),
        "protocol": "1.2",
        "contract": "render-scene/1.2",
        "preview": preview.channel,
        "headless": args.headless,
    }));
    logger.info("lifecycle", &format!("ready em {local} (pid {})", std::process::id()));
    host.start_preview_warmup();
    if let Some(path) = &args.state_file {
        write_state(
            path,
            &json!({
                "pid": std::process::id(),
                "port": port,
                "version": env!("CARGO_PKG_VERSION"),
                "protocol": "1.2",
                "preview": preview.channel,
            }),
        );
    }

    if let Some(pid) = args.parent_pid {
        logger.info("lifecycle", &format!("vigiando o processo pai {pid}"));
        let _watcher = lifecycle::watch_parent(pid, shutdown.clone(), Arc::clone(&logger));
    }
    if args.control_stdin {
        let _watcher = lifecycle::watch_stdin(shutdown.clone(), Arc::clone(&logger));
    }

    let code = host.run(listener);
    if let Some(path) = &args.state_file {
        let _ = std::fs::remove_file(path);
    }
    code
}

/// `--bench`: mede a cena e devolve `0` (ok) ou `1` (sem GPU/cena inválida). Não faz protocolo.
fn run_bench(args: &Args) -> i32 {
    let Some(scene) = args.scene_file.as_deref() else {
        eprintln!("erro: --bench exige --scene-file PATH (cena scene.snapshot, ex.: tests/render/reference/scenes/REF-praca-v1.json)");
        return 2;
    };
    match bench::run(scene, args.bench_width, args.bench_height) {
        Ok(result) => {
            event(result.to_json());
            0
        }
        Err(error) => {
            eprintln!("erro: benchmark: {error}");
            1
        }
    }
}

/// Abre o log JSONL; sem permissão, cai para um logger desligado (o serviço não morre por log).
fn open_logger(args: &Args) -> Arc<Logger> {
    let path = args.log_file.clone().or_else(Logger::default_path);
    match path {
        Some(path) => match Logger::open(path.clone(), args.log_level) {
            Ok(logger) => Arc::new(logger),
            Err(e) => {
                eprintln!("aviso: log em {} indisponível ({e}); seguindo sem arquivo", path.display());
                Arc::new(Logger::disabled(args.log_level))
            }
        },
        None => Arc::new(Logger::disabled(args.log_level)),
    }
}

/// Carrega (ou cria) o token e devolve o modo de autenticação. O valor nunca vai para stdout/log.
fn load_auth(args: &Args, logger: &Logger) -> Result<AuthMode, String> {
    if !args.require_token {
        eprintln!("AVISO: --no-require-token desliga o pareamento; qualquer programa deste computador pode ler a cena. Só para desenvolvimento.");
        logger.warn("auth", "pareamento desligado por --no-require-token");
        return Ok(AuthMode { token: None });
    }
    let path = args
        .token_file
        .clone()
        .or_else(auth::caminho_padrao)
        .ok_or("não há onde guardar o token; informe --token-file")?;
    let loaded = auth::carregar_ou_criar(&path)?;
    if loaded.criado {
        // Só o caminho: o valor do token não aparece em stdout, argv, log nem protocolo.
        event(json!({ "t": "token_created", "path": path.display().to_string() }));
        logger.info("auth", &format!("token criado em {path:?} (0600)"));
    } else {
        logger.info("auth", &format!("token carregado de {path:?}"));
    }
    Ok(AuthMode { token: Some(loaded.token) })
}

/// Escrita atômica do relatório de estado (compatibilidade com o CLI 1.1).
fn write_state(path: &Path, value: &serde_json::Value) {
    let tmp = path.with_extension("tmp");
    if std::fs::write(&tmp, value.to_string()).is_err() {
        return;
    }
    let _ = std::fs::rename(tmp, path);
}
