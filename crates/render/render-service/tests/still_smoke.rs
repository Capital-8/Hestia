//! F1.11 — still de fumaça 1920×1080/samples 32 pelo caminho real.
//!
//! Prova: PNG 1920×1080 válido, hash no `done`, `seed`/`frameIndex`/`settingsHash` pinados,
//! nenhum pixel no terminal e o job não altera a cena/câmera da sessão (`T-V1-010`,
//! `ARQUITETURA §9 #7`).

use std::path::PathBuf;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings as CoreSettings;
use render_protocol::render::{OutputSpec, StillFormat};
use render_protocol::{Camera as WireCamera, Envelope, RenderSettings, StillRequest};
use render_service::job::{run_still, CancelToken, GpuStillRenderer, OutputPolicy, StillOutcome};
use render_service::state::SceneState;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn reference() -> (SceneSnapshot, WireCamera, RenderSettings, CoreSettings) {
    let raw = std::fs::read_to_string(root().join("tests/render/reference/scenes/REF-praca-v1.json")).expect("cena de referência");
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let camera: WireCamera = serde_json::from_value(serde_json::to_value(snapshot.camera).expect("câmera serializa")).expect("câmera de fio");
    let raw = std::fs::read_to_string(root().join("tests/render/contract/fixtures/settings.default.json")).expect("settings default");
    let settings: RenderSettings = serde_json::from_str(&raw).expect("settings de fio");
    let core: CoreSettings = serde_json::from_str(&raw).expect("settings canônico");
    (snapshot, camera, settings, core)
}

fn request(dir: &str, basename: &str, camera: WireCamera, settings: RenderSettings, revision: u32) -> StillRequest {
    StillRequest {
        envelope: Envelope {
            seq: None,
            id: Some("job_smoke".to_owned()),
            re: None,
        },
        job_id: "job_smoke".to_owned(),
        scene_revision: revision,
        camera_rev: None,
        camera,
        settings_rev: None,
        settings,
        settings_hash: None,
        output: OutputSpec {
            dir: Some(dir.to_owned()),
            basename: basename.to_owned(),
            width: 1920,
            height: 1080,
            formats: vec![StillFormat::Png],
            samples: 32,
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
    let dir = std::env::temp_dir().join(format!("hestia-f111-{name}-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("diretório temporário");
    dir
}

#[test]
fn still_1920x1080_gera_png_real_com_hash_e_sem_pixels_no_done() {
    let (snapshot, camera, settings, core_settings) = reference();
    let dir = temp_dir("smoke");
    let dir_text = dir.display().to_string();
    let revision = u32::try_from(snapshot.revision).expect("revisão cabe em u32");

    // Passa pela cena aplicada real: o job recebe uma visão e não altera a sessão.
    let mut state = SceneState::default();
    let blobs = render_service::BlobSet::new();
    state.apply_snapshot(snapshot.clone(), &blobs).expect("snapshot aplicado");
    let applied_revision = state.revision();
    let applied_camera = state.camera().cloned();
    let scene_view = state.render_snapshot().expect("visão de render");

    let request = request(&dir_text, "smoke_1920x1080", camera, settings, revision);
    let policy = OutputPolicy::new([dir.clone()]);
    let cancel = CancelToken::new();
    let mut renderer = GpuStillRenderer::default();
    let mut fractions = Vec::new();
    let mut phases = Vec::new();
    let outcome = run_still(&request, &scene_view, &policy, &mut renderer, &cancel, &mut |state| {
        fractions.push(state.fraction());
        phases.push(state.phase().as_str());
    });

    let StillOutcome::Done(done) = outcome else {
        panic!("still falhou: {:?}", outcome.to_value());
    };
    assert_eq!(done.job_id, "job_smoke");
    assert_eq!(done.frame_index, 0);
    assert_eq!(done.seed, 42, "seed default vai no done");
    assert_eq!(done.settings_hash, core_settings.settings_hash());
    assert_eq!(done.outputs.len(), 1);
    // F4.5: o grafo acumula `CAPTURE_JITTER_SAMPLES` (16) frames jitterados e o `done` reporta o
    // valor efetivo (16 spp), não o eco do pedido (32). `DESVIOS.md` F1.11 registra a decisão.
    assert_eq!(done.stats.samples, Some(16), "stats.samples precisa ser o efetivo, não o pedido");
    assert_eq!(done.stats.preset, Some(render_protocol::CapturePreset::Capture));

    let output = &done.outputs[0];
    assert_eq!((output.width, output.height), (1920, 1080));
    assert_eq!(output.format, "png");
    assert_eq!(output.color_space.as_deref(), Some("srgb"));
    let path = output.path.as_deref().expect("path no desktop");
    let bytes = std::fs::read(path).expect("PNG no disco");
    assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n");
    assert_eq!(u32::from_be_bytes(bytes[16..20].try_into().expect("IHDR width")), 1920);
    assert_eq!(u32::from_be_bytes(bytes[20..24].try_into().expect("IHDR height")), 1080);
    // M2: `icc:"sRGB2014"` só é honesto com o chunk `sRGB` no arquivo.
    let mut offset = 8;
    let mut chunk_kinds = Vec::new();
    while offset + 8 <= bytes.len() {
        let len = u32::from_be_bytes(bytes[offset..offset + 4].try_into().expect("len")) as usize;
        chunk_kinds.push(bytes[offset + 4..offset + 8].to_vec());
        offset += 12 + len;
    }
    assert!(chunk_kinds.iter().any(|kind| kind == b"sRGB"), "PNG sem chunk sRGB: {chunk_kinds:?}");
    assert_eq!(output.icc.as_deref(), Some("sRGB2014"));
    assert_eq!(output.bytes, bytes.len() as u64);
    assert_eq!(output.hash, render_core::blake3_tagged(&bytes), "hash é do arquivo final");
    assert!(!dir.join("smoke_1920x1080.png.part").exists(), ".part não sobrevive");

    // `done` não tem pixels: só path/bytes/hash/metadados.
    let wire = serde_json::to_string(&done).expect("done serializa");
    for forbidden in ["pixels", "base64", "image/png;base64", "data:image"] {
        assert!(!wire.contains(forbidden), "terminal não pode carregar {forbidden}");
    }

    // Progresso monotônico e o job não mexe em cena/câmera/revisão (`PROTOCOLO §5.2` #12).
    assert!(fractions.windows(2).all(|pair| pair[0] <= pair[1]), "fractions regrediram: {fractions:?}");
    assert_eq!(fractions.last().copied(), Some(1.0));
    // M4: só fases de `PROTOCOLO §3.10` (o `done` é o único terminal no progresso).
    assert!(
        phases
            .iter()
            .all(|phase| matches!(*phase, "preparing" | "rendering" | "encoding" | "writing" | "done")),
        "fase fora do enum: {phases:?}"
    );
    assert_eq!(state.revision(), applied_revision);
    assert_eq!(state.camera().cloned(), applied_camera);

    let _ = std::fs::remove_dir_all(dir);
}
