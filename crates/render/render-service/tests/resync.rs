//! `scene.resync`: motivos de `PROTOCOLO §3.3`, timeout de 120 s e recuperação sem cena parcial.
//!
//! `PROTOCOLO §10` #5/#6 e `CONTRATO-CENA §4.5`: resync é a válvula de escape; o backend não
//! remenda delta perdido nem aplica blob com hash divergente.

mod common;

use render_core::limits::Limits;
use render_core::scene::{DeltaOp, SceneEntity, SceneMesh, SceneSnapshot};
use render_protocol::{Message, ResyncReason};
use render_service::scene_channel::{resync_message, SceneChannel};

/// `PROTOCOLO §1.5`: o ack de cena com blobs tem 120 s; o parcial é descartado e vira resync.
#[test]
fn timeout_de_120s_descarta_o_parcial() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let fixture = common::quad_blob_fixture(1, 20);

    channel.on_json(fixture.message.clone(), &mut state, 1_000).expect("manifesto");
    assert!(channel.is_awaiting_chunks());
    assert!(channel.poll_timeout(120_999, &state).is_none(), "antes de 120 s nada acontece");

    let response = channel.poll_timeout(121_000, &state).expect("timeout de 120 s");
    assert_eq!(response.resync, Some(ResyncReason::BlobTimeout));
    assert_eq!(response.ack, None);
    assert_eq!(response.error.as_ref().map(|error| error.code), Some(render_protocol::ErrorCode::BlobTimeout));
    assert!(!channel.is_awaiting_chunks());
    assert!(!state.has_snapshot());

    // O host responde com snapshot; o canal aceita normalmente depois do timeout.
    let snapshot = common::inline_snapshot(4, vec![common::entity("e_depois", "wall")]);
    let response = channel
        .on_json(common::snapshot_without_blobs(&snapshot, 30), &mut state, 200_000)
        .expect("snapshot após resync");
    assert_eq!(response.ack, Some(30));
    assert_eq!(state.revision(), 4);
}

/// `CONTRATO-CENA §4.5`: hash desconhecido em `mesh.shared` é `cache_lost` → resync.
#[test]
fn mesh_shared_desconhecida_pede_cache_lost() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();

    let hash = render_core::blake3_tagged(b"malha-que-nao-esta-na-sessao");
    let mut entity = SceneEntity::new("e_compartilhada", "wall");
    entity.mesh = Some(SceneMesh::shared(hash));
    let snapshot = common::inline_snapshot(1, vec![entity]);

    let response = channel
        .on_json(common::snapshot_without_blobs(&snapshot, 31), &mut state, 0)
        .expect("snapshot chega ao canal");
    assert_eq!(response.resync, Some(ResyncReason::CacheLost));
    assert_eq!(response.ack, Some(31));
    assert!(!state.has_snapshot());
    assert_eq!(state.revision(), 0);
}

/// `M1`/`PROTOCOLO §1.4/§3.3`: chunk fora de ordem é violação de manifesto → `bad_request`
/// fatal, **não** `blob_hash` (que é hash divergente).
#[test]
fn chunk_fora_de_ordem_e_bad_request_fatal_sem_virar_resync() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let fixture = common::quad_blob_fixture(1, 20);
    assert!(fixture.frames.len() >= 2);

    channel.on_json(fixture.message.clone(), &mut state, 0).expect("manifesto");
    let error = channel.on_binary(&fixture.frames[1], &mut state).expect_err("chunk 1 chega antes do 0");
    assert_eq!(error.code, render_protocol::ErrorCode::BadRequest);
    assert!(error.fatal, "ordem/manifesto é violação fatal");
    assert!(!channel.is_awaiting_chunks());
    assert!(!state.has_snapshot());
}

/// `PROTOCOLO §3.3`: `scene.resync` é numerada, tem `id` e o motivo em snake_case.
#[test]
fn mensagem_de_resync_tem_forma_do_contrato() {
    let message = resync_message(ResyncReason::BaseRevisionMismatch, 42, "rs_1");
    let bytes = message.encode_canonical().expect("codifica");
    let decoded = render_protocol::decode(&bytes, &render_protocol::ProtocolLimits::desktop()).expect("decodifica");
    let Message::SceneResync(resync) = decoded else {
        panic!("esperava scene.resync");
    };
    assert_eq!(resync.envelope.seq, Some(42));
    assert_eq!(resync.envelope.id.as_deref(), Some("rs_1"));
    assert_eq!(resync.reason, ResyncReason::BaseRevisionMismatch);
    let text = String::from_utf8(bytes).expect("JSON é UTF-8");
    assert!(text.contains("\"reason\":\"base_revision_mismatch\""));
}

/// Cobre os seis motivos de `PROTOCOLO §3.3` (o `resume_mismatch` é emitido pela reconexão F1.6
/// usando o mesmo construtor; aqui provamos a forma de todos).
#[test]
fn todos_os_motivos_de_resync_codificam_em_snake_case() {
    let cases = [
        (ResyncReason::BaseRevisionMismatch, "base_revision_mismatch"),
        (ResyncReason::BlobHash, "blob_hash"),
        (ResyncReason::BlobTimeout, "blob_timeout"),
        (ResyncReason::CacheLost, "cache_lost"),
        (ResyncReason::Limit, "limit"),
        (ResyncReason::ResumeMismatch, "resume_mismatch"),
    ];
    for (reason, expected) in cases {
        let message = resync_message(reason, 1, "rs_x");
        let bytes = message.encode_canonical().expect("codifica");
        let text = String::from_utf8(bytes.clone()).expect("UTF-8");
        assert!(text.contains(&format!("\"reason\":\"{expected}\"")), "{text}");
        let decoded = render_protocol::decode(&bytes, &render_protocol::ProtocolLimits::desktop()).expect("decodifica");
        let Message::SceneResync(resync) = decoded else {
            panic!("esperava scene.resync");
        };
        assert_eq!(resync.reason, reason);
    }
}

/// Durante job, delta com base errada é acked/bufferizado e só no terminal vira resync.
#[test]
fn delta_com_base_errada_durante_job_so_pede_resync_no_terminal() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let snapshot = common::inline_snapshot(1, vec![common::entity("e_a", "wall")]);
    common::apply_inline(&mut state, &mut channel, &snapshot, 10);

    state.begin_job();
    let delta = common::delta_message(
        0,
        1,
        vec![DeltaOp::EntityAdd {
            entity: common::entity("e_b", "floor"),
        }],
        11,
    );
    let response = channel.on_json(delta, &mut state, 0).expect("acked no job");
    assert_eq!(response.ack, Some(11));
    assert!(response.buffered);
    assert!(response.resync.is_none(), "o resync não interrompe a captura");
    assert_eq!(state.revision(), 1);

    let outcome = state.finish_job();
    assert_eq!(outcome.resync, Some(ResyncReason::BaseRevisionMismatch));
    assert!(outcome.applied.is_empty());
    assert_eq!(state.revision(), 1);
    assert!(!state.mirror().entities.contains_key("e_b"));
}

/// `CONTRATO-CENA §7.1`: cena acima do limite é recusa clara, não clamp.
#[test]
fn cena_acima_do_limite_e_recusada() {
    let mut limits = Limits::desktop();
    limits.max_entities = 1;
    let mut state = render_service::SceneState::new(limits);
    let mut channel = SceneChannel::desktop();
    let snapshot = common::inline_snapshot(1, vec![common::entity("e_1", "wall"), common::entity("e_2", "floor")]);

    let error = channel
        .on_json(common::snapshot_without_blobs(&snapshot, 12), &mut state, 0)
        .expect_err("duas entidades acima do limite");
    assert_eq!(error.code, render_protocol::ErrorCode::BadRequest);
    assert!(!state.has_snapshot());
}

/// Blob declarado mas não entregue (referência inconsistente) não aplica a cena.
#[test]
fn blob_referenciado_e_ausente_nao_aplica() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let mut fixture = common::quad_blob_fixture(1, 16 * 1024 * 1024);
    // O manifesto entrega o blob 1, mas a malha aponta para o blob 2.
    let mut value = serde_json::to_value(snapshot_of(&fixture.message)).expect("snapshot");
    if let Some(binary) = value
        .get_mut("entities")
        .and_then(|entities| entities.get_mut(0))
        .and_then(|entity| entity.get_mut("mesh"))
        .and_then(|mesh| mesh.get_mut("binary"))
    {
        binary["blobId"] = serde_json::json!(2_u64);
    }
    let snapshot: SceneSnapshot = serde_json::from_value(value).expect("snapshot tipado");
    fixture.message = common::snapshot_message(
        &snapshot,
        fixture.seq,
        Some(vec![common::manifest(
            fixture.blob_id,
            fixture.blob_bytes.len() as u64,
            fixture.frames.len() as u32,
            &fixture.blob_hash,
        )]),
    );

    channel.on_json(fixture.message, &mut state, 0).expect("manifesto");
    let mut last = None;
    for (index, frame) in fixture.frames.iter().enumerate() {
        let response = channel.on_binary(frame, &mut state).expect("chunk");
        if index + 1 == fixture.frames.len() {
            last = Some(response);
        }
    }
    let response = last.expect("houve último chunk");
    assert_eq!(response.resync, Some(ResyncReason::BlobHash));
    assert_eq!(response.ack, Some(fixture.seq), "a unidade foi verificada, mas não aplicável");
    assert!(!state.has_snapshot());
}

fn snapshot_of(message: &Message) -> serde_json::Value {
    let Message::SceneSnapshot(snapshot) = message else {
        panic!("esperava scene.snapshot");
    };
    snapshot.snapshot.clone()
}
