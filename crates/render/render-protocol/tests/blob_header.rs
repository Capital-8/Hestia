//! Cabeçalho binário de 32 B: validação antes de alocar e fuzz sem panic (`PROTOCOLO §1.4`, §10 #16).

use render_protocol::blob::{
    blake3_hex, BlobHeader, BlobKind, BlobManifest, BlobReassembler, FLAGS_RESERVED_MASK, FLAG_LAST_CHUNK, HEADER_LEN, HEADER_MAGIC, HEADER_VERSION,
    KIND_PREVIEW, KIND_SCENE, MAX_CHUNKS,
};
use render_protocol::{decode, ErrorCode, ProtocolLimits};

fn limits() -> ProtocolLimits {
    ProtocolLimits::desktop()
}

fn header_bytes(header: &BlobHeader, payload: &[u8]) -> Vec<u8> {
    let mut frame = header.encode().to_vec();
    frame.extend_from_slice(payload);
    frame
}

fn base_header(payload_len: u32) -> BlobHeader {
    BlobHeader {
        version: HEADER_VERSION,
        kind: BlobKind::Scene,
        flags: FLAG_LAST_CHUNK,
        seq: 7,
        blob_id: 1,
        chunk_index: 0,
        chunk_count: 1,
        payload_len,
    }
}

fn manifest(data: &[u8], chunks: u32) -> BlobManifest {
    BlobManifest {
        id: 1,
        kind: "mesh".to_owned(),
        byte_length: data.len() as u64,
        chunks,
        hash: format!("blake3:{}", blake3_hex(data)),
        seq: 7,
    }
}

#[test]
fn layout_de_32_bytes_bate_com_a_tabela() {
    let header = base_header(4);
    let bytes = header.encode();
    assert_eq!(bytes.len(), HEADER_LEN);
    assert_eq!(&bytes[0..4], &HEADER_MAGIC);
    assert_eq!(bytes[4], HEADER_VERSION);
    assert_eq!(bytes[5], KIND_SCENE);
    assert_eq!(u16::from_le_bytes([bytes[6], bytes[7]]), FLAG_LAST_CHUNK);
    assert_eq!(u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]), 7);
    assert_eq!(u32::from_le_bytes([bytes[12], bytes[13], bytes[14], bytes[15]]), 1);
    assert_eq!(u32::from_le_bytes([bytes[24], bytes[25], bytes[26], bytes[27]]), 4);
    assert_eq!(u32::from_le_bytes([bytes[28], bytes[29], bytes[30], bytes[31]]), 0);
}

#[test]
fn cabecalho_invalido_e_recusado_sem_slice_do_payload() {
    let valid = header_bytes(&base_header(4), b"mesh");

    assert_eq!(BlobHeader::decode(&valid[..31], &limits(), None).unwrap_err().code, ErrorCode::BadFrame);

    let mut bad_magic = valid.clone();
    bad_magic[0] = b'X';
    assert_eq!(BlobHeader::decode(&bad_magic, &limits(), None).unwrap_err().code, ErrorCode::BadFrame);

    let mut bad_version = valid.clone();
    bad_version[4] = 2;
    assert_eq!(
        BlobHeader::decode(&bad_version, &limits(), None).unwrap_err().code,
        ErrorCode::UnsupportedVersion
    );

    let mut bad_kind = valid.clone();
    bad_kind[5] = 9;
    assert_eq!(BlobHeader::decode(&bad_kind, &limits(), None).unwrap_err().code, ErrorCode::BadFrame);

    let mut bad_flags = valid.clone();
    let flags = FLAGS_RESERVED_MASK;
    bad_flags[6..8].copy_from_slice(&flags.to_le_bytes());
    assert_eq!(BlobHeader::decode(&bad_flags, &limits(), None).unwrap_err().code, ErrorCode::BadFrame);

    let mut bad_reserved = valid.clone();
    bad_reserved[28] = 1;
    assert_eq!(BlobHeader::decode(&bad_reserved, &limits(), None).unwrap_err().code, ErrorCode::BadFrame);

    let mut zero_chunks = valid.clone();
    zero_chunks[20..24].copy_from_slice(&0_u32.to_le_bytes());
    assert_eq!(BlobHeader::decode(&zero_chunks, &limits(), None).unwrap_err().code, ErrorCode::BadFrame);

    let mut too_many = valid.clone();
    too_many[20..24].copy_from_slice(&(MAX_CHUNKS + 1).to_le_bytes());
    assert_eq!(BlobHeader::decode(&too_many, &limits(), None).unwrap_err().code, ErrorCode::BadFrame);

    let mut index_equal = valid.clone();
    index_equal[16..20].copy_from_slice(&1_u32.to_le_bytes());
    index_equal[20..24].copy_from_slice(&1_u32.to_le_bytes());
    assert_eq!(BlobHeader::decode(&index_equal, &limits(), None).unwrap_err().code, ErrorCode::BadFrame);

    let mut huge_payload = valid.clone();
    huge_payload[24..28].copy_from_slice(&16_777_217_u32.to_le_bytes());
    assert_eq!(BlobHeader::decode(&huge_payload, &limits(), None).unwrap_err().code, ErrorCode::BadFrame);

    let mut wrong_len = valid.clone();
    wrong_len[24..28].copy_from_slice(&5_u32.to_le_bytes());
    assert_eq!(BlobHeader::decode(&wrong_len, &limits(), None).unwrap_err().code, ErrorCode::BadFrame);

    let mut wrong_last = valid;
    wrong_last[6..8].copy_from_slice(&0_u16.to_le_bytes());
    assert_eq!(BlobHeader::decode(&wrong_last, &limits(), None).unwrap_err().code, ErrorCode::BadFrame);
}

#[test]
fn cabecalho_tem_que_casar_com_o_manifesto_pendente() {
    let data = b"mesh";
    let expected = manifest(data, 1);
    let frame = header_bytes(&base_header(4), data);
    BlobHeader::decode(&frame, &limits(), Some(&expected)).unwrap();

    let mut wrong_seq = expected.clone();
    wrong_seq.seq = 8;
    assert_eq!(BlobHeader::decode(&frame, &limits(), Some(&wrong_seq)).unwrap_err().code, ErrorCode::BadRequest);

    let mut wrong_id = expected.clone();
    wrong_id.id = 2;
    assert_eq!(BlobHeader::decode(&frame, &limits(), Some(&wrong_id)).unwrap_err().code, ErrorCode::BadRequest);

    let mut wrong_count = expected;
    wrong_count.chunks = 2;
    assert_eq!(
        BlobHeader::decode(&frame, &limits(), Some(&wrong_count)).unwrap_err().code,
        ErrorCode::BadRequest
    );
}

#[test]
fn previa_usa_o_mesmo_layout_mas_nao_entra_no_reassembler_de_cena() {
    let header = BlobHeader {
        kind: BlobKind::Preview,
        blob_id: 9,
        flags: FLAG_LAST_CHUNK,
        ..base_header(2)
    };
    let frame = header_bytes(&header, b"ok");
    let (decoded, payload) = BlobHeader::decode(&frame, &limits(), None).unwrap();
    assert_eq!(decoded.kind, BlobKind::Preview);
    assert_eq!(decoded.blob_id, 9);
    assert_eq!(payload, b"ok");
    assert_eq!(KIND_PREVIEW, 2);

    let mut reassembler = BlobReassembler::new(manifest(b"ok", 1), &limits()).unwrap();
    assert_eq!(reassembler.push(&decoded, payload).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn remontagem_em_ordem_confere_hash_e_recusa_fora_de_ordem() {
    let data = b"mesh-bytes";
    let m = manifest(data, 3);
    let mut reassembler = BlobReassembler::new(m.clone(), &limits()).unwrap();
    // M2: o manifesto não reserva o `byteLength` antecipadamente; a reserva é por chunk.
    assert_eq!(reassembler.buffer_capacity(), 0);

    let chunk = |index: u32, flags: u16, len: u32| BlobHeader {
        version: HEADER_VERSION,
        kind: BlobKind::Scene,
        flags,
        seq: 7,
        blob_id: 1,
        chunk_index: index,
        chunk_count: 3,
        payload_len: len,
    };

    let second = chunk(1, 0, 3);
    let frame = header_bytes(&second, &data[4..7]);
    let (header, payload) = BlobHeader::decode(&frame, &limits(), Some(&m)).unwrap();
    assert_eq!(reassembler.push(&header, payload).unwrap_err().code, ErrorCode::BadRequest);

    for (index, slice, flags) in [(0_u32, &data[..4], 0_u16), (1, &data[4..7], 0), (2, &data[7..], FLAG_LAST_CHUNK)] {
        let header = chunk(index, flags, slice.len() as u32);
        let frame = header_bytes(&header, slice);
        let (header, payload) = BlobHeader::decode(&frame, &limits(), Some(&m)).unwrap();
        let complete = reassembler.push(&header, payload).unwrap();
        assert_eq!(complete, index == 2);
    }
    assert_eq!(reassembler.bytes(), data);
    assert_eq!(reassembler.buffer_capacity(), data.len());
    assert!(reassembler.is_complete());
    assert_eq!(reassembler.push(&chunk(2, FLAG_LAST_CHUNK, 2), &[]).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn chunking_legal_de_48_chunks_nao_e_recusado() {
    // M1: 192 MiB web em chunks de 4 MiB = 48 chunks; o teto de 32 recusava isso.
    let web = ProtocolLimits::web();
    let forty_eight_mib = 4 * 1_048_576_u64;
    let m = BlobManifest {
        id: 1,
        kind: "mesh".to_owned(),
        byte_length: 48 * forty_eight_mib,
        chunks: 48,
        hash: format!("blake3:{}", "0".repeat(64)),
        seq: 7,
    };
    assert_eq!(m.byte_length, web.max_blob_bytes);
    m.validate(&web).unwrap();

    let header = BlobHeader {
        chunk_count: 48,
        chunk_index: 0,
        payload_len: 4,
        flags: 0,
        ..base_header(4)
    };
    let frame = header_bytes(&header, b"mesh");
    let (decoded, payload) = BlobHeader::decode(&frame, &web, Some(&m)).unwrap();
    assert_eq!(decoded.chunk_count, 48);
    assert_eq!(payload, b"mesh");
    const { assert!(MAX_CHUNKS >= 48) };
}

#[test]
fn reserva_e_incremental_e_nunca_maior_que_o_blob() {
    // M2: manifesto de 512 MiB não pode reservar 512 MiB antes do primeiro chunk.
    let m = BlobManifest {
        id: 1,
        kind: "mesh".to_owned(),
        byte_length: 512 * 1_048_576,
        chunks: 128,
        hash: format!("blake3:{}", "0".repeat(64)),
        seq: 7,
    };
    let mut reassembler = BlobReassembler::new(m, &limits()).unwrap();
    assert_eq!(reassembler.buffer_capacity(), 0);

    let header = BlobHeader {
        chunk_count: 128,
        chunk_index: 0,
        payload_len: 1024,
        ..base_header(1024)
    };
    reassembler.push(&header, &[0_u8; 1024]).unwrap();
    assert_eq!(reassembler.buffer_capacity(), 1024);
    assert!(reassembler.buffer_capacity() < 512 * 1_048_576);
}

#[test]
fn hash_divergente_e_bad_blob_nao_fatal() {
    let data = b"mesh";
    let mut m = manifest(data, 1);
    m.hash = format!("blake3:{}", "0".repeat(64));
    let mut reassembler = BlobReassembler::new(m, &limits()).unwrap();
    let header = base_header(4);
    let error = reassembler.push(&header, data).unwrap_err();
    assert_eq!(error.code, ErrorCode::BadBlob);
    assert!(!error.fatal);
}

#[test]
fn total_acima_de_byte_length_e_bad_blob() {
    let mut m = manifest(b"12345", 2);
    m.byte_length = 5;
    let mut reassembler = BlobReassembler::new(m, &limits()).unwrap();
    let first = BlobHeader {
        chunk_index: 0,
        chunk_count: 2,
        payload_len: 4,
        ..base_header(4)
    };
    reassembler.push(&first, b"1234").unwrap();
    let second = BlobHeader {
        chunk_index: 1,
        chunk_count: 2,
        payload_len: 4,
        flags: FLAG_LAST_CHUNK,
        ..base_header(4)
    };
    assert_eq!(reassembler.push(&second, b"5678").unwrap_err().code, ErrorCode::BadBlob);
}

#[test]
fn manifesto_acima_do_limite_falha_antes_de_reservar() {
    let mut m = manifest(b"mesh", 1);
    m.byte_length = 999_999_999_999;
    assert_eq!(BlobReassembler::new(m, &limits()).unwrap_err().code, ErrorCode::SceneTooLarge);

    let mut web = ProtocolLimits::web();
    web.max_blob_bytes = 2;
    let m = manifest(b"mesh", 1);
    assert_eq!(BlobReassembler::new(m, &web).unwrap_err().code, ErrorCode::SceneTooLarge);

    let m = BlobManifest {
        kind: "texture".to_owned(),
        ..manifest(b"mesh", 1)
    };
    assert_eq!(BlobReassembler::new(m, &limits()).unwrap_err().code, ErrorCode::BadRequest);

    let m = BlobManifest {
        hash: "blake3:NOT-HEX".to_owned(),
        ..manifest(b"mesh", 1)
    };
    assert_eq!(BlobReassembler::new(m, &limits()).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn fuzz_do_cabecalho_nao_entra_em_panic() {
    let mut state = 0x9E37_79B9_7F4A_7C15_u64;
    let mut next = || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        state
    };
    let pending = manifest(b"mesh", 1);
    for iteration in 0..20_000 {
        let len = (next() % 81) as usize;
        let mut bytes = vec![0_u8; len];
        for byte in &mut bytes {
            *byte = (next() & 0xFF) as u8;
        }
        if iteration % 3 == 0 && len >= HEADER_LEN {
            bytes[0..4].copy_from_slice(&HEADER_MAGIC);
            bytes[4] = HEADER_VERSION;
            bytes[5] = KIND_SCENE;
        }
        let result = BlobHeader::decode(&bytes, &limits(), Some(&pending));
        if let Ok((header, payload)) = result {
            assert!(header.payload_len as usize <= 16_777_216);
            assert!(header.chunk_index < header.chunk_count);
            assert_eq!(payload.len(), header.payload_len as usize);
        }
        // O mesmo quadro binário não pode derrubar o decoder JSON.
        let _ = decode(&bytes, &limits());
    }
}
