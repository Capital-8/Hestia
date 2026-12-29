//! Helpers compartilhados dos testes de transporte de cena (F1.4).
//!
//! Monta snapshots/deltas reais, codifica blobs no layout de `CONTRATO-CENA §3.3`, corta em chunks
//! de `PROTOCOLO §1.4` e força a mensagem a passar pelo decodificador do protocolo. Assim os
//! testes exercitam o mesmo caminho do fio, não uma forma interna inventada.

#![allow(dead_code)]

use render_core::scene::{
    BinaryAttribute, BinaryLayout, DeltaOp, MeshArrays, MeshBinary, MeshGroup, SceneDelta, SceneEntity, SceneHash, SceneMaterial, SceneMesh, SceneSnapshot,
    Topology,
};
use render_core::{blake3_tagged, mesh_hash, scene_hash};
use render_protocol::{
    decode, BlobHeader, BlobKind, BlobManifest, Envelope, Message, ProtocolLimits, SceneDeltaMsg, SceneSnapshotMsg, FLAG_LAST_CHUNK, HEADER_VERSION,
};
use render_service::state::SceneState;

pub const SEQ: u32 = 7;
pub const BLOB_ID: u64 = 1;

/// Snapshot mínimo válido (sem entidades), com `sceneHash` calculado.
pub fn empty_snapshot(revision: u64) -> SceneSnapshot {
    let camera = render_core::Camera {
        position: render_core::Vec3::new(10.0, -8.0, 5.0),
        target: render_core::Vec3::new(0.0, 0.0, 0.0),
        up: render_core::Vec3::new(0.0, 0.0, 1.0),
        ..Default::default()
    };
    let mut snapshot = SceneSnapshot {
        contract: render_core::params::SCENE_CONTRACT.to_owned(),
        project_id: "p_f14".to_owned(),
        project_name: "Canal de cena".to_owned(),
        revision,
        units: Default::default(),
        axes: Default::default(),
        scene_hash: SceneHash::sha256("0".repeat(64)),
        entities: Vec::new(),
        materials: Vec::new(),
        textures: Vec::new(),
        lights: Vec::new(),
        camera,
        terrain: Default::default(),
        visibility: Default::default(),
        overrides: Default::default(),
    };
    snapshot.scene_hash = SceneHash::sha256(scene_hash(&snapshot));
    snapshot
}

/// Snapshot com entidades sem malha (bom para deltas de transform/material).
pub fn inline_snapshot(revision: u64, entities: Vec<SceneEntity>) -> SceneSnapshot {
    let mut snapshot = empty_snapshot(revision);
    snapshot.entities = entities;
    snapshot.scene_hash = SceneHash::sha256(scene_hash(&snapshot));
    snapshot
}

pub fn entity(id: &str, kind: &str) -> SceneEntity {
    SceneEntity::new(id, kind)
}

pub fn material(id: &str) -> SceneMaterial {
    SceneMaterial {
        id: id.to_owned(),
        name: None,
        color: "#c8c4ba".to_owned(),
        gloss: 0.4,
        opacity: 1.0,
        metalness: 0.0,
        alpha_mode: Default::default(),
        double_sided: false,
        normal_scale: 1.0,
        textures: Vec::new(),
        texture_mapping: Default::default(),
        uv_source: Default::default(),
        emissive: None,
        alpha_cutoff: None,
        clearcoat: 0.0,
        clearcoat_roughness: 0.005,
        subsurface: 0.0,
        sheen: None,
        anisotropy: None,
        height_scale: None,
        ior: None,
        optics: None,
    }
}

/// Codificação binária de uma malha, com o layout alinhado a 16 bytes (`CONTRATO-CENA §3.3`).
pub struct EncodedMesh {
    pub bytes: Vec<u8>,
    pub layout: BinaryLayout,
    pub byte_length: u64,
    pub mesh_hash: String,
}

pub fn encode_mesh(arrays: &MeshArrays, groups: &[MeshGroup]) -> EncodedMesh {
    let mut bytes = Vec::new();
    let push_f32 = |values: &[f32], bytes: &mut Vec<u8>| {
        for value in values {
            bytes.extend_from_slice(&value.to_le_bytes());
        }
    };

    let positions_offset = bytes.len() as u64;
    push_f32(&arrays.positions, &mut bytes);

    pad_to_16(&mut bytes);
    let normals_offset = if arrays.normals.is_empty() {
        None
    } else {
        let offset = bytes.len() as u64;
        push_f32(&arrays.normals, &mut bytes);
        pad_to_16(&mut bytes);
        Some(offset)
    };

    let uvs_offset = if arrays.uvs.is_empty() {
        None
    } else {
        let offset = bytes.len() as u64;
        push_f32(&arrays.uvs, &mut bytes);
        pad_to_16(&mut bytes);
        Some(offset)
    };

    let wind_offset = if arrays.wind_weights.is_empty() {
        None
    } else {
        let offset = bytes.len() as u64;
        push_f32(&arrays.wind_weights, &mut bytes);
        pad_to_16(&mut bytes);
        Some(offset)
    };

    let indices_offset = if arrays.indices.is_empty() {
        None
    } else {
        let offset = bytes.len() as u64;
        for index in &arrays.indices {
            bytes.extend_from_slice(&index.to_le_bytes());
        }
        Some(offset)
    };

    let layout = BinaryLayout {
        positions: Some(BinaryAttribute {
            offset: positions_offset,
            kind: "f32x3".to_owned(),
        }),
        normals: normals_offset.map(|offset| BinaryAttribute {
            offset,
            kind: "f32x3".to_owned(),
        }),
        uvs: uvs_offset.map(|offset| BinaryAttribute {
            offset,
            kind: "f32x2".to_owned(),
        }),
        indices: indices_offset.map(|offset| BinaryAttribute {
            offset,
            kind: "u32".to_owned(),
        }),
        wind_weights: wind_offset.map(|offset| BinaryAttribute {
            offset,
            kind: "f32x4".to_owned(),
        }),
    };

    let parts = arrays.parts(groups);
    EncodedMesh {
        byte_length: bytes.len() as u64,
        bytes,
        layout,
        mesh_hash: mesh_hash(&parts),
    }
}

fn pad_to_16(bytes: &mut Vec<u8>) {
    let padding = (16 - (bytes.len() % 16)) % 16;
    bytes.extend(std::iter::repeat_n(0_u8, padding));
}

/// Um quad (4 vértices, 2 triângulos) para os testes de blob.
pub fn quad_arrays() -> (MeshArrays, Vec<MeshGroup>) {
    let arrays = MeshArrays {
        positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0, 0.0],
        normals: vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0],
        uvs: vec![0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0],
        indices: vec![0, 1, 2, 0, 2, 3],
        wind_weights: Vec::new(),
    };
    let groups = vec![MeshGroup {
        start: 0,
        count: arrays.indices.len() as u32,
        material_id: None,
    }];
    (arrays, groups)
}

/// Monta uma malha de `width × height` células (2 triângulos por célula).
///
/// `width = 1_000`, `height = 500` dá exatamente 1.000.000 de triângulos e 501.501 vértices —
/// o caso de `T-V1-047`/`BENCHMARK §7` (1 M triângulos).
pub fn grid_arrays(width: u32, height: u32) -> (MeshArrays, Vec<MeshGroup>) {
    let columns = width + 1;
    let rows = height + 1;
    let vertex_count = columns * rows;
    let mut positions = Vec::with_capacity(vertex_count as usize * 3);
    let mut normals = Vec::with_capacity(vertex_count as usize * 3);
    for y in 0..rows {
        for x in 0..columns {
            positions.extend_from_slice(&[x as f32, y as f32, 0.0]);
            normals.extend_from_slice(&[0.0, 0.0, 1.0]);
        }
    }
    let index_count = width as usize * height as usize * 6;
    let mut indices = Vec::with_capacity(index_count);
    for y in 0..height {
        for x in 0..width {
            let base = y * columns + x;
            indices.extend_from_slice(&[base, base + 1, base + columns + 1]);
            indices.extend_from_slice(&[base, base + columns + 1, base + columns]);
        }
    }
    let arrays = MeshArrays {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        wind_weights: Vec::new(),
    };
    let groups = vec![MeshGroup {
        start: 0,
        count: arrays.indices.len() as u32,
        material_id: None,
    }];
    (arrays, groups)
}

pub fn split_chunks(bytes: &[u8], chunk_size: usize) -> Vec<Vec<u8>> {
    bytes.chunks(chunk_size.max(1)).map(<[u8]>::to_vec).collect()
}

pub fn manifest(id: u64, byte_length: u64, chunks: u32, hash: &str) -> BlobManifest {
    BlobManifest {
        id: id as u32,
        kind: "mesh".to_owned(),
        byte_length,
        chunks,
        hash: hash.to_owned(),
        seq: SEQ,
    }
}

/// Quadro binário `HSR1` com o chunk indicado.
pub fn blob_frame(seq: u32, blob_id: u64, index: u32, count: u32, payload: &[u8]) -> Vec<u8> {
    let header = BlobHeader {
        version: HEADER_VERSION,
        kind: BlobKind::Scene,
        flags: if index + 1 == count { FLAG_LAST_CHUNK } else { 0 },
        seq,
        blob_id: blob_id as u32,
        chunk_index: index,
        chunk_count: count,
        payload_len: payload.len() as u32,
    };
    let mut frame = header.encode().to_vec();
    frame.extend_from_slice(payload);
    frame
}

/// Frames de todos os chunks, na ordem.
pub fn blob_frames(seq: u32, blob_id: u64, chunks: &[Vec<u8>]) -> Vec<Vec<u8>> {
    let count = chunks.len() as u32;
    chunks
        .iter()
        .enumerate()
        .map(|(index, payload)| blob_frame(seq, blob_id, index as u32, count, payload))
        .collect()
}

/// Snapshot com uma entidade de malha binária, cortado em `chunk_size`.
pub struct BlobFixture {
    pub message: Message,
    pub frames: Vec<Vec<u8>>,
    pub mesh_hash: String,
    pub blob_hash: String,
    pub blob_bytes: Vec<u8>,
    pub blob_id: u64,
    pub seq: u32,
}

pub fn blob_fixture_from_arrays(revision: u64, arrays: MeshArrays, mut groups: Vec<MeshGroup>, chunk_size: usize, seq: u32) -> BlobFixture {
    if let Some(group) = groups.first_mut() {
        group.material_id = Some("m_piso".to_owned());
    }
    let encoded = encode_mesh(&arrays, &groups);
    let chunks = split_chunks(&encoded.bytes, chunk_size);
    let blob_hash = blake3_tagged(&encoded.bytes);
    let blob_id = BLOB_ID;
    let blob_manifest = manifest(blob_id, encoded.byte_length, chunks.len() as u32, &blob_hash);
    let frames = blob_frames(seq, blob_id, &chunks);

    let mut snapshot = empty_snapshot(revision);
    snapshot.materials = vec![material("m_piso")];
    let mesh = SceneMesh {
        wind_weights: Vec::new(),
        hash: encoded.mesh_hash.clone(),
        vertex_count: (arrays.positions.len() / 3) as u32,
        index_count: arrays.indices.len() as u32,
        topology: Topology::Triangles,
        positions: Vec::new(),
        normals: Vec::new(),
        uvs: Vec::new(),
        indices: Vec::new(),
        groups,
        binary: Some(MeshBinary {
            blob_id,
            byte_length: encoded.byte_length,
            layout: encoded.layout,
        }),
        shared: false,
        aabb: None,
    };
    let mut entity = entity("e_piso", "floor");
    entity.mesh = Some(mesh);
    snapshot.entities = vec![entity];
    snapshot.scene_hash = SceneHash::sha256(scene_hash(&snapshot));

    let message = snapshot_message(&snapshot, seq, Some(vec![blob_manifest]));
    BlobFixture {
        message,
        frames,
        mesh_hash: encoded.mesh_hash,
        blob_hash,
        blob_bytes: encoded.bytes,
        blob_id,
        seq,
    }
}

pub fn quad_blob_fixture(revision: u64, chunk_size: usize) -> BlobFixture {
    let (arrays, groups) = quad_arrays();
    blob_fixture_from_arrays(revision, arrays, groups, chunk_size, SEQ)
}

/// Snapshot com `entities` entidades apontando para **o mesmo** blob/hash (`A1`).
pub fn quad_blob_fixture_repetida(revision: u64, entities: usize, chunk_size: usize, seq: u32) -> BlobFixture {
    let (arrays, groups) = quad_arrays();
    let encoded = encode_mesh(&arrays, &groups);
    let chunks = split_chunks(&encoded.bytes, chunk_size);
    let blob_hash = blake3_tagged(&encoded.bytes);
    let blob_id = BLOB_ID;
    let manifest = manifest(blob_id, encoded.byte_length, chunks.len() as u32, &blob_hash);
    let frames = blob_frames(seq, blob_id, &chunks);

    let mut snapshot = empty_snapshot(revision);
    snapshot.entities = (0..entities)
        .map(|index| {
            let mut entity = entity(&format!("e_{index}"), "floor");
            entity.mesh = Some(SceneMesh {
                wind_weights: Vec::new(),
                hash: encoded.mesh_hash.clone(),
                vertex_count: (arrays.positions.len() / 3) as u32,
                index_count: arrays.indices.len() as u32,
                topology: Topology::Triangles,
                positions: Vec::new(),
                normals: Vec::new(),
                uvs: Vec::new(),
                indices: Vec::new(),
                groups: groups.clone(),
                binary: Some(MeshBinary {
                    blob_id,
                    byte_length: encoded.byte_length,
                    layout: encoded.layout.clone(),
                }),
                shared: false,
                aabb: None,
            });
            entity
        })
        .collect();
    snapshot.scene_hash = SceneHash::sha256(scene_hash(&snapshot));

    let message = snapshot_message(&snapshot, seq, Some(vec![manifest]));
    BlobFixture {
        message,
        frames,
        mesh_hash: encoded.mesh_hash,
        blob_hash,
        blob_bytes: encoded.bytes,
        blob_id,
        seq,
    }
}

/// Entidade com malha inline (arrays + hash real) para os testes de cache e hash.
pub fn inline_mesh_entity(id: &str, arrays: MeshArrays, groups: Vec<MeshGroup>) -> SceneEntity {
    let hash = mesh_hash(&arrays.parts(&groups));
    let mut entity = entity(id, "floor");
    entity.mesh = Some(SceneMesh {
        wind_weights: Vec::new(),
        hash,
        vertex_count: (arrays.positions.len() / 3) as u32,
        index_count: arrays.indices.len() as u32,
        topology: Topology::Triangles,
        positions: arrays.positions,
        normals: arrays.normals,
        uvs: arrays.uvs,
        indices: arrays.indices,
        groups,
        binary: None,
        shared: false,
        aabb: None,
    });
    entity
}

/// Delta com uma malha binária (mesmo ack de `PROTOCOLO §1.5`).
pub struct DeltaBlobFixture {
    pub message: Message,
    pub frames: Vec<Vec<u8>>,
    pub mesh_hash: String,
    pub seq: u32,
}

pub fn delta_blob_fixture(base_revision: u64, entity_id: &str, chunk_size: usize, seq: u32) -> DeltaBlobFixture {
    let (arrays, mut groups) = quad_arrays();
    if let Some(group) = groups.first_mut() {
        group.material_id = None;
    }
    let encoded = encode_mesh(&arrays, &groups);
    let chunks = split_chunks(&encoded.bytes, chunk_size);
    let blob_hash = blake3_tagged(&encoded.bytes);
    let blob_manifest = manifest(BLOB_ID, encoded.byte_length, chunks.len() as u32, &blob_hash);
    let frames = blob_frames(seq, BLOB_ID, &chunks);

    let mesh = SceneMesh {
        wind_weights: Vec::new(),
        hash: encoded.mesh_hash.clone(),
        vertex_count: (arrays.positions.len() / 3) as u32,
        index_count: arrays.indices.len() as u32,
        topology: Topology::Triangles,
        positions: Vec::new(),
        normals: Vec::new(),
        uvs: Vec::new(),
        indices: Vec::new(),
        groups,
        binary: Some(MeshBinary {
            blob_id: BLOB_ID,
            byte_length: encoded.byte_length,
            layout: encoded.layout,
        }),
        shared: false,
        aabb: None,
    };
    let mut updated = entity(entity_id, "floor");
    updated.mesh = Some(mesh);

    let delta = SceneDelta {
        base_revision,
        revision: base_revision + 1,
        ops: vec![DeltaOp::EntityUpdate { entity: updated }],
    };
    let message = Message::SceneDelta(SceneDeltaMsg {
        envelope: Envelope {
            seq: Some(seq),
            id: None,
            re: None,
        },
        delta: Some(serde_json::to_value(delta).expect("delta serializa")),
        blobs: Some(vec![blob_manifest]),
        ..SceneDeltaMsg::default()
    });
    DeltaBlobFixture {
        message: wire(message),
        frames,
        mesh_hash: encoded.mesh_hash,
        seq,
    }
}

/// Mensagem de snapshot que passou pelo decodificador do protocolo (caminho do fio).
pub fn snapshot_message(snapshot: &SceneSnapshot, seq: u32, blobs: Option<Vec<BlobManifest>>) -> Message {
    let message = Message::SceneSnapshot(SceneSnapshotMsg {
        envelope: Envelope {
            seq: Some(seq),
            id: None,
            re: None,
        },
        snapshot: serde_json::to_value(snapshot).expect("snapshot serializa"),
        blobs,
    });
    wire(message)
}

pub fn snapshot_without_blobs(snapshot: &SceneSnapshot, seq: u32) -> Message {
    snapshot_message(snapshot, seq, None)
}

pub fn delta_message(base: u64, revision: u64, ops: Vec<DeltaOp>, seq: u32) -> Message {
    let delta = SceneDelta {
        base_revision: base,
        revision,
        ops,
    };
    let message = Message::SceneDelta(SceneDeltaMsg {
        envelope: Envelope {
            seq: Some(seq),
            id: None,
            re: None,
        },
        delta: Some(serde_json::to_value(delta).expect("delta serializa")),
        blobs: None,
        ..SceneDeltaMsg::default()
    });
    wire(message)
}

/// JSON do snapshot dentro da mensagem (para mutar campos e testar recusas).
pub fn snapshot_value(message: &Message) -> serde_json::Value {
    let Message::SceneSnapshot(snapshot) = message else {
        panic!("esperava scene.snapshot");
    };
    snapshot.snapshot.clone()
}

pub fn wire(message: Message) -> Message {
    let bytes = message.encode_canonical().expect("mensagem codifica");
    decode(&bytes, &ProtocolLimits::desktop()).expect("mensagem decodifica")
}

pub fn desktop_state() -> SceneState {
    SceneState::new(render_core::Limits::desktop())
}

/// Aplica um snapshot inline e devolve a revisão (atalho dos testes de delta).
pub fn apply_inline(state: &mut SceneState, channel: &mut render_service::SceneChannel, snapshot: &SceneSnapshot, seq: u32) -> u64 {
    let response = channel
        .on_json(snapshot_without_blobs(snapshot, seq), state, 0)
        .expect("snapshot inline aceito");
    assert!(response.resync.is_none(), "snapshot inline não deveria pedir resync");
    response.revision
}
