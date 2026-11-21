//! Ordem de deltas: `baseRevision` exata, ack+buffer durante job e aplicação após o terminal
//! (`CONTRATO-CENA §4.2/§4.6`, `PROTOCOLO §10` #6/#7).

mod common;

use render_core::scene::{DeltaOp, SceneEntity};
use render_protocol::ResyncReason;
use render_service::SceneChannel;

fn snapshot_with_material() -> render_core::scene::SceneSnapshot {
    let mut snapshot = common::inline_snapshot(1, vec![common::entity("e_a", "wall")]);
    snapshot.materials = vec![common::material("m_a")];
    snapshot.entities[0].material_ids = vec!["m_a".to_owned()];
    snapshot.scene_hash = render_core::scene::SceneHash::sha256(render_core::scene_hash(&snapshot));
    snapshot
}

fn moved(id: &str, kind: &str, x: f32) -> SceneEntity {
    let mut entity = SceneEntity::new(id, kind);
    let mut transform = render_core::Mat4::IDENTITY;
    transform.0[12] = x;
    entity.transform = transform;
    entity
}

/// `PROTOCOLO §10 #6`: delta com a revisão exata aplica e vira a nova revisão.
#[test]
fn delta_com_base_exata_aplica() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let snapshot = snapshot_with_material();
    assert_eq!(common::apply_inline(&mut state, &mut channel, &snapshot, 20), 1);

    let delta = common::delta_message(
        1,
        2,
        vec![
            DeltaOp::EntityUpdate {
                entity: moved("e_a", "wall", 2.0),
            },
            DeltaOp::MaterialUpdate {
                material: common::material("m_a"),
            },
        ],
        21,
    );
    let response = channel.on_json(delta, &mut state, 0).expect("delta válido");
    assert_eq!(response.ack, Some(21));
    assert_eq!(response.revision, 2);
    assert!(response.resync.is_none());
    assert_eq!(state.revision(), 2);
    assert_eq!(state.mirror().entities["e_a"].transform.0[12], 2.0);
    assert_eq!(state.mirror().materials["m_a"].color, "#c8c4ba");
}

/// `PROTOCOLO §10 #6`: `baseRevision` fora de ordem pede `scene.resync` e não aplica nada.
#[test]
fn delta_fora_de_ordem_pede_resync_e_nao_aplica() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let snapshot = snapshot_with_material();
    common::apply_inline(&mut state, &mut channel, &snapshot, 20);

    let delta = common::delta_message(
        0,
        1,
        vec![DeltaOp::EntityUpdate {
            entity: moved("e_a", "wall", 9.0),
        }],
        21,
    );
    let response = channel.on_json(delta, &mut state, 0).expect("delta é aceito no fio");
    assert_eq!(response.resync, Some(ResyncReason::BaseRevisionMismatch));
    assert_eq!(response.ack, Some(21), "o delta foi recebido; o resync é o sinal de aplicação");
    assert_eq!(response.revision, 1);
    assert_eq!(state.revision(), 1);
    assert_eq!(state.mirror().entities["e_a"].transform.0[12], 0.0);
}

/// `PROTOCOLO §10 #7`: durante job o delta é acked e bufferizado; aplica depois do done.
#[test]
fn delta_durante_job_e_acked_bufferizado_e_aplicado_no_terminal() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let snapshot = snapshot_with_material();
    common::apply_inline(&mut state, &mut channel, &snapshot, 20);

    state.begin_job();
    let first = common::delta_message(
        1,
        2,
        vec![DeltaOp::EntityUpdate {
            entity: moved("e_a", "wall", 3.0),
        }],
        21,
    );
    let response = channel.on_json(first, &mut state, 0).expect("delta durante job");
    assert_eq!(response.ack, Some(21));
    assert!(response.buffered);
    assert_eq!(state.revision(), 1, "a captura continua na revisão pinada");
    assert_eq!(state.buffered_deltas(), 1);

    let second = common::delta_message(
        2,
        3,
        vec![DeltaOp::EntityAdd {
            entity: moved("e_b", "floor", 0.0),
        }],
        22,
    );
    let response = channel.on_json(second, &mut state, 1).expect("segundo delta");
    assert_eq!(response.ack, Some(22));
    assert!(response.buffered);
    assert_eq!(state.buffered_deltas(), 2);

    let outcome = state.finish_job();
    assert_eq!(outcome.applied, vec![2, 3]);
    assert!(outcome.resync.is_none());
    assert_eq!(state.revision(), 3);
    assert_eq!(state.mirror().entities["e_a"].transform.0[12], 3.0);
    assert!(state.mirror().entities.contains_key("e_b"));
    assert_eq!(state.buffered_deltas(), 0);
}

/// Delta com blob segue o mesmo ack tardio e resolve a malha pelo cache (`PROTOCOLO §1.5`).
#[test]
fn delta_com_blob_so_da_ack_depois_do_hash_e_atualiza_o_cache() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let snapshot = common::inline_snapshot(1, vec![common::entity("e_piso", "floor")]);
    common::apply_inline(&mut state, &mut channel, &snapshot, 20);

    let fixture = common::delta_blob_fixture(1, "e_piso", 20, 21);
    let first = channel.on_json(fixture.message.clone(), &mut state, 0).expect("manifesto do delta");
    assert_eq!(first.ack, None);
    assert_eq!(state.revision(), 1);

    let mut last = None;
    for (index, frame) in fixture.frames.iter().enumerate() {
        let response = channel.on_binary(frame, &mut state).expect("chunk do delta");
        if index + 1 == fixture.frames.len() {
            last = Some(response);
        } else {
            assert_eq!(response.ack, None);
        }
    }
    let response = last.expect("último chunk");
    assert_eq!(response.ack, Some(fixture.seq));
    assert_eq!(response.revision, 2);
    assert!(state.mesh(&fixture.mesh_hash).is_some(), "malha do delta no cache");
    let mesh = state.mirror().entities["e_piso"].mesh.as_ref().expect("malha aplicada");
    assert_eq!(mesh.indices.len(), 6);
}

/// `CONTRATO-CENA §4.6`: 8 deltas cabem; o nono estoura e o resync vem **depois** do job.
#[test]
fn buffer_de_oito_deltas_estoura_e_pede_resync_depois_do_job() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let snapshot = snapshot_with_material();
    common::apply_inline(&mut state, &mut channel, &snapshot, 20);
    state.begin_job();

    for index in 0..8_u64 {
        let seq = 21 + index as u32;
        let delta = common::delta_message(
            1,
            2,
            vec![DeltaOp::EntityUpdate {
                entity: moved("e_a", "wall", index as f32),
            }],
            seq,
        );
        let response = channel.on_json(delta, &mut state, 0).expect("bufferizado");
        assert!(response.buffered);
        assert_eq!(response.ack, Some(seq));
    }
    assert_eq!(state.buffered_deltas(), 8);

    let ninth = common::delta_message(
        1,
        2,
        vec![DeltaOp::EntityUpdate {
            entity: moved("e_a", "wall", 99.0),
        }],
        40,
    );
    let response = channel.on_json(ninth, &mut state, 0).expect("estouro não é erro de protocolo");
    assert!(response.buffered);
    assert_eq!(state.buffered_deltas(), 0, "buffer descartado (§4.6)");

    let outcome = state.finish_job();
    assert!(outcome.applied.is_empty());
    assert_eq!(outcome.resync, Some(ResyncReason::Limit));
    assert_eq!(state.revision(), 1, "a captura não foi afetada");
}

/// Op repetida no mesmo delta é `invalid_scene` (não aplica e não pede resync).
#[test]
fn delta_com_id_duplicado_e_recusado_sem_aplicar() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let snapshot = snapshot_with_material();
    common::apply_inline(&mut state, &mut channel, &snapshot, 20);

    // `entity.add` + `entity.add` do mesmo id: o decodificador aceita a forma, o plano recusa.
    let delta = common::delta_message(
        1,
        2,
        vec![
            DeltaOp::EntityAdd {
                entity: moved("e_novo", "floor", 0.0),
            },
            DeltaOp::EntityAdd {
                entity: moved("e_novo", "floor", 1.0),
            },
        ],
        21,
    );
    let error = channel.on_json(delta, &mut state, 0).expect_err("delta inválido");
    assert_eq!(error.code, render_protocol::ErrorCode::BadRequest);
    assert_eq!(state.revision(), 1);
    assert!(!state.mirror().entities.contains_key("e_novo"));
}

/// `PROTOCOLO §6.3`: snapshot durante o job é recusado; o delta acked aplica no terminal e um
/// delta atrasado com base velha pede resync.
#[test]
fn snapshot_durante_job_nao_descarta_delta_e_delta_atrasado_pede_resync() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let snapshot = snapshot_with_material();
    common::apply_inline(&mut state, &mut channel, &snapshot, 20);

    state.begin_job();
    let delta = common::delta_message(
        1,
        2,
        vec![DeltaOp::EntityUpdate {
            entity: moved("e_a", "wall", 4.0),
        }],
        21,
    );
    channel.on_json(delta, &mut state, 0).expect("bufferizado");
    let newer = common::inline_snapshot(5, vec![common::entity("e_z", "wall")]);
    let error = channel
        .on_json(common::snapshot_without_blobs(&newer, 22), &mut state, 1)
        .expect_err("snapshot durante job é bad_request");
    assert_eq!(error.code, render_protocol::ErrorCode::BadRequest);
    assert_eq!(state.buffered_deltas(), 1);

    let outcome = state.finish_job();
    assert!(outcome.resync.is_none());
    assert_eq!(outcome.applied, vec![2], "o delta acked não foi descartado");
    assert_eq!(state.revision(), 2);
    assert_eq!(state.mirror().entities["e_a"].transform.0[12], 4.0);
    assert!(!state.mirror().entities.contains_key("e_z"));

    // Delta atrasado, com a base antiga (a revisão agora é 2).
    let late = common::delta_message(
        1,
        2,
        vec![DeltaOp::EntityUpdate {
            entity: moved("e_a", "wall", 9.0),
        }],
        22,
    );
    let response = channel.on_json(late, &mut state, 2).expect("delta atrasado é aceito no fio");
    assert_eq!(response.resync, Some(ResyncReason::BaseRevisionMismatch));
    assert_eq!(state.mirror().entities["e_a"].transform.0[12], 4.0);
}

/// `PROTOCOLO §3.3/§6.3`: falha no terminal não descarta em silêncio os deltas **posteriores já
/// acked**; eles ficam no buffer e o terminal pede `scene.resync` coerente.
#[test]
fn falha_no_terminal_preserva_deltas_acked_e_pede_resync() {
    use render_service::state::ApplyError;

    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    common::apply_inline(&mut state, &mut channel, &snapshot_with_material(), 20);

    state.begin_job();
    let invalid = common::delta_message(
        1,
        2,
        vec![
            DeltaOp::EntityAdd {
                entity: moved("e_dup", "floor", 0.0),
            },
            DeltaOp::EntityAdd {
                entity: moved("e_dup", "floor", 1.0),
            },
        ],
        21,
    );
    assert!(channel.on_json(invalid, &mut state, 0).expect("acked no job").buffered);
    let later = common::delta_message(
        2,
        3,
        vec![DeltaOp::EntityAdd {
            entity: moved("e_b", "floor", 0.0),
        }],
        22,
    );
    assert!(channel.on_json(later, &mut state, 1).expect("acked no job").buffered);
    assert_eq!(state.buffered_deltas(), 2);

    let outcome = state.finish_job();
    assert!(outcome.applied.is_empty());
    assert_eq!(
        outcome.resync,
        Some(ResyncReason::BaseRevisionMismatch),
        "a cena ficou atrás do que o host acked; o host precisa reenviar snapshot"
    );
    assert!(matches!(outcome.error, Some(ApplyError::InvalidScene(_))));
    assert_eq!(state.revision(), 1);
    assert!(!state.mirror().entities.contains_key("e_b"));
    assert_eq!(state.buffered_deltas(), 1, "o delta posterior é preservado, não descartado");

    // O snapshot do resync é a autoridade: substitui a cadeia antiga e limpa o buffer.
    let newer = common::inline_snapshot(7, vec![common::entity("e_z", "wall")]);
    let response = channel
        .on_json(common::snapshot_without_blobs(&newer, 30), &mut state, 2)
        .expect("snapshot do resync");
    assert_eq!(response.revision, 7);
    assert_eq!(state.buffered_deltas(), 0, "a cadeia da base antiga não sobrevive ao snapshot");
    assert!(!state.mirror().entities.contains_key("e_b"));
}

/// `M1`: `invalid_scene` no terminal do job **não** é reetiquetada como `limit` (§3.3).
#[test]
fn invalid_scene_no_terminal_nao_vira_limit() {
    use render_service::state::ApplyError;

    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    common::apply_inline(&mut state, &mut channel, &snapshot_with_material(), 20);

    state.begin_job();
    let delta = common::delta_message(
        1,
        2,
        vec![
            DeltaOp::EntityAdd {
                entity: moved("e_dup", "floor", 0.0),
            },
            DeltaOp::EntityAdd {
                entity: moved("e_dup", "floor", 1.0),
            },
        ],
        21,
    );
    let response = channel.on_json(delta, &mut state, 0).expect("bufferizado no job");
    assert!(response.buffered);

    let outcome = state.finish_job();
    assert!(outcome.applied.is_empty());
    assert_eq!(outcome.resync, None, "invalid_scene não tem motivo de resync");
    assert!(matches!(outcome.error, Some(ApplyError::InvalidScene(_))));
    assert_eq!(state.revision(), 1);
}

/// `M2`/`CONTRATO-CENA §4.1`: op ignorada gera aviso, não é silenciosa e não bloqueia o delta.
#[test]
fn op_ignorada_vira_aviso_na_resposta() {
    use render_core::validate::WarningCode;

    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    common::apply_inline(&mut state, &mut channel, &snapshot_with_material(), 20);

    let delta = common::delta_message(
        1,
        2,
        vec![DeltaOp::Ignored {
            op: "visibility.update".to_owned(),
            payload: serde_json::Map::new(),
        }],
        21,
    );
    let response = channel.on_json(delta, &mut state, 0).expect("op futura é acked com aviso");
    assert_eq!(response.ack, Some(21));
    assert_eq!(response.revision, 2);
    assert_eq!(response.warnings.len(), 1);
    assert_eq!(response.warnings[0].code, WarningCode::IgnoredDeltaOp);
    assert!(response.warnings[0].message.contains("visibility.update"));
}
