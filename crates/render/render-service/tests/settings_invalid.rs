//! Settings inválidos: erro claro, **sem clamp** (`PROTOCOLO §10 #9`, `T-V1-009`, `SCHEMAS §1.3`).
//!
//! Também cobre `unsupported_feature` (denoise reservado), campo desconhecido ignorado,
//! *last-wins* por `settingsRev`, a transição para `preview` e os pins de job (`stale_*`).

mod common;

use render_core::settings::RenderSettings as CoreSettings;
use render_protocol::limits::ProtocolLimits;
use render_protocol::{decode_str, ErrorCode, ProtocolError, RenderSettings};
use render_service::{Dispatch, JobPins, PinError, SessionPhase, SettingsChange, SettingsState};

fn wire_settings() -> RenderSettings {
    let core = CoreSettings::default();
    serde_json::from_value(core.to_wire_value()).expect("default do core é settings de fio válido")
}

fn wire_value() -> serde_json::Value {
    CoreSettings::default().to_wire_value()
}

fn snapshot_state() -> (render_service::SceneState, render_service::SceneChannel, u64) {
    let mut state = common::desktop_state();
    let mut channel = render_service::SceneChannel::desktop();
    let snapshot = common::inline_snapshot(1, vec![common::entity("e_a", "wall")]);
    let revision = common::apply_inline(&mut state, &mut channel, &snapshot, 1);
    (state, channel, revision)
}

/// Faixa inválida é `invalid_settings`, sem correção e sem substituir o último válido.
#[test]
fn valor_fora_da_faixa_nao_aplica_nem_clampa() {
    let mut settings = SettingsState::new();
    let valid = wire_settings();
    let hash = settings.apply(1, valid, 0).unwrap();
    let SettingsChange::Applied { hash: valid_hash, .. } = hash else {
        panic!("primeiro settings deveria aplicar");
    };

    let mut bad = wire_settings();
    bad.atmosphere.time_of_day = 25.0;
    let error = settings.apply(2, bad, 10).expect_err("timeOfDay = 25 é inválido");
    assert_eq!(error.code, ErrorCode::InvalidSettings);
    assert!(error.message.contains("timeOfDay"), "erro nomeia o campo: {}", error.message);
    assert_eq!(settings.revision(), Some(1));
    assert_eq!(settings.hash(), Some(valid_hash.as_str()));
    assert_eq!(settings.applied_count(), 1, "nada foi aplicado");
}

/// `NaN`/`Inf` também são recusados (nunca viram um valor “clampado”).
#[test]
fn nan_e_infinito_sao_invalid_settings() {
    let mut state = SettingsState::new();
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        let mut settings = wire_settings();
        settings.atmosphere.exposure.ev = bad;
        let error = state.apply(1, settings, 0).expect_err("não finito");
        assert_eq!(error.code, ErrorCode::InvalidSettings);
        assert!(state.current().is_none());
    }
}

/// `quality.denoise` é reservado (F6): `unsupported_feature`, sem aplicar.
#[test]
fn denoise_e_unsupported_feature() {
    let mut state = SettingsState::new();
    let mut settings = wire_settings();
    settings.quality.denoise = true;
    let error = state.apply(1, settings, 0).expect_err("denoise é F6");
    assert_eq!(error.code, ErrorCode::UnsupportedFeature);
    assert!(state.current().is_none());
}

/// O decodificador do protocolo recusa o objeto antes do dispatch (`T-V1-009`), e o `seq` fica
/// correlacionado para o controle devolver `ack` sem quebrar a ordem (`PROTOCOLO §1.1`).
#[test]
fn settings_invalido_na_borda_do_fio_tem_codigo_e_seq() {
    let mut value = serde_json::json!({
        "t": "render.settings.set",
        "seq": 4,
        "settingsRev": 1,
        "settings": wire_value()
    });
    value["settings"]["atmosphere"]["timeOfDay"] = serde_json::json!(25);
    let error: ProtocolError = decode_str(&value.to_string(), &ProtocolLimits::desktop()).expect_err("fora da faixa");
    assert_eq!(error.code, ErrorCode::InvalidSettings);
    assert_eq!(error.seq, Some(4));
    assert!(!error.fatal, "é erro de aplicação, não de transporte");
}

/// Campo desconhecido é ignorado (aditivo) e o hash é o do objeto canônico conhecido.
#[test]
fn campo_desconhecido_e_ignorado_sem_mudar_o_hash() {
    let mut value = wire_value();
    value["futureField"] = serde_json::json!({"x": 1});
    let settings: RenderSettings = serde_json::from_value(value).expect("campo desconhecido é aditivo");
    let mut state = SettingsState::new();
    let SettingsChange::Applied { hash, .. } = state.apply(1, settings, 0).unwrap() else {
        panic!("settings válido");
    };
    assert_eq!(hash, render_core::settings_hash(&CoreSettings::default()));
}

/// O backend aplica o último (`settingsRev` crescente); rev menor/igual é ignorado.
#[test]
fn backend_aplica_o_ultimo_settings() {
    let mut state = SettingsState::new();
    let mut first = wire_settings();
    first.atmosphere.sun.intensity = 0.4;
    let SettingsChange::Applied { hash: first_hash, .. } = state.apply(2, first, 0).unwrap() else {
        panic!();
    };

    let mut older = wire_settings();
    older.atmosphere.sun.intensity = 1.5;
    assert!(matches!(
        state.apply(1, older.clone(), 10).unwrap(),
        SettingsChange::IgnoredOlder { requested: 1, applied: 2 }
    ));
    assert_eq!(state.hash(), Some(first_hash.as_str()));

    let mut newer = wire_settings();
    newer.atmosphere.sun.intensity = 1.5;
    let SettingsChange::Applied { hash, .. } = state.apply(3, newer, 20).unwrap() else {
        panic!();
    };
    assert_ne!(hash, first_hash);
    assert_eq!(state.revision(), Some(3));
}

/// A fase só vira `preview` com a primeira cena **e** o primeiro settings aplicados.
#[test]
fn preview_so_com_cena_e_settings() {
    let mut dispatch = Dispatch::new(0);
    assert_eq!(dispatch.phase(), SessionPhase::AwaitingScene);

    dispatch.apply_settings(1, wire_settings(), 0).unwrap();
    assert_eq!(dispatch.phase(), SessionPhase::AwaitingScene, "settings sem cena não desenha");

    let (state, _channel, revision) = snapshot_state();
    assert_eq!(dispatch.note_scene_applied(&state), Some(SessionPhase::Preview));
    assert_eq!(dispatch.phase(), SessionPhase::Preview);
    assert_eq!(dispatch.settings.revision(), Some(1));
    assert_eq!(state.revision(), revision);

    // Na ordem inversa: cena primeiro espera settings.
    let mut dispatch = Dispatch::new(0);
    assert_eq!(dispatch.note_scene_applied(&state), Some(SessionPhase::AwaitingSettings));
    dispatch.apply_settings(1, wire_settings(), 0).unwrap();
    assert_eq!(dispatch.phase(), SessionPhase::Preview);
}

/// Pins: `sceneRevision`/`cameraRev`/`settingsRev`/`settingsHash` divergentes dão `stale_*`;
/// job ativo dá `busy` (`T-V1-008`, `PROTOCOLO §3.6/§3.13`).
#[test]
fn pins_divergentes_dao_stale_sem_iniciar_job() {
    let (mut state, _channel, _revision) = snapshot_state();
    let mut dispatch = Dispatch::new(0);
    let mut camera = render_protocol::CameraUpdateMsg {
        envelope: Default::default(),
        camera: render_protocol::Camera {
            projection: render_protocol::render::Projection::Perspective,
            position: render_protocol::render::Vec3 { x: 1.0, y: -2.0, z: 1.5 },
            target: render_protocol::render::Vec3 { x: 0.0, y: 0.0, z: 1.5 },
            up: render_protocol::render::Vec3 { x: 0.0, y: 0.0, z: 1.0 },
            fov_y: 1.0,
            ortho_height: 0.0,
            near: 0.1,
            far: 1_000.0,
        },
        camera_rev: 4,
        origin: render_protocol::render::CameraOrigin::Hestia,
    };
    dispatch.on_camera(camera.clone(), 0);
    dispatch.apply_settings(3, wire_settings(), 0).unwrap();
    let hash = dispatch.settings.hash().unwrap().to_owned();

    let ok = JobPins {
        scene_revision: state.revision(),
        camera_rev: Some(4),
        settings_rev: Some(3),
        settings_hash: Some(&hash),
    };
    assert_eq!(dispatch.check_pins(&state, ok), Ok(()));

    let stale_scene = JobPins {
        scene_revision: state.revision() + 1,
        ..ok
    };
    assert_eq!(
        dispatch.check_pins(&state, stale_scene),
        Err(PinError::StaleScene {
            applied: state.revision(),
            requested: state.revision() + 1
        })
    );
    let stale_camera = JobPins { camera_rev: Some(9), ..ok };
    assert_eq!(
        dispatch.check_pins(&state, stale_camera),
        Err(PinError::StaleCamera { applied: 4, requested: 9 })
    );
    let stale_settings = JobPins { settings_rev: Some(2), ..ok };
    assert_eq!(
        dispatch.check_pins(&state, stale_settings),
        Err(PinError::StaleSettings { applied: 3, requested: 2 })
    );
    let wrong_hash = JobPins {
        settings_hash: Some("blake3:0000"),
        ..ok
    };
    assert_eq!(dispatch.check_pins(&state, wrong_hash), Err(PinError::SettingsHash));
    assert_eq!(PinError::StaleScene { applied: 1, requested: 2 }.code(), "stale_scene");
    assert!(PinError::StaleScene { applied: 1, requested: 2 }.retryable());

    assert!(dispatch.begin_job("job_pins", &mut state));
    let busy = JobPins {
        scene_revision: state.revision(),
        camera_rev: None,
        settings_rev: None,
        settings_hash: None,
    };
    assert_eq!(dispatch.check_pins(&state, busy), Err(PinError::Busy));
    camera.camera_rev = 5;
    dispatch.on_camera(camera, 100);
    assert_eq!(dispatch.camera.last().unwrap().revision, 5, "câmera da sessão não é pinada pelo job");
}

/// `L3`: a precedência dos pins é busy → cena → câmera → `settingsRev` → `settingsHash`, e um
/// `settingsHash` divergente é `bad_request` (não `stale_settings`).
#[test]
fn precedencia_dos_pins_e_settings_hash() {
    let (state, _channel, revision) = snapshot_state();
    let mut dispatch = Dispatch::new(0);
    let update = render_protocol::CameraUpdateMsg {
        envelope: Default::default(),
        camera: render_protocol::Camera {
            projection: render_protocol::render::Projection::Perspective,
            position: render_protocol::render::Vec3 { x: 1.0, y: -2.0, z: 1.5 },
            target: render_protocol::render::Vec3 { x: 0.0, y: 0.0, z: 1.5 },
            up: render_protocol::render::Vec3 { x: 0.0, y: 0.0, z: 1.0 },
            fov_y: 1.0,
            ortho_height: 0.0,
            near: 0.1,
            far: 1_000.0,
        },
        camera_rev: 4,
        origin: render_protocol::render::CameraOrigin::Hestia,
    };
    dispatch.on_camera(update, 0);
    dispatch.apply_settings(3, wire_settings(), 0).unwrap();
    let zero_hash = format!("blake3:{}", "0".repeat(64));

    // Cena divergente vence câmera e settings (e o hash).
    let stale_scene = JobPins {
        scene_revision: revision + 1,
        camera_rev: Some(9),
        settings_rev: Some(1),
        settings_hash: Some(&zero_hash),
    };
    assert_eq!(
        dispatch.check_pins(&state, stale_scene),
        Err(PinError::StaleScene {
            applied: revision,
            requested: revision + 1
        })
    );
    // Cena ok: a câmera vence settings/hash.
    let stale_camera = JobPins {
        scene_revision: revision,
        camera_rev: Some(9),
        settings_rev: Some(1),
        settings_hash: Some(&zero_hash),
    };
    assert_eq!(
        dispatch.check_pins(&state, stale_camera),
        Err(PinError::StaleCamera { applied: 4, requested: 9 })
    );
    // Câmera ok: `settingsRev` vence o hash.
    let stale_settings = JobPins {
        scene_revision: revision,
        camera_rev: Some(4),
        settings_rev: Some(1),
        settings_hash: Some(&zero_hash),
    };
    assert_eq!(
        dispatch.check_pins(&state, stale_settings),
        Err(PinError::StaleSettings { applied: 3, requested: 1 })
    );
    // Só o hash divergente: `bad_request`, não `stale_settings`, e não retryable.
    let bad_hash = JobPins {
        settings_rev: Some(3),
        settings_hash: Some(&zero_hash),
        ..stale_settings
    };
    assert_eq!(dispatch.check_pins(&state, bad_hash), Err(PinError::SettingsHash));
    assert_eq!(PinError::SettingsHash.code(), "bad_request");
    assert!(!PinError::SettingsHash.retryable());
}

/// `overrides.set/clear` não mudam snapshot, revisão nem `sceneHash` (`CONTRATO-CENA §5.3`).
#[test]
fn override_nao_muda_snapshot_nem_hash() {
    let snapshot = common::inline_snapshot(1, vec![common::entity("e_a", "wall")]);
    let before = render_core::scene_hash(&snapshot);
    let mut store = render_service::OverrideStore::new();
    store.set("m1", &serde_json::json!({"color": "#aabbcc", "gloss": 0.2})).unwrap();
    store.set("m2", &serde_json::json!({"opacity": 0.5})).unwrap();
    assert_eq!(render_core::scene_hash(&snapshot), before, "override não entra no HSC1");
    assert!(snapshot.overrides.is_empty(), "o snapshot recebido não é mutado");

    let (state, _channel, revision) = snapshot_state();
    store.clear("m1").unwrap();
    assert_eq!(state.revision(), revision);
    assert!(state.overrides().is_empty(), "o espelho da cena não recebe override");
    assert_eq!(store.len(), 1);
}

/// `M2`: o `OverrideStore` é o dono único e o espelho da cena sobrevive a um snapshot novo.
#[test]
fn override_sobrevive_a_snapshot_e_espelha_na_cena() {
    let (mut state, mut channel, _revision) = snapshot_state();
    let mut dispatch = Dispatch::new(0);
    dispatch
        .set_override(&mut state, "m1", &serde_json::json!({"color": "#aabbcc", "gloss": 0.2}))
        .unwrap();
    assert_eq!(state.overrides()["m1"].color.as_deref(), Some("#aabbcc"), "M2: o override chega ao SceneState");

    let next = common::inline_snapshot(2, vec![common::entity("e_b", "wall")]);
    let response = channel
        .on_json(common::snapshot_without_blobs(&next, 2), &mut state, 0)
        .expect("snapshot 2 aplicado");
    assert_eq!(response.revision, 2);
    dispatch.note_scene_applied(&state);
    dispatch.sync_overrides(&mut state);

    assert_eq!(dispatch.overrides.get("m1").unwrap().color.as_deref(), Some("#aabbcc"));
    assert_eq!(state.overrides()["m1"].color.as_deref(), Some("#aabbcc"), "M2: snapshot não apaga override");
    assert_eq!(state.revision(), 2, "override não é cena: a revisão segue o snapshot");
}

/// `L7`: os overrides do snapshot do projeto deixam de ser payload morto: o `OverrideStore` os
/// adota uma vez, sem sobrescrever o que o host já definiu (`M2`).
#[test]
fn snapshot_semeia_overrides_sem_sobrescrever_o_host() {
    let mut state = common::desktop_state();
    let mut channel = render_service::SceneChannel::desktop();
    let mut snapshot = common::inline_snapshot(1, vec![common::entity("e_a", "wall")]);
    snapshot.overrides.insert(
        "m_snap".to_owned(),
        render_service::parse_override(&serde_json::json!({"color": "#101010"})).unwrap(),
    );
    snapshot.overrides.insert(
        "m_host".to_owned(),
        render_service::parse_override(&serde_json::json!({"color": "#202020"})).unwrap(),
    );
    common::apply_inline(&mut state, &mut channel, &snapshot, 1);
    let mut dispatch = Dispatch::new(0);
    dispatch.note_scene_applied(&state);
    assert_eq!(dispatch.adopt_snapshot_overrides(&mut state), 2);
    assert_eq!(dispatch.overrides.get("m_snap").unwrap().color.as_deref(), Some("#101010"));
    assert_eq!(state.overrides()["m_snap"].color.as_deref(), Some("#101010"), "L7: o snapshot chega ao store");
    assert_eq!(state.revision(), 1, "override não mexe na revisão");

    // O host sobrescreve m_host; um snapshot novo não pode apagar a decisão da sessão.
    dispatch.set_override(&mut state, "m_host", &serde_json::json!({"color": "#abcdef"})).unwrap();
    let mut next = common::inline_snapshot(2, vec![common::entity("e_b", "wall")]);
    next.overrides.insert(
        "m_host".to_owned(),
        render_service::parse_override(&serde_json::json!({"color": "#ffffff"})).unwrap(),
    );
    next.overrides.insert(
        "m_novo".to_owned(),
        render_service::parse_override(&serde_json::json!({"color": "#00ff00"})).unwrap(),
    );
    let response = channel
        .on_json(common::snapshot_without_blobs(&next, 2), &mut state, 0)
        .expect("snapshot 2 aplicado");
    assert_eq!(response.revision, 2);
    dispatch.note_scene_applied(&state);
    assert_eq!(dispatch.adopt_snapshot_overrides(&mut state), 1, "só m_novo entra");
    assert_eq!(
        dispatch.overrides.get("m_host").unwrap().color.as_deref(),
        Some("#abcdef"),
        "o host vence o snapshot"
    );
    assert_eq!(dispatch.overrides.get("m_novo").unwrap().color.as_deref(), Some("#00ff00"));
    assert_eq!(state.overrides()["m_host"].color.as_deref(), Some("#abcdef"));
    assert_eq!(state.revision(), 2);

    // O mapa do snapshot foi consumido na semeadura: limpar um override semeado não é desfeito
    // por uma aplicação posterior (delta/tique) que reespelhe o store.
    dispatch.clear_override(&mut state, "m_snap").unwrap();
    assert_eq!(dispatch.adopt_snapshot_overrides(&mut state), 0, "nada é readotado sem snapshot novo");
    assert!(dispatch.overrides.get("m_snap").is_none());
    assert!(state.overrides().get("m_snap").is_none());
}

/// `M3`: o pin de `cameraRev` aceita a pose que o portão já aceitou e ainda está pendente de
/// aplicación no próximo tique (sem `stale_camera` falso).
#[test]
fn pin_de_camera_aceita_a_pose_pendente() {
    let (state, _channel, _revision) = snapshot_state();
    let mut dispatch = Dispatch::new(0);
    let update = |rev: u32, x: f64| render_protocol::CameraUpdateMsg {
        envelope: Default::default(),
        camera: render_protocol::Camera {
            projection: render_protocol::render::Projection::Perspective,
            position: render_protocol::render::Vec3 { x, y: -2.0, z: 1.5 },
            target: render_protocol::render::Vec3 { x: 0.0, y: 0.0, z: 1.5 },
            up: render_protocol::render::Vec3 { x: 0.0, y: 0.0, z: 1.0 },
            fov_y: 1.0,
            ortho_height: 0.0,
            near: 0.1,
            far: 1_000.0,
        },
        camera_rev: rev,
        origin: render_protocol::render::CameraOrigin::Hestia,
    };

    assert!(matches!(dispatch.on_camera(update(1, 1.0), 0), render_service::CameraDecision::Applied { .. }));
    assert!(matches!(
        dispatch.on_camera(update(2, 2.0), 10),
        render_service::CameraDecision::Coalesced { .. }
    ));
    assert_eq!(dispatch.camera.pending().unwrap().revision, 2, "a pose 2 está aceita e pendente");

    let pin = JobPins {
        scene_revision: state.revision(),
        camera_rev: Some(2),
        settings_rev: None,
        settings_hash: None,
    };
    assert_eq!(dispatch.check_pins(&state, pin), Ok(()), "M3: pending conta como revisão aplicável");

    let stale = JobPins { camera_rev: Some(3), ..pin };
    assert_eq!(dispatch.check_pins(&state, stale), Err(PinError::StaleCamera { applied: 2, requested: 3 }));
}
