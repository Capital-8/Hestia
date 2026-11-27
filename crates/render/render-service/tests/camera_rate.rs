//! Câmera 30 Hz *latest-wins* no serviço (`PROTOCOLO §10 #8`, `PLANO-F1 F1.7`).
//!
//! O host envia até 60 Hz; o backend aplica no máximo 30 por segundo, coalescendo a pose mais
//! nova e ignorando `cameraRev` antigo. `camera.set` não existe em `follow-hestia`.

mod common;

use render_protocol::hello::CameraMode;
use render_protocol::render::{CameraOrigin, Projection, Vec3};
use render_protocol::{Camera, CameraUpdateMsg, Envelope};
use render_service::{CameraDecision, Dispatch};

use render_core::scene::DeltaOp;

fn pose(x: f64) -> Camera {
    Camera {
        projection: Projection::Perspective,
        position: Vec3 { x, y: -8.0, z: 2.0 },
        target: Vec3 { x: 0.0, y: 0.0, z: 2.0 },
        up: Vec3 { x: 0.0, y: 0.0, z: 1.0 },
        fov_y: 1.0,
        ortho_height: 0.0,
        near: 0.1,
        far: 1_000.0,
    }
}

fn update(revision: u32, x: f64) -> CameraUpdateMsg {
    CameraUpdateMsg {
        envelope: Envelope::default(),
        camera: pose(x),
        camera_rev: revision,
        origin: CameraOrigin::Hestia,
    }
}

/// `PROTOCOLO §10 #8` com o desvio DV-80: 120 Hz de entrada, no máximo 60 aplicações por segundo
/// e a última pose vence. O `cameraRev` é monotônico.
#[test]
fn cento_e_vinte_hz_coalesce_para_sessenta_e_ultima_pose_vence() {
    let mut dispatch = Dispatch::new(0);
    for step in 0..120_u32 {
        let now = u64::from(step) * 8;
        let decision = dispatch.on_camera(update(step + 1, f64::from(step)), now);
        if matches!(decision, CameraDecision::Coalesced { .. }) {
            let _ = dispatch.camera.poll(now);
        }
    }
    // O tique final do controle aplica a pose que ficou pendente.
    let _ = dispatch.camera.poll(1_000);

    let applied = dispatch.camera.applied_count();
    assert!(applied <= 61, "120 Hz não pode passar de 60 aplicações/s: {applied}");
    assert!(applied >= 55, "coalescer não pode perder a cadência: {applied}");
    assert_eq!(dispatch.camera.last().unwrap().revision, 120);
    assert_eq!(dispatch.camera.last().unwrap().camera.position.x, 119.0);
    assert_eq!(dispatch.stats().camera_ignored, 0, "sem revisões antigas nesta sequência");
    assert!(dispatch.stats().camera_coalesced >= 25);
}

/// `cameraRev ≤` aplicado é ignorado, nunca enfileirado (`PROTOCOLO §3.4`).
#[test]
fn camera_rev_antigo_e_ignorado() {
    let mut dispatch = Dispatch::new(0);
    assert!(matches!(dispatch.on_camera(update(10, 1.0), 0), CameraDecision::Applied { revision: 10 }));
    let old = dispatch.on_camera(update(9, 2.0), 100);
    assert_eq!(old, CameraDecision::Ignored { revision: 9, applied: 10 });
    assert_eq!(dispatch.camera.last().unwrap().camera.position.x, 1.0);
    assert_eq!(dispatch.stats().camera_ignored, 1);
}

/// `origin:"plugin"` em `follow-hestia` não move a câmera; o host é o dono (`PROTOCOLO §3.4`).
#[test]
fn camera_de_plugin_recusada_em_follow_hestia() {
    let mut dispatch = Dispatch::new(0);
    let mut message = update(1, 4.0);
    message.origin = CameraOrigin::Plugin;
    assert_eq!(dispatch.on_camera(message, 0), CameraDecision::RejectedOrigin);
    assert!(dispatch.camera.last().is_none());
}

/// `camera.set` (plugin→host no 1.1) é recusado em `follow-hestia` e aceito em `plugin-drives`.
#[test]
fn camera_set_recusada_no_modo_follow_hestia() {
    let mut dispatch = Dispatch::new(0);
    let error = dispatch.apply_camera_set(pose(3.0), 1, 0).expect_err("host dirige a câmera");
    assert_eq!(error.code, render_protocol::ErrorCode::BadRequest);
    dispatch.set_camera_mode(CameraMode::PluginDrives);
    assert!(matches!(
        dispatch.apply_camera_set(pose(3.0), 1, 1_000),
        Ok(CameraDecision::Applied { revision: 1 })
    ));
}

/// Durante um job a câmera do host continua entrando na sessão, sem tocar nos pins do job
/// (`PROTOCOLO §6.3`; o job usa a câmera explícita do request).
#[test]
fn camera_continua_durante_job_sem_alterar_pins() {
    let mut dispatch = Dispatch::new(0);
    let mut state = common::desktop_state();
    let mut channel = render_service::SceneChannel::desktop();
    let snapshot = common::inline_snapshot(1, vec![common::entity("e_a", "wall")]);
    common::apply_inline(&mut state, &mut channel, &snapshot, 1);

    assert!(dispatch.begin_job("job_cam", &mut state));
    dispatch.on_camera(update(1, 1.0), 0);
    dispatch.on_camera(update(2, 2.0), 100);
    assert_eq!(dispatch.camera.last().unwrap().revision, 2);
    assert_eq!(state.revision(), 1, "a cena pinada não muda");
    assert!(dispatch.job_active());

    let _ = dispatch.finish_job(&mut state);
    assert!(!dispatch.job_active());
    assert_eq!(state.mirror().entities.len(), 1);
}

/// `T-V1-002` no serviço: delta durante job é acked+bufferizado e aplicado no terminal do
/// dispatch; a cena pinada não muda antes disso (`PROTOCOLO §6.3`).
#[test]
fn delta_durante_job_aplica_no_terminal_do_dispatch() {
    let mut dispatch = Dispatch::new(0);
    let mut state = common::desktop_state();
    let mut channel = render_service::SceneChannel::desktop();
    let snapshot = common::inline_snapshot(1, vec![common::entity("e_a", "wall")]);
    common::apply_inline(&mut state, &mut channel, &snapshot, 1);
    assert!(dispatch.begin_job("job_delta", &mut state));

    let delta = common::delta_message(
        1,
        2,
        vec![DeltaOp::EntityUpdate {
            entity: common::entity("e_a", "door"),
        }],
        2,
    );
    let response = channel.on_json(delta, &mut state, 0).expect("delta com base exata");
    assert!(response.buffered, "durante o job a cena é imutável");
    assert_eq!(response.ack, Some(2));
    assert_eq!(state.revision(), 1);
    assert_eq!(state.mirror().entities["e_a"].kind, "wall");

    let outcome = dispatch.finish_job(&mut state).expect("job ativo");
    assert_eq!(outcome.applied, vec![2]);
    assert_eq!(state.revision(), 2);
    assert_eq!(state.mirror().entities["e_a"].kind, "door");
    assert_eq!(dispatch.stats().scenes_buffered, 0, "o contador é do dispatch, não do canal");
}

/// `B1` (`REVISAO-F1.7`): o relógio do portão não pode sobreviver à reconexão. A pose aplicada
/// perto do fim da conexão antiga deixa `next_apply_us` no uptime antigo; sem rebase, toda pose
/// da conexão nova cai em `Coalesced` até esse instante vencer.
#[test]
fn camera_aplica_imediatamente_apos_a_reconexao() {
    let mut dispatch = Dispatch::new(0);
    // Sessão de 10 min: a última pose foi aplicada em 600 s (relógio da conexão antiga).
    assert_eq!(dispatch.on_camera(update(1, 1.0), 600_000), CameraDecision::Applied { revision: 1 });
    assert_eq!(dispatch.camera.next_apply_us(), 600_000_000 + 16_666);

    // O `Peer` novo recomeça o relógio em 0 (`session.rs`).
    let mut state = common::desktop_state();
    dispatch.begin_connection(&mut state, 0);
    assert_eq!(dispatch.camera.next_apply_us(), 0, "B1: relógio rebasado no begin_connection");

    // A primeira pose da conexão nova aplica na hora...
    assert_eq!(dispatch.on_camera(update(2, 2.0), 16), CameraDecision::Applied { revision: 2 });
    assert_eq!(dispatch.camera.last().unwrap().camera.position.x, 2.0);
    // ...e o teto de 60 Hz (DV-80) continua valendo depois do rebase: 16 ms ainda é a mesma janela.
    assert_eq!(dispatch.on_camera(update(3, 3.0), 16), CameraDecision::Coalesced { revision: 3 });
    let pose = dispatch.camera.poll(50).expect("a pendente aplica na janela de 60 Hz");
    assert_eq!(pose.revision, 3);
    assert_eq!(dispatch.camera.applied_count(), 3);
    assert_eq!(dispatch.stats().camera_ignored, 0);
}

/// `L5`: delta bufferizado durante job não muda a fase — só o terminal aplica a cena.
#[test]
fn delta_bufferizado_nao_antecipa_a_fase() {
    use render_core::settings::RenderSettings as CoreSettings;
    use render_protocol::RenderSettings;
    use render_service::SessionPhase;

    let mut dispatch = Dispatch::new(0);
    let mut state = common::desktop_state();
    let mut channel = render_service::SceneChannel::desktop();
    let snapshot = common::inline_snapshot(1, vec![common::entity("e_a", "wall")]);
    common::apply_inline(&mut state, &mut channel, &snapshot, 1);
    assert_eq!(dispatch.note_scene_applied(&state), Some(SessionPhase::AwaitingSettings));

    let settings: RenderSettings = serde_json::from_value(CoreSettings::default().to_wire_value()).expect("settings válido");
    dispatch.apply_settings(1, settings, 0).unwrap();
    assert_eq!(dispatch.phase(), SessionPhase::Preview);

    assert!(dispatch.begin_job("job_fase", &mut state));
    let delta = common::delta_message(
        1,
        2,
        vec![DeltaOp::EntityUpdate {
            entity: common::entity("e_a", "door"),
        }],
        2,
    );
    let response = channel.on_json(delta, &mut state, 0).expect("delta com base exata");
    assert!(response.buffered);
    dispatch.note_scene_buffered();
    assert_eq!(dispatch.phase(), SessionPhase::Preview, "delta bufferizado não antecipa a prévia");
    assert_eq!(dispatch.stats().scenes_buffered, 1);
    assert_eq!(state.revision(), 1, "a cena pinada não muda no job");

    let outcome = dispatch.finish_job(&mut state).expect("job ativo");
    assert_eq!(outcome.applied, vec![2]);
    assert_eq!(state.revision(), 2);
    assert_eq!(dispatch.phase(), SessionPhase::Preview);
}

/// Teste no app (2026-11-26): o Render reaberto em outro projeto na MESMA conexão (welcome novo,
/// `resumed: false`) ignorava toda câmera nova (revisões recomeçam em 1) e nunca mostrava o 1º quadro.
#[test]
fn sessao_nova_na_mesma_conexao_aceita_camera_desde_a_revisao_1() {
    let mut dispatch = Dispatch::new(0);
    assert_eq!(dispatch.on_camera(update(500, 1.0), 0), CameraDecision::Applied { revision: 500 });
    dispatch.begin_session(1_000);
    assert_eq!(dispatch.phase(), render_service::dispatch::SessionPhase::AwaitingScene);
    assert_eq!(dispatch.on_camera(update(1, 2.0), 1_000), CameraDecision::Applied { revision: 1 });
}
