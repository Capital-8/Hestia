//! Limites antes do parse/alocação e fuzz de JSON (`PROTOCOLO §1.7`, §10 #16).

use render_protocol::limits::{
    check_control_frame, check_scene_total, check_text_frame, json_depth, json_depth_exceeds, ACK_TIMEOUT_MS, BLOB_ACK_TIMEOUT_MS, MAX_BINARY_FRAME_BYTES,
    MAX_CONTROL_FRAME_BYTES, MAX_CONTROL_IN_FLIGHT, MAX_DELTA_BYTES_DESKTOP, MAX_JSON_DEPTH, MAX_SCENE_FRAME_BYTES,
};
use render_protocol::{decode, ErrorCode, ProtocolLimits};
use serde_json::json;

fn limits() -> ProtocolLimits {
    ProtocolLimits::desktop()
}

#[test]
fn constantes_batem_com_a_tabela() {
    assert_eq!(MAX_CONTROL_FRAME_BYTES, 1_048_576);
    assert_eq!(MAX_SCENE_FRAME_BYTES, 67_108_864);
    assert_eq!(MAX_BINARY_FRAME_BYTES, 16_777_216);
    assert_eq!(MAX_JSON_DEPTH, 32);
    assert_eq!(MAX_CONTROL_IN_FLIGHT, 8);
    assert_eq!(MAX_DELTA_BYTES_DESKTOP, 33_554_432);
    assert_eq!(ACK_TIMEOUT_MS, 5_000);
    assert_eq!(BLOB_ACK_TIMEOUT_MS, 120_000);
}

#[test]
fn quadro_de_controle_e_cena_sao_limitados_antes_do_parse() {
    let limits = limits();
    assert!(check_text_frame(MAX_SCENE_FRAME_BYTES, &limits).is_ok());
    assert_eq!(check_text_frame(MAX_SCENE_FRAME_BYTES + 1, &limits).unwrap_err().code, ErrorCode::BadFrame);
    assert!(check_control_frame(MAX_CONTROL_FRAME_BYTES, &limits).is_ok());
    assert_eq!(check_control_frame(MAX_CONTROL_FRAME_BYTES + 1, &limits).unwrap_err().code, ErrorCode::BadFrame);
}

#[test]
fn controle_acima_de_1_mib_e_recusado_pelo_decode() {
    let limits = limits();
    let mut frame = " ".repeat(MAX_CONTROL_FRAME_BYTES);
    frame.push_str(r#"{"t":"ping","n":1}"#);
    assert_eq!(decode(frame.as_bytes(), &limits).unwrap_err().code, ErrorCode::BadFrame);

    let ping = r#"{"t":"ping","n":1}"#;
    let exact = format!("{}{}", " ".repeat(MAX_CONTROL_FRAME_BYTES - ping.len()), ping);
    assert_eq!(exact.len(), MAX_CONTROL_FRAME_BYTES);
    decode(exact.as_bytes(), &limits).unwrap();
}

#[test]
fn quadro_de_cena_inline_pode_passar_de_1_mib() {
    let limits = limits();
    let mut frame = r#"{"t":"scene.snapshot","seq":1,"snapshot":{"revision":1}}"#.to_owned();
    frame.push_str(&" ".repeat(MAX_CONTROL_FRAME_BYTES));
    assert!(frame.len() > MAX_CONTROL_FRAME_BYTES);
    decode(frame.as_bytes(), &limits).unwrap();
}

#[test]
fn profundidade_json_e_32() {
    let limits = limits();
    let ok = format!(r#"{{"t":"ping","n":1,"x":{}0{}}}"#, "[".repeat(30), "]".repeat(30));
    decode(ok.as_bytes(), &limits).unwrap();
    let too_deep = format!(r#"{{"t":"ping","n":1,"x":{}0{}}}"#, "[".repeat(31), "]".repeat(31));
    assert_eq!(decode(too_deep.as_bytes(), &limits).unwrap_err().code, ErrorCode::BadFrame);

    let value: serde_json::Value = serde_json::from_str(&ok).unwrap();
    assert_eq!(json_depth(&value, MAX_JSON_DEPTH), 32);
    assert!(!json_depth_exceeds(&value, 32));
    assert!(json_depth_exceeds(&value, 31));
}

#[test]
fn profundidade_nao_empilha_escalares() {
    // M5: um array grande de números tem profundidade 2 e não vira um monte de nós na pilha.
    let big = serde_json::Value::Array((0..100_000_u64).map(serde_json::Value::from).collect());
    assert_eq!(json_depth(&big, MAX_JSON_DEPTH), 2);
    assert!(!json_depth_exceeds(&big, 2));
    assert!(json_depth_exceeds(&serde_json::json!([[0]]), 2));

    let mixed = serde_json::json!({"a": [0, 1, {"b": [2, 3, {"c": 4}]}]});
    assert_eq!(json_depth(&mixed, MAX_JSON_DEPTH), 6);
    assert!(!json_depth_exceeds(&mixed, 6));
    assert!(json_depth_exceeds(&mixed, 5));
}

#[test]
fn total_de_snapshot_e_delta_usa_o_perfil() {
    let desktop = ProtocolLimits::desktop();
    let web = ProtocolLimits::web();
    assert!(check_scene_total(100, desktop.max_snapshot_bytes - 100, false, &desktop).is_ok());
    assert_eq!(
        check_scene_total(100, desktop.max_snapshot_bytes - 99, false, &desktop).unwrap_err().code,
        ErrorCode::SceneTooLarge
    );
    assert!(check_scene_total(0, web.max_delta_bytes, true, &web).is_ok());
    assert_eq!(
        check_scene_total(1, web.max_delta_bytes, true, &web).unwrap_err().code,
        ErrorCode::DeltaTooLarge
    );
    // Soma não pode estourar u64.
    assert!(check_scene_total(usize::MAX, u64::MAX, false, &desktop).is_err());
}

#[test]
fn manifesto_maior_que_o_snapshot_e_recusado_no_decode() {
    let limits = limits();
    let blob_size = limits.max_snapshot_bytes;
    let frame = json!({
        "t":"scene.snapshot","seq":1,"snapshot":{"revision":1},
        "blobs":[{"id":1,"kind":"mesh","byteLength":blob_size,"chunks":32,"hash":format!("blake3:{}", "0".repeat(64))}]
    });
    let bytes = serde_json::to_vec(&frame).unwrap();
    assert_eq!(decode(&bytes, &limits).unwrap_err().code, ErrorCode::SceneTooLarge);
}

#[test]
fn json_arbitrario_nao_derruba_o_decode() {
    let mut state = 0xD1B5_4A32_D192_ED03_u64;
    let mut next = || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        state
    };
    for _ in 0..10_000 {
        let len = (next() % 65) as usize;
        let mut bytes = vec![0_u8; len];
        for byte in &mut bytes {
            *byte = (next() & 0xFF) as u8;
        }
        let _ = decode(&bytes, &limits());
    }
}
