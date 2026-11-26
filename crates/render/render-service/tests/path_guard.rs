//! F1.11 — allowlist de saída (`bad_output`) e features de camada (`unsupported_feature`, C16).
//!
//! Nenhum caso aqui chega à GPU: o caminho/feature é recusado no `preparing` (`SCHEMAS §2.3`).

use std::path::{Path, PathBuf};

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_protocol::render::{Layer, OutputSpec, StillFormat};
use render_protocol::{Camera as WireCamera, Envelope, JobErrorCode, RenderSettings, StillRequest};
use render_service::frame_graph::Frame;
use render_service::job::{run_still, CancelToken, OutputPolicy, StillError, StillOutcome, StillRenderer};

fn wire_camera() -> WireCamera {
    serde_json::from_value(serde_json::json!({
        "projection": "perspective",
        "position": { "x": 10.0, "y": -8.0, "z": 5.0 },
        "target": { "x": 0.0, "y": 0.0, "z": 0.0 },
        "up": { "x": 0.0, "y": 0.0, "z": 1.0 },
        "fovY": std::f64::consts::FRAC_PI_3,
        "orthoHeight": 0.0,
        "near": 0.1,
        "far": 1000.0
    }))
    .expect("câmera de fio")
}

fn wire_settings() -> RenderSettings {
    serde_json::from_value(render_core::settings::RenderSettings::default().to_wire_value()).expect("settings de fio")
}

fn spec(dir: &str, basename: &str) -> OutputSpec {
    OutputSpec {
        dir: Some(dir.to_owned()),
        basename: basename.to_owned(),
        width: 1920,
        height: 1080,
        formats: vec![StillFormat::Png],
        samples: 32,
        until_stopped: false,
        alpha: false,
        layers: Vec::new(),
        layer_format: render_protocol::LayerFormat::Exr,
        object_id_map: false,
    }
}

fn temp_dir(name: &str) -> PathBuf {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).expect("relógio").as_nanos();
    let dir = std::env::temp_dir().join(format!("hestia-f111-guard-{name}-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("diretório temporário");
    dir
}

fn outcome_code(outcome: StillOutcome) -> JobErrorCode {
    match outcome {
        StillOutcome::Failed(error) => error.code,
        StillOutcome::Done(_) => panic!("deveria falhar antes do render"),
    }
}

/// Falha o teste se o caminho/feature inválido chegar a renderizar.
struct PanicRenderer;
impl StillRenderer for PanicRenderer {
    fn render(
        &mut self,
        _width: u32,
        _height: u32,
        _scene: &SceneSnapshot,
        _camera: &render_core::Camera,
        _settings: &CoreSettings,
        _cancel: &CancelToken,
    ) -> Result<Frame, StillError> {
        panic!("caminho/feature inválido não pode chegar à GPU");
    }
}

fn run(request: &StillRequest, dir: &Path) -> StillOutcome {
    run_with_policy(request, OutputPolicy::new([dir.to_path_buf()]))
}

fn run_with_policy(request: &StillRequest, policy: OutputPolicy) -> StillOutcome {
    let snapshot = SceneSnapshot {
        contract: render_core::params::SCENE_CONTRACT.to_owned(),
        project_id: "p_guard".to_owned(),
        project_name: String::new(),
        revision: 1,
        units: Default::default(),
        axes: Default::default(),
        scene_hash: render_core::SceneHash::sha256("0".repeat(64)),
        entities: Vec::new(),
        materials: Vec::new(),
        textures: Vec::new(),
        lights: Vec::new(),
        camera: render_core::Camera::default(),
        terrain: Default::default(),
        visibility: Default::default(),
        overrides: Default::default(),
    };
    run_still(request, &snapshot, &policy, &mut PanicRenderer, &CancelToken::new(), &mut |_| {})
}

fn request(output: OutputSpec) -> StillRequest {
    StillRequest {
        envelope: Envelope {
            seq: None,
            id: Some("job_guard".to_owned()),
            re: None,
        },
        job_id: "job_guard".to_owned(),
        scene_revision: 1,
        camera_rev: None,
        camera: wire_camera(),
        settings_rev: None,
        settings: wire_settings(),
        settings_hash: None,
        output,
        deterministic: true,
        seed: 42,
        deadline_ms: 300_000,
    }
}

#[test]
fn caminho_valido_resolve_dentro_da_raiz() {
    let dir = temp_dir("ok");
    let policy = OutputPolicy::new([dir.clone()]);
    let target = policy.resolve(&spec(&dir.display().to_string(), "casa")).expect("dentro da allowlist");
    assert_eq!(target.path, dir.join("casa.png"));
    assert_eq!(target.part, dir.join("casa.png.part"));
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn caminho_fora_da_allowlist_e_bad_output() {
    let dir = temp_dir("root");
    let other = temp_dir("other");
    let policy = OutputPolicy::new([dir.clone()]);
    let error = policy.resolve(&spec(&other.display().to_string(), "fora")).expect_err("fora da raiz");
    assert!(matches!(&error, StillError::BadOutput(_)), "{error:?}");
    assert_eq!(error.code(), JobErrorCode::BadOutput);

    let outcome = run(&request(spec(&other.display().to_string(), "fora")), &dir);
    assert_eq!(outcome_code(outcome), JobErrorCode::BadOutput);
    let _ = std::fs::remove_dir_all(dir);
    let _ = std::fs::remove_dir_all(other);
}

/// M3: `welcome.render.outputRoots` vazio **não** cai para `/tmp`. Sem raiz anunciada, nenhum
/// `dir` é autorizado (`PROTOCOLO §3.6`); o fallback só existe em `OutputPolicy::defaults()` para
/// teste/headless explícito.
#[test]
fn allowlist_vazia_recusa_dir_sem_fallback_tmp() {
    let dir = temp_dir("sem-raizes");
    let policy = OutputPolicy::new(std::iter::empty::<PathBuf>());
    assert!(policy.roots().is_empty());
    let error = policy.resolve(&spec(&dir.display().to_string(), "casa")).expect_err("sem raiz");
    assert!(matches!(&error, StillError::BadOutput(_)), "{error:?}");
    assert_eq!(error.code(), JobErrorCode::BadOutput, "M3: vazio recusa, não escreve em /tmp");

    // O job inteiro recusa antes da GPU e não cria arquivo/partial.
    let outcome = run_with_policy(&request(spec(&dir.display().to_string(), "casa")), OutputPolicy::new(std::iter::empty()));
    assert_eq!(outcome_code(outcome), JobErrorCode::BadOutput);
    assert!(!dir.join("casa.png").exists());
    assert!(!dir.join("casa.png.part").exists());

    // `defaults()` continua sendo o construtor explícito de teste/headless.
    assert!(!OutputPolicy::defaults().roots().is_empty());
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn dir_relativo_ou_basename_com_separador_e_bad_output() {
    let dir = temp_dir("shape");
    let policy = OutputPolicy::new([dir.clone()]);

    let mut relative = spec(&dir.display().to_string(), "casa");
    relative.dir = Some("Renderizacoes".to_owned());
    assert!(matches!(policy.resolve(&relative), Err(StillError::BadOutput(_))));

    let mut traversal = spec(&dir.display().to_string(), "casa");
    traversal.basename = "../fora".to_owned();
    assert!(matches!(policy.resolve(&traversal), Err(StillError::BadOutput(_))));

    let mut dots = spec(&dir.display().to_string(), "casa");
    dots.basename = "..".to_owned();
    assert!(matches!(policy.resolve(&dots), Err(StillError::BadOutput(_))));

    let outcome = run(&request(relative), &dir);
    assert_eq!(outcome_code(outcome), JobErrorCode::BadOutput);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn layers_e_object_id_map_sao_unsupported_feature_antes_da_gpu() {
    let dir = temp_dir("layers");
    let mut layered = spec(&dir.display().to_string(), "casa");
    layered.layers = vec![Layer::Alpha];
    let outcome = run(&request(layered), &dir);
    assert_eq!(outcome_code(outcome), JobErrorCode::UnsupportedFeature);

    let mut object_id = spec(&dir.display().to_string(), "casa");
    object_id.object_id_map = true;
    let outcome = run(&request(object_id), &dir);
    assert_eq!(outcome_code(outcome), JobErrorCode::UnsupportedFeature);

    // EXR ainda não é implementado: falha honesta, sem anunciar `done` parcial.
    let mut exr = spec(&dir.display().to_string(), "casa");
    exr.formats = vec![StillFormat::Exr];
    let outcome = run(&request(exr), &dir);
    assert_eq!(outcome_code(outcome), JobErrorCode::UnsupportedFeature);

    assert!(!dir.join("casa.png").exists());
    assert!(!dir.join("casa.png.part").exists());
    let _ = std::fs::remove_dir_all(dir);
}
