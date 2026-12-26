//! Depois de uma captura com o grafo pré-aquecido, a prévia volta a seguir a câmera.
//!
//! O grafo da captura aquecida é outro: devolvê-lo por cima do da prévia recomeçava a numeração das
//! leituras, todos os quadros novos pareciam velhos e a vista ficava parada até reabrir.
//! GPU: sem adaptador o teste declara o motivo e sai.

mod common;

use std::io::{BufRead, BufReader};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use render_service::frame_graph::FrameGraph;
use serde_json::{json, Value};
use tungstenite::client::IntoClientRequest;
use tungstenite::http::HeaderValue;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

struct Sessao {
    filho: Child,
    dir: PathBuf,
    ws: WebSocket<MaybeTlsStream<TcpStream>>,
    seq: u32,
    previas: u64,
    mensagens: Vec<Value>,
}

impl Drop for Sessao {
    fn drop(&mut self) {
        let _ = self.filho.kill();
        let _ = self.filho.wait();
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

impl Sessao {
    fn abrir() -> Self {
        let dir = std::env::temp_dir().join(format!("hestia-previa-captura-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut filho = Command::new(env!("CARGO_BIN_EXE_hestia-renderer"))
            .args(["--port", "0", "--no-require-token", "--log-level", "info", "--log-file"])
            .arg(dir.join("sidecar.log"))
            .env("HESTIA_PREVIEW", "ws")
            .env_remove("HESTIA_PREVIEW_SHM")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .expect("binário do sidecar");
        let mut linhas = BufReader::new(filho.stdout.take().unwrap()).lines();
        let porta = linhas
            .by_ref()
            .map_while(Result::ok)
            .find_map(|linha| {
                let v: Value = serde_json::from_str(&linha).ok()?;
                (v["t"] == "ready").then(|| v["port"].as_u64()).flatten()
            })
            .expect("ready");
        std::thread::spawn(move || linhas.map_while(Result::ok).for_each(drop));
        let mut pedido = format!("ws://127.0.0.1:{porta}/").into_client_request().unwrap();
        pedido.headers_mut().insert("Origin", HeaderValue::from_static("tauri://localhost"));
        let (ws, _) = tungstenite::connect(pedido).expect("handshake");
        if let MaybeTlsStream::Plain(stream) = ws.get_ref() {
            let _ = stream.set_read_timeout(Some(Duration::from_millis(20)));
        }
        Self {
            filho,
            dir,
            ws,
            seq: 0,
            previas: 0,
            mensagens: Vec::new(),
        }
    }

    fn log(&self) -> String {
        std::fs::read_to_string(self.dir.join("sidecar.log")).unwrap_or_default()
    }

    fn ler(&mut self) {
        match self.ws.read() {
            Ok(Message::Text(texto)) => {
                let v: Value = serde_json::from_str(&texto).expect("JSON no fio");
                if v["t"] == "ping" {
                    let _ = self.ws.send(Message::text(json!({"t": "pong", "n": v["n"]}).to_string()));
                }
                if let Some(seq) = v["seq"].as_u64() {
                    let _ = self.ws.send(Message::text(json!({"t": "ack", "ack": seq}).to_string()));
                }
                self.mensagens.push(v);
            }
            Ok(Message::Binary(_)) => self.previas += 1,
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(e) => panic!("erro no fio: {e}"),
        }
    }

    fn ler_por(&mut self, janela: Duration) {
        let fim = Instant::now() + janela;
        while Instant::now() < fim {
            self.ler();
        }
    }

    fn ate(&mut self, prazo: Duration, o_que: &str, mut pronto: impl FnMut(&Self) -> bool) {
        let fim = Instant::now() + prazo;
        while !pronto(self) {
            assert!(Instant::now() < fim, "{o_que} não aconteceu em {prazo:?}\n{}", self.log());
            self.ler();
        }
    }

    fn enviar(&mut self, mut mensagem: Value) {
        self.seq += 1;
        mensagem["seq"] = json!(self.seq);
        self.ws.send(Message::text(mensagem.to_string())).expect("envio");
    }
}

fn camera(x: f64) -> Value {
    json!({
        "projection": "perspective", "position": {"x": x, "y": -10.0, "z": 2.0}, "target": {"x": 0.0, "y": 0.0, "z": 2.0},
        "up": {"x": 0.0, "y": 0.0, "z": 1.0}, "fovY": 1.0, "orthoHeight": 0.0, "near": 0.1, "far": 1000.0
    })
}

#[test]
fn a_previa_segue_a_camera_depois_de_cada_captura() {
    if let Err(error) = FrameGraph::new(64, 48) {
        eprintln!("previa_depois_da_captura: sem GPU/wgpu, teste ignorado ({error})");
        return;
    }
    let mut s = Sessao::abrir();
    let saida = s.dir.display().to_string();
    s.ate(Duration::from_secs(10), "hello", |s| s.mensagens.iter().any(|v| v["t"] == "hello"));
    s.enviar(json!({
        "t": "welcome", "protocol": "1.2", "api": "1.0", "sessionId": "s_previa_captura",
        "granted": ["scene.read", "events.subscribe", "camera.read", "camera.write", "render.control", "render.still", "render.preview"],
        "denied": [], "heartbeatMs": 5000, "cameraMode": "follow-hestia",
        "render": {"contract": "render-scene/1.2", "sceneRevision": 7, "settingsRev": 1, "outputRoots": [saida.clone()], "preview": "ws"},
        "resumed": false
    }));
    s.enviar(serde_json::to_value(common::snapshot_without_blobs(&common::empty_snapshot(7), 2)).unwrap());
    let settings = render_core::settings::RenderSettings::default().to_wire_value();
    s.enviar(json!({"t": "render.settings.set", "settingsRev": 1, "settings": settings}));
    s.enviar(json!({"t": "camera.update", "cameraRev": 1, "origin": "hestia", "camera": camera(8.0)}));
    s.ate(Duration::from_secs(60), "o primeiro quadro", |s| s.previas > 0);

    // A vista é usada um tempo antes da captura: a numeração das leituras avança.
    let mut rev = 1;
    for _ in 0..150 {
        rev += 1;
        s.enviar(json!({"t": "camera.update", "cameraRev": rev, "origin": "hestia", "camera": camera(8.0 + f64::from(rev) * 0.05)}));
        s.ler_por(Duration::from_millis(40));
    }

    for n in 1..=2 {
        s.ate(Duration::from_secs(120), "o aquecimento da captura", |s| {
            s.log().matches("aquecimento da captura: pronto").count() >= n
        });
        let job = format!("still_{n}");
        s.enviar(json!({
            "t": "render.still.request", "id": job, "jobId": job, "sceneRevision": 7, "cameraRev": rev,
            "camera": camera(8.0 + f64::from(rev) * 0.05), "settingsRev": 1, "settings": settings,
            "output": {"dir": saida, "basename": job, "width": 640, "height": 360, "formats": ["png"], "samples": 4,
                       "alpha": false, "layers": [], "layerFormat": "exr", "objectIdMap": false},
            "deterministic": true, "seed": 42, "deadlineMs": 120_000
        }));
        s.ate(Duration::from_secs(120), "o fim da captura", |s| {
            s.mensagens.iter().any(|v| v["t"] == "render.job.done" && v["jobId"] == job.as_str())
        });
        s.ler_por(Duration::from_secs(3));

        let antes = s.previas;
        rev += 1;
        s.enviar(json!({"t": "camera.update", "cameraRev": rev, "origin": "hestia", "camera": camera(-4.0 - f64::from(n as u32))}));
        s.ate(Duration::from_secs(5), "o quadro da câmera nova depois da captura", |s| s.previas > antes);
    }
}
