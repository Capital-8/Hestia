//! Ciclo de vida e linha de comando do sidecar (`ARQUITETURA-RUST §3.2/§3.3`).
//!
//! O processo nasce sob demanda, escuta loopback com porta efêmera (`--port 0`), imprime `ready`
//! em **uma linha JSON** no stdout (canal de supervisão) e encerra no `bye`, no `quit` do stdin ou
//! quando o `--parent-pid` desaparece. Nada aqui conhece o protocolo de cena.

use std::io::BufRead;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use crate::auth::LOCK_SECONDS;
use crate::log::{Level, Logger};
use crate::params::{BENCH_DEFAULT_HEIGHT, BENCH_DEFAULT_WIDTH};
use crate::security::DEFAULT_ORIGINS;

/// Intervalo de checagem do processo pai.
// spec: ARQUITETURA-RUST §3.2 — o filho sai sozinho se o pai morrer.
pub const PARENT_POLL_MS: u64 = 500;

/// Limite padrão de quadro do WebSocket (`--max-frame-mb`).
// spec: ARQUITETURA-RUST §6.5 — 64 MiB por mensagem de cena inline.
pub const DEFAULT_MAX_FRAME_MB: u64 = 64;

/// Argumentos do binário `hestia-renderer`.
#[derive(Debug, Clone)]
pub struct Args {
    pub port: u16,
    pub state_file: Option<PathBuf>,
    pub control_stdin: bool,
    pub origins: Vec<String>,
    pub allow_no_origin: bool,
    pub require_token: bool,
    pub token_file: Option<PathBuf>,
    pub lock_seconds: u64,
    pub parent_pid: Option<u32>,
    pub log_file: Option<PathBuf>,
    pub log_level: Level,
    pub headless: bool,
    pub bench: bool,
    pub scene_file: Option<PathBuf>,
    pub bench_width: u32,
    pub bench_height: u32,
    pub max_frame_mb: u64,
}

impl Default for Args {
    fn default() -> Self {
        Self {
            // ARQUITETURA-RUST §3.3: porta efêmera é o padrão em produção; o app descobre pelo `ready`.
            port: 0,
            state_file: None,
            control_stdin: false,
            origins: DEFAULT_ORIGINS.iter().map(|s| (*s).to_owned()).collect(),
            allow_no_origin: false,
            require_token: true,
            token_file: None,
            lock_seconds: LOCK_SECONDS,
            parent_pid: None,
            log_file: None,
            log_level: level_from_env(),
            headless: false,
            bench: false,
            scene_file: None,
            bench_width: BENCH_DEFAULT_WIDTH,
            bench_height: BENCH_DEFAULT_HEIGHT,
            max_frame_mb: DEFAULT_MAX_FRAME_MB,
        }
    }
}

fn level_from_env() -> Level {
    std::env::var("RUST_LOG")
        .ok()
        .and_then(|value| Level::from_directives(&value))
        .unwrap_or(Level::Info)
}

/// Resultado do parse: rodar ou mostrar ajuda.
pub enum ParseOutcome {
    Run(Args),
    Help,
}

/// Texto de ajuda (stdout, não é protocolo).
#[must_use]
pub fn usage() -> String {
    [
        "hestia-renderer [opções]",
        "",
        "  --port N              porta loopback (0 = efêmera; padrão 0)",
        "  --parent-pid PID      encerra quando o processo pai desaparecer",
        "  --log-file PATH       log JSONL (padrão: app_log_dir/hestia-renderer/sidecar.log)",
        "  --log-level LEVEL     error|warn|info|debug|trace (também RUST_LOG)",
        "  --headless            sem prévia; só jobs/benchmark",
        "  --bench               modo benchmark (implica headless)",
        "  --scene-file PATH     cena procedural/JSON para benchmark headless",
        "  --bench-size LxA      resolução do benchmark (padrão 1920x1080)",
        "  --max-frame-mb N      limite de quadro do WebSocket (padrão 64)",
        "  --token-file PATH     token de pareamento (padrão: config do usuário)",
        "  --require-token       exige pareamento (padrão)",
        "  --no-require-token    desliga o pareamento (só desenvolvimento)",
        "  --allow-origin O      origem extra aceita no handshake",
        "  --allow-no-origin     aceita cliente sem Origin (só testes)",
        "  --lock-seconds N      duração do bloqueio após 3 falhas (padrão 10)",
        "  --state-file PATH     relatório de estado (compatibilidade 1.1)",
        "  --control-stdin       aceita {\"cmd\":\"quit\"} no stdin",
        "  -h, --help            esta ajuda",
    ]
    .join("\n")
}

/// Faz o parse de argumentos já separados (testável, sem tocar `std::env`).
pub fn parse<I, S>(args: I) -> Result<ParseOutcome, String>
where
    I: IntoIterator<Item = S>,
    S: Into<String>,
{
    let mut a = Args::default();
    let mut it = args.into_iter().map(Into::into);
    while let Some(arg) = it.next() {
        let mut value = |flag: &str| it.next().ok_or_else(|| format!("{flag} precisa de um valor"));
        match arg.as_str() {
            "--port" => a.port = value("--port")?.parse().map_err(|_| "--port precisa de um número entre 0 e 65535")?,
            "--state-file" => a.state_file = Some(value("--state-file")?.into()),
            "--control-stdin" => a.control_stdin = true,
            "--allow-origin" => a.origins.push(value("--allow-origin")?),
            "--allow-no-origin" => a.allow_no_origin = true,
            "--require-token" => a.require_token = true,
            "--no-require-token" => a.require_token = false,
            "--lock-seconds" => a.lock_seconds = value("--lock-seconds")?.parse().map_err(|_| "--lock-seconds precisa de um número")?,
            "--token-file" => a.token_file = Some(value("--token-file")?.into()),
            "--parent-pid" => {
                let pid: u32 = value("--parent-pid")?.parse().map_err(|_| "--parent-pid precisa de um PID")?;
                if pid == 0 {
                    return Err("--parent-pid não aceita 0".to_owned());
                }
                a.parent_pid = Some(pid);
            }
            "--log-file" => a.log_file = Some(value("--log-file")?.into()),
            "--log-level" => a.log_level = value("--log-level")?.parse().map_err(|_| "--log-level aceita error|warn|info|debug|trace")?,
            "--headless" => a.headless = true,
            "--bench" => {
                a.bench = true;
                a.headless = true;
            }
            "--scene-file" => a.scene_file = Some(value("--scene-file")?.into()),
            "--bench-size" => {
                let (width, height) = parse_bench_size(&value("--bench-size")?)?;
                a.bench_width = width;
                a.bench_height = height;
            }
            "--max-frame-mb" => {
                let mb: u64 = value("--max-frame-mb")?.parse().map_err(|_| "--max-frame-mb precisa de um número")?;
                if mb == 0 {
                    return Err("--max-frame-mb precisa ser ao menos 1".to_owned());
                }
                a.max_frame_mb = mb;
            }
            "--help" | "-h" => return Ok(ParseOutcome::Help),
            other => return Err(format!("argumento desconhecido: {other}")),
        }
    }
    Ok(ParseOutcome::Run(a))
}

/// Parse de `std::env::args()`.
pub fn parse_env() -> Result<ParseOutcome, String> {
    parse(std::env::args().skip(1))
}

/// `--bench-size LxA`: ambos os lados positivos (ex.: `1920x1080`).
pub fn parse_bench_size(value: &str) -> Result<(u32, u32), String> {
    let (width, height) = value
        .split_once(['x', 'X'])
        .ok_or_else(|| format!("--bench-size {value:?}: esperado LxA (ex.: 1920x1080)"))?;
    let parse = |lado: &str, nome: &str| {
        lado.parse::<u32>()
            .ok()
            .filter(|n| *n > 0)
            .ok_or_else(|| format!("--bench-size {value:?}: {nome} precisa ser inteiro positivo"))
    };
    Ok((parse(width, "largura")?, parse(height, "altura")?))
}

/// Sinal de encerramento compartilhado entre o laço do host, o vigia do pai e o stdin.
#[derive(Clone, Default)]
pub struct Shutdown {
    flag: Arc<AtomicBool>,
}

impl Shutdown {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn stop(&self) {
        self.flag.store(true, Ordering::SeqCst);
    }

    #[must_use]
    pub fn is_stopped(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }

    /// Espera o sinal por até `timeout` (usado no encerramento e nos testes).
    pub fn wait(&self, timeout: Duration) -> bool {
        let step = Duration::from_millis(10);
        let mut waited = Duration::ZERO;
        while waited < timeout {
            if self.is_stopped() {
                return true;
            }
            std::thread::sleep(step);
            waited += step;
        }
        self.is_stopped()
    }
}

/// `true` quando o PID existe. No Linux lê `/proc`; em outros alvos assume vivo (limitação declarada).
#[must_use]
pub fn parent_alive(pid: u32) -> bool {
    #[cfg(target_os = "linux")]
    {
        std::path::Path::new(&format!("/proc/{pid}")).exists()
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = pid;
        true
    }
}

/// Vigia o processo pai e chama [`Shutdown::stop`] quando ele desaparece
/// (`ARQUITETURA-RUST §3.2`: nada de órfão ao fechar o app).
pub fn watch_parent(pid: u32, shutdown: Shutdown, logger: Arc<Logger>) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        while !shutdown.is_stopped() {
            std::thread::sleep(Duration::from_millis(PARENT_POLL_MS));
            if shutdown.is_stopped() {
                break;
            }
            if !parent_alive(pid) {
                logger.warn("lifecycle", "processo pai encerrou; o sidecar vai sair");
                shutdown.stop();
                break;
            }
        }
    })
}

/// Lê o stdin quando `--control-stdin`; só `quit` tem efeito (o dispatch é da F1.7).
pub fn watch_stdin(shutdown: Shutdown, logger: Arc<Logger>) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            if shutdown.is_stopped() {
                break;
            }
            let Ok(value) = serde_json::from_str::<serde_json::Value>(&line) else {
                continue;
            };
            if value["cmd"].as_str() == Some("quit") {
                logger.info("lifecycle", "quit recebido no stdin");
                shutdown.stop();
                break;
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(args: &[&str]) -> Args {
        match parse(args.iter().copied()).unwrap() {
            ParseOutcome::Run(a) => a,
            ParseOutcome::Help => panic!("esperava execução"),
        }
    }

    #[test]
    fn padroes_de_producao() {
        let a = Args::default();
        assert_eq!(a.port, 0, "porta efêmera por padrão");
        assert!(a.require_token);
        assert_eq!(a.max_frame_mb, DEFAULT_MAX_FRAME_MB);
        assert!(a.origins.iter().any(|o| o == "tauri://localhost"));
        assert!(!a.headless);
    }

    #[test]
    fn aceita_todas_as_flags_da_f16() {
        let a = run(&[
            "--port",
            "0",
            "--parent-pid",
            "1234",
            "--log-file",
            "/tmp/x.log",
            "--log-level",
            "debug",
            "--headless",
            "--bench",
            "--scene-file",
            "/tmp/cena.json",
            "--bench-size",
            "1280x720",
            "--max-frame-mb",
            "16",
            "--no-require-token",
            "--allow-no-origin",
            "--lock-seconds",
            "2",
        ]);
        assert_eq!(a.port, 0);
        assert_eq!(a.parent_pid, Some(1234));
        assert_eq!(a.log_file, Some(PathBuf::from("/tmp/x.log")));
        assert_eq!(a.log_level, Level::Debug);
        assert!(a.headless && a.bench, "--bench implica headless");
        assert_eq!(a.scene_file, Some(PathBuf::from("/tmp/cena.json")));
        assert_eq!((a.bench_width, a.bench_height), (1280, 720));
        assert_eq!(a.max_frame_mb, 16);
        assert!(!a.require_token);
        assert!(a.allow_no_origin);
        assert_eq!(a.lock_seconds, 2);
    }

    #[test]
    fn recusa_flags_invalidas_sem_panico() {
        assert!(parse(["--port".to_owned(), "abc".to_owned()]).is_err());
        assert!(parse(["--port".to_owned()]).is_err());
        assert!(parse(["--parent-pid".to_owned(), "0".to_owned()]).is_err());
        assert!(parse(["--max-frame-mb".to_owned(), "0".to_owned()]).is_err());
        assert!(parse(["--log-level".to_owned(), "barulhento".to_owned()]).is_err());
        assert!(parse(["--bench-size".to_owned(), "1920".to_owned()]).is_err());
        assert!(parse(["--bench-size".to_owned(), "0x1080".to_owned()]).is_err());
        assert!(parse(["--bench-size".to_owned(), "axb".to_owned()]).is_err());
        assert_eq!(parse_bench_size("1920x1080").unwrap(), (1920, 1080));
        assert_eq!(parse_bench_size("640X480").unwrap(), (640, 480));
        assert!(parse(["--atalho-futuro".to_owned()]).is_err());
        assert!(matches!(parse(["-h".to_owned()]).unwrap(), ParseOutcome::Help));
        assert!(!usage().contains("--preview-shm"), "o nome do shm vem por HESTIA_PREVIEW_SHM");
    }

    #[test]
    fn vigia_do_pai_detecta_processo_vivo_e_morto() {
        assert!(parent_alive(std::process::id()));
        let mut child = std::process::Command::new("true").spawn().unwrap();
        let pid = child.id();
        let _ = child.wait();
        #[cfg(target_os = "linux")]
        assert!(!parent_alive(pid), "PID colhido não conta como pai vivo");
    }

    #[test]
    fn shutdown_para_o_laco() {
        let s = Shutdown::new();
        assert!(!s.is_stopped());
        s.stop();
        assert!(s.is_stopped());
        assert!(s.wait(Duration::from_millis(10)));
    }
}
