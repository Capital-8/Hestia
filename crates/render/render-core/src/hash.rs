//! Hashes e JSON canônico.
//!
//! | Hash | Algoritmo | Fonte |
//! |---|---|---|
//! | malha | BLAKE3 sobre o fluxo `HSM1` | `CONTRATO-CENA §5.1` |
//! | textura/arquivo | BLAKE3 dos bytes | `CONTRATO-CENA §5.2` |
//! | cena | SHA-256 do manifesto `HSC1` | `CONTRATO-CENA §5.3` |
//! | settings | BLAKE3 do JSON canônico | `CONTRATO-CENA §5.4` |
//!
//! ## Regras de canonicidade (as mesmas que o TS de F1.5 precisa implementar)
//!
//! - objeto: chaves ordenadas por **bytes UTF-8** (lexicográfico), sem espaço;
//! - número: forma do `Number::toString` do ECMAScript — `1.0` e `1` produzem `1`; `1e21` produz
//!   `1e+21`; `1e-7` produz `1e-7`; fora esses extremos, decimal mais curto que reconstrói o `f64`;
//! - string: escape JSON mínimo (`\"`, `\\`, controles), UTF-8 preservado;
//! - array: ordem preservada.
//!
//! O manifesto `HSC1` usa **bits** de `f32` em hex (`to_bits`), nunca impressão decimal de float:
//! é a regra explícita de `§5.3` para `canonical16` e evita divergência entre plataformas.
//!
//! ## Gramática fixa do manifesto `HSC1` (`§5.3`)
//!
//! O texto é a concatenação exata abaixo (UTF-8), sem espaços e sem newline final extra:
//!
//! ```text
//! "HSC1\n"
//! entidades ordenadas por id (bytes UTF-8), cada uma:
//!   <id>\n<kind>\n<levelId|"">\n<canonical16(transform)>\n<"1"|"0">\n
//!   <mesh.hash|"null">\n<materialIds ordenados, unidos por ",">\n
//! materiais ordenados por id, cada um:
//!   <id>\n<color>\n<gloss>\n<opacity>\n<metalness>\n<alphaMode>\n<"1"|"0">\n
//!   <normalScale>\n<"slot:textureId" ordenados, unidos por ",">\n
//!   <scaleMeters>:<rotationDeg>:<offsetX>:<offsetY>:<"1"|"0">\n
//!   [opcionais, 1.3, só se presentes, cada linha começa com U+0001:
//!    \u{1}emissive\n<color>\n<intensity>\n  e  \u{1}alphaCutoff\n<cutoff>\n]
//! texturas ordenadas por id, cada uma: <id>\n<hash>\n<colorSpace>\n
//!   [+ "normalConvention\ndx\n" só com dx]
//! terreno: <entityId|"null">\n<meshHash|"null">\n<color>\n<roughness>\n
//! luzes ordenadas por id (1.3), só se houver: id, kind, x,y,z, direção, cor, intensidade, unidade,
//!   range, cones, width, height, castShadow, ies — um campo por linha, `null` para ausentes;
//!   `ies` presente = `s:<caminho escapado>`.
//! ```
//!
//! **Campos de texto são escapados** com `\\`, `\n`, `\r`, `\t`, `\,` e `\uXXXX` para os demais
//! controles C0/DEL. Sem isso, `id = "a", kind = "b\nc"` e `id = "a\nb", kind = "c"` colidiriam no
//! mesmo `sceneHash` (o `\n` é o separador do manifesto). A gramática é parte do contrato de
//! paridade com o TS de F1.5: mudar separador, escape ou ordem é mudança de versão do hash.
//! `canonical16` e os `f32` usam 8 dígitos hex minúsculos de `to_bits()`; listas usam `,` como
//! separador (por isso a vírgula é escapada nos textos que entram em lista).

use crate::params::{BLAKE3_PREFIX, MESH_HASH_VERSION, SCENE_HASH_ALGO};
use crate::scene::{MeshGroup, MeshParts, NormalConvention, SceneHash, SceneLight, SceneMaterial, SceneSnapshot, TextureMapping};
use crate::settings::RenderSettings;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

/// BLAKE3 cru (32 bytes).
#[must_use]
pub fn blake3_bytes(bytes: &[u8]) -> [u8; 32] {
    *blake3::hash(bytes).as_bytes()
}

/// BLAKE3 hexadecimal (sem prefixo).
#[must_use]
pub fn blake3_hex(bytes: &[u8]) -> String {
    blake3::hash(bytes).to_hex().to_string()
}

/// BLAKE3 no formato do fio: `blake3:<hex>`.
#[must_use]
pub fn blake3_tagged(bytes: &[u8]) -> String {
    format!("{BLAKE3_PREFIX}{}", blake3_hex(bytes))
}

/// SHA-256 hexadecimal (sem prefixo), como o `sceneSha256` do BENCHMARK.
#[must_use]
pub fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for byte in digest {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

/// Hash dos **bytes do arquivo** de textura (`§5.2`), não dos pixels decodificados.
#[must_use]
pub fn texture_hash(bytes: &[u8]) -> String {
    blake3_tagged(bytes)
}

/// Hash do arquivo final de um job (`§5.4`).
#[must_use]
pub fn file_hash(bytes: &[u8]) -> String {
    blake3_tagged(bytes)
}

// ---------------------------------------------------------------------------
// JSON canônico
// ---------------------------------------------------------------------------

/// Serializa um `Value` de forma canônica (ver regras no cabeçalho do módulo).
#[must_use]
pub fn canonical_json(value: &Value) -> String {
    let mut out = String::new();
    write_canonical(value, &mut out);
    out
}

/// Decodifica e recanonicaliza uma string JSON — é o teste de paridade `1` × `1.0` e ordem de chaves.
pub fn canonicalize_str(raw: &str) -> Result<String, serde_json::Error> {
    let value: Value = serde_json::from_str(raw)?;
    Ok(canonical_json(&value))
}

fn write_canonical(value: &Value, out: &mut String) {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(true) => out.push_str("true"),
        Value::Bool(false) => out.push_str("false"),
        Value::Number(number) => out.push_str(&canonical_number_value(number)),
        Value::String(text) => out.push_str(&serde_json::to_string(text).expect("string JSON sempre serializa")),
        Value::Array(items) => {
            out.push('[');
            for (index, item) in items.iter().enumerate() {
                if index > 0 {
                    out.push(',');
                }
                write_canonical(item, out);
            }
            out.push(']');
        }
        Value::Object(map) => write_canonical_object(map, out),
    }
}

fn write_canonical_object(map: &Map<String, Value>, out: &mut String) {
    let mut keys: Vec<&String> = map.keys().collect();
    keys.sort_by(|a, b| a.as_bytes().cmp(b.as_bytes()));
    out.push('{');
    for (index, key) in keys.into_iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str(&serde_json::to_string(key).expect("chave JSON sempre serializa"));
        out.push(':');
        write_canonical(&map[key], out);
    }
    out.push('}');
}

fn canonical_number_value(number: &serde_json::Number) -> String {
    if let Some(value) = number.as_i64() {
        return value.to_string();
    }
    if let Some(value) = number.as_u64() {
        return value.to_string();
    }
    number.as_f64().map_or_else(|| number.to_string(), canonical_number)
}

/// Forma canônica de um `f64`, compatível com `JSON.stringify` do ECMAScript.
#[must_use]
pub fn canonical_number(value: f64) -> String {
    if !value.is_finite() {
        // Não há NaN/Inf em JSON; a validação recusa antes de chegar aqui. `null` mantém o
        // canonicalizador total e determinístico.
        return "null".to_owned();
    }
    if value == 0.0 {
        return "0".to_owned(); // cobre −0.0
    }
    let abs = value.abs();
    if !(1e-6..1e21).contains(&abs) {
        let formatted = format!("{value:e}");
        return with_js_exponent_sign(&formatted);
    }
    format!("{value}")
}

fn with_js_exponent_sign(formatted: &str) -> String {
    let Some((mantissa, exponent)) = formatted.split_once('e') else {
        return formatted.to_owned();
    };
    if exponent.starts_with('-') {
        format!("{mantissa}e{exponent}")
    } else {
        format!("{mantissa}e+{exponent}")
    }
}

// ---------------------------------------------------------------------------
// Malha — HSM1
// ---------------------------------------------------------------------------

/// Hash de malha `§5.1`: BLAKE3 do fluxo canônico `HSM1` (`blake3:<hex>`).
///
/// Inline e blob produzem o **mesmo** hash porque o fluxo é montado a partir dos arrays; o blob só
/// muda o transporte.
#[must_use]
pub fn mesh_hash(parts: &MeshParts<'_>) -> String {
    let mut out = Vec::with_capacity(64 + parts.positions.len() * 4);
    out.extend_from_slice(b"HSM1");
    put_u32(&mut out, MESH_HASH_VERSION);
    put_u32(&mut out, parts.vertex_count);
    put_u32(&mut out, parts.index_count);
    let has_normals = !parts.normals.is_empty();
    let has_uvs = !parts.uvs.is_empty();
    let has_groups = !parts.groups.is_empty();
    let mut flags = 0_u32;
    if has_normals {
        flags |= 1;
    }
    if has_uvs {
        flags |= 1 << 1;
    }
    if has_groups {
        flags |= 1 << 2;
    }
    put_u32(&mut out, flags);
    put_u32(&mut out, parts.groups.len() as u32);
    put_u32(&mut out, 0); // indexType = u32
    put_u32(&mut out, 0); // reserved
    for position in parts.positions {
        put_f32(&mut out, *position);
    }
    if has_normals {
        for normal in parts.normals {
            put_f32(&mut out, *normal);
        }
    }
    if has_uvs {
        for uv in parts.uvs {
            put_f32(&mut out, *uv);
        }
    }
    for index in parts.indices {
        put_u32(&mut out, *index);
    }
    for group in parts.groups {
        write_group(&mut out, group);
    }
    blake3_tagged(&out)
}

fn write_group(out: &mut Vec<u8>, group: &MeshGroup) {
    put_u32(out, group.start);
    put_u32(out, group.count);
    let material = group.material_id.as_deref().unwrap_or_default().as_bytes();
    // `materialIdLen` é u16 no contrato; ids são validados a ≤ 128 caracteres antes do hash.
    put_u16(out, material.len() as u16);
    out.extend_from_slice(material);
    let record_len = 4 + 4 + 2 + material.len();
    let padding = (4 - (record_len % 4)) % 4;
    out.extend(std::iter::repeat_n(0_u8, padding));
}

fn put_u16(out: &mut Vec<u8>, value: u16) {
    out.extend_from_slice(&value.to_le_bytes());
}

fn put_u32(out: &mut Vec<u8>, value: u32) {
    out.extend_from_slice(&value.to_le_bytes());
}

fn put_f32(out: &mut Vec<u8>, value: f32) {
    out.extend_from_slice(&value.to_bits().to_le_bytes());
}

// ---------------------------------------------------------------------------
// Cena — HSC1
// ---------------------------------------------------------------------------

/// Hash de conteúdo da cena (`§5.3`), hexadecimal (sem prefixo).
///
/// Exclui `revision`, `projectId`, `projectName`, `camera`, `overrides` e settings.
#[must_use]
pub fn scene_hash(snapshot: &SceneSnapshot) -> String {
    sha256_hex(scene_manifest(snapshot).as_bytes())
}

/// `sceneHash` no formato do snapshot.
#[must_use]
pub fn scene_hash_field(snapshot: &SceneSnapshot) -> SceneHash {
    SceneHash {
        algo: SCENE_HASH_ALGO.to_owned(),
        value: scene_hash(snapshot),
    }
}

/// Manifesto textual conferível (útil em debug e no teste de paridade).
///
/// A gramática exata (separadores, ordem e escape) está documentada no cabeçalho do módulo; é
/// **normativa** para a paridade com o TS de F1.5, não um detalhe de implementação.
#[must_use]
pub fn scene_manifest(snapshot: &SceneSnapshot) -> String {
    let mut out = String::from("HSC1\n");

    let mut entities: Vec<_> = snapshot.entities.iter().collect();
    entities.sort_by(|a, b| a.id.as_bytes().cmp(b.id.as_bytes()));
    for entity in entities {
        write_field(&mut out, &entity.id);
        out.push('\n');
        write_field(&mut out, &entity.kind);
        out.push('\n');
        write_field(&mut out, entity.level_id.as_deref().unwrap_or(""));
        out.push('\n');
        out.push_str(&canonical16(&entity.transform.0));
        out.push('\n');
        out.push(if entity.visible { '1' } else { '0' });
        out.push('\n');
        write_field(&mut out, entity.mesh.as_ref().map_or("null", |m| m.hash.as_str()));
        out.push('\n');
        let mut material_ids: Vec<String> = entity
            .material_ids
            .iter()
            .map(|id| {
                let mut escaped = String::new();
                write_field(&mut escaped, id);
                escaped
            })
            .collect();
        material_ids.sort_unstable();
        out.push_str(&material_ids.join(","));
        out.push('\n');
    }

    let mut materials: Vec<&SceneMaterial> = snapshot.materials.iter().collect();
    materials.sort_by(|a, b| a.id.as_bytes().cmp(b.id.as_bytes()));
    for material in materials {
        out.push_str(&canonical_material(material));
    }

    let mut textures: Vec<_> = snapshot.textures.iter().collect();
    textures.sort_by(|a, b| a.id.as_bytes().cmp(b.id.as_bytes()));
    for texture in textures {
        write_field(&mut out, &texture.id);
        out.push('\n');
        write_field(&mut out, &texture.hash);
        out.push('\n');
        write_field(&mut out, texture.color_space.as_str());
        out.push('\n');
        // Só `dx` entra no canônico (o default `gl` fica de fora): cenas sem o campo mantêm o hash de antes.
        if texture.normal_convention != NormalConvention::Gl {
            write_field(&mut out, "normalConvention");
            out.push('\n');
            write_field(&mut out, texture.normal_convention.as_str());
            out.push('\n');
        }
    }

    out.push_str(&canonical_terrain(snapshot));

    let mut lights: Vec<&SceneLight> = snapshot.lights.iter().collect();
    lights.sort_by(|a, b| a.id.as_bytes().cmp(b.id.as_bytes()));
    for light in lights {
        out.push_str(&canonical_light(light));
    }

    out
}

/// Escreve um campo textual com escape sem ambiguidade (`\`, `\n`, `\r`, `\t`, `\,`, C0/DEL).
///
/// O escape é normativo para o `HSC1`: sem ele, um `\n` dentro de `id`/`kind`/`materialId` mudaria
/// a segmentação do manifesto e permitiria colisão de `sceneHash`.
fn write_field(out: &mut String, value: &str) {
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            ',' => out.push_str("\\,"),
            c if (c as u32) < 0x20 || c == '\u{7f}' => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
}

fn canonical16(values: &[f32; 16]) -> String {
    let mut parts = Vec::with_capacity(16);
    for value in values {
        parts.push(format!("{:08x}", value.to_bits()));
    }
    parts.join(",")
}

fn f32_hex(value: f32) -> String {
    format!("{:08x}", value.to_bits())
}

fn canonical_texture_mapping(mapping: &TextureMapping) -> String {
    format!(
        "{}:{}:{}:{}:{}",
        f32_hex(mapping.scale_meters),
        f32_hex(mapping.rotation_deg),
        f32_hex(mapping.offset_meters[0]),
        f32_hex(mapping.offset_meters[1]),
        if mapping.repeat { '1' } else { '0' }
    )
}

fn canonical_material(material: &SceneMaterial) -> String {
    let mut textures: Vec<String> = material
        .textures
        .iter()
        .map(|texture| {
            let mut escaped = String::new();
            write_field(&mut escaped, &texture.texture_id);
            format!("{}:{}", texture.slot.as_str(), escaped)
        })
        .collect();
    textures.sort_unstable();
    let mut out = String::new();
    write_field(&mut out, &material.id);
    out.push('\n');
    write_field(&mut out, &material.color);
    out.push('\n');
    out.push_str(&f32_hex(material.gloss));
    out.push('\n');
    out.push_str(&f32_hex(material.opacity));
    out.push('\n');
    out.push_str(&f32_hex(material.metalness));
    out.push('\n');
    out.push_str(material.alpha_mode.as_str());
    out.push('\n');
    out.push(if material.double_sided { '1' } else { '0' });
    out.push('\n');
    out.push_str(&f32_hex(material.normal_scale));
    out.push('\n');
    out.push_str(&textures.join(","));
    out.push('\n');
    out.push_str(&canonical_texture_mapping(&material.texture_mapping));
    out.push('\n');
    // 1.3: linhas extras só quando o campo existe; material sem emissivo/alphaCutoff mantém o hash de antes.
    // A linha começa com U+0001, que `write_field` nunca produz (C0 é escapado): não colide com o id do
    // material seguinte (gramática sem ambiguidade). spec: CONTRATO-CENA §5.3
    if let Some(emissive) = &material.emissive {
        out.push_str("\u{1}emissive\n");
        write_field(&mut out, &emissive.color);
        out.push('\n');
        out.push_str(&f32_hex(emissive.intensity));
        out.push('\n');
    }
    if let Some(cutoff) = material.alpha_cutoff {
        out.push_str("\u{1}alphaCutoff\n");
        out.push_str(&f32_hex(cutoff));
        out.push('\n');
    }
    // W55: sheen, anisotropia e altura entram no manifesto só quando presentes (mesma regra do 1.3).
    if let Some(sheen) = &material.sheen {
        out.push_str("\u{1}sheen\n");
        write_field(&mut out, &sheen.color);
        out.push('\n');
        out.push_str(&f32_hex(sheen.roughness));
        out.push('\n');
        out.push_str(&f32_hex(sheen.intensity));
        out.push('\n');
    }
    if let Some(anisotropy) = &material.anisotropy {
        out.push_str("\u{1}anisotropy\n");
        out.push_str(&f32_hex(anisotropy.strength));
        out.push('\n');
        out.push_str(&f32_hex(anisotropy.rotation_deg));
        out.push('\n');
    }
    if let Some(height_scale) = material.height_scale {
        out.push_str("\u{1}heightScale\n");
        out.push_str(&f32_hex(height_scale));
        out.push('\n');
    }
    // 0.2.9: óptica de meio entra no manifesto só quando presente (material de antes mantém o hash).
    if let Some(optics) = &material.optics {
        out.push_str("\u{1}optics\n");
        out.push_str(&f32_hex(optics.diffuse_transmission));
        out.push('\n');
        if let Some(absorption) = &optics.absorption {
            out.push_str("a\n");
            write_field(&mut out, &absorption.color);
            out.push('\n');
            out.push_str(&f32_hex(absorption.distance));
            out.push('\n');
        }
        if let Some(ripple) = &optics.ripple {
            out.push_str("r\n");
            out.push_str(&f32_hex(ripple.amplitude));
            out.push('\n');
            out.push_str(&f32_hex(ripple.wavelength));
            out.push('\n');
            out.push_str(&f32_hex(ripple.phase));
            out.push('\n');
        }
    }
    out
}

fn canonical_terrain(snapshot: &SceneSnapshot) -> String {
    let terrain = &snapshot.terrain;
    let mut out = String::new();
    write_field(&mut out, terrain.entity_id.as_deref().unwrap_or("null"));
    out.push('\n');
    write_field(&mut out, terrain.mesh_hash.as_deref().unwrap_or("null"));
    out.push('\n');
    write_field(&mut out, &terrain.plane_fallback.color);
    out.push('\n');
    out.push_str(&f32_hex(terrain.plane_fallback.roughness));
    out.push('\n');
    out
}

fn canonical_light(light: &SceneLight) -> String {
    let direction = light
        .direction
        .map_or_else(|| "null".to_owned(), |d| format!("{},{},{}", f32_hex(d.x), f32_hex(d.y), f32_hex(d.z)));
    let mut out = String::new();
    write_field(&mut out, &light.id);
    out.push('\n');
    write_field(&mut out, light.kind.as_str());
    out.push('\n');
    out.push_str(&format!(
        "{},{},{}\n",
        f32_hex(light.position.x),
        f32_hex(light.position.y),
        f32_hex(light.position.z)
    ));
    out.push_str(&direction);
    out.push('\n');
    write_field(&mut out, &light.color);
    out.push('\n');
    out.push_str(&f32_hex(light.intensity));
    out.push('\n');
    write_field(&mut out, &light.unit);
    out.push('\n');
    out.push_str(&light.range.map_or_else(|| "null".to_owned(), f32_hex));
    out.push('\n');
    out.push_str(&light.inner_cone_deg.map_or_else(|| "null".to_owned(), f32_hex));
    out.push('\n');
    out.push_str(&light.outer_cone_deg.map_or_else(|| "null".to_owned(), f32_hex));
    out.push('\n');
    out.push_str(&light.width.map_or_else(|| "null".to_owned(), f32_hex));
    out.push('\n');
    out.push_str(&light.height.map_or_else(|| "null".to_owned(), f32_hex));
    out.push('\n');
    out.push(if light.cast_shadow { '1' } else { '0' });
    out.push('\n');
    // `ies` (1.3, reservado): `null` = ausente; presente = `s:` + caminho escapado (sem colisão com `null`).
    match &light.ies {
        Some(path) => {
            out.push_str("s:");
            write_field(&mut out, path);
            out.push('\n');
        }
        None => out.push_str("null\n"),
    }
    if let Some(preset) = light.ies_profile {
        out.push_str("iesProfile:");
        out.push_str(preset.as_str());
        out.push('\n');
    }
    if let Some(ies_data) = &light.ies_data {
        out.push_str("iesData:");
        write_field(&mut out, ies_data);
        out.push('\n');
    }
    if let Some(visible) = light.visible_lamp {
        out.push_str(if visible { "visibleLamp:1\n" } else { "visibleLamp:0\n" });
    }
    if let Some(radius) = light.lamp_radius {
        out.push_str("lampRadius:");
        out.push_str(&f32_hex(radius));
        out.push('\n');
    }
    if let Some(diffuser_color) = &light.diffuser_color {
        out.push_str("diffuserColor:");
        write_field(&mut out, diffuser_color);
        out.push('\n');
    }
    out
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/// `settingsHash` (`§5.4`): BLAKE3 do JSON canônico do objeto **completo**, `blake3:<hex>`.
#[must_use]
pub fn settings_hash(settings: &RenderSettings) -> String {
    blake3_tagged(settings.to_canonical_string().as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numero_canonico_igual_ao_js() {
        assert_eq!(canonical_number(1.0), "1");
        assert_eq!(canonical_number(1.5), "1.5");
        assert_eq!(canonical_number(0.1), "0.1");
        assert_eq!(canonical_number(0.000_001), "0.000001");
        assert_eq!(canonical_number(0.000_000_1), "1e-7");
        assert_eq!(canonical_number(1e21), "1e+21");
        assert_eq!(canonical_number(-0.0), "0");
        assert_eq!(canonical_number(f64::NAN), "null");
    }

    #[test]
    fn objeto_canonico_ordena_chaves_e_ignora_forma_do_numero() {
        let a = canonicalize_str(r#"{"b":1.0,"a":2}"#).unwrap();
        let b = canonicalize_str(r#"{"a":2,"b":1}"#).unwrap();
        assert_eq!(a, b);
        assert_eq!(a, r#"{"a":2,"b":1}"#);
    }
}
