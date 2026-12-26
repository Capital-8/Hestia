//! Snapshot com blobs: remontagem na ordem, hash antes do ack e aplicação atômica
//! (`PROTOCOLO §1.4/§1.5`, `PROTOCOLO §10` #3/#4/#5/#16).

mod common;

use std::panic::AssertUnwindSafe;
use std::time::Instant;

use render_core::limits::Limits;
use render_core::scene::{DeltaOp, MeshGroup};
use render_protocol::{ErrorCode, Message};
use render_service::scene_channel::SceneChannel;
use render_service::state::SceneState;

/// `PROTOCOLO §10 #3/#4`: snapshot binário só aplica depois do último chunk e do BLAKE3.
#[test]
fn snapshot_com_blob_so_da_ack_depois_do_hash() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let fixture = common::quad_blob_fixture(1, 20);

    let first = channel.on_json(fixture.message.clone(), &mut state, 0).expect("manifesto válido");
    assert_eq!(first.ack, None, "ack do JSON não pode sair antes dos chunks (PROTOCOLO §1.5)");
    assert_eq!(first.awaiting_chunks, Some(fixture.frames.len()));
    assert!(first.resync.is_none());
    assert!(!state.has_snapshot(), "nada é aplicado antes da unidade lógica completa");

    for (index, frame) in fixture.frames.iter().enumerate() {
        let response = channel.on_binary(frame, &mut state).expect("chunk válido");
        if index + 1 < fixture.frames.len() {
            assert_eq!(response.ack, None);
            assert!(!state.has_snapshot());
        } else {
            assert_eq!(response.ack, Some(fixture.seq));
            assert_eq!(response.revision, 1);
            assert!(state.has_snapshot());
        }
    }

    assert!(state.mesh(&fixture.mesh_hash).is_some(), "cache por mesh.hash populado");
    let entity = state.mirror().entities.get("e_piso").expect("entidade aplicada");
    let mesh = entity.mesh.as_ref().expect("malha materializada");
    assert_eq!(mesh.positions.len(), 12);
    assert_eq!(mesh.indices.len(), 6);
    assert!(mesh.binary.is_none(), "blob já decodificado não fica pendente");
    assert_eq!(state.cached_meshes(), 1);
}

/// `PROTOCOLO §10 #5`: falha no último chunk (hash errado) não deixa cena meio aplicada.
#[test]
fn snapshot_meio_aplicado_e_impossivel() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let fixture = common::quad_blob_fixture(1, 20);

    channel.on_json(fixture.message.clone(), &mut state, 0).expect("manifesto válido");
    for frame in &fixture.frames[..fixture.frames.len() - 1] {
        let response = channel.on_binary(frame, &mut state).expect("chunk intermediário");
        assert_eq!(response.ack, None);
    }
    assert!(!state.has_snapshot());
    assert_eq!(state.revision(), 0);

    let mut last = fixture.frames.last().expect("há último chunk").clone();
    let payload_start = render_protocol::HEADER_LEN;
    last[payload_start] ^= 0xFF;
    let response = channel.on_binary(&last, &mut state).expect("hash errado é erro não fatal");
    assert_eq!(response.resync, Some(render_protocol::ResyncReason::BlobHash));
    assert_eq!(response.ack, None, "unidade não verificada não recebe ack");
    assert_eq!(response.error.as_ref().map(|error| error.code), Some(ErrorCode::BadBlob));
    assert!(!state.has_snapshot(), "o parcial foi descartado, não aplicado pela metade");
    assert_eq!(state.revision(), 0);
    assert!(!channel.is_awaiting_chunks());

    // Depois do resync, um snapshot inline novo é aceito normalmente.
    let snapshot = common::inline_snapshot(2, vec![common::entity("e_novo", "wall")]);
    let recovered = channel
        .on_json(common::snapshot_without_blobs(&snapshot, 8), &mut state, 1)
        .expect("snapshot de recuperação");
    assert_eq!(recovered.ack, Some(8));
    assert_eq!(state.revision(), 2);
}

/// `PROTOCOLO §10 #16`: cabeçalho corrompido nunca entra em panic nem aloca o absurdo.
#[test]
fn cabecalho_corrompido_nao_da_panic() {
    let fixture = common::quad_blob_fixture(1, 32);
    let good = &fixture.frames[0];

    let mut bad_frames: Vec<Vec<u8>> = vec![
        Vec::new(),
        vec![0_u8; 31],
        {
            let mut frame = good[..32].to_vec();
            frame[0..4].copy_from_slice(b"XXXX");
            frame
        },
        {
            let mut frame = good[..32].to_vec();
            frame[20] = 0; // chunkCount = 0
            frame
        },
        {
            let mut frame = good[..32].to_vec();
            frame[16] = 9; // chunkIndex 9
            frame
        },
        {
            let mut frame = good[..32].to_vec();
            frame[28] = 1; // reserved != 0
            frame
        },
        {
            let mut frame = good[..32].to_vec();
            frame[24..28].copy_from_slice(&u32::MAX.to_le_bytes()); // payloadLen absurdo
            frame
        },
    ];
    // Header válido com kind de prévia: o canal de cena recusa sem panic.
    bad_frames.push({
        let mut frame = good[..32].to_vec();
        frame[5] = 2;
        frame.extend_from_slice(b"preview");
        frame
    });

    for (case, frame) in bad_frames.iter().enumerate() {
        let mut state = common::desktop_state();
        let mut channel = SceneChannel::desktop();
        channel.on_json(fixture.message.clone(), &mut state, 0).expect("pendente");
        let outcome = std::panic::catch_unwind(AssertUnwindSafe(|| channel.on_binary(frame, &mut state)));
        let result = outcome.unwrap_or_else(|_| panic!("cabeçalho corrompido #{case} provocou panic"));
        assert!(result.is_err() || result.as_ref().is_ok_and(|response| response.resync.is_some()));
        assert!(!state.has_snapshot());
    }
}

/// `T-V1-047` (parte de snapshot): 1 M triângulos em chunks de 16 MiB dentro de 3,0 s.
///
/// Este número é **in-process** (decode + validação, sem framing WS). O caminho de fio tem teste
/// próprio em `sidecar.rs` (`..._pelo_websocket...`, também `#[ignore]`). Gate de performance:
/// rodar em `--release` (`BENCHMARK §5.5`); em debug é smoke.
#[test]
#[ignore = "gate de perf T-V1-047: cargo test --release --test snapshot_blob -- --ignored --nocapture"]
fn snapshot_de_1m_triangulos_em_ate_3s() {
    let (arrays, groups): (_, Vec<MeshGroup>) = common::grid_arrays(1_000, 500);
    assert_eq!(arrays.indices.len(), 3_000_000, "1 M triângulos");
    let fixture = common::blob_fixture_from_arrays(1, arrays, groups, 16 * 1024 * 1024, common::SEQ);
    assert_eq!(fixture.frames.len(), 2, "~24 MiB em chunks de 16 MiB");

    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let started = Instant::now();
    let first = channel.on_json(fixture.message.clone(), &mut state, 0).expect("manifesto");
    assert_eq!(first.ack, None);
    for frame in &fixture.frames {
        channel.on_binary(frame, &mut state).expect("chunk");
    }
    let elapsed = started.elapsed();

    assert!(state.has_snapshot());
    let entity = state.mirror().entities.get("e_piso").expect("entidade");
    assert_eq!(entity.mesh.as_ref().map(|mesh| mesh.index_count), Some(3_000_000));
    assert!(state.mesh(&fixture.mesh_hash).is_some());
    println!(
        "snapshot 1 M triângulos: {:.3} s ({} bytes de blob)",
        elapsed.as_secs_f64(),
        fixture.blob_bytes.len()
    );
    assert!(elapsed.as_secs_f64() <= 3.0, "T-V1-047: {:.3} s > 3,0 s", elapsed.as_secs_f64());
}

/// `T-V1-005`/`CONTRATO-CENA §3.3` (C11): o exemplo de 60 bytes tem padding em 36–47 e
/// índices em 48–59; desalinhamento é `invalid_scene`, não ajuste silencioso.
#[test]
fn blob_de_60_bytes_respeita_o_layout_de_16_e_recusa_desalinhado() {
    let arrays = render_core::scene::MeshArrays {
        positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
        normals: Vec::new(),
        uvs: Vec::new(),
        indices: vec![0, 1, 2],
        wind_weights: Vec::new(),
    };
    let groups = vec![MeshGroup {
        start: 0,
        count: 3,
        material_id: None,
    }];
    let fixture = common::blob_fixture_from_arrays(1, arrays, groups, 60, common::SEQ);
    assert_eq!(fixture.blob_bytes.len(), 60);
    assert_eq!(&fixture.blob_bytes[36..48], &[0_u8; 12], "padding 36–47");
    let mut indices = Vec::new();
    for index in [0_u32, 1, 2] {
        indices.extend_from_slice(&index.to_le_bytes());
    }
    assert_eq!(&fixture.blob_bytes[48..60], indices.as_slice(), "índices 48–59");

    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    channel.on_json(fixture.message.clone(), &mut state, 0).expect("manifesto");
    let response = channel.on_binary(&fixture.frames[0], &mut state).expect("chunk único");
    assert_eq!(response.ack, Some(fixture.seq));
    let mesh = state.mirror().entities["e_piso"].mesh.as_ref().expect("malha");
    assert_eq!(mesh.positions.len(), 9);
    assert_eq!(mesh.indices, vec![0, 1, 2]);

    // Layout com `indices.offset = 50` (não múltiplo de 16) é recusado antes de qualquer upload.
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let mut value = common::snapshot_value(&fixture.message);
    value["entities"][0]["mesh"]["binary"]["layout"]["indices"]["offset"] = serde_json::json!(50_u64);
    let snapshot: render_core::scene::SceneSnapshot = serde_json::from_value(value).expect("snapshot mutado");
    let message = common::snapshot_message(
        &snapshot,
        fixture.seq,
        Some(vec![common::manifest(fixture.blob_id, fixture.blob_bytes.len() as u64, 1, &fixture.blob_hash)]),
    );
    channel.on_json(message, &mut state, 0).expect("manifesto válido");
    let error = channel.on_binary(&fixture.frames[0], &mut state).expect_err("desalinhado é invalid_scene");
    assert_eq!(error.code, render_protocol::ErrorCode::BadRequest);
    assert!(!state.has_snapshot());
}

/// Mensagem sem blobs continua funcionando (compatibilidade com o snapshot inline do 1.2).
#[test]
fn snapshot_inline_continua_valido() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let snapshot = common::inline_snapshot(3, vec![common::entity("e_a", "wall")]);
    let message: Message = common::snapshot_without_blobs(&snapshot, 9);
    let response = channel.on_json(message, &mut state, 0).expect("inline");
    assert_eq!(response.ack, Some(9));
    assert_eq!(response.revision, 3);
    assert!(state.has_snapshot());
}

/// `PROTOCOLO §6.3`: snapshot durante job é recusado com `bad_request` e **não** descarta o delta
/// já acked; o host espera o terminal.
#[test]
fn snapshot_durante_job_e_recusado_sem_descartar_delta_acked() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let first = common::inline_snapshot(1, vec![common::entity("e_a", "wall")]);
    common::apply_inline(&mut state, &mut channel, &first, 10);

    state.begin_job();
    let delta = common::delta_message(
        1,
        2,
        vec![DeltaOp::EntityAdd {
            entity: common::entity("e_b", "floor"),
        }],
        11,
    );
    let buffered = channel.on_json(delta, &mut state, 1).expect("delta durante job");
    assert_eq!(buffered.ack, Some(11));
    assert!(buffered.buffered);
    assert_eq!(state.buffered_deltas(), 1);

    let second = common::inline_snapshot(2, vec![common::entity("e_outra", "floor")]);
    let error = channel
        .on_json(common::snapshot_without_blobs(&second, 12), &mut state, 2)
        .expect_err("snapshot durante job é bad_request");
    assert_eq!(error.code, ErrorCode::BadRequest);
    assert!(!error.fatal, "bad_request de cena não fecha a sessão");
    assert_eq!(state.revision(), 1, "estado antigo continua para a captura");
    assert_eq!(state.buffered_deltas(), 1, "delta acked continua no buffer");
    assert!(!state.mirror().entities.contains_key("e_outra"));

    let outcome = state.finish_job();
    assert!(outcome.resync.is_none());
    assert_eq!(outcome.applied, vec![2], "o delta acked é aplicado no terminal");
    assert_eq!(state.revision(), 2);
    assert!(state.mirror().entities.contains_key("e_b"));
    assert!(!state.mirror().entities.contains_key("e_outra"));
}

/// `PROTOCOLO §6.3`: snapshot **com blobs** durante job é recusado já no JSON — nenhum
/// `PendingScene`, nenhum chunk alocado/consumido — e o delta acked continua no buffer.
#[test]
fn snapshot_com_blob_durante_job_e_recusado_antes_dos_chunks() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    let base = common::inline_snapshot(1, vec![common::entity("e_a", "wall")]);
    common::apply_inline(&mut state, &mut channel, &base, 10);

    state.begin_job();
    let delta = common::delta_message(
        1,
        2,
        vec![DeltaOp::EntityAdd {
            entity: common::entity("e_b", "floor"),
        }],
        11,
    );
    let buffered = channel.on_json(delta, &mut state, 1).expect("delta durante job");
    assert!(buffered.buffered);
    assert_eq!(state.buffered_deltas(), 1);

    let fixture = common::quad_blob_fixture(2, 20);
    let error = channel
        .on_json(fixture.message.clone(), &mut state, 2)
        .expect_err("snapshot com blobs durante job é recusado no manifesto");
    assert_eq!(error.code, ErrorCode::BadRequest);
    assert!(!error.fatal);
    assert!(!channel.is_awaiting_chunks(), "nada foi alocado para os chunks");
    assert_eq!(channel.pending_seq(), None);

    // Sem `PendingScene`, o primeiro chunk é órfão: não remonta, não aplica e não reserva.
    let orphan = channel.on_binary(&fixture.frames[0], &mut state).expect_err("chunk órfão");
    assert_eq!(orphan.code, ErrorCode::BadRequest);
    assert_eq!(state.revision(), 1);
    assert_eq!(state.buffered_deltas(), 1, "delta acked não é descartado pela recusa");
    assert!(!state.mirror().entities.contains_key("e_piso"));
    assert_eq!(state.cached_meshes(), 0);

    let outcome = state.finish_job();
    assert!(outcome.resync.is_none());
    assert_eq!(outcome.applied, vec![2], "o delta acked aplica no terminal");
    assert!(state.mirror().entities.contains_key("e_b"));
}

/// `A1`: o mesmo blob em N entidades é deduplicado por `mesh.hash`; só a primeira materializa.
#[test]
fn blob_repetido_por_entidade_e_deduplicado_por_hash() {
    let fixture = common::quad_blob_fixture_repetida(1, 50, 20, 7);
    let mut limits = Limits::desktop();
    // 50 cópias teriam ~7,6 KiB; uma cópia (dedup) tem 152 B.
    limits.max_snapshot_bytes = 1_000;
    let mut state = SceneState::new(limits);
    let mut channel = SceneChannel::desktop();

    let first = channel.on_json(fixture.message.clone(), &mut state, 0).expect("manifesto");
    assert_eq!(first.ack, None);
    let mut last = None;
    for frame in &fixture.frames {
        last = Some(channel.on_binary(frame, &mut state).expect("chunk"));
    }
    let response = last.expect("último chunk");
    assert_eq!(response.ack, Some(fixture.seq));
    assert!(state.has_snapshot());

    assert_eq!(state.cached_meshes(), 1, "um único hash no cache");
    assert!(state.cache_bytes() <= 1_000, "sem N cópias: {}", state.cache_bytes());
    let shared = state
        .mirror()
        .entities
        .values()
        .filter(|entity| entity.mesh.as_ref().is_some_and(|mesh| mesh.shared))
        .count();
    assert_eq!(shared, 49, "só a primeira entidade materializa os arrays");
    let first = state.mirror().entities["e_0"].mesh.as_ref().expect("malha");
    assert!(!first.shared);
    assert_eq!(first.positions.len(), 12);
}

/// `A1`: teto do snapshot **expandido** é aplicado antes de materializar/validar a cena.
#[test]
fn snapshot_expandido_acima_do_teto_e_scene_too_large_antes_de_materializar() {
    let mut fixture = common::quad_blob_fixture(1, 20);
    let mut value = common::snapshot_value(&fixture.message);
    // Declara uma malha enorme sem entregar arrays: o teto expandido precisa recusar antes do
    // decode, não depois de alocar gigabytes.
    value["entities"][0]["mesh"]["vertexCount"] = serde_json::json!(16_000_000_u64);
    value["entities"][0]["mesh"]["indexCount"] = serde_json::json!(50_000_000_u64);
    let snapshot: render_core::scene::SceneSnapshot = serde_json::from_value(value).expect("snapshot mutado");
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

    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    channel.on_json(fixture.message, &mut state, 0).expect("manifesto");
    let mut error = None;
    for frame in &fixture.frames {
        match channel.on_binary(frame, &mut state) {
            Ok(_) => {}
            Err(failure) => {
                error = Some(failure);
                break;
            }
        }
    }
    let error = error.expect("snapshot expandido acima do limite");
    assert_eq!(error.code, ErrorCode::SceneTooLarge, "§3.1: snapshot acima do limite é fatal");
    assert!(error.fatal);
    assert!(!state.has_snapshot());
    assert_eq!(state.cached_meshes(), 0);
}

/// `A2`: remover a última entidade que usa um hash libera o buffer (`CONTRATO-CENA §3.3/§4.3`).
#[test]
fn remover_ultima_entidade_libera_hash_e_bytes_do_cache() {
    let (arrays, groups) = common::quad_arrays();
    let entity = common::inline_mesh_entity("e_mesh", arrays, groups);
    let snapshot = common::inline_snapshot(1, vec![entity]);
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    common::apply_inline(&mut state, &mut channel, &snapshot, 10);
    assert_eq!(state.cached_meshes(), 1);
    assert!(state.cache_bytes() > 0);

    let delta = common::delta_message(1, 2, vec![DeltaOp::EntityRemove { id: "e_mesh".to_owned() }], 11);
    let response = channel.on_json(delta, &mut state, 1).expect("remove");
    assert_eq!(response.ack, Some(11));
    assert_eq!(state.revision(), 2);
    assert_eq!(state.cached_meshes(), 0, "hash sem referência sai do cache");
    assert_eq!(state.cache_bytes(), 0);
}

/// `A2`: sob pressão do teto, o LRU nunca descarta hash em uso — a cena continua coerente mesmo
/// quando o total passa do `cache_capacity` (`CONTRATO-CENA §3.3/§4.3`).
#[test]
fn eviccao_sob_pressao_nao_descarta_hash_em_uso() {
    let (arrays, groups) = common::quad_arrays();
    let mut limits = Limits::desktop();
    // ~152 B por quad: o teto cabe uma malha, não duas.
    limits.max_snapshot_bytes = 200;
    let mut state = SceneState::new(limits);
    let mut channel = SceneChannel::desktop();

    let primeira = common::inline_mesh_entity("e_a", arrays.clone(), groups.clone());
    let hash_a = primeira.mesh.as_ref().expect("malha A").hash.clone();
    common::apply_inline(&mut state, &mut channel, &common::inline_snapshot(1, vec![primeira]), 10);
    assert_eq!(state.cached_meshes(), 1);

    let mut outras = arrays;
    outras.positions[0] = 9.0; // geometria diferente => hash diferente
    let segunda = common::inline_mesh_entity("e_b", outras, groups);
    let hash_b = segunda.mesh.as_ref().expect("malha B").hash.clone();
    assert_ne!(hash_a, hash_b);
    let delta = common::delta_message(1, 2, vec![DeltaOp::EntityAdd { entity: segunda }], 11);
    let response = channel.on_json(delta, &mut state, 1).expect("delta");
    assert_eq!(response.ack, Some(11));

    assert_eq!(state.cached_meshes(), 2, "hash em uso não pode ser evictado");
    assert!(state.cache_bytes() > 200, "as duas malhas passam do teto, mas estão em uso");
    assert!(state.mesh(&hash_a).is_some());
    assert!(state.mesh(&hash_b).is_some());
    for id in ["e_a", "e_b"] {
        assert!(state.mirror().entities.contains_key(id));
    }
}

/// `M3`: hash inline errado é recusado antes de envenenar o cache (`CONTRATO-CENA §5.1`).
#[test]
fn hash_inline_errado_e_recusado_sem_aplicar() {
    let (arrays, groups) = common::quad_arrays();
    let mut entity = common::inline_mesh_entity("e_mesh", arrays, groups);
    entity.mesh.as_mut().expect("malha").hash = format!("blake3:{}", "0".repeat(64));
    let snapshot = common::inline_snapshot(1, vec![entity]);
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();

    let error = channel
        .on_json(common::snapshot_without_blobs(&snapshot, 10), &mut state, 0)
        .expect_err("hash declarado difere do conteúdo");
    assert_eq!(error.code, ErrorCode::BadRequest);
    assert!(!state.has_snapshot());
    assert_eq!(state.cached_meshes(), 0);
}

/// Estado usado pelo teste de performance precisa ser o desktop (limites de `hello.render.limits`).
#[test]
fn limites_do_estado_sao_os_do_backend() {
    let state: SceneState = common::desktop_state();
    assert_eq!(state.limits().backend, render_core::limits::Backend::Desktop);
    assert!(render_service::state::web_state().limits().max_entities < state.limits().max_entities);
}

/// Entrega o fixture (manifesto + chunks) ao canal e devolve a revisão aplicada.
fn aplicar_fixture(state: &mut SceneState, channel: &mut SceneChannel, fixture: &common::BlobFixture) -> u64 {
    channel.on_json(fixture.message.clone(), state, 0).expect("manifesto");
    let mut last = None;
    for frame in &fixture.frames {
        last = Some(channel.on_binary(frame, state).expect("chunk"));
    }
    last.expect("último chunk").revision
}

/// Regressão do "desenho some ao mexer nas Configurações": o host reenvia o snapshot inteiro (revisão
/// nova, mesmas malhas) e o hash já está no cache da sessão. A malha vira `shared` no espelho, mas a
/// visão de render (`render_snapshot`) precisa continuar com a geometria completa: o quad tem 4
/// vértices (12 floats de posição) e 2 triângulos (6 índices).
#[test]
fn snapshot_reenviado_com_hash_em_cache_continua_com_geometria_para_o_render() {
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    assert_eq!(aplicar_fixture(&mut state, &mut channel, &common::quad_blob_fixture(1, 20)), 1);
    assert_eq!(aplicar_fixture(&mut state, &mut channel, &common::quad_blob_fixture(2, 20)), 2);

    let espelho = state.mirror().entities["e_piso"].mesh.as_ref().expect("malha no espelho");
    assert!(espelho.shared && espelho.positions.is_empty(), "o espelho continua deduplicado (só o hash)");

    let render = state.render_snapshot().expect("cena aplicada");
    assert_eq!(render.revision, 2);
    let mesh = render.entities[0].mesh.as_ref().expect("malha na visão de render");
    assert_eq!(mesh.positions.len(), 12);
    assert_eq!(mesh.indices.len(), 6);
    assert!(!mesh.shared);
}

/// Mesma regressão para malhas repetidas dentro de um snapshot: as 49 entidades `shared` voltam com
/// os 12 floats de posição e os 6 índices do blob único.
#[test]
fn malhas_repetidas_do_snapshot_chegam_inteiras_ao_render() {
    let fixture = common::quad_blob_fixture_repetida(1, 50, 20, 7);
    let mut state = common::desktop_state();
    let mut channel = SceneChannel::desktop();
    assert_eq!(aplicar_fixture(&mut state, &mut channel, &fixture), 1);

    let render = state.render_snapshot().expect("cena aplicada");
    assert_eq!(render.entities.len(), 50);
    for entity in &render.entities {
        let mesh = entity.mesh.as_ref().expect("malha");
        assert_eq!((mesh.positions.len(), mesh.indices.len()), (12, 6), "entidade {}", entity.id);
    }
}
