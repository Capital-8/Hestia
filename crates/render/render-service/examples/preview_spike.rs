//! Spike F1.9 — A (shared memory) × C (WebSocket binário), mesma máquina, 1080p, 120 frames.
//!
//! Mede **transporte**, não render: como o raster mínimo (F1.10) ainda não existe, os frames são
//! sintéticos e determinísticos (RGBA8 1920×1080, gradiente + índice do frame). O que está em jogo é
//! a entrega — aqui a parte que a F1.9 pode medir sem GPU: publicar no slot/quadro e o consumidor
//! receber o frame mais novo.
//!
//! Regra de `DECISOES-TECNICAS-F1 §3.4`: manter shm se `p95(shm) ≤ 0,75 × p95(ws)` **e**
//! CPU do canal `≤ 0,25` core. Rode com:
//!
//! ```text
//! cargo run -p render-service --example preview_spike --release
//! ```
//!
//! `SPIKE_FRAMES`, `SPIKE_RUNS` e `SPIKE_WARMUP` encurtam a sonda durante o desenvolvimento.
//! Saída: `tests/render/out/benchmark/preview_{shm,ws}.json` (gerado, fora do git; `BENCHMARK §6`).

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use render_service::preview::header::Geometry;
use render_service::preview::shm::{ShmReader, ShmWriter};
use render_service::preview::ws;
use render_service::preview::Frame;

const FRAME_INTERVAL: Duration = Duration::from_micros(16_667);
const POLL_INTERVAL: Duration = Duration::from_micros(250);

#[derive(Debug, Clone, Copy)]
struct Config {
    frames: usize,
    runs: usize,
    warmup: usize,
}

impl Config {
    fn do_ambiente() -> Self {
        let ler = |nome: &str, padrao: usize| std::env::var(nome).ok().and_then(|v| v.parse().ok()).unwrap_or(padrao);
        Self {
            frames: ler("SPIKE_FRAMES", 120),
            runs: ler("SPIKE_RUNS", 10),
            warmup: ler("SPIKE_WARMUP", 5),
        }
    }
}

#[derive(Clone, Copy)]
struct Clock(Instant);

impl Clock {
    fn new() -> Self {
        Self(Instant::now())
    }

    fn now_ns(self) -> u64 {
        u64::try_from(self.0.elapsed().as_nanos()).unwrap_or(u64::MAX)
    }
}

/// Frame sintético determinístico: cada pixel depende de `(x, y, frame)`.
fn frame_sintetico(geometry: Geometry, frame: usize) -> Vec<u8> {
    let width = geometry.width as usize;
    let height = geometry.height as usize;
    let mut pixels = vec![0u8; geometry.tight_bytes()];
    for y in 0..height {
        for x in 0..width {
            let i = (y * width + x) * 4;
            pixels[i] = (x as u8).wrapping_add(frame as u8);
            pixels[i + 1] = (y as u8).wrapping_mul(3);
            pixels[i + 2] = ((x ^ y) as u8).wrapping_add(17);
            pixels[i + 3] = 0xff;
        }
    }
    pixels
}

#[derive(Debug, Clone)]
struct Resumo {
    frames: usize,
    p50: f64,
    p95: f64,
    p99: f64,
    mean: f64,
}

fn percentil(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let index = ((sorted.len() as f64) * p).ceil() as usize;
    sorted[index.saturating_sub(1).min(sorted.len() - 1)]
}

fn resumo(mut latencias: Vec<f64>) -> Resumo {
    latencias.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mean = latencias.iter().sum::<f64>() / latencias.len().max(1) as f64;
    Resumo {
        frames: latencias.len(),
        p50: percentil(&latencias, 0.50),
        p95: percentil(&latencias, 0.95),
        p99: percentil(&latencias, 0.99),
        mean,
    }
}

#[derive(Debug, Clone)]
struct Resultado {
    transporte: &'static str,
    p50_ms: f64,
    p95_ms: f64,
    p99_ms: f64,
    media_ms: f64,
    cpu_core: f64,
    mb_s: f64,
    /// Amostras de latência efetivamente medidas (warm-ups fora).
    frames: usize,
    /// Frames publicados na janela medida (`runs × frames`); base do throughput.
    frames_medidos: usize,
    bytes_por_frame: usize,
    /// `publish` (shm) ou `encode` (ws): custo por frame no caminho de cópia.
    publicacao_ms: f64,
    /// `read_into` (shm): cópia de saída. No ws não há cópia explícita no consumidor.
    copia_ms: f64,
}

/// CPU do processo inteiro (produtor + consumidor) em segundos de núcleo.
fn cpu_seconds() -> f64 {
    const HZ: f64 = 100.0;
    let Ok(stat) = std::fs::read_to_string("/proc/self/stat") else {
        return 0.0;
    };
    let Some((_, resto)) = stat.rsplit_once(')') else {
        return 0.0;
    };
    let campos: Vec<&str> = resto.split_whitespace().collect();
    // Depois de `comm`, `campos[0]` é o campo 3 (state); utime = 14, stime = 15.
    let utime = campos.get(11).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
    let stime = campos.get(12).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
    (utime + stime) / HZ
}

fn roda_shm(geometry: Geometry, cfg: Config) -> Result<Resultado, String> {
    let name = format!("hestia-render-preview-{}-{:032x}", std::process::id(), 0x5eed_u64);
    let writer = ShmWriter::create(&name, geometry).map_err(|e| format!("shm create: {e}"))?;
    let reader = Arc::new(ShmReader::attach(&name).map_err(|e| format!("shm attach: {e}"))?);
    let clock = Clock::new();
    let frames: Vec<Vec<u8>> = (0..cfg.frames).map(|i| frame_sintetico(geometry, i)).collect();
    let mut latencias = Vec::with_capacity(cfg.runs * cfg.frames);
    let mut publicacao = Vec::with_capacity(cfg.runs * cfg.frames);
    let mut copia = Vec::with_capacity(cfg.runs * cfg.frames);
    let mut wall = Duration::ZERO;
    // CPU só das runs medidas: somar os warm-ups ao numerador infla o core em 1,5×.
    let mut cpu_inicio = cpu_seconds();

    for run in 0..(cfg.warmup + cfg.runs) {
        if run == cfg.warmup {
            cpu_inicio = cpu_seconds();
        }
        let stop = Arc::new(AtomicBool::new(false));
        let vistas: Arc<Mutex<Vec<(f64, f64)>>> = Arc::new(Mutex::new(Vec::with_capacity(cfg.frames)));
        let base = writer.published();
        let leitor = {
            let reader = Arc::clone(&reader);
            let stop = Arc::clone(&stop);
            let vistas = Arc::clone(&vistas);
            std::thread::spawn(move || {
                let mut out = Vec::new();
                // Ignora o último frame da run anterior (senão ele entra como latência de cauda).
                let mut ultimo = base;
                while !stop.load(Ordering::Acquire) {
                    // Caminho real do app: `peek` barato; só copia quando o `frameId` mudou.
                    if let Some(header) = reader.peek() {
                        if header.frame_id > ultimo {
                            ultimo = header.frame_id;
                            let antes = Instant::now();
                            if let Some(recebido) = reader.read_into(&mut out).header {
                                let copia_ms = antes.elapsed().as_secs_f64() * 1e3;
                                let latencia = clock.now_ns().saturating_sub(recebido.timestamp_ns) as f64 / 1e6;
                                vistas.lock().unwrap().push((latencia, copia_ms));
                            }
                        }
                    }
                    std::thread::sleep(POLL_INTERVAL);
                }
            })
        };

        let inicio = Instant::now();
        for (i, pixels) in frames.iter().enumerate() {
            let frame = Frame::new(geometry, pixels).map_err(|e| format!("frame: {}", e.detail()))?;
            let antes = Instant::now();
            writer.publish(&frame, clock.now_ns()).map_err(|e| format!("publish: {e}"))?;
            if run >= cfg.warmup {
                publicacao.push(antes.elapsed().as_secs_f64() * 1e3);
            }
            let alvo = FRAME_INTERVAL * i as u32;
            if let Some(falta) = alvo.checked_sub(inicio.elapsed()) {
                std::thread::sleep(falta);
            }
        }
        std::thread::sleep(Duration::from_millis(5));
        stop.store(true, Ordering::Release);
        let _ = leitor.join();
        if run >= cfg.warmup {
            wall += inicio.elapsed();
            for (latencia, copia_ms) in vistas.lock().unwrap().iter() {
                latencias.push(*latencia);
                copia.push(*copia_ms);
            }
        }
    }

    let resumo = resumo(latencias);
    let segundos = wall.as_secs_f64().max(f64::EPSILON);
    // Throughput usa os frames **publicados na janela medida**, não o número de amostras de
    // latência: se o `peek` perder um frame de fronteira, o volume transportado continua sendo
    // `runs × frames`. Warm-ups ficam fora de `wall`, então os frames deles também ficam fora.
    let frames_medidos = cfg.runs * cfg.frames;
    Ok(Resultado {
        transporte: "shm",
        p50_ms: resumo.p50,
        p95_ms: resumo.p95,
        p99_ms: resumo.p99,
        media_ms: resumo.mean,
        cpu_core: (cpu_seconds() - cpu_inicio) / segundos,
        mb_s: throughput_mb_s(frames_medidos, cfg.runs, geometry.tight_bytes(), segundos),
        frames: resumo.frames,
        frames_medidos,
        bytes_por_frame: geometry.tight_bytes(),
        publicacao_ms: media(&mut publicacao),
        copia_ms: media(&mut copia),
    })
}

fn media(valores: &mut [f64]) -> f64 {
    if valores.is_empty() {
        return 0.0;
    }
    valores.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    valores[valores.len() / 2]
}

/// Throughput **sustentado** do pacer. Em cada run o 1º frame sai em `t=0` e o último em
/// `(frames−1) × 16,667 ms`; dividir `frames` pelo wall desses `frames−1` intervalos daria ~0,8 %
/// acima do teto físico de 497,7 MB/s (efeito de borda, não velocidade). A taxa correta da janela
/// medida é `(frames − runs) × bytes / wall`; com 10 runs, 1190 intervalos de 1200 frames.
fn throughput_mb_s(frames_medidos: usize, runs: usize, bytes_por_frame: usize, segundos: f64) -> f64 {
    let intervalos = frames_medidos.saturating_sub(runs).max(1);
    (intervalos * bytes_por_frame) as f64 / segundos / 1e6
}

fn roda_ws(geometry: Geometry, cfg: Config) -> Result<Resultado, String> {
    use tungstenite::Message;

    let frames: Vec<Vec<u8>> = (0..cfg.frames).map(|i| frame_sintetico(geometry, i)).collect();
    let clock = Clock::new();
    let mut latencias = Vec::with_capacity(cfg.runs * cfg.frames);
    let mut encode = Vec::with_capacity(cfg.runs * cfg.frames);
    let mut wall = Duration::ZERO;
    let mut cpu_inicio = cpu_seconds();

    for run in 0..(cfg.warmup + cfg.runs) {
        if run == cfg.warmup {
            cpu_inicio = cpu_seconds();
        }
        let listener = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| format!("bind: {e}"))?;
        let porta = listener.local_addr().map_err(|e| format!("addr: {e}"))?.port();
        let tempos: Vec<AtomicU64> = (0..=cfg.frames).map(|_| AtomicU64::new(0)).collect();

        let (decorrido, encs) = std::thread::scope(|escopo| -> Result<(Duration, Vec<f64>), String> {
            let servidor = escopo.spawn(|| -> Result<Vec<f64>, String> {
                let (stream, _) = listener.accept().map_err(|e| format!("accept: {e}"))?;
                let _ = stream.set_nodelay(true);
                let mut socket = tungstenite::accept(stream).map_err(|e| format!("handshake: {e}"))?;
                let inicio = Instant::now();
                let mut encs = Vec::new();
                for (i, pixels) in frames.iter().enumerate() {
                    let antes = Instant::now();
                    let bytes = ws::encode(u32::try_from(i + 1).unwrap_or(u32::MAX), geometry, pixels).map_err(|e| format!("encode: {e}"))?;
                    if run >= cfg.warmup {
                        encs.push(antes.elapsed().as_secs_f64() * 1e3);
                    }
                    // Marca de produção **antes** do `send`: a espera no buffer do socket é custo do
                    // WS e entra na latência de entrega (`ARQUITETURA-RUST §6.4`).
                    tempos[i + 1].store(clock.now_ns(), Ordering::Release);
                    socket.send(Message::Binary(bytes)).map_err(|e| format!("send: {e}"))?;
                    let alvo = FRAME_INTERVAL * i as u32;
                    if let Some(falta) = alvo.checked_sub(inicio.elapsed()) {
                        std::thread::sleep(falta);
                    }
                }
                let _ = socket.close(None);
                Ok(encs)
            });

            let (mut socket, _) = tungstenite::connect(format!("ws://127.0.0.1:{porta}")).map_err(|e| format!("connect: {e}"))?;
            if let tungstenite::stream::MaybeTlsStream::Plain(stream) = socket.get_mut() {
                let _ = stream.set_nodelay(true);
            }
            let inicio = Instant::now();
            let mut recebidos = 0usize;
            while recebidos < cfg.frames {
                match socket.read().map_err(|e| format!("read: {e}"))? {
                    Message::Binary(bytes) => {
                        if bytes.len() < 32 {
                            return Err("quadro curto".to_owned());
                        }
                        let agora = clock.now_ns();
                        let id = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
                        if let Some(enviado) = tempos.get(id).map(|t| t.load(Ordering::Acquire)) {
                            if enviado > 0 && run >= cfg.warmup {
                                latencias.push((agora.saturating_sub(enviado)) as f64 / 1e6);
                            }
                        }
                        recebidos += 1;
                    }
                    Message::Close(_) => break,
                    _ => {}
                }
            }
            let encs = servidor.join().map_err(|_| "thread do servidor falhou".to_owned())??;
            Ok((inicio.elapsed(), encs))
        })?;

        if run >= cfg.warmup {
            wall += decorrido;
            encode.extend(encs);
        }
    }

    let resumo = resumo(latencias);
    let segundos = wall.as_secs_f64().max(f64::EPSILON);
    let frames_medidos = cfg.runs * cfg.frames;
    Ok(Resultado {
        transporte: "ws",
        p50_ms: resumo.p50,
        p95_ms: resumo.p95,
        p99_ms: resumo.p99,
        media_ms: resumo.mean,
        cpu_core: (cpu_seconds() - cpu_inicio) / segundos,
        mb_s: throughput_mb_s(frames_medidos, cfg.runs, geometry.tight_bytes(), segundos),
        frames: resumo.frames,
        frames_medidos,
        bytes_por_frame: geometry.tight_bytes(),
        publicacao_ms: media(&mut encode),
        copia_ms: 0.0,
    })
}

/// Custo das **duas cópias obrigatórias** de pixel por frame (escrita no canal + leitura para o
/// canvas), que A e C pagam igual. Projetado a 60 fps para comparar com o orçamento de 1 core de
/// `BENCHMARK §5.1` e com o teto de 0,25 core do canal.
fn medir_copias(geometry: Geometry, cfg: Config) -> f64 {
    let total = cfg.frames * (cfg.warmup + cfg.runs);
    let mut src = vec![7u8; geometry.tight_bytes()];
    let mut dst = vec![0u8; geometry.tight_bytes()];
    let mut dst2 = vec![0u8; geometry.tight_bytes()];
    let cpu_inicio = cpu_seconds();
    for _ in 0..total {
        dst.copy_from_slice(&src);
        dst2.copy_from_slice(&dst);
        src[0] = src[0].wrapping_add(1);
    }
    let cpu = cpu_seconds() - cpu_inicio;
    // Laço sem pausa (≈1 core): interessa o custo **por frame** projetado a 60 fps.
    cpu / total as f64 * 60.0
}

/// `gitRev` sem depender de `git` no `PATH`: usa o comando quando existe e, senão, lê o próprio
/// `.git` (HEAD → ref → hash / `packed-refs`). O ambiente desta máquina não tem `git`.
fn git_rev(raiz: &std::path::Path) -> serde_json::Value {
    if let Ok(saida) = std::process::Command::new("git").arg("rev-parse").arg("--short").arg("HEAD").output() {
        let short = String::from_utf8_lossy(&saida.stdout).trim().to_owned();
        if saida.status.success() && !short.is_empty() {
            return serde_json::json!({ "short": short, "source": "git" });
        }
    }
    let git = raiz.join(".git");
    let head = std::fs::read_to_string(git.join("HEAD")).unwrap_or_default().trim().to_owned();
    let (branch, commit) = if let Some(reference) = head.strip_prefix("ref: ") {
        let commit = std::fs::read_to_string(git.join(reference))
            .ok()
            .map(|valor| valor.trim().to_owned())
            .or_else(|| {
                std::fs::read_to_string(git.join("packed-refs")).ok().and_then(|texto| {
                    texto.lines().find_map(|linha| {
                        let mut campos = linha.split_whitespace();
                        let commit = campos.next()?;
                        let referencia = campos.next()?;
                        (referencia == reference).then(|| commit.to_owned())
                    })
                })
            })
            .unwrap_or_default();
        (reference.to_owned(), commit)
    } else {
        (String::new(), head)
    };
    let short = commit.chars().take(12).collect::<String>();
    let branch = branch.strip_prefix("refs/heads/").map_or(branch.as_str(), |curta| curta).to_owned();
    serde_json::json!({ "branch": branch, "commit": commit, "short": short, "source": "dot-git" })
}

fn ambiente(raiz: &std::path::Path, resultado: &Resultado, cfg: Config) -> serde_json::Value {
    let cpu = std::fs::read_to_string("/proc/cpuinfo")
        .ok()
        .and_then(|texto| {
            texto
                .lines()
                .find(|linha| linha.starts_with("model name"))
                .and_then(|linha| linha.split(':').nth(1))
                .map(|valor| valor.trim().to_owned())
        })
        .unwrap_or_default();
    let os = std::fs::read_to_string("/etc/os-release")
        .ok()
        .and_then(|texto| {
            texto
                .lines()
                .find_map(|linha| linha.strip_prefix("PRETTY_NAME=").map(|v| v.trim_matches('"').to_owned()))
        })
        .unwrap_or_else(|| std::env::consts::OS.to_owned());
    let rustc = std::process::Command::new("rustc")
        .arg("--version")
        .output()
        .ok()
        .map(|saida| String::from_utf8_lossy(&saida.stdout).trim().to_owned())
        .unwrap_or_default();
    serde_json::json!({
        "gpu": "n/a (frames sintéticos; o raster entra na F1.10)",
        "driver": "n/a",
        "os": os,
        "kernel": std::process::Command::new("uname").arg("-r").output().ok()
            .map(|s| String::from_utf8_lossy(&s.stdout).trim().to_owned()).unwrap_or_default(),
        "cpu": cpu,
        "rustc": rustc,
        "gitRev": git_rev(raiz),
        "preset": "sintético-1080p",
        "resolution": "1920x1080",
        "runs": cfg.runs,
        "warmup": cfg.warmup,
        "medianFps": 60.0,
        "p95FrameMs": resultado.p95_ms,
        "vramPeakMb": 0.0,
        "slots": render_service::preview::header::SLOTS,
        "stride": Geometry::preview_1080p().stride(),
        "previewScale": 1.0,
        "notes": "Spike F1.9: mede transporte (produzir → receber/copiar), não render. Frames RGBA8 sintéticos determinísticos; produtor e consumidor no mesmo processo e mesma máquina. `medianFps` é o pacing de 60 fps (frame sintético); `vramPeakMb` é n/a (0) porque não há GPU/raster nesta sonda."
    })
}

fn registra(diretorio: &std::path::Path, raiz: &std::path::Path, resultado: &Resultado, copias: f64, cfg: Config) -> Result<(), String> {
    // Caminho de cópia medido **na própria run** (shm: publish + read_into; ws: encode, que é a
    // única cópia instrumentada — a recepção do tungstenite já copia para o `Vec`).
    let pixel_path_core = (resultado.publicacao_ms + resultado.copia_ms) / 1_000.0 * 60.0;
    let mecanismo_core = (resultado.cpu_core - pixel_path_core).max(0.0);
    let valor = serde_json::json!({
        "transport": resultado.transporte,
        "resolution": "1920x1080",
        "frames": resultado.frames_medidos,
        "framesMeasured": resultado.frames_medidos,
        "latencySamples": resultado.frames,
        "bytesPerFrame": resultado.bytes_por_frame,
        "warmupRuns": cfg.warmup,
        "runs": cfg.runs,
        "framesPerRun": cfg.frames,
        "pacingFps": 60,
        "latencyMs": {
            "p50": resultado.p50_ms,
            "p95": resultado.p95_ms,
            "p99": resultado.p99_ms,
            "mean": resultado.media_ms,
        },
        "cpuCore": resultado.cpu_core,
        "cpuCopiesBaselineCore": copias,
        "cpuPixelPathCore": pixel_path_core,
        "cpuMechanismCore": mecanismo_core,
        "cpuTransportUpperBoundCore": (resultado.cpu_core - copias).max(0.0),
        "cpuDecomposition": "cpuCore = total (produtor+consumidor) só das runs medidas, incluindo as cópias obrigatórias. cpuPixelPathCore = custo por frame do caminho de cópia medido na run (shm: writeMs+copyOutMs; ws: encode). cpuMechanismCore = cpuCore − caminho de cópia ⇒ overhead próprio do mecanismo (seqlock/socket). cpuCopiesBaselineCore = 2 cópias de 8,29 MB num laço quente (piso), e cpuTransportUpperBoundCore = cpuCore − piso é o limite superior conservador do overhead. O critério §3.4 ≤0,25 core é avaliado em cpuMechanismCore; o limite superior também é reportado.",
        "writeMs": resultado.publicacao_ms,
        "copyOutMs": resultado.copia_ms,
        "throughputMBs": resultado.mb_s,
        "environment": ambiente(raiz, resultado, cfg),
    });
    std::fs::create_dir_all(diretorio).map_err(|e| format!("mkdir: {e}"))?;
    let caminho = diretorio.join(format!("preview_{}.json", resultado.transporte));
    std::fs::write(&caminho, serde_json::to_string_pretty(&valor).map_err(|e| e.to_string())?).map_err(|e| format!("write {caminho:?}: {e}"))?;
    println!("gravado {}", caminho.display());
    Ok(())
}

fn main() {
    let cfg = Config::do_ambiente();
    let geometry = Geometry::preview_1080p();
    let raiz = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let saida = std::env::var_os("SPIKE_OUT")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| raiz.join("tests/render/out/benchmark"));
    println!(
        "F1.9 spike: {} frames/run, {} warm-ups, {} runs, 1920x1080 RGBA8 sintético",
        cfg.frames, cfg.warmup, cfg.runs
    );

    let copias = medir_copias(geometry, cfg);
    let shm = roda_shm(geometry, cfg).expect("shm");
    let ws = roda_ws(geometry, cfg).expect("ws");
    println!("custo das 2 cópias de pixel por frame a 60 fps: {copias:.3} core");

    for resultado in [&shm, &ws] {
        println!(
            "{:<3} p50 {:.3} ms  p95 {:.3} ms  p99 {:.3} ms  média {:.3} ms  CPU {:.3} core  {:.0} MB/s  (write {:.3} ms, copy-out {:.3} ms)",
            resultado.transporte,
            resultado.p50_ms,
            resultado.p95_ms,
            resultado.p99_ms,
            resultado.media_ms,
            resultado.cpu_core,
            resultado.mb_s,
            resultado.publicacao_ms,
            resultado.copia_ms
        );
    }
    let razao = shm.p95_ms / ws.p95_ms.max(f64::MIN_POSITIVE);
    let copia_shm = (shm.publicacao_ms + shm.copia_ms) / 1_000.0 * 60.0;
    let mecanismo_shm = (shm.cpu_core - copia_shm).max(0.0);
    let teto_shm = (shm.cpu_core - copias).max(0.0);
    let teto_mb = geometry.tight_bytes() as f64 * 60.0 / 1e6;
    let decide_shm = razao <= 0.75 && mecanismo_shm <= 0.25;
    println!(
        "razão p95 shm/ws = {razao:.3} (limite 0,750)\nteto físico a 60 fps = {teto_mb:.1} MB/s (shm {:.1}, ws {:.1})\nCPU total shm = {:.3} core; cópias reais (write+copy-out) = {copia_shm:.3}; mecanismo = {mecanismo_shm:.3} core (limite 0,250); limite superior conservador = {teto_shm:.3}\nCPU total ws = {:.3} core\n⇒ {}",
        shm.mb_s,
        ws.mb_s,
        shm.cpu_core,
        ws.cpu_core,
        if decide_shm { "MANTER SHM" } else { "REVERTER PARA WS" }
    );

    registra(&saida, &raiz, &shm, copias, cfg).expect("shm json");
    registra(&saida, &raiz, &ws, copias, cfg).expect("ws json");
}
