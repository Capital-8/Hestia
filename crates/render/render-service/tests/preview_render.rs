//! Integração do loop de prévia (`F1.10`) pelo binário real.
//!
//! Até aqui o `render-service` conectava, passava por `hello`/`welcome` e ficava em
//! “Preparando o renderizador…” porque ninguém chamava `run_frame` para a prévia. Este teste
//! sobe o sidecar (`CARGO_BIN_EXE_hestia-renderer`), envia snapshot/settings/câmera e exige um
//! quadro binário `HSR1 kind=2` de 1920×1080 no WebSocket (canal `ws` anunciado neste ambiente,
//! sem `HESTIA_PREVIEW_SHM`).
//!
//! GPU: o frame real exige `wgpu`. O teste faz uma sonda antes de conectar; se não houver
//! adaptador (CI sem Vulkan), **declara o motivo em `stderr` e passa sem exercitar o quadro** —
//! o pacing/latest-wins continua coberto pelo teste unitário de `preview_render`.

mod common;

use std::io::{BufRead, BufReader};
use std::net::TcpStream;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use render_service::frame_graph::FrameGraph;
use render_service::preview::ws;
use serde_json::{json, Value};
use tungstenite::client::IntoClientRequest;
use tungstenite::http::HeaderValue;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Error as WsError, Message as WsMessage, WebSocket};

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

struct Sidecar {
    child: Child,
    stdout: Arc<Mutex<Vec<String>>>,
    dir: std::path::PathBuf,
    port: Option<u16>,
}

impl Sidecar {
    fn start(nome: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("hestia-preview-loop-{nome}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let log_path = dir.join("sidecar.log");
        let mut child = Command::new(env!("CARGO_BIN_EXE_hestia-renderer"))
            .arg("--port")
            .arg("0")
            .arg("--no-require-token")
            .arg("--log-file")
            .arg(&log_path)
            .arg("--log-level")
            .arg("debug")
            // Falha curta: `ws` explícito para não depender de `/dev/shm` no runner.
            .env("HESTIA_PREVIEW", "ws")
            .env_remove("HESTIA_PREVIEW_SHM")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .expect("binário do sidecar");
        let stdout = Arc::new(Mutex::new(Vec::new()));
        let out = Arc::clone(&stdout);
        let mut out_pipe = child.stdout.take().unwrap();
        std::thread::spawn(move || {
            for line in BufReader::new(&mut out_pipe).lines().map_while(Result::ok) {
                out.lock().unwrap().push(line);
            }
        });
        Self {
            child,
            stdout,
            dir,
            port: None,
        }
    }

    fn port(&mut self) -> u16 {
        if let Some(port) = self.port {
            return port;
        }
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            if let Some(port) = self.stdout.lock().unwrap().iter().find_map(|line| {
                let value: Value = serde_json::from_str(line).ok()?;
                (value["t"] == "ready").then(|| u16::try_from(value["port"].as_u64()?).ok()).flatten()
            }) {
                self.port = Some(port);
                return port;
            }
            if let Some(status) = self.child.try_wait().unwrap() {
                panic!("sidecar saiu antes do ready: {status}");
            }
            assert!(Instant::now() < deadline, "sem ready em 15 s");
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn connect(&mut self) -> Ws {
        let port = self.port();
        self.connect_em(port)
    }

    /// Conexão numa porta já lida (o `ready` só sai uma vez).
    fn connect_em(&self, port: u16) -> Ws {
        let mut request = format!("ws://127.0.0.1:{port}/").into_client_request().expect("pedido ws");
        request.headers_mut().insert("Origin", HeaderValue::from_static("tauri://localhost"));
        let (ws, _) = tungstenite::connect(request).expect("handshake aceito");
        if let MaybeTlsStream::Plain(stream) = ws.get_ref() {
            let _ = stream.set_read_timeout(Some(Duration::from_secs(20)));
        }
        ws
    }

    fn log_text(&self) -> String {
        std::fs::read_to_string(self.dir.join("sidecar.log")).unwrap_or_default()
    }
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        if self.child.try_wait().ok().flatten().is_none() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn send(ws: &mut Ws, value: Value) {
    ws.send(WsMessage::text(value.to_string())).expect("envio ao sidecar");
}

fn recv_json(ws: &mut Ws) -> Value {
    loop {
        match ws.read().expect("quadro do sidecar") {
            WsMessage::Text(text) => return serde_json::from_str(&text).expect("JSON no fio"),
            WsMessage::Binary(_) => panic!("binário inesperado antes da prévia"),
            WsMessage::Ping(_) | WsMessage::Pong(_) | WsMessage::Frame(_) => {}
            WsMessage::Close(frame) => panic!("sidecar fechou antes da mensagem: {frame:?}"),
        }
    }
}

/// Lê até o primeiro binário de prévia, ignorando JSON (ack/ping) e pings do heartbeat.
fn recv_preview_frame(ws: &mut Ws, timeout: Duration) -> Vec<u8> {
    let deadline = Instant::now() + timeout;
    loop {
        match ws.read() {
            Ok(WsMessage::Binary(bytes)) => return bytes,
            Ok(WsMessage::Text(_) | WsMessage::Ping(_) | WsMessage::Pong(_) | WsMessage::Frame(_)) => {}
            Ok(WsMessage::Close(frame)) => panic!("sidecar fechou antes do frame: {frame:?}"),
            Err(WsError::Io(error)) if matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(error) => panic!("erro no fio esperando a prévia: {error}"),
        }
        assert!(Instant::now() < deadline, "nenhum frame de prévia em {timeout:?}");
    }
}

fn welcome(seq: u32, session: &str) -> Value {
    json!({
        "t": "welcome",
        "seq": seq,
        "protocol": "1.2",
        "api": "1.0",
        "sessionId": session,
        // `render.still` não entra: o teste é da prévia; o mínimo é cena + câmera + controle.
        "granted": ["scene.read", "events.subscribe", "camera.read", "camera.write", "render.control"],
        "denied": [],
        "heartbeatMs": 5000,
        "cameraMode": "follow-hestia",
        "render": {
            "contract": "render-scene/1.2",
            "sceneRevision": 7,
            "settingsRev": 1,
            "outputRoots": [std::env::temp_dir().display().to_string()],
            "preview": "ws"
        },
        "resumed": false
    })
}

fn settings_value() -> Value {
    render_core::settings::RenderSettings::default().to_wire_value()
}

fn camera_value() -> Value {
    json!({
        "projection": "perspective",
        "position": {"x": 8.0, "y": -10.0, "z": 2.0},
        "target": {"x": 0.0, "y": 0.0, "z": 2.0},
        "up": {"x": 0.0, "y": 0.0, "z": 1.0},
        "fovY": 1.0,
        "orthoHeight": 0.0,
        "near": 0.1,
        "far": 1000.0
    })
}

/// GPU disponível? Sem adaptador, o teste declara o motivo e não falha (não é o contrato de teste
/// desta máquina de CI). O pacing e o *latest-wins* não dependem de GPU.
fn gpu_available() -> bool {
    match FrameGraph::new(64, 48) {
        Ok(_) => true,
        Err(error) => {
            eprintln!("prévia: teste de frame ignorado — sem GPU/wgpu nesta máquina ({error})");
            false
        }
    }
}

#[test]
fn snapshot_settings_camera_produzem_frame_ws_1920x1080() {
    if !gpu_available() {
        return;
    }

    let mut sidecar = Sidecar::start("frame");
    let mut ws = sidecar.connect();
    let hello = recv_json(&mut ws);
    assert_eq!(hello["t"], "hello");
    assert_eq!(hello["render"]["preview"], "ws", "sem HESTIA_PREVIEW_SHM o canal é ws");

    send(&mut ws, welcome(1, "s_preview"));
    assert_eq!(recv_json(&mut ws)["ack"], 1);

    let snapshot = common::empty_snapshot(7);
    send(
        &mut ws,
        serde_json::to_value(common::snapshot_without_blobs(&snapshot, 2)).expect("snapshot serializa"),
    );
    assert_eq!(recv_json(&mut ws)["ack"], 2);

    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings_value()}),
    );
    assert_eq!(recv_json(&mut ws)["ack"], 3, "settings aplicado antes da fase Preview");

    send(
        &mut ws,
        json!({"t": "camera.update", "seq": 4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
    );

    let frame = recv_preview_frame(&mut ws, Duration::from_secs(20));
    assert!(ws::is_preview_frame(&frame), "quadro precisa começar com HSR1 kind=2 ({})", frame.len());
    assert_eq!(&frame[0..4], b"HSR1");
    assert_eq!(frame[4], 1, "versão do quadro");
    assert_eq!(frame[5], 2, "kind=2: prévia");
    assert_eq!(u32::from_le_bytes(frame[8..12].try_into().unwrap()), 0, "prévia é transiente (sem seq)");
    assert_eq!(u32::from_le_bytes(frame[20..24].try_into().unwrap()), 1, "um chunk");
    let payload = u32::from_le_bytes(frame[24..28].try_into().unwrap()) as usize;
    assert_eq!(payload, 1_920 * 1_080 * 4, "payload RGBA8 de 1920×1080");
    assert_eq!(frame.len(), ws::PROTOCOL_HEADER_BYTES + payload);

    // O log prova que o loop foi ligado (não só um frame sintético do teste).
    let log = sidecar.log_text();
    assert!(log.contains("prévia ativa: 1920×1080 a 30 Hz"), "log do loop:\n{log}");

    let _ = ws.close(None);
}

/// A prévia não pode nascer antes de cena **e** settings: com settings mas sem snapshot válido, a
/// fase continua `awaiting_scene` e nenhum binário aparece.
#[test]
fn sem_snapshot_nao_sai_frame() {
    if !gpu_available() {
        return;
    }

    let mut sidecar = Sidecar::start("sem-cena");
    let mut ws = sidecar.connect();
    recv_json(&mut ws);
    send(&mut ws, welcome(1, "s_sem_cena"));
    assert_eq!(recv_json(&mut ws)["ack"], 1);
    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 2, "settingsRev": 1, "settings": settings_value()}),
    );
    assert_eq!(recv_json(&mut ws)["ack"], 2);

    // Janela curta: nada de binário, e a fase não é `preview`.
    if let MaybeTlsStream::Plain(stream) = ws.get_ref() {
        let _ = stream.set_read_timeout(Some(Duration::from_millis(300)));
    }
    let deadline = Instant::now() + Duration::from_millis(500);
    while Instant::now() < deadline {
        match ws.read() {
            Ok(WsMessage::Binary(_)) => panic!("prévia sem snapshot não pode produzir frame"),
            Ok(_) => {}
            Err(WsError::Io(error)) if matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(_) => break,
        }
    }
    assert!(sidecar.log_text().contains("fase awaiting_scene"), "sem cena a fase não antecipa a prévia");

    let _ = ws.close(None);
}

/// Conexão que caiu no meio da prévia: na seguinte o sidecar ainda guarda a cena, mas não pode mandar quadro nem aviso
/// de preparo antes do `welcome`. O host espera a resposta da identificação e trata qualquer outra mensagem como erro;
/// com isto as cinco tentativas de reconexão falhavam.
#[test]
fn reconexao_nao_recebe_previa_antes_do_welcome() {
    if !gpu_available() {
        return;
    }

    let abrir_previa = |ws: &mut Ws, sessao: &str| {
        send(ws, welcome(1, sessao));
        let snapshot = common::empty_snapshot(7);
        send(
            ws,
            serde_json::to_value(common::snapshot_without_blobs(&snapshot, 2)).expect("snapshot serializa"),
        );
        send(
            ws,
            json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings_value()}),
        );
        send(
            ws,
            json!({"t": "camera.update", "seq": 4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
        );
        recv_preview_frame(ws, Duration::from_secs(20));
    };

    let mut sidecar = Sidecar::start("reconexao");
    let porta = sidecar.port();
    let mut ws = sidecar.connect_em(porta);
    assert_eq!(recv_json(&mut ws)["t"], "hello");
    abrir_previa(&mut ws, "s_antes");
    drop(ws); // cai sem `bye`, como na perda do sinal de vida

    let mut ws = sidecar.connect_em(porta);
    let hello = recv_json(&mut ws);
    assert_eq!(hello["t"], "hello");
    send(&mut ws, json!({"t": "ack", "ack": hello["seq"]}));
    if let MaybeTlsStream::Plain(stream) = ws.get_ref() {
        let _ = stream.set_read_timeout(Some(Duration::from_millis(100)));
    }
    let fim = Instant::now() + Duration::from_millis(1_500);
    while Instant::now() < fim {
        match ws.read() {
            Ok(WsMessage::Binary(_)) => panic!("quadro de prévia antes do welcome"),
            Ok(WsMessage::Text(texto)) => {
                let v: Value = serde_json::from_str(&texto).expect("JSON no fio");
                assert!(matches!(v["t"].as_str(), Some("ping" | "ack")), "mensagem antes do welcome: {v}");
            }
            Ok(_) => {}
            Err(WsError::Io(error)) if matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(error) => panic!("erro no fio: {error}"),
        }
    }
    // Depois do `welcome` a prévia volta normalmente.
    abrir_previa(&mut ws, "s_depois");
    let _ = ws.close(None);
}
