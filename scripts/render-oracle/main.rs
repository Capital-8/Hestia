// Gerador do oráculo F1.5 — lê `input.json` (quadros construídos pelo TS) e escreve o resultado
// do **Rust de verdade** (`render-protocol` + `render-core`) em `output.json`.
//
// Invocado por `scripts/gen-render-oracle.mts`; não faz parte do workspace do repositório.

use std::collections::BTreeMap;
use std::fs;
use std::process::exit;

use render_core::settings::RenderSettings;
use render_protocol::{decode_str, Message, ProtocolLimits};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsInput {
    base: String,
    integer: String,
    version_float: String,
}

#[derive(Deserialize)]
struct FixtureInput {
    name: String,
    frame: String,
}

#[derive(Deserialize)]
struct FeatureInput {
    request: String,
    hello: String,
    profile: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Input {
    settings: SettingsInput,
    fixtures: Vec<FixtureInput>,
    error_cases: BTreeMap<String, String>,
    feature_cases: BTreeMap<String, FeatureInput>,
}

fn parse_settings(raw: &str) -> RenderSettings {
    RenderSettings::from_json_str(raw).unwrap_or_else(|err| {
        eprintln!("settings inválido no gerador: {err}");
        exit(2);
    })
}

fn main() {
    let mut args = std::env::args().skip(1);
    let input_path = args.next().expect("uso: f15-oracle <input.json> <output.json>");
    let output_path = args.next().expect("uso: f15-oracle <input.json> <output.json>");
    let input: Input = serde_json::from_str(&fs::read_to_string(&input_path).expect("input ilegível")).expect("input JSON inválido");

    let base = parse_settings(&input.settings.base);
    let integer = parse_settings(&input.settings.integer);
    let version_float = parse_settings(&input.settings.version_float);
    let limits = ProtocolLimits::desktop();

    let mut fixtures = BTreeMap::new();
    for fixture in &input.fixtures {
        match decode_str(&fixture.frame, &limits) {
            Ok(message) => {
                let reencoded = serde_json::to_value(&message).expect("serializa mensagem");
                fixtures.insert(
                    fixture.name.clone(),
                    json!({ "decoded": message.kind().as_str(), "reencoded": reencoded }),
                );
            }
            Err(err) => {
                eprintln!("fixture {} não decodifica no Rust: {}: {}", fixture.name, err.code, err.message);
                exit(3);
            }
        }
    }

    let mut error_cases = BTreeMap::new();
    for (name, frame) in &input.error_cases {
        let entry = match decode_str(frame, &limits) {
            Ok(message) => json!({ "ok": true, "kind": message.kind().as_str() }),
            Err(err) => json!({ "ok": false, "code": err.code.as_str(), "fatal": err.code.is_fatal() }),
        };
        error_cases.insert(name.clone(), entry);
    }

    let mut feature_cases = BTreeMap::new();
    for (name, case) in &input.feature_cases {
        // `validate_against_hello` no Rust é chamado sobre a mensagem tipada, sem repetir o
        // `decode` (que já recusa layers/objectIdMap na v1). O TS compara a mesma função.
        let hello = match serde_json::from_str::<Message>(&case.hello) {
            Ok(Message::Hello(message)) => match message.render {
                Some(render) => render,
                None => {
                    eprintln!("hello de {name} não tem bloco render");
                    exit(4);
                }
            },
            Ok(_) => {
                eprintln!("hello de {name} não é hello");
                exit(4);
            }
            Err(err) => {
                eprintln!("hello de {name} não desserializa: {err}");
                exit(4);
            }
        };
        let entry = match serde_json::from_str::<Message>(&case.request) {
            Ok(message) => match message.validate_against_hello(&hello) {
                Ok(()) => json!({ "ok": true }),
                Err(err) => json!({ "ok": false, "code": err.code.as_str() }),
            },
            Err(_) => json!({ "ok": false, "code": "bad_request" }),
        };
        feature_cases.insert(name.clone(), entry);
    }

    let output: Value = json!({
        "settingsCanonical": base.to_canonical_string(),
        "settingsHash": base.settings_hash(),
        "settingsHashInteger": integer.settings_hash(),
        "settingsHashVersionFloat": version_float.settings_hash(),
        "fixtures": fixtures,
        "errorCases": error_cases,
        "featureCases": feature_cases,
    });
    fs::write(&output_path, serde_json::to_string_pretty(&output).expect("serializa saída")).expect("grava saída");
}
