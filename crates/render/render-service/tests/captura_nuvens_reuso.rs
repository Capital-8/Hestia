//! O cache de nuvens tem de sobreviver entre capturas da mesma sessão/renderer quando nada que o
//! afeta mudou: a 2ª captura com a mesma configuração reaproveita o cache (etapa "nuvens" ~0 ms)
//! e entrega exatamente a mesma imagem.
//!
//! GPU: roda só na validação de qualidade (abre dispositivo gráfico real).

use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_protocol::render::{CapturePreset, JobDoneMsg, OutputSpec, StillFormat};
use render_protocol::{Camera as WireCamera, Envelope, RenderSettings, StillRequest};
use render_service::job::{run_still_with, CancelToken, GpuStillRenderer, LiveOutput, OutputPolicy, StillOutcome, StopToken};
use render_service::perfil_etapas::RegistrarEtapas;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn reference() -> (SceneSnapshot, WireCamera, RenderSettings) {
    let raw = std::fs::read_to_string(root().join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena de referência");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot");
    let camera: WireCamera = serde_json::from_value(serde_json::to_value(snapshot.camera).expect("câmera serializa")).expect("câmera de fio");
    let mut settings: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json"))
        .expect("settings padrão");
    settings.quality.capture = CapturePreset::Capture;
    settings.quality.ai_denoise = Some(false);
    (snapshot, camera, settings)
}

fn request(dir: &str, basename: &str, camera: WireCamera, settings: RenderSettings, revision: u32) -> StillRequest {
    StillRequest {
        envelope: Envelope {
            seq: None,
            id: Some("job_nuvens_reuso".to_owned()),
            re: None,
        },
        job_id: "job_nuvens_reuso".to_owned(),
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
            samples: 4,
            until_stopped: false,
            alpha: false,
            layers: Vec::new(),
            layer_format: render_protocol::LayerFormat::Exr,
            object_id_map: false,
        },
        deterministic: true,
        seed: 42,
        deadline_ms: 3_600_000,
    }
}

fn nuvens_ms(done: &JobDoneMsg) -> f64 {
    let perfil = done
        .stats
        .perfil_etapas
        .as_ref()
        .and_then(RegistrarEtapas::de_json)
        .expect("perfilEtapas");
    perfil
        .etapas()
        .iter()
        .find(|etapa| etapa.nome == "nuvens")
        .map_or(0.0, |etapa| etapa.total_ms)
}

#[test]
#[ignore = "gpu: roda só na validação de qualidade"]
fn segunda_captura_reaproveita_o_cache_de_nuvens_com_a_mesma_imagem() {
    let (snapshot, camera, settings) = reference();
    let dir = std::env::temp_dir().join(format!("hestia-nuvens-reuso-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("diretório temporário");
    let dir_text = dir.display().to_string();
    let policy = OutputPolicy::new([dir.clone()]);
    let revision = u32::try_from(snapshot.revision).expect("revisão cabe em u32");
    let cancel = CancelToken::new();
    let stop = StopToken::new();
    let live = LiveOutput::default();

    // O mesmo renderer/sessão captura duas vezes: o grafo (e seu atmosphere link) volta ao
    // renderer e é reaproveitado na segunda captura.
    let mut renderer = GpuStillRenderer::new(None);
    let req1 = request(&dir_text, "primeira", camera.clone(), settings.clone(), revision);
    let out1 = run_still_with(&req1, &snapshot, &policy, &mut renderer, &cancel, &stop, &live, &mut |_| {});
    let done1 = match out1 {
        StillOutcome::Done(done) => done,
        StillOutcome::Failed(error) => {
            let _ = std::fs::remove_dir_all(&dir);
            if error.message.contains("nenhum adaptador wgpu") {
                eprintln!("captura_nuvens_reuso: sem adaptador GPU; teste ignorado");
                return;
            }
            panic!("1ª captura falhou: {:?}: {}", error.code, error.message);
        }
    };
    let req2 = request(&dir_text, "segunda", camera, settings, revision);
    let out2 = run_still_with(&req2, &snapshot, &policy, &mut renderer, &cancel, &stop, &live, &mut |_| {});
    let done2 = match out2 {
        StillOutcome::Done(done) => done,
        StillOutcome::Failed(error) => {
            let _ = std::fs::remove_dir_all(&dir);
            panic!("2ª captura falhou: {:?}: {}", error.code, error.message);
        }
    };

    let nuvens_1 = nuvens_ms(&done1);
    let nuvens_2 = nuvens_ms(&done2);
    assert!(nuvens_1 > 0.0, "1ª captura deve gerar o cache de nuvens (medido {nuvens_1} ms)");
    assert!(
        nuvens_2 < nuvens_1 * 0.05,
        "2ª captura deveria reaproveitar o cache: 1ª {nuvens_1} ms, 2ª {nuvens_2} ms"
    );
    assert_eq!(done1.outputs[0].hash, done2.outputs[0].hash, "a imagem da 2ª captura deve ser idêntica à da 1ª");
    let _ = std::fs::remove_dir_all(&dir);
}
