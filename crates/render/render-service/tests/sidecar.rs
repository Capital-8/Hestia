//! Testes de processo do sidecar nativo (`PLANO-F1` F1.6; `T-V1-050`, `PROTOCOLO §10 #1/#17`,
//! `ARQUITETURA-RUST §9 #4`).
//!
//! Sobe o binário real (`CARGO_BIN_EXE_hestia-renderer`), descobre a porta pelo `ready`, faz o
//! handshake com HMAC calculado do arquivo de token e exercita recusa de origem, bloqueio por
//! falhas, snapshot e encerramento limpo. Nenhum teste imprime o token: ele é procurado para
//! **provar a ausência** em stdout e no log.

mod common;

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use render_service::auth;
use render_service::frame_graph::FrameGraph;
use render_service::preview::ws;
use serde_json::{json, Value};
use tungstenite::client::IntoClientRequest;
use tungstenite::http::HeaderValue;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

/// Sonda de GPU compartilhada para pular captura real do sidecar quando o CI não tem adaptador wgpu.
fn gpu_available(teste: &str) -> bool {
    static AVAILABLE: std::sync::OnceLock<Result<(), String>> = std::sync::OnceLock::new();
    match AVAILABLE.get_or_init(|| FrameGraph::new(64, 48).map(|_| ()).map_err(|e| e.to_string())) {
        Ok(()) => true,
        Err(error) => {
            eprintln!("sidecar ({teste}): teste ignorado — sem GPU/wgpu nesta máquina ({error})");
            false
        }
    }
}

struct Sidecar {
    child: Child,
    stdout: Arc<Mutex<Vec<String>>>,
    stderr: Arc<Mutex<Vec<String>>>,
    token_path: PathBuf,
    log_path: PathBuf,
    dir: PathBuf,
    ready: Option<Value>,
}

impl Sidecar {
    fn start(nome: &str, extra: &[&str]) -> Self {
        Self::start_with_env(nome, extra, &[])
    }

    fn start_with_env(nome: &str, extra: &[&str], envs: &[(&str, &str)]) -> Self {
        let dir = std::env::temp_dir().join(format!("hestia-f16-it-{nome}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let token_path = dir.join("token");
        let log_path = dir.join("sidecar.log");
        let mut command = Command::new(env!("CARGO_BIN_EXE_hestia-renderer"));
        command
            .arg("--port")
            .arg("0")
            .arg("--token-file")
            .arg(&token_path)
            .arg("--log-file")
            .arg(&log_path)
            .arg("--log-level")
            .arg("debug")
            .args(extra)
            .envs(envs.iter().copied())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = command.spawn().expect("binário do sidecar");
        let stdout = Arc::new(Mutex::new(Vec::new()));
        let stderr = Arc::new(Mutex::new(Vec::new()));
        let out = Arc::clone(&stdout);
        let err_lines = Arc::clone(&stderr);
        let mut out_pipe = child.stdout.take().unwrap();
        let mut err_pipe = child.stderr.take().unwrap();
        std::thread::spawn(move || {
            let reader = BufReader::new(&mut out_pipe);
            for line in reader.lines().map_while(Result::ok) {
                out.lock().unwrap().push(line);
            }
        });
        std::thread::spawn(move || {
            let reader = BufReader::new(&mut err_pipe);
            for line in reader.lines().map_while(Result::ok) {
                err_lines.lock().unwrap().push(line);
            }
        });
        let mut sidecar = Self {
            child,
            stdout,
            stderr,
            token_path,
            log_path,
            dir,
            ready: None,
        };
        sidecar.wait_ready();
        sidecar
    }

    fn wait_ready(&mut self) -> Value {
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if let Some(ready) = &self.ready {
                return ready.clone();
            }
            let lines = self.stdout.lock().unwrap().clone();
            if let Some(ready) = lines.iter().find_map(|line| {
                let value: Value = serde_json::from_str(line).ok()?;
                (value["t"] == "ready").then_some(value)
            }) {
                self.ready = Some(ready.clone());
                return ready;
            }
            if let Some(status) = self.child.try_wait().unwrap() {
                panic!("sidecar saiu antes do ready ({status}):\nstdout: {lines:?}\nstderr: {:?}", self.stderr());
            }
            assert!(Instant::now() < deadline, "sem ready em 10 s: stdout {:?}", lines);
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn port(&mut self) -> u16 {
        u16::try_from(self.wait_ready()["port"].as_u64().expect("porta no ready")).unwrap()
    }

    fn token(&self) -> String {
        std::fs::read_to_string(&self.token_path)
            .expect("token criado no primeiro boot")
            .trim()
            .to_owned()
    }

    fn connect(&mut self, origin: &'static str) -> Result<Ws, String> {
        let port = self.port();
        let mut request = format!("ws://127.0.0.1:{port}/").into_client_request().map_err(|e| e.to_string())?;
        request.headers_mut().insert("Origin", HeaderValue::from_static(origin));
        let (ws, _) = tungstenite::connect(request).map_err(|e| e.to_string())?;
        set_timeout(&ws);
        Ok(ws)
    }

    fn connect_ok(&mut self) -> Ws {
        self.connect("tauri://localhost").expect("handshake aceito")
    }

    fn stdout_lines(&self) -> Vec<String> {
        self.stdout.lock().unwrap().clone()
    }

    fn stderr(&self) -> Vec<String> {
        self.stderr.lock().unwrap().clone()
    }

    fn log_text(&self) -> String {
        std::fs::read_to_string(&self.log_path).unwrap_or_default()
    }

    fn wait_log(&self, needle: &str) -> String {
        self.wait_log_within(needle, Duration::from_secs(5))
    }

    /// Espera uma linha de log só até `timeout` — prova que a ação aconteceu **agora**, não no
    /// instante do uptime de uma conexão anterior.
    fn wait_log_within(&self, needle: &str, timeout: Duration) -> String {
        let deadline = Instant::now() + timeout;
        loop {
            let text = self.log_text();
            if text.contains(needle) {
                return text;
            }
            assert!(Instant::now() < deadline, "log sem {needle:?} em {timeout:?}:\n{text}");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn wait_exit(&mut self, timeout: Duration) -> ExitStatus {
        let deadline = Instant::now() + timeout;
        loop {
            if let Some(status) = self.child.try_wait().unwrap() {
                return status;
            }
            if Instant::now() >= deadline {
                let _ = self.child.kill();
                panic!(
                    "sidecar não encerrou em {timeout:?}; stdout {:?} stderr {:?}",
                    self.stdout_lines(),
                    self.stderr()
                );
            }
            std::thread::sleep(Duration::from_millis(20));
        }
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

fn set_read_timeout(ws: &Ws, timeout: Option<Duration>) {
    if let MaybeTlsStream::Plain(stream) = ws.get_ref() {
        let _ = stream.set_read_timeout(timeout);
    }
}

fn read_timeout(ws: &Ws) -> Option<Duration> {
    match ws.get_ref() {
        MaybeTlsStream::Plain(stream) => stream.read_timeout().ok().flatten(),
        _ => None,
    }
}

/// 20 s: o still completo agora roda RT por amostra jitterada e leva ~5 s em máquina carregada.
fn set_timeout(ws: &Ws) {
    set_read_timeout(ws, Some(Duration::from_secs(20)));
}

/// Confirma quadros numerados do sidecar (`PROTOCOLO §1.1`): `hello`, terminais de job e
/// `scene.resync` consomem `seq` e exigem `ack`; sem ele a sessão morre em `ack_timeout`
/// (`ACK_TIMEOUT_MS` = 5 s) — com o still de 16 amostras jitteradas (F4.5) a sessão passa dos
/// 5 s e o `bye` chegava numa conexão já fechada. Centralizado aqui, o host fica conforme.
fn ack_numbered(ws: &mut Ws, value: &Value) {
    if let Some(seq) = value["seq"].as_u64().and_then(|n| u32::try_from(n).ok()) {
        let _ = ws.send(Message::text(json!({ "t": "ack", "ack": seq }).to_string()));
    }
}

/// Lê o que chegar durante `window` e devolve os JSON recebidos; timeout **não** é falha. Serve
/// para provar ausência (ex.: `ack` precoce) sem depender do instante do próximo `read`.
fn recv_json_during(ws: &mut Ws, window: Duration) -> Vec<Value> {
    let previous = read_timeout(ws);
    set_read_timeout(ws, Some(Duration::from_millis(50)));
    let deadline = Instant::now() + window;
    let mut frames = Vec::new();
    while Instant::now() < deadline {
        match ws.read() {
            Ok(Message::Text(text)) => {
                let value: Value = serde_json::from_str(&text).expect("JSON no fio");
                ack_numbered(ws, &value);
                frames.push(value);
            }
            Ok(Message::Ping(_) | Message::Pong(_) | Message::Frame(_)) => {}
            // F1.10: a prévia agora publica `HSR1 kind=2` a 30 Hz; é transiente e não é o que
            // estes testes de dispatch/job esperam. Qualquer outro binário continua errado.
            Ok(Message::Binary(bytes)) if ws::is_preview_frame(&bytes) => {}
            Ok(Message::Binary(_)) => panic!("binário inesperado antes dos chunks"),
            Ok(Message::Close(frame)) => panic!("sidecar fechou antes da mensagem: {frame:?}"),
            Err(tungstenite::Error::Io(error)) if matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(error) => panic!("erro no fio durante a janela: {error}"),
        }
    }
    set_read_timeout(ws, previous);
    frames
}

/// Lê até `pred` casar (ou `timeout`), em fatias curtas para não deixar o heartbeat de 5 s
/// fechar a conexão enquanto se espera o fim de um job real.
fn recv_until(ws: &mut Ws, timeout: Duration, mut pred: impl FnMut(&Value) -> bool) -> Vec<Value> {
    let deadline = Instant::now() + timeout;
    let mut frames = Vec::new();
    while Instant::now() < deadline {
        frames.extend(recv_json_during(ws, Duration::from_millis(50)));
        if frames.iter().any(&mut pred) {
            break;
        }
    }
    frames
}

fn recv_json(ws: &mut Ws) -> Value {
    loop {
        match ws.read().expect("quadro do sidecar") {
            Message::Text(text) => {
                let value: Value = serde_json::from_str(&text).expect("JSON no fio");
                ack_numbered(ws, &value);
                return value;
            }
            Message::Ping(_) | Message::Pong(_) => {}
            Message::Close(frame) => panic!("sidecar fechou antes da mensagem: {frame:?}"),
            // Prévia (F1.10) é transiente e pode chegar entre dois quadros numerados.
            Message::Binary(bytes) if ws::is_preview_frame(&bytes) => {}
            Message::Binary(_) => panic!("binário inesperado neste teste"),
            Message::Frame(_) => {}
        }
    }
}

/// Ignora `ping`/`pong` (heartbeat independente) para os testes de dispatch.
fn recv_control(ws: &mut Ws) -> Value {
    loop {
        let value = recv_json(ws);
        // `render.job.progress` (F1.11) e `render.prepare.stage` (Pilar 3) são transientes e podem
        // chegar entre o `accepted` e o `ack`; os testes desta suíte esperam os frames numerados/terminais.
        if !matches!(value["t"].as_str(), Some("ping" | "pong" | "render.job.progress" | "render.prepare.stage")) {
            return value;
        }
    }
}

fn send(ws: &mut Ws, value: Value) {
    ws.send(Message::text(value.to_string())).expect("envio ao sidecar");
}

/// Handshake completo: hello → auth → auth.ok. Devolve o token e o nonce do plugin.
fn auth_handshake(ws: &mut Ws, token: &str) -> (String, String) {
    let hello = recv_json(ws);
    assert_eq!(hello["t"], "hello");
    let render = &hello["render"];
    assert_eq!(render["protocol"], "1.2");
    assert!(render["limits"]["maxEntities"].as_u64().unwrap() > 0);
    let features: Vec<&str> = render["features"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
    for feature in [
        "mesh.inline",
        "mesh.blob",
        "mesh.normals",
        "mesh.uvs",
        "material.metalness",
        "material.alpha",
        "terrain.plane",
    ] {
        assert!(features.contains(&feature), "hello.render.features sem {feature}: {features:?}");
    }
    // F1.9 (ALTO-2): sem `HESTIA_PREVIEW_SHM` o `plan` anuncia o fallback `ws`, não `none`.
    // `none` fica reservado a headless e `HESTIA_PREVIEW=none`.
    assert_eq!(render["preview"], "ws", "sem HESTIA_PREVIEW_SHM o canal é o fallback ws");
    assert!(render.get("shm").is_none(), "sem segmento não há bloco shm");
    assert!(render.get("web").is_none(), "web é F1.17");
    let nonce_plugin = hello["auth"]["nonce"].as_str().expect("nonce do plugin").to_owned();
    let nonce_host = auth::novo_nonce();
    let proof = auth::prova(token, "hestia-host", &nonce_plugin, &nonce_host);
    send(ws, json!({"t": "auth", "nonce": nonce_host, "proof": proof}));
    let ok = recv_json(ws);
    assert_eq!(ok["t"], "auth.ok");
    let plugin_proof = ok["proof"].as_str().expect("prova do plugin");
    assert!(
        auth::confere(token, "hestia-plugin", &nonce_plugin, &nonce_host, plugin_proof),
        "o plugin precisa provar o mesmo token"
    );
    (token.to_owned(), nonce_plugin)
}

fn welcome(seq: u32, session: &str) -> Value {
    json!({
        "t": "welcome",
        "seq": seq,
        "protocol": "1.2",
        "api": "1.0",
        "sessionId": session,
        "granted": ["scene.read", "events.subscribe", "camera.read", "camera.write", "render.control", "render.still"],
        "denied": [],
        "heartbeatMs": 5000,
        "cameraMode": "follow-hestia",
        // F1.11: o host anuncia as raízes de saída; sem elas o still é `bad_output` (M3).
        "render": {
            "contract": "render-scene/1.2",
            "sceneRevision": 7,
            "settingsRev": 1,
            "outputRoots": [std::env::temp_dir().display().to_string()],
            // O host confirma o canal anunciado no hello (sem shm ⇒ `ws`).
            "preview": "ws"
        },
        "resumed": false
    })
}

/// Snapshot válido de fumaça (`CONTRATO-CENA §3`): o serviço aplica o snapshot real da F1.4,
/// então o fixture precisa passar por `validate_snapshot` — antes da integração bastava `revision`.
fn snapshot_message(seq: u32, revision: u64) -> Value {
    use render_core::scene::{SceneEntity, SceneHash, SceneSnapshot};
    let mut snapshot = SceneSnapshot {
        contract: render_core::params::SCENE_CONTRACT.to_owned(),
        project_id: "p_f16".to_owned(),
        project_name: "Handshake F1.6".to_owned(),
        revision,
        units: Default::default(),
        axes: Default::default(),
        scene_hash: SceneHash::sha256("0".repeat(64)),
        entities: vec![SceneEntity::new("a", "wall")],
        materials: Vec::new(),
        textures: Vec::new(),
        lights: Vec::new(),
        camera: render_core::Camera::default(),
        terrain: Default::default(),
        visibility: Default::default(),
        overrides: Default::default(),
    };
    snapshot.scene_hash = SceneHash::sha256(render_core::scene_hash(&snapshot));
    json!({ "t": "scene.snapshot", "seq": seq, "snapshot": snapshot })
}

#[test]
fn ready_handshake_snapshot_bye_sem_vazar_token() {
    let mut sidecar = Sidecar::start("handshake", &[]);
    let ready = sidecar.wait_ready().clone();
    assert!(ready["port"].as_u64().unwrap() > 0);
    assert_eq!(ready["pid"].as_u64().unwrap(), u64::from(sidecar.child.id()));
    assert_eq!(ready["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(ready["protocol"], "1.2");

    let token = sidecar.token();
    assert_eq!(token.len(), 64, "token de 256 bits em hexadecimal");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(&sidecar.token_path).unwrap().permissions().mode() & 0o777, 0o600);
    }
    let token_created = sidecar
        .stdout_lines()
        .into_iter()
        .find(|line| line.contains("token_created"))
        .expect("evento token_created");
    assert!(token_created.contains("path"), "token_created informa o caminho");
    assert!(!token_created.contains(&token), "token_created nunca carrega o valor");

    let mut ws = sidecar.connect_ok();
    auth_handshake(&mut ws, &token);

    // Estado inicial + snapshot inline: ack só depois de a mensagem lógica ser aceita.
    send(&mut ws, welcome(1, "s_test"));
    let ack = recv_json(&mut ws);
    assert_eq!(ack["t"], "ack");
    assert_eq!(ack["ack"], 1);
    send(&mut ws, snapshot_message(2, 7));
    let ack = recv_json(&mut ws);
    assert_eq!(ack["t"], "ack");
    assert_eq!(ack["ack"], 2);
    let log = sidecar.wait_log("scene.snapshot aplicado");
    assert!(log.contains("revisão 7"), "snapshot aplicado com a revisão da cena:\n{log}");

    // Fechamento limpo: bye → processo sai sem órfão.
    send(&mut ws, json!({"t": "bye", "reason": "view_closed"}));
    let status = sidecar.wait_exit(Duration::from_secs(2));
    assert_eq!(status.code(), Some(0), "bye encerra com código 0");

    // O token nunca aparece no stdout nem no log.
    let stdout = sidecar.stdout_lines().join("\n");
    let stderr = sidecar.stderr().join("\n");
    let log = sidecar.log_text();
    assert!(!stdout.contains(&token), "stdout sem token:\n{stdout}");
    assert!(!stderr.contains(&token), "stderr sem token:\n{stderr}");
    assert!(!log.contains(&token), "log sem token:\n{log}");
    assert!(log.contains("\"level\""), "log JSONL com nível");
}

#[test]
fn origem_desconhecida_recusada_antes_do_hello() {
    let mut sidecar = Sidecar::start("origem", &[]);
    let port = sidecar.port();

    let mut raw = TcpStream::connect(("127.0.0.1", port)).unwrap();
    raw.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
    let request = format!(
        "GET / HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: https://evil.example\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n"
    );
    raw.write_all(request.as_bytes()).unwrap();
    let mut response = String::new();
    raw.read_to_string(&mut response).unwrap();
    assert!(response.contains("403"), "origem estranha recebe 403:\n{response}");
    assert!(!response.contains("hello"), "recusa acontece antes do hello:\n{response}");

    // O processo continua vivo e aceita a origem do Hestia.
    let mut ws = sidecar.connect_ok();
    auth_handshake(&mut ws, &sidecar.token());
    assert!(sidecar.wait_log("handshake recusado").contains("Origin não permitida"));
    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

#[test]
fn tres_falhas_bloqueiam_e_o_bloqueio_expira() {
    let mut sidecar = Sidecar::start("lockout", &["--lock-seconds", "1"]);
    let wrong = auth::gerar_token();
    for _ in 0..3 {
        let mut ws = sidecar.connect_ok();
        let hello = recv_json(&mut ws);
        let nonce_plugin = hello["auth"]["nonce"].as_str().unwrap();
        let nonce_host = auth::novo_nonce();
        let proof = auth::prova(&wrong, "hestia-host", nonce_plugin, &nonce_host);
        send(&mut ws, json!({"t": "auth", "nonce": nonce_host, "proof": proof}));
        let error = recv_json(&mut ws);
        assert_eq!(error["t"], "error");
        assert_eq!(error["error"]["code"], "auth_failed");
        assert_eq!(error["error"]["fatal"], true);
    }
    assert!(
        sidecar.connect("tauri://localhost").is_err(),
        "depois de 3 falhas o handshake é recusado sem hello"
    );
    std::thread::sleep(Duration::from_millis(1_200));
    let mut ws = sidecar.connect_ok();
    auth_handshake(&mut ws, &sidecar.token());
    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

#[test]
fn env_hestia_preview_shm_anuncia_o_bloco_no_hello() {
    let name = format!("hestia-render-preview-{}-0123456789abcdef0123456789abcdef", std::process::id());
    let mut sidecar = Sidecar::start_with_env("shm", &["--no-require-token"], &[("HESTIA_PREVIEW_SHM", name.as_str())]);
    assert_eq!(sidecar.wait_ready()["preview"], "shm");
    let mut ws = sidecar.connect_ok();
    let hello = recv_json(&mut ws);
    assert_eq!(hello["t"], "hello");
    assert_eq!(hello["render"]["preview"], "shm");
    let shm = &hello["render"]["shm"]["preview"];
    assert_eq!(shm["slots"], 3);
    assert_eq!(shm["strideAlign"], 256);
    assert_eq!(shm["maxWidth"], 1920);
    assert_eq!(shm["maxHeight"], 1080);
    assert_eq!(shm["header"], "HSPV");
    assert_eq!(shm["version"], 1);
    assert_eq!(shm["unlinkAfterFirstFrame"], true);
    assert!(hello["render"]["texture"]["maxDimension"].as_u64().unwrap() > 0);
    assert!(hello["render"].get("web").is_none(), "web é F1.17");
    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

#[test]
fn parent_pid_encerra_o_filho_sem_orfao() {
    let mut parent = Command::new("sh").arg("-c").arg("sleep 0.4").spawn().expect("pai de teste");
    let parent_pid = parent.id();
    let mut sidecar = Sidecar::start("parent", &["--no-require-token", "--headless", "--parent-pid", &parent_pid.to_string()]);
    sidecar.wait_ready();
    parent.wait().unwrap();
    let status = sidecar.wait_exit(Duration::from_secs(3));
    assert_eq!(status.code(), Some(0), "o filho sai sozinho quando o pai desaparece");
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

/// `PLANO-F1 F1.7` no binário real: settings inválido não aplica nem derruba, override é
/// read-only, `camera.set` é recusado em `follow-hestia`, pin velho é `stale_scene`, e o
/// caminho cena + settings chega a `preview`.
#[test]
fn dispatch_settings_overrides_camera_e_pins_no_servico() {
    let mut sidecar = Sidecar::start("dispatch", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    let hello = recv_json(&mut ws);
    assert_eq!(hello["t"], "hello");
    let manifest = &hello["manifest"]["capabilities"];
    assert!(manifest.as_array().unwrap().iter().any(|cap| cap == "render.control"));
    send(&mut ws, welcome(1, "s_dispatch"));
    assert_eq!(recv_control(&mut ws)["ack"], 1);
    send(&mut ws, snapshot_message(2, 7));
    assert_eq!(recv_control(&mut ws)["ack"], 2);

    // Settings inválido: ack (seq consumida) + erro claro, sem clamp e sem fechar.
    let mut bad = settings_value();
    bad["atmosphere"]["timeOfDay"] = json!(25);
    send(&mut ws, json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": bad}));
    let ack = recv_control(&mut ws);
    assert_eq!(ack["t"], "ack");
    assert_eq!(ack["ack"], 3);
    let error = recv_control(&mut ws);
    assert_eq!(error["t"], "error", "settings inválido é erro de aplicação: {error}");
    assert_eq!(error["error"]["code"], "invalid_settings");
    assert_eq!(error["error"]["fatal"], false);

    // Settings válido: aplica e a primeira cena + settings levam a `preview`.
    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 4, "settingsRev": 1, "settings": settings_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 4);
    assert!(sidecar.wait_log("fase preview").contains("fase preview"));

    // Override entra no store read-only (sem novo snapshot); `overrides.state` devolve o mapa.
    send(
        &mut ws,
        json!({"t": "overrides.set", "seq": 5, "materialId": "m1", "override": {"color": "#aabbcc"}}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 5);
    send(&mut ws, json!({"t": "overrides.state", "seq": 6}));
    assert_eq!(recv_control(&mut ws)["ack"], 6);
    let state = recv_control(&mut ws);
    assert_eq!(state["t"], "overrides.state");
    assert_eq!(state["overrides"]["m1"]["color"], "#aabbcc");
    let log = sidecar.log_text();
    assert_eq!(log.matches("scene.snapshot aplicado").count(), 1, "override não reaplica a cena");

    // `camera.set` não move a câmera em follow-hestia.
    send(&mut ws, json!({"t": "camera.set", "seq": 7, "camera": camera_value(), "cameraRev": 1}));
    let error = recv_control(&mut ws);
    assert_eq!(error["t"], "error");
    assert_eq!(error["error"]["code"], "bad_request");
    assert_eq!(recv_control(&mut ws)["ack"], 7);

    // Pin de cena velho: `render.job.error{stale_scene}` antes de qualquer job.
    let still = json!({
        "t": "render.still.request",
        "seq": 8,
        "id": "job_pins",
        "jobId": "job_pins",
        "sceneRevision": 0,
        "camera": camera_value(),
        "settingsRev": 1,
        "settings": settings_value(),
        "output": {
            "dir": "/tmp",
            "basename": "casa_dispatch",
            "width": 1280,
            "height": 720,
            "formats": ["png"],
            "samples": 32,
            "alpha": false,
            "layers": [],
            "layerFormat": "exr",
            "objectIdMap": false
        },
        "deterministic": true,
        "seed": 42,
        "deadlineMs": 300000
    });
    send(&mut ws, still.clone());
    let mut job_error = None;
    let mut acked = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.error") => job_error = Some(frame),
            Some("ack") => acked = frame["ack"].as_u64(),
            other => panic!("frame inesperado no pin: {other:?} {frame}"),
        }
    }
    assert_eq!(acked, Some(8));
    let job_error = job_error.expect("render.job.error do pin");
    assert_eq!(job_error["code"], "stale_scene");
    assert_eq!(job_error["jobId"], "job_pins");

    // T-V1-051: feature não anunciada (`layers`) é `unsupported_feature`, sem fallback.
    let mut layered = still;
    layered["seq"] = json!(9);
    layered["id"] = json!("job_layers");
    layered["jobId"] = json!("job_layers");
    layered["sceneRevision"] = json!(7);
    layered["output"]["layers"] = json!(["alpha"]);
    send(&mut ws, layered);
    let mut unsupported = None;
    let mut acked = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.error") => unsupported = Some(frame["code"].as_str().unwrap_or_default().to_owned()),
            Some("ack") => acked = frame["ack"].as_u64(),
            other => panic!("frame inesperado em layers: {other:?} {frame}"),
        }
    }
    assert_eq!(acked, Some(9));
    assert_eq!(unsupported.as_deref(), Some("unsupported_feature"));

    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// `hello.resume` recusado pelo host vira `scene.resync{resume_mismatch}` na reconexão.
#[test]
fn resume_recusado_pede_snapshot_com_resume_mismatch() {
    let mut sidecar = Sidecar::start("resume", &["--no-require-token"]);
    {
        let mut ws = sidecar.connect_ok();
        recv_json(&mut ws);
        send(&mut ws, welcome(1, "s_resume"));
        assert_eq!(recv_control(&mut ws)["ack"], 1);
        send(&mut ws, snapshot_message(2, 7));
        assert_eq!(recv_control(&mut ws)["ack"], 2);
        // Fecha o socket sem `bye`: o processo continua para a reconexão do supervisor.
    }
    let mut ws = sidecar.connect_ok();
    let hello = recv_json(&mut ws);
    assert_eq!(hello["t"], "hello");
    assert_eq!(hello["resume"]["sessionId"], "s_resume");
    assert_eq!(hello["resume"]["lastRevision"], 7);
    send(&mut ws, welcome(1, "s_resume"));
    let mut ack = None;
    let mut resync = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("ack") => ack = Some(frame["ack"].as_u64()),
            Some("scene.resync") => resync = Some(frame),
            other => panic!("frame inesperado no resume: {other:?} {frame}"),
        }
    }
    assert_eq!(ack, Some(Some(1)));
    let resync = resync.expect("scene.resync de resume_mismatch");
    assert_eq!(resync["reason"], "resume_mismatch");
    assert!(resync["id"].as_str().is_some_and(|id| id.starts_with("rs_")), "M5: resync tem id: {resync}");
    send(&mut ws, snapshot_message(2, 7));
    assert_eq!(recv_control(&mut ws)["ack"], 2);
    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

fn send_scene_json(ws: &mut Ws, message: &render_protocol::Message) {
    let text = serde_json::to_string(message).expect("mensagem de cena serializa");
    ws.send(Message::text(text)).expect("envio da cena");
}

fn send_binary_frame(ws: &mut Ws, frame: &[u8]) {
    ws.send(Message::Binary(frame.to_vec())).expect("envio do chunk");
}

/// `M6`/`PROTOCOLO §1.5`: manifesto + 2 chunks pelo WebSocket; o `ack` só sai depois do BLAKE3.
#[test]
fn blob_pelo_websocket_manifesto_chunks_e_ack_depois_do_hash() {
    let mut sidecar = Sidecar::start("wsblob", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, welcome(1, "s_blob"));
    assert_eq!(recv_control(&mut ws)["ack"], 1);

    let (arrays, groups) = common::grid_arrays(8, 8);
    let fixture = common::blob_fixture_from_arrays(9, arrays, groups, 40, 2);
    assert!(fixture.frames.len() >= 2, "o teste precisa de chunks reais");

    send_scene_json(&mut ws, &fixture.message);
    let log = sidecar.wait_log(&format!("aguardando {} chunks", fixture.frames.len()));
    assert!(log.contains("aguardando"), "o ack não pode sair antes dos chunks");

    // Prova ativa do ack tardio: numa janela curta **antes** dos chunks não pode chegar `ack` do
    // snapshot (nem `error`). Só o log acima não distingue "retido" de "enviado e ainda não lido".
    let early = recv_json_during(&mut ws, Duration::from_millis(400));
    assert!(
        early.iter().all(|frame| !(frame["t"] == "ack" && frame["ack"] == 2)),
        "ack precoce antes de todos os chunks: {early:?}"
    );
    assert!(
        early.iter().all(|frame| frame["t"] != "error"),
        "snapshot válido não pode ser recusado antes dos chunks: {early:?}"
    );

    for frame in &fixture.frames {
        send_binary_frame(&mut ws, frame);
    }
    let ack = recv_json(&mut ws);
    assert_eq!(ack["t"], "ack");
    assert_eq!(ack["ack"], 2, "ack depois de todos os chunks verificados");
    assert!(sidecar.wait_log("scene aplicado: revisão 9").contains("scene aplicado"));

    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// `M6`/`PROTOCOLO §1.4`: hash errado no último chunk descarta o parcial e pede `blob_hash`.
#[test]
fn blob_com_hash_errado_pelo_websocket_pede_resync_blob_hash() {
    let mut sidecar = Sidecar::start("wsblob-hash", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, welcome(1, "s_blob_hash"));
    assert_eq!(recv_control(&mut ws)["ack"], 1);

    let (arrays, groups) = common::quad_arrays();
    let fixture = common::blob_fixture_from_arrays(9, arrays, groups, 20, 2);
    let snapshot: render_core::scene::SceneSnapshot = serde_json::from_value(common::snapshot_value(&fixture.message)).expect("snapshot tipado");
    let wrong = format!("blake3:{}", "0".repeat(64));
    let message = common::snapshot_message(
        &snapshot,
        2,
        Some(vec![common::manifest(
            fixture.blob_id,
            fixture.blob_bytes.len() as u64,
            fixture.frames.len() as u32,
            &wrong,
        )]),
    );
    send_scene_json(&mut ws, &message);
    for frame in &fixture.frames {
        send_binary_frame(&mut ws, frame);
    }
    let resync = recv_json(&mut ws);
    assert_eq!(resync["t"], "scene.resync");
    assert_eq!(resync["reason"], "blob_hash");
    assert!(resync["id"].as_str().is_some(), "resync numerado com id");

    // A sessão continua viva: um snapshot inline novo é aceito na sequência.
    let snapshot = common::inline_snapshot(10, vec![common::entity("e_depois", "wall")]);
    send_scene_json(&mut ws, &common::snapshot_without_blobs(&snapshot, 3));
    let ack = recv_json(&mut ws);
    assert_eq!(ack["t"], "ack");
    assert_eq!(ack["ack"], 3);
    assert!(sidecar.wait_log("revisão 10").contains("scene.snapshot aplicado"));

    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// `M4`/`T-V1-047` pelo **fio**: 1 M triângulos em 2 chunks de 16 MiB, JSON+WS+decode+validação.
#[test]
#[ignore = "gate de perf T-V1-047 no fio: cargo test --release --test sidecar -- --ignored --nocapture"]
fn snapshot_de_1m_triangulos_pelo_websocket_em_ate_3s() {
    let mut sidecar = Sidecar::start("wsperf", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, welcome(1, "s_perf"));
    assert_eq!(recv_control(&mut ws)["ack"], 1);

    let (arrays, groups) = common::grid_arrays(1_000, 500);
    let fixture = common::blob_fixture_from_arrays(1, arrays, groups, 16 * 1024 * 1024, 2);
    assert_eq!(fixture.frames.len(), 2, "~24 MiB em chunks de 16 MiB");

    let started = Instant::now();
    send_scene_json(&mut ws, &fixture.message);
    for frame in &fixture.frames {
        send_binary_frame(&mut ws, frame);
    }
    let ack = recv_json(&mut ws);
    let elapsed = started.elapsed();
    assert_eq!(ack["t"], "ack");
    assert_eq!(ack["ack"], 2);
    assert!(sidecar.wait_log("scene aplicado: revisão 1").contains("scene aplicado"));
    println!("snapshot 1 M triângulos pelo WS: {:.3} s", elapsed.as_secs_f64());
    assert!(elapsed.as_secs_f64() <= 3.0, "T-V1-047 no fio: {:.3} s > 3,0 s", elapsed.as_secs_f64());

    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// `M2-F16`: `ping` antes do token não renova a janela; a conexão muda morre em 5 s e libera o slot.
#[test]
fn ping_pre_auth_nao_segura_o_slot_unico() {
    let mut sidecar = Sidecar::start("preauth", &[]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    if let MaybeTlsStream::Plain(stream) = ws.get_ref() {
        stream.set_read_timeout(Some(Duration::from_millis(500))).unwrap();
    }

    let deadline = Instant::now() + Duration::from_secs(9);
    let mut saw_timeout = false;
    let mut n = 0_u32;
    loop {
        assert!(Instant::now() < deadline, "conexão pré-auth não foi encerrada em 5 s");
        n += 1;
        let _ = ws.send(Message::text(json!({"t": "ping", "n": n}).to_string()));
        match ws.read() {
            Ok(Message::Text(text)) => {
                let value: Value = serde_json::from_str(&text).unwrap();
                if value["error"]["code"] == "not_handshaken" {
                    saw_timeout = true;
                }
            }
            Ok(Message::Close(_)) => break,
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(_) => break,
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    assert!(saw_timeout, "o backend precisa reportar auth_timeout, não renovar por ping");

    // O slot volta a aceitar a conexão legítima.
    let mut ws = sidecar.connect_ok();
    auth_handshake(&mut ws, &sidecar.token());
    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// `M2-F16`: `bye` antes da autenticação fecha a conexão, **não** mata o processo.
#[test]
fn bye_pre_auth_fecha_so_a_conexao() {
    let mut sidecar = Sidecar::start("byepreauth", &[]);
    {
        let mut ws = sidecar.connect_ok();
        recv_json(&mut ws);
        send(&mut ws, json!({"t": "bye", "reason": "nao_autenticado"}));
        // Drena até o fechamento; o processo deve continuar vivo.
        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            match ws.read() {
                Ok(Message::Close(_)) | Err(_) => break,
                Ok(_) => {}
            }
            assert!(Instant::now() < deadline, "conexão pré-auth não fechou");
        }
    }
    assert!(sidecar.child.try_wait().unwrap().is_none(), "bye pré-auth não pode matar o sidecar");
    let mut ws = sidecar.connect_ok();
    auth_handshake(&mut ws, &sidecar.token());
    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// `M3-F16`/`PROTOCOLO §2.3`: mensagem sem a capacidade concedida recebe `permission_denied`.
#[test]
fn capacidade_nao_concedida_e_permission_denied() {
    let mut sidecar = Sidecar::start("capability", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    let mut welcome = welcome(1, "s_cap");
    welcome["granted"] = json!(["scene.read"]);
    send(&mut ws, welcome);
    assert_eq!(recv_control(&mut ws)["ack"], 1);

    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 2, "settingsRev": 1, "settings": settings_value()}),
    );
    let ack = recv_control(&mut ws);
    assert_eq!(ack["t"], "ack");
    assert_eq!(ack["ack"], 2, "seq consumida mesmo na recusa");
    let error = recv_control(&mut ws);
    assert_eq!(error["t"], "error");
    assert_eq!(error["error"]["code"], "permission_denied");
    assert!(!error["error"]["fatal"].as_bool().unwrap_or(false), "recusa não derruba a sessão");

    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// `B1` pelo fio: a última pose da conexão antiga deixa o relógio do portão avançado; após
/// reconectar, a primeira `camera.update` tem de aplicar **na hora**, não no uptime antigo.
#[test]
fn camera_update_aplica_logo_apos_a_reconexao() {
    let mut sidecar = Sidecar::start("reconnect-camera", &["--no-require-token"]);
    {
        let mut ws = sidecar.connect_ok();
        recv_json(&mut ws);
        send(&mut ws, welcome(1, "s_cam"));
        assert_eq!(recv_control(&mut ws)["ack"], 1);
        send(&mut ws, snapshot_message(2, 7));
        assert_eq!(recv_control(&mut ws)["ack"], 2);

        // Pose aplicada perto do fim da conexão: é esse instante que congelava a próxima.
        std::thread::sleep(Duration::from_millis(1_200));
        send(
            &mut ws,
            json!({"t": "camera.update", "seq": 3, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
        );
        assert_eq!(recv_control(&mut ws)["ack"], 3);
        sidecar.wait_log("cameraRev 1 aplicado");
        // Derruba o socket sem `bye`: o processo fica vivo para a reconexão do supervisor.
    }

    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    let mut resumed = welcome(1, "s_cam");
    resumed["resumed"] = json!(true);
    send(&mut ws, resumed);
    assert_eq!(recv_control(&mut ws)["ack"], 1);
    send(
        &mut ws,
        json!({"t": "camera.update", "seq": 2, "cameraRev": 2, "origin": "hestia", "camera": camera_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 2);
    // Com o bug, `next_apply_us` ficava em ~1,233 s no relógio novo e esta espera falharia.
    sidecar.wait_log_within("cameraRev 2 aplicado", Duration::from_millis(700));

    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

fn still_request(seq: u32, job: &str, scene_revision: u64) -> Value {
    json!({
        "t": "render.still.request",
        "seq": seq,
        "id": job,
        "jobId": job,
        "sceneRevision": scene_revision,
        "cameraRev": 1,
        "camera": camera_value(),
        "settingsRev": 1,
        "settings": settings_value(),
        "output": {
            "dir": std::env::temp_dir().display().to_string(),
            "basename": "casa_job",
            "width": 1280,
            "height": 720,
            "formats": ["png"],
            "samples": 32,
            "alpha": false,
            "layers": [],
            "layerFormat": "exr",
            "objectIdMap": false
        },
        "deterministic": true,
        "seed": 42,
        "deadlineMs": 300000
    })
}

/// Teto de espera do terminal de um job pelo fio (W40). É **só limite superior**: `recv_until` sai
/// assim que o terminal chega. Com as nuvens desligadas o still não paga o cache de direção (W32),
/// então 20 s cobrem a máquina sob fila sem esconder um job travado.
// fonte: ficha W40 (2026-11-26) — prazo teto de 20 s; os testes do fio saem no terminal.
const TERMINAL_DO_JOB_ATE: Duration = Duration::from_secs(20);

/// Teto do encerramento limpo depois do `bye` (W40). O job pode ter acabado de soltar o quadro da
/// GPU; com a máquina compartilhada carregada o término do processo passou de 2 s sem defeito.
/// É teto de diagnóstico: na máquina livre o processo sai em milissegundos.
// fonte: ficha W40 (2026-11-26) — 2 s fixos flocaram sob carga (job cancelado + GPU ocupada).
const ENCERRAMENTO_ATE: Duration = Duration::from_secs(10);

/// `bye` + dreno do socket até o fechamento. A prévia `ws` publica frames grandes (~1080p) e o
/// laço do sidecar é um só: se o cliente parar de ler, a escrita prende o laço e o `bye` nunca é
/// processado (o processo não sai). Um host real continua lendo; o teto é só diagnóstico.
fn encerra_pelo_bye(sidecar: &mut Sidecar, ws: &mut Ws) {
    send(ws, json!({"t": "bye", "reason": "test_done"}));
    let deadline = Instant::now() + ENCERRAMENTO_ATE;
    set_read_timeout(ws, Some(Duration::from_millis(50)));
    while Instant::now() < deadline {
        match ws.read() {
            // Fim limpo: o processo fechou o socket (ou mandou o close do WebSocket).
            Ok(Message::Close(_)) => break,
            Ok(_) => {}
            Err(tungstenite::Error::Io(error)) if matches!(error.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            // FIN/RST do processo que já está saindo.
            Err(_) => break,
        }
    }
    assert_eq!(sidecar.wait_exit(ENCERRAMENTO_ATE).code(), Some(0));
}

/// Settings dos testes de protocolo do job, com as nuvens desligadas (`density = 0`, sem cirros).
/// Estes testes exercitam o fio, não o céu: sem nuvens o plano não liga o passe
/// (`AtmospherePlan::from_settings` exige `density > 0`) e a captura não espera o cache de direção.
// fonte: ficha W40 (2026-11-26) — nuvens fora do still de protocolo; `atmosphere_link.rs` (`clouds = density > 0`).
fn settings_do_protocolo() -> Value {
    let mut settings = settings_value();
    settings["atmosphere"]["clouds"]["density"] = json!(0.0);
    settings["atmosphere"]["clouds"]["cirrus"] = json!(0.0);
    settings
}

/// `still_request` com os settings sem nuvens (W40).
fn still_request_do_protocolo(seq: u32, job: &str, scene_revision: u64) -> Value {
    let mut request = still_request(seq, job, scene_revision);
    request["settings"] = settings_do_protocolo();
    request
}

/// `M1`/`T-V1-002` pelo fio: o job do `still` é admitido pelo laço real; um segundo pedido recebe
/// `busy`, o delta durante o job fica bufferizado e o `render.cancel` é o terminal que o aplica.
#[test]
fn still_job_busy_delta_bufferizado_e_cancel_pelo_fio() {
    use render_core::scene::DeltaOp;
    if !gpu_available("still_job_busy_delta_bufferizado_e_cancel_pelo_fio") {
        return;
    }

    let mut sidecar = Sidecar::start("still-job", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, welcome(1, "s_job"));
    assert_eq!(recv_control(&mut ws)["ack"], 1);
    send(&mut ws, snapshot_message(2, 7));
    assert_eq!(recv_control(&mut ws)["ack"], 2);
    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 3);
    send(
        &mut ws,
        json!({"t": "camera.update", "seq": 4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 4);
    sidecar.wait_log("cameraRev 1 aplicado");

    // Job admitido no laço de controle (o pipeline de render é F1.11).
    send(&mut ws, still_request(5, "job_a", 7));
    let mut accepted = None;
    let mut acked = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.accepted") => accepted = Some(frame),
            Some("ack") => acked = frame["ack"].as_u64(),
            other => panic!("frame inesperado na admissão: {other:?} {frame}"),
        }
    }
    let accepted = accepted.expect("render.job.accepted");
    assert_eq!(accepted["jobId"], "job_a");
    assert_eq!(accepted["id"], "job_a", "L6: o aceite carrega o id do job");
    assert_eq!(accepted["re"], "job_a", "L6: resposta ecoa o `id` do pedido");
    assert_eq!(acked, Some(5));

    // Segundo still enquanto o job está ativo: `busy`, sem começar outro.
    send(&mut ws, still_request(6, "job_b", 7));
    let mut busy = None;
    let mut acked = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.error") => busy = Some(frame),
            Some("ack") => acked = frame["ack"].as_u64(),
            other => panic!("frame inesperado no busy: {other:?} {frame}"),
        }
    }
    let busy = busy.expect("render.job.error de busy");
    assert_eq!(busy["code"], "busy");
    assert_eq!(busy["jobId"], "job_b");
    assert_eq!(acked, Some(6));

    // Delta com base 7: acked e bufferizado — a revisão aplicada continua 7.
    let delta = common::delta_message(
        7,
        8,
        vec![DeltaOp::EntityUpdate {
            entity: common::entity("a", "door"),
        }],
        7,
    );
    send_scene_json(&mut ws, &delta);
    assert_eq!(recv_control(&mut ws)["ack"], 7);

    // Terminal do job pelo `render.cancel`: aplica o delta bufferizado.
    send(&mut ws, json!({"t": "render.cancel", "seq": 8, "id": "cancel_a", "jobId": "job_a"}));
    let mut cancelled = None;
    let mut acked = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.error") => cancelled = Some(frame),
            Some("ack") => acked = frame["ack"].as_u64(),
            other => panic!("frame inesperado no cancel: {other:?} {frame}"),
        }
    }
    let cancelled = cancelled.expect("terminal do cancel");
    assert_eq!(cancelled["code"], "cancelled");
    assert_eq!(cancelled["jobId"], "job_a");
    assert_eq!(acked, Some(8));
    sidecar.wait_log("deltas aplicados [8]");

    // A1: repetir o `render.cancel` do mesmo jobId (já terminal) é idempotente — só `ack`,
    // nunca `unknown_job` (`PROTOCOLO §3.12`).
    send(&mut ws, json!({"t": "render.cancel", "seq": 9, "id": "cancel_a2", "jobId": "job_a"}));
    let repeat = recv_json_during(&mut ws, Duration::from_millis(300));
    assert!(
        repeat.iter().any(|frame| frame["t"] == "ack" && frame["ack"] == 9),
        "cancel repetido precisa de ack: {repeat:?}"
    );
    assert!(
        repeat.iter().all(|frame| frame["t"] != "render.job.error"),
        "cancel repetido não emite error: {repeat:?}"
    );

    // A revisão só avança no terminal: um still pinando 8 agora é admitido.
    send(&mut ws, still_request(10, "job_c", 8));
    let mut accepted = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.accepted") => accepted = Some(frame),
            Some("ack") => assert_eq!(frame["ack"], 10),
            other => panic!("frame inesperado no still final: {other:?} {frame}"),
        }
    }
    assert_eq!(accepted.expect("job_c admitido")["jobId"], "job_c");
    send(&mut ws, json!({"t": "render.cancel", "seq": 11, "id": "cancel_c", "jobId": "job_c"}));
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        assert!(matches!(frame["t"].as_str(), Some("render.job.error" | "ack")), "frame inesperado: {frame}");
    }

    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// `A1-RR` (`REVISAO-F1.7 §7.3`): um job ativo **não** sobrevive à queda do socket. Sem o
/// terminal na queda, a reconexão herdava `busy` e o snapshot do `hello.resume` era recusado por
/// `JobActive`; a sessão ficava presa até reiniciar o processo.
#[test]
fn job_ativo_nao_sobrevive_a_queda_do_socket() {
    let mut sidecar = Sidecar::start("job-drop", &["--no-require-token"]);
    {
        let mut ws = sidecar.connect_ok();
        recv_json(&mut ws);
        send(&mut ws, welcome(1, "s_job_drop"));
        assert_eq!(recv_control(&mut ws)["ack"], 1);
        send(&mut ws, snapshot_message(2, 7));
        assert_eq!(recv_control(&mut ws)["ack"], 2);
        send(
            &mut ws,
            json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings_value()}),
        );
        assert_eq!(recv_control(&mut ws)["ack"], 3);
        send(
            &mut ws,
            json!({"t": "camera.update", "seq": 4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
        );
        assert_eq!(recv_control(&mut ws)["ack"], 4);
        sidecar.wait_log("cameraRev 1 aplicado");

        // Job aberto e sem terminal: o socket cai com `job_active = true`.
        send(&mut ws, still_request(5, "job_drop", 7));
        let mut accepted = None;
        let mut acked = None;
        for _ in 0..2 {
            let frame = recv_control(&mut ws);
            match frame["t"].as_str() {
                Some("render.job.accepted") => accepted = Some(frame),
                Some("ack") => acked = frame["ack"].as_u64(),
                other => panic!("frame inesperado na admissão do job_drop: {other:?} {frame}"),
            }
        }
        assert_eq!(accepted.expect("job_drop admitido")["jobId"], "job_drop");
        assert_eq!(acked, Some(5));
        // Derruba o socket sem `bye`/`render.cancel`: o processo fica vivo para reconectar.
    }

    let mut ws = sidecar.connect_ok();
    let hello = recv_json(&mut ws);
    assert_eq!(hello["resume"]["sessionId"], "s_job_drop");
    sidecar.wait_log_within("job encerrado por queda da conexão", Duration::from_secs(2));
    let mut resumed = welcome(1, "s_job_drop");
    resumed["resumed"] = json!(true);
    send(&mut ws, resumed);
    assert_eq!(recv_control(&mut ws)["ack"], 1);

    // A conexão nova não herda o job: o still é aceito, não `busy`.
    send(&mut ws, still_request(2, "job_after_drop", 7));
    let mut accepted = None;
    let mut busy = None;
    let mut acked = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.accepted") => accepted = Some(frame),
            Some("render.job.error") => busy = Some(frame),
            Some("ack") => acked = frame["ack"].as_u64(),
            other => panic!("frame inesperado após a queda: {other:?} {frame}"),
        }
    }
    assert_eq!(acked, Some(2));
    assert!(busy.is_none(), "A1-RR: job da conexão antiga não pode prender a nova: {busy:?}");
    let accepted = accepted.expect("still aceito depois da queda");
    assert_eq!(accepted["jobId"], "job_after_drop");
    assert_eq!(accepted["re"], "job_after_drop", "L6: o aceite ecoa o id do pedido");

    send(
        &mut ws,
        json!({"t": "render.cancel", "seq": 3, "id": "cancel_after", "jobId": "job_after_drop"}),
    );
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        assert!(
            matches!(frame["t"].as_str(), Some("render.job.error" | "ack")),
            "frame inesperado no cancel: {frame}"
        );
    }
    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// `L3`/`L4` pelo fio: a precedência dos pins é busy → cena → câmera → settings; um erro de job
/// de pedido **sem `id`** não carrega `re` (nem `null`); `camera.mode`/`event.connection`
/// consomem `seq` sem `ack`; `overrides.state` responde com `re`.
#[test]
fn pins_antes_dos_settings_e_notificacoes_do_1_1_nao_recebem_ack() {
    let mut sidecar = Sidecar::start("l3l4", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, welcome(1, "s_l3l4"));
    assert_eq!(recv_control(&mut ws)["ack"], 1);
    send(&mut ws, snapshot_message(2, 7));
    assert_eq!(recv_control(&mut ws)["ack"], 2);

    // Pedido sem `id` com cena, câmera e `settingsRev` divergentes: a cena vence. O hash não é
    // usado aqui porque hash presente precisa casar com o canônico antes dos pins (R3).
    let mut request = still_request(3, "job_noid", 0);
    request.as_object_mut().unwrap().remove("id");
    request.as_object_mut().unwrap().remove("settingsHash");
    request["cameraRev"] = json!(9);
    request["settingsRev"] = json!(9);
    send(&mut ws, request);
    let mut job_error = None;
    let mut acked = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.error") => job_error = Some(frame),
            Some("ack") => acked = frame["ack"].as_u64(),
            other => panic!("frame inesperado nos pins: {other:?} {frame}"),
        }
    }
    let job_error = job_error.expect("render.job.error do pin");
    assert_eq!(job_error["code"], "stale_scene", "L3: cena vence câmera/settings: {job_error}");
    assert!(
        job_error.get("re").is_none(),
        "L3: sem `id` no pedido, `re` fica ausente (nunca null): {job_error}"
    );
    assert_eq!(job_error["id"], "job_noid");
    assert_eq!(acked, Some(3));

    // Notificações numeradas do 1.1: avançam a ordem, não recebem `ack` (`L4`).
    send(&mut ws, json!({"t": "camera.mode", "seq": 4, "mode": "follow-hestia"}));
    send(&mut ws, json!({"t": "event.connection", "seq": 5, "state": "connected"}));
    send(&mut ws, json!({"t": "overrides.state", "seq": 6, "id": "ov_1"}));
    let frames = recv_json_during(&mut ws, Duration::from_millis(600));
    assert!(
        frames.iter().all(|frame| frame["t"] != "ack" || !matches!(frame["ack"].as_u64(), Some(4 | 5))),
        "camera.mode/event.connection não podem receber ack: {frames:?}"
    );
    assert!(
        frames.iter().any(|frame| frame["t"] == "ack" && frame["ack"] == 6),
        "overrides.state é numerado e recebe ack: {frames:?}"
    );
    let state = frames
        .iter()
        .find(|frame| frame["t"] == "overrides.state")
        .expect("resposta de overrides.state");
    assert_eq!(state["re"], "ov_1", "L4: a resposta ecoa o `id` do pedido");

    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// `L8`: delta bufferizado que não aplica no terminal do job vira erro terminal **no fio**
/// (`stale_scene`, com o resync), não só log seguido de `cancelled`.
#[test]
fn terminal_com_delta_invalido_propaga_erro_no_fio() {
    let mut sidecar = Sidecar::start("job-terminal-error", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, welcome(1, "s_job_term"));
    assert_eq!(recv_control(&mut ws)["ack"], 1);
    send(&mut ws, snapshot_message(2, 7));
    assert_eq!(recv_control(&mut ws)["ack"], 2);
    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings_do_protocolo()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 3);
    send(
        &mut ws,
        json!({"t": "camera.update", "seq": 4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 4);
    sidecar.wait_log("cameraRev 1 aplicado");

    send(&mut ws, still_request_do_protocolo(5, "job_bad", 7));
    let mut accepted = None;
    let mut acked = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.accepted") => accepted = Some(frame),
            Some("ack") => acked = frame["ack"].as_u64(),
            other => panic!("frame inesperado na admissão de job_bad: {other:?} {frame}"),
        }
    }
    assert_eq!(accepted.expect("job_bad admitido")["jobId"], "job_bad");
    assert_eq!(acked, Some(5));

    // Delta com base 99 sobre uma cena na revisão 7: aceito e bufferizado no job...
    use render_core::scene::DeltaOp;
    let delta = common::delta_message(
        99,
        100,
        vec![DeltaOp::EntityUpdate {
            entity: common::entity("a", "door"),
        }],
        6,
    );
    send_scene_json(&mut ws, &delta);
    assert_eq!(recv_control(&mut ws)["ack"], 6);

    // ...e no terminal falha ao aplicar. O host precisa saber, não receber `cancelled`.
    send(&mut ws, json!({"t": "render.cancel", "seq": 7, "id": "cancel_bad", "jobId": "job_bad"}));
    // F4.5: o still acumula 16 amostras (`CAPTURE_JITTER_SAMPLES`), então o terminal chega depois
    // dos 800 ms que a janela fixa antiga esperava. `recv_until` sai no próprio terminal (fatias de
    // 50 ms) e o teto só cobre a máquina lenta: janela longa sem `ack` estoura o timeout do sidecar.
    let frames = recv_until(&mut ws, TERMINAL_DO_JOB_ATE, |frame| frame["t"] == "render.job.error");
    assert!(
        frames
            .iter()
            .any(|frame| frame["t"] == "scene.resync" && frame["reason"] == "base_revision_mismatch"),
        "o terminal pede snapshot novo: {frames:?}"
    );
    let error = frames.iter().find(|frame| frame["t"] == "render.job.error").expect("erro terminal no fio");
    assert_eq!(error["code"], "stale_scene", "L8: erro coerente no lugar de cancelled: {error}");
    assert_ne!(error["code"], "cancelled");
    assert_eq!(error["jobId"], "job_bad");
    assert_eq!(error["re"], "cancel_bad");
    assert_eq!(error["detail"]["resync"], "base_revision_mismatch");
    assert!(
        frames.iter().all(|frame| frame["t"] != "render.job.error" || frame["code"] != "cancelled"),
        "a falha do terminal não pode ser mascarada por cancelled: {frames:?}"
    );

    encerra_pelo_bye(&mut sidecar, &mut ws);
}

/// F1.11 pelo fio: `render.still.request` conclui com `render.job.done` e um PNG real em
/// `welcome.render.outputRoots`, sem pixels no WebSocket (`ARQUITETURA §9 #7`, `PROTOCOLO §10
/// #10–#14` como smoke).
#[test]
fn still_completo_pelo_fio_responde_done_com_png_e_sem_pixels() {
    if !gpu_available("still_completo_pelo_fio_responde_done_com_png_e_sem_pixels") {
        return;
    }
    let mut sidecar = Sidecar::start("still-done", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, json!({"t": "ack", "ack": 1}));
    let mut welcome = welcome(1, "s_still_done");
    welcome["render"] = json!({
        "contract": "render-scene/1.2",
        "sceneRevision": 7,
        "settingsRev": 1,
        "outputRoots": [std::env::temp_dir().display().to_string()],
        "preview": "none"
    });
    send(&mut ws, welcome);
    assert_eq!(recv_control(&mut ws)["ack"], 1);
    send(&mut ws, snapshot_message(2, 7));
    assert_eq!(recv_control(&mut ws)["ack"], 2);
    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings_do_protocolo()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 3);
    send(
        &mut ws,
        json!({"t": "camera.update", "seq": 4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 4);
    sidecar.wait_log("cameraRev 1 aplicado");

    let basename = format!("hestia_f111_{}", std::process::id());
    let path = std::env::temp_dir().join(format!("{basename}.png"));
    let part = std::env::temp_dir().join(format!("{basename}.png.part"));
    let _ = std::fs::remove_file(&path);
    let _ = std::fs::remove_file(&part);
    let mut request = still_request_do_protocolo(5, "job_done", 7);
    request["output"]["dir"] = json!(std::env::temp_dir().display().to_string());
    request["output"]["basename"] = json!(basename);
    request["output"]["width"] = json!(640);
    request["output"]["height"] = json!(360);
    send(&mut ws, request);

    let frames = recv_until(&mut ws, TERMINAL_DO_JOB_ATE, |frame| frame["t"] == "render.job.done");
    assert!(frames.iter().any(|frame| frame["t"] == "render.job.accepted"), "aceite ausente: {frames:?}");
    let done = frames
        .iter()
        .find(|frame| frame["t"] == "render.job.done")
        .unwrap_or_else(|| panic!("render.job.done ausente: {frames:?}"));
    assert_eq!(done["jobId"], "job_done");
    assert_eq!(done["frameIndex"], 0);
    assert_eq!(done["seed"], 42);
    assert!(done["settingsHash"].as_str().is_some_and(|hash| hash.starts_with("blake3:")));
    let output = &done["outputs"][0];
    assert_eq!(output["format"], "png");
    assert_eq!(output["width"], 640);
    assert_eq!(output["height"], 360);
    let bytes = std::fs::read(&path).expect("PNG no disco");
    assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n");
    assert_eq!(output["bytes"], bytes.len() as u64);
    assert_eq!(output["hash"], render_core::blake3_tagged(&bytes));
    assert!(!part.exists(), "done não pode deixar .part");
    let wire = serde_json::to_string(done).expect("done serializa");
    for forbidden in ["pixels", "data:image", "base64"] {
        assert!(!wire.contains(forbidden), "pixel no WebSocket: {forbidden}");
    }
    let _ = std::fs::remove_file(path);

    encerra_pelo_bye(&mut sidecar, &mut ws);
}

/// B1/A1 pelo fio: um `render.cancel` **depois do `done`** não troca o terminal nem apaga o PNG;
/// repetir o cancel do mesmo `jobId` é `ack` sem `unknown_job`; só um id que nunca existiu nesta
/// conexão recebe `unknown_job` (`PROTOCOLO §3.12`).
#[test]
fn cancel_depois_do_done_preserva_o_png_e_e_idempotente() {
    if !gpu_available("cancel_depois_do_done_preserva_o_png_e_e_idempotente") {
        return;
    }
    let mut sidecar = Sidecar::start("cancel-after-done", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, json!({"t": "ack", "ack": 1}));
    send(&mut ws, welcome(1, "s_cancel_done"));
    assert_eq!(recv_control(&mut ws)["ack"], 1);
    send(&mut ws, snapshot_message(2, 7));
    assert_eq!(recv_control(&mut ws)["ack"], 2);
    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings_do_protocolo()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 3);
    send(
        &mut ws,
        json!({"t": "camera.update", "seq": 4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 4);
    sidecar.wait_log("cameraRev 1 aplicado");

    let basename = format!("hestia_f111_late_cancel_{}", std::process::id());
    let path = std::env::temp_dir().join(format!("{basename}.png"));
    let _ = std::fs::remove_file(&path);
    let mut request = still_request_do_protocolo(5, "job_keep", 7);
    request["output"]["basename"] = json!(basename);
    request["output"]["width"] = json!(640);
    request["output"]["height"] = json!(360);
    send(&mut ws, request);

    let frames = recv_until(&mut ws, TERMINAL_DO_JOB_ATE, |frame| frame["t"] == "render.job.done");
    let done = frames
        .iter()
        .find(|frame| frame["t"] == "render.job.done")
        .unwrap_or_else(|| panic!("done ausente antes do cancel tardio: {frames:?}"));
    let done_hash = done["outputs"][0]["hash"].as_str().expect("hash do done").to_owned();
    assert!(path.exists(), "done precisa do PNG final");

    // Cancel depois do done: só `ack`; nada de `render.job.error{cancelled}`. O ack é o próprio
    // evento de parada (janela fixa de 300 ms perdia o ack sob carga e flocava).
    send(&mut ws, json!({"t": "render.cancel", "seq": 6, "id": "cancel_late", "jobId": "job_keep"}));
    let late = recv_until(&mut ws, TERMINAL_DO_JOB_ATE, |frame| frame["t"] == "ack" && frame["ack"] == 6);
    assert!(
        late.iter().any(|frame| frame["t"] == "ack" && frame["ack"] == 6),
        "cancel tardio precisa de ack: {late:?}"
    );
    assert!(
        late.iter().all(|frame| frame["t"] != "render.job.error"),
        "B1: cancel após done não pode emitir error: {late:?}"
    );

    // Segundo cancel do mesmo job: idempotente (ack, sem `unknown_job`).
    send(&mut ws, json!({"t": "render.cancel", "seq": 7, "id": "cancel_late2", "jobId": "job_keep"}));
    let second = recv_until(&mut ws, TERMINAL_DO_JOB_ATE, |frame| frame["t"] == "ack" && frame["ack"] == 7);
    assert!(
        second.iter().any(|frame| frame["t"] == "ack" && frame["ack"] == 7),
        "segundo cancel precisa de ack: {second:?}"
    );
    assert!(
        second.iter().all(|frame| frame["t"] != "render.job.error"),
        "A1: id terminal não vira unknown_job: {second:?}"
    );

    // Id que nunca existiu nesta conexão continua `unknown_job`.
    send(&mut ws, json!({"t": "render.cancel", "seq": 8, "id": "cancel_ghost", "jobId": "job_ghost"}));
    let ghost = recv_until(&mut ws, TERMINAL_DO_JOB_ATE, |frame| frame["t"] == "render.job.error");
    let error = ghost
        .iter()
        .find(|frame| frame["t"] == "render.job.error")
        .unwrap_or_else(|| panic!("unknown_job esperado: {ghost:?}"));
    assert_eq!(error["code"], "unknown_job");
    assert_eq!(error["jobId"], "job_ghost");

    // O `done` continua verdadeiro: arquivo íntegro, hash do terminal.
    let bytes = std::fs::read(&path).expect("PNG preservado após cancel tardio");
    assert_eq!(render_core::blake3_tagged(&bytes), done_hash);

    let _ = std::fs::remove_file(path);
    encerra_pelo_bye(&mut sidecar, &mut ws);
}

/// A2 pelo fio: um job que termina **bem** enquanto um delta bufferizado é inválido anuncia
/// `done` (arquivo e hash) e pede `scene.resync`; nunca troca o `done` por `stale_scene`
/// (`PROTOCOLO §6.3`, `CONTRATO-CENA §4.6`).
#[test]
fn done_vence_delta_bufferizado_invalido_no_terminal() {
    use render_core::scene::DeltaOp;
    if !gpu_available("done_vence_delta_bufferizado_invalido_no_terminal") {
        return;
    }

    let mut sidecar = Sidecar::start("done-buffer", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, json!({"t": "ack", "ack": 1}));
    send(&mut ws, welcome(1, "s_done_buffer"));
    assert_eq!(recv_control(&mut ws)["ack"], 1);
    send(&mut ws, snapshot_message(2, 7));
    assert_eq!(recv_control(&mut ws)["ack"], 2);
    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings_do_protocolo()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 3);
    send(
        &mut ws,
        json!({"t": "camera.update", "seq": 4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 4);
    sidecar.wait_log("cameraRev 1 aplicado");

    let basename = format!("hestia_f111_done_buffer_{}", std::process::id());
    let path = std::env::temp_dir().join(format!("{basename}.png"));
    let _ = std::fs::remove_file(&path);
    let mut request = still_request_do_protocolo(5, "job_bufdone", 7);
    request["output"]["basename"] = json!(basename);
    request["output"]["width"] = json!(1280);
    request["output"]["height"] = json!(720);
    send(&mut ws, request);

    let mut accepted = None;
    let mut acked = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.accepted") => accepted = Some(frame),
            Some("ack") => acked = frame["ack"].as_u64(),
            other => panic!("frame inesperado na admissão: {other:?} {frame}"),
        }
    }
    assert_eq!(accepted.expect("job_bufdone admitido")["jobId"], "job_bufdone");
    assert_eq!(acked, Some(5));

    // Delta com base 6 sobre a cena na revisão 7: acked durante o job e inválido no terminal.
    let delta = common::delta_message(
        6,
        7,
        vec![DeltaOp::EntityUpdate {
            entity: common::entity("a", "door"),
        }],
        6,
    );
    send_scene_json(&mut ws, &delta);
    assert_eq!(recv_control(&mut ws)["ack"], 6);

    let frames = recv_until(&mut ws, TERMINAL_DO_JOB_ATE, |frame| frame["t"] == "render.job.done");
    assert!(
        frames
            .iter()
            .any(|frame| frame["t"] == "scene.resync" && frame["reason"] == "base_revision_mismatch"),
        "a cena pede resync: {frames:?}"
    );
    let done = frames
        .iter()
        .find(|frame| frame["t"] == "render.job.done")
        .unwrap_or_else(|| panic!("A2: done substituído por terminal de erro: {frames:?}"));
    assert_eq!(done["jobId"], "job_bufdone");
    assert!(
        frames.iter().all(|frame| frame["t"] != "render.job.error"),
        "A2: done válido não vira stale_scene: {frames:?}"
    );
    let bytes = std::fs::read(&path).expect("PNG do done");
    assert_eq!(done["outputs"][0]["hash"], render_core::blake3_tagged(&bytes));
    assert_eq!(done["outputs"][0]["bytes"], bytes.len() as u64);
    sidecar.wait_log_within("delta bufferizado não aplicou; done preservado", Duration::from_secs(2));
    assert!(!std::env::temp_dir().join(format!("{basename}.png.part")).exists());

    let _ = std::fs::remove_file(path);
    encerra_pelo_bye(&mut sidecar, &mut ws);
}

/// M3 pelo fio: `welcome` sem `render.outputRoots` não autoriza escrita em `/tmp`; o still é
/// `bad_output` antes da GPU e não cria arquivo (sem fallback silencioso).
#[test]
fn still_sem_output_roots_e_bad_output() {
    let mut sidecar = Sidecar::start("still-no-roots", &["--no-require-token"]);
    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, json!({"t": "ack", "ack": 1}));
    let mut welcome = welcome(1, "s_no_roots");
    welcome.as_object_mut().expect("welcome objeto").remove("render");
    send(&mut ws, welcome);
    assert_eq!(recv_control(&mut ws)["ack"], 1);
    send(&mut ws, snapshot_message(2, 7));
    assert_eq!(recv_control(&mut ws)["ack"], 2);
    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 3);
    send(
        &mut ws,
        json!({"t": "camera.update", "seq": 4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 4);
    sidecar.wait_log("cameraRev 1 aplicado");

    let basename = format!("hestia_f111_no_roots_{}", std::process::id());
    let path = std::env::temp_dir().join(format!("{basename}.png"));
    let _ = std::fs::remove_file(&path);
    let mut request = still_request(5, "job_no_roots", 7);
    request["output"]["basename"] = json!(basename);
    request["output"]["width"] = json!(640);
    request["output"]["height"] = json!(360);
    send(&mut ws, request);

    let mut error = None;
    let mut acked = None;
    for _ in 0..2 {
        let frame = recv_control(&mut ws);
        match frame["t"].as_str() {
            Some("render.job.error") => error = Some(frame),
            Some("ack") => acked = frame["ack"].as_u64(),
            other => panic!("frame inesperado no still sem raízes: {other:?} {frame}"),
        }
    }
    let error = error.expect("still sem raiz precisa de erro");
    assert_eq!(error["code"], "bad_output", "M3: vazio recusa: {error}");
    assert_eq!(error["jobId"], "job_no_roots");
    assert_eq!(acked, Some(5));
    assert!(!path.exists(), "nenhum PNG pode ser escrito em /tmp");
    assert!(!std::env::temp_dir().join(format!("{basename}.png.part")).exists());

    send(&mut ws, json!({"t": "bye", "reason": "test_done"}));
    assert_eq!(sidecar.wait_exit(Duration::from_secs(2)).code(), Some(0));
}

/// Pilar 3: com `HESTIA_PREWARM_GPU=1`, o sidecar pré-compila o `FrameGraph` antes da vista abrir,
/// emite `render.prepare.stage` com `materiais-shaders` -> `iluminacao` (`warmupHit=true`) e `pronto`.
#[test]
fn prewarm_gpu_emite_etapas_e_reaproveita_grafo_na_previa() {
    if !gpu_available("prewarm_gpu_emite_etapas_e_reaproveita_grafo_na_previa") {
        return;
    }
    let mut sidecar = Sidecar::start_with_env("prewarm-gpu", &["--no-require-token"], &[("HESTIA_PREWARM_GPU", "1")]);
    sidecar.wait_log("pré-aquecimento GPU iniciado");
    std::thread::sleep(Duration::from_millis(600));

    let mut ws = sidecar.connect_ok();
    recv_json(&mut ws);
    send(&mut ws, welcome(1, "s_prewarm"));
    assert_eq!(recv_control(&mut ws)["ack"], 1);
    send(&mut ws, snapshot_message(2, 7));
    assert_eq!(recv_control(&mut ws)["ack"], 2);
    send(
        &mut ws,
        json!({"t": "render.settings.set", "seq": 3, "settingsRev": 1, "settings": settings_do_protocolo()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 3);
    send(
        &mut ws,
        json!({"t": "camera.update", "seq": 4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
    );
    assert_eq!(recv_control(&mut ws)["ack"], 4);

    let frames = recv_until(&mut ws, Duration::from_secs(12), |frame| {
        frame["t"] == "render.prepare.stage" && frame["stage"] == "pronto"
    });
    let etapas: Vec<&str> = frames
        .iter()
        .filter(|f| f["t"] == "render.prepare.stage")
        .filter_map(|f| f["stage"].as_str())
        .collect();
    assert!(etapas.contains(&"materiais-shaders"), "sem materiais-shaders: {frames:?}");
    assert!(etapas.contains(&"iluminacao"), "sem iluminacao: {frames:?}");
    assert!(etapas.contains(&"pronto"), "sem pronto: {frames:?}");
    let ilum = frames
        .iter()
        .find(|f| f["t"] == "render.prepare.stage" && f["stage"] == "iluminacao")
        .expect("iluminacao");
    assert_eq!(ilum["warmupHit"], true, "grafo pré-compilado não foi reaproveitado: {ilum:?}");

    encerra_pelo_bye(&mut sidecar, &mut ws);
}

fn wait_ack(ws: &mut Ws, expected_seq: u32) {
    loop {
        let frame = recv_control(ws);
        if frame["t"] == "ack" {
            assert_eq!(frame["ack"], expected_seq, "esperado ack {expected_seq}, recebido {frame}");
            return;
        }
        // Em reconexão TCP com `resumed: false`, o sidecar também emite `scene.resync(resume_mismatch)` antes/depois do ack.
        if frame["t"] == "scene.resync" {
            continue;
        }
        panic!("esperado ack {expected_seq}, recebido {frame}");
    }
}

fn recv_first_preview_and_pronto(ws: &mut Ws, timeout: Duration) -> Result<Duration, String> {
    let previous = read_timeout(ws);
    set_read_timeout(ws, Some(Duration::from_millis(50)));
    let started = Instant::now();
    let deadline = started + timeout;
    let mut saw_binary = false;
    let mut saw_pronto = false;
    let out = loop {
        if saw_binary && saw_pronto {
            break Ok(started.elapsed());
        }
        if Instant::now() >= deadline {
            break Err(format!(
                "timeout após {} ms (binary={saw_binary}, pronto={saw_pronto})",
                timeout.as_millis()
            ));
        }
        match ws.read() {
            Ok(Message::Binary(bytes)) if ws::is_preview_frame(&bytes) => {
                saw_binary = true;
            }
            Ok(Message::Text(text)) => {
                if let Ok(value) = serde_json::from_str::<Value>(&text) {
                    ack_numbered(ws, &value);
                    if value["t"] == "render.prepare.stage" && value["stage"] == "pronto" {
                        saw_pronto = true;
                    }
                }
            }
            Ok(Message::Close(frame)) => {
                break Err(format!("conexão fechada antes do 1º quadro: {frame:?}"));
            }
            Ok(_) => {}
            Err(tungstenite::Error::Io(err))
                if matches!(err.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(err) => break Err(format!("erro no fio antes do 1º quadro: {err}")),
        }
    };
    set_read_timeout(ws, previous);
    out
}

fn enviar_abertura_sessao(ws: &mut Ws, next_seq: &mut u32, session: &str, scene_rev: u64) -> Duration {
    let s1 = *next_seq;
    *next_seq += 1;
    let mut w = welcome(s1, session);
    w["render"]["sceneRevision"] = json!(scene_rev);
    send(ws, w);
    wait_ack(ws, s1);

    let s2 = *next_seq;
    *next_seq += 1;
    send(ws, snapshot_message(s2, scene_rev));
    wait_ack(ws, s2);

    let s3 = *next_seq;
    *next_seq += 1;
    send(
        ws,
        json!({"t": "render.settings.set", "seq": s3, "settingsRev": 1, "settings": settings_do_protocolo()}),
    );
    wait_ack(ws, s3);

    let s4 = *next_seq;
    *next_seq += 1;
    send(
        ws,
        json!({"t": "camera.update", "seq": s4, "cameraRev": 1, "origin": "hestia", "camera": camera_value()}),
    );
    wait_ack(ws, s4);

    recv_first_preview_and_pronto(ws, Duration::from_millis(3_000))
        .unwrap_or_else(|err| panic!("sessão {session}: {err}"))
}

#[test]
fn abrir_sessao_primeiro_quadro_em_ate_3000ms_prewarm_on_e_off() {
    if !gpu_available("abrir_sessao_primeiro_quadro_em_ate_3000ms_prewarm_on_e_off") {
        return;
    }
    for (nome, prewarm) in [("primeiro-frame-prewarm-1", "1"), ("primeiro-frame-prewarm-0", "0")] {
        let mut sidecar = Sidecar::start_with_env(nome, &["--no-require-token"], &[("HESTIA_PREWARM_GPU", prewarm)]);
        if prewarm == "1" {
            sidecar.wait_log("pré-aquecimento GPU iniciado");
            std::thread::sleep(Duration::from_millis(600));
        }
        let mut ws = sidecar.connect_ok();
        let hello = recv_json(&mut ws);
        ack_numbered(&mut ws, &hello);
        let mut seq = 1_u32;
        let elapsed = enviar_abertura_sessao(&mut ws, &mut seq, &format!("s_{prewarm}"), 1);
        assert!(
            elapsed <= Duration::from_millis(3_000),
            "PREWARM={prewarm} estourou 3000 ms: {elapsed:?}"
        );
        encerra_pelo_bye(&mut sidecar, &mut ws);
    }
}

#[test]
fn abrir_e_fechar_sessao_20_vezes_primeiro_quadro_em_ate_3000ms_sem_processo_preso() {
    if !gpu_available("abrir_e_fechar_sessao_20_vezes_primeiro_quadro_em_ate_3000ms_sem_processo_preso") {
        return;
    }
    let mut sidecar = Sidecar::start_with_env(
        "reabrir-20x",
        &["--no-require-token"],
        &[("HESTIA_PREWARM_GPU", "1")],
    );
    sidecar.wait_log("pré-aquecimento GPU iniciado");
    std::thread::sleep(Duration::from_millis(600));

    // Caso 1: pré-aquecimento mantém a conexão WebSocket viva e cada reabertura manda novo `welcome(resumed=false)`
    // com cena e settings recomeçando em `revision=1, settingsRev=1, cameraRev=1`.
    let mut ws = sidecar.connect_ok();
    let hello = recv_json(&mut ws);
    ack_numbered(&mut ws, &hello);
    let mut seq = 1_u32;
    for i in 1..=20_u32 {
        let elapsed = enviar_abertura_sessao(&mut ws, &mut seq, &format!("s_live_{i}"), 1);
        assert!(
            elapsed <= Duration::from_millis(3_000),
            "abertura {i}/20 na mesma conexão estourou 3000 ms: {elapsed:?}"
        );
    }

    // Caso 2: queda/reconexão de socket reaproveitando o grafo retido no sidecar.
    for i in 1..=3_u32 {
        drop(ws);
        ws = sidecar.connect_ok();
        let hello = recv_json(&mut ws);
        ack_numbered(&mut ws, &hello);
        let mut seq_conn = 1_u32;
        let elapsed = enviar_abertura_sessao(&mut ws, &mut seq_conn, &format!("s_reconn_{i}"), 1);
        assert!(
            elapsed <= Duration::from_millis(3_000),
            "reconexão {i}/3 estourou 3000 ms: {elapsed:?}"
        );
    }

    encerra_pelo_bye(&mut sidecar, &mut ws);
}
