//! Validação de cena e de delta (`CONTRATO-CENA §7.2`) — **sem clamp**.
//!
//! Toda recusa é uma mensagem tipada com `code`, campo e id; nenhuma função “corrige” o valor. A
//! única escrita derivada é o AABB recomputado, que `§7.2` declara como **aviso**, não erro.
//!
//! Ordem ao reportar: contrato → limites → identidade → geometria → materiais/texturas → câmera/
//! terreno/visibilidade. O relatório acumula tudo; o chamador decide abortar no primeiro erro
//! (protocolo) ou explicar todos (UI).

use crate::limits::Limits;
use crate::params::{
    ABSORPTION_DISTANCE_MAX_M, ANISOTROPY_ROTATION_DEG_MAX, ANISOTROPY_STRENGTH_MAX, EMISSIVE_INTENSITY_MAX, HEIGHT_SCALE_MAX_M, LIGHT_AREA_SIDE_MAX_M,
    LIGHT_CONE_MAX_DEG, LIGHT_DIRECTION_UNIT_EPSILON, LIGHT_INTENSITY_MAX, LIGHT_RANGE_MAX_M, RIPPLE_AMPLITUDE_MAX_M, RIPPLE_WAVELENGTH_MAX_M,
    RIPPLE_WAVELENGTH_MIN_M, SCENE_CONTRACT_MAJOR, TRANSFORM_DETERMINANT_EPSILON,
};
use crate::scene::{
    DeltaOp, LightKind, NormalConvention, SceneDelta, SceneEntity, SceneLight, SceneMaterial, SceneMesh, SceneSnapshot, SceneTexture, TextureSlot, Topology,
    UvSource, VisibilityMode,
};
use crate::settings::is_hex_color;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

/// Código de erro do fio (`PROTOCOLO §3.13` / `SCHEMAS §1.3`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IssueCode {
    InvalidScene,
    InvalidSettings,
    UnsupportedContract,
    /// Feature/campo de versão futura anunciada como não suportada (`PROTOCOLO §3.13`).
    UnsupportedFeature,
    /// Formato/topologia/mime fora da allowlist da v1 (`CONTRATO-CENA §3.3/§7.3`).
    Unsupported,
    AssetTooLarge,
    AssetMissing,
    SceneTooLarge,
    DeltaTooLarge,
    BadRequest,
}

impl IssueCode {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::InvalidScene => "invalid_scene",
            Self::InvalidSettings => "invalid_settings",
            Self::UnsupportedContract => "unsupported_contract",
            Self::UnsupportedFeature => "unsupported_feature",
            Self::Unsupported => "unsupported",
            Self::AssetTooLarge => "asset_too_large",
            Self::AssetMissing => "asset_missing",
            Self::SceneTooLarge => "scene_too_large",
            Self::DeltaTooLarge => "delta_too_large",
            Self::BadRequest => "bad_request",
        }
    }
}

/// Uma recusa: nunca um valor ajustado.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Issue {
    pub code: IssueCode,
    pub field: String,
    pub id: Option<String>,
    pub message: String,
}

impl Issue {
    #[must_use]
    pub fn new(code: IssueCode, field: impl Into<String>, id: Option<String>, message: impl Into<String>) -> Self {
        Self {
            code,
            field: field.into(),
            id,
            message: message.into(),
        }
    }
}

impl fmt::Display for Issue {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.id {
            Some(id) => write!(f, "{}: {} ({id}): {}", self.code.as_str(), self.field, self.message),
            None => write!(f, "{}: {}: {}", self.code.as_str(), self.field, self.message),
        }
    }
}

impl std::error::Error for Issue {}

/// Código de aviso: o dado é aceito, mas algo foi ignorado/recomputado (nunca silencioso).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WarningCode {
    AabbRecomputed,
    TerrainMissing,
    TextureDownscaled,
    /// Textura não carregada pelo sidecar (ausente, inválida, hash divergente): o slot cai para o fator.
    TextureFallback,
    /// Feature 1.3 aceita e guardada, sem renderização ainda: um aviso por tipo (`CONTRATO-CENA §6.2`).
    FeatureParsedNotRendered,
    VisibilityFiltered,
    UnsupportedMaterialField,
    OrphanOverride,
    IgnoredDeltaOp,
    /// `colorSpace` que não bate com o slot (cor = srgb; normal/roughness = linear) ou `normalConvention`
    /// `dx` fora do slot `normal`. Não recusa a cena: o pixel sai do slot de qualquer forma.
    TextureRoleMismatch,
}

impl WarningCode {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::AabbRecomputed => "aabb_recomputed",
            Self::TerrainMissing => "terrain_missing",
            Self::TextureDownscaled => "texture_downscaled",
            Self::TextureFallback => "texture_fallback",
            Self::FeatureParsedNotRendered => "feature_parsed_not_rendered",
            Self::VisibilityFiltered => "unsupported_feature",
            Self::UnsupportedMaterialField => "unsupported_feature",
            Self::OrphanOverride => "orphan_override",
            Self::IgnoredDeltaOp => "unsupported_feature",
            Self::TextureRoleMismatch => "texture_role_mismatch",
        }
    }
}

/// Aviso de cena.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SceneWarning {
    pub code: WarningCode,
    pub field: String,
    pub id: Option<String>,
    pub message: String,
}

impl SceneWarning {
    #[must_use]
    pub fn new(code: WarningCode, field: impl Into<String>, id: Option<String>, message: impl Into<String>) -> Self {
        Self {
            code,
            field: field.into(),
            id,
            message: message.into(),
        }
    }
}

/// Política de textura acima do efetivo (`CONTRATO-CENA §7.1.1`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum TexturePolicy {
    /// Desktop/sidecar: `asset_too_large`, a textura não sobe.
    #[default]
    RejectTooLarge,
    /// Web/WASM: downscale determinístico + registro em aviso/`stats`.
    DownscaleAnnounced,
}

/// Resultado de uma validação: erros, avisos e AABBs recomputados.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ValidationReport {
    pub issues: Vec<Issue>,
    pub warnings: Vec<SceneWarning>,
    pub recomputed_aabbs: BTreeMap<String, [f32; 6]>,
}

impl ValidationReport {
    #[must_use]
    pub fn is_valid(&self) -> bool {
        self.issues.is_empty()
    }

    pub fn push(&mut self, issue: Issue) {
        self.issues.push(issue);
    }

    pub fn push_warning(&mut self, warning: SceneWarning) {
        self.warnings.push(warning);
    }

    /// Consome o relatório: `Ok(())` ou a lista de erros (avisos ficam de fora).
    pub fn into_result(self) -> Result<(), Vec<Issue>> {
        if self.issues.is_empty() {
            Ok(())
        } else {
            Err(self.issues)
        }
    }

    #[must_use]
    pub fn first_error(&self) -> Option<&Issue> {
        self.issues.first()
    }
}

fn field_issue(code: IssueCode, field: impl Into<String>, message: impl Into<String>) -> Issue {
    Issue::new(code, field, None, message)
}

fn finite_f32(report: &mut ValidationReport, field: &str, value: f32, id: Option<&str>) {
    if !value.is_finite() {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            field,
            id.map(str::to_owned),
            format!("{field} = {value} (NaN/Inf recusado)"),
        ));
    }
}

fn check_range(report: &mut ValidationReport, field: &str, value: f32, min: f32, max: f32, id: Option<&str>) {
    finite_f32(report, field, value, id);
    if value.is_finite() && (value < min || value > max) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            field,
            id.map(str::to_owned),
            format!("{field} = {value} fora de [{min}, {max}] (sem clamp)"),
        ));
    }
}

fn check_slice_finite(report: &mut ValidationReport, field: &str, values: &[f32], id: Option<&str>) {
    if let Some((index, value)) = values.iter().enumerate().find(|(_, v)| !v.is_finite()) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            format!("{field}[{index}]"),
            id.map(str::to_owned),
            format!("valor {value} não é finito (NaN/Inf recusado)"),
        ));
    }
}

/// `blake3:` + 64 hex (`CONTRATO-CENA §5.1/§5.2`).
#[must_use]
pub fn has_valid_blake3(value: &str) -> bool {
    let Some(hex) = value.strip_prefix("blake3:") else {
        return false;
    };
    hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit())
}

/// SHA-256 hexagonal de 64 dígitos (sem prefixo), como o `sceneHash` de `§5.3`.
#[must_use]
pub fn has_valid_sha256_hex(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| b.is_ascii_hexdigit())
}

/// URI de textura: caminho relativo ao projeto ou absoluto sob raiz permitida; **nenhum esquema
/// de URI** (`CONTRATO-CENA §3.5/§7.2`: esquema desconhecido = `invalid_scene`). A allowlist de
/// raízes é do host (F1.7); aqui ficam as recusas objetivas.
///
/// Regras:
/// - vazio/NUL e segmento `..` são recusados;
/// - caminho UNC (`//host/share` ou `\\host\share`) é recusado (escapa da raiz do projeto);
/// - qualquer `esquema:` antes do primeiro separador é recusado (`file:`, `smb:`, `data:`, …);
/// - `C:\...`/`C:/...` é unidade Windows, tratada como **caminho** (a raiz é conferida no host).
#[must_use]
pub fn is_safe_texture_uri(uri: &str) -> bool {
    if uri.is_empty() || uri.contains('\0') {
        return false;
    }
    if uri.starts_with("//") || uri.starts_with("\\\\") {
        return false;
    }
    if has_uri_scheme(uri) {
        return false;
    }
    !uri.split(['/', '\\']).any(|segment| segment == "..")
}

/// Há um `esquema:` antes do primeiro `/`/`\` (exceto unidade Windows `X:`).
fn has_uri_scheme(uri: &str) -> bool {
    let Some(colon) = uri.find(':') else {
        return false;
    };
    let first_separator = uri.find(['/', '\\']).unwrap_or(usize::MAX);
    if colon > first_separator {
        return false;
    }
    if is_windows_drive(uri, colon) {
        return false;
    }
    true
}

/// `X:` com `X` ASCII alfabético (caminho Windows, não esquema).
fn is_windows_drive(uri: &str, colon: usize) -> bool {
    colon == 1 && uri.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
}

fn text_len(value: &str) -> usize {
    value.chars().count()
}

/// Valida um snapshot inteiro. Não aloca GPU, não decodifica blob (use [`validate_mesh_binary`]
/// quando os bytes estiverem remontados) e não altera nada.
#[must_use]
pub fn validate_snapshot(snapshot: &SceneSnapshot, limits: &Limits, policy: TexturePolicy) -> ValidationReport {
    let mut report = ValidationReport::default();

    match snapshot.contract_major() {
        Some(major) if major == SCENE_CONTRACT_MAJOR => {}
        _ => report.push(field_issue(
            IssueCode::UnsupportedContract,
            "contract",
            format!("contract = {:?}; a v1 suporta major {SCENE_CONTRACT_MAJOR}", snapshot.contract),
        )),
    }
    if snapshot.units.length != "m" || snapshot.units.angle != "rad" {
        report.push(field_issue(IssueCode::InvalidScene, "units", "unidades da v1 são m/rad (CONTRATO-CENA §2.1)"));
    }
    if snapshot.axes.up != "z" || snapshot.axes.handedness != "right" || snapshot.axes.east != "x" || snapshot.axes.north != "y" {
        report.push(field_issue(
            IssueCode::InvalidScene,
            "axes",
            "eixos da v1 são +Z cima, destro, +X leste, +Y norte (CONTRATO-CENA §2.2)",
        ));
    }
    if !snapshot.scene_hash.is_sha256() || !has_valid_sha256_hex(&snapshot.scene_hash.value) {
        report.push(field_issue(
            IssueCode::InvalidScene,
            "sceneHash",
            "sceneHash deve ser {algo: sha256, value: 64 hex} (CONTRATO-CENA §5.3)",
        ));
    }

    let max_entities = usize::try_from(limits.max_entities).unwrap_or(usize::MAX);
    let max_materials = usize::try_from(limits.max_materials).unwrap_or(usize::MAX);
    let max_textures = usize::try_from(limits.max_textures).unwrap_or(usize::MAX);
    for (field, actual, max) in [
        ("entities", snapshot.entities.len(), max_entities),
        ("materials", snapshot.materials.len(), max_materials),
        ("textures", snapshot.textures.len(), max_textures),
    ] {
        if actual > max {
            report.push(field_issue(
                IssueCode::InvalidScene,
                field,
                format!("{actual} itens excedem o limite de {max} (CONTRATO-CENA §7.1)"),
            ));
        }
    }

    let mesh_hashes: BTreeSet<&str> = snapshot.entities.iter().filter_map(|e| e.mesh.as_ref().map(|m| m.hash.as_str())).collect();
    if mesh_hashes.len() > usize::try_from(limits.max_meshes).unwrap_or(usize::MAX) {
        report.push(field_issue(
            IssueCode::InvalidScene,
            "entities.mesh.hash",
            format!("{} malhas distintas excedem o limite de {}", mesh_hashes.len(), limits.max_meshes),
        ));
    }
    let triangles: u64 = snapshot
        .entities
        .iter()
        .filter_map(|e| e.mesh.as_ref())
        .map(|m| {
            if m.index_count > 0 {
                u64::from(m.index_count / 3)
            } else {
                (m.indices.len() / 3) as u64
            }
        })
        .sum();
    if triangles > u64::from(limits.max_triangles) {
        report.push(field_issue(
            IssueCode::InvalidScene,
            "entities.mesh.indexCount",
            format!("{triangles} triângulos excedem o limite de {}", limits.max_triangles),
        ));
    }

    let material_ids: BTreeSet<&str> = snapshot.materials.iter().map(|m| m.id.as_str()).collect();
    let texture_ids: BTreeSet<&str> = snapshot.textures.iter().map(|t| t.id.as_str()).collect();

    let mut seen_entities = BTreeSet::new();
    for entity in &snapshot.entities {
        if !seen_entities.insert(entity.id.as_str()) {
            report.push(field_issue(
                IssueCode::InvalidScene,
                "entities.id",
                format!("id {:?} duplicado no snapshot", entity.id),
            ));
        }
        validate_entity(&mut report, entity, limits, &material_ids);
    }

    let mut seen_materials = BTreeSet::new();
    for material in &snapshot.materials {
        if !seen_materials.insert(material.id.as_str()) {
            report.push(field_issue(
                IssueCode::InvalidScene,
                "materials.id",
                format!("id {:?} duplicado no snapshot", material.id),
            ));
        }
        validate_material(&mut report, material, limits, Some(&texture_ids));
    }

    warn_mesh_uv_without_uvs(&mut report, snapshot);

    let mut seen_textures = BTreeSet::new();
    for texture in &snapshot.textures {
        if !seen_textures.insert(texture.id.as_str()) {
            report.push(field_issue(
                IssueCode::InvalidScene,
                "textures.id",
                format!("id {:?} duplicado no snapshot", texture.id),
            ));
        }
        validate_texture(&mut report, texture, limits, policy);
    }
    warn_texture_roles(&mut report, snapshot);

    if let Err(message) = snapshot.camera.validate() {
        report.push(field_issue(IssueCode::InvalidScene, "camera", message));
    }

    validate_terrain(&mut report, snapshot);
    if snapshot.visibility.mode != VisibilityMode::All || !snapshot.visibility.hidden_levels.is_empty() || !snapshot.visibility.hidden_categories.is_empty() {
        report.push_warning(SceneWarning::new(
            WarningCode::VisibilityFiltered,
            "visibility",
            None,
            "filtro por nível/categoria é v2; a v1 ignora os filtros e respeita apenas entity.visible",
        ));
    }
    validate_lights(&mut report, &snapshot.lights, limits);
    emit_feature_warnings(&mut report, &collect_features(snapshot.materials.iter(), !snapshot.lights.is_empty()));
    for (material_id, over) in &snapshot.overrides {
        if !material_ids.contains(material_id.as_str()) {
            report.push_warning(SceneWarning::new(
                WarningCode::OrphanOverride,
                "overrides",
                Some(material_id.clone()),
                "override órfão: material não existe na cena; ignorado e preservado no host",
            ));
        }
        if let Some(color) = &over.color {
            if !is_hex_color(color) {
                report.push(Issue::new(
                    IssueCode::InvalidScene,
                    format!("overrides.{material_id}.color"),
                    Some(material_id.clone()),
                    format!("color = {color:?} não é #rrggbb"),
                ));
            }
        }
        if let Some(gloss) = over.gloss {
            check_range(&mut report, &format!("overrides.{material_id}.gloss"), gloss, 0.0, 1.0, Some(material_id));
        }
        if let Some(opacity) = over.opacity {
            check_range(&mut report, &format!("overrides.{material_id}.opacity"), opacity, 0.0, 1.0, Some(material_id));
        }
        if let Some(mapping) = &over.texture_mapping {
            finite_f32(
                &mut report,
                &format!("overrides.{material_id}.textureMapping.scaleMeters"),
                mapping.scale_meters,
                Some(material_id),
            );
            finite_f32(
                &mut report,
                &format!("overrides.{material_id}.textureMapping.rotationDeg"),
                mapping.rotation_deg,
                Some(material_id),
            );
            check_slice_finite(
                &mut report,
                &format!("overrides.{material_id}.textureMapping.offsetMeters"),
                &mapping.offset_meters,
                Some(material_id),
            );
        }
    }

    report
}

/// Material `uvSource = mesh` com textura, usado por uma malha sem `uvs`: o slot cai no fator de cor
/// (W9). Um aviso por par (malha, material); malha `shared` consulta o hash dono na própria mensagem.
fn warn_mesh_uv_without_uvs(report: &mut ValidationReport, snapshot: &SceneSnapshot) {
    let mesh_materials: BTreeSet<&str> = snapshot
        .materials
        .iter()
        .filter(|material| material.uv_source == UvSource::Mesh && !material.textures.is_empty())
        .map(|material| material.id.as_str())
        .collect();
    if mesh_materials.is_empty() {
        return;
    }
    let mut owner_has_uvs: std::collections::BTreeMap<&str, bool> = std::collections::BTreeMap::new();
    for entity in &snapshot.entities {
        if let Some(mesh) = entity.mesh.as_ref().filter(|mesh| !mesh.shared) {
            owner_has_uvs
                .entry(mesh.hash.as_str())
                .or_insert(!mesh.uvs.is_empty() || mesh.binary.as_ref().is_some_and(|b| b.layout.uvs.is_some()));
        }
    }
    let mut warned: BTreeSet<(&str, &str)> = BTreeSet::new();
    for entity in &snapshot.entities {
        let Some(mesh) = entity.mesh.as_ref() else { continue };
        if owner_has_uvs.get(mesh.hash.as_str()).copied().unwrap_or(true) {
            continue;
        }
        let used = mesh
            .groups
            .iter()
            .filter_map(|group| group.material_id.as_deref())
            .chain(entity.material_ids.iter().map(String::as_str));
        for material_id in used.filter(|id| mesh_materials.contains(id)) {
            if warned.insert((mesh.hash.as_str(), material_id)) {
                report.push_warning(SceneWarning::new(
                    WarningCode::TextureFallback,
                    "entities.mesh.uvs",
                    Some(entity.id.clone()),
                    format!("material {material_id:?} usa os UVs da malha (uvSource = mesh), mas a malha não tem uvs; usa o fator de cor (W9)"),
                ));
            }
        }
    }
}

/// Bytes de snapshot (JSON + blobs) contra o limite anunciado (`§7.1`).
#[must_use]
pub fn validate_snapshot_bytes(byte_len: u64, limits: &Limits) -> ValidationReport {
    let mut report = ValidationReport::default();
    if byte_len > limits.max_snapshot_bytes {
        report.push(field_issue(
            IssueCode::SceneTooLarge,
            "snapshot.bytes",
            format!("{byte_len} bytes excedem o limite de {} (CONTRATO-CENA §7.1)", limits.max_snapshot_bytes),
        ));
    }
    report
}

/// Delta contra a revisão aplicada (`§4.2`): `baseRevision` exata, `revision = base + 1`, não vazio.
#[must_use]
pub fn validate_delta(delta: &SceneDelta, applied_revision: u64, limits: &Limits) -> ValidationReport {
    let mut report = ValidationReport::default();
    if delta.base_revision != applied_revision {
        report.push(field_issue(
            IssueCode::BadRequest,
            "baseRevision",
            format!(
                "baseRevision = {} difere da revisão aplicada {applied_revision}; pedir scene.resync",
                delta.base_revision
            ),
        ));
    }
    if delta.revision != delta.base_revision.saturating_add(1) {
        report.push(field_issue(
            IssueCode::BadRequest,
            "revision",
            format!("revision = {} deve ser baseRevision + 1", delta.revision),
        ));
    }
    if delta.ops.is_empty() {
        report.push(field_issue(IssueCode::InvalidScene, "ops", "delta vazio é proibido (CONTRATO-CENA §4.2)"));
    }
    let mut seen = BTreeSet::new();
    for (index, op) in delta.ops.iter().enumerate() {
        if let DeltaOp::Ignored { op, .. } = op {
            let detail = if op == "visibility.update" {
                "visibility.update é v2 (filtros por nível/categoria); ignorada com aviso"
            } else {
                "op desconhecida; ignorada com aviso"
            };
            report.push_warning(SceneWarning::new(
                WarningCode::IgnoredDeltaOp,
                format!("ops[{index}]"),
                None,
                format!("{detail}: {op:?} (CONTRATO-CENA §4.1)"),
            ));
            continue;
        }
        match op {
            DeltaOp::LightAdd { light } | DeltaOp::LightUpdate { light } => validate_light(&mut report, light, limits),
            DeltaOp::MaterialAdd { material } | DeltaOp::MaterialUpdate { material } => validate_material(&mut report, material, limits, None),
            _ => {}
        }
        let key = match op {
            DeltaOp::EntityAdd { entity } | DeltaOp::EntityUpdate { entity } => format!("entity:{}", entity.id),
            DeltaOp::EntityRemove { id } => format!("entity:{id}"),
            DeltaOp::MaterialAdd { material } | DeltaOp::MaterialUpdate { material } => format!("material:{}", material.id),
            DeltaOp::MaterialRemove { id } => format!("material:{id}"),
            DeltaOp::TextureAdd { texture } | DeltaOp::TextureUpdate { texture } => format!("texture:{}", texture.id),
            DeltaOp::TextureRemove { id } => format!("texture:{id}"),
            DeltaOp::LightAdd { light } | DeltaOp::LightUpdate { light } => format!("light:{}", light.id),
            DeltaOp::LightRemove { id } => format!("light:{id}"),
            DeltaOp::Ignored { .. } => unreachable!("op ignorada tratada acima"),
        };
        if !seen.insert(key.clone()) {
            report.push(field_issue(
                IssueCode::InvalidScene,
                format!("ops[{index}]"),
                format!("{key} aparece mais de uma vez no mesmo delta (CONTRATO-CENA §4.4)"),
            ));
        }
    }
    emit_feature_warnings(
        &mut report,
        &collect_features(
            delta.ops.iter().filter_map(|op| match op {
                DeltaOp::MaterialAdd { material } | DeltaOp::MaterialUpdate { material } => Some(material),
                _ => None,
            }),
            delta
                .ops
                .iter()
                .any(|op| matches!(op, DeltaOp::LightAdd { .. } | DeltaOp::LightUpdate { .. } | DeltaOp::LightRemove { .. })),
        ),
    );
    report
}

/// Bytes de delta contra o limite anunciado (`§7.1`).
#[must_use]
pub fn validate_delta_bytes(byte_len: u64, limits: &Limits) -> ValidationReport {
    let mut report = ValidationReport::default();
    if byte_len > limits.max_delta_bytes {
        report.push(field_issue(
            IssueCode::DeltaTooLarge,
            "delta.bytes",
            format!("{byte_len} bytes excedem o limite de {} (CONTRATO-CENA §7.1)", limits.max_delta_bytes),
        ));
    }
    report
}

fn validate_entity(report: &mut ValidationReport, entity: &SceneEntity, limits: &Limits, material_ids: &BTreeSet<&str>) {
    let id = entity.id.as_str();
    if id.is_empty() || text_len(id) > limits.id_max_chars {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "entities.id",
            Some(id.to_owned()),
            format!("id vazio ou com mais de {} caracteres (CONTRATO-CENA §3.2)", limits.id_max_chars),
        ));
    }
    if entity.kind.is_empty() {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "entities.kind",
            Some(id.to_owned()),
            "kind é obrigatório e não pode ser vazio",
        ));
    }
    for material_id in &entity.material_ids {
        if !material_ids.contains(material_id.as_str()) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "entities.materialIds",
                Some(id.to_owned()),
                format!("material {material_id:?} da entidade não existe no snapshot (CONTRATO-CENA §3.4)"),
            ));
        }
    }
    if let Some(name) = &entity.name {
        if text_len(name) > limits.name_max_chars {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "entities.name",
                Some(id.to_owned()),
                format!("name tem {} caracteres; limite {}", text_len(name), limits.name_max_chars),
            ));
        }
    }
    if !entity.transform.is_finite() {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "entities.transform",
            Some(id.to_owned()),
            "transform tem NaN ou Inf",
        ));
    } else if entity.transform.determinant().abs() < TRANSFORM_DETERMINANT_EPSILON {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "entities.transform",
            Some(id.to_owned()),
            "transform degenerada (determinante 0) é recusada (CONTRATO-CENA §7.2)",
        ));
    }
    if let Some(mesh) = &entity.mesh {
        validate_mesh(report, mesh, entity, limits, material_ids);
    }
}

fn validate_mesh(report: &mut ValidationReport, mesh: &SceneMesh, entity: &SceneEntity, limits: &Limits, material_ids: &BTreeSet<&str>) {
    let id = entity.id.as_str();
    if !mesh.has_valid_hash_shape() {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "entities.mesh.hash",
            Some(id.to_owned()),
            format!("hash {:?} não é blake3:<64 hex> (CONTRATO-CENA §5.1)", mesh.hash),
        ));
    }
    if mesh.topology != Topology::Triangles {
        report.push(Issue::new(
            IssueCode::Unsupported,
            "entities.mesh.topology",
            Some(id.to_owned()),
            "só topology triangles na v1 (CONTRATO-CENA §3.3: outro valor = unsupported)",
        ));
        return;
    }
    if !mesh.index_count.is_multiple_of(3) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "entities.mesh.indexCount",
            Some(id.to_owned()),
            format!(
                "indexCount = {} não é múltiplo de 3; índices vêm em grupos de 3 (CONTRATO-CENA §2.3)",
                mesh.index_count
            ),
        ));
    }
    if mesh.vertex_count > limits.max_vertices_per_mesh {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "entities.mesh.vertexCount",
            Some(id.to_owned()),
            format!(
                "vertexCount = {} excede o limite de {} (CONTRATO-CENA §7.1)",
                mesh.vertex_count, limits.max_vertices_per_mesh
            ),
        ));
    }
    if mesh.index_count > limits.max_triangles {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "entities.mesh.indexCount",
            Some(id.to_owned()),
            format!(
                "indexCount = {} excede o limite de {} (CONTRATO-CENA §7.1)",
                mesh.index_count, limits.max_triangles
            ),
        ));
    }

    if let Some(binary) = &mesh.binary {
        if binary.byte_length > limits.max_snapshot_bytes {
            report.push(Issue::new(
                IssueCode::SceneTooLarge,
                "entities.mesh.binary.byteLength",
                Some(id.to_owned()),
                format!("blob de {} bytes excede o limite de {}", binary.byte_length, limits.max_snapshot_bytes),
            ));
        }
        if let Err(message) = binary.validate_layout(mesh.vertex_count, mesh.index_count) {
            report.push(Issue::new(IssueCode::InvalidScene, "entities.mesh.binary.layout", Some(id.to_owned()), message));
        }
    }

    // `shared: true` envia só o hash: arrays vazios não são erro, o cache resolve (§3.3).
    if !mesh.shared && mesh.binary.is_none() {
        if mesh.vertex_count == 0 || mesh.index_count == 0 {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "entities.mesh.vertexCount",
                Some(id.to_owned()),
                "vertexCount e indexCount devem ser > 0 em malha inline (CONTRATO-CENA §3.3)",
            ));
        }
        let expected_positions = mesh.vertex_count as usize * 3;
        if mesh.positions.len() != expected_positions {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "entities.mesh.positions",
                Some(id.to_owned()),
                format!("positions tem {} floats; esperado 3 × vertexCount = {expected_positions}", mesh.positions.len()),
            ));
        }
        if !mesh.normals.is_empty() && mesh.normals.len() != expected_positions {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "entities.mesh.normals",
                Some(id.to_owned()),
                format!("normals tem {} floats; esperado 3 × vertexCount = {expected_positions}", mesh.normals.len()),
            ));
        }
        let expected_uvs = mesh.vertex_count as usize * 2;
        if !mesh.uvs.is_empty() && mesh.uvs.len() != expected_uvs {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "entities.mesh.uvs",
                Some(id.to_owned()),
                format!("uvs tem {} floats; esperado 2 × vertexCount = {expected_uvs}", mesh.uvs.len()),
            ));
        }
        if mesh.indices.len() != mesh.index_count as usize {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "entities.mesh.indices",
                Some(id.to_owned()),
                format!("indices tem {} elementos; esperado indexCount = {}", mesh.indices.len(), mesh.index_count),
            ));
        }
        if !mesh.indices.len().is_multiple_of(3) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "entities.mesh.indices",
                Some(id.to_owned()),
                format!("indices tem {} elementos; precisa ser múltiplo de 3 (CONTRATO-CENA §2.3)", mesh.indices.len()),
            ));
        }
        if let Some((position, index)) = mesh.indices.iter().enumerate().find(|(_, i)| **i >= mesh.vertex_count) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                format!("entities.mesh.indices[{position}]"),
                Some(id.to_owned()),
                format!("índice {index} ≥ vertexCount {} (CONTRATO-CENA §7.2)", mesh.vertex_count),
            ));
        }
    }

    check_slice_finite(report, "entities.mesh.positions", &mesh.positions, Some(id));
    check_slice_finite(report, "entities.mesh.normals", &mesh.normals, Some(id));
    check_slice_finite(report, "entities.mesh.uvs", &mesh.uvs, Some(id));
    if let Some(aabb) = mesh.aabb {
        check_slice_finite(report, "entities.mesh.aabb", &aabb, Some(id));
    }

    if mesh.groups.len() > usize::try_from(limits.max_groups).unwrap_or(usize::MAX) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "entities.mesh.groups",
            Some(id.to_owned()),
            format!("{} grupos excedem o limite de {}", mesh.groups.len(), limits.max_groups),
        ));
    }
    let mut spans = Vec::new();
    for (index, group) in mesh.groups.iter().enumerate() {
        let end = u64::from(group.start) + u64::from(group.count);
        if end > u64::from(mesh.index_count) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                format!("entities.mesh.groups[{index}]"),
                Some(id.to_owned()),
                format!(
                    "faixa {}+{} termina em {end}, além de indexCount {}",
                    group.start, group.count, mesh.index_count
                ),
            ));
        }
        if group.count == 0 {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                format!("entities.mesh.groups[{index}].count"),
                Some(id.to_owned()),
                "grupo vazio não particiona índices",
            ));
        }
        if let Some(material_id) = &group.material_id {
            if !material_ids.contains(material_id.as_str()) {
                report.push(Issue::new(
                    IssueCode::InvalidScene,
                    format!("entities.mesh.groups[{index}].materialId"),
                    Some(id.to_owned()),
                    format!("material {material_id:?} não existe no snapshot (CONTRATO-CENA §3.4)"),
                ));
            }
        }
        spans.push((u64::from(group.start), end, index));
    }
    spans.sort_by_key(|s| s.0);
    for pair in spans.windows(2) {
        if pair[0].1 > pair[1].0 {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "entities.mesh.groups",
                Some(id.to_owned()),
                format!("grupos {} e {} se sobrepõem (CONTRATO-CENA §2.3/§7.2)", pair[0].2, pair[1].2),
            ));
        }
    }

    // AABB não contém os vértices: aviso + recomputa, nunca falha de cena (§7.2).
    if mesh.positions.len() >= 3 && mesh.positions.len().is_multiple_of(3) {
        let points: Vec<crate::math::Vec3> = mesh
            .positions
            .chunks_exact(3)
            .map(|c| crate::math::Vec3::new(c[0], c[1], c[2]))
            .filter(|p| p.is_finite())
            .collect();
        if let (Some(computed), Some(declared)) = (crate::math::Mat4::bounds_of_points(&points), mesh.aabb) {
            if !aabb_contains(declared, computed) {
                report.push_warning(SceneWarning::new(
                    WarningCode::AabbRecomputed,
                    "entities.mesh.aabb",
                    Some(id.to_owned()),
                    "AABB declarado não contém os vértices; recomputado a partir das posições (CONTRATO-CENA §7.2)",
                ));
                report.recomputed_aabbs.insert(id.to_owned(), computed);
            }
        }
    }
}

fn aabb_contains(declared: [f32; 6], actual: [f32; 6]) -> bool {
    let epsilon = 1e-5;
    (0..3).all(|axis| declared[axis] <= actual[axis] + epsilon) && (3..6).all(|axis| declared[axis] >= actual[axis] - epsilon)
}

/// Material (`§3.4`). `texture_ids = None` (delta) não confere referências de textura.
fn validate_material(report: &mut ValidationReport, material: &SceneMaterial, limits: &Limits, texture_ids: Option<&BTreeSet<&str>>) {
    let id = material.id.as_str();
    if id.is_empty() || text_len(id) > limits.id_max_chars {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "materials.id",
            Some(id.to_owned()),
            "id vazio ou longo demais",
        ));
    }
    if let Some(name) = &material.name {
        if text_len(name) > limits.name_max_chars {
            report.push(Issue::new(IssueCode::InvalidScene, "materials.name", Some(id.to_owned()), "name longo demais"));
        }
    }
    if !is_hex_color(&material.color) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "materials.color",
            Some(id.to_owned()),
            format!("color = {:?} não é #rrggbb (CONTRATO-CENA §7.3)", material.color),
        ));
    }
    check_range(report, "materials.gloss", material.gloss, 0.0, 1.0, Some(id));
    check_range(report, "materials.opacity", material.opacity, 0.0, 1.0, Some(id));
    check_range(report, "materials.metalness", material.metalness, 0.0, 1.0, Some(id));
    if let Some(ior) = material.ior {
        check_range(report, "materials.ior", ior, 1.0, 3.0, Some(id));
    }
    finite_f32(report, "materials.normalScale", material.normal_scale, Some(id));
    // 1.3: `alphaMode` aceita opaque|blend|mask (serde recusa outro valor); o limiar do mask é validado aqui.
    if let Some(cutoff) = material.alpha_cutoff {
        check_range(report, "materials.alphaCutoff", cutoff, 0.0, 1.0, Some(id));
    }
    if let Some(emissive) = &material.emissive {
        if !is_hex_color(&emissive.color) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "materials.emissive.color",
                Some(id.to_owned()),
                format!("color = {:?} não é #rrggbb", emissive.color),
            ));
        }
        check_range(
            report,
            "materials.emissive.intensity",
            emissive.intensity,
            0.0,
            EMISSIVE_INTENSITY_MAX,
            Some(id),
        );
    }
    // W55: sheen (cor/rugosidade/peso), anisotropia (força/rotação) e altura do POM (metros).
    if let Some(sheen) = &material.sheen {
        if !is_hex_color(&sheen.color) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "materials.sheen.color",
                Some(id.to_owned()),
                format!("color = {:?} não é #rrggbb", sheen.color),
            ));
        }
        check_range(report, "materials.sheen.roughness", sheen.roughness, 0.0, 1.0, Some(id));
        check_range(report, "materials.sheen.intensity", sheen.intensity, 0.0, 1.0, Some(id));
    }
    if let Some(anisotropy) = &material.anisotropy {
        check_range(
            report,
            "materials.anisotropy.strength",
            anisotropy.strength,
            0.0,
            ANISOTROPY_STRENGTH_MAX,
            Some(id),
        );
        check_range(
            report,
            "materials.anisotropy.rotationDeg",
            anisotropy.rotation_deg,
            -ANISOTROPY_ROTATION_DEG_MAX,
            ANISOTROPY_ROTATION_DEG_MAX,
            Some(id),
        );
    }
    if let Some(height_scale) = material.height_scale {
        check_positive(report, "materials.heightScale", height_scale, HEIGHT_SCALE_MAX_M, Some(id));
    }
    // 0.2.9: óptica de meio (transmissão difusa, absorção por profundidade, ondulação).
    if let Some(optics) = &material.optics {
        check_range(report, "materials.optics.diffuseTransmission", optics.diffuse_transmission, 0.0, 1.0, Some(id));
        if let Some(absorption) = &optics.absorption {
            if !is_hex_color(&absorption.color) {
                report.push(Issue::new(
                    IssueCode::InvalidScene,
                    "materials.optics.absorption.color",
                    Some(id.to_owned()),
                    format!("color = {:?} não é #rrggbb", absorption.color),
                ));
            }
            check_positive(
                report,
                "materials.optics.absorption.distance",
                absorption.distance,
                ABSORPTION_DISTANCE_MAX_M,
                Some(id),
            );
        }
        if let Some(ripple) = &optics.ripple {
            check_range(
                report,
                "materials.optics.ripple.amplitude",
                ripple.amplitude,
                0.0,
                RIPPLE_AMPLITUDE_MAX_M,
                Some(id),
            );
            check_range(
                report,
                "materials.optics.ripple.wavelength",
                ripple.wavelength,
                RIPPLE_WAVELENGTH_MIN_M,
                RIPPLE_WAVELENGTH_MAX_M,
                Some(id),
            );
            finite_f32(report, "materials.optics.ripple.phase", ripple.phase, Some(id));
        }
    }
    let mapping = &material.texture_mapping;
    finite_f32(report, "materials.textureMapping.scaleMeters", mapping.scale_meters, Some(id));
    finite_f32(report, "materials.textureMapping.rotationDeg", mapping.rotation_deg, Some(id));
    check_slice_finite(report, "materials.textureMapping.offsetMeters", &mapping.offset_meters, Some(id));
    for (index, texture) in material.textures.iter().enumerate() {
        if texture_ids.is_some_and(|ids| !ids.contains(texture.texture_id.as_str())) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                format!("materials.textures[{index}].textureId"),
                Some(id.to_owned()),
                format!("textura {:?} não existe no snapshot (CONTRATO-CENA §7.2)", texture.texture_id),
            ));
        }
    }
}

/// Coerência slot × espaço de cor × convenção (`§3.5`): só avisos, nunca erro.
/// Cada par (textura, slot) avisa uma vez, mesmo que vários materiais a referenciem.
fn warn_texture_roles(report: &mut ValidationReport, snapshot: &SceneSnapshot) {
    let texturas: BTreeMap<&str, &SceneTexture> = snapshot.textures.iter().map(|texture| (texture.id.as_str(), texture)).collect();
    let mut avisados = BTreeSet::new();
    for material in &snapshot.materials {
        for reference in &material.textures {
            let Some(texture) = texturas.get(reference.texture_id.as_str()) else {
                continue;
            };
            let slot = reference.slot;
            if slot == TextureSlot::Unsupported || !avisados.insert((texture.id.as_str(), slot.as_str())) {
                continue;
            }
            if texture.normal_convention == NormalConvention::Dx && slot != TextureSlot::Normal {
                report.push_warning(SceneWarning::new(
                    WarningCode::TextureRoleMismatch,
                    "textures.normalConvention",
                    Some(texture.id.clone()),
                    format!(
                        "normalConvention = dx só vale no slot normal; no slot {} o verde é invertido mesmo assim",
                        slot.as_str()
                    ),
                ));
            }
            // spec: CONTRATO-CENA §3.5 (cor = srgb; normal e rugosidade = linear)
            let esperado = slot.expected_color_space();
            if texture.color_space != esperado {
                report.push_warning(SceneWarning::new(
                    WarningCode::TextureRoleMismatch,
                    "textures.colorSpace",
                    Some(texture.id.clone()),
                    format!(
                        "slot {} pede colorSpace {}; a textura declara {}",
                        slot.as_str(),
                        esperado.as_str(),
                        texture.color_space.as_str()
                    ),
                ));
            }
        }
    }
}

fn validate_texture(report: &mut ValidationReport, texture: &SceneTexture, limits: &Limits, policy: TexturePolicy) {
    let id = texture.id.as_str();
    if id.is_empty() || text_len(id) > limits.id_max_chars {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "textures.id",
            Some(id.to_owned()),
            "id vazio ou longo demais",
        ));
    }
    if !matches!(texture.mime.as_str(), "image/png" | "image/jpeg" | "image/webp") {
        report.push(Issue::new(
            IssueCode::Unsupported,
            "textures.mime",
            Some(id.to_owned()),
            format!("mime {:?} fora da allowlist (png/jpeg/webp); formato desconhecido = unsupported", texture.mime),
        ));
    }
    if !has_valid_blake3(&texture.hash) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "textures.hash",
            Some(id.to_owned()),
            format!("hash {:?} não é blake3:<64 hex>", texture.hash),
        ));
    }
    if !is_safe_texture_uri(&texture.uri) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "textures.uri",
            Some(id.to_owned()),
            format!("uri {:?} viola a allowlist (data:/esquema/.. escape)", texture.uri),
        ));
    }
    for (field, value) in [("textures.width", texture.width), ("textures.height", texture.height)] {
        let Some(value) = value else { continue };
        if value == 0 {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                field,
                Some(id.to_owned()),
                "dimensão declarada não pode ser 0",
            ));
            continue;
        }
        if value > limits.max_texture_dim {
            match policy {
                TexturePolicy::RejectTooLarge => report.push(Issue::new(
                    IssueCode::AssetTooLarge,
                    field,
                    Some(id.to_owned()),
                    format!(
                        "{value} excede o limite efetivo de {} no desktop (CONTRATO-CENA §7.1.1)",
                        limits.max_texture_dim
                    ),
                )),
                TexturePolicy::DownscaleAnnounced => report.push_warning(SceneWarning::new(
                    WarningCode::TextureDownscaled,
                    field,
                    Some(id.to_owned()),
                    format!(
                        "{value} → {} (downscale determinístico anunciado, CONTRATO-CENA §7.1.1)",
                        limits.max_texture_dim
                    ),
                )),
            }
        }
    }
}

/// Luzes do snapshot (`§3.6`, 1.3): limite anunciado, id único e regras de cada luz.
fn validate_lights(report: &mut ValidationReport, lights: &[SceneLight], limits: &Limits) {
    if lights.len() > usize::try_from(limits.max_lights).unwrap_or(usize::MAX) {
        report.push(field_issue(
            IssueCode::UnsupportedFeature,
            "lights",
            format!("{} luzes excedem o limite de {} (CONTRATO-CENA §7.1)", lights.len(), limits.max_lights),
        ));
    }
    let mut seen = BTreeSet::new();
    for light in lights {
        if !seen.insert(light.id.as_str()) {
            report.push(field_issue(
                IssueCode::InvalidScene,
                "lights.id",
                format!("id {:?} duplicado no snapshot", light.id),
            ));
        }
        validate_light(report, light, limits);
    }
}

/// Uma luz (`CONTRATO-CENA §3.6`): unidade `cd` (pontual/spot) ou `cd/m2` (área), faixas, cones e direção.
/// `lm` nunca chega ao fio. Sem clamp: cada violação é erro com o campo e o id.
// spec: CONTRATO-CENA §3.6 (luzes, 1.3)
fn validate_light(report: &mut ValidationReport, light: &SceneLight, limits: &Limits) {
    let id = light.id.as_str();
    if id.is_empty() || text_len(id) > limits.id_max_chars {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "lights.id",
            Some(id.to_owned()),
            format!("id vazio ou com mais de {} caracteres (CONTRATO-CENA §3.2)", limits.id_max_chars),
        ));
    }
    let (unidade, forma) = match light.kind {
        LightKind::Point => ("cd", "point"),
        LightKind::Spot => ("cd", "spot"),
        LightKind::Area => ("cd/m2", "area"),
        LightKind::Unsupported => {
            report.push(Issue::new(
                IssueCode::Unsupported,
                "lights.kind",
                Some(id.to_owned()),
                "kind fora de point/spot/area; directional é proibido (o sol é setting, §3.6)",
            ));
            return;
        }
    };
    if light.unit != unidade {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "lights.unit",
            Some(id.to_owned()),
            format!("unit = {:?}; {forma} usa {unidade} (lm não vai no fio, §3.6)", light.unit),
        ));
    }
    let posicao = &light.position;
    if !(posicao.x.is_finite() && posicao.y.is_finite() && posicao.z.is_finite()) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "lights.position",
            Some(id.to_owned()),
            "position tem NaN ou Inf",
        ));
    }
    check_range(report, "lights.intensity", light.intensity, 0.0, LIGHT_INTENSITY_MAX, Some(id));
    if !is_hex_color(&light.color) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "lights.color",
            Some(id.to_owned()),
            format!("color = {:?} não é #rrggbb", light.color),
        ));
    }
    if let Some(range) = light.range {
        check_positive(report, "lights.range", range, LIGHT_RANGE_MAX_M, Some(id));
    }
    match &light.direction {
        Some(d) => {
            let finito = d.x.is_finite() && d.y.is_finite() && d.z.is_finite();
            let comprimento = (d.x * d.x + d.y * d.y + d.z * d.z).sqrt();
            if !finito || (comprimento - 1.0).abs() > LIGHT_DIRECTION_UNIT_EPSILON {
                report.push(Issue::new(
                    IssueCode::InvalidScene,
                    "lights.direction",
                    Some(id.to_owned()),
                    format!("direction deve ser unitária (|d| = 1 ± ε); |d| = {comprimento}"),
                ));
            }
        }
        None if matches!(light.kind, LightKind::Spot | LightKind::Area) => {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "lights.direction",
                Some(id.to_owned()),
                "spot e área exigem direction",
            ));
        }
        None => {}
    }
    if light.kind == LightKind::Spot {
        match (light.inner_cone_deg, light.outer_cone_deg) {
            (Some(interno), Some(externo)) => {
                check_range(report, "lights.innerConeDeg", interno, 0.0, LIGHT_CONE_MAX_DEG, Some(id));
                check_range(report, "lights.outerConeDeg", externo, 0.0, LIGHT_CONE_MAX_DEG, Some(id));
                if interno.is_finite() && externo.is_finite() && interno > externo {
                    report.push(Issue::new(
                        IssueCode::InvalidScene,
                        "lights.innerConeDeg",
                        Some(id.to_owned()),
                        format!("cone interno ({interno}°) maior que o externo ({externo}°)"),
                    ));
                }
            }
            // Sem cone informado = derivado pelo renderizador (como `range`); com cone, os dois vêm juntos.
            (None, None) => {}
            _ => report.push(Issue::new(
                IssueCode::InvalidScene,
                "lights.innerConeDeg",
                Some(id.to_owned()),
                "innerConeDeg e outerConeDeg vêm juntos (ausentes = derivados pelo renderizador)",
            )),
        }
    }
    if light.kind == LightKind::Area {
        match (light.width, light.height) {
            (Some(largura), Some(altura)) => {
                check_positive(report, "lights.width", largura, LIGHT_AREA_SIDE_MAX_M, Some(id));
                check_positive(report, "lights.height", altura, LIGHT_AREA_SIDE_MAX_M, Some(id));
            }
            _ => report.push(Issue::new(
                IssueCode::InvalidScene,
                "lights.width",
                Some(id.to_owned()),
                "área exige width e height",
            )),
        }
    }
    if let Some(ies) = &light.ies {
        if !is_safe_texture_uri(ies) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "lights.ies",
                Some(id.to_owned()),
                format!("caminho IES {ies:?} inseguro"),
            ));
        }
    }
    if let Some(ies_data) = &light.ies_data {
        if ies_data.len() > 262_144 {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "lights.iesData",
                Some(id.to_owned()),
                "iesData excede 256 KiB".to_owned(),
            ));
        } else if let Err(err) = crate::ies::parse_str(ies_data) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "lights.iesData",
                Some(id.to_owned()),
                format!("iesData inválido: {err}"),
            ));
        }
    }
    if let Some(radius) = light.lamp_radius {
        check_positive(report, "lights.lampRadius", radius, LIGHT_AREA_SIDE_MAX_M, Some(id));
    }
    if let Some(color) = &light.diffuser_color {
        if !is_hex_color(color) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "lights.diffuserColor",
                Some(id.to_owned()),
                format!("diffuserColor = {color:?} não é #rrggbb"),
            ));
        }
    }
}

/// Valor em `(0, max]` (sem clamp): comprimentos e lados positivos.
fn check_positive(report: &mut ValidationReport, field: &str, value: f32, max: f32, id: Option<&str>) {
    finite_f32(report, field, value, id);
    if value.is_finite() && (value <= 0.0 || value > max) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            field,
            id.map(str::to_owned),
            format!("{field} = {value} fora de (0, {max}] (sem clamp)"),
        ));
    }
}

/// Features 1.3 presentes na cena ou no delta: aceitas e guardadas, ainda não renderizadas (`§6.2`).
#[derive(Debug, Default)]
struct FeatureNotes {
    tags: BTreeSet<&'static str>,
    unknown_slot: bool,
}

fn collect_features<'a>(materials: impl Iterator<Item = &'a SceneMaterial>, has_lights: bool) -> FeatureNotes {
    let mut notes = FeatureNotes::default();
    if has_lights {
        notes.tags.insert("lights");
    }
    for material in materials {
        if material.emissive.is_some() {
            notes.tags.insert("material.emissive");
        }
        if material.alpha_cutoff.is_some() {
            notes.tags.insert("material.alphaCutoff");
        }
        for texture in &material.textures {
            match texture.slot {
                TextureSlot::Metalness => {
                    notes.tags.insert("texture.slot.metalness");
                }
                TextureSlot::Ao => {
                    notes.tags.insert("texture.slot.ao");
                }
                TextureSlot::Emissive => {
                    notes.tags.insert("texture.slot.emissive");
                }
                TextureSlot::Unsupported => notes.unknown_slot = true,
                // W55: `height` é renderizado pelo POM; não é feature pendente.
                TextureSlot::Color | TextureSlot::Normal | TextureSlot::Roughness | TextureSlot::Height => {}
            }
        }
    }
    notes
}

/// Um aviso `feature_parsed_not_rendered` por tipo (`§6.2`); slot desconhecido sai como `unsupported_feature`.
fn emit_feature_warnings(report: &mut ValidationReport, notes: &FeatureNotes) {
    for tag in &notes.tags {
        report.push_warning(SceneWarning::new(
            WarningCode::FeatureParsedNotRendered,
            *tag,
            None,
            format!("{tag} é aceito e guardado pela 1.3; o render ainda não o usa (CONTRATO-CENA §6.2)"),
        ));
    }
    if notes.unknown_slot {
        report.push_warning(SceneWarning::new(
            WarningCode::UnsupportedMaterialField,
            "materials.textures.slot",
            None,
            "slot de textura desconhecido: aceito e ignorado, a cena não é recusada (CONTRATO-CENA §3.4)",
        ));
    }
}

fn validate_terrain(report: &mut ValidationReport, snapshot: &SceneSnapshot) {
    if !is_hex_color(&snapshot.terrain.plane_fallback.color) {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "terrain.planeFallback.color",
            None,
            "cor do plano de fallback não é #rrggbb",
        ));
    }
    check_range(
        report,
        "terrain.planeFallback.roughness",
        snapshot.terrain.plane_fallback.roughness,
        0.0,
        1.0,
        None,
    );
    let Some(entity_id) = &snapshot.terrain.entity_id else {
        return;
    };
    let Some(entity) = snapshot.entities.iter().find(|e| &e.id == entity_id) else {
        report.push_warning(SceneWarning::new(
            WarningCode::TerrainMissing,
            "terrain.entityId",
            Some(entity_id.clone()),
            "entidade de terreno ausente; o backend cai em ground.mode = plane com aviso (CONTRATO-CENA §3.8)",
        ));
        return;
    };
    if entity.kind != "terrain" {
        report.push(Issue::new(
            IssueCode::InvalidScene,
            "terrain.entityId",
            Some(entity_id.clone()),
            "terrain.entityId deve apontar para uma entidade kind = \"terrain\"",
        ));
    }
    if let Some(mesh_hash) = &snapshot.terrain.mesh_hash {
        let actual = entity.mesh.as_ref().map(|m| m.hash.as_str());
        if actual != Some(mesh_hash.as_str()) {
            report.push(Issue::new(
                IssueCode::InvalidScene,
                "terrain.meshHash",
                Some(entity_id.clone()),
                "meshHash do terreno não casa com a malha da entidade (CONTRATO-CENA §3.8)",
            ));
        }
    }
}

/// Confere o BLAKE3 de uma malha contra o hash declarado (`CONTRATO-CENA §5.1`).
///
/// É chamado **depois** de remontar o blob/chunks (F1.4); a validação estrutural não confere hash
/// porque a fixture de contrato usa hash zero de propósito (T-V1-001).
pub fn verify_mesh_hash(parts: &crate::scene::MeshParts<'_>, declared: &str) -> Result<(), Issue> {
    let computed = crate::hash::mesh_hash(parts);
    if computed == declared {
        Ok(())
    } else {
        Err(Issue::new(
            IssueCode::InvalidScene,
            "mesh.hash",
            None,
            format!("hash declarado {declared} difere do conteúdo ({computed})"),
        ))
    }
}

/// Decodifica e confere um blob inteiro (layout + tamanho + hash), devolvendo os arrays.
pub fn validate_mesh_binary(mesh: &SceneMesh, blob: &[u8]) -> Result<crate::scene::MeshArrays, Issue> {
    let arrays = mesh
        .decode_blob(blob)
        .map_err(|message| Issue::new(IssueCode::InvalidScene, "mesh.binary", None, message))?;
    verify_mesh_hash(&arrays.parts(&mesh.groups), &mesh.hash)?;
    Ok(arrays)
}
