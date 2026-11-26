//! Settings canônico — metade `settingsHash` de `T-V1-007` e conversão camelCase↔snake_case.
//!
//! A fixture é `docs/render/fixtures/settings.default.json`. O hash pinado abaixo é o **oráculo de
//! canonicidade**: F1.5 precisa reproduzi-lo do lado TS com as mesmas regras de ordem de chave e de
//! número (`1` × `1.0`), como exige a linha L-13 da matriz.

use render_core::hash::{blake3_tagged, canonical_json, canonical_number, canonicalize_str};
use render_core::settings::{is_valid_samples, output_max_side, GroundMode, HorizonPlate, PreviewQuality, RenderSettings, TextureQuality};
use render_core::validate::IssueCode;
use serde_json::Value;

const SETTINGS_JSON: &str = include_str!("../../../../docs/render/fixtures/settings.default.json");

/// BLAKE3 do JSON canônico de `settings.default.json` (T-V1-007).
const SETTINGS_HASH: &str = "blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7";

fn settings() -> RenderSettings {
    RenderSettings::from_json_str(SETTINGS_JSON).expect("settings.default.json decodifica em SCHEMAS §1")
}

fn raw_value() -> Value {
    serde_json::from_str(SETTINGS_JSON).expect("JSON válido")
}

/// O `$schema` é metadado da fixture, não campo de `RenderSettings` (desconhecido é ignorado).
fn raw_without_schema() -> Value {
    let mut value = raw_value();
    value.as_object_mut().expect("objeto").remove("$schema");
    value
}

#[test]
fn t_v1_007_camel_case_no_fio_e_snake_case_no_rust() {
    let settings = settings();
    assert_eq!(settings.version, 1);
    assert_eq!(settings.atmosphere.time_of_day, 14.0);
    assert_eq!(settings.atmosphere.time_zone, -3);
    assert_eq!(settings.atmosphere.grade.lens_flare, 0.1);
    assert_eq!(settings.quality.preview, PreviewQuality::Balanced);
    assert_eq!(settings.quality.textures, TextureQuality::Auto);
    assert_eq!(settings.ground.mode, GroundMode::Project);
    assert_eq!(settings.atmosphere.sky.horizon_plate, HorizonPlate::Off);
    assert!(settings.atmosphere.exposure.auto);
    assert_eq!(settings.quality.max_fps, 60);

    let wire = settings.to_wire_value();
    assert_eq!(wire["atmosphere"]["timeOfDay"], 14.0);
    assert_eq!(wire["atmosphere"]["trueNorthOffset"], 0.0);
    assert_eq!(wire["atmosphere"]["grade"]["lensFlare"], 0.1);
    assert_eq!(wire["quality"]["temporalAA"], true);
    assert_eq!(wire["shadows"]["cloudShadow"], true);
    assert_eq!(wire["ground"]["color"], "#9d9c96");
    assert!(wire.get("time_of_day").is_none(), "o fio é camelCase");
}

#[test]
fn t_v1_007_canonico_igual_entre_1_e_1_0_e_ordem_de_chaves() {
    let a = canonicalize_str(r#"{"b":1.0,"a":2}"#).expect("JSON");
    let b = canonicalize_str(r#"{"a":2,"b":1}"#).expect("JSON");
    assert_eq!(a, b);
    assert_eq!(a, r#"{"a":2,"b":1}"#);
    assert_eq!(canonical_number(1.0), "1");
    assert_eq!(canonical_number(1.0_f64), canonical_number(1.0_f64));

    // No objeto real: `14.0` e `14` produzem o mesmo hash.
    let as_integer = SETTINGS_JSON.replace("\"timeOfDay\": 14.0", "\"timeOfDay\": 14");
    let integer = RenderSettings::from_json_str(&as_integer).expect("14 decodifica em f64");
    assert_eq!(integer.settings_hash(), settings().settings_hash());
    assert_eq!(RenderSettings::from_json_str(SETTINGS_JSON).expect("14.0").atmosphere.time_of_day, 14.0);

    // E o `version: 1.0` do TS decodifica no `u32` do Rust.
    let version_float = SETTINGS_JSON.replace("\"version\": 1", "\"version\": 1.0");
    let parsed = RenderSettings::from_json_str(&version_float).expect("1.0 decodifica como inteiro");
    assert_eq!(parsed.version, 1);
    assert_eq!(parsed.settings_hash(), settings().settings_hash());
}

#[test]
fn t_v1_007_settings_hash_e_canonico_da_fixture() {
    let settings = settings();
    let canonical = settings.to_canonical_string();
    assert!(canonical.starts_with("{\"atmosphere\":{"), "chaves ordenadas: {canonical:.60}");
    assert!(canonical.contains("\"timeOfDay\":14,"), "14.0 vira 14: {canonical:.200}");
    assert!(canonical.contains("\"version\":1}"), "version é o último por ordem alfabética");

    let hash = settings.settings_hash();
    assert_eq!(hash, SETTINGS_HASH, "settingsHash de settings.default.json (T-V1-007)");
    assert_eq!(hash, blake3_tagged(canonical.as_bytes()));
    assert_eq!(canonical, canonical_json(&settings.to_wire_value()));

    // A fixture crua (sem `$schema`) canoniciza para o mesmo texto: nenhum campo conhecido se perde.
    let raw_canonical = canonical_json(&raw_without_schema());
    assert_eq!(raw_canonical, canonical, "typed → wire tem de reproduzir a fixture");
}

#[test]
fn t_v1_007_campo_desconhecido_e_ignorado() {
    let base = settings().settings_hash();

    let mut value = raw_value();
    value["futuro"] = serde_json::json!({ "x": 1 });
    value["atmosphere"]["futuro"] = serde_json::json!([1, 2, 3]);
    let parsed = RenderSettings::from_json_str(&value.to_string()).expect("desconhecido é aditivo");
    assert_eq!(parsed.settings_hash(), base, "campo desconhecido não entra no hash");
}

#[test]
fn t_v1_007_round_trip_e_estavel() {
    let settings = settings();
    let wire = settings.to_wire_value().to_string();
    let reparsed = RenderSettings::from_json_str(&wire).expect("round-trip");
    assert_eq!(reparsed, settings);
    assert_eq!(reparsed.settings_hash(), settings.settings_hash());
    assert_eq!(reparsed.to_canonical_string(), settings.to_canonical_string());
    assert!(!settings.exposure_is_fixed(), "a fixture tem exposure.auto = true");
}

#[test]
fn t_v1_007_validacao_sem_clamp_e_sem_nan() {
    let mut out_of_range = settings();
    out_of_range.atmosphere.time_of_day = 25.0;
    let issues = out_of_range.validate();
    assert!(issues
        .iter()
        .any(|issue| issue.field == "atmosphere.timeOfDay" && issue.code == IssueCode::InvalidSettings));
    assert_eq!(out_of_range.atmosphere.time_of_day, 25.0, "não há clamp");

    let mut nan = settings();
    nan.atmosphere.latitude = f64::NAN;
    assert!(nan.validate().iter().any(|issue| issue.field == "atmosphere.latitude"));

    let mut max_fps = settings();
    max_fps.quality.max_fps = 45;
    assert!(max_fps.validate().iter().any(|issue| issue.field == "quality.maxFps"));

    let mut date = settings();
    date.atmosphere.date = "2026-13-45".to_owned();
    assert!(date.validate().iter().any(|issue| issue.field == "atmosphere.date"));

    let mut color = settings();
    color.ground.color = "laranja".to_owned();
    assert!(color.validate().iter().any(|issue| issue.field == "ground.color"));

    let mut denoise = settings();
    denoise.quality.denoise = true;
    assert!(denoise.validate().iter().any(|issue| issue.field == "quality.denoise"));

    let mut skybox = settings();
    skybox.atmosphere.sky.skybox.file = Some("ceu.png".to_owned());
    assert!(skybox.validate().iter().any(|issue| issue.field == "atmosphere.sky.skybox.file"));

    let mut fog = settings();
    fog.atmosphere.fog.steps = 3;
    assert!(fog.validate().iter().any(|issue| issue.field == "atmosphere.fog.steps"));

    assert!(settings().validate().is_empty(), "fixture é válida");
}

#[test]
fn amostras_e_lado_de_saida() {
    assert!(is_valid_samples(0), "W35a: 0 continua auto (enum legado)");
    assert!(is_valid_samples(1), "W35a: 1 agora é alvo livre");
    assert!(is_valid_samples(16));
    assert!(is_valid_samples(32));
    assert!(is_valid_samples(64));
    assert!(is_valid_samples(128));
    assert!(is_valid_samples(256));
    assert!(is_valid_samples(65_536), "teto literal de W35a");
    assert!(!is_valid_samples(65_537), "acima do teto de W35a");
    assert_eq!(output_max_side(false), 8192);
    assert_eq!(output_max_side(true), 4096);
}
