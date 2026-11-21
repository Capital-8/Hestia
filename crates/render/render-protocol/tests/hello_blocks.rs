//! Blocos opcionais de `hello.render` — com e sem eles —, negociação e `welcome` (`PROTOCOLO §2`).
//!
//! As fixtures são strings canônicas no próprio teste: `docs/render/fixtures/` não tem `hello` e
//! a crate não pode editar `docs/render/**`.

use render_protocol::{
    decode_str, negotiate_contract, negotiate_protocol, parse_contract, required_capability, ErrorCode, HelloRender, Message, MessageKind, PreviewChannel,
    ProtocolError, ProtocolLimits, ProtocolRange, ProtocolVersion, WelcomeRender,
};

/// Pedido da fixture `docs/` sem o hash zero (R4/R3): hash presente é conferido contra o
/// canônico, e a fixture normativa ainda não foi corrigida pelo dono de `docs/`.
fn still_request_frame() -> String {
    let mut value: serde_json::Value = serde_json::from_str(STILL_REQUEST).unwrap();
    value.as_object_mut().unwrap().remove("settingsHash");
    serde_json::to_string(&value).unwrap()
}

const HELLO_DESKTOP: &str = r#"{
  "t": "hello",
  "seq": 1,
  "protocol": { "min": "1.1", "max": "1.2" },
  "manifest": { "id": "hestia.render", "version": "0.1.0" },
  "auth": { "nonce": "0123456789abcdef0123456789abcdef" },
  "render": {
    "protocol": "1.2",
    "contract": "render-scene/1.2",
    "features": ["mesh.inline", "mesh.blob", "mesh.normals", "mesh.uvs", "material.metalness", "material.alpha", "terrain.plane", "layers", "panorama", "video"],
    "limits": {
      "maxEntities": 200000,
      "maxTriangles": 50000000,
      "maxVerticesPerMesh": 16000000,
      "maxSnapshotBytes": 536870912,
      "maxDeltaBytes": 33554432,
      "maxTextureDim": 8192
    },
    "texture": {
      "maxDimension": 8192,
      "formats": ["rgba8unorm", "rgba8unorm-srgb"],
      "mips": "generated",
      "compressed": false,
      "decode": "worker",
      "cache": "id+hash",
      "downscale": "reject"
    },
    "shm": {
      "preview": { "slots": 3, "strideAlign": 256, "maxWidth": 1920, "maxHeight": 1080, "header": "HSPV", "version": 1, "unlinkAfterFirstFrame": true }
    },
    "preview": "shm",
    "gpu": { "adapter": "GPU", "vendor": "Vendor", "backend": "vulkan" }
  }
}"#;

const HELLO_WEB: &str = r#"{
  "t": "hello",
  "seq": 1,
  "protocol": { "min": "1.1", "max": "1.2" },
  "manifest": { "id": "hestia.render", "version": "0.1.0" },
  "render": {
    "protocol": "1.2",
    "contract": "render-scene/1.2",
    "features": ["mesh.inline", "mesh.blob", "material.metalness", "terrain.plane", "layers"],
    "limits": {
      "maxEntities": 50000,
      "maxTriangles": 10000000,
      "maxVerticesPerMesh": 4000000,
      "maxSnapshotBytes": 201326592,
      "maxDeltaBytes": 16777216,
      "maxTextureDim": 4096
    },
    "texture": {
      "maxDimension": 4096,
      "formats": ["rgba8unorm", "rgba8unorm-srgb"],
      "mips": "generated",
      "compressed": false,
      "decode": "worker",
      "cache": "id+hash",
      "downscale": "announced"
    },
    "web": {
      "budget": "web-v1",
      "canvas": { "width": 1920, "height": 1080, "dpr": 1.0 },
      "scale": { "min": 0.5, "gate": 0.67, "max": 1.0 },
      "fps": { "gate": 30, "target": 60 },
      "frameP95Ms": 33.3,
      "memory": { "workingSetTargetMiB": 256, "workingSetGateMiB": 384, "tabIdleMiB": 300, "tabPeakMiB": 600 },
      "maxStillDim": 4096,
      "maxStillMp": 32,
      "fallback": ["scale", "preset:draft", "maxFps:30", "error"]
    },
    "preview": "none",
    "gpu": { "adapter": "GPU", "vendor": "Vendor", "backend": "webgpu" }
  }
}"#;

const HELLO_MINIMAL: &str = r#"{
  "t": "hello",
  "seq": 1,
  "protocol": { "min": "1.1", "max": "1.2" },
  "manifest": { "id": "hestia.render", "version": "0.1.0" },
  "render": {
    "protocol": "1.2",
    "contract": "render-scene/1.2",
    "features": ["mesh.inline"],
    "limits": {
      "maxEntities": 1000,
      "maxTriangles": 100000,
      "maxVerticesPerMesh": 100000,
      "maxSnapshotBytes": 1048576,
      "maxDeltaBytes": 1048576,
      "maxTextureDim": 2048
    },
    "preview": "none"
  }
}"#;

const HELLO_1_1: &str = r#"{"t":"hello","seq":1,"protocol":{"min":"1.1","max":"1.1"},"manifest":{}}"#;

const WELCOME: &str = r#"{
  "t": "welcome",
  "seq": 2,
  "protocol": "1.2",
  "api": "1.0",
  "sessionId": "s_01",
  "granted": ["scene.read", "events.subscribe", "camera.read", "camera.write", "overrides.write", "render.control", "render.still", "render.preview"],
  "denied": [],
  "heartbeatMs": 5000,
  "cameraMode": "follow-hestia",
  "resumed": false,
  "render": {
    "contract": "render-scene/1.2",
    "sceneRevision": 42,
    "settingsRev": 7,
    "outputRoots": ["/home/u/proj", "/home/u/proj/Renderizacoes"],
    "preview": "shm"
  }
}"#;

const STILL_REQUEST: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../docs/render/fixtures/still.request.json"));

fn limits() -> ProtocolLimits {
    ProtocolLimits::desktop()
}

fn hello(text: &str) -> (Message, HelloRender) {
    let message = decode_str(text, &limits()).expect("hello should decode");
    let render = match &message {
        Message::Hello(hello) => hello.render.clone().expect("render block"),
        _ => panic!("expected hello"),
    };
    (message, render)
}

fn assert_canonical(message: &Message) {
    let encoded = message.encode_canonical().unwrap();
    let again = decode_str(std::str::from_utf8(&encoded).unwrap(), &limits()).unwrap();
    assert_eq!(&again, message);
    assert_eq!(again.encode_canonical().unwrap(), encoded);
}

#[test]
fn hello_com_blocos_desktop_valida_e_serializa_canonicamente() {
    let (message, render) = hello(HELLO_DESKTOP);
    assert_eq!(render.preview, PreviewChannel::Shm);
    assert!(render.texture.is_some());
    assert!(render.shm.is_some());
    assert!(render.web.is_none());
    assert!(render.supports("layers"));
    assert_eq!(render.texture.as_ref().unwrap().max_dimension, 8192);
    assert_eq!(render.shm.as_ref().unwrap().preview.slots, 3);
    assert_canonical(&message);
}

#[test]
fn hello_com_bloco_web_valida_e_serializa_canonicamente() {
    let (message, render) = hello(HELLO_WEB);
    assert!(render.web.is_some());
    assert!(render.shm.is_none());
    assert_eq!(render.preview, PreviewChannel::None);
    assert_eq!(render.web.as_ref().unwrap().max_still_mp, 32);
    assert_eq!(render.limits.max_texture_dim, 4096);
    assert_canonical(&message);
}

#[test]
fn hello_sem_blocos_opcionais_e_valido() {
    let (message, render) = hello(HELLO_MINIMAL);
    assert!(render.texture.is_none());
    assert!(render.web.is_none());
    assert!(render.shm.is_none());
    assert_eq!(render.preview, PreviewChannel::None);
    assert_canonical(&message);
}

#[test]
fn hello_1_1_sem_render_e_valido() {
    let message = decode_str(HELLO_1_1, &limits()).unwrap();
    let Message::Hello(hello) = &message else { panic!("expected hello") };
    assert!(hello.render.is_none());
    assert_eq!(hello.protocol.max, "1.1");
    assert_canonical(&message);
}

#[test]
fn hello_invalido_vira_bad_request_sem_panic() {
    let desktop: serde_json::Value = serde_json::from_str(HELLO_DESKTOP).unwrap();
    let web: serde_json::Value = serde_json::from_str(HELLO_WEB).unwrap();

    let mut union = web.clone();
    union["render"]["shm"] = desktop["render"]["shm"].clone();
    union["render"]["preview"] = serde_json::json!("shm");
    let err = decode_str(&union.to_string(), &limits()).unwrap_err();
    assert_eq!(err.code, ErrorCode::BadRequest);

    let mut no_shm = web.clone();
    no_shm["render"]["preview"] = serde_json::json!("shm");
    assert_eq!(decode_str(&no_shm.to_string(), &limits()).unwrap_err().code, ErrorCode::BadRequest);

    let mut mismatch = desktop.clone();
    mismatch["render"]["limits"]["maxTextureDim"] = serde_json::json!(4096);
    assert_eq!(decode_str(&mismatch.to_string(), &limits()).unwrap_err().code, ErrorCode::BadRequest);

    let mut compressed = desktop.clone();
    compressed["render"]["texture"]["compressed"] = serde_json::json!(true);
    assert_eq!(decode_str(&compressed.to_string(), &limits()).unwrap_err().code, ErrorCode::UnsupportedFeature);

    let mut bad_scale = web.clone();
    bad_scale["render"]["web"]["scale"]["min"] = serde_json::json!(1.5);
    assert_eq!(decode_str(&bad_scale.to_string(), &limits()).unwrap_err().code, ErrorCode::BadRequest);

    let mut bad_preview = desktop.clone();
    bad_preview["render"]["preview"] = serde_json::json!("hologram");
    assert_eq!(decode_str(&bad_preview.to_string(), &limits()).unwrap_err().code, ErrorCode::BadRequest);

    let mut too_large = desktop;
    too_large["render"]["limits"]["maxSnapshotBytes"] = serde_json::json!(999_999_999_999_u64);
    assert_eq!(decode_str(&too_large.to_string(), &limits()).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn render_1_2_nao_viaja_quando_a_negociacao_maxima_e_1_1() {
    let mut hello = serde_json::from_str::<serde_json::Value>(HELLO_DESKTOP).unwrap();
    hello["protocol"]["max"] = serde_json::json!("1.1");
    assert_eq!(decode_str(&hello.to_string(), &limits()).unwrap_err().code, ErrorCode::BadRequest);

    let mut welcome = serde_json::from_str::<serde_json::Value>(WELCOME).unwrap();
    welcome["protocol"] = serde_json::json!("1.1");
    assert_eq!(decode_str(&welcome.to_string(), &limits()).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn desktop_recusa_downscale_announced() {
    let mut desktop = serde_json::from_str::<serde_json::Value>(HELLO_DESKTOP).unwrap();
    desktop["render"]["texture"]["downscale"] = serde_json::json!("announced");
    assert_eq!(decode_str(&desktop.to_string(), &limits()).unwrap_err().code, ErrorCode::BadRequest);
    // O web continua aceitando `announced`.
    hello(HELLO_WEB);
}

#[test]
fn contrato_e_negociados_separadamente() {
    let desktop = hello(HELLO_DESKTOP).1;
    let mut contract_2 = serde_json::from_str::<serde_json::Value>(HELLO_DESKTOP).unwrap();
    contract_2["render"]["contract"] = serde_json::json!("render-scene/2.0");
    let err = decode_str(&contract_2.to_string(), &limits()).unwrap_err();
    assert_eq!(err.code, ErrorCode::UnsupportedContract);
    assert!(!err.fatal);

    assert_eq!(parse_contract("render-scene/1.2").unwrap(), ProtocolVersion::v1_2());
    assert_eq!(negotiate_contract("render-scene/1.2", "render-scene/1.1").unwrap(), "render-scene/1.1");
    assert_eq!(
        negotiate_contract("render-scene/1.2", "render-scene/2.0").unwrap_err().code,
        ErrorCode::UnsupportedContract
    );
    assert_eq!(desktop.contract, "render-scene/1.2");
}

#[test]
fn negociacao_escolhe_a_maior_versao_do_mesmo_major() {
    let host_11_12 = ProtocolRange::new("1.1", "1.2");
    let plugin_11 = ProtocolRange::new("1.1", "1.1");
    let plugin_11_12 = ProtocolRange::new("1.1", "1.2");
    let plugin_2 = ProtocolRange::new("2.0", "2.0");

    assert_eq!(negotiate_protocol(&host_11_12, &plugin_11_12).unwrap(), ProtocolVersion::v1_2());
    assert_eq!(negotiate_protocol(&host_11_12, &plugin_11).unwrap(), ProtocolVersion::v1_1());
    assert_eq!(
        negotiate_protocol(&ProtocolRange::new("1.1", "1.1"), &plugin_11_12).unwrap(),
        ProtocolVersion::v1_1()
    );
    let error = negotiate_protocol(&host_11_12, &plugin_2).unwrap_err();
    assert_eq!(error.code, ErrorCode::UnsupportedVersion);
    assert!(error.fatal);
}

#[test]
fn welcome_decodifica_e_confirma_o_canal() {
    let message = decode_str(WELCOME, &limits()).unwrap();
    let Message::Welcome(welcome) = &message else { panic!("expected welcome") };
    let render = welcome.render.as_ref().expect("render block");
    assert_eq!(render.preview, PreviewChannel::Shm);
    assert_eq!(render.scene_revision, 42);
    assert_eq!(welcome.heartbeat_ms, 5000);
    assert_canonical(&message);

    let hello_desktop = hello(HELLO_DESKTOP).1;
    render.validate_against_hello(&hello_desktop).unwrap();
    let hello_minimal = hello(HELLO_MINIMAL).1;
    assert_eq!(render.validate_against_hello(&hello_minimal).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn welcome_nao_confirma_shm_sem_hello_shm() {
    let minimal_hello = hello(HELLO_MINIMAL).1;
    let welcome: WelcomeRender = serde_json::from_value(serde_json::from_str::<serde_json::Value>(WELCOME).unwrap()["render"].clone()).unwrap();
    assert_eq!(welcome.validate_against_hello(&minimal_hello).unwrap_err().code, ErrorCode::BadRequest);
}

#[test]
fn capacidades_bloqueiam_render_sem_concessao() {
    assert_eq!(required_capability(MessageKind::RenderStillRequest), Some("render.still"));
    assert_eq!(required_capability(MessageKind::RenderSettingsSet), Some("render.control"));
    assert_eq!(required_capability(MessageKind::JobDone), None);
    assert_eq!(required_capability(MessageKind::JobProgress), None);

    let request = decode_str(&still_request_frame(), &limits()).unwrap();
    assert!(request.check_capability(&["render.still".to_owned()]).is_ok());
    assert_eq!(
        request.check_capability(&["render.control".to_owned()]).unwrap_err().code,
        ErrorCode::PermissionDenied
    );

    // M8: `scene.delta` exige `scene.read` E `events.subscribe` (`PROTOCOLO §3.2`).
    let delta = decode_str(
        r#"{"t":"scene.delta","seq":8,"delta":{"baseRevision":42,"revision":43,"ops":[{"op":"entity.update"}]}}"#,
        &limits(),
    )
    .unwrap();
    assert_eq!(
        delta.check_capability(&["scene.read".to_owned()]).unwrap_err().code,
        ErrorCode::PermissionDenied
    );
    delta
        .check_capability(&["scene.read".to_owned(), "events.subscribe".to_owned(), "camera.read".to_owned()])
        .unwrap();
}

#[test]
fn feature_nao_anunciada_e_recusada_na_metade_rust() {
    let (_, minimal) = hello(HELLO_MINIMAL);
    let mut message = decode_str(&still_request_frame(), &limits()).unwrap();
    message.validate_against_hello(&minimal).unwrap();

    let Message::StillRequest(request) = &mut message else {
        panic!("expected still")
    };
    request.output.layers.push(render_protocol::render::Layer::Depth);
    assert_eq!(message.validate_against_hello(&minimal).unwrap_err().code, ErrorCode::UnsupportedFeature);

    let mut message = decode_str(&still_request_frame(), &limits()).unwrap();
    let Message::StillRequest(request) = &mut message else {
        panic!("expected still")
    };
    request.settings.quality.denoise = true;
    assert_eq!(message.validate_against_hello(&minimal).unwrap_err().code, ErrorCode::UnsupportedFeature);

    let mut with_denoise = minimal.clone();
    with_denoise.features.push("quality.denoise".to_owned());
    message.validate_against_hello(&with_denoise).unwrap();

    let mut message = decode_str(&still_request_frame(), &limits()).unwrap();
    let Message::StillRequest(request) = &mut message else {
        panic!("expected still")
    };
    request.output.width = 8192;
    request.output.height = 8192;
    let (_, web) = hello(HELLO_WEB);
    assert_eq!(message.validate_against_hello(&web).unwrap_err().code, ErrorCode::Unsupported);
}

#[test]
fn hello_termina_com_bloco_ausente_sem_erro() {
    let message = decode_str(HELLO_MINIMAL, &limits()).unwrap();
    let encoded = message.encode_canonical().unwrap();
    let encoded = std::str::from_utf8(&encoded).unwrap();
    assert!(!encoded.contains("\"texture\""));
    assert!(!encoded.contains("\"web\""));
    assert!(!encoded.contains("\"shm\""));
    assert!(!encoded.contains("\"gpu\""));
}

#[test]
fn erro_de_hello_mantem_correlacao_para_ack() {
    let mut value: serde_json::Value = serde_json::from_str(HELLO_DESKTOP).unwrap();
    value["render"]["texture"]["maxDimension"] = serde_json::json!(1024);
    let err: ProtocolError = decode_str(&value.to_string(), &limits()).unwrap_err();
    assert_eq!(err.seq, Some(1));
}
