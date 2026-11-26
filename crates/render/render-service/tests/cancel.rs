//! F1.11 — `render.cancel` idempotente e limpeza do `.part` (`PROTOCOLO §5.2` #4).

use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_protocol::render::{OutputSpec, StillFormat};
use render_protocol::{Camera as WireCamera, Envelope, JobErrorCode, RenderSettings, StillRequest};
use render_service::frame_graph::Frame;
use render_service::job::{run_still, ActiveJob, CancelToken, OutputPolicy, StillError, StillOutcome, StillRenderer};

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn reference() -> (SceneSnapshot, WireCamera, RenderSettings) {
    let raw = std::fs::read_to_string(root().join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena");
    let value: serde_json::Value = serde_json::from_str(&raw).expect("JSON");
    let snapshot: SceneSnapshot = serde_json::from_value(value["snapshot"].clone()).expect("snapshot");
    let camera: WireCamera = serde_json::from_value(serde_json::to_value(snapshot.camera).expect("câmera")).expect("câmera de fio");
    let raw = std::fs::read_to_string(root().join("tests/render/contract/fixtures/settings.default.json")).expect("settings");
    let settings: RenderSettings = serde_json::from_str(&raw).expect("settings de fio");
    (snapshot, camera, settings)
}

fn request(dir: &str, basename: &str, camera: WireCamera, settings: RenderSettings, revision: u32) -> StillRequest {
    StillRequest {
        envelope: Envelope {
            seq: None,
            id: Some("job_cancel".to_owned()),
            re: None,
        },
        job_id: "job_cancel".to_owned(),
        scene_revision: revision,
        camera_rev: None,
        camera,
        settings_rev: None,
        settings,
        settings_hash: None,
        output: OutputSpec {
            dir: Some(dir.to_owned()),
            basename: basename.to_owned(),
            width: 320,
            height: 180,
            formats: vec![StillFormat::Png],
            samples: 32,
            until_stopped: false,
            alpha: false,
            layers: Vec::new(),
            layer_format: render_protocol::LayerFormat::Exr,
            object_id_map: false,
        },
        deterministic: true,
        seed: 42,
        deadline_ms: 300_000,
    }
}

fn temp_dir(name: &str) -> PathBuf {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).expect("relógio").as_nanos();
    let dir = std::env::temp_dir().join(format!("hestia-f111-cancel-{name}-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("diretório temporário");
    dir
}

/// Renderer que cancela no ponto seguro antes de qualquer pixel — o caminho de `.part`.
struct CancellingRenderer(CancelToken);

impl StillRenderer for CancellingRenderer {
    fn render(
        &mut self,
        _width: u32,
        _height: u32,
        _scene: &SceneSnapshot,
        _camera: &render_core::Camera,
        _settings: &CoreSettings,
        _cancel: &CancelToken,
    ) -> Result<Frame, StillError> {
        self.0.cancel();
        Err(StillError::Cancelled)
    }
}

#[test]
fn cancelar_remove_part_e_responde_cancelled_sem_arquivo_final() {
    let (snapshot, camera, settings) = reference();
    let dir = temp_dir("run");
    let dir_text = dir.display().to_string();
    let request = request(&dir_text, "cancel_me", camera, settings, u32::try_from(snapshot.revision).unwrap());
    let policy = OutputPolicy::new([dir.clone()]);
    let target = policy.resolve(&request.output).expect("alvo");
    std::fs::write(&target.part, b"orphan").expect(".part órfão");

    let cancel = CancelToken::new();
    let mut renderer = CancellingRenderer(cancel.clone());
    let mut phases = Vec::new();
    let outcome = run_still(&request, &snapshot, &policy, &mut renderer, &cancel, &mut |state| {
        phases.push(state.phase().as_str());
    });

    let StillOutcome::Failed(error) = outcome else {
        panic!("cancelamento precisa ser terminal de erro");
    };
    assert_eq!(error.code, JobErrorCode::Cancelled);
    assert!(!error.retryable);
    // M4: cancelar não emite `render.job.progress` com fase `cancelled`/`error`; o terminal é o
    // `render.job.error` (`PROTOCOLO §3.10`).
    assert!(
        phases
            .iter()
            .all(|phase| matches!(*phase, "preparing" | "rendering" | "encoding" | "writing" | "done")),
        "fase terminal vazou no progresso: {phases:?}"
    );
    assert_eq!(phases.last().copied(), Some("rendering"), "o progresso para na última fase de trabalho");
    assert!(!target.path.exists(), "cancelar não pode deixar o PNG final");
    assert!(!target.part.exists(), "cancelar não pode deixar .part");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn cancel_token_e_idempotente() {
    let token = CancelToken::new();
    assert!(token.cancel());
    assert!(!token.cancel(), "segundo cancel é no-op");
    assert!(token.is_cancelled());
    assert!(token.clone().is_cancelled());
}

#[test]
fn active_job_cancelado_nao_deixa_part_nem_arquivo() {
    let (snapshot, camera, settings) = reference();
    let dir = temp_dir("active");
    let request = request(
        &dir.display().to_string(),
        "active_cancel",
        camera,
        settings,
        u32::try_from(snapshot.revision).unwrap(),
    );
    let policy = OutputPolicy::new([dir.clone()]);
    let job = ActiveJob::start(request.clone(), snapshot, policy).expect("job inicia");
    let outcome = job.cancel();
    let value = outcome.to_value();
    // B1: se o frame terminou antes do cancel, o `done` vence (arquivo íntegro); se o cancel
    // ganhou, o terminal é `cancelled`. Os dois casos não deixam `.part` nem arquivo órfão.
    match value["t"].as_str() {
        Some("render.job.error") => assert_eq!(value["code"], "cancelled", "cancel emite terminal de job: {value}"),
        Some("render.job.done") => assert!(dir.join("active_cancel.png").exists(), "done vencedor precisa do PNG final: {value}"),
        other => panic!("terminal inesperado após cancel: {other:?} {value}"),
    }
    assert!(!dir.join("active_cancel.png.part").exists(), ".part órfão após cancel");
    let _ = std::fs::remove_dir_all(dir);
}
