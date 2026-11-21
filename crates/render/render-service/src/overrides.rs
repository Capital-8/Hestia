//! Overrides de material **read-only** (`PROTOCOLO §3.14`, `CONTRATO-CENA §3.10`).
//!
//! Override não é cena: ele vive só no serviço, por cima do snapshot, e não altera o espelho, o
//! `revision`, o cache de malha nem o `sceneHash` (`CONTRATO-CENA §5.3`). `overrides.set`/
//! `overrides.clear`/`overrides.state` são mensagens 1.1 reaproveitadas, numeradas; o serviço
//! valida com a mesma régua do host (`packages/plugin-api/src/protocol.ts`): cor `#rrggbb`,
//! `opacity`/`gloss` em 0..1, `params` escalares (≤32, chave ≤40, string ≤200), sem campo
//! desconhecido. Valor inválido é `bad_request` e o override anterior continua.

use std::collections::BTreeMap;

use render_core::scene::MaterialOverride;
use render_protocol::ProtocolError;
use serde_json::{json, Map, Value};

/// Máximo de overrides simultâneos; acima disso é `bad_request` (não cresce sem limite).
pub const MAX_OVERRIDES: usize = 4_096;
/// `materialId` do fio (1..=128 caracteres).
pub const MAX_MATERIAL_ID_CHARS: usize = 128;
const MAX_PARAMS: usize = 32;
const MAX_PARAM_KEY_CHARS: usize = 40;
const MAX_PARAM_STRING_CHARS: usize = 200;

/// Resultado de um set/clear.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OverrideChange {
    Set { material_id: String, replaced: bool },
    Cleared { material_id: String, existed: bool },
}

/// Mapa de overrides da sessão, separado do [`crate::state::SceneState`].
#[derive(Debug, Default, Clone)]
pub struct OverrideStore {
    overrides: BTreeMap<String, MaterialOverride>,
    applied: u64,
    rejected: u64,
}

impl OverrideStore {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// `overrides.set`: valida e substitui o override do material.
    pub fn set(&mut self, material_id: &str, raw: &Value) -> Result<OverrideChange, ProtocolError> {
        let result = self.set_validated(material_id, raw);
        if result.is_err() {
            self.reject();
        }
        result
    }

    fn set_validated(&mut self, material_id: &str, raw: &Value) -> Result<OverrideChange, ProtocolError> {
        validate_material_id(material_id)?;
        let parsed = parse_override(raw)?;
        if !self.overrides.contains_key(material_id) && self.overrides.len() >= MAX_OVERRIDES {
            return Err(ProtocolError::bad_request(format!("overrides above the {MAX_OVERRIDES} entry limit")));
        }
        let replaced = self.overrides.insert(material_id.to_owned(), parsed).is_some();
        self.applied = self.applied.saturating_add(1);
        Ok(OverrideChange::Set {
            material_id: material_id.to_owned(),
            replaced,
        })
    }

    /// `overrides.clear`: remover um material inexistente é idempotente, não é erro.
    pub fn clear(&mut self, material_id: &str) -> Result<OverrideChange, ProtocolError> {
        validate_material_id(material_id)?;
        let existed = self.overrides.remove(material_id).is_some();
        self.applied = self.applied.saturating_add(1);
        Ok(OverrideChange::Cleared {
            material_id: material_id.to_owned(),
            existed,
        })
    }

    /// `overrides.state` recebido do host: substitui o mapa inteiro (replace, não merge).
    pub fn replace_state(&mut self, raw: &Value) -> Result<(), ProtocolError> {
        let object = raw
            .as_object()
            .ok_or_else(|| ProtocolError::bad_request("overrides.state.overrides must be an object"))?;
        if object.len() > MAX_OVERRIDES {
            return Err(ProtocolError::bad_request(format!("overrides above the {MAX_OVERRIDES} entry limit")));
        }
        let mut next = BTreeMap::new();
        for (material_id, value) in object {
            validate_material_id(material_id)?;
            next.insert(material_id.clone(), parse_override(value)?);
        }
        self.overrides = next;
        self.applied = self.applied.saturating_add(1);
        Ok(())
    }

    /// Semeia o store com o mapa de overrides do snapshot do projeto (`L7`). Um material que o
    /// host já definiu na sessão **não** é sobrescrito: o host é mais novo que o projeto. Devolve
    /// quantas entradas entraram.
    pub fn adopt(&mut self, incoming: &BTreeMap<String, MaterialOverride>) -> usize {
        let mut added = 0_usize;
        for (material_id, value) in incoming {
            if self.overrides.contains_key(material_id) {
                continue;
            }
            if self.overrides.len() >= MAX_OVERRIDES {
                break;
            }
            self.overrides.insert(material_id.clone(), value.clone());
            added += 1;
        }
        self.applied = self.applied.saturating_add(added as u64);
        added
    }

    #[must_use]
    pub fn get(&self, material_id: &str) -> Option<&MaterialOverride> {
        self.overrides.get(material_id)
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.overrides.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.overrides.is_empty()
    }

    /// Forma de fio do `overrides.state` (`materialId → override`).
    #[must_use]
    pub fn state_value(&self) -> Value {
        let mut object = Map::new();
        for (material_id, override_) in &self.overrides {
            object.insert(material_id.clone(), serde_json::to_value(override_).unwrap_or(Value::Null));
        }
        Value::Object(object)
    }

    /// Cópia do mapa para o espelho de cena (`Dispatch::sync_overrides`). O store continua sendo
    /// o dono único (`M2`); o estado só lê.
    #[must_use]
    pub fn snapshot_map(&self) -> BTreeMap<String, MaterialOverride> {
        self.overrides.clone()
    }

    /// Mensagem completa `overrides.state` (o `seq`/`id` são do envelope que o chamador monta).
    #[must_use]
    pub fn state_message(&self) -> Value {
        json!({ "t": "overrides.state", "overrides": self.state_value() })
    }

    #[must_use]
    pub fn applied_count(&self) -> u64 {
        self.applied
    }

    #[must_use]
    pub fn rejected_count(&self) -> u64 {
        self.rejected
    }

    pub fn reject(&mut self) {
        self.rejected = self.rejected.saturating_add(1);
    }
}

fn validate_material_id(material_id: &str) -> Result<(), ProtocolError> {
    if material_id.is_empty() || material_id.chars().count() > MAX_MATERIAL_ID_CHARS {
        return Err(ProtocolError::bad_request(format!(
            "overrides materialId must be 1..={MAX_MATERIAL_ID_CHARS} characters"
        )));
    }
    if material_id.chars().any(|ch| ch.is_control() || ch == '\0') {
        return Err(ProtocolError::bad_request("overrides materialId has a control character"));
    }
    Ok(())
}

/// Valida e decodifica `ViewMaterialOverride`/`RenderMaterialOverride` sem clamp.
pub fn parse_override(raw: &Value) -> Result<MaterialOverride, ProtocolError> {
    let object = raw.as_object().ok_or_else(|| ProtocolError::bad_request("override must be an object"))?;
    for key in object.keys() {
        match key.as_str() {
            "color" | "opacity" | "gloss" | "textureMapping" | "params" => {}
            other => return Err(ProtocolError::bad_request(format!("override has unknown field {other:?}"))),
        }
    }
    if let Some(color) = object.get("color") {
        let Some(color) = color.as_str() else {
            return Err(ProtocolError::bad_request("override.color must be a #rrggbb string"));
        };
        if !is_hex_color(color) {
            return Err(ProtocolError::bad_request("override.color must be #rrggbb"));
        }
    }
    for field in ["opacity", "gloss"] {
        if let Some(value) = object.get(field) {
            let Some(number) = value.as_f64() else {
                return Err(ProtocolError::bad_request(format!("override.{field} must be a number in 0..=1")));
            };
            if !number.is_finite() || !(0.0..=1.0).contains(&number) {
                return Err(ProtocolError::bad_request(format!("override.{field} outside 0..=1")));
            }
        }
    }
    if let Some(params) = object.get("params") {
        let Some(params) = params.as_object() else {
            return Err(ProtocolError::bad_request("override.params must be an object"));
        };
        if params.len() > MAX_PARAMS {
            return Err(ProtocolError::bad_request(format!("override.params above {MAX_PARAMS} entries")));
        }
        for (key, value) in params {
            if key.is_empty() || key.chars().count() > MAX_PARAM_KEY_CHARS {
                return Err(ProtocolError::bad_request("override.params key is empty or too long"));
            }
            let valid = match value {
                Value::Bool(_) => true,
                Value::Number(number) => number.as_f64().is_some_and(f64::is_finite),
                Value::String(text) => text.chars().count() <= MAX_PARAM_STRING_CHARS,
                _ => false,
            };
            if !valid {
                return Err(ProtocolError::bad_request(format!("override.params.{key} must be a finite scalar")));
            }
        }
    }
    if let Some(mapping) = object.get("textureMapping") {
        let Some(mapping) = mapping.as_object() else {
            return Err(ProtocolError::bad_request("override.textureMapping must be an object"));
        };
        for key in mapping.keys() {
            if !matches!(key.as_str(), "scaleMeters" | "rotationDeg" | "offsetMeters" | "repeat") {
                return Err(ProtocolError::bad_request(format!("override.textureMapping has unknown field {key:?}")));
            }
        }
        if let Some(scale) = mapping.get("scaleMeters").and_then(Value::as_f64) {
            if !scale.is_finite() || scale <= 0.0 {
                return Err(ProtocolError::bad_request("override.textureMapping.scaleMeters must be > 0"));
            }
        }
        if let Some(rotation) = mapping.get("rotationDeg").and_then(Value::as_f64) {
            if !rotation.is_finite() {
                return Err(ProtocolError::bad_request("override.textureMapping.rotationDeg must be finite"));
            }
        }
        if let Some(offset) = mapping.get("offsetMeters") {
            let Some(offset) = offset.as_array() else {
                return Err(ProtocolError::bad_request("override.textureMapping.offsetMeters must be [x,y]"));
            };
            if offset.len() != 2 || offset.iter().any(|value| !value.as_f64().is_some_and(f64::is_finite)) {
                return Err(ProtocolError::bad_request("override.textureMapping.offsetMeters must be [x,y]"));
            }
        }
        if let Some(repeat) = mapping.get("repeat") {
            if !repeat.is_boolean() {
                return Err(ProtocolError::bad_request("override.textureMapping.repeat must be a bool"));
            }
        }
    }
    serde_json::from_value(raw.clone()).map_err(|error| ProtocolError::bad_request(format!("override: {error}")))
}

fn is_hex_color(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(u8::is_ascii_hexdigit)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn override_valido_entra_e_clear_e_idempotente() {
        let mut store = OverrideStore::new();
        let change = store.set("m_concreto", &json!({"color": "#d8d4ca", "gloss": 0.5, "opacity": 1.0})).unwrap();
        assert!(matches!(change, OverrideChange::Set { replaced: false, .. }));
        assert_eq!(store.len(), 1);
        assert_eq!(store.get("m_concreto").unwrap().color.as_deref(), Some("#d8d4ca"));

        let change = store.clear("m_concreto").unwrap();
        assert!(matches!(change, OverrideChange::Cleared { existed: true, .. }));
        assert!(matches!(store.clear("m_concreto").unwrap(), OverrideChange::Cleared { existed: false, .. }));
        assert!(store.is_empty());
    }

    #[test]
    fn override_invalido_e_bad_request_e_nao_substitui() {
        let mut store = OverrideStore::new();
        store.set("m1", &json!({"color": "#112233"})).unwrap();
        for bad in [
            json!({"color": "vermelho"}),
            json!({"opacity": 2}),
            json!({"gloss": -0.1}),
            json!({"shader": "x"}),
            json!({"params": {"a": {"b": 1}}}),
            json!({"params": {"a": true}, "textureMapping": {"scaleMeters": 0}}),
        ] {
            let error = store.set("m1", &bad).expect_err("override inválido");
            assert_eq!(error.code, render_protocol::ErrorCode::BadRequest, "{bad}");
        }
        assert_eq!(store.get("m1").unwrap().color.as_deref(), Some("#112233"));
        assert_eq!(store.applied_count(), 1);
        assert_eq!(store.rejected_count(), 6, "cada recusa é contada e o store não muda");
    }

    #[test]
    fn state_e_replace_e_valida_cada_material() {
        let mut store = OverrideStore::new();
        store.replace_state(&json!({"m1": {"color": "#abcdef"}, "m2": {"opacity": 0.5}})).unwrap();
        assert_eq!(store.len(), 2);
        let state = store.state_value();
        assert_eq!(state["m1"]["color"], "#abcdef");
        assert_eq!(state["m2"]["opacity"], 0.5);
        assert!(store.replace_state(&json!({"m3": {"color": "nope"}})).is_err());
        assert_eq!(store.len(), 2, "estado inválido não é aplicado parcialmente");
    }
}
