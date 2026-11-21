//! Heartbeat independente de job e timeout de blobs no tique do controle
//! (`PROTOCOLO §6.2/§1.5`, `PROTOCOLO §10 #7`, `PLANO-F1 F1.7`).
//!
//! O `ping` de 5 s não olha para o estado do job: um still longo continua com o canal vivo. O
//! timeout de 120 s de cena com blobs é acionado pelo mesmo tique, não por um timer do canal.

mod common;

use render_protocol::{Message, ProtocolLimits, ResyncReason};
use render_service::{Dispatch, HeartbeatAction, SceneChannel, Sequencer};

/// `ping` a cada 5 s mesmo com job ativo; o job não silencia o heartbeat.
#[test]
fn ping_continua_durante_job() {
    let mut dispatch = Dispatch::new(0);
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();

    assert!(dispatch.begin_job("job_longo", &mut state));
    let tick = dispatch.tick(&mut channel, &state, 4_999);
    assert_eq!(tick.heartbeat, Some(HeartbeatAction::Idle));
    let tick = dispatch.tick(&mut channel, &state, 5_000);
    assert_eq!(tick.heartbeat, Some(HeartbeatAction::Ping { n: 1 }));
    let tick = dispatch.tick(&mut channel, &state, 10_000);
    assert_eq!(tick.heartbeat, Some(HeartbeatAction::Ping { n: 2 }));
    assert!(dispatch.job_active(), "o tique não termina o job");
    assert_eq!(dispatch.heartbeat.pings(), 2);

    // O job pode durar minutos: o host continua respondendo e o controle tiqua a cada 5 s.
    for now in (15_000..=65_000).step_by(5_000) {
        dispatch.heartbeat.note_seen(now);
        let tick = dispatch.tick(&mut channel, &state, now);
        assert!(matches!(tick.heartbeat, Some(HeartbeatAction::Ping { .. } | HeartbeatAction::Idle)));
    }
    assert!(dispatch.heartbeat.pings() >= 12);
    assert!(dispatch.job_active());
}

/// Silêncio acima de `2,5 ×` o intervalo vira `Timeout`; tráfego recebido reinicia a contagem.
#[test]
fn silencio_de_125x_derruba_e_trafego_reinicia() {
    let mut dispatch = Dispatch::new(0);
    let state = common::desktop_state();
    let mut channel = SceneChannel::desktop();

    let tick = dispatch.tick(&mut channel, &state, 12_501);
    assert!(matches!(tick.heartbeat, Some(HeartbeatAction::Timeout { .. })));

    let mut dispatch = Dispatch::new(0);
    dispatch.heartbeat.note_seen(10_000);
    let tick = dispatch.tick(&mut channel, &state, 22_500);
    assert_eq!(tick.heartbeat, Some(HeartbeatAction::Ping { n: 1 }), "12,5 s exatos não estouram");
    let tick = dispatch.tick(&mut channel, &state, 22_501);
    assert!(matches!(tick.heartbeat, Some(HeartbeatAction::Timeout { .. })));
}

/// `PROTOCOLO §1.5/§6.2`: o tique do heartbeat também aciona o `blob_timeout` de 120 s, mesmo
/// durante um job; o parcial é descartado e o resync não é fatal.
#[test]
fn heartbeat_aciona_o_timeout_de_120s_da_cena() {
    let mut dispatch = Dispatch::new(0);
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let fixture = common::quad_blob_fixture(1, 20);
    let message: Message = common::wire(fixture.message.clone());
    let response = channel.on_json(message, &mut state, 0).expect("manifesto");
    assert!(response.awaiting_chunks.is_some());
    assert!(dispatch.begin_job("job_blob", &mut state));

    let tick = dispatch.tick(&mut channel, &state, 119_999);
    assert!(tick.scene.is_none(), "antes de 120 s nada vence");
    let tick = dispatch.tick(&mut channel, &state, 121_000);
    let response = tick.scene.expect("timeout de blob no heartbeat");
    assert_eq!(response.resync, Some(ResyncReason::BlobTimeout));
    assert_eq!(response.ack, None);
    assert!(!channel.is_awaiting_chunks());
    assert!(dispatch.job_active());
}

/// Janela de 8: o nono numerado espera `ack`; a fila é drenada sem descartar mensagem.
#[test]
fn janela_de_oito_segura_e_drena_a_fila() {
    let mut sequencer = Sequencer::new(8);
    let mut sent = 0;
    for _ in 0..10 {
        sent += sequencer.push(serde_json::json!({"t": "scene.resync", "reason": "cache_lost"}), 0).len();
    }
    assert_eq!(sent, 8);
    assert_eq!(sequencer.in_flight(), 8);
    assert_eq!(sequencer.queued(), 2);
    assert!(sequencer.acknowledge(1));
    assert_eq!(sequencer.flush(10).len(), 1);
    assert_eq!(sequencer.in_flight(), 8);
    assert_eq!(sequencer.queued(), 1);
    assert!(!sequencer.acknowledge(99), "ack desconhecido não mexe na janela");
}

/// `L2`/`PROTOCOLO §6.2`: `ack_timeout` é 5 s — não 4× o heartbeat (20 s) e não muda quando o
/// `welcome` ajusta o intervalo do ping.
#[test]
fn ack_timeout_e_cinco_segundos_independente_do_heartbeat() {
    let mut dispatch = Dispatch::new(0);
    let state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let _ = dispatch.sequencer.push(serde_json::json!({"t": "ping", "n": 1}), 0);

    assert!(dispatch.heartbeat.set_interval_ms(1_000));
    let tick = dispatch.tick(&mut channel, &state, 4_999);
    assert!(tick.ack_timeout.is_none(), "4,999 s ainda não estourou");
    let tick = dispatch.tick(&mut channel, &state, 5_001);
    assert_eq!(tick.ack_timeout, Some(1), "5 s é o timeout de PROTOCOLO §6.2");
}

/// `L4`: `camera.mode` e `event.connection` são notificações 1.1 — não exigem `ack`.
#[test]
fn notificacoes_do_1_1_nao_exigem_ack() {
    use render_service::LegacyKind;
    assert!(!LegacyKind::CameraMode.requires_ack());
    assert!(!LegacyKind::EventConnection.requires_ack());
    assert!(LegacyKind::OverridesSet.requires_ack());
    assert!(LegacyKind::OverridesState.requires_ack());
    assert!(LegacyKind::CameraSet.requires_ack());
}

/// O `hello.resume` recusado pede snapshot com `resume_mismatch` (`PROTOCOLO §3.1/§3.3`).
#[test]
fn resume_recusado_pede_resync_de_mismatch() {
    assert_eq!(Dispatch::resume_mismatch(true, false), Some(ResyncReason::ResumeMismatch));
    assert_eq!(Dispatch::resume_mismatch(true, true), None);
    assert_eq!(Dispatch::resume_mismatch(false, false), None);
    let limits = ProtocolLimits::desktop();
    assert!(limits.max_control_in_flight >= 8);
}
