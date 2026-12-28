//! Captura "Capturar imagem" no **sidecar real** (processo `hestia-renderer`, GPU, WebSocket):
//! cancelamento rápido sem travar a prévia e remoção de ruído (OIDN) na imagem final.
//!
//! Estes testes existem porque o dublê de renderer (`tests/cancel.rs`) não pega o que o app mostrou:
//! depois de cancelar a captura a vista congelava e, ao voltar do plano, o primeiro quadro nunca
//! chegava. Sem adaptador wgpu (CI sem GPU) os testes avisam e saem sem falhar.

#[allow(dead_code)]
#[path = "../examples/blender_bench/convert.rs"]
mod convert;
#[allow(dead_code)]
#[path = "../examples/blender_bench/primitives.rs"]
mod primitives;
#[allow(dead_code)]
#[path = "../examples/blender_bench/scene_spec.rs"]
mod scene_spec;

use std::io::{BufRead, BufReader};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use render_core::scene::SceneSnapshot;
use render_service::frame_graph::FrameGraph;
use render_service::preview::ws;
use serde_json::{json, Value};
use tungstenite::client::IntoClientRequest;
use tungstenite::http::HeaderValue;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

fn raiz() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

/// Pasta do OIDN empacotado no app (`desktop/src-tauri/resources/oidn`); `None` sem a biblioteca.
pub fn oidn_empacotado() -> Option<PathBuf> {
    let dir = raiz().join("desktop/src-tauri/resources/oidn");
    dir.join("libOpenImageDenoise.so.2").is_file().then_some(dir.canonicalize().unwrap_or(dir))
}

fn gpu_disponivel(teste: &str) -> bool {
    match FrameGraph::new(64, 48) {
        Ok(_) => true,
        Err(erro) => {
            eprintln!("captura_sidecar ({teste}): ignorado — sem GPU/wgpu nesta máquina ({erro})");
            false
        }
    }
}

struct Sidecar {
    child: Child,
    stdout: Arc<Mutex<Vec<String>>>,
    stderr: Arc<Mutex<Vec<String>>>,
    log_path: PathBuf,
    dir: PathBuf,
    port: u16,
}

impl Sidecar {
    fn iniciar(nome: &str, envs: &[(&str, &str)]) -> Self {
        Self::iniciar_com(nome, envs, false)
    }

    /// `binario_isolado`: roda uma cópia do executável numa pasta vazia, sem `resources/oidn` ao lado
    /// (o `target/release` de quem já gerou o app tem a pasta e o OIDN seria achado por ela).
    fn iniciar_com(nome: &str, envs: &[(&str, &str)], binario_isolado: bool) -> Self {
        let dir = std::env::temp_dir().join(format!("hestia-captura-{nome}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let log_path = dir.join("sidecar.log");
        // Diagnóstico: `HESTIA_TEST_SIDECAR_BIN` roda o sidecar de um AppImage extraído (mesma disposição de pastas).
        let externo = envs
            .iter()
            .find(|(k, _)| *k == "HESTIA_TEST_SIDECAR_BIN")
            .map(|(_, v)| std::ffi::OsString::from(v))
            .or_else(|| std::env::var_os("HESTIA_TEST_SIDECAR_BIN"));
        let binario = if let Some(externo) = externo {
            PathBuf::from(externo)
        } else if binario_isolado {
            let destino = dir.join("bin").join("hestia-renderer");
            std::fs::create_dir_all(destino.parent().unwrap()).unwrap();
            std::fs::copy(env!("CARGO_BIN_EXE_hestia-renderer"), &destino).expect("cópia do sidecar");
            destino
        } else {
            PathBuf::from(env!("CARGO_BIN_EXE_hestia-renderer"))
        };
        let mut comando = Command::new(binario);
        comando
            .arg("--port")
            .arg("0")
            .arg("--token-file")
            .arg(dir.join("token"))
            .arg("--no-require-token")
            .arg("--log-file")
            .arg(&log_path)
            .arg("--log-level")
            .arg("info")
            .env("HESTIA_PREWARM_GPU", "1")
            .envs(envs.iter().copied())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = comando.spawn().expect("binário do sidecar");
        let stdout = Arc::new(Mutex::new(Vec::new()));
        let stderr = Arc::new(Mutex::new(Vec::new()));
        for (cano, destino) in [
            (child.stdout.take().map(|c| Box::new(c) as Box<dyn std::io::Read + Send>), Arc::clone(&stdout)),
            (child.stderr.take().map(|c| Box::new(c) as Box<dyn std::io::Read + Send>), Arc::clone(&stderr)),
        ] {
            let mut cano = cano.expect("cano");
            std::thread::spawn(move || {
                let mut arquivo = std::env::var_os("HESTIA_TEST_STDERR_FILE").and_then(|p| std::fs::OpenOptions::new().create(true).append(true).open(p).ok());
                for linha in BufReader::new(&mut cano).lines().map_while(Result::ok) {
                    if let Some(f) = arquivo.as_mut() {
                        let _ = std::io::Write::write_all(f, format!("{linha}\n").as_bytes());
                    }
                    destino.lock().unwrap().push(linha);
                }
            });
        }
        let limite = Instant::now() + Duration::from_secs(15);
        let port = loop {
            let linhas = stdout.lock().unwrap().clone();
            if let Some(porta) = linhas.iter().find_map(|l| {
                let v: Value = serde_json::from_str(l).ok()?;
                (v["t"] == "ready").then(|| v["port"].as_u64())?
            }) {
                break u16::try_from(porta).unwrap();
            }
            assert!(Instant::now() < limite, "sem ready em 15 s: {linhas:?}");
            std::thread::sleep(Duration::from_millis(10));
        };
        Self {
            child,
            stdout,
            stderr,
            log_path,
            dir,
            port,
        }
    }

    fn conectar(&self) -> Ws {
        let mut pedido = format!("ws://127.0.0.1:{}/", self.port).into_client_request().unwrap();
        pedido.headers_mut().insert("Origin", HeaderValue::from_static("tauri://localhost"));
        let (ws, _) = tungstenite::connect(pedido).expect("handshake aceito");
        if let MaybeTlsStream::Plain(stream) = ws.get_ref() {
            let _ = stream.set_read_timeout(Some(Duration::from_millis(40)));
        }
        ws
    }

    fn log(&self) -> String {
        std::fs::read_to_string(&self.log_path).unwrap_or_default()
    }

    fn vivo(&mut self) -> bool {
        self.child.try_wait().ok().flatten().is_none()
    }
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        if self.vivo() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
        if std::thread::panicking() {
            let tail = |v: &Mutex<Vec<String>>| {
                v.lock()
                    .unwrap()
                    .iter()
                    .rev()
                    .take(if std::env::var_os("HESTIA_TEST_STDERR_ALL").is_some() {
                        usize::MAX
                    } else {
                        25
                    })
                    .rev()
                    .cloned()
                    .collect::<Vec<_>>()
                    .join("\n")
            };
            eprintln!(
                "--- stderr do sidecar ---\n{}\n--- stdout ---\n{}\n--- log ---\n{}",
                tail(&self.stderr),
                tail(&self.stdout),
                self.log().lines().rev().take(15).collect::<Vec<_>>().join("\n")
            );
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

/// O que chegou do sidecar numa leitura.
enum Evento {
    Json(Value),
    Previa,
}

/// Sessão de teste do lado do host/front: lê, responde `ping`, confirma `seq` e conta quadros.
struct Sessao {
    ws: Ws,
    seq: u32,
    previas: u64,
    ultima_previa: Option<Vec<u8>>,
    mensagens: Vec<Value>,
}

impl Sessao {
    fn nova(sidecar: &Sidecar) -> Self {
        let mut s = Self {
            ws: sidecar.conectar(),
            seq: 0,
            previas: 0,
            ultima_previa: None,
            mensagens: Vec::new(),
        };
        // `hello` do sidecar.
        let ate = Instant::now() + Duration::from_secs(10);
        loop {
            match s.ler() {
                Some(Evento::Json(v)) if v["t"] == "hello" => break,
                _ => assert!(Instant::now() < ate, "sem hello"),
            }
        }
        s
    }

    fn ler(&mut self) -> Option<Evento> {
        match self.ws.read() {
            Ok(Message::Text(texto)) => {
                let valor: Value = serde_json::from_str(&texto).expect("JSON no fio");
                if valor["t"] == "ping" {
                    if let Some(n) = valor["n"].as_u64() {
                        let _ = self.ws.send(Message::text(json!({"t": "pong", "n": n}).to_string()));
                    }
                }
                if let Some(seq) = valor["seq"].as_u64().and_then(|n| u32::try_from(n).ok()) {
                    let _ = self.ws.send(Message::text(json!({"t": "ack", "ack": seq}).to_string()));
                }
                self.mensagens.push(valor.clone());
                Some(Evento::Json(valor))
            }
            Ok(Message::Binary(bytes)) if ws::is_preview_frame(&bytes) => {
                // Diagnóstico: `HESTIA_TEST_LEITOR_LENTO_MS` simula o webview consumindo cada quadro de prévia devagar.
                if let Some(ms) = std::env::var("HESTIA_TEST_LEITOR_LENTO_MS").ok().and_then(|v| v.parse::<u64>().ok()) {
                    std::thread::sleep(Duration::from_millis(ms));
                }
                self.previas += 1;
                self.ultima_previa = Some(bytes.clone());
                Some(Evento::Previa)
            }
            Ok(Message::Close(quadro)) => panic!("sidecar fechou a conexão: {quadro:?}"),
            Ok(_) => None,
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => None,
            Err(e) => panic!("erro no fio: {e}"),
        }
    }

    fn enviar(&mut self, mut mensagem: Value) -> u32 {
        self.seq += 1;
        mensagem["seq"] = json!(self.seq);
        self.ws.send(Message::text(mensagem.to_string())).expect("envio ao sidecar");
        self.seq
    }

    /// Lê até `pred` casar com uma mensagem JSON. `None` no estouro do prazo.
    fn esperar_json(&mut self, prazo: Duration, mut pred: impl FnMut(&Value) -> bool) -> Option<Value> {
        let limite = Instant::now() + prazo;
        while Instant::now() < limite {
            if let Some(Evento::Json(v)) = self.ler() {
                if pred(&v) {
                    return Some(v);
                }
            }
        }
        None
    }

    fn esperar_ack(&mut self, seq: u32) {
        let v = self.esperar_json(Duration::from_secs(30), |v| v["t"] == "ack" && v["ack"] == seq);
        assert!(v.is_some(), "sem ack {seq}");
    }

    /// Espera um quadro de prévia **novo** (posterior a esta chamada). Devolve o tempo gasto.
    fn esperar_previa_nova(&mut self, prazo: Duration) -> Option<Duration> {
        let inicio = Instant::now();
        let base = self.previas;
        while inicio.elapsed() < prazo {
            self.ler();
            if self.previas > base {
                return Some(inicio.elapsed());
            }
        }
        None
    }

    fn drenar(&mut self, janela: Duration) {
        let limite = Instant::now() + janela;
        while Instant::now() < limite {
            self.ler();
        }
    }
}

/// Cena de teste: `05-sala-dia-janela` do banco (interior de dia com o sol entrando pela janela).
struct CenaSala {
    snapshot: SceneSnapshot,
    settings: Value,
    camera: Value,
}

/// `HESTIA_DIAG_PROJETO=<dir>`: usa a cena e os settings exportados de um projeto REAL pelo caminho do app
/// (`exportarCenaDeProjeto.diag.test.ts` grava `cena.json` e `settings.json`).
fn cena_do_projeto(dir: &Path, ruido_ligado: bool) -> CenaSala {
    let cena: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("cena.json")).expect("cena.json")).expect("JSON da cena");
    let mut snapshot_json = cena["snapshot"].clone();
    // `HESTIA_DIAG_LUZ_ESCALA=<k>`: multiplica a intensidade das luminárias do projeto (0 = apaga) para comparar com/sem luz.
    if let Some(k) = std::env::var("HESTIA_DIAG_LUZ_ESCALA").ok().and_then(|v| v.parse::<f64>().ok()) {
        if let Some(luzes) = snapshot_json["lights"].as_array_mut() {
            for luz in luzes {
                let i = luz["intensity"].as_f64().unwrap_or(0.0);
                luz["intensity"] = json!(i * k);
            }
        }
    }
    let snapshot: SceneSnapshot = serde_json::from_value(snapshot_json).expect("snapshot do projeto");
    let mut settings: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("settings.json")).expect("settings.json")).expect("JSON dos settings");
    if !ruido_ligado {
        settings["quality"]["aiDenoise"] = json!(false);
    }
    CenaSala {
        snapshot,
        settings,
        camera: cena["camera"].clone(),
    }
}

fn cena_sala(ruido_ligado: bool) -> CenaSala {
    if let Some(dir) = std::env::var_os("HESTIA_DIAG_PROJETO") {
        return cena_do_projeto(Path::new(&dir), ruido_ligado);
    }
    // `HESTIA_DIAG_CENA=<json>` troca a cena do banco (diagnóstico com outras posições do sol).
    let caminho = std::env::var_os("HESTIA_DIAG_CENA").map_or_else(|| raiz().join("tests/render/blender-bench/scenes/05-sala-dia-janela.json"), PathBuf::from);
    let mut bruto = std::fs::read_to_string(&caminho).expect("cena do banco");
    // `HESTIA_DIAG_VIDRO=1`: fecha o vão da janela com um vidro (esquadria de verdade) — diagnóstico da prévia.
    if std::env::var_os("HESTIA_DIAG_VIDRO").is_some() {
        let mut v: Value = serde_json::from_str(&bruto).expect("json");
        v["materials"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id": "mat.vidro", "color": "#cfe6ee", "roughness": 0.03, "opacity": 0.12, "doubleSided": true, "ior": 1.5}));
        v["primitives"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id": "win.vidro", "kind": "box", "materialId": "mat.vidro", "position": [0.0, -3.1, 1.6], "scale": [2.0, 0.02, 1.6]}));
        bruto = v.to_string();
    }
    let spec = scene_spec::parse_scene_json(&bruto).expect("spec");
    let (snapshot, mut settings, camera) = convert::to_hestia_scene(&spec, None).expect("cena Hestia");
    settings.quality.ai_denoise = Some(ruido_ligado);
    CenaSala {
        camera: serde_json::to_value(camera).expect("câmera"),
        settings: settings.to_wire_value(),
        snapshot,
    }
}

fn mensagem_snapshot(snapshot: &SceneSnapshot) -> Value {
    json!({"t": "scene.snapshot", "snapshot": snapshot})
}

/// Abre a sessão como o front: welcome → cena → settings → câmera, e espera o primeiro quadro.
fn abrir_sessao(s: &mut Sessao, sala: &CenaSala, nome: &str) -> Duration {
    let inicio = Instant::now();
    let raiz_saida = std::env::temp_dir().display().to_string();
    let n = s.enviar(json!({
        "t": "welcome", "protocol": "1.2", "api": "1.0", "sessionId": nome,
        "granted": ["scene.read", "events.subscribe", "camera.read", "camera.write", "render.control", "render.still", "render.preview"],
        "denied": [], "heartbeatMs": 5000, "cameraMode": "follow-hestia",
        "render": {"contract": "render-scene/1.2", "sceneRevision": sala.snapshot.revision, "settingsRev": 1, "outputRoots": [raiz_saida], "preview": "ws"},
        "resumed": false
    }));
    s.esperar_ack(n);
    let n = s.enviar(mensagem_snapshot(&sala.snapshot));
    s.esperar_ack(n);
    let n = s.enviar(json!({"t": "render.settings.set", "settingsRev": 1, "settings": sala.settings}));
    s.esperar_ack(n);
    let n = s.enviar(json!({"t": "camera.update", "cameraRev": 1, "origin": "hestia", "camera": sala.camera}));
    s.esperar_ack(n);
    let previa = s.esperar_previa_nova(Duration::from_secs(60));
    assert!(previa.is_some(), "o primeiro quadro de prévia não chegou em 60 s");
    inicio.elapsed()
}

#[allow(clippy::too_many_arguments)]
fn pedido_still(s: &mut Sessao, job: &str, sala: &CenaSala, camera_rev: u32, largura: u32, altura: u32, amostras: u32, basename: &str) -> u32 {
    s.enviar(json!({
        "t": "render.still.request", "id": job, "jobId": job,
        "sceneRevision": sala.snapshot.revision, "cameraRev": camera_rev, "camera": sala.camera,
        "settingsRev": 1, "settings": sala.settings,
        "output": {"dir": std::env::temp_dir().display().to_string(), "basename": basename, "width": largura, "height": altura,
                   "formats": ["png"], "samples": amostras, "alpha": false, "layers": [], "layerFormat": "exr", "objectIdMap": false},
        "deterministic": true, "seed": 42, "deadlineMs": 300_000
    }))
}

/// Inicia um still e espera o `accepted`.
fn iniciar_still(s: &mut Sessao, job: &str, sala: &CenaSala, camera_rev: u32, largura: u32, altura: u32, amostras: u32) {
    let basename = format!("hestia_captura_{job}_{}", std::process::id());
    let n = pedido_still(s, job, sala, camera_rev, largura, altura, amostras, &basename);
    let aceito = s.esperar_json(Duration::from_secs(20), |v| v["t"] == "render.job.accepted" || v["t"] == "render.job.error");
    let aceito = aceito.unwrap_or_else(|| panic!("sem accepted do job {job}"));
    assert_eq!(aceito["t"], "render.job.accepted", "job {job} recusado: {aceito}");
    s.esperar_ack(n);
}

/// Espera o job chegar à fase `rendering` com pelo menos `blocos` blocos feitos.
fn esperar_blocos(s: &mut Sessao, job: &str, blocos: u64, prazo: Duration) {
    let v = s.esperar_json(prazo, |v| {
        v["t"] == "render.job.progress" && v["jobId"] == job && v["phase"] == "rendering" && v["done"].as_u64().unwrap_or(0) >= blocos
    });
    assert!(v.is_some(), "o job {job} não chegou a {blocos} blocos em {prazo:?}");
}

fn cancelar(s: &mut Sessao, job: &str) -> (Duration, Value) {
    let inicio = Instant::now();
    s.enviar(json!({"t": "render.cancel", "id": format!("cancel_{job}"), "jobId": job}));
    let terminal = s
        .esperar_json(Duration::from_secs(30), |v| {
            (v["t"] == "render.job.error" || v["t"] == "render.job.done") && v["jobId"] == job
        })
        .unwrap_or_else(|| panic!("o cancelamento do job {job} não terminou em 30 s"));
    (inicio.elapsed(), terminal)
}

fn esperar_done(s: &mut Sessao, job: &str, prazo: Duration) -> Value {
    let terminal = s
        .esperar_json(prazo, |v| (v["t"] == "render.job.error" || v["t"] == "render.job.done") && v["jobId"] == job)
        .unwrap_or_else(|| panic!("o job {job} não terminou em {prazo:?}"));
    assert_eq!(terminal["t"], "render.job.done", "job {job} terminou em erro: {terminal}");
    terminal
}

fn sidecar_encerra(mut sidecar: Sidecar, mut s: Sessao) {
    let _ = s.ws.send(Message::text(json!({"t": "bye", "reason": "test_done"}).to_string()));
    let limite = Instant::now() + Duration::from_secs(10);
    while Instant::now() < limite && sidecar.vivo() {
        // Depois do `bye` o sidecar fecha o socket: erro de leitura aqui é o fim esperado.
        if matches!(
            s.ws.read(),
            Err(tungstenite::Error::ConnectionClosed | tungstenite::Error::Protocol(_) | tungstenite::Error::AlreadyClosed)
        ) {
            std::thread::sleep(Duration::from_millis(20));
        }
    }
    assert!(!sidecar.vivo(), "o sidecar não encerrou depois do bye (laço travado?)\nlog:\n{}", sidecar.log());
}

/// Defeito 1 do app: cancelar a captura no meio dos blocos congelava a prévia (o grafo da GPU era
/// descartado no cancelamento e nunca mais voltava). O teste cobre o roteiro do dono: capturar →
/// cancelar → voltar a ver a prévia, mexer na câmera, trocar a cena e capturar de novo.
#[test]
fn cancelar_a_captura_nao_trava_a_previa_e_a_proxima_captura_funciona() {
    if !gpu_disponivel("cancelar") {
        return;
    }
    let sala = cena_sala(true);
    let sidecar = Sidecar::iniciar("cancelar", &[]);
    let mut s = Sessao::nova(&sidecar);
    let abertura = abrir_sessao(&mut s, &sala, "s_cancelar");
    eprintln!("[cancelar] primeiro quadro em {abertura:?}");

    // 1) Captura 1280×720 cancelada depois de alguns blocos.
    iniciar_still(&mut s, "job_c1", &sala, 1, 1280, 720, 32);
    esperar_blocos(&mut s, "job_c1", 3, Duration::from_secs(120));
    let (tempo, terminal) = cancelar(&mut s, "job_c1");
    eprintln!("[cancelar] cancelamento no meio dos blocos: {tempo:?}");
    assert_eq!(terminal["code"], "cancelled", "terminal do cancelamento: {terminal}");
    assert!(tempo < Duration::from_secs(1), "cancelar levou {tempo:?} (limite 1 s)");

    // 2) Sem mexer em nada, a prévia precisa voltar sozinha (quadro de prévia depois do terminal).
    s.drenar(Duration::from_millis(300));
    let volta = s.esperar_previa_nova(Duration::from_secs(5));
    assert!(
        volta.is_some(),
        "depois do cancelamento nenhum quadro de prévia chegou em 5 s (vista congelada)\nlog:\n{}",
        sidecar.log()
    );
    eprintln!("[cancelar] prévia voltou em {:?}", volta.unwrap());

    // 3) Câmera nova → quadro de prévia em poucos segundos.
    let mut camera2 = sala.camera.clone();
    camera2["position"]["x"] = json!(-1.2);
    let n = s.enviar(json!({"t": "camera.update", "cameraRev": 2, "origin": "hestia", "camera": camera2}));
    s.esperar_ack(n);
    let t = s.esperar_previa_nova(Duration::from_secs(5));
    assert!(t.is_some(), "câmera nova depois do cancelamento: nenhum quadro em 5 s");
    eprintln!("[cancelar] quadro depois da câmera nova em {:?}", t.unwrap());

    // 4) Cena nova (revisão seguinte) → quadro de prévia.
    let mut outra = sala.snapshot.clone();
    outra.revision += 1;
    outra.entities.truncate(outra.entities.len().saturating_sub(1));
    outra.scene_hash = render_core::scene::SceneHash::sha256(render_core::scene_hash(&outra));
    let n = s.enviar(mensagem_snapshot(&outra));
    s.esperar_ack(n);
    let t = s.esperar_previa_nova(Duration::from_secs(8));
    assert!(t.is_some(), "cena nova depois do cancelamento: nenhum quadro em 8 s");
    eprintln!("[cancelar] quadro depois da cena nova em {:?}", t.unwrap());

    // 5) Capturar → cancelar → capturar de novo → cancelar → capturar até o fim (pequena).
    let sala2 = CenaSala {
        snapshot: outra,
        settings: sala.settings.clone(),
        camera: camera2,
    };
    for (i, job) in ["job_c2", "job_c3"].into_iter().enumerate() {
        iniciar_still(&mut s, job, &sala2, 2, 960, 540, 32);
        esperar_blocos(&mut s, job, 2, Duration::from_secs(120));
        let (tempo, terminal) = cancelar(&mut s, job);
        eprintln!("[cancelar] repetição {i}: cancelamento em {tempo:?}");
        assert_eq!(terminal["code"], "cancelled");
        assert!(tempo < Duration::from_secs(1), "cancelar a repetição {i} levou {tempo:?}");
        s.drenar(Duration::from_millis(300));
        assert!(s.esperar_previa_nova(Duration::from_secs(5)).is_some(), "sem prévia depois do cancelamento {i}");
    }
    iniciar_still(&mut s, "job_c4", &sala2, 2, 640, 360, 16);
    let feito = esperar_done(&mut s, "job_c4", Duration::from_secs(180));
    assert!(feito["outputs"][0]["path"].is_string(), "done sem arquivo: {feito}");
    if let Some(caminho) = feito["outputs"][0]["path"].as_str() {
        let _ = std::fs::remove_file(caminho);
    }
    assert!(s.esperar_previa_nova(Duration::from_secs(5)).is_some(), "sem prévia depois da captura completa");

    sidecar_encerra(sidecar, s);
}

/// Espera uma fase do job (`preparing`, `denoising`…).
fn esperar_fase(s: &mut Sessao, job: &str, fase: &str, prazo: Duration) {
    let v = s.esperar_json(prazo, |v| v["t"] == "render.job.progress" && v["jobId"] == job && v["phase"] == fase);
    assert!(v.is_some(), "o job {job} não chegou à fase {fase} em {prazo:?}");
}

/// O cancelamento também precisa ser rápido (< 1 s) no preparo e no filtro OIDN global (que é uma
/// chamada bloqueante da biblioteca), não só entre blocos.
#[test]
fn cancelar_no_preparo_e_no_denoise_global_tambem_leva_menos_de_1s() {
    if !gpu_disponivel("cancelar fases") {
        return;
    }
    let sala = cena_sala(true);
    let dir_oidn = oidn_empacotado();
    let envs: Vec<(&str, String)> = dir_oidn.iter().map(|d| ("HESTIA_OIDN_DIR", d.display().to_string())).collect();
    let envs_ref: Vec<(&str, &str)> = envs.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let sidecar = Sidecar::iniciar("cancelar-fases", &envs_ref);
    let mut s = Sessao::nova(&sidecar);
    abrir_sessao(&mut s, &sala, "s_fases");

    // Preparo: cancela assim que o job existe.
    iniciar_still(&mut s, "job_p1", &sala, 1, 1920, 1080, 32);
    let (tempo, terminal) = cancelar(&mut s, "job_p1");
    eprintln!("[fases] cancelamento no preparo: {tempo:?}");
    assert_eq!(terminal["code"], "cancelled");
    assert!(tempo < Duration::from_secs(1), "cancelar no preparo levou {tempo:?}");
    s.drenar(Duration::from_millis(200));
    assert!(
        s.esperar_previa_nova(Duration::from_secs(5)).is_some(),
        "sem prévia depois de cancelar no preparo"
    );

    // Denoise global (só existe com o OIDN carregado).
    if dir_oidn.is_some() {
        // O filtro de uma imagem de 1080p termina em ~40 ms: em 4K o cancelamento chega com ele ainda rodando.
        iniciar_still(&mut s, "job_p2", &sala, 1, 3840, 2160, 4);
        esperar_fase(&mut s, "job_p2", "denoising", Duration::from_secs(180));
        let (tempo, terminal) = cancelar(&mut s, "job_p2");
        eprintln!("[fases] cancelamento no denoise global: {tempo:?}");
        assert_eq!(terminal["code"], "cancelled");
        assert!(tempo < Duration::from_secs(1), "cancelar no denoise global levou {tempo:?}");
        s.drenar(Duration::from_millis(200));
        assert!(
            s.esperar_previa_nova(Duration::from_secs(5)).is_some(),
            "sem prévia depois de cancelar no denoise"
        );
    }
    sidecar_encerra(sidecar, s);
}

/// Resultado de uma captura completa pelo sidecar real.
struct CapturaFeita {
    done: Value,
    largura: u32,
    altura: u32,
    rgba: Vec<u8>,
}

/// Roda um still completo (`Capturar imagem`) num sidecar novo com o ambiente dado e devolve o PNG decodificado.
fn capturar_completa(nome: &str, sala: &CenaSala, envs: &[(&str, &str)], isolado: bool, largura: u32, altura: u32, amostras: u32) -> CapturaFeita {
    let sidecar = Sidecar::iniciar_com(nome, envs, isolado);
    let mut s = Sessao::nova(&sidecar);
    abrir_sessao(&mut s, sala, &format!("s_{nome}"));
    let job = format!("job_{nome}");
    iniciar_still(&mut s, &job, sala, 1, largura, altura, amostras);
    let done = esperar_done(&mut s, &job, Duration::from_secs(300));
    let caminho = done["outputs"][0]["path"].as_str().expect("caminho do PNG").to_owned();
    let bytes = std::fs::read(&caminho).expect("PNG gravado");
    let _ = std::fs::remove_file(&caminho);
    let imagem = render_raster::texture_cpu::decode_png_rgba8(&bytes).expect("PNG válido");
    sidecar_encerra(sidecar, s);
    CapturaFeita {
        done,
        largura: imagem.width,
        altura: imagem.height,
        rgba: imagem.rgba,
    }
}

/// Ruído residual: mediana da variância de luminância (janelas 4×4, escala 0..255) entre as 30 % de
/// janelas mais planas — mede o granulado sem contar bordas e texturas.
fn ruido_em_areas_planas(c: &CapturaFeita) -> f64 {
    let luma = |x: u32, y: u32| {
        let i = ((y * c.largura + x) * 4) as usize;
        (f64::from(c.rgba[i]) + f64::from(c.rgba[i + 1]) + f64::from(c.rgba[i + 2])) / 3.0
    };
    let mut variancias = Vec::new();
    let mut y = 4;
    while y + 4 <= c.altura - 4 {
        let mut x = 4;
        while x + 4 <= c.largura - 4 {
            let valores: Vec<f64> = (0..16).map(|k| luma(x + k % 4, y + k / 4)).collect();
            let media = valores.iter().sum::<f64>() / 16.0;
            variancias.push(valores.iter().map(|v| (v - media).powi(2)).sum::<f64>() / 16.0);
            x += 4;
        }
        y += 4;
    }
    variancias.sort_by(f64::total_cmp);
    let planas = &variancias[..variancias.len() * 3 / 10];
    planas[planas.len() / 2]
}

/// Defeito 2 do app: a imagem final saía granulada. Com o OIDN empacotado (`HESTIA_OIDN_DIR`, o que o
/// host passa) a captura pelo sidecar real precisa sair denoised e com ruído residual baixo.
#[test]
fn captura_final_com_oidn_empacotado_sai_denoised_e_sem_granulado() {
    if !gpu_disponivel("oidn") {
        return;
    }
    let Some(dir_oidn) = oidn_empacotado() else {
        eprintln!("captura_sidecar (oidn): pasta resources/oidn ausente; teste ignorado");
        return;
    };
    let dir_oidn = dir_oidn.display().to_string();
    // Diagnóstico de AppImage extraído: `HESTIA_TEST_SEM_OIDN_DIR=1` não passa HESTIA_OIDN_DIR e deixa o
    // sidecar achar o OIDN pelas pastas ao lado do executável (como no app empacotado).
    let envs: Vec<(&str, &str)> = if std::env::var_os("HESTIA_TEST_SEM_OIDN_DIR").is_some() {
        vec![]
    } else {
        vec![("HESTIA_OIDN_DIR", dir_oidn.as_str())]
    };
    let com = capturar_completa("oidn-on", &cena_sala(true), &envs, true, 1280, 720, 32);
    let sem = capturar_completa("oidn-off", &cena_sala(false), &envs, true, 1280, 720, 32);
    let (r_com, r_sem) = (ruido_em_areas_planas(&com), ruido_em_areas_planas(&sem));
    eprintln!(
        "[oidn] stats com={} | variância plana com OIDN={r_com:.3} sem OIDN={r_sem:.3}",
        com.done["stats"]
    );
    assert_eq!(com.done["stats"]["denoised"], true, "done sem denoised=true: {}", com.done["stats"]);
    assert!(
        com.done["stats"]["oidnMs"].as_f64().is_some_and(|ms| ms > 0.0),
        "sem oidnMs: {}",
        com.done["stats"]
    );
    assert!(com.done["stats"]["denoiseWarning"].is_null());
    assert!(
        sem.done["stats"]["denoised"].is_null(),
        "OIDN desligado não deve reportar denoised: {}",
        sem.done["stats"]
    );
    assert!(r_com < r_sem * 0.5, "OIDN não reduziu o granulado: {r_com} vs {r_sem}");
    assert!(r_com < 4.0, "ruído residual alto depois do OIDN: variância {r_com}");
}

/// Sem a biblioteca (nem empacotada nem instalada) a captura não pode sair crua em silêncio: o `done`
/// carrega `denoised=false` e `denoiseWarning="unavailable"` para a UI avisar.
#[test]
fn sem_oidn_o_done_avisa_que_a_remocao_de_ruido_esta_indisponivel() {
    if !gpu_disponivel("sem oidn") {
        return;
    }
    let vazio = std::env::temp_dir().join(format!("hestia-sem-oidn-{}", std::process::id()));
    std::fs::create_dir_all(&vazio).unwrap();
    let vazio_str = vazio.display().to_string();
    let c = capturar_completa(
        "sem-oidn",
        &cena_sala(true),
        &[
            ("HESTIA_OIDN_DIR", vazio_str.as_str()),
            ("XDG_DATA_HOME", vazio_str.as_str()),
            ("HOME", vazio_str.as_str()),
        ],
        true,
        640,
        360,
        16,
    );
    let _ = std::fs::remove_dir_all(&vazio);
    assert_eq!(c.done["stats"]["denoised"], false, "stats: {}", c.done["stats"]);
    assert_eq!(c.done["stats"]["denoiseWarning"], "unavailable", "stats: {}", c.done["stats"]);
}

/// Regressão do AppImage: o `AppRun` põe `usr/lib` no `LD_LIBRARY_PATH` e o empacotador deixa ali uma
/// cópia de `libOpenImageDenoise_core` (sem o módulo `device_cpu`). Sem pré-carregar o core da pasta
/// `resources/oidn`, o OIDN procurava o dispositivo ao lado da cópia errada e falhava em silêncio:
/// captura crua com 500+ amostras. O teste monta essa disposição de pastas e roda o sidecar real.
#[test]
fn oidn_funciona_na_disposicao_do_appimage_com_ld_library_path() {
    if !gpu_disponivel("appimage") {
        return;
    }
    let Some(dir_oidn) = oidn_empacotado() else {
        eprintln!("captura_sidecar (appimage): resources/oidn ausente; teste ignorado");
        return;
    };
    // `HESTIA_TEST_APPIMAGE_ROOT=<squashfs-root>`: usa um AppImage extraído de verdade (discriminante: com o
    // binário do app sem a correção do pré-carregamento este teste falha com `denoiseWarning`).
    if let Some(real) = std::env::var_os("HESTIA_TEST_APPIMAGE_ROOT").map(PathBuf::from) {
        let bin_str = real.join("usr/bin/hestia-renderer").display().to_string();
        let lib_str = real.join("usr/lib").display().to_string();
        let c = capturar_completa(
            "appimage-real",
            &cena_sala(true),
            &[("HESTIA_TEST_SIDECAR_BIN", bin_str.as_str()), ("LD_LIBRARY_PATH", lib_str.as_str())],
            false,
            640,
            360,
            16,
        );
        assert_eq!(c.done["stats"]["denoised"], true, "OIDN não rodou no AppImage real: {}", c.done["stats"]);
        return;
    }
    let raiz_app = std::env::temp_dir().join(format!("hestia-appimage-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&raiz_app);
    let (bin, lib, res) = (
        raiz_app.join("usr/bin"),
        raiz_app.join("usr/lib"),
        raiz_app.join("usr/lib/Hestia/resources/oidn"),
    );
    for d in [&bin, &lib, &res] {
        std::fs::create_dir_all(d).unwrap();
    }
    std::fs::copy(env!("CARGO_BIN_EXE_hestia-renderer"), bin.join("hestia-renderer")).unwrap();
    for entrada in std::fs::read_dir(&dir_oidn).unwrap().flatten() {
        std::fs::copy(entrada.path(), res.join(entrada.file_name())).unwrap();
    }
    // Cópias soltas em usr/lib (o que o linuxdeploy faz), menos o módulo de dispositivo.
    for nome in ["libOpenImageDenoise_core.so.2.3.3", "libtbb.so.12"] {
        std::fs::copy(dir_oidn.join(nome), lib.join(nome)).unwrap();
    }
    let bin_str = bin.join("hestia-renderer").display().to_string();
    let lib_str = lib.display().to_string();
    let c = capturar_completa(
        "appimage",
        &cena_sala(true),
        &[("HESTIA_TEST_SIDECAR_BIN", bin_str.as_str()), ("LD_LIBRARY_PATH", lib_str.as_str())],
        false,
        640,
        360,
        16,
    );
    let _ = std::fs::remove_dir_all(&raiz_app);
    assert_eq!(
        c.done["stats"]["denoised"], true,
        "OIDN não rodou na disposição do AppImage: {}",
        c.done["stats"]
    );
    assert!(ruido_em_areas_planas(&c) < 4.0);
}

/// Forma da barra fina escura posta contra o céu da janela.
#[derive(Clone, Copy)]
enum Barra {
    /// Poste quase vertical (batente), inclinado 2°.
    Vertical,
    /// Viga quase horizontal (verga/peitoril/beiral), inclinada 1,5°.
    Horizontal,
    /// Diagonal a ~40° (guarda-corpo, escada, tesoura).
    Diagonal,
}

/// Sala do banco com uma barra fina escura contra o céu da janela: aresta de alto contraste como a de um
/// batente, uma verga ou uma diagonal.
fn cena_sala_com_barra(barra: Barra) -> CenaSala {
    let caminho = raiz().join("tests/render/blender-bench/scenes/05-sala-dia-janela.json");
    let mut v: Value = serde_json::from_str(&std::fs::read_to_string(caminho).unwrap()).unwrap();
    v["materials"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id": "mat.poste", "color": "#101010", "roughness": 0.9}));
    let prim = match barra {
        Barra::Vertical => {
            json!({"id": "barra", "kind": "box", "materialId": "mat.poste", "position": [0.1, -2.95, 1.6], "rotationDeg": [0.0, 2.0, 0.0], "scale": [0.05, 0.05, 1.5]})
        }
        Barra::Horizontal => {
            json!({"id": "barra", "kind": "box", "materialId": "mat.poste", "position": [0.0, -2.95, 1.7], "rotationDeg": [0.0, 1.5, 0.0], "scale": [1.7, 0.05, 0.05]})
        }
        Barra::Diagonal => {
            json!({"id": "barra", "kind": "box", "materialId": "mat.poste", "position": [0.0, -2.95, 1.6], "rotationDeg": [0.0, 40.0, 0.0], "scale": [0.05, 0.05, 1.5]})
        }
    };
    v["primitives"].as_array_mut().unwrap().push(prim);
    let spec = scene_spec::parse_scene_json(&v.to_string()).expect("spec");
    let (snapshot, mut settings, camera) = convert::to_hestia_scene(&spec, None).expect("cena Hestia");
    settings.quality.ai_denoise = Some(false);
    CenaSala {
        camera: serde_json::to_value(camera).expect("câmera"),
        settings: settings.to_wire_value(),
        snapshot,
    }
}

fn luma_srgb(c: &CapturaFeita, x: u32, y: u32) -> f64 {
    let i = ((y * c.largura + x) * 4) as usize;
    (f64::from(c.rgba[i]) + f64::from(c.rgba[i + 1]) + f64::from(c.rgba[i + 2])) / (3.0 * 255.0)
}

/// Fração de "linhas de varredura" em que a aresta de entrada (céu → barra) tem pixel de cobertura parcial.
/// `por_coluna = false` varre cada linha em x (arestas verticais/diagonais); `true` varre cada coluna em y
/// (arestas horizontais). Devolve `(varreduras com a barra, com cobertura parcial)`.
fn cobertura_parcial_da_aresta(c: &CapturaFeita, por_coluna: bool) -> (u32, u32) {
    let (n_p, n_q) = if por_coluna { (c.altura, c.largura) } else { (c.largura, c.altura) };
    let lum = |p: u32, q: u32| if por_coluna { luma_srgb(c, q, p) } else { luma_srgb(c, p, q) };
    let (mut linhas, mut com_parcial) = (0_u32, 0_u32);
    for q in 0..n_q {
        let mut p = 6;
        while p + 6 < n_p {
            if lum(p, q) < 0.12 {
                let mut fim = p;
                while fim + 1 < n_p && lum(fim + 1, q) < 0.12 {
                    fim += 1;
                }
                let largura = fim - p + 1;
                let claro_ini = lum(p.saturating_sub(3), q) > 0.65;
                let claro_fim = lum((fim + 3).min(n_p - 1), q) > 0.65;
                if (2..=24).contains(&largura) && claro_ini && claro_fim {
                    linhas += 1;
                    // Cobertura parcial: pixel entre a barra e o céu e visivelmente diferente do céu (o
                    // tonemap comprime o claro, então 25 % de barra já aparece só como queda de 2–5 %).
                    let ceu = lum(p.saturating_sub(6), q);
                    let parcial = |pp: u32| {
                        let v = lum(pp, q);
                        v >= 0.12 && v <= ceu - 0.012
                    };
                    // Só o lado de entrada (céu → barra): o outro tem o degradê de sombra própria da barra.
                    if parcial(p.saturating_sub(1)) || parcial(p.saturating_sub(2)) {
                        com_parcial += 1;
                    }
                }
                p = fim + 1;
            } else {
                p += 1;
            }
        }
    }
    (linhas, com_parcial)
}

/// Diferença média entre colunas/linhas vizinhas nas fronteiras de 64 px contra o interior (costura de bloco).
fn razao_costura_blocos(c: &CapturaFeita) -> (f64, f64) {
    let (mut soma_f, mut n_f, mut soma_i, mut n_i) = (0.0_f64, 0_u32, 0.0_f64, 0_u32);
    for y in 0..c.altura {
        for x in 1..c.largura {
            let d = (luma_srgb(c, x, y) - luma_srgb(c, x - 1, y)).abs();
            if x % 64 == 0 {
                soma_f += d;
                n_f += 1;
            } else {
                soma_i += d;
                n_i += 1;
            }
        }
    }
    for y in 1..c.altura {
        for x in 0..c.largura {
            let d = (luma_srgb(c, x, y) - luma_srgb(c, x, y - 1)).abs();
            if y % 64 == 0 {
                soma_f += d;
                n_f += 1;
            } else {
                soma_i += d;
                n_i += 1;
            }
        }
    }
    (soma_f / f64::from(n_f), soma_i / f64::from(n_i))
}

/// Defeito do rc2: verticais finas (batentes) saíam em degraus que não melhoravam com mais amostras, porque
/// a captura em blocos usava um único ponto por pixel na visibilidade primária. Mede, no sidecar real e sem
/// OIDN, a fração de varreduras em que a aresta tem pixel de cobertura parcial (antisserrilhado) para uma
/// vertical, uma horizontal (verga/beiral) e uma diagonal, e a descontinuidade nas fronteiras dos blocos.
#[test]
fn captura_em_blocos_antisserrilha_verticais_horizontais_e_diagonais_sem_costura() {
    if !gpu_disponivel("antisserrilhado") {
        return;
    }
    for (nome, barra, por_coluna) in [
        ("vertical", Barra::Vertical, false),
        ("horizontal", Barra::Horizontal, true),
        ("diagonal", Barra::Diagonal, false),
    ] {
        let sala = cena_sala_com_barra(barra);
        let c = capturar_completa(&format!("aa-{nome}"), &sala, &[], true, 960, 540, 64);
        if let Ok(dir) = std::env::var("HESTIA_DIAG_PNG") {
            salvar_png(&dir, &format!("barra-{nome}.png"), c.largura, c.altura, &c.rgba);
        }
        let (linhas, parcial) = cobertura_parcial_da_aresta(&c, por_coluna);
        eprintln!("[aa] {nome}: varreduras com a barra={linhas}, com cobertura parcial={parcial}");
        let so_medir = std::env::var_os("HESTIA_DIAG_SO_MEDIR").is_some();
        assert!(so_medir || linhas >= 60, "a barra {nome} não apareceu na imagem (varreduras {linhas})");
        let fracao = f64::from(parcial) / f64::from(linhas.max(1));
        assert!(
            so_medir || fracao >= 0.7,
            "aresta {nome} sem antisserrilhado: só {:.0}% das varreduras têm pixel de cobertura parcial",
            fracao * 100.0
        );
        let (media_f, media_i) = razao_costura_blocos(&c);
        eprintln!(
            "[aa] {nome}: diferença média vizinha fronteira={media_f:.5} interior={media_i:.5} razão={:.2}",
            media_f / media_i
        );
        assert!(media_f < media_i * 1.35, "costura nas fronteiras dos blocos ({nome}): {media_f} vs {media_i}");
    }
}

/// Projeto real do dono no AppImage rc3: "Capturar imagem" com a config salva (2560×1440, 64 amostras, png+exr,
/// alfa, `denoise: false`, AWB) ficava em 0 %. Roda a captura pelo sidecar real com a cena e os settings exatos e exige
/// progresso rápido (1º evento de blocos em poucos segundos) e o terminal. Só roda com `HESTIA_DIAG_PROJETO`.
#[test]
fn captura_do_projeto_real_com_a_config_salva_progride_e_termina() {
    let Some(dir) = std::env::var_os("HESTIA_DIAG_PROJETO") else {
        eprintln!("captura_sidecar (projeto real): sem HESTIA_DIAG_PROJETO; ignorado");
        return;
    };
    if !gpu_disponivel("projeto real") {
        return;
    }
    let sala = cena_do_projeto(Path::new(&dir), false);
    let sidecar = Sidecar::iniciar_com("projeto-real", &[], true);
    let mut s = Sessao::nova(&sidecar);
    abrir_sessao(&mut s, &sala, "s_projeto_real");
    s.drenar(Duration::from_secs(2));
    let inicio = Instant::now();
    let n = s.enviar(json!({
        "t": "render.still.request", "id": "job_real", "jobId": "job_real",
        "sceneRevision": sala.snapshot.revision, "cameraRev": 1, "camera": sala.camera,
        "settingsRev": 1, "settings": sala.settings,
        "output": {"dir": std::env::temp_dir().display().to_string(), "basename": format!("hestia_real_{}", std::process::id()), "width": 2560, "height": 1440,
                   "formats": ["png"], "samples": 64, "alpha": true, "layers": [], "layerFormat": "exr", "objectIdMap": false},
        "deterministic": true, "seed": 42, "deadlineMs": 600_000
    }));
    let resp = s.esperar_json(Duration::from_secs(20), |v| v["t"] == "render.job.accepted" || v["t"] == "render.job.error");
    let resp = resp.expect("sem resposta ao pedido");
    eprintln!("[real] resposta ao pedido: {}", resp);
    assert_eq!(resp["t"], "render.job.accepted", "pedido recusado: {resp}");
    s.esperar_ack(n);
    let mut ultimo = String::new();
    let mut primeiro_bloco = None;
    let limite = Instant::now() + Duration::from_secs(400);
    let terminal = loop {
        if Instant::now() > limite {
            panic!("o job não terminou em 400 s; último progresso: {ultimo}\nlog:\n{}", sidecar.log());
        }
        if let Some(Evento::Json(v)) = s.ler() {
            if v["t"] == "render.job.progress" {
                let linha = format!(
                    "{} {:.3} done={} total={} stage={}",
                    v["phase"],
                    v["fraction"].as_f64().unwrap_or(0.0),
                    v["done"],
                    v["total"],
                    v["stage"]
                );
                if linha != ultimo {
                    eprintln!("[real] t={:>6.1}s {linha}", inicio.elapsed().as_secs_f64());
                    ultimo = linha;
                }
                if v["phase"] == "rendering" && v["done"].as_u64().unwrap_or(0) > 0 && primeiro_bloco.is_none() {
                    primeiro_bloco = Some(inicio.elapsed());
                }
            }
            if v["jobId"] == "job_real" && (v["t"] == "render.job.done" || v["t"] == "render.job.error") {
                break v;
            }
        }
    };
    eprintln!(
        "[real] terminal em {:.1}s: {}",
        inicio.elapsed().as_secs_f64(),
        terminal.to_string().chars().take(400).collect::<String>()
    );
    assert!(primeiro_bloco.is_some_and(|t| t < Duration::from_secs(30)), "1º bloco só em {primeiro_bloco:?}");
    assert_eq!(terminal["t"], "render.job.done", "terminal: {terminal}");
    if let Some(outs) = terminal["outputs"].as_array() {
        for o in outs {
            if let Some(p) = o["path"].as_str() {
                // `HESTIA_DIAG_MANTER=<dir>`: guarda a imagem do projeto real para conferência visual.
                if let Some(dir) = std::env::var_os("HESTIA_DIAG_MANTER") {
                    let destino = Path::new(&dir).join(Path::new(p).file_name().unwrap_or_default());
                    let _ = std::fs::copy(p, destino);
                }
                let _ = std::fs::remove_file(p);
            }
        }
    }
    sidecar_encerra(sidecar, s);
}

/// Regressão do rc3 (captura em 0 %): o still com o `settingsHash` calculado pelo front (TS) para o settings do projeto
/// real tem de ser ACEITO e o `render.log` precisa registrar admissão, fase e fim do job. Usa o settings salvo em
/// `tests/render/fixtures` (tem `timeOfDay = 14.651275390625003`, que o `serde_json` sem `float_roundtrip` lia
/// com 1 ULP de erro, divergindo do hash do front e recusando o pedido com `bad_request`).
#[test]
fn still_com_o_settings_hash_do_front_e_aceito_e_o_log_registra_o_job() {
    if !gpu_disponivel("hash do front") {
        return;
    }
    let mut sala = cena_sala(false);
    let fixture = raiz().join("tests/render/fixtures/settings.projeto-escuro.json");
    sala.settings = serde_json::from_str(&std::fs::read_to_string(fixture).unwrap()).unwrap();
    let hash_do_front = "blake3:f6efe6ac270fe397601752f69694d76c91cb23ff7c1f42739dd9370f64cf4d13";
    let sidecar = Sidecar::iniciar_com("hash-front", &[], true);
    let mut s = Sessao::nova(&sidecar);
    abrir_sessao(&mut s, &sala, "s_hash_front");
    let n = s.enviar(json!({
        "t": "render.still.request", "id": "job_hash", "jobId": "job_hash",
        "sceneRevision": sala.snapshot.revision, "cameraRev": 1, "camera": sala.camera,
        "settingsRev": 1, "settingsHash": hash_do_front, "settings": sala.settings,
        "output": {"dir": std::env::temp_dir().display().to_string(), "basename": format!("hestia_hash_{}", std::process::id()), "width": 640, "height": 360,
                   "formats": ["png"], "samples": 16, "alpha": true, "layers": [], "layerFormat": "exr", "objectIdMap": false},
        "deterministic": true, "seed": 42, "deadlineMs": 300_000
    }));
    let resp = s
        .esperar_json(Duration::from_secs(20), |v| {
            v["t"] == "render.job.accepted" || v["t"] == "render.job.error" || v["t"] == "error"
        })
        .expect("sem resposta ao still");
    assert_eq!(resp["t"], "render.job.accepted", "still recusado: {resp}");
    s.esperar_ack(n);
    let feito = esperar_done(&mut s, "job_hash", Duration::from_secs(120));
    if let Some(p) = feito["outputs"][0]["path"].as_str() {
        let _ = std::fs::remove_file(p);
    }
    let log = sidecar.log();
    assert!(
        log.contains("job job_hash admitido (still 640×360, 16 amostras, alfa=true"),
        "log sem a admissão detalhada:\n{log}"
    );
    assert!(log.contains("job job_hash: rendering"), "log sem a fase de renderização:\n{log}");
    assert!(log.contains("job job_hash concluído em"), "log sem o fim do job:\n{log}");
    sidecar_encerra(sidecar, s);
}

/// Razões médias por canal (R/G, B/G) de pixels RGBA8: denuncia dominante de cor (magenta/roxo) sem depender do brilho.
fn razoes_de_cor(rgba: &[u8]) -> (f64, f64) {
    let (mut r, mut g, mut b) = (0.0_f64, 0.0_f64, 0.0_f64);
    for p in rgba.chunks_exact(4) {
        r += f64::from(p[0]);
        g += f64::from(p[1]);
        b += f64::from(p[2]);
    }
    (r / g.max(1.0), b / g.max(1.0))
}

/// Granulado local: diferença média (0..255) entre a luminância de cada pixel e a média dos 4 vizinhos. Quadro liso
/// (prévia, bloco limpo, quadro suavizado) fica abaixo de ~1; o quadro cru de poucas amostras passa de 4.
fn granulado_local(rgba: &[u8], largura: usize, altura: usize) -> f64 {
    let luma = |x: usize, y: usize| {
        let i = (y * largura + x) * 4;
        0.2126 * f64::from(rgba[i]) + 0.7152 * f64::from(rgba[i + 1]) + 0.0722 * f64::from(rgba[i + 2])
    };
    let mut soma = 0.0;
    let mut n = 0.0;
    for y in 1..altura - 1 {
        for x in 1..largura - 1 {
            let viz = (luma(x - 1, y) + luma(x + 1, y) + luma(x, y - 1) + luma(x, y + 1)) / 4.0;
            soma += (luma(x, y) - viz).abs();
            n += 1.0;
        }
    }
    soma / n
}

/// Instantâneo do que o front mostra durante a captura (quadro de prévia publicado pelo job).
struct QuadroAoVivo {
    fracao: f64,
    rgba: Vec<u8>,
}

/// Roda um still e guarda ~`quantos` quadros ao vivo espaçados pelo progresso de blocos, mais o PNG final.
fn capturar_acompanhando_ao_vivo(nome: &str, sala: &CenaSala, largura: u32, altura: u32, amostras: u32, quantos: usize) -> (Vec<QuadroAoVivo>, CapturaFeita) {
    let sidecar = Sidecar::iniciar_com(nome, &[], true);
    let mut s = Sessao::nova(&sidecar);
    abrir_sessao(&mut s, sala, &format!("s_{nome}"));
    // Aguarda o refino em repouso fechar (DDGI convergido) em vez de 2 s fixos, para o quadro 0
    // (0 % dos blocos, inicializado com a prévia atual) já refletir o rebote quente do ambiente.
    let _ = previa_convergida(&mut s);
    let job = format!("job_{nome}");
    iniciar_still(&mut s, &job, sala, 1, largura, altura, amostras);
    let mut fracao = 0.0_f64;
    let mut rendering = false;
    let mut proximo = 0.0_f64;
    let mut quadros: Vec<QuadroAoVivo> = Vec::new();
    let limite = Instant::now() + Duration::from_secs(900);
    let terminal = loop {
        assert!(Instant::now() < limite, "o job {job} não terminou em 900 s");
        match s.ler() {
            Some(Evento::Json(v)) if v["jobId"] == job.as_str() => {
                if v["t"] == "render.job.progress" {
                    rendering = v["phase"] == "rendering";
                    if let (Some(d), Some(t)) = (v["done"].as_f64(), v["total"].as_f64()) {
                        if t > 0.0 {
                            fracao = d / t;
                        }
                    }
                }
                if v["t"] == "render.job.done" || v["t"] == "render.job.error" {
                    break v;
                }
            }
            Some(Evento::Previa) if rendering || fracao > 0.0 => {
                if let Some(b) = s.ultima_previa.as_ref() {
                    if fracao >= proximo && quadros.len() < quantos {
                        quadros.push(QuadroAoVivo {
                            fracao,
                            rgba: b[32..].to_vec(),
                        });
                        proximo = fracao + 0.8 / quantos as f64;
                    }
                }
            }
            _ => {}
        }
    };
    assert_eq!(terminal["t"], "render.job.done", "terminal: {terminal}");
    let caminho = terminal["outputs"][0]["path"].as_str().expect("caminho do PNG").to_owned();
    let bytes = std::fs::read(&caminho).expect("PNG gravado");
    let _ = std::fs::remove_file(&caminho);
    let imagem = render_raster::texture_cpu::decode_png_rgba8(&bytes).expect("PNG válido");
    sidecar_encerra(sidecar, s);
    (
        quadros,
        CapturaFeita {
            done: terminal,
            largura: imagem.width,
            altura: imagem.height,
            rgba: imagem.rgba,
        },
    )
}

/// Defeito do rc5: durante a captura o quadro mostrado ficava ESCURO (e com ruído roxo nas bordas ainda não
/// prontas), enquanto a imagem final saía correta. Acompanha os quadros ao vivo do sidecar real e exige que
/// exposição e cor sejam as da imagem final e que as áreas ainda não refinadas não mostrem ruído do caminho bruto.
/// `HESTIA_DIAG_PROJETO=<dir>` usa o projeto real; `HESTIA_DIAG_AO_VIVO_PNG=<dir>` grava os quadros.
#[test]
fn captura_ao_vivo_tem_a_exposicao_e_a_cor_da_imagem_final() {
    if !gpu_disponivel("captura ao vivo") {
        return;
    }
    let sala = cena_sala(true);
    let (largura, altura, amostras) = (
        2560,
        1440,
        std::env::var("HESTIA_DIAG_AMOSTRAS").ok().and_then(|v| v.parse().ok()).unwrap_or(16),
    );
    let (quadros, final_) = capturar_acompanhando_ao_vivo("ao-vivo", &sala, largura, altura, amostras, 6);
    let dir = std::env::var("HESTIA_DIAG_AO_VIVO_PNG").ok();
    if let Some(dir) = &dir {
        salvar_png(dir, "final.png", final_.largura, final_.altura, &final_.rgba);
    }
    let lum_final = luminancia_linear(&final_.rgba);
    let (rg_final, bg_final) = razoes_de_cor(&final_.rgba);
    eprintln!(
        "[ao-vivo] final: lum={lum_final:.4} R/G={rg_final:.3} B/G={bg_final:.3} quadros={}",
        quadros.len()
    );
    assert!(quadros.len() >= 3, "poucos quadros ao vivo ({})", quadros.len());
    for (i, q) in quadros.iter().enumerate() {
        let lum = luminancia_linear(&q.rgba);
        let (rg, bg) = razoes_de_cor(&q.rgba);
        let ruido = ruido_em_areas_planas(&CapturaFeita {
            done: Value::Null,
            largura: 1920,
            altura: 1080,
            rgba: q.rgba.clone(),
        });
        eprintln!(
            "[ao-vivo] quadro {i} ({:.0} % dos blocos): lum={lum:.4} (x{:.2} do final) R/G={rg:.3} B/G={bg:.3} ruído plano={ruido:.2} granulado={:.2}",
            q.fracao * 100.0,
            lum / lum_final,
            granulado_local(&q.rgba, 1920, 1080)
        );
        if let Some(dir) = &dir {
            salvar_png(dir, &format!("ao-vivo-{i}.png"), 1920, 1080, &q.rgba);
        }
    }
    for q in &quadros {
        let lum = luminancia_linear(&q.rgba);
        let (rg, bg) = razoes_de_cor(&q.rgba);
        let granulado = granulado_local(&q.rgba, 1920, 1080);
        assert!(
            granulado < 2.5,
            "quadro ao vivo a {:.0} % com granulado {granulado:.2} (ruído do caminho bruto na tela)",
            q.fracao * 100.0
        );
        assert!(
            (0.7..1.4).contains(&(lum / lum_final)),
            "quadro ao vivo a {:.0} %: luminância x{:.2} da final",
            q.fracao * 100.0,
            lum / lum_final
        );
        assert!(
            (rg / rg_final - 1.0).abs() < 0.15 && (bg / bg_final - 1.0).abs() < 0.15,
            "dominante de cor a {:.0} %: R/G={rg:.3} B/G={bg:.3} (final {rg_final:.3}/{bg_final:.3})",
            q.fracao * 100.0
        );
    }
}

/// Luminância linear média (Rec.709) de pixels RGBA8 sRGB.
fn luminancia_linear(rgba: &[u8]) -> f64 {
    let lin = |b: u8| {
        let c = f64::from(b) / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    let n = (rgba.len() / 4) as f64;
    rgba.chunks_exact(4)
        .map(|p| 0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2]))
        .sum::<f64>()
        / n
}

/// Deixa a prévia em repouso por `segundos` (a escada de refino sobe sozinha) e devolve o último quadro.
fn previa_em_repouso(s: &mut Sessao, segundos: u64) -> Vec<u8> {
    s.drenar(Duration::from_secs(segundos));
    let bruto = s.ultima_previa.clone().expect("nenhum quadro de prévia");
    // Cabeçalho do protocolo (32 B) + pixels RGBA8 1920×1080.
    bruto[32..].to_vec()
}

/// Mede, no sidecar real, a prévia em repouso (raster + DDGI) contra a captura final da mesma câmera.
/// Variáveis para explorar cenários: `HESTIA_DIAG_APP_SETTINGS=1` (settings padrão do app),
/// `HESTIA_DIAG_HORA=<h>`, `HESTIA_DIAG_PNG=<dir>` (grava os PNGs).
fn medir_previa_e_captura(nome: &str, sala: &CenaSala) -> (f64, f64, Vec<u8>, CapturaFeita) {
    medir_previa_e_captura_com(nome, sala, &|s| previa_em_repouso(s, 7))
}

/// Como [`medir_previa_e_captura`], com a prévia lida só depois que o refino em repouso se declara concluído.
fn medir_previa_convergida_e_captura(nome: &str, sala: &CenaSala) -> (f64, f64, Vec<u8>, CapturaFeita) {
    medir_previa_e_captura_com(nome, sala, &previa_convergida)
}

/// Quadros mínimos antes de aceitar o silêncio como convergência (o refino em repouso tem 256).
const QUADROS_MIN_CONVERGENCIA: u64 = 64;
/// Tempo sem quadro novo que caracteriza o fim do refino (bem acima do quadro mais lento da coleta).
const SILENCIO_CONVERGENCIA: Duration = Duration::from_secs(4);
/// Teto de espera: sem convergir até aqui, o teste falha em vez de medir uma imagem pela metade.
const TETO_CONVERGENCIA: Duration = Duration::from_secs(150);

/// Última prévia do refino em repouso concluído. O sidecar para de mandar quadros quando a escada fecha, então a
/// espera é pelo estágio dele, e não por um tempo fixo que dependia da carga da máquina.
fn previa_convergida(s: &mut Sessao) -> Vec<u8> {
    let inicio = Instant::now();
    let primeira = s.previas;
    let (mut vistas, mut ultima) = (s.previas, Instant::now());
    loop {
        s.ler();
        if s.previas != vistas {
            vistas = s.previas;
            ultima = Instant::now();
        }
        let quadros = vistas - primeira;
        if quadros >= QUADROS_MIN_CONVERGENCIA && ultima.elapsed() >= SILENCIO_CONVERGENCIA {
            eprintln!("[convergência] {quadros} quadros em {:.1} s", (ultima - inicio).as_secs_f64());
            break;
        }
        assert!(
            inicio.elapsed() < TETO_CONVERGENCIA,
            "a prévia não convergiu em {TETO_CONVERGENCIA:?} ({quadros} quadros)"
        );
    }
    previa_em_repouso(s, 0)
}

fn medir_previa_e_captura_com(nome: &str, sala: &CenaSala, ler_previa: &dyn Fn(&mut Sessao) -> Vec<u8>) -> (f64, f64, Vec<u8>, CapturaFeita) {
    let sidecar = Sidecar::iniciar_com(nome, &[], true);
    let mut s = Sessao::nova(&sidecar);
    abrir_sessao(&mut s, sala, &format!("s_{nome}"));
    let previa = ler_previa(&mut s);
    let lum_previa = luminancia_linear(&previa);
    let job = format!("job_{nome}");
    iniciar_still(&mut s, &job, sala, 1, 960, 540, 32);
    let done = esperar_done(&mut s, &job, Duration::from_secs(300));
    let caminho = done["outputs"][0]["path"].as_str().expect("caminho").to_owned();
    let png = std::fs::read(&caminho).expect("PNG");
    let _ = std::fs::remove_file(&caminho);
    let img = render_raster::texture_cpu::decode_png_rgba8(&png).expect("PNG válido");
    let captura = CapturaFeita {
        done,
        largura: img.width,
        altura: img.height,
        rgba: img.rgba,
    };
    sidecar_encerra(sidecar, s);
    let lum_captura = luminancia_linear(&captura.rgba);
    (lum_previa, lum_captura, previa, captura)
}

fn salvar_png(dir: &str, nome: &str, largura: u32, altura: u32, rgba: &[u8]) {
    let _ = std::fs::create_dir_all(dir);
    let _ = render_post::write_png_atomic_srgb_overwriting(&Path::new(dir).join(nome), largura, altura, rgba);
}

/// Hipótese (a) do item 3: depois de editar a cena (o hash muda e o DDGI reinicia) a prévia fica escura até o GI
/// reconverger? Mede a luminância da prévia em instantes depois de reenviar a cena e compara com o valor final.
#[test]
fn previa_reconverge_logo_depois_de_editar_a_cena() {
    if !gpu_disponivel("reconvergencia") {
        return;
    }
    let mut sala = cena_sala(true);
    sala.settings["atmosphere"]["exposure"]["auto"] = json!(false);
    sala.settings["atmosphere"]["exposure"]["mode"] = json!("manual");
    sala.settings["atmosphere"]["exposure"]["ev"] = json!(-2.0);
    let sidecar = Sidecar::iniciar_com("reconverge", &[], true);
    let mut s = Sessao::nova(&sidecar);
    abrir_sessao(&mut s, &sala, "s_reconverge");
    let final_antes = luminancia_linear(&previa_em_repouso(&mut s, 8));
    // Edição: troca um objeto (muda o hash da cena e reinicia o GI).
    let mut editada = sala.snapshot.clone();
    editada.revision += 1;
    editada.entities.retain(|e| e.id != "room.accent");
    editada.scene_hash = render_core::scene::SceneHash::sha256(render_core::scene_hash(&editada));
    let n = s.enviar(mensagem_snapshot(&editada));
    s.esperar_ack(n);
    let t0 = Instant::now();
    let mut serie = Vec::new();
    for marco_ms in [150_u64, 400, 800, 1_500, 3_000, 6_000] {
        while t0.elapsed() < Duration::from_millis(marco_ms) {
            s.ler();
        }
        let lum = s.ultima_previa.as_ref().map(|b| luminancia_linear(&b[32..])).unwrap_or(0.0);
        serie.push((marco_ms, lum));
    }
    let final_depois = serie.last().unwrap().1;
    eprintln!("[reconverge] antes da edição={final_antes:.5}; depois: {serie:?}");
    for (ms, lum) in &serie {
        eprintln!("[reconverge] t={ms} ms: {:.0}% do valor final", 100.0 * lum / final_depois);
    }
    let minimo_rapido = serie.iter().find(|(ms, _)| *ms == 800).unwrap().1;
    assert!(
        minimo_rapido >= final_depois * 0.8,
        "a prévia ainda estava {:.0}% do final aos 800 ms depois da edição",
        100.0 * minimo_rapido / final_depois
    );
    sidecar_encerra(sidecar, s);
}

/// Hipótese (a) na abertura (planta → render): a luminância da prévia logo depois do primeiro quadro.
#[test]
fn previa_chega_perto_do_final_logo_depois_do_primeiro_quadro() {
    if !gpu_disponivel("abertura") {
        return;
    }
    let mut sala = cena_sala(true);
    sala.settings["atmosphere"]["exposure"]["auto"] = json!(false);
    sala.settings["atmosphere"]["exposure"]["mode"] = json!("manual");
    sala.settings["atmosphere"]["exposure"]["ev"] = json!(-2.0);
    let sidecar = Sidecar::iniciar_com("abertura-gi", &[], true);
    let mut s = Sessao::nova(&sidecar);
    abrir_sessao(&mut s, &sala, "s_abertura_gi");
    let t0 = Instant::now();
    let mut serie = Vec::new();
    for marco_ms in [0_u64, 300, 700, 1_200, 2_000, 3_500, 7_000] {
        while t0.elapsed() < Duration::from_millis(marco_ms) {
            s.ler();
        }
        let lum = s.ultima_previa.as_ref().map(|b| luminancia_linear(&b[32..])).unwrap_or(0.0);
        serie.push((marco_ms, lum));
    }
    let final_ = serie.last().unwrap().1;
    for (ms, lum) in &serie {
        eprintln!(
            "[abertura] t={ms} ms depois do 1º quadro: {:.0}% do valor final ({lum:.5})",
            100.0 * lum / final_
        );
        assert!(
            *lum >= final_ * 0.75,
            "aos {ms} ms a prévia estava a {:.0}% do brilho final (mínimo 75%)",
            100.0 * lum / final_
        );
    }
    sidecar_encerra(sidecar, s);
}

/// Média linear por canal (R, G, B) de pixels RGBA8 sRGB.
fn media_linear_por_canal(rgba: &[u8]) -> [f64; 3] {
    let lin = |b: u8| {
        let c = f64::from(b) / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    let n = (rgba.len() / 4) as f64;
    let mut soma = [0.0_f64; 3];
    for p in rgba.chunks_exact(4) {
        for (c, s) in soma.iter_mut().enumerate() {
            *s += lin(p[c]);
        }
    }
    [soma[0] / n, soma[1] / n, soma[2] / n]
}

/// Projeto real do dono ("projeto escuro"): a prévia em repouso saía quente/escura (R 1,23× · B 0,61× da captura)
/// porque o EV e o balanço de branco congelavam no 1º degrau do repouso, com o GI ainda vazio. Com AWB e exposição
/// automática ligados (como no app) as médias por canal da prévia precisam ficar perto das da captura.
#[test]
fn previa_em_repouso_nao_fica_com_dominante_de_cor_nem_mais_escura_que_a_captura() {
    if !gpu_disponivel("dominante de cor") {
        return;
    }
    let mut sala = cena_sala(true);
    sala.settings["photo"] =
        json!({"autoWhiteBalance": true, "toneCurve": "agx", "colorLook": "architectural", "colorLookStrength": 0.65, "localTonemap": 0.5});
    sala.settings["atmosphere"]["exposure"]["auto"] = json!(true);
    sala.settings["atmosphere"]["exposure"]["mode"] = json!("auto");
    let (lp, lc, previa, captura) = medir_previa_e_captura("dominante", &sala);
    let (mp, mc) = (media_linear_por_canal(&previa), media_linear_por_canal(&captura.rgba));
    let razoes = [mp[0] / mc[0], mp[1] / mc[1], mp[2] / mc[2]];
    eprintln!(
        "[dominante] luminância prévia/captura={:.3}; razão por canal R,G,B = {:.2}, {:.2}, {:.2}",
        lp / lc,
        razoes[0],
        razoes[1],
        razoes[2]
    );
    if let Ok(dir) = std::env::var("HESTIA_DIAG_PNG") {
        salvar_png(&dir, "previa.png", 1920, 1080, &previa);
        salvar_png(&dir, "captura.png", captura.largura, captura.altura, &captura.rgba);
    }
    for (nome, r) in ["R", "G", "B"].iter().zip(razoes) {
        assert!(
            (0.8..=1.25).contains(&r),
            "canal {nome}: prévia/captura = {r:.2} (dominante de cor ou escurecimento)"
        );
    }
    assert!((0.8..=1.2).contains(&(lp / lc)), "luminância prévia/captura = {:.3}", lp / lc);
}

/// Defeito 3 do app: a prévia diurna de interior ficava muito diferente da captura final. Medido no
/// sidecar real (prévia em repouso 1080p × still 1080p da mesma câmera, EV automático do app): a razão
/// de luminância precisa ficar dentro de 20 %.
#[test]
fn previa_de_interior_diurno_fica_perto_da_captura_final() {
    if !gpu_disponivel("previa x captura") {
        return;
    }
    let mut sala = cena_sala(true);
    if std::env::var_os("HESTIA_DIAG_APP_SETTINGS").is_some() {
        let mut padrao: render_core::settings::RenderSettings =
            serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();
        padrao.quality.ai_denoise = Some(true);
        sala.settings = padrao.to_wire_value();
    }
    // Exposição automática como no app (o banco fixa EV manual).
    if let Some(ev) = std::env::var("HESTIA_DIAG_EV_MANUAL").ok().and_then(|v| v.parse::<f64>().ok()) {
        sala.settings["atmosphere"]["exposure"]["auto"] = json!(false);
        sala.settings["atmosphere"]["exposure"]["mode"] = json!("manual");
        sala.settings["atmosphere"]["exposure"]["ev"] = json!(ev);
    } else {
        sala.settings["atmosphere"]["exposure"]["auto"] = json!(true);
        sala.settings["atmosphere"]["exposure"]["mode"] = json!("auto");
    }
    if let Some(h) = std::env::var("HESTIA_DIAG_HORA").ok().and_then(|v| v.parse::<f64>().ok()) {
        sala.settings["atmosphere"]["timeOfDay"] = json!(h);
    }
    // `HESTIA_DIAG_SET="/atmosphere/grade/bloom=0;/ground/mode=\"none\""`: ajustes pontuais por ponteiro JSON.
    if let Ok(lista) = std::env::var("HESTIA_DIAG_SET") {
        for item in lista.split(';').filter(|i| !i.is_empty()) {
            let (caminho, valor) = item.split_once('=').expect("caminho=valor");
            if let Some(alvo) = sala.settings.pointer_mut(caminho) {
                *alvo = serde_json::from_str(valor).expect("valor JSON");
            } else {
                panic!("caminho {caminho} inexistente nos settings");
            }
        }
    }
    let (lp, lc, previa, captura) = medir_previa_convergida_e_captura("previa-captura", &sala);
    let razao = lp / lc;
    eprintln!(
        "[previa x captura] prévia={lp:.5} captura={lc:.5} razão={razao:.3} EV done={}",
        captura.done["exposureEv"]
    );
    if let Ok(dir) = std::env::var("HESTIA_DIAG_PNG") {
        salvar_png(&dir, "previa.png", 1920, 1080, &previa);
        salvar_png(&dir, "captura.png", captura.largura, captura.altura, &captura.rgba);
    }
    assert!((0.8..=1.2).contains(&razao), "luminância da prévia/captura = {razao:.3} (esperado 0,80–1,20)");
}

fn luminancia_srgb_pixel(p: &[u8]) -> f64 {
    let lin = |b: u8| {
        let c = f64::from(b) / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2])
}

/// Média linear dos pixels internos (`captura < 0,50`, excluindo a abertura clara do céu na janela).
fn razao_interior_sem_ceu(previa: &[u8], pw: u32, ph: u32, captura: &CapturaFeita) -> f64 {
    let (cw, ch) = (captura.largura, captura.altura);
    assert!(pw >= cw && ph >= ch && pw.is_multiple_of(cw) && ph.is_multiple_of(ch), "{pw}x{ph} vs {cw}x{ch}");
    let escala_x = pw / cw;
    let escala_y = ph / ch;
    let mut soma_p = 0.0_f64;
    let mut soma_c = 0.0_f64;
    let mut n = 0_u64;
    for cy in 0..ch {
        for cx in 0..cw {
            let ic = ((cy * cw + cx) * 4) as usize;
            let lc = luminancia_srgb_pixel(&captura.rgba[ic..ic + 4]);
            if lc >= 0.50 {
                continue;
            }
            let mut bloco_p = 0.0_f64;
            for dy in 0..escala_y {
                for dx in 0..escala_x {
                    let ip = (((cy * escala_y + dy) * pw + (cx * escala_x + dx)) * 4) as usize;
                    bloco_p += luminancia_srgb_pixel(&previa[ip..ip + 4]);
                }
            }
            soma_p += bloco_p / f64::from(escala_x * escala_y);
            soma_c += lc;
            n += 1;
        }
    }
    assert!(n > 0, "nenhum pixel interno abaixo do limiar de céu");
    (soma_p / n as f64) / (soma_c / n as f64)
}

/// Frente g-previa-ceu: interior iluminado só pelo céu (sem sol direto entrando pela janela, tanto com o
/// sol atrás da parede quanto com `sun.intensity = 0`) não pode vazar céu pelas paredes/laje no DDGI e
/// precisa ficar a no máximo ~15 % da captura final na prévia em repouso.
#[test]
fn previa_de_interior_iluminado_so_pelo_ceu_fica_perto_da_captura_final() {
    if !gpu_disponivel("interior só pelo céu") {
        return;
    }
    let base: render_core::settings::RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();

    for (rotulo, sun_intensity, faixa_interior) in [("so-ceu-sol-oculto", 1.0_f64, 0.85..=1.15), ("ceu-puro-sun-zero", 0.0_f64, 0.80..=1.20)] {
        let mut sala = cena_sala(true);
        let mut settings = base.clone();
        settings.quality.ai_denoise = Some(true);
        sala.settings = settings.to_wire_value();
        sala.settings["atmosphere"]["exposure"]["auto"] = json!(true);
        sala.settings["atmosphere"]["exposure"]["mode"] = json!("auto");
        sala.settings["atmosphere"]["sun"]["intensity"] = json!(sun_intensity);

        let (lp, lc, previa, captura) = medir_previa_convergida_e_captura(rotulo, &sala);
        if let Ok(dir) = std::env::var("HESTIA_DIAG_PNG") {
            salvar_png(&dir, &format!("previa-{rotulo}.png"), 1920, 1080, &previa);
            salvar_png(&dir, &format!("captura-{rotulo}.png"), captura.largura, captura.altura, &captura.rgba);
        }
        let razao = lp / lc;
        let razao_int = razao_interior_sem_ceu(&previa, 1920, 1080, &captura);
        eprintln!(
            "[{rotulo}] prévia={lp:.5} captura={lc:.5} razão={razao:.3} interior={razao_int:.3} EV done={}",
            captura.done["exposureEv"]
        );
        assert!(
            (0.85..=1.15).contains(&razao),
            "{rotulo}: luminância global prévia/captura = {razao:.3} (esperado 0,85–1,15)"
        );
        assert!(
            faixa_interior.contains(&razao_int),
            "{rotulo}: luminância interna prévia/captura = {razao_int:.3} (esperado {faixa_interior:?})"
        );
    }
}

#[allow(dead_code)]
fn _usa(_: &Path) {}
