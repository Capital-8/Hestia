//! Malha binária de `CONTRATO-CENA §3.3`: layout no blob `HSR1`, conferência de offsets e arrays remontados.

use crate::scene::{MeshGroup, MeshParts};
use serde::{Deserialize, Serialize};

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
    /// Pesos de vento da vegetação (4 `f32` por vértice); fora do hash `HSM1`.
    #[serde(default, rename = "windWeights", skip_serializing_if = "Option::is_none")]
    pub wind_weights: Option<BinaryAttribute>,
}

impl BinaryLayout {
    /// Atributos declarados, na ordem canônica do fluxo de hash.
    #[must_use]
    pub fn attributes(&self) -> [(MeshAttribute, Option<&BinaryAttribute>); 5] {
        [
            (MeshAttribute::Positions, self.positions.as_ref()),
            (MeshAttribute::Normals, self.normals.as_ref()),
            (MeshAttribute::Uvs, self.uvs.as_ref()),
            (MeshAttribute::Indices, self.indices.as_ref()),
            (MeshAttribute::WindWeights, self.wind_weights.as_ref()),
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
    WindWeights,
}

impl MeshAttribute {
    /// Tipo declarado esperado no `layout` (`f32x4`, `f32x3`, `f32x2`, `u32`).
    #[must_use]
    pub const fn expected_type(self) -> &'static str {
        match self {
            Self::Positions | Self::Normals => "f32x3",
            Self::Uvs => "f32x2",
            Self::Indices => "u32",
            Self::WindWeights => "f32x4",
        }
    }

    /// Bytes por elemento (`f32x3` = 12, `f32x2` = 8, `u32` = 4).
    #[must_use]
    pub const fn stride(self) -> u64 {
        match self {
            Self::Positions | Self::Normals => 12,
            Self::Uvs => 8,
            Self::Indices => 4,
            Self::WindWeights => 16,
        }
    }

    /// Bytes por vértice/índice em `f32` equivalentes, para montar o vetor.
    #[must_use]
    pub const fn components(self) -> usize {
        match self {
            Self::Positions | Self::Normals => 3,
            Self::Uvs => 2,
            Self::Indices => 1,
            Self::WindWeights => 4,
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
                MeshAttribute::Positions | MeshAttribute::Normals | MeshAttribute::Uvs | MeshAttribute::WindWeights => vertex_count,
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
        let wind_weights = match &offsets.wind_weights {
            Some(decl) => read_f32(blob, decl.offset, vertex_count as usize * 4)?,
            None => Vec::new(),
        };
        Ok(MeshArrays {
            positions,
            normals,
            uvs,
            indices,
            wind_weights,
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
    pub wind_weights: Vec<f32>,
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
