//! Banco de prova da prévia (ficha W38): o caminho do app, do projeto real ao quadro.
//!
//! Sobe o sidecar de verdade, faz `hello`/`welcome`, envia a cena/settings/câmera exportados pelo
//! `exportarCenaProjeto.ts` e mede o que o dono sente: abertura, andar com teclado, orbitar, arrastar
//! a hora do dia e marcadores de latência (pose para o zênite). Todas as contas puras vivem em
//! `render_service::banco_previa_medidas`; aqui só há E/S, relógio e o roteiro.
//!
//! **Uso (só o coordenador roda — precisa de GPU):**
//! `cargo run --release -p render-service --example banco_previa -- <pasta exportada> [--sidecar <binário>] [--saida <json>]`
//!
//! **Ciclo abrir/fechar (W46):** `... -- <pasta exportada> [--ciclo <N>]` mede N aberturas: uma
//! conexão nova por processo, uma reconexão no MESMO processo com `hello.resume` (sem reenviar a
//! cena) e o `bye` de fechar. Falha (código ≠ 0) se algum ciclo não receber quadro em 10 s.
//!
//! `<pasta exportada>` é a saída de `HESTIA_EXPORTAR_SAIDA` do vitest (cena/settings/camera/resumo).
//! O binário padrão é `$CARGO_TARGET_DIR/release/hestia-renderer` (ou `target/release/...`).
//! `HESTIA_PREVIEW_ADAPTIVE=0|1` é herdado pelo sidecar: A/B da resolução adaptativa sem recompilar.
//! Código de saída **0** mesmo quando as metas não são atingidas (é medição); erro de E/S/sidecar = 1.

use std::f64::consts::TAU;
use std::io::{BufRead, BufReader};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use render_service::banco_previa_medidas::{
    estabilizacao_ms, geometria_do_payload, latencias_ms, luminancia_ceu, luminancia_media, mediana, resumo_fase, tendencia, tremor_ceu, PosadaZenite,
    QuadroMedido,
};
use serde_json::{json, Value};
use tungstenite::client::IntoClientRequest;
use tungstenite::http::HeaderValue;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Error as WsError, Message as WsMessage, WebSocket};

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

/// Câmera enviada a 60 Hz, como o app.
// fonte: ficha W38 (2026-11-26) — `camera.update` a 60 Hz durante todo o roteiro.
const HZ_CAMERA: f64 = 60.0;
/// Settings arrastados a 30 Hz (a cadência do controle do protocolo).
// fonte: ficha W38 (2026-11-26) — arrasto da hora do dia a 30 Hz.
const HZ_SETTINGS: f64 = 30.0;
/// Meta de fps recebido no painel.
// fonte: ficha W38 (2026-11-26) — metas impressas lado a lado.
const META_FPS: f64 = 60.0;
/// Meta de maior intervalo entre quadros.
// fonte: ficha W38 (2026-11-26) — metas impressas lado a lado.
const META_INTERVALO_MS: f64 = 50.0;
/// Meta de latência mediana dos marcadores.
// fonte: ficha W38 (2026-11-26) — metas impressas lado a lado.
const META_LATENCIA_MS: f64 = 50.0;
/// Duração do andar com teclado.
// fonte: ficha W38 (2026-11-26) — roteiro: andar 8 s a 1,4 m/s com 4 viradas de 90°.
const ANDAR_MS: f64 = 8_000.0;
/// Duração da órbita em volta do centro da cena.
// fonte: ficha W38 (2026-11-26) — roteiro: orbitar 5 s.
const ORBITAR_MS: f64 = 5_000.0;
/// Duração do arrasto da hora do dia.
// fonte: ficha W38 (2026-11-26) — roteiro: 10h→16h em 5 s.
const HORA_MS: f64 = 5_000.0;
/// Quatro viradas de 90° dentro dos 8 s (uma a cada 1,6 s).
// fonte: ficha W38 (2026-11-26) — andar 8 s com quatro viradas de 90°.
const VIRADA_MS: f64 = 1_600.0;
/// Velocidade do andar (m/s).
// fonte: ficha W38 (2026-11-26) — roteiro: 1,4 m/s.
const VELOCIDADE_MS: f64 = 1.4;
/// Intervalo entre marcadores de latência.
// fonte: ficha W38 (2026-11-26) — roteiro: marcador a cada 1,5 s.
const MARCADOR_INTERVALO_MS: f64 = 1_500.0;
/// Quanto tempo a pose do zênite fica ativa.
// fonte: ficha W38 (2026-11-26) — roteiro: 400 ms por marcador.
const MARCADOR_DURACAO_MS: f64 = 400.0;
/// Salto de luminância do céu que confirma o primeiro quadro com a pose do marcador.
// fonte: ficha W38 (2026-11-26) — "luminância salta"; 5/255 separa céu de parede/piso.
const SALTO_CEU: f32 = 5.0 / 255.0;
/// Estabilização: diferença entre quadros consecutivos abaixo de 1/255…
// fonte: ficha W38 (2026-11-26) — abertura estável.
const ESTABILIZACAO_LIMIAR: f32 = 1.0 / 255.0;
/// …por 10 quadros seguidos.
// fonte: ficha W38 (2026-11-26) — abertura estável.
const ESTABILIZACAO_QUADROS: usize = 10;
/// Teto da abertura antes de desistir da estabilização.
// fonte: ficha W38 (2026-11-26) — medição da abertura.
const ABERTURA_TIMEOUT_MS: f64 = 20_000.0;
/// Hora inicial do arrasto.
// fonte: ficha W38 (2026-11-26) — 10h→16h.
const HORA_INICIAL: f64 = 10.0;
/// Hora final do arrasto.
// fonte: ficha W38 (2026-11-26) — 10h→16h.
const HORA_FINAL: f64 = 16.0;
/// Teto do modo `--ciclo`: sem primeiro quadro neste prazo o ciclo falha.
// fonte: ficha W46 (2026-11-26) — nenhum ciclo pode passar de 10 s até o primeiro quadro.
const CICLO_TIMEOUT_MS: u64 = 10_000;
/// Mesmo `sessionId` entre as conexões do modo `--ciclo`; é o que habilita o `hello.resume`.
// fonte: ficha W46 (2026-11-26) — reconectar ao mesmo processo quando o protocolo permite resume.
const CICLO_SESSION_ID: &str = "s_banco_ciclo";

/// Vetor simples: o roteiro só precisa de soma, escala e normalização.
#[derive(Debug, Clone, Copy, PartialEq)]
struct V3 {
    x: f64,
    y: f64,
    z: f64,
}

impl V3 {
    const Z: Self = Self { x: 0.0, y: 0.0, z: 1.0 };

    fn new(x: f64, y: f64, z: f64) -> Self {
        Self { x, y, z }
    }

    fn add(self, other: Self) -> Self {
        Self::new(self.x + other.x, self.y + other.y, self.z + other.z)
    }

    fn scale(self, factor: f64) -> Self {
        Self::new(self.x * factor, self.y * factor, self.z * factor)
    }

    fn horizontal(self) -> Self {
        Self::new(self.x, self.y, 0.0)
    }

    fn length(self) -> f64 {
        (self.x * self.x + self.y * self.y + self.z * self.z).sqrt()
    }

    fn normalized(self) -> Self {
        let length = self.length();
        if length > f64::EPSILON {
            self.scale(1.0 / length)
        } else {
            Self::new(-0.62, -0.78, 0.5).normalized()
        }
    }

    fn to_json(self) -> Value {
        json!({ "x": self.x, "y": self.y, "z": self.z })
    }

    fn from_json(value: &Value) -> Result<Self, String> {
        let number = |campo: &str| value[campo].as_f64().ok_or_else(|| format!("vetor sem {campo}: {value}"));
        Ok(Self::new(number("x")?, number("y")?, number("z")?))
    }
}

struct Args {
    pasta: PathBuf,
    sidecar: Option<PathBuf>,
    saida: Option<PathBuf>,
    ciclo: Option<u32>,
}

fn ler_args() -> Result<Args, String> {
    let mut pasta = None;
    let mut sidecar = None;
    let mut saida = None;
    let mut ciclo = None;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--sidecar" => sidecar = Some(PathBuf::from(args.next().ok_or("--sidecar sem valor")?)),
            "--saida" => saida = Some(PathBuf::from(args.next().ok_or("--saida sem valor")?)),
            "--ciclo" => {
                let valor = args.next().ok_or("--ciclo sem valor")?;
                ciclo = Some(valor.parse::<u32>().map_err(|_| format!("--ciclo inválido: {valor}"))?);
            }
            "-h" | "--help" => {
                println!("uso: banco_previa <pasta exportada> [--sidecar <binário>] [--saida <json>] [--ciclo <N>]");
                std::process::exit(0);
            }
            outro if outro.starts_with("--") => return Err(format!("opção desconhecida: {outro}")),
            outro if pasta.is_none() => pasta = Some(PathBuf::from(outro)),
            outro => return Err(format!("argumento extra: {outro}")),
        }
    }
    Ok(Args {
        pasta: pasta.ok_or("falta a pasta exportada")?,
        sidecar,
        saida,
        ciclo,
    })
}

fn binario_padrao() -> PathBuf {
    let raiz = std::env::var_os("CARGO_TARGET_DIR").map_or_else(|| PathBuf::from("target"), PathBuf::from);
    raiz.join("release/hestia-renderer")
}

fn ler_json(pasta: &Path, nome: &str) -> Result<Value, String> {
    let caminho = pasta.join(nome);
    let texto = std::fs::read_to_string(&caminho).map_err(|error| format!("{}: {error}", caminho.display()))?;
    serde_json::from_str(&texto).map_err(|error| format!("{}: {error}", caminho.display()))
}

struct Sidecar {
    child: Child,
    stdout: Arc<Mutex<Vec<String>>>,
    dir: PathBuf,
    port: Option<u16>,
}

impl Sidecar {
    fn start(binario: &Path) -> Result<Self, String> {
        if !binario.is_file() {
            return Err(format!("binário do sidecar não existe: {}", binario.display()));
        }
        let dir = std::env::temp_dir().join(format!("hestia-banco-previa-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).map_err(|error| format!("pasta do log: {error}"))?;
        let log_path = dir.join("sidecar.log");
        let mut child = Command::new(binario)
            .arg("--port")
            .arg("0")
            .arg("--no-require-token")
            .arg("--log-file")
            .arg(&log_path)
            .arg("--log-level")
            .arg("info")
            .env("HESTIA_PREVIEW", "ws")
            .env_remove("HESTIA_PREVIEW_SHM")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("spawn do sidecar: {error}"))?;
        let stdout = Arc::new(Mutex::new(Vec::new()));
        let out = Arc::clone(&stdout);
        let mut out_pipe = child.stdout.take().ok_or("sidecar sem stdout")?;
        std::thread::spawn(move || {
            for line in BufReader::new(&mut out_pipe).lines().map_while(Result::ok) {
                out.lock().unwrap().push(line);
            }
        });
        Ok(Self {
            child,
            stdout,
            dir,
            port: None,
        })
    }

    fn port(&mut self) -> Result<u16, String> {
        if let Some(port) = self.port {
            return Ok(port);
        }
        let deadline = Instant::now() + Duration::from_secs(20);
        loop {
            if let Some(port) = self.stdout.lock().unwrap().iter().find_map(|line| {
                let value: Value = serde_json::from_str(line).ok()?;
                (value["t"] == "ready").then(|| u16::try_from(value["port"].as_u64()?).ok()).flatten()
            }) {
                self.port = Some(port);
                return Ok(port);
            }
            if let Some(status) = self.child.try_wait().map_err(|error| error.to_string())? {
                return Err(format!("sidecar saiu antes do ready: {status}"));
            }
            if Instant::now() >= deadline {
                return Err("sidecar sem ready em 20 s".to_owned());
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn connect(&mut self) -> Result<Ws, String> {
        let port = self.port()?;
        let mut request = format!("ws://127.0.0.1:{port}/").into_client_request().map_err(|error| error.to_string())?;
        request.headers_mut().insert("Origin", HeaderValue::from_static("tauri://localhost"));
        let (mut ws, _) = tungstenite::connect(request).map_err(|error| format!("handshake: {error}"))?;
        definir_timeout(&mut ws, 20_000)?;
        Ok(ws)
    }
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        if self.child.try_wait().ok().flatten().is_none() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
        // `HESTIA_BANCO_LOG=<arquivo>`: guarda o log do sidecar para diagnóstico antes de limpar.
        if let Ok(destino) = std::env::var("HESTIA_BANCO_LOG") {
            let _ = std::fs::copy(self.dir.join("sidecar.log"), destino);
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn send(ws: &mut Ws, value: &Value) -> Result<(), String> {
    ws.send(WsMessage::text(value.to_string()))
        .map_err(|error| format!("envio ao sidecar: {error}"))
}

fn definir_timeout(ws: &mut Ws, timeout_ms: u64) -> Result<(), String> {
    if let MaybeTlsStream::Plain(stream) = ws.get_ref() {
        stream
            .set_read_timeout(Some(Duration::from_millis(timeout_ms)))
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// Como o app (`transport.ts`): responde `ping` com `pong` e confirma toda mensagem numerada do
/// sidecar (`hello`, `job.*`, `resync`, `error`); sem isso o `ack_timeout` derruba a sessão em 5 s.
fn responder_ao_sidecar(ws: &mut Ws, value: &Value) -> Result<(), String> {
    if value["t"] == "ping" {
        send(ws, &json!({ "t": "pong", "n": value["n"] }))?;
    }
    if let Some(seq) = value["seq"].as_u64() {
        if value["t"] != "ack" && value["t"] != "pong" {
            send(ws, &json!({ "t": "ack", "ack": seq }))?;
        }
    }
    Ok(())
}

fn esperar_ack(ws: &mut Ws, seq: u32) -> Result<(), String> {
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        match ws.read() {
            Ok(WsMessage::Text(texto)) => {
                let value: Value = serde_json::from_str(&texto).map_err(|error| format!("JSON no fio: {error}"))?;
                responder_ao_sidecar(ws, &value)?;
                if value["ack"].as_u64() == Some(u64::from(seq)) {
                    return Ok(());
                }
                if value["t"] == "error" {
                    return Err(format!("sidecar recusou seq {seq}: {value}"));
                }
            }
            Ok(WsMessage::Binary(_) | WsMessage::Ping(_) | WsMessage::Pong(_) | WsMessage::Frame(_)) => {}
            Ok(WsMessage::Close(frame)) => return Err(format!("sidecar fechou: {frame:?}")),
            Err(WsError::Io(error)) if matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {
                std::thread::sleep(Duration::from_millis(1));
            }
            Err(error) => return Err(format!("erro no fio: {error}")),
        }
        if Instant::now() >= deadline {
            return Err(format!("ack {seq} não chegou em 20 s"));
        }
    }
}

/// Quadro recebido, com o instante no relógio da execução (ms) e as luminâncias (0…1).
struct Quadro {
    t_ms: f64,
    lum: f32,
    ceu: f32,
    /// Diferença média por canal (0…255) entre este quadro e o anterior na faixa do céu (40 % de
    /// cima) — mede se as nuvens andam no time-lapse (W42). `NaN` quando o anterior tem outro tamanho.
    mov: f32,
}

struct Sessao {
    ws: Ws,
    seq: u32,
    camera_rev: u32,
    settings_rev: u32,
    inicio: Instant,
    quadros: Vec<Quadro>,
    posadas: Vec<PosadaZenite>,
    settings: Value,
    ultima_ceu: f32,
    /// Pixels do quadro anterior (para o movimento do céu) e pasta para salvar quadros (`HESTIA_BANCO_QUADROS`).
    anterior: Vec<u8>,
    salvar: Option<std::path::PathBuf>,
    n_quadro: u32,
    proximo_camera_ms: f64,
    proximo_settings_ms: f64,
    proximo_marcador_ms: f64,
    marcador_ate_ms: f64,
}

impl Sessao {
    fn agora_ms(&self) -> f64 {
        self.inicio.elapsed().as_secs_f64() * 1_000.0
    }

    fn enviar_camera(&mut self, camera: &Value) -> Result<(), String> {
        self.seq += 1;
        self.camera_rev += 1;
        send(
            &mut self.ws,
            &json!({
                "t": "camera.update",
                "seq": self.seq,
                "cameraRev": self.camera_rev,
                "origin": "hestia",
                "camera": camera,
            }),
        )
    }

    fn enviar_settings(&mut self, settings: &Value) -> Result<(), String> {
        self.seq += 1;
        self.settings_rev += 1;
        send(
            &mut self.ws,
            &json!({
                "t": "render.settings.set",
                "seq": self.seq,
                "settingsRev": self.settings_rev,
                "settings": settings,
            }),
        )
    }

    /// Lê o que chegou até `timeout_ms` e registra os quadros `HSR1 kind=2`.
    fn bombear(&mut self, timeout_ms: u64) -> Result<(), String> {
        let deadline = Instant::now() + Duration::from_millis(timeout_ms);
        while Instant::now() < deadline {
            match self.ws.read() {
                Ok(WsMessage::Binary(bytes)) => self.registrar_quadro(&bytes),
                Ok(WsMessage::Text(texto)) => {
                    if let Ok(value) = serde_json::from_str::<Value>(&texto) {
                        responder_ao_sidecar(&mut self.ws, &value)?;
                    }
                }
                Ok(WsMessage::Ping(_) | WsMessage::Pong(_) | WsMessage::Frame(_)) => {}
                Ok(WsMessage::Close(frame)) => return Err(format!("sidecar fechou durante a medição: {frame:?}")),
                Err(WsError::Io(error)) if matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {
                    return Ok(());
                }
                Err(error) => return Err(format!("erro no fio durante a medição: {error}")),
            }
        }
        Ok(())
    }

    fn registrar_quadro(&mut self, bytes: &[u8]) {
        if bytes.len() < 32 || &bytes[0..4] != b"HSR1" || bytes[5] != 2 {
            return;
        }
        let payload_len = u32::from_le_bytes([bytes[24], bytes[25], bytes[26], bytes[27]]) as usize;
        let Some(pixels) = bytes.get(32..32 + payload_len) else {
            return;
        };
        let Some((width, height)) = geometria_do_payload(pixels.len()) else {
            return;
        };
        let t_ms = self.agora_ms();
        let ceu = luminancia_ceu(pixels, width, height);
        self.ultima_ceu = ceu;
        let mov = if self.anterior.len() == pixels.len() {
            let faixa = (width as usize) * 4 * ((height as usize) * 2 / 5);
            let soma: u64 = pixels[..faixa]
                .iter()
                .zip(&self.anterior[..faixa])
                .enumerate()
                .filter(|(i, _)| i % 4 != 3)
                .map(|(_, (a, b))| u64::from(a.abs_diff(*b)))
                .sum();
            soma as f32 / (faixa as f32 * 0.75)
        } else {
            f32::NAN
        };
        self.anterior.clear();
        self.anterior.extend_from_slice(pixels);
        self.n_quadro += 1;
        if let Some(dir) = &self.salvar {
            // Miniatura ¼ (média 4×4) a cada 2 quadros: barato o bastante para não atrasar a leitura.
            if self.n_quadro.is_multiple_of(2) && width >= 4 && height >= 4 {
                let (w, h) = (width / 4, height / 4);
                let mut mini = vec![0u8; (w * h * 4) as usize];
                for y in 0..h as usize {
                    for x in 0..w as usize {
                        for c in 0..4 {
                            let mut soma = 0u32;
                            for dy in 0..4 {
                                for dx in 0..4 {
                                    soma += u32::from(pixels[((y * 4 + dy) * width as usize + x * 4 + dx) * 4 + c]);
                                }
                            }
                            mini[(y * w as usize + x) * 4 + c] = (soma / 16) as u8;
                        }
                    }
                }
                let _ = std::fs::create_dir_all(dir);
                let caminho = dir.join(format!("q{:07.0}.png", t_ms));
                let _ = render_post::write_png_atomic_srgb_overwriting(&caminho, w, h, &mini);
            }
        }
        self.quadros.push(Quadro {
            t_ms,
            lum: luminancia_media(pixels),
            ceu,
            mov,
        });
    }

    fn medidos(&self) -> Vec<QuadroMedido> {
        self.quadros.iter().map(|q| QuadroMedido { t_ms: q.t_ms, lum: q.lum }).collect()
    }

    /// Série de luminância do céu (a mesma que os marcadores comparam).
    fn medidos_ceu(&self) -> Vec<QuadroMedido> {
        self.quadros.iter().map(|q| QuadroMedido { t_ms: q.t_ms, lum: q.ceu }).collect()
    }
}

/// Pose que aponta para o zênite (up trocado para não degenerar o olhar).
fn para_o_zenite(camera: &Value) -> Value {
    let mut zenith = camera.clone();
    let posicao = camera["position"].clone();
    let x = posicao["x"].as_f64().unwrap_or_default();
    let y = posicao["y"].as_f64().unwrap_or_default();
    let z = posicao["z"].as_f64().unwrap_or_default();
    zenith["target"] = V3::new(x, y, z + 1.0).to_json();
    zenith["up"] = V3::new(0.0, 1.0, 0.0).to_json();
    zenith
}

fn camera_com(posicao: V3, alvo: V3, base: &Value) -> Value {
    let mut camera = base.clone();
    camera["position"] = posicao.to_json();
    camera["target"] = alvo.to_json();
    camera["up"] = V3::Z.to_json();
    camera
}

/// Roda uma fase com `camera.update` a 60 Hz e, opcionalmente, settings a 30 Hz e marcadores.
fn rodar_fase(
    sessao: &mut Sessao,
    duracao_ms: f64,
    marcadores: bool,
    pose: &mut dyn FnMut(f64) -> Value,
    mut settings: Option<&mut dyn FnMut(f64) -> Value>,
) -> Result<(f64, f64), String> {
    let t0 = sessao.agora_ms();
    if marcadores {
        sessao.proximo_marcador_ms = t0;
        sessao.marcador_ate_ms = 0.0;
    }
    loop {
        let agora = sessao.agora_ms();
        if agora - t0 >= duracao_ms {
            break;
        }
        if agora >= sessao.proximo_camera_ms {
            let mut camera = pose(agora - t0);
            if marcadores {
                if agora >= sessao.proximo_marcador_ms {
                    sessao.marcador_ate_ms = agora + MARCADOR_DURACAO_MS;
                    sessao.proximo_marcador_ms = agora + MARCADOR_INTERVALO_MS;
                    sessao.posadas.push(PosadaZenite {
                        t_envio_ms: agora,
                        lum_antes: sessao.ultima_ceu,
                    });
                    camera = para_o_zenite(&camera);
                } else if agora < sessao.marcador_ate_ms {
                    camera = para_o_zenite(&camera);
                }
            }
            sessao.enviar_camera(&camera)?;
            sessao.proximo_camera_ms = agora + 1_000.0 / HZ_CAMERA;
        }
        if let Some(gerar) = settings.as_mut() {
            if agora >= sessao.proximo_settings_ms {
                let value = gerar(agora - t0);
                sessao.enviar_settings(&value)?;
                sessao.proximo_settings_ms = agora + 1_000.0 / HZ_SETTINGS;
            }
        }
        sessao.bombear(2)?;
        if sessao.agora_ms() == agora {
            std::thread::sleep(Duration::from_millis(1));
        }
    }
    Ok((t0, sessao.agora_ms()))
}

/// Abertura: primeiro quadro e estabilização; a câmera continua a 60 Hz.
fn abertura(sessao: &mut Sessao, camera: &Value) -> Result<(f64, f64), String> {
    let t0 = sessao.agora_ms();
    let mut estabilizou_em = None;
    loop {
        let agora = sessao.agora_ms();
        if agora - t0 >= ABERTURA_TIMEOUT_MS {
            break;
        }
        if agora >= sessao.proximo_camera_ms {
            sessao.enviar_camera(camera)?;
            sessao.proximo_camera_ms = agora + 1_000.0 / HZ_CAMERA;
        }
        sessao.bombear(2)?;
        let medidos = sessao.medidos();
        if estabilizou_em.is_none() {
            estabilizou_em = estabilizacao_ms(&medidos, ESTABILIZACAO_LIMIAR, ESTABILIZACAO_QUADROS);
        }
        if estabilizou_em.is_some() {
            break;
        }
        if !sessao.quadros.is_empty() {
            std::thread::sleep(Duration::from_millis(1));
        }
    }
    let primeiro = sessao.quadros.first().map_or(f64::NAN, |q| q.t_ms);
    Ok((primeiro, estabilizou_em.unwrap_or(f64::NAN)))
}

/// Fase medida: intervalo no relógio da execução.
struct Fase {
    nome: &'static str,
    t0: f64,
    t1: f64,
}

impl Fase {
    fn quadros(&self, quadros: &[Quadro]) -> Vec<QuadroMedido> {
        quadros
            .iter()
            .filter(|q| q.t_ms >= self.t0 && q.t_ms <= self.t1)
            .map(|q| QuadroMedido { t_ms: q.t_ms, lum: q.lum })
            .collect()
    }
}

fn arredondar(valor: f64) -> f64 {
    (valor * 10.0).round() / 10.0
}

fn numero(valor: f64) -> Value {
    if valor.is_finite() {
        json!(arredondar(valor))
    } else {
        Value::Null
    }
}

/// Conexão do modo `--ciclo` já com o `welcome` (e, sem resume, cena/settings) enviados.
struct ConexaoCiclo {
    ws: Ws,
    seq: u32,
    camera_rev: u32,
}

impl ConexaoCiclo {
    fn enviar_camera(&mut self, camera: &Value) -> Result<(), String> {
        self.seq += 1;
        self.camera_rev += 1;
        send(
            &mut self.ws,
            &json!({
                "t": "camera.update",
                "seq": self.seq,
                "cameraRev": self.camera_rev,
                "origin": "hestia",
                "camera": camera,
            }),
        )
    }

    fn enviar_bye(&mut self) -> Result<(), String> {
        send(&mut self.ws, &json!({ "t": "bye", "reason": "view_closed" }))
    }

    /// Lê até o primeiro quadro `HSR1 kind=2`, mandando câmera a 60 Hz como o app.
    fn esperar_primeiro_quadro(&mut self, camera: &Value, limite: Duration) -> Result<(), String> {
        let deadline = Instant::now() + limite;
        let mut proximo_camera = Instant::now();
        loop {
            let agora = Instant::now();
            if agora >= deadline {
                return Err(format!("nenhum quadro em {} ms", limite.as_millis()));
            }
            if agora >= proximo_camera {
                self.enviar_camera(camera)?;
                proximo_camera = agora + Duration::from_millis(33);
            }
            definir_timeout(&mut self.ws, 16)?;
            match self.ws.read() {
                Ok(WsMessage::Binary(bytes)) => {
                    if bytes.len() >= 32 && &bytes[0..4] == b"HSR1" && bytes[5] == 2 {
                        return Ok(());
                    }
                }
                Ok(WsMessage::Text(texto)) => {
                    if let Ok(value) = serde_json::from_str::<Value>(&texto) {
                        responder_ao_sidecar(&mut self.ws, &value)?;
                        if value["t"] == "error" {
                            return Err(format!("sidecar recusou: {value}"));
                        }
                    }
                }
                Ok(WsMessage::Close(frame)) => return Err(format!("sidecar fechou antes do quadro: {frame:?}")),
                Ok(_) => {}
                Err(WsError::Io(error)) if matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
                Err(error) => return Err(format!("erro no fio: {error}")),
            }
        }
    }
}

/// Lê o `hello` da conexão nova e responde `ack`, como o app.
fn hello_do_ciclo(ws: &mut Ws) -> Result<Value, String> {
    definir_timeout(ws, 20_000)?;
    match ws.read() {
        Ok(WsMessage::Text(texto)) => {
            let value: Value = serde_json::from_str(&texto).map_err(|error| format!("hello: {error}"))?;
            if value["t"] != "hello" {
                return Err(format!("primeira mensagem não é hello: {value}"));
            }
            responder_ao_sidecar(ws, &value)?;
            Ok(value)
        }
        Ok(outro) => Err(format!("esperava hello, veio {outro:?}")),
        Err(error) => Err(format!("hello: {error}")),
    }
}

/// Envia `welcome` (e cena/settings quando não há resume) e a primeira câmera.
#[allow(clippy::too_many_arguments)]
fn iniciar_conexao(
    mut ws: Ws,
    contrato: &str,
    resumed: bool,
    snapshot: Option<&Value>,
    settings: Option<&Value>,
    camera: &Value,
) -> Result<ConexaoCiclo, String> {
    let mut seq = 1_u32;
    send(
        &mut ws,
        &json!({
            "t": "welcome",
            "seq": seq,
            "protocol": "1.2",
            "api": "1.0",
            "sessionId": CICLO_SESSION_ID,
            "granted": ["scene.read", "events.subscribe", "camera.read", "camera.write", "render.control"],
            "denied": [],
            "heartbeatMs": 5000,
            "cameraMode": "follow-hestia",
            "render": {
                "contract": contrato,
                "sceneRevision": 1,
                "settingsRev": 1,
                "outputRoots": [std::env::temp_dir().display().to_string()],
                "preview": "ws"
            },
            "resumed": resumed
        }),
    )?;
    esperar_ack(&mut ws, seq)?;
    if let Some(snapshot) = snapshot {
        seq += 1;
        send(&mut ws, &json!({ "t": "scene.snapshot", "seq": seq, "snapshot": snapshot }))?;
        esperar_ack(&mut ws, seq)?;
    }
    if let Some(settings) = settings {
        seq += 1;
        send(
            &mut ws,
            &json!({ "t": "render.settings.set", "seq": seq, "settingsRev": 1, "settings": settings }),
        )?;
        esperar_ack(&mut ws, seq)?;
    }
    let mut conexao = ConexaoCiclo { ws, seq, camera_rev: 1 };
    conexao.enviar_camera(camera)?;
    Ok(conexao)
}

/// Uma volta do `--ciclo`: processo novo (cena completa) ou resume no mesmo processo.
fn rodar_ciclo(
    sidecar: &mut Option<Sidecar>,
    reusa: bool,
    binario: &Path,
    contrato: &str,
    snapshot: &Value,
    settings: &Value,
    camera: &Value,
) -> Result<(bool, f64), String> {
    let inicio = Instant::now();
    if !reusa {
        *sidecar = Some(Sidecar::start(binario)?);
    }
    let sc = sidecar.as_mut().ok_or("sem sidecar vivo para a reconexão")?;
    let mut ws = sc.connect()?;
    let hello = hello_do_ciclo(&mut ws)?;
    let oferta_resume = hello.get("resume").is_some_and(|valor| !valor.is_null());
    let resume = reusa && oferta_resume;
    let mut conexao = iniciar_conexao(
        ws,
        contrato,
        resume,
        if resume { None } else { Some(snapshot) },
        if resume { None } else { Some(settings) },
        camera,
    )?;
    let restante = Duration::from_millis(CICLO_TIMEOUT_MS).saturating_sub(inicio.elapsed());
    if restante.is_zero() {
        return Err(format!("handshake passou de {CICLO_TIMEOUT_MS} ms"));
    }
    conexao.esperar_primeiro_quadro(camera, restante)?;
    let ms = inicio.elapsed().as_secs_f64() * 1_000.0;
    if reusa {
        // Igual ao app ao fechar a aba: `bye` encerra o processo; a volta seguinte sobe outro.
        conexao.enviar_bye()?;
        let _ = conexao.ws.close(None);
        *sidecar = None;
    }
    // Rodada de processo novo: derruba só o socket; o processo fica vivo para o `hello.resume`.
    Ok((resume, ms))
}

fn executar_ciclos(args: &Args, n: u32, snapshot: &Value, settings: &Value, camera: &Value, contrato: &str, binario: &Path) -> Result<(), String> {
    println!("banco_previa --ciclo {n}: {} ({})", args.pasta.display(), binario.display());
    let mut sidecar: Option<Sidecar> = None;
    let mut resultados: Vec<Value> = Vec::new();
    let mut falha: Option<String> = None;
    for indice in 0..n {
        let reusa = indice % 2 == 1;
        let rotulo = if reusa { "reconexão" } else { "processo novo" };
        match rodar_ciclo(&mut sidecar, reusa, binario, contrato, snapshot, settings, camera) {
            Ok((resume, ms)) => {
                println!(
                    "ciclo {}/{}: {rotulo:<13} 1º quadro {:>7.1} ms  resume: {}",
                    indice + 1,
                    n,
                    ms,
                    if resume { "sim" } else { "não" }
                );
                resultados.push(json!({
                    "ciclo": indice + 1,
                    "modo": rotulo,
                    "resume": resume,
                    "primeiroQuadroMs": (ms * 10.0).round() / 10.0,
                    "ok": ms <= CICLO_TIMEOUT_MS as f64,
                }));
            }
            Err(error) => {
                println!("ciclo {}/{}: {rotulo:<13} FALHOU: {error}", indice + 1, n);
                resultados.push(json!({ "ciclo": indice + 1, "modo": rotulo, "erro": error, "ok": false }));
                falha = Some(format!("ciclo {} sem primeiro quadro em {CICLO_TIMEOUT_MS} ms: {error}", indice + 1));
                break;
            }
        }
    }
    let json_saida = json!({ "limiteMs": CICLO_TIMEOUT_MS, "ciclos": resultados });
    if let Some(caminho) = &args.saida {
        let texto = serde_json::to_string_pretty(&json_saida).map_err(|error| error.to_string())?;
        std::fs::write(caminho, format!("{texto}\n")).map_err(|error| format!("{}: {error}", caminho.display()))?;
        println!("json: {}", caminho.display());
    }
    if let Some(erro) = falha {
        return Err(erro);
    }
    Ok(())
}

fn executar() -> Result<(), String> {
    let args = ler_args()?;
    let cena = ler_json(&args.pasta, "cena.json")?;
    let snapshot = cena.get("snapshot").cloned().ok_or("cena.json sem `snapshot`")?;
    let settings = ler_json(&args.pasta, "settings.json")?
        .get("settings")
        .cloned()
        .ok_or("settings.json sem `settings`")?;
    let camera_inicial = ler_json(&args.pasta, "camera.json")?.get("camera").cloned().ok_or("camera.json sem `camera`")?;
    let contrato = snapshot["contract"].as_str().unwrap_or("render-scene/1.2").to_owned();

    let binario = args.sidecar.clone().unwrap_or_else(binario_padrao);
    if let Some(ciclos) = args.ciclo {
        if ciclos == 0 {
            return Err("--ciclo precisa de N maior que zero".to_owned());
        }
        return executar_ciclos(&args, ciclos, &snapshot, &settings, &camera_inicial, &contrato, &binario);
    }
    let mut sidecar = Sidecar::start(&binario)?;
    let mut ws = sidecar.connect()?;
    let hello: Value = match ws.read().map_err(|error| format!("hello: {error}"))? {
        WsMessage::Text(texto) => serde_json::from_str(&texto).map_err(|error| format!("hello: {error}"))?,
        outro => return Err(format!("esperava hello, veio {outro:?}")),
    };
    if hello["t"] != "hello" {
        return Err(format!("primeira mensagem não é hello: {hello}"));
    }
    responder_ao_sidecar(&mut ws, &hello)?;
    // Depois do handshake o relógio do laço manda: leituras curtas para enviar a câmera a 60 Hz.
    definir_timeout(&mut ws, 2)?;
    send(
        &mut ws,
        &json!({
            "t": "welcome",
            "seq": 1,
            "protocol": "1.2",
            "api": "1.0",
            "sessionId": "s_banco_previa",
            "granted": ["scene.read", "events.subscribe", "camera.read", "camera.write", "render.control"],
            "denied": [],
            "heartbeatMs": 5000,
            "cameraMode": "follow-hestia",
            "render": {
                "contract": contrato,
                "sceneRevision": 1,
                "settingsRev": 1,
                "outputRoots": [std::env::temp_dir().display().to_string()],
                "preview": "ws"
            },
            "resumed": false
        }),
    )?;
    esperar_ack(&mut ws, 1)?;
    send(&mut ws, &json!({ "t": "scene.snapshot", "seq": 2, "snapshot": snapshot }))?;
    esperar_ack(&mut ws, 2)?;
    send(
        &mut ws,
        &json!({ "t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings }),
    )?;
    esperar_ack(&mut ws, 3)?;

    let mut sessao = Sessao {
        ws,
        seq: 3,
        camera_rev: 1,
        settings_rev: 1,
        inicio: Instant::now(),
        quadros: Vec::new(),
        posadas: Vec::new(),
        settings: settings.clone(),
        ultima_ceu: 0.0,
        anterior: Vec::new(),
        salvar: std::env::var_os("HESTIA_BANCO_QUADROS").map(std::path::PathBuf::from),
        n_quadro: 0,
        proximo_camera_ms: f64::NEG_INFINITY,
        proximo_settings_ms: 0.0,
        proximo_marcador_ms: 0.0,
        marcador_ate_ms: 0.0,
    };
    sessao.enviar_camera(&camera_inicial)?;
    sessao.proximo_camera_ms = sessao.agora_ms() + 1_000.0 / HZ_CAMERA;

    let (primeiro_quadro_ms, estabilizacao) = abertura(&mut sessao, &camera_inicial)?;

    // Referências geométricas da cena (o alvo da câmera inicial é o centro usado na órbita).
    let pos0 = V3::from_json(&camera_inicial["position"])?;
    let alvo0 = V3::from_json(&camera_inicial["target"])?;
    let frente = alvo0.add(pos0.scale(-1.0)).horizontal().normalized();
    let raio = {
        let delta = pos0.add(alvo0.scale(-1.0)).horizontal();
        delta.length().max(1.0)
    };
    let angulo0 = (pos0.y - alvo0.y).atan2(pos0.x - alvo0.x);

    // Fase 2: andar 8 s a 1,4 m/s com quatro viradas de 90° (tecla, mudança instantânea).
    // O passo integra o intervalo real entre envios; a direção vira no limite (1,6 s a 1,6 s).
    let mut andar = (pos0, frente, 0.0_f64);
    let (andar_t0, andar_t1) = rodar_fase(
        &mut sessao,
        ANDAR_MS,
        true,
        &mut |decorrido| {
            let viradas = (decorrido / VIRADA_MS).floor().min(4.0) as usize;
            let mut direcao = andar.1;
            for _ in 0..viradas {
                direcao = V3::new(-direcao.y, direcao.x, 0.0);
            }
            let passo = VELOCIDADE_MS * ((decorrido - andar.2) / 1_000.0).max(0.0);
            andar.0 = andar.0.add(direcao.scale(passo));
            andar.2 = decorrido;
            camera_com(andar.0, andar.0.add(direcao), &camera_inicial)
        },
        None,
    )?;

    // Fase 3: orbitar 5 s em volta do centro da cena.
    let z = pos0.z;
    let (orbitar_t0, orbitar_t1) = rodar_fase(
        &mut sessao,
        ORBITAR_MS,
        true,
        &mut |decorrido| {
            let angulo = angulo0 + TAU * (decorrido / ORBITAR_MS);
            let posicao = V3::new(alvo0.x + raio * angulo.cos(), alvo0.y + raio * angulo.sin(), z);
            camera_com(posicao, alvo0, &camera_inicial)
        },
        None,
    )?;

    // Fase 4: hora do dia 10h→16h a 30 Hz, câmera parada olhando o céu.
    let camera_ceu = {
        let direcao = V3::new(0.05, 0.2, 1.0).normalized();
        let mut camera = camera_com(pos0, pos0.add(direcao.scale(10.0)), &camera_inicial);
        camera["up"] = V3::Z.to_json();
        camera
    };
    let settings_base = sessao.settings.clone();
    let (hora_t0, hora_t1) = rodar_fase(
        &mut sessao,
        HORA_MS,
        false,
        &mut |_| camera_ceu.clone(),
        Some(&mut |decorrido| {
            let mut novo = settings_base.clone();
            let hora = HORA_INICIAL + (HORA_FINAL - HORA_INICIAL) * (decorrido / HORA_MS);
            novo["atmosphere"]["timeOfDay"] = json!(hora);
            novo
        }),
    )?;

    let fim_da_abertura = if estabilizacao.is_finite() {
        estabilizacao
    } else {
        primeiro_quadro_ms.max(0.0)
    };
    let fases = [
        Fase {
            nome: "abertura",
            t0: 0.0,
            t1: fim_da_abertura.max(0.0),
        },
        Fase {
            nome: "andar",
            t0: andar_t0,
            t1: andar_t1,
        },
        Fase {
            nome: "orbitar",
            t0: orbitar_t0,
            t1: orbitar_t1,
        },
        Fase {
            nome: "horaDoDia",
            t0: hora_t0,
            t1: hora_t1,
        },
    ];
    let resumos: Vec<Value> = fases
        .iter()
        .map(|fase| {
            let resumo = resumo_fase(&fase.quadros(&sessao.quadros));
            json!({
                "fase": fase.nome,
                "quadros": resumo.quadros,
                "fpsP50": numero(resumo.fps_p50),
                "fpsP5": numero(resumo.fps_p5),
                "maiorIntervaloMs": numero(resumo.maior_intervalo_ms),
            })
        })
        .collect();

    let latencias = latencias_ms(&sessao.posadas, &sessao.medidos_ceu(), SALTO_CEU, MARCADOR_INTERVALO_MS);
    let latencia_p50 = if latencias.is_empty() { f64::NAN } else { mediana(&latencias) };
    let latencia_max = if latencias.is_empty() {
        f64::NAN
    } else {
        latencias.iter().copied().fold(0.0_f64, f64::max)
    };
    let tendencia_latencia = tendencia(&latencias);
    let ceu_da_hora: Vec<f32> = sessao
        .quadros
        .iter()
        .filter(|q| q.t_ms >= hora_t0 && q.t_ms <= hora_t1)
        .map(|q| q.ceu)
        .collect();
    let tremor = tremor_ceu(&ceu_da_hora);
    // W42: movimento das nuvens no arrasto da hora (sempre > 0, sem picos).
    let mut mov_hora: Vec<f32> = sessao
        .quadros
        .iter()
        .filter(|q| q.t_ms >= hora_t0 && q.t_ms <= hora_t1 && q.mov.is_finite())
        .map(|q| q.mov)
        .collect();
    let mov_serie = mov_hora.clone();
    mov_hora.sort_by(f32::total_cmp);
    let mov_mediana = mov_hora.get(mov_hora.len() / 2).copied().unwrap_or(f32::NAN);
    let mov_maior = mov_hora.last().copied().unwrap_or(f32::NAN);
    let mov_zeros = mov_hora.iter().filter(|v| **v < 0.05).count();
    println!(
        "movimento do céu na hora: mediana {mov_mediana:.2}/255  maior {mov_maior:.2}/255  quadros parados {mov_zeros}/{}  (janela {hora_t0:.0}–{hora_t1:.0} ms)",
        mov_hora.len()
    );

    let (primeiro_terco, ultimo_terco) = tendencia_latencia.map_or((f64::NAN, f64::NAN), |(a, b)| (a, b));
    let cresce = tendencia_latencia.is_some_and(|(primeiro, ultimo)| ultimo > primeiro + META_LATENCIA_MS * 0.25);
    let json_saida = json!({
        "primeiroQuadroMs": numero(primeiro_quadro_ms),
        "estabilizacaoMs": numero(estabilizacao),
        "fases": resumos,
        "latencia": {
            "amostras": latencias.iter().map(|v| numero(*v)).collect::<Vec<_>>(),
            "p50Ms": numero(latencia_p50),
            "maxMs": numero(latencia_max),
            "tendencia": {
                "primeiroTercoMs": numero(primeiro_terco),
                "ultimoTercoMs": numero(ultimo_terco),
                "cresce": cresce,
            }
        },
        "tremorCeu": {
            "maiorSalto255": numero(f64::from(tremor.maior_salto) * 255.0),
            "quadrosRepetidos": tremor.quadros_repetidos,
            "movimentoMediana255": f64::from(mov_mediana),
            "movimentoMaior255": f64::from(mov_maior),
            "movimentoParados": mov_zeros,
            "movimentoSerie255": mov_serie.iter().map(|v| (f64::from(*v) * 100.0).round() / 100.0).collect::<Vec<_>>(),
            "serie255": ceu_da_hora.iter().map(|v| (f64::from(*v) * 2550.0).round() / 10.0).collect::<Vec<_>>(),
            "quadros": ceu_da_hora.len(),
        },
        "metas": {
            "fpsP50": META_FPS,
            "maiorIntervaloMs": META_INTERVALO_MS,
            "latenciaP50Ms": META_LATENCIA_MS,
            "latenciaNaoCresce": true,
        }
    });

    println!("banco_previa: {} ({})", args.pasta.display(), binario.display());
    println!(
        "abertura: 1º quadro {} ms, estabilização {} ms",
        arredondar(primeiro_quadro_ms),
        arredondar(estabilizacao)
    );
    for resumo in &resumos {
        println!(
            "{:<10} {:>3} quadros  fps p50 {:>5}  p5 {:>5}  maior intervalo {:>6} ms",
            resumo["fase"].as_str().unwrap_or("?"),
            resumo["quadros"].as_u64().unwrap_or_default(),
            resumo["fpsP50"],
            resumo["fpsP5"],
            resumo["maiorIntervaloMs"],
        );
    }
    println!(
        "latência: p50 {:.1} ms  máx {:.1} ms  n={}  tendência {:.1} → {:.1} ms{}",
        latencia_p50,
        latencia_max,
        latencias.len(),
        primeiro_terco,
        ultimo_terco,
        if cresce { " (CRESCE)" } else { "" }
    );
    println!(
        "tremor do céu: maior salto {:.2}/255, {} quadros repetem a imagem anterior em {}",
        f64::from(tremor.maior_salto) * 255.0,
        tremor.quadros_repetidos,
        ceu_da_hora.len()
    );
    let campo = |fase: &str, chave: &str| {
        resumos
            .iter()
            .find(|r| r["fase"].as_str() == Some(fase))
            .and_then(|r| r[chave].as_f64())
            .unwrap_or(f64::NAN)
    };
    println!("metas lado a lado:");
    println!(
        "  fps p50 ≥ {META_FPS:.0}: andar {:.1} | orbitar {:.1} | hora do dia {:.1}",
        campo("andar", "fpsP50"),
        campo("orbitar", "fpsP50"),
        campo("horaDoDia", "fpsP50")
    );
    println!(
        "  maior intervalo ≤ {META_INTERVALO_MS:.0} ms: andar {:.1} | orbitar {:.1} | hora do dia {:.1}",
        campo("andar", "maiorIntervaloMs"),
        campo("orbitar", "maiorIntervaloMs"),
        campo("horaDoDia", "maiorIntervaloMs")
    );
    println!(
        "  latência p50 ≤ {META_LATENCIA_MS:.0} ms: {:.1} (máx {:.1}) | sem crescer: {}",
        latencia_p50,
        latencia_max,
        if cresce { "NÃO" } else { "sim" }
    );

    let texto = serde_json::to_string_pretty(&json_saida).map_err(|error| error.to_string())?;
    match &args.saida {
        Some(caminho) => {
            std::fs::write(caminho, format!("{texto}\n")).map_err(|error| format!("{}: {error}", caminho.display()))?;
            println!("json: {}", caminho.display());
        }
        None => println!("{texto}"),
    }
    Ok(())
}

fn main() {
    if let Err(error) = executar() {
        eprintln!("banco_previa: {error}");
        std::process::exit(1);
    }
}
