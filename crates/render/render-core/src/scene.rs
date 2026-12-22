//! Cena do renderizador: formas de `CONTRATO-CENA §3` em tipos Rust.
//!
//! O fio é **camelCase**; o Rust usa **snake_case** e converte na borda (`SCHEMAS §0.3`). Campos
//! desconhecidos são ignorados (`SCHEMAS §1.3`: aditivo), campos obrigatórios ausentes são erro de
//! decodificação — não há preenchimento silencioso de `transform`, `visible` ou `id`.
//!
//! Nada aqui valida faixas: `validate` é o único lugar de recusa (sem clamp, `CONTRATO-CENA §7.2`).
//! Hash também não é conferido na decodificação: a integridade do BLAKE3 é verificada no canal de
//! blob (`§5.1`, F1.4), porque a fixture de contrato carrega hash zero de propósito.

use crate::camera::Camera;
use crate::math::{Mat4, Vec3};
use crate::params::{BLAKE3_PREFIX, SCENE_CONTRACT_MAJOR, SCENE_HASH_ALGO};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::collections::BTreeMap;

fn one() -> f32 {
    1.0
}

/// `RenderSceneSnapshot` (`CONTRATO-CENA §3.1`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneSnapshot {
    pub contract: String,
    pub project_id: String,
    #[serde(default)]
    pub project_name: String,
    pub revision: u64,
    pub units: SceneUnits,
    pub axes: SceneAxes,
    pub scene_hash: SceneHash,
    pub entities: Vec<SceneEntity>,
    #[serde(default)]
    pub materials: Vec<SceneMaterial>,
    #[serde(default)]
    pub textures: Vec<SceneTexture>,
    #[serde(default)]
    pub lights: Vec<SceneLight>,
    pub camera: Camera,
    pub terrain: Terrain,
    #[serde(default)]
    pub visibility: Visibility,
    #[serde(default)]
    pub overrides: BTreeMap<String, MaterialOverride>,
}

impl SceneSnapshot {
    /// Major do `contract` declarado (`render-scene/1.2` → `1`).
    #[must_use]
    pub fn contract_major(&self) -> Option<u32> {
        self.contract.strip_prefix("render-scene/")?.split('.').next()?.parse().ok()
    }

    /// Contrato da v1 (`CONTRATO-CENA §6.1`)? Qualquer minor 1.x: a 1.3 é aditiva sobre a 1.2.
    #[must_use]
    pub fn is_v1_contract(&self) -> bool {
        self.contract_major() == Some(SCENE_CONTRACT_MAJOR)
    }
}

/// Unidades de `§2.1`: metro e radiano, fixos na v1.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SceneUnits {
    pub length: String,
    pub angle: String,
}

impl Default for SceneUnits {
    fn default() -> Self {
        Self {
            length: "m".to_owned(),
            angle: "rad".to_owned(),
        }
    }
}

/// Eixos de `§2.2`: destro, +X leste, +Y norte, +Z cima.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SceneAxes {
    pub up: String,
    pub handedness: String,
    pub east: String,
    pub north: String,
}

impl Default for SceneAxes {
    fn default() -> Self {
        Self {
            up: "z".to_owned(),
            handedness: "right".to_owned(),
            east: "x".to_owned(),
            north: "y".to_owned(),
        }
    }
}

/// Hash de conteúdo da cena (`§5.3`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SceneHash {
    pub algo: String,
    pub value: String,
}

impl SceneHash {
    #[must_use]
    pub fn sha256(value: String) -> Self {
        Self {
            algo: SCENE_HASH_ALGO.to_owned(),
            value,
        }
    }

    #[must_use]
    pub fn is_sha256(&self) -> bool {
        self.algo == SCENE_HASH_ALGO
    }
}

/// Entidade de cena (`§3.2`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneEntity {
    pub id: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub level_id: Option<String>,
    #[serde(default)]
    pub material_ids: Vec<String>,
    pub transform: Mat4,
    #[serde(default)]
    pub mesh: Option<SceneMesh>,
    pub visible: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aabb: Option<[f32; 6]>,
}

impl SceneEntity {
    /// Entidade mínima válida: identidade, sem material, sem malha, visível.
    #[must_use]
    pub fn new(id: impl Into<String>, kind: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            kind: kind.into(),
            name: None,
            level_id: None,
            material_ids: Vec::new(),
            transform: Mat4::IDENTITY,
            mesh: None,
            visible: true,
            aabb: None,
        }
    }

    /// Malha efetiva (inline ou blob já remontado) para o hash.
    #[must_use]
    pub fn mesh_parts(&self) -> Option<MeshParts<'_>> {
        self.mesh.as_ref().map(SceneMesh::parts)
    }
}

/// Topologia da v1 (`§2.3`). Outro valor decodifica como `Unsupported` para a validação recusar com
/// `unsupported` em vez de o parser mentir.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Topology {
    #[default]
    Triangles,
    Unsupported,
}

impl Topology {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Triangles => "triangles",
            Self::Unsupported => "unsupported",
        }
    }
}

impl Serialize for Topology {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for Topology {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Ok(if raw == "triangles" { Self::Triangles } else { Self::Unsupported })
    }
}

/// Malha da entidade (`§3.3`), inline ou binária.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneMesh {
    pub hash: String,
    #[serde(default)]
    pub vertex_count: u32,
    #[serde(default)]
    pub index_count: u32,
    #[serde(default)]
    pub topology: Topology,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub positions: Vec<f32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub normals: Vec<f32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub uvs: Vec<f32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub indices: Vec<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub groups: Vec<MeshGroup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary: Option<MeshBinary>,
    #[serde(default)]
    pub shared: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aabb: Option<[f32; 6]>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub wind_weights: Vec<f32>,
}

impl SceneMesh {
    /// Malha só com hash (`shared: true`), resolvida pelo cache da mensagem/sessão.
    #[must_use]
    pub fn shared(hash: impl Into<String>) -> Self {
        Self {
            hash: hash.into(),
            shared: true,
            ..Self::default()
        }
    }

    /// Arrays + grupos na forma canônica de hash (`§5.1`).
    #[must_use]
    pub fn parts(&self) -> MeshParts<'_> {
        MeshParts {
            vertex_count: self.vertex_count,
            index_count: self.index_count,
            positions: &self.positions,
            normals: &self.normals,
            uvs: &self.uvs,
            indices: &self.indices,
            groups: &self.groups,
        }
    }

    /// Remonta a malha a partir do blob (`§3.3`/`§5.1`), conferindo alinhamento e limites.
    ///
    /// `blob` é o conteúdo **depois** de remontar chunks (`PROTOCOLO §1.5`), ainda sem hash: a
    /// conferência do BLAKE3 vem depois, no canal (F1.4).
    pub fn decode_blob(&self, blob: &[u8]) -> Result<MeshArrays, String> {
        let binary = self.binary.as_ref().ok_or_else(|| "mesh.binary ausente".to_owned())?;
        binary.decode(blob, self.vertex_count, self.index_count)
    }
}

/// Grupo de índices (`§2.3`), com `materialId` nulo quando o host não sabe o material.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshGroup {
    pub start: u32,
    pub count: u32,
    #[serde(default)]
    pub material_id: Option<String>,
}

/// Layout binário de uma malha (`§3.3`). Offsets em **bytes**, alinhados a 16 (C11).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshBinary {
    pub blob_id: u64,
    pub byte_length: u64,
    pub layout: BinaryLayout,
}

/// Um atributo do blob. `type` é declarado no fio e conferido contra o esperado do campo.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct BinaryAttribute {
    pub offset: u64,
    #[serde(rename = "type", default)]
    pub kind: String,
}

/// Layout dos arrays dentro do blob (`§3.3`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct BinaryLayout {
    #[serde(default)]
    pub positions: Option<BinaryAttribute>,
    #[serde(default)]
    pub normals: Option<BinaryAttribute>,
    #[serde(default)]
    pub uvs: Option<BinaryAttribute>,
    #[serde(default)]
    pub indices: Option<BinaryAttribute>,
}

impl BinaryLayout {
    /// Atributos declarados, na ordem canônica do fluxo de hash.
    #[must_use]
    pub fn attributes(&self) -> [(MeshAttribute, Option<&BinaryAttribute>); 4] {
        [
            (MeshAttribute::Positions, self.positions.as_ref()),
            (MeshAttribute::Normals, self.normals.as_ref()),
            (MeshAttribute::Uvs, self.uvs.as_ref()),
            (MeshAttribute::Indices, self.indices.as_ref()),
        ]
    }
}

/// Atributo de malha e seu tamanho em bytes por elemento.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeshAttribute {
    Positions,
    Normals,
    Uvs,
    Indices,
}

impl MeshAttribute {
    /// Tipo declarado esperado no `layout` (`f32x3`, `f32x2`, `u32`).
    #[must_use]
    pub const fn expected_type(self) -> &'static str {
        match self {
            Self::Positions | Self::Normals => "f32x3",
            Self::Uvs => "f32x2",
            Self::Indices => "u32",
        }
    }

    /// Bytes por elemento (`f32x3` = 12, `f32x2` = 8, `u32` = 4).
    #[must_use]
    pub const fn stride(self) -> u64 {
        match self {
            Self::Positions | Self::Normals => 12,
            Self::Uvs => 8,
            Self::Indices => 4,
        }
    }

    /// Bytes por vértice/índice em `f32` equivalentes, para montar o vetor.
    #[must_use]
    pub const fn components(self) -> usize {
        match self {
            Self::Positions | Self::Normals => 3,
            Self::Uvs => 2,
            Self::Indices => 1,
        }
    }
}

fn read_f32(blob: &[u8], offset: u64, len: usize) -> Result<Vec<f32>, String> {
    let start = usize::try_from(offset).map_err(|_| "offset fora de usize".to_owned())?;
    let end = start.checked_add(len * 4).ok_or_else(|| "offset+len estourou usize".to_owned())?;
    let bytes = blob
        .get(start..end)
        .ok_or_else(|| format!("blob curto: precisa de {end} bytes, tem {}", blob.len()))?;
    Ok(bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect())
}

fn read_u32(blob: &[u8], offset: u64, len: usize) -> Result<Vec<u32>, String> {
    let start = usize::try_from(offset).map_err(|_| "offset fora de usize".to_owned())?;
    let end = start.checked_add(len * 4).ok_or_else(|| "offset+len estourou usize".to_owned())?;
    let bytes = blob
        .get(start..end)
        .ok_or_else(|| format!("blob curto: precisa de {end} bytes, tem {}", blob.len()))?;
    Ok(bytes.chunks_exact(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect())
}

impl MeshBinary {
    /// Offset máximo válido para um atributo de `count` elementos.
    #[must_use]
    pub fn required_len(&self, attribute: MeshAttribute, count: u32) -> u64 {
        attribute.stride() * u64::from(count)
    }

    /// Valida o layout: offset alinhado a 16, sem sobreposição, dentro de `byteLength`.
    pub fn validate_layout(&self, vertex_count: u32, index_count: u32) -> Result<(), String> {
        let mut spans: Vec<(u64, u64, MeshAttribute)> = Vec::new();
        for (attribute, decl) in self.layout.attributes() {
            let Some(decl) = decl else { continue };
            if decl.offset % 16 != 0 {
                return Err(format!("binary.layout.{:?}.offset = {} não é múltiplo de 16 (C11)", attribute, decl.offset));
            }
            if !decl.kind.is_empty() && decl.kind != attribute.expected_type() {
                return Err(format!(
                    "binary.layout.{:?}.type = {:?}, esperado {:?}",
                    attribute,
                    decl.kind,
                    attribute.expected_type()
                ));
            }
            let count = match attribute {
                MeshAttribute::Positions | MeshAttribute::Normals | MeshAttribute::Uvs => vertex_count,
                MeshAttribute::Indices => index_count,
            };
            let len = self.required_len(attribute, count);
            let end = decl
                .offset
                .checked_add(len)
                .ok_or_else(|| format!("binary.layout.{attribute:?} estourou u64"))?;
            if end > self.byte_length {
                return Err(format!(
                    "binary.layout.{attribute:?} termina em {end}, além de byteLength = {}",
                    self.byte_length
                ));
            }
            spans.push((decl.offset, end, attribute));
        }
        spans.sort_by_key(|s| s.0);
        for pair in spans.windows(2) {
            if pair[0].1 > pair[1].0 {
                return Err(format!("binary.layout: {:?} e {:?} se sobrepõem", pair[0].2, pair[1].2));
            }
        }
        if self.layout.positions.is_none() {
            return Err("binary.layout.positions é obrigatório".to_owned());
        }
        if index_count > 0 && self.layout.indices.is_none() {
            return Err("binary.layout.indices é obrigatório quando indexCount > 0".to_owned());
        }
        Ok(())
    }

    /// Decodifica o blob para os arrays do fluxo canônico.
    pub fn decode(&self, blob: &[u8], vertex_count: u32, index_count: u32) -> Result<MeshArrays, String> {
        self.validate_layout(vertex_count, index_count)?;
        let byte_length = usize::try_from(self.byte_length).map_err(|_| "byteLength fora de usize".to_owned())?;
        if blob.len() < byte_length {
            return Err(format!("blob tem {} bytes, byteLength declara {byte_length}", blob.len()));
        }
        let offsets = &self.layout;
        let positions_decl = offsets.positions.as_ref().ok_or_else(|| "positions ausente".to_owned())?;
        let positions = read_f32(blob, positions_decl.offset, vertex_count as usize * 3)?;
        let normals = match &offsets.normals {
            Some(decl) => read_f32(blob, decl.offset, vertex_count as usize * 3)?,
            None => Vec::new(),
        };
        let uvs = match &offsets.uvs {
            Some(decl) => read_f32(blob, decl.offset, vertex_count as usize * 2)?,
            None => Vec::new(),
        };
        let indices = match &offsets.indices {
            Some(decl) => read_u32(blob, decl.offset, index_count as usize)?,
            None => Vec::new(),
        };
        Ok(MeshArrays {
            positions,
            normals,
            uvs,
            indices,
        })
    }
}

/// Arrays remontados de um blob (o que o hash canônico enxerga).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct MeshArrays {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    pub indices: Vec<u32>,
}

impl MeshArrays {
    /// Arrays + grupos, para o hash e o upload.
    #[must_use]
    pub fn parts<'a>(&'a self, groups: &'a [MeshGroup]) -> MeshParts<'a> {
        MeshParts {
            vertex_count: (self.positions.len() / 3) as u32,
            index_count: self.indices.len() as u32,
            positions: &self.positions,
            normals: &self.normals,
            uvs: &self.uvs,
            indices: &self.indices,
            groups,
        }
    }
}

/// Visão canônica da geometria para o hash de `CONTRATO-CENA §5.1`.
#[derive(Debug, Clone, Copy)]
pub struct MeshParts<'a> {
    pub vertex_count: u32,
    pub index_count: u32,
    pub positions: &'a [f32],
    pub normals: &'a [f32],
    pub uvs: &'a [f32],
    pub indices: &'a [u32],
    pub groups: &'a [MeshGroup],
}

/// Canal de textura (`§3.4`). `Metalness`, `Ao` e `Emissive` são da 1.3: aceitos e guardados, o render
/// ainda não os amostra. Slot fora da lista é `Unsupported` (aceito com aviso, nunca recusa a cena).
// spec: CONTRATO-CENA §3.4 (slots metalness/ao/emissive, 1.3)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextureSlot {
    Color,
    Normal,
    Roughness,
    Metalness,
    Ao,
    Emissive,
    /// Mapa de altura do parallax occlusion mapping (W55); canal R, linear.
    Height,
    Unsupported,
}

impl TextureSlot {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Color => "color",
            Self::Normal => "normal",
            Self::Roughness => "roughness",
            Self::Metalness => "metalness",
            Self::Ao => "ao",
            Self::Emissive => "emissive",
            Self::Height => "height",
            Self::Unsupported => "unsupported",
        }
    }

    /// Espaço de cor esperado pelo slot (`§3.5`): cor e emissivo são sRGB; os demais são lineares.
    #[must_use]
    pub const fn expected_color_space(self) -> ColorSpace {
        match self {
            Self::Color | Self::Emissive => ColorSpace::Srgb,
            Self::Normal | Self::Roughness | Self::Metalness | Self::Ao | Self::Height | Self::Unsupported => ColorSpace::Linear,
        }
    }
}

impl Serialize for TextureSlot {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for TextureSlot {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Ok(match raw.as_str() {
            "color" => Self::Color,
            "normal" => Self::Normal,
            "roughness" => Self::Roughness,
            "metalness" => Self::Metalness,
            "ao" => Self::Ao,
            "emissive" => Self::Emissive,
            "height" => Self::Height,
            _ => Self::Unsupported,
        })
    }
}

/// Referência de textura de um material (`§3.4`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialTexture {
    pub slot: TextureSlot,
    pub texture_id: String,
}

/// Mapeamento de textura em metros/graus (`§3.4`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextureMapping {
    #[serde(default = "one")]
    pub scale_meters: f32,
    #[serde(default)]
    pub rotation_deg: f32,
    #[serde(default)]
    pub offset_meters: [f32; 2],
    #[serde(default = "yes")]
    pub repeat: bool,
    /// Anti-repetição estocástica (G-materiais); ausente/false mantém o fio antigo idêntico.
    #[serde(default, skip_serializing_if = "is_false")]
    pub variation: bool,
}

const fn is_false(value: &bool) -> bool {
    !*value
}

pub(crate) fn yes() -> bool {
    true
}

impl Default for TextureMapping {
    fn default() -> Self {
        Self {
            scale_meters: 1.0,
            rotation_deg: 0.0,
            offset_meters: [0.0, 0.0],
            repeat: true,
            variation: false,
        }
    }
}

/// Modo de alpha (`§3.4`). `mask` é v2: o tipo aceita para a validação recusar com motivo.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AlphaMode {
    #[default]
    Opaque,
    Blend,
    Mask,
}

impl AlphaMode {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Opaque => "opaque",
            Self::Blend => "blend",
            Self::Mask => "mask",
        }
    }
}

/// De onde vem a coordenada de textura do material (`§3.4`, W9).
///
/// `world` (padrão) é o mapeamento planar em metros de `textureMapping` (superfícies do projeto e
/// texturas de catálogo). `mesh` usa os `uvs` da malha, em repetições da textura com origem no canto
/// superior esquerdo (`§2.3`): é o caso das texturas embutidas dos blocos. Malha sem `uvs` num material
/// `mesh` cai no fator de cor do material.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UvSource {
    #[default]
    World,
    Mesh,
}

impl UvSource {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::World => "world",
            Self::Mesh => "mesh",
        }
    }
}

/// Material read-only (`§3.4`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneMaterial {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub color: String,
    pub gloss: f32,
    #[serde(default = "one")]
    pub opacity: f32,
    #[serde(default)]
    pub metalness: f32,
    #[serde(default)]
    pub alpha_mode: AlphaMode,
    #[serde(default)]
    pub double_sided: bool,
    #[serde(default = "one")]
    pub normal_scale: f32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub textures: Vec<MaterialTexture>,
    #[serde(default)]
    pub texture_mapping: TextureMapping,
    /// Origem da coordenada de textura (`world` = planar em metros; `mesh` = `uvs` da malha, W9).
    #[serde(default, skip_serializing_if = "is_world_uv")]
    pub uv_source: UvSource,
    /// Emissivo (`§3.4`, 1.3): aceito e guardado; o render ainda não o usa (aviso `feature_parsed_not_rendered`).
    // spec: CONTRATO-CENA §3.4 (emissive = { color, intensity }, 1.3)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub emissive: Option<SceneEmissive>,
    /// Limiar do `alphaMode: mask` (`§3.4`, 1.3). Ausente = 0,5 (`params::ALPHA_CUTOFF_DEFAULT`). O raster ainda usa o limiar
    /// fixo; o valor é guardado e validado (aviso `feature_parsed_not_rendered`).
    // spec: CONTRATO-CENA §3.4 (alphaCutoff, 1.3)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alpha_cutoff: Option<f32>,
    /// Peso do lóbulo de clearcoat em `[0, 1]`; `0` desliga (`SPEC-MATERIAIS-PBR §5.4`).
    // spec: SPEC-MATERIAIS-PBR §5.4 (clearcoat, contrato 1.3)
    #[serde(default, skip_serializing_if = "is_zero_f32")]
    pub clearcoat: f32,
    /// Roughness perceptual do clearcoat (glTF direto, `α = r²`); ausente = 0,005.
    // spec: SPEC-MATERIAIS-PBR §5.4 (clearcoatRoughness, contrato 1.3)
    #[serde(default = "clearcoat_roughness_default", skip_serializing_if = "is_default_clearcoat_roughness")]
    pub clearcoat_roughness: f32,
    /// Peso da translucidez/subsurface em `[0, 1]`; `0` desliga (`SPEC-MATERIAIS-PBR §5.5`).
    // spec: SPEC-MATERIAIS-PBR §5.5 (subsurface, contrato 1.3)
    #[serde(default, skip_serializing_if = "is_zero_f32")]
    pub subsurface: f32,
    /// Lóbulo de tecido/veludo (Charlie + Estevez-Kulla). Ausente = sem sheen (imagem de antes).
    // spec: W55 §1 (sheen aditivo, contrato render-scene/1.3)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sheen: Option<SceneSheen>,
    /// GGX anisotrópico para metal escovado. Ausente = GGX isotrópico (imagem de antes).
    // spec: W55 §1 (anisotropy aditivo, contrato render-scene/1.3)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anisotropy: Option<SceneAnisotropy>,
    /// Altura do parallax em metros (só vale com uma textura no slot `height`). Ausente = sem POM.
    // spec: SPEC-MATERIAIS-PBR §5.6 (escala de displacement), W55 §1
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height_scale: Option<f32>,
    /// Índice de refração dielétrico (aditivo; ausente = 1,5).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ior: Option<f32>,
    /// Óptica de meio translúcido (tecido que difunde a luz, água com absorção e ondulação). Ausente = vidro/película de antes.
    // spec: 0.2.9 materiais-pro §1 (optics aditivo, contrato render-scene/1.3)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub optics: Option<SceneOptics>,
}

/// Óptica de meio translúcido: transmissão difusa (voil), absorção de Beer–Lambert (água) e ondulação da superfície.
// spec: 0.2.9 materiais-pro §1 — todos os campos opcionais; ausentes não mudam imagem nem hash.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneOptics {
    /// Fração `[0, 1]` da luz que atravessa o tecido e sai espalhada (sem ser vidro); `0` = película sem espalhamento.
    #[serde(default, skip_serializing_if = "is_zero_f32")]
    pub diffuse_transmission: f32,
    /// Absorção por profundidade (Beer–Lambert): a cor que sobra depois de `distance` metros dentro do meio.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub absorption: Option<SceneAbsorption>,
    /// Ondulação procedural da superfície (normal perturbada; estática na captura, animável pela fase).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ripple: Option<SceneRipple>,
}

/// Absorção por profundidade: `color` é a transmitância (`#rrggbb` sRGB) depois de `distance` metros.
// spec: 0.2.9 materiais-pro §1 — T(d) = cor^(d / distance) por canal.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneAbsorption {
    /// `#rrggbb` sRGB da luz que sobra depois de `distance`.
    pub color: String,
    /// Metros de percurso dentro do meio em que a transmitância vale `color` (`> 0`).
    pub distance: f32,
}

/// Ondulação da superfície da água (soma de senoides em direções fixas).
// spec: 0.2.9 materiais-pro §1 — amplitude em metros, comprimento de onda em metros, fase em radianos.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneRipple {
    /// Altura máxima da onda (metros, `[0, 0,05]`).
    pub amplitude: f32,
    /// Comprimento de onda dominante (metros); ausente = 0,35.
    #[serde(default = "ripple_wavelength_default")]
    pub wavelength: f32,
    /// Fase (radianos): o parâmetro de animação; a captura usa o valor fixo.
    #[serde(default)]
    pub phase: f32,
}

fn ripple_wavelength_default() -> f32 {
    crate::params::RIPPLE_WAVELENGTH_DEFAULT_M
}

/// Sheen de tecido (`SPEC-MATERIAIS-PBR` estendido, W55): cor, rugosidade e peso.
// spec: W55 §1 — sheen Charlie/Estevez-Kulla com cor e rugosidade próprias.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneSheen {
    /// `#rrggbb` sRGB do lóbulo de sheen.
    pub color: String,
    /// Rugosidade perceptual do sheen (glTF direto, `α = r²`); ausente = 0,5.
    #[serde(default = "sheen_roughness_default")]
    pub roughness: f32,
    /// Peso do lóbulo em `[0, 1]`; ausente = 1.
    #[serde(default = "one")]
    pub intensity: f32,
}

/// Anisotropia do GGX (W55): intensidade e direção no plano tangente.
// spec: W55 §1 — direção no plano tangente (rotação em graus a partir da tangente da malha).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneAnisotropy {
    /// Força em `[0, 1]`: `at = α(1 + força)`, `ab = α(1 − força)`.
    pub strength: f32,
    /// Rotação da direção de anisotropia no plano tangente, em graus; ausente = 0.
    #[serde(default = "anisotropy_rotation_default")]
    pub rotation_deg: f32,
}

fn sheen_roughness_default() -> f32 {
    crate::params::SHEEN_ROUGHNESS_DEFAULT
}

fn anisotropy_rotation_default() -> f32 {
    0.0
}

/// Roughness default do clearcoat (`SPEC-MATERIAIS-PBR §5.4`: 0,005).
// spec: SPEC-MATERIAIS-PBR §5.4 — roughness fixa do brilho do clearcoat (`BRDFlib.glsl:221`).
pub const CLEARCOAT_ROUGHNESS_DEFAULT: f32 = 0.005;

fn is_zero_f32(value: &f32) -> bool {
    *value == 0.0
}

fn clearcoat_roughness_default() -> f32 {
    CLEARCOAT_ROUGHNESS_DEFAULT
}

fn is_default_clearcoat_roughness(value: &f32) -> bool {
    *value == CLEARCOAT_ROUGHNESS_DEFAULT
}

/// Emissivo do material (`§3.4`, 1.3): cor sRGB e multiplicador de intensidade.
// spec: CONTRATO-CENA §3.4 (emissive = { color, intensity }, 1.3)
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneEmissive {
    /// `#rrggbb` sRGB.
    pub color: String,
    /// Multiplicador de `color`; `0` desliga o emissivo.
    pub intensity: f32,
}

impl SceneMaterial {
    /// Material default do renderer (`§2.3`: cinza neutro, roughness 0,8).
    #[must_use]
    pub fn renderer_default() -> Self {
        Self {
            id: String::new(),
            name: None,
            color: "#808080".to_owned(),
            gloss: 0.2,
            opacity: 1.0,
            metalness: 0.0,
            alpha_mode: AlphaMode::Opaque,
            double_sided: false,
            normal_scale: 1.0,
            textures: Vec::new(),
            texture_mapping: TextureMapping::default(),
            uv_source: UvSource::World,
            emissive: None,
            alpha_cutoff: None,
            clearcoat: 0.0,
            clearcoat_roughness: CLEARCOAT_ROUGHNESS_DEFAULT,
            subsurface: 0.0,
            sheen: None,
            anisotropy: None,
            height_scale: None,
            ior: None,
            optics: None,
        }
    }
}

fn is_world_uv(source: &UvSource) -> bool {
    *source == UvSource::World
}

/// Espaço de cor da textura (`§2.4/§3.5`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ColorSpace {
    #[default]
    Srgb,
    Linear,
}

impl ColorSpace {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Srgb => "srgb",
            Self::Linear => "linear",
        }
    }
}

/// Convenção do mapa de normal (`§3.5`). `gl`: +Y = +v (o shader). `dx`: o verde vem invertido
/// (DirectX); o sidecar inverte o canal G no carregamento, antes dos mips. Valor fora de `gl`/`dx` é
/// erro de parse (enum fechado).
// spec: CONTRATO-CENA §3.5 (normalConvention, default gl)
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NormalConvention {
    #[default]
    Gl,
    Dx,
}

impl NormalConvention {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Gl => "gl",
            Self::Dx => "dx",
        }
    }
}

fn is_default_normal_convention(convention: &NormalConvention) -> bool {
    *convention == NormalConvention::Gl
}

/// Textura declarada; os bytes viajam fora do protocolo (`§3.5`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneTexture {
    pub id: String,
    pub mime: String,
    pub hash: String,
    pub uri: String,
    #[serde(default)]
    pub color_space: ColorSpace,
    /// Só faz sentido no slot `normal` (aviso em outro slot). Ausente = `gl`.
    #[serde(default, skip_serializing_if = "is_default_normal_convention")]
    pub normal_convention: NormalConvention,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
}

/// Tipo de luz (`§3.6`, 1.3): `point`, `spot` ou `area`. `directional` é proibido (o sol é setting).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum LightKind {
    #[default]
    Point,
    Spot,
    Area,
    Unsupported,
}

impl LightKind {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Point => "point",
            Self::Spot => "spot",
            Self::Area => "area",
            Self::Unsupported => "unsupported",
        }
    }
}

impl Serialize for LightKind {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for LightKind {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Ok(match raw.as_str() {
            "point" => Self::Point,
            "spot" => Self::Spot,
            "area" => Self::Area,
            _ => Self::Unsupported,
        })
    }
}

/// Perfis fotométricos embutidos para [`SceneLight::ies_profile`] (`G-luminarias`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IesPreset {
    DownlightOpen,
    SpotNarrow,
    WallWasher,
    Diffuse,
}

impl IesPreset {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::DownlightOpen => "downlight_open",
            Self::SpotNarrow => "spot_narrow",
            Self::WallWasher => "wall_washer",
            Self::Diffuse => "diffuse",
        }
    }
}

/// Luz artificial (`§3.6`, 1.3): unidades `cd` (pontual/spot) e `cd/m2` (área), nunca `lm` no fio (`§8.1` da SPEC-ILUMINACAO).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneLight {
    pub id: String,
    pub kind: LightKind,
    #[serde(default)]
    pub position: Vec3,
    #[serde(default)]
    pub direction: Option<Vec3>,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub intensity: f32,
    #[serde(default)]
    pub unit: String,
    #[serde(default)]
    pub range: Option<f32>,
    #[serde(default)]
    pub inner_cone_deg: Option<f32>,
    #[serde(default)]
    pub outer_cone_deg: Option<f32>,
    #[serde(default)]
    pub width: Option<f32>,
    #[serde(default)]
    pub height: Option<f32>,
    #[serde(default)]
    pub cast_shadow: bool,
    /// Perfil IES (`§3.6`, opcional): caminho seguro de arquivo no projeto.
    // spec: CONTRATO-CENA §3.6 (ies opcional, 1.3)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ies: Option<String>,
    /// Perfil IES embutido selecionado na luminária (`G-luminarias`, aditivo).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ies_profile: Option<IesPreset>,
    /// Conteúdo textual LM-63 importado (`G-luminarias`, aditivo).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ies_data: Option<String>,
    /// Mostra a lâmpada/difusor iluminado em HDR quando acesa (`G-luminarias`, aditivo).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub visible_lamp: Option<bool>,
    /// Raio da lâmpada/difusor em metros (`G-luminarias`, aditivo).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lamp_radius: Option<f32>,
    /// Cor sRGB `#rrggbb` do difusor iluminado (`G-luminarias`, aditivo).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub diffuser_color: Option<String>,
}

/// Terreno do projeto (`§3.8`). O **modo** é setting; isto é só a geometria/fallback.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Terrain {
    #[serde(default)]
    pub entity_id: Option<String>,
    #[serde(default)]
    pub mesh_hash: Option<String>,
    #[serde(default)]
    pub plane_fallback: PlaneFallback,
}

/// Parâmetros do plano neutro quando `ground.mode = "plane"` (`§3.8`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaneFallback {
    pub color: String,
    pub roughness: f32,
}

impl Default for PlaneFallback {
    fn default() -> Self {
        Self {
            color: "#9d9c96".to_owned(),
            roughness: 0.95,
        }
    }
}

/// Modo de visibilidade (`§3.9`). `filtered` é v2.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VisibilityMode {
    #[default]
    All,
    Filtered,
}

/// Visibilidade (`§3.9`); na v1 informativa.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Visibility {
    #[serde(default)]
    pub mode: VisibilityMode,
    #[serde(default)]
    pub hidden_levels: Vec<String>,
    #[serde(default)]
    pub hidden_categories: Vec<String>,
}

impl Default for Visibility {
    fn default() -> Self {
        Self {
            mode: VisibilityMode::All,
            hidden_levels: Vec::new(),
            hidden_categories: Vec::new(),
        }
    }
}

/// Override de material (`§3.10`): não altera a cena, só o shading.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialOverride {
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub gloss: Option<f32>,
    #[serde(default)]
    pub opacity: Option<f32>,
    #[serde(default)]
    pub texture_mapping: Option<TextureMapping>,
    #[serde(default)]
    pub params: Option<BTreeMap<String, serde_json::Value>>,
}

/// Delta de cena (`§4.1`): registros completos, `baseRevision` exata.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneDelta {
    pub base_revision: u64,
    pub revision: u64,
    pub ops: Vec<DeltaOp>,
}

/// Operação de delta (`§4.1`). `terrain.update` fica fora: terreno muda por `entity.update`.
///
/// **Política para op ignorada (`§4.1`):** op de feature de fase futura (`visibility.update`) ou
/// desconhecida **não derruba o delta**: ela é preservada em [`DeltaOp::Ignored`] com o nome e o
/// payload do fio, ignorada na aplicação e reportada como aviso por
/// [`crate::validate::validate_delta`]. O restante do delta é validado e aplicado normalmente; uma
/// op **malformada** (campo obrigatório ausente/tipo errado) falha a decodificação e, como o delta é
/// atômico (`§4.2`), nada é aplicado.
#[derive(Debug, Clone, PartialEq)]
pub enum DeltaOp {
    EntityAdd {
        entity: SceneEntity,
    },
    EntityUpdate {
        entity: SceneEntity,
    },
    EntityRemove {
        id: String,
    },
    MaterialAdd {
        material: SceneMaterial,
    },
    MaterialUpdate {
        material: SceneMaterial,
    },
    MaterialRemove {
        id: String,
    },
    TextureAdd {
        texture: SceneTexture,
    },
    TextureUpdate {
        texture: SceneTexture,
    },
    TextureRemove {
        id: String,
    },
    /// Aceito e guardado na 1.3 (`§3.6`); a validação aplica as regras da luz.
    LightAdd {
        light: SceneLight,
    },
    LightUpdate {
        light: SceneLight,
    },
    LightRemove {
        id: String,
    },
    /// Op conhecida de fase futura ou desconhecida: ignorada com aviso (`§4.1`).
    ///
    /// `op` é o tag do fio; `payload` guarda os demais campos crus para que re-serializar o delta
    /// (contagem de bytes do serviço) e um `resync` posterior não percam o conteúdo original.
    Ignored {
        op: String,
        payload: serde_json::Map<String, serde_json::Value>,
    },
}

impl Serialize for DeltaOp {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeMap;
        let mut map = serializer.serialize_map(None)?;
        match self {
            Self::EntityAdd { entity } => {
                map.serialize_entry("op", "entity.add")?;
                map.serialize_entry("entity", entity)?;
            }
            Self::EntityUpdate { entity } => {
                map.serialize_entry("op", "entity.update")?;
                map.serialize_entry("entity", entity)?;
            }
            Self::EntityRemove { id } => {
                map.serialize_entry("op", "entity.remove")?;
                map.serialize_entry("id", id)?;
            }
            Self::MaterialAdd { material } => {
                map.serialize_entry("op", "material.add")?;
                map.serialize_entry("material", material)?;
            }
            Self::MaterialUpdate { material } => {
                map.serialize_entry("op", "material.update")?;
                map.serialize_entry("material", material)?;
            }
            Self::MaterialRemove { id } => {
                map.serialize_entry("op", "material.remove")?;
                map.serialize_entry("id", id)?;
            }
            Self::TextureAdd { texture } => {
                map.serialize_entry("op", "texture.add")?;
                map.serialize_entry("texture", texture)?;
            }
            Self::TextureUpdate { texture } => {
                map.serialize_entry("op", "texture.update")?;
                map.serialize_entry("texture", texture)?;
            }
            Self::TextureRemove { id } => {
                map.serialize_entry("op", "texture.remove")?;
                map.serialize_entry("id", id)?;
            }
            Self::LightAdd { light } => {
                map.serialize_entry("op", "light.add")?;
                map.serialize_entry("light", light)?;
            }
            Self::LightUpdate { light } => {
                map.serialize_entry("op", "light.update")?;
                map.serialize_entry("light", light)?;
            }
            Self::LightRemove { id } => {
                map.serialize_entry("op", "light.remove")?;
                map.serialize_entry("id", id)?;
            }
            Self::Ignored { op, payload } => {
                map.serialize_entry("op", op)?;
                for (key, value) in payload {
                    map.serialize_entry(key, value)?;
                }
            }
        }
        map.end()
    }
}

impl<'de> Deserialize<'de> for DeltaOp {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let mut object = match serde_json::Value::deserialize(deserializer)? {
            serde_json::Value::Object(map) => map,
            _ => return Err(<D::Error as serde::de::Error>::custom("op de delta deve ser um objeto com \"op\"")),
        };
        let tag = object
            .get("op")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| <D::Error as serde::de::Error>::missing_field("op"))?
            .to_owned();
        Ok(match tag.as_str() {
            "entity.add" => Self::EntityAdd {
                entity: take_op_field(&mut object, "entity")?,
            },
            "entity.update" => Self::EntityUpdate {
                entity: take_op_field(&mut object, "entity")?,
            },
            "entity.remove" => Self::EntityRemove {
                id: take_op_field(&mut object, "id")?,
            },
            "material.add" => Self::MaterialAdd {
                material: take_op_field(&mut object, "material")?,
            },
            "material.update" => Self::MaterialUpdate {
                material: take_op_field(&mut object, "material")?,
            },
            "material.remove" => Self::MaterialRemove {
                id: take_op_field(&mut object, "id")?,
            },
            "texture.add" => Self::TextureAdd {
                texture: take_op_field(&mut object, "texture")?,
            },
            "texture.update" => Self::TextureUpdate {
                texture: take_op_field(&mut object, "texture")?,
            },
            "texture.remove" => Self::TextureRemove {
                id: take_op_field(&mut object, "id")?,
            },
            "light.add" => Self::LightAdd {
                light: take_op_field(&mut object, "light")?,
            },
            "light.update" => Self::LightUpdate {
                light: take_op_field(&mut object, "light")?,
            },
            "light.remove" => Self::LightRemove {
                id: take_op_field(&mut object, "id")?,
            },
            // Inclui `visibility.update` (v2 conhecida) e qualquer op de versão futura: o
            // contrato manda ignorar com aviso, não recusar o delta inteiro (`§4.1`).
            _ => {
                object.remove("op");
                Self::Ignored { op: tag, payload: object }
            }
        })
    }
}

fn take_op_field<T: serde::de::DeserializeOwned, E: serde::de::Error>(
    object: &mut serde_json::Map<String, serde_json::Value>,
    key: &'static str,
) -> Result<T, E> {
    let value = object.remove(key).ok_or_else(|| <E as serde::de::Error>::missing_field(key))?;
    serde_json::from_value(value).map_err(<E as serde::de::Error>::custom)
}

/// Espelho da cena do processo — a forma tipada do antigo `state.rs` do protótipo.
///
/// `load_snapshot` + `apply_delta` têm o **mesmo comportamento observável** de
/// `crates/hestia-renderer/src/state.rs`: delta só aplica se `baseRevision == revision` atual;
/// operação desconhecida é ignorada; `revision` do delta vira a nova revisão. A diferença
/// deliberada é `texture.update`, que o protótipo ignorava e o contrato `§4.1` define.
#[derive(Debug, Clone, Default)]
pub struct SceneMirror {
    pub project_id: String,
    pub project_name: String,
    pub revision: u64,
    pub entities: BTreeMap<String, SceneEntity>,
    pub materials: BTreeMap<String, SceneMaterial>,
    pub textures: BTreeMap<String, SceneTexture>,
    /// Luzes aceitas e guardadas (1.3); o render ainda não as usa.
    pub lights: BTreeMap<String, SceneLight>,
    pub has_snapshot: bool,
}

impl SceneMirror {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Substitui o espelho pelo snapshot (aplicação atômica: constrói e troca).
    pub fn load_snapshot(&mut self, snapshot: &SceneSnapshot) {
        self.project_id = snapshot.project_id.clone();
        self.project_name = snapshot.project_name.clone();
        self.revision = snapshot.revision;
        self.entities = snapshot.entities.iter().map(|e| (e.id.clone(), e.clone())).collect();
        self.materials = snapshot.materials.iter().map(|m| (m.id.clone(), m.clone())).collect();
        self.textures = snapshot.textures.iter().map(|t| (t.id.clone(), t.clone())).collect();
        self.lights = snapshot.lights.iter().map(|l| (l.id.clone(), l.clone())).collect();
        self.has_snapshot = true;
    }

    /// Aplica um delta; `false` quando não parte da revisão corrente (o chamador pede resync).
    pub fn apply_delta(&mut self, delta: &SceneDelta) -> bool {
        if !self.has_snapshot || delta.base_revision != self.revision {
            return false;
        }
        for op in &delta.ops {
            match op {
                DeltaOp::EntityAdd { entity } | DeltaOp::EntityUpdate { entity } => {
                    self.entities.insert(entity.id.clone(), entity.clone());
                }
                DeltaOp::EntityRemove { id } => {
                    self.entities.remove(id);
                }
                DeltaOp::MaterialAdd { material } | DeltaOp::MaterialUpdate { material } => {
                    self.materials.insert(material.id.clone(), material.clone());
                }
                DeltaOp::MaterialRemove { id } => {
                    self.materials.remove(id);
                }
                DeltaOp::TextureAdd { texture } | DeltaOp::TextureUpdate { texture } => {
                    self.textures.insert(texture.id.clone(), texture.clone());
                }
                DeltaOp::TextureRemove { id } => {
                    self.textures.remove(id);
                }
                DeltaOp::LightAdd { light } | DeltaOp::LightUpdate { light } => {
                    self.lights.insert(light.id.clone(), light.clone());
                }
                DeltaOp::LightRemove { id } => {
                    self.lights.remove(id);
                }
                // desconhecida/futura: o contrato manda ignorar com aviso (`§4.1`); não altera o espelho.
                DeltaOp::Ignored { .. } => {}
            }
        }
        self.revision = delta.revision;
        true
    }

    /// Resumo de uma entidade para o relatório (`state.rs::entity_summary`).
    #[must_use]
    pub fn entity_summary(entity: &SceneEntity) -> serde_json::Value {
        let (vertices, triangles, mesh_hash) = match &entity.mesh {
            Some(mesh) => (mesh.positions.len() / 3, mesh.indices.len() / 3, serde_json::Value::String(mesh.hash.clone())),
            None => (0, 0, serde_json::Value::Null),
        };
        serde_json::json!({
            "kind": entity.kind,
            "levelId": entity.level_id,
            "materialIds": entity.material_ids,
            "vertices": vertices,
            "triangles": triangles,
            "meshHash": mesh_hash,
        })
    }

    /// Relatório de cena equivalente ao do protótipo (`state.rs::report().scene`).
    #[must_use]
    pub fn report_scene(&self) -> serde_json::Value {
        let entities: BTreeMap<&str, serde_json::Value> = self.entities.iter().map(|(id, e)| (id.as_str(), Self::entity_summary(e))).collect();
        let materials: BTreeMap<&str, serde_json::Value> = self
            .materials
            .iter()
            .map(|(id, m)| (id.as_str(), serde_json::to_value(m).unwrap_or(serde_json::Value::Null)))
            .collect();
        serde_json::json!({
            "projectId": self.project_id,
            "projectName": self.project_name,
            "revision": self.revision,
            "entities": entities,
            "materials": materials,
            "textures": self.textures.len(),
        })
    }
}

impl SceneMesh {
    /// Prefixo aceito de hash de malha (`blake3:` + 64 hex).
    #[must_use]
    pub fn has_valid_hash_shape(&self) -> bool {
        let Some(hex) = self.hash.strip_prefix(BLAKE3_PREFIX) else {
            return false;
        };
        hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit())
    }
}

/// Aplica o multiplicador global das luminárias (ficha W68) às intensidades da cena.
///
/// Muta só `intensity`; `0` deixa todas em zero (a seleção do frame descarta as luzes sem
/// alcance, exatamente como `artificialEnabled = false`). Padrão `1` mantém os valores do projeto.
// spec: ficha W68 §"Campos novos" — `lighting.artificialIntensity`/`artificialEnabled`.
pub fn scale_artificial_lights(lights: &mut [SceneLight], scale: f32) {
    if scale == 1.0 {
        return;
    }
    for light in lights {
        light.intensity *= scale;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn light(id: &str, intensity: f32) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            intensity,
            ..SceneLight::default()
        }
    }

    #[test]
    fn multiplicador_artificial_com_literais() {
        let mut lights = [light("a", 800.0), light("b", 1200.0)];

        scale_artificial_lights(&mut lights, 1.0);
        assert_eq!(lights[0].intensity, 800.0);
        assert_eq!(lights[1].intensity, 1200.0);

        scale_artificial_lights(&mut lights, 2.0);
        assert_eq!(lights[0].intensity, 1600.0, "2 dobra");
        assert_eq!(lights[1].intensity, 2400.0, "2 dobra");

        let mut apagadas = [light("a", 800.0), light("b", 1200.0)];
        scale_artificial_lights(&mut apagadas, 0.0);
        assert_eq!(apagadas[0].intensity, 0.0, "0 apaga");
        assert_eq!(apagadas[1].intensity, 0.0, "0 apaga");
    }
}
