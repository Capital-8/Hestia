//! Decodificação das fixtures, forma canônica, erros e recusa de pixels.
//!
//! Cobre T-V1-006 (request/done), T-V1-009 (settings/layers) e T-V1-010 (sem pixels).

use render_protocol::{
    decode, decode_str, BlobManifest, Envelope, ErrorCode, JobErrorCode, JobKind, Message, MessageKind, OutputSpec, Phase, ProtocolLimits, RenderSettings,
    StillFormat,
};
use serde_json::{json, Value};

const STILL_REQUEST: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../docs/render/fixtures/still.request.json"));
const STILL_DONE: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../docs/render/fixtures/still.done.json"));
const SETTINGS_DEFAULT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../docs/render/fixtures/settings.default.json"));
const CASE_EXAMPLE: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../docs/render/fixtures/case.example.json"));

fn limits() -> ProtocolLimits {
    ProtocolLimits::desktop()
}

fn decode_ok(text: &str) -> Message {
    decode_str(text, &limits()).expect("frame should decode")
}

fn request_value() -> Value {
    let mut value: Value = serde_json::from_str(STILL_REQUEST).unwrap();
    // A fixture normativa em `docs/` ainda carrega o hash zero (R4, dono docs/F0.22). O protocolo
    // confere o hash contra o canônico (R3), então os testes que não são sobre hash partem de um
    // pedido sem o campo (= "não pinado"), como um host real que ainda não pinou o settings.
    value.as_object_mut().unwrap().remove("settingsHash");
    value
}

/// Pedido da fixture sem `settingsHash`, serializado para os testes que decodificam texto.
fn request_text() -> String {
    serde_json::to_string(&request_value()).unwrap()
}

fn decode_value(value: &Value) -> Result<Message, render_protocol::ProtocolError> {
    decode(&serde_json::to_vec(value).unwrap(), &limits())
}

fn decode_value_with(value: &Value, limits: &ProtocolLimits) -> Result<Message, render_protocol::ProtocolError> {
    decode(&serde_json::to_vec(value).unwrap(), limits)
}

#[test]
fn still_request_decodifica_e_re_serializa_canonicamente() {
    let message = decode_ok(&request_text());
    let Message::StillRequest(request) = &message else {
        panic!("expected render.still.request");
    };
    assert_eq!(request.job_id, "job_01J9Z4K3");
    assert_eq!(request.scene_revision, 42);
    assert_eq!(request.camera_rev, Some(11));
    assert_eq!(request.settings_rev, Some(7));
    assert_eq!(request.output.width, 3840);
    assert_eq!(request.output.height, 2160);
    assert_eq!(request.output.samples, 64);
    assert_eq!(request.output.formats, vec![StillFormat::Png, StillFormat::Exr]);
    assert!(request.output.layers.is_empty());
    assert!(!request.output.object_id_map);
    assert!(request.deterministic);
    assert_eq!(request.seed, 42);
    assert_eq!(request.deadline_ms, 300_000);
    assert_eq!(request.settings.atmosphere.time_of_day, 15.0);

    let encoded = message.encode_canonical().unwrap();
    let encoded_text = std::str::from_utf8(&encoded).unwrap();
    assert!(!encoded_text.contains("$schema"));
    let value: Value = serde_json::from_slice(&encoded).unwrap();
    assert!(value.get("output").is_some());
    assert!(value.get("outputs").is_none());
    assert_eq!(value["t"], "render.still.request");

    let roundtrip = decode(&encoded, &limits()).unwrap();
    assert_eq!(roundtrip, message);
    assert_eq!(roundtrip.encode_canonical().unwrap(), encoded);
}

#[test]
fn still_done_decodifica_e_re_serializa_canonicamente() {
    let message = decode_ok(STILL_DONE);
    let Message::JobDone(done) = &message else {
        panic!("expected render.job.done");
    };
    assert_eq!(done.kind, JobKind::Still);
    assert_eq!(done.outputs.len(), 2);
    assert_eq!(done.outputs[0].bytes, 4_821_937);
    assert_eq!(done.frame_index, 0);
    assert_eq!(done.exposure_ev, Some(0.0));

    let encoded = message.encode_canonical().unwrap();
    let value: Value = serde_json::from_slice(&encoded).unwrap();
    assert!(value.get("outputs").is_some());
    assert!(value.get("output").is_none());
    assert!(!std::str::from_utf8(&encoded).unwrap().contains("$schema"));

    assert_eq!(decode(&encoded, &limits()).unwrap(), message);
}

#[test]
fn settings_default_e_canonico_e_valida() {
    let settings: RenderSettings = serde_json::from_str(SETTINGS_DEFAULT).unwrap();
    settings.validate().unwrap();
    let encoded = serde_json::to_vec(&settings).unwrap();
    let again: RenderSettings = serde_json::from_slice(&encoded).unwrap();
    assert_eq!(again, settings);
    assert_eq!(serde_json::to_vec(&again).unwrap(), encoded);
    assert!(!std::str::from_utf8(&encoded).unwrap().contains("$schema"));
}

#[test]
fn case_example_e_json_valido_e_nao_e_mensagem_do_envelope() {
    // `case.json` é metadado de benchmark (SCHEMAS §5), não mensagem do envelope 1.2.
    let value: Value = serde_json::from_str(CASE_EXAMPLE).unwrap();
    assert!(value.get("t").is_none());
    let err = decode(CASE_EXAMPLE.as_bytes(), &limits()).unwrap_err();
    assert_eq!(err.code, ErrorCode::BadFrame);
}

#[test]
fn tipos_conhecidos_fazem_roundtrip() {
    let messages = [
        json!({"t":"ack","ack":12}),
        json!({"t":"ping","n":3}),
        json!({"t":"pong","n":3}),
        json!({"t":"bye","reason":"done"}),
        json!({"t":"camera.update","seq":10,"camera":{"projection":"perspective","position":{"x":1,"y":2,"z":3},"target":{"x":0,"y":0,"z":0},"up":{"x":0,"y":0,"z":1},"fovY":1.0,"orthoHeight":0,"near":0.1,"far":1000},"cameraRev":11,"origin":"hestia"}),
        json!({"t":"scene.resync","seq":9,"id":"rs_1","reason":"base_revision_mismatch"}),
        json!({"t":"scene.snapshot","seq":7,"snapshot":{"revision":42,"entities":[]}}),
        json!({"t":"scene.delta","seq":8,"delta":{"baseRevision":42,"revision":43,"ops":[{"op":"entity.update"}]}}),
        json!({"t":"render.cancel","seq":15,"id":"cancel_1","jobId":"job_01J9Z4K3"}),
        json!({"t":"render.job.accepted","seq":13,"id":"job_01J9Z4K3","jobId":"job_01J9Z4K3","kind":"still","sceneRevision":42,"estimatedMs":18000}),
        json!({"t":"render.job.progress","jobId":"job_01J9Z4K3","phase":"rendering","unit":"samples","done":12,"total":64,"fraction":0.42,"etaMs":9000,"samplesDone":12}),
        json!({"t":"render.job.error","seq":16,"id":"job_01J9Z4K3","jobId":"job_01J9Z4K3","phase":"rendering","code":"out_of_memory","message":"VRAM insufficient","retryable":true,"detail":{"requiredMb":2048}}),
        json!({"t":"error","error":{"code":"bad_request","message":"no","fatal":false}}),
    ];
    for value in messages {
        let bytes = serde_json::to_vec(&value).unwrap();
        let message = decode(&bytes, &limits()).expect("message should decode");
        let encoded = message.encode_canonical().unwrap();
        let again = decode(&encoded, &limits()).expect("canonical bytes should decode");
        assert_eq!(again, message, "roundtrip failed for {}", message.kind());
        assert_eq!(again.encode_canonical().unwrap(), encoded);
    }
}

#[test]
fn settings_set_e_camera_update_1_2() {
    let request = request_value();
    let mut settings_set = json!({
        "t":"render.settings.set","seq":11,"settingsRev":7,"settings": request["settings"].clone()
    });
    settings_set["settings"]["quality"]["maxFps"] = json!(60);
    let message = decode_value(&settings_set).unwrap();
    assert_eq!(message.kind(), MessageKind::RenderSettingsSet);
    let encoded = message.encode_canonical().unwrap();
    assert_eq!(decode(&encoded, &limits()).unwrap(), message);
}

#[test]
fn frame_invalido_nunca_entra_em_panic_e_vira_erro() {
    let cases: &[(&str, ErrorCode)] = &[
        ("{", ErrorCode::BadFrame),
        ("[]", ErrorCode::BadFrame),
        (r#"{"seq":1}"#, ErrorCode::BadFrame),
        (r#"{"t":"future.message","seq":1}"#, ErrorCode::UnknownType),
        (r#"{"t":"ping"}"#, ErrorCode::BadRequest),
        (r#"{"t":"ack","ack":0}"#, ErrorCode::BadRequest),
    ];
    for (frame, code) in cases {
        let error = decode(frame.as_bytes(), &limits()).unwrap_err();
        assert_eq!(error.code, *code, "frame {frame}");
    }
}

#[test]
fn mensagem_com_campo_invalido_vira_bad_request() {
    let mut value = request_value();
    value["camera"]["target"] = value["camera"]["position"].clone();
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::BadRequest);

    let mut value = request_value();
    value["seq"] = json!(0);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::BadRequest);

    let mut value = request_value();
    value["id"] = json!("other_job");
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::BadRequest);

    let mut value = request_value();
    value["settingsHash"] = json!("blake3:abc");
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::BadRequest);

    let mut value = request_value();
    value["outputs"] = json!([]);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn settings_hash_precisa_casar_com_o_canonico() {
    let mut value = request_value();
    let settings: RenderSettings = serde_json::from_value(value["settings"].clone()).unwrap();
    let canonical = settings.canonical_hash();
    assert!(canonical.starts_with("blake3:"));
    value["settingsHash"] = json!(canonical);
    decode_value(&value).unwrap();

    let mut value = request_value();
    value["settingsHash"] = json!(format!("blake3:{}", "a".repeat(64)));
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::BadRequest);

    let mut value = request_value();
    value["settingsHash"] = json!(format!("blake3:{}", "0".repeat(64)));
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn settings_fora_da_faixa_vira_invalid_settings_sem_clamp() {
    let mut value = request_value();
    value["settings"]["quality"]["maxFps"] = json!(61);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::InvalidSettings);

    let mut value = request_value();
    value["settings"]["atmosphere"]["timeOfDay"] = json!(25.0);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::InvalidSettings);

    let mut value = request_value();
    value["settings"]["ground"]["roughness"] = json!(1.5);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::InvalidSettings);

    let mut value = request_value();
    value["settings"]["atmosphere"]["fog"]["steps"] = json!(4);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::InvalidSettings);

    let mut value = request_value();
    value["settings"]["atmosphere"]["sun"]["intensity"] = json!("high");
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::InvalidSettings);

    let mut value = request_value();
    value["settings"]["quality"]["denoise"] = json!(true);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::UnsupportedFeature);
}

#[test]
fn output_invalido_segue_o_schema() {
    // Amostras sem limite (48809d19): 1 é válido; inválido é acima de MAX_STILL_SAMPLES (65 536).
    let mut value = request_value();
    value["output"]["samples"] = json!(65_537);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::InvalidSettings);

    let mut value = request_value();
    value["output"]["width"] = json!(100);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::InvalidSettings);

    let mut value = request_value();
    value["output"]["width"] = json!(8192);
    value["output"]["height"] = json!(8192);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::InvalidSettings);

    let mut value = request_value();
    value["output"]["basename"] = json!("../escape");
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::BadOutput);

    let mut value = request_value();
    value["output"]["formats"] = json!(["jpeg"]);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::Unsupported);

    let mut value = request_value();
    value["output"]["layers"] = json!(["depth"]);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::UnsupportedFeature);

    let mut value = request_value();
    value["output"]["objectIdMap"] = json!(true);
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::UnsupportedFeature);

    let mut value = request_value();
    value["output"]["layerFormat"] = json!("png");
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::InvalidSettings);
}

#[test]
fn campo_desconhecido_e_ignorado() {
    let mut value = request_value();
    value["futureField"] = json!({"nested": [1, 2, 3]});
    value["settings"]["atmosphere"]["futureSetting"] = json!(true);
    let message = decode_value(&value).unwrap();
    let encoded = message.encode_canonical().unwrap();
    assert!(!std::str::from_utf8(&encoded).unwrap().contains("futureField"));
    assert!(!std::str::from_utf8(&encoded).unwrap().contains("futureSetting"));
}

#[test]
fn pixels_sao_proibidos_em_qualquer_chave() {
    for key in ["png", "jpeg", "image", "frame", "pixels", "bitmap", "screenshot", "PNG"] {
        let frame = format!(r#"{{"t":"ping","n":1,"{key}":"x"}}"#);
        let error = decode(frame.as_bytes(), &limits()).unwrap_err();
        assert_eq!(error.code, ErrorCode::ImagePayloadForbidden, "key {key}");
    }
    let frame = json!({"t":"ping","n":1,"extra":{"blob":"data:image/png;base64,AAAA"}});
    let error = decode(&serde_json::to_vec(&frame).unwrap(), &limits()).unwrap_err();
    assert_eq!(error.code, ErrorCode::ImagePayloadForbidden);

    let mut value = request_value();
    value["thumbnail"] = json!("data:image/jpeg;base64,AAAA");
    let error = decode_value(&value).unwrap_err();
    assert_eq!(error.code, ErrorCode::ImagePayloadForbidden);
}

#[test]
fn pixels_em_array_misto_e_aninhado_nao_escapam() {
    // B1: array iniciado por número não pode esconder objeto/string de imagem nem em profundidade.
    let frames = [
        json!({"t":"ping","n":1,"x":[0,{"png":"AAAA"}]}),
        json!({"t":"ping","n":1,"x":[0,{"screenshot":"data:image/png;base64,AAAA"}]}),
        json!({"t":"ping","n":1,"x":[0,[{"bitmap":"AA"}]]}),
        json!({"t":"ping","n":1,"x":[[0,{"image":"x"}]]}),
        json!({"t":"ping","n":1,"x":[0,"data:image/png;base64,AAAA"]}),
        json!({"t":"ping","n":1,"x":[0,1,2,[3,{"pixels":"AA"}]]}),
    ];
    for frame in frames {
        let error = decode_value(&frame).unwrap_err();
        assert_eq!(error.code, ErrorCode::ImagePayloadForbidden, "frame {frame}");
    }

    // Geometria numérica pura continua aceita.
    let geometry = json!({"t":"ping","n":1,"x":[0,1,2,3.5,4]});
    decode_value(&geometry).unwrap();
}

#[test]
fn progresso_de_video_com_frame_e_total_frames_decodifica() {
    // A1: `frame`/`totalFrames` são forma corrente de §3.10, não payload de imagem.
    let frame = json!({
        "t":"render.job.progress","jobId":"job_video","phase":"encoding","unit":"frames",
        "frame":1,"totalFrames":150,"fraction":0.006
    });
    let message = decode_value(&frame).unwrap();
    let Message::JobProgress(progress) = &message else {
        panic!("expected progress")
    };
    assert_eq!(progress.frame, Some(1));
    assert_eq!(progress.total_frames, Some(150));
    let encoded = message.encode_canonical().unwrap();
    assert_eq!(decode(&encoded, &limits()).unwrap(), message);

    // Fora do progresso, `frame` continua proibido; no progresso, `frame` textual/data URI também.
    let ping = json!({"t":"ping","n":1,"frame":1});
    assert_eq!(decode_value(&ping).unwrap_err().code, ErrorCode::ImagePayloadForbidden);
    let textual = json!({"t":"render.job.progress","jobId":"job_video","phase":"encoding","frame":"data:image/png;base64,AAAA"});
    assert_eq!(decode_value(&textual).unwrap_err().code, ErrorCode::ImagePayloadForbidden);
}

#[test]
fn skybox_file_so_aceita_caminho_relativo_hdr_exr() {
    let mut request;
    for bad in [
        "/etc/x.hdr",
        "../secret.hdr",
        "..\\secret.hdr",
        "hdri/../../x.hdr",
        "file:///etc/x.hdr",
        "C:\\Windows\\x.exr",
        "C:x.hdr",
        "\\\\server\\x.hdr",
        "",
        "   ",
    ] {
        request = request_value();
        request["settings"]["atmosphere"]["sky"]["skybox"]["file"] = json!(bad);
        let error = decode_value(&request).unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidSettings, "path {bad:?}");
    }
    for good in ["hdri/praca.hdr", "hdri/noite.EXR", "x.hdr"] {
        request = request_value();
        request["settings"]["atmosphere"]["sky"]["skybox"]["file"] = json!(good);
        decode_value(&request).unwrap_or_else(|error| panic!("path {good:?} should decode: {error}"));
    }
}

#[test]
fn output_usa_bad_output_unsupported_e_dir_por_perfil() {
    let mut desktop = request_value();
    desktop["output"]["basename"] = json!("../escape");
    assert_eq!(decode_value(&desktop).unwrap_err().code, ErrorCode::BadOutput);

    let mut sem_dir = request_value();
    sem_dir["output"].as_object_mut().unwrap().remove("dir");
    assert_eq!(decode_value(&sem_dir).unwrap_err().code, ErrorCode::BadOutput);

    let mut dir_vazio = request_value();
    dir_vazio["output"]["dir"] = json!("");
    assert_eq!(decode_value(&dir_vazio).unwrap_err().code, ErrorCode::BadOutput);

    // Web: `dir` é omitido, mas a resolução acima de 4096/32 MP é `unsupported`.
    let mut web = request_value();
    web["output"].as_object_mut().unwrap().remove("dir");
    decode_value_with(&web, &ProtocolLimits::web()).unwrap();
    web["output"]["width"] = json!(8192);
    web["output"]["height"] = json!(4096);
    assert_eq!(decode_value_with(&web, &ProtocolLimits::web()).unwrap_err().code, ErrorCode::Unsupported);
}

#[test]
fn cena_invalida_e_blobs_sao_recusados_cedo() {
    let empty_delta = json!({"t":"scene.delta","seq":8,"delta":{"baseRevision":1,"revision":2,"ops":[]}});
    assert_eq!(decode_value(&empty_delta).unwrap_err().code, ErrorCode::BadRequest);

    let duplicate = json!({
        "t":"scene.snapshot","seq":7,"snapshot":{"revision":1},
        "blobs":[
            {"id":1,"kind":"mesh","byteLength":4,"chunks":1,"hash":format!("blake3:{}", "0".repeat(64))},
            {"id":1,"kind":"mesh","byteLength":4,"chunks":1,"hash":format!("blake3:{}", "0".repeat(64))}
        ]
    });
    assert_eq!(decode_value(&duplicate).unwrap_err().code, ErrorCode::BadRequest);

    let bad_kind = json!({
        "t":"scene.snapshot","seq":7,"snapshot":{"revision":1},
        "blobs":[{"id":1,"kind":"texture","byteLength":4,"chunks":1,"hash":format!("blake3:{}", "0".repeat(64))}]
    });
    assert_eq!(decode_value(&bad_kind).unwrap_err().code, ErrorCode::BadRequest);

    let too_big = json!({
        "t":"scene.snapshot","seq":7,"snapshot":{"revision":1},
        "blobs":[{"id":1,"kind":"mesh","byteLength":999_999_999_999_u64,"chunks":32,"hash":format!("blake3:{}", "0".repeat(64))}]
    });
    assert_eq!(decode_value(&too_big).unwrap_err().code, ErrorCode::SceneTooLarge);
}

#[test]
fn extensoes_de_enum_sao_preservadas() {
    let progress = json!({"t":"render.job.progress","jobId":"job_1","phase":"future_phase","fraction":0.5});
    let message = decode_value(&progress).unwrap();
    let Message::JobProgress(progress) = &message else {
        panic!("expected progress")
    };
    assert_eq!(progress.phase.as_str(), "future_phase");
    assert!(!progress.phase.is_known());
    let encoded = message.encode_canonical().unwrap();
    assert!(std::str::from_utf8(&encoded).unwrap().contains("future_phase"));

    let error = json!({"t":"render.job.error","seq":16,"jobId":"job_1","code":"future_code","message":"boom","retryable":true});
    let message = decode_value(&error).unwrap();
    let Message::JobError(error) = &message else { panic!("expected error") };
    assert_eq!(error.code, JobErrorCode::Other("future_code".to_owned()));

    let done = decode_ok(STILL_DONE);
    let mut value = serde_json::to_value(&done).unwrap();
    value["outputs"][0]["kind"] = json!("futureKind");
    let message = decode_value(&value).unwrap();
    let Message::JobDone(done) = &message else { panic!("expected done") };
    assert_eq!(done.outputs[0].kind, "futureKind");
}

#[test]
fn progresso_fracao_e_ordem_sao_validados() {
    let bad_fraction = json!({"t":"render.job.progress","jobId":"job_1","phase":"rendering","fraction":1.5});
    assert_eq!(decode_value(&bad_fraction).unwrap_err().code, ErrorCode::BadRequest);

    let bad_done = json!({"t":"render.job.progress","jobId":"job_1","phase":"rendering","done":5,"total":2});
    assert_eq!(decode_value(&bad_done).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn done_sem_outputs_e_pedido_com_outputs_sao_recusados() {
    let mut value = serde_json::to_value(decode_ok(STILL_DONE)).unwrap();
    value["output"] = json!({"width":1});
    assert_eq!(decode_value(&value).unwrap_err().code, ErrorCode::BadRequest);

    let mut done: Value = serde_json::from_str(STILL_DONE).unwrap();
    done["outputs"] = json!([]);
    assert_eq!(decode_value(&done).unwrap_err().code, ErrorCode::BadRequest);

    let mut request: Value = serde_json::from_str(STILL_REQUEST).unwrap();
    request["outputs"] = json!([]);
    assert_eq!(decode_value(&request).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn capacidades_do_render_sao_conferidas() {
    let message = decode_ok(&request_text());
    message.check_capability(&["scene.read".to_owned()]).unwrap_err();
    message.check_capability(&["render.still".to_owned(), "render.control".to_owned()]).unwrap();
}

#[test]
fn envelope_tem_helpers_estaveis() {
    let envelope = Envelope {
        seq: Some(1),
        id: Some("x".to_owned()),
        re: None,
    };
    assert_eq!(envelope.seq, Some(1));
    assert_eq!(Phase::new("queued").as_str(), Phase::QUEUED);
    let output = OutputSpec {
        dir: Some("out".to_owned()),
        basename: "a".to_owned(),
        width: 320,
        height: 320,
        formats: vec![StillFormat::Png],
        samples: 0,
        until_stopped: false,
        alpha: false,
        layers: Vec::new(),
        layer_format: render_protocol::render::LayerFormat::Exr,
        object_id_map: false,
    };
    output.validate().unwrap();
    let blob = BlobManifest {
        id: 1,
        kind: "mesh".to_owned(),
        byte_length: 1,
        chunks: 1,
        hash: format!("blake3:{}", "0".repeat(64)),
        seq: 1,
    };
    blob.validate(&limits()).unwrap();
}
