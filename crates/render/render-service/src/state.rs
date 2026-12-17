//! Estado de cena do serviço: espelho, cache por `mesh.hash` e buffer de deltas do job.
//!
//! O estado só troca depois que a mensagem lógica inteira foi verificada (`PROTOCOLO §1.5`):
//! snapshot/delta é preparado em estruturas novas, validado e só então comutado — não existe cena
//! meio aplicada. O cache é indexado pelo `mesh.hash` (`CONTRATO-CENA §4.3`) e o refcount é
//! reconstruído a cada aplicação.
//!
//! Durante um job a cena é imutável (`CONTRATO-CENA §4.6`): deltas são guardados no
//! [`DeltaBuffer`] e aplicados no [`SceneState::finish_job`]. Um snapshot que chegue no meio do job
//! é **recusado** com `bad_request` (`PROTOCOLO §6.3`): o job pina a revisão e o host espera o
//! terminal, para que nenhum delta já acked seja descartado em silêncio.
//!
//! Se um delta do buffer falhar no terminal, os deltas **posteriores** (já acked) não somem: eles
//! continuam no buffer e o terminal pede `scene.resync` (`PROTOCOLO §3.3`), porque a revisão da
//! cena ficou atrás da que o host acreditava ter. O snapshot do resync é a autoridade e limpa a
//! cadeia antiga.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use render_core::cache::MeshCache;
use render_core::delta::{apply_delta_atomic_with_warnings, DeltaError};
use render_core::hash::scene_hash_field;
use render_core::limits::{Backend, Limits};
use render_core::scene::{
    DeltaOp, MaterialOverride, MeshArrays, SceneAxes, SceneDelta, SceneEntity, SceneHash, SceneLight, SceneMaterial, SceneMesh, SceneMirror, SceneSnapshot,
    SceneTexture, SceneUnits, Terrain, Visibility,
};
use render_core::validate::{validate_mesh_binary, validate_snapshot, verify_mesh_hash, Issue, IssueCode, SceneWarning, TexturePolicy};
use render_core::Camera;
use render_protocol::ResyncReason;
use serde_json::Value;

use crate::buffer::{BufferPush, DeltaBuffer};

/// Bytes de blob por `blobId`, já remontados e com BLAKE3 conferido pelo canal.
pub type BlobSet = BTreeMap<u64, Vec<u8>>;

/// Resultado de uma aplicação (ou bufferização) de cena.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApplyOutcome {
    /// Aplicado ao estado; `revision` é a nova revisão.
    Applied { revision: u64 },
    /// Delta recebido durante um job: acked e guardado, aplica depois do terminal.
    Buffered { revision: u64 },
}

/// Recusa de aplicação de cena.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ApplyError {
    /// Delta chegou antes de qualquer snapshot.
    NoSnapshot,
    /// `baseRevision` não é a revisão aplicada (`CONTRATO-CENA §4.2`).
    BaseRevisionMismatch { expected: u64, received: u64 },
    /// O blob referenciado pela malha não foi entregue.
    MissingBlob { blob_id: u64 },
    /// `mesh.shared` aponta para hash que não está na sessão nem na própria mensagem (`§3.3`).
    CacheLost { hash: String },
    /// Snapshot chegou durante um job: recusado sem tocar na cena (`PROTOCOLO §6.3`).
    JobActive,
    /// Cena inválida (`§7.2`); erro sem resync.
    InvalidScene(Vec<Issue>),
    /// Limite de cena/delta estourado (`§7.1`).
    Limit(String),
}

impl ApplyError {
    /// Motivo de `scene.resync` (`PROTOCOLO §3.3`), ou `None` quando o erro é fatal de cena.
    #[must_use]
    pub fn resync_reason(&self) -> Option<ResyncReason> {
        match self {
            Self::NoSnapshot | Self::BaseRevisionMismatch { .. } => Some(ResyncReason::BaseRevisionMismatch),
            Self::MissingBlob { .. } => Some(ResyncReason::BlobHash),
            Self::CacheLost { .. } => Some(ResyncReason::CacheLost),
            Self::Limit(_) => Some(ResyncReason::Limit),
            Self::JobActive | Self::InvalidScene(_) => None,
        }
    }

    fn from_issues(issues: Vec<Issue>) -> Self {
        let limit = issues
            .iter()
            .find(|issue| matches!(issue.code, IssueCode::SceneTooLarge | IssueCode::DeltaTooLarge));
        match limit {
            Some(issue) => Self::Limit(issue.message.clone()),
            None => Self::InvalidScene(issues),
        }
    }
}

impl From<DeltaError> for ApplyError {
    fn from(error: DeltaError) -> Self {
        match error {
            DeltaError::NoSnapshot => Self::NoSnapshot,
            DeltaError::BaseRevisionMismatch { expected, received } => Self::BaseRevisionMismatch { expected, received },
            DeltaError::Invalid(issues) => Self::from_issues(issues),
        }
    }
}

/// Cena preparada, ainda não comutada. Enquanto está aqui, o estado anterior continua válido.
#[derive(Debug, Clone)]
struct PreparedSnapshot {
    snapshot: SceneSnapshot,
    meshes: BTreeMap<String, Arc<MeshArrays>>,
    warnings: Vec<SceneWarning>,
}

/// Delta preparado (malhas decodificadas) para aplicação atômica.
#[derive(Debug, Clone)]
struct PreparedDelta {
    delta: SceneDelta,
    meshes: BTreeMap<String, Arc<MeshArrays>>,
    bytes: u64,
}

/// Elemento de `scene.delta` v2 (`upserts[]`): a mesma união do snapshot.
#[derive(Debug, Clone)]
enum UpsertElement {
    // Entidade é a maior variante (`clippy::large_enum_variant`); caixa mantém o `Vec` do delta barato.
    Entity(Box<SceneEntity>),
    Material(SceneMaterial),
    Texture(SceneTexture),
    Light(SceneLight),
}

impl UpsertElement {
    fn id(&self) -> &str {
        match self {
            Self::Entity(entity) => &entity.id,
            Self::Material(material) => &material.id,
            Self::Texture(texture) => &texture.id,
            Self::Light(light) => &light.id,
        }
    }
}

/// Delta v2 preparado: upserts tipados, removes por id e malhas já decodificadas.
#[derive(Debug, Clone)]
struct PreparedDeltaV2 {
    scene_revision: u64,
    upserts: Vec<UpsertElement>,
    removes: Vec<String>,
    meshes: BTreeMap<String, Arc<MeshArrays>>,
    bytes: u64,
}

/// Delta pronto para o buffer do job, nas duas formas do contrato.
#[derive(Debug, Clone)]
enum PreparedAnyDelta {
    V1(PreparedDelta),
    V2(PreparedDeltaV2),
}

impl PreparedAnyDelta {
    fn bytes(&self) -> u64 {
        match self {
            Self::V1(prepared) => prepared.bytes,
            Self::V2(prepared) => prepared.bytes,
        }
    }
}

/// Resultado do terminal de um job (`done`/`cancel`/`error`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct JobOutcome {
    /// Revisões aplicadas em ordem depois do terminal.
    pub applied: Vec<u64>,
    /// `Some` quando o host precisa responder com snapshot novo.
    pub resync: Option<ResyncReason>,
    /// Falha de aplicação do terminal (diagnóstico). Pode coexistir com `resync` quando há deltas
    /// já acked preservados no buffer; um `limit` nunca é inventado aqui (§3.3).
    pub error: Option<ApplyError>,
}

/// Metadados imutáveis do snapshot que o espelho não guarda (o delta da v1 não os altera).
#[derive(Debug, Clone)]
struct SnapshotMeta {
    contract: String,
    units: SceneUnits,
    axes: SceneAxes,
    scene_hash: SceneHash,
}

/// Estado da cena aplicada no processo.
#[derive(Debug, Clone)]
pub struct SceneState {
    limits: Limits,
    mirror: SceneMirror,
    meshes: MeshCache<Arc<MeshArrays>>,
    camera: Option<Camera>,
    terrain: Option<Terrain>,
    visibility: Option<Visibility>,
    overrides: BTreeMap<String, MaterialOverride>,
    /// Overrides que vieram no **snapshot** do projeto. O dono do mapa vivo é o
    /// `OverrideStore` do dispatch; este campo só existe para que o snapshot deixe de ser
    /// payload morto e seja semeado no store na primeira aplicação (`L7`: override do projeto
    /// aparece sem o host reenviar `overrides.state`).
    snapshot_overrides: BTreeMap<String, MaterialOverride>,
    meta: Option<SnapshotMeta>,
    /// Revisão exclusiva de atualizações rápidas de materiais (`scene.materials.update`, G-materiais-vivo):
    /// força atualização do buffer de materiais no próximo quadro sem mexer em `mirror.revision` nem malhas.
    material_rev: u64,
    job_active: bool,
    buffered: DeltaBuffer<PreparedAnyDelta>,
    post_job_resync: Option<ResyncReason>,
    /// Avisos da última aplicação (`CONTRATO-CENA §4.1`: op ignorada nunca é silenciosa).
    warnings: Vec<SceneWarning>,
    /// Elementos tocados pela última aplicação (delta v1/v2), para reupload só do que mudou.
    dirty: BTreeSet<String>,
}

impl Default for SceneState {
    fn default() -> Self {
        Self::new(Limits::desktop())
    }
}

impl SceneState {
    #[must_use]
    pub fn new(limits: Limits) -> Self {
        Self {
            limits,
            mirror: SceneMirror::new(),
            meshes: MeshCache::new(cache_capacity(limits)),
            camera: None,
            terrain: None,
            visibility: None,
            overrides: BTreeMap::new(),
            snapshot_overrides: BTreeMap::new(),
            meta: None,
            material_rev: 0,
            job_active: false,
            buffered: DeltaBuffer::new(),
            post_job_resync: None,
            warnings: Vec::new(),
            dirty: BTreeSet::new(),
        }
    }

    /// Limites do backend (`hello.render.limits`).
    #[must_use]
    pub fn limits(&self) -> Limits {
        self.limits
    }

    #[must_use]
    pub fn mirror(&self) -> &SceneMirror {
        &self.mirror
    }

    #[must_use]
    pub fn revision(&self) -> u64 {
        self.mirror.revision
    }

    /// Contador monotônico de atualizações rápidas de material em memória (`scene.materials.update`).
    #[must_use]
    pub const fn material_revision(&self) -> u64 {
        self.material_rev
    }

    #[must_use]
    pub fn has_snapshot(&self) -> bool {
        self.mirror.has_snapshot
    }

    #[must_use]
    pub fn camera(&self) -> Option<&Camera> {
        self.camera.as_ref()
    }

    #[must_use]
    pub fn terrain(&self) -> Option<&Terrain> {
        self.terrain.as_ref()
    }

    #[must_use]
    pub fn visibility(&self) -> Option<&Visibility> {
        self.visibility.as_ref()
    }

    #[must_use]
    pub fn overrides(&self) -> &BTreeMap<String, MaterialOverride> {
        &self.overrides
    }

    /// Overrides trazidos pelo último snapshot aplicado, **consumidos** na semeadura do
    /// [`crate::overrides::OverrideStore`] (`L7`). O `mem::take` evita readotar num delta
    /// posterior um override que o host já tenha limpado na sessão.
    #[must_use]
    pub fn take_snapshot_overrides(&mut self) -> BTreeMap<String, MaterialOverride> {
        std::mem::take(&mut self.snapshot_overrides)
    }

    /// Substitui o espelho de overrides. O dono é o [`crate::overrides::OverrideStore`] do
    /// `Dispatch` (F1.7/M2): override não é cena, então um snapshot novo não o apaga
    /// (`CONTRATO-CENA §3.1/§5.3` — o campo no snapshot fica só por compatibilidade).
    pub fn set_overrides(&mut self, overrides: BTreeMap<String, MaterialOverride>) {
        self.overrides = overrides;
    }

    /// Leitura do cache por `mesh.hash` (sem tocar no LRU).
    #[must_use]
    pub fn mesh(&self, hash: &str) -> Option<&Arc<MeshArrays>> {
        self.meshes.peek(hash)
    }

    #[must_use]
    pub fn cached_meshes(&self) -> usize {
        self.meshes.len()
    }

    #[must_use]
    pub fn cache_bytes(&self) -> usize {
        self.meshes.total_bytes()
    }

    #[must_use]
    pub fn job_active(&self) -> bool {
        self.job_active
    }

    #[must_use]
    pub fn buffered_deltas(&self) -> usize {
        self.buffered.len()
    }

    /// Visão `SceneSnapshot` da cena aplicada para um leitor de render (F1.10/F1.11).
    ///
    /// O job de still recebe um clone autocontido: não existe referência viva à sessão nem ao
    /// `Project.render`. O snapshot devolvido usa os metadados do último snapshot aplicado e as
    /// entidades/materiais/texturas do espelho corrente (deltas já aplicados).
    #[must_use]
    pub fn render_snapshot(&self) -> Option<SceneSnapshot> {
        let meta = self.meta.as_ref()?;
        if !self.mirror.has_snapshot {
            return None;
        }
        let mut hydrated_veg_hashes = std::collections::HashSet::new();
        let mut snapshot = SceneSnapshot {
            contract: meta.contract.clone(),
            project_id: self.mirror.project_id.clone(),
            project_name: self.mirror.project_name.clone(),
            revision: self.mirror.revision,
            units: meta.units.clone(),
            axes: meta.axes.clone(),
            scene_hash: meta.scene_hash.clone(),
            entities: self
                .mirror
                .entities
                .values()
                .map(|entity| {
                    if render_core::is_vegetation_entity_kind(&entity.kind) || render_core::is_vegetation_asset_kind(&entity.kind) {
                        if let Some(mesh) = entity.mesh.as_ref() {
                            if !hydrated_veg_hashes.insert(mesh.hash.clone()) {
                                return entity.clone();
                            }
                        }
                    }
                    self.hydrated(entity)
                })
                .collect(),
            materials: self.mirror.materials.values().cloned().collect(),
            textures: self.mirror.textures.values().cloned().collect(),
            lights: self.mirror.lights.values().cloned().collect(),
            camera: self.camera?,
            terrain: self.terrain.clone().unwrap_or_default(),
            visibility: self.visibility.clone().unwrap_or_default(),
            overrides: self.overrides.clone(),
        };
        snapshot.scene_hash = Self::content_scene_hash(&mut snapshot);
        Some(snapshot)
    }

    /// `sceneHash` de conteúdo (`CONTRATO-CENA §5.3`) do que o espelho tem AGORA (entidades, luzes e terreno).
    ///
    /// O host manda um hash fixo (`DV-74`: zeros) e `deltas` nunca o trocam, mas os caches do quadro (cascatas de sombra do
    /// sol, corte do TAA, sondas de GI, BVH das luzes) são chaveados por ele: mover uma luz ou mudar a altura de uma parede
    /// não invalidava nenhum, e a imagem ficava com a luz/sombra antigas (só somar ou tirar uma luz aparecia, porque a GI
    /// olha a contagem). Materiais e texturas ficam de fora: têm caminho próprio (`material_revision` e o `materials_fold`
    /// do grafo) e arrastar uma cor não pode zerar a GI.
    fn content_scene_hash(snapshot: &mut SceneSnapshot) -> SceneHash {
        let materials = std::mem::take(&mut snapshot.materials);
        let textures = std::mem::take(&mut snapshot.textures);
        let hash = scene_hash_field(snapshot);
        snapshot.materials = materials;
        snapshot.textures = textures;
        hash
    }

    /// Cópia da entidade com os arrays da malha preenchidos a partir do cache por `mesh.hash`.
    ///
    /// O espelho guarda malhas repetidas (ou já residentes na sessão) só com o hash (`shared`,
    /// `CONTRATO-CENA §3.3`) para não duplicar bytes; o leitor de render precisa da geometria
    /// completa (`MeshUploader` pula malha sem `positions`/`indices`). Hash ausente do cache deixa
    /// a malha como está: o upload a conta como pulada em vez de inventar geometria.
    fn hydrated(&self, entity: &SceneEntity) -> SceneEntity {
        let mut entity = entity.clone();
        if let Some(mesh) = entity.mesh.as_mut().filter(|mesh| mesh.positions.is_empty() || mesh.indices.is_empty()) {
            if let Some(arrays) = self.meshes.peek(&mesh.hash) {
                mesh.positions = arrays.positions.clone();
                mesh.normals = arrays.normals.clone();
                mesh.uvs = arrays.uvs.clone();
                mesh.indices = arrays.indices.clone();
                mesh.shared = false;
            }
        }
        entity
    }

    /// Avisos da última aplicação (ops ignoradas, terreno ausente, AABB recomputado).
    #[must_use]
    pub fn warnings(&self) -> &[SceneWarning] {
        &self.warnings
    }

    /// Consome os avisos para o chamador logar em `warn` e contar em `stats`.
    pub fn take_warnings(&mut self) -> Vec<SceneWarning> {
        std::mem::take(&mut self.warnings)
    }

    /// Elementos alterados pela última aplicação (ids de entidade/material/textura/luz).
    ///
    /// O uploader já reaproveita malha por `mesh.hash` e material por assinatura; este conjunto
    /// torna explícito **o que** mudou para quem quiser reavaliar só esses elementos.
    #[must_use]
    pub fn dirty_elements(&self) -> &BTreeSet<String> {
        &self.dirty
    }

    /// Consome o conjunto sujo (a próxima aplicação começa um novo conjunto).
    pub fn take_dirty_elements(&mut self) -> BTreeSet<String> {
        std::mem::take(&mut self.dirty)
    }

    /// Marca o começo do job: a cena fica imutável até [`Self::finish_job`].
    pub fn begin_job(&mut self) {
        self.job_active = true;
    }

    /// Aplica um snapshot (com os blobs já remontados) de forma atômica.
    ///
    /// Durante um job o snapshot é **recusado** (`PROTOCOLO §6.3`): o job pina a revisão e o host
    /// espera o terminal. Nada é preparado nem aplicado, e os deltas já acked continuam no buffer.
    pub fn apply_snapshot(&mut self, snapshot: SceneSnapshot, blobs: &BlobSet) -> Result<ApplyOutcome, ApplyError> {
        if self.job_active {
            return Err(ApplyError::JobActive);
        }
        let prepared = self.prepare_snapshot(snapshot, blobs)?;
        self.commit_snapshot(prepared);
        Ok(ApplyOutcome::Applied {
            revision: self.mirror.revision,
        })
    }

    /// Aplica um delta. Durante job: acked e bufferizado (`CONTRATO-CENA §4.6`).
    pub fn apply_delta(&mut self, delta: SceneDelta, blobs: &BlobSet) -> Result<ApplyOutcome, ApplyError> {
        let prepared = PreparedAnyDelta::V1(self.prepare_delta(delta, blobs)?);
        self.apply_prepared_any(prepared)
    }

    /// Aplica `scene.delta` v2: `upserts[]` insere ou substitui por id e `removes[]` apaga por id
    /// (id inexistente **não** é erro). A revisão tem de ser exatamente a atual + 1.
    ///
    /// A aplicação reaproveita o mesmo caminho atômico do delta 1.2 (`apply_delta_atomic` +
    /// cache de malhas/refcount) e marca só os ids tocados em [`Self::dirty_elements`].
    pub fn apply_scene_delta_v2(
        &mut self,
        scene_revision: u64,
        upserts: Vec<Value>,
        removes: Vec<String>,
        blobs: &BlobSet,
    ) -> Result<ApplyOutcome, ApplyError> {
        // Revisão antes dos blobs: um delta fora de ordem nunca deve virar `blob_hash`.
        if !self.mirror.has_snapshot {
            return Err(ApplyError::NoSnapshot);
        }
        if !self.job_active && scene_revision != self.mirror.revision.saturating_add(1) {
            return Err(ApplyError::BaseRevisionMismatch {
                expected: self.mirror.revision,
                received: scene_revision,
            });
        }
        let prepared = PreparedAnyDelta::V2(self.prepare_delta_v2(scene_revision, upserts, removes, blobs)?);
        self.apply_prepared_any(prepared)
    }

    fn apply_prepared_any(&mut self, prepared: PreparedAnyDelta) -> Result<ApplyOutcome, ApplyError> {
        if self.job_active {
            let bytes = prepared.bytes();
            return match self.buffered.push(prepared, bytes) {
                BufferPush::Buffered => Ok(ApplyOutcome::Buffered {
                    revision: self.mirror.revision,
                }),
                BufferPush::Overflow => {
                    // O buffer já foi limpo; o resync é pedido **depois** do job (§4.6).
                    self.post_job_resync = Some(ResyncReason::Limit);
                    Ok(ApplyOutcome::Buffered {
                        revision: self.mirror.revision,
                    })
                }
            };
        }
        self.warnings.clear();
        self.dirty.clear();
        let revision = self.apply_prepared_delta(prepared)?;
        Ok(ApplyOutcome::Applied { revision })
    }

    /// Fecha o job e aplica, em ordem, os deltas bufferizados.
    ///
    /// Uma falha interrompe a aplicação, mas os deltas **posteriores já acked** ficam no buffer e o
    /// terminal pede `scene.resync` (`PROTOCOLO §3.3/§6.3`): a cena ficou numa revisão anterior à
    /// que o host acreditava ter, então só um snapshot novo reconcilia sem perder nada.
    pub fn finish_job(&mut self) -> JobOutcome {
        self.job_active = false;
        self.warnings.clear();
        self.dirty.clear();
        if let Some(reason) = self.post_job_resync.take() {
            self.buffered.clear();
            return JobOutcome {
                applied: Vec::new(),
                resync: Some(reason),
                error: None,
            };
        }

        let mut outcome = JobOutcome::default();
        let mut failure: Option<ApplyError> = None;
        let mut queued = self.buffered.drain().into_iter();
        for prepared in queued.by_ref() {
            match self.apply_prepared_delta(prepared) {
                Ok(revision) => outcome.applied.push(revision),
                Err(error) => {
                    failure = Some(error);
                    break;
                }
            }
        }
        // Preserva o resto em vez de descartar: esses deltas já receberam ack do host.
        for prepared in queued {
            let bytes = prepared.bytes();
            if self.buffered.push(prepared, bytes) == BufferPush::Overflow {
                self.post_job_resync = Some(ResyncReason::Limit);
            }
        }
        if let Some(reason) = self.post_job_resync.take() {
            self.buffered.clear();
            outcome.resync = Some(reason);
            outcome.error = None;
            return outcome;
        }

        if let Some(error) = failure {
            // `BaseRevisionMismatch` é o motivo coerente quando sobra delta acked: o host está à
            // frente da cena e precisa reenviar o snapshot.
            outcome.resync = error
                .resync_reason()
                .or_else(|| (!self.buffered.is_empty()).then_some(ResyncReason::BaseRevisionMismatch));
            outcome.error = Some(error);
        }
        outcome
    }

    fn apply_prepared_delta(&mut self, prepared: PreparedAnyDelta) -> Result<u64, ApplyError> {
        match prepared {
            PreparedAnyDelta::V1(prepared) => self.apply_prepared_delta_v1(prepared),
            PreparedAnyDelta::V2(prepared) => self.apply_prepared_delta_v2(prepared),
        }
    }

    fn apply_prepared_delta_v1(&mut self, prepared: PreparedDelta) -> Result<u64, ApplyError> {
        let warnings = apply_delta_atomic_with_warnings(&mut self.mirror, &prepared.delta, &self.limits)?;
        self.mark_dirty_ops(&prepared.delta.ops);
        for (hash, arrays) in prepared.meshes {
            let bytes = mesh_bytes(&arrays);
            self.meshes.insert(hash, arrays, bytes);
        }
        self.recount_refs();
        // `CONTRATO-CENA §3.3/§4.3`: remover a última entidade libera o buffer do hash.
        self.release_unused();
        self.meshes.evict_lru(self.meshes.capacity_bytes());
        self.warnings.extend(warnings);
        Ok(self.mirror.revision)
    }

    fn apply_prepared_delta_v2(&mut self, prepared: PreparedDeltaV2) -> Result<u64, ApplyError> {
        let PreparedDeltaV2 {
            scene_revision,
            upserts,
            removes,
            meshes,
            bytes: _,
        } = prepared;
        if scene_revision != self.mirror.revision.saturating_add(1) {
            return Err(ApplyError::BaseRevisionMismatch {
                expected: self.mirror.revision,
                received: scene_revision,
            });
        }
        let upsert_ids: BTreeSet<&str> = upserts.iter().map(UpsertElement::id).collect();
        if let Some(id) = removes.iter().find(|id| upsert_ids.contains(id.as_str())) {
            return Err(v2_issue("removes", Some(id.clone()), "id aparece em upserts e removes do mesmo scene.delta v2"));
        }

        // Ordem segura de dependência, como o delta 1.2: texturas, materiais, entidades, luzes;
        // remoções de material/textura por último para não derrubar referência ainda em uso.
        let mut ops = Vec::new();
        for element in &upserts {
            if let UpsertElement::Texture(texture) = element {
                ops.push(if self.mirror.textures.contains_key(&texture.id) {
                    DeltaOp::TextureUpdate { texture: texture.clone() }
                } else {
                    DeltaOp::TextureAdd { texture: texture.clone() }
                });
            }
        }
        for element in &upserts {
            if let UpsertElement::Material(material) = element {
                ops.push(if self.mirror.materials.contains_key(&material.id) {
                    DeltaOp::MaterialUpdate { material: material.clone() }
                } else {
                    DeltaOp::MaterialAdd { material: material.clone() }
                });
            }
        }
        for id in &removes {
            if self.mirror.entities.contains_key(id) {
                ops.push(DeltaOp::EntityRemove { id: id.clone() });
            }
        }
        for element in &upserts {
            if let UpsertElement::Entity(entity) = element {
                ops.push(if self.mirror.entities.contains_key(&entity.id) {
                    DeltaOp::EntityUpdate {
                        entity: entity.as_ref().clone(),
                    }
                } else {
                    DeltaOp::EntityAdd {
                        entity: entity.as_ref().clone(),
                    }
                });
            }
        }
        for element in &upserts {
            if let UpsertElement::Light(light) = element {
                ops.push(if self.mirror.lights.contains_key(&light.id) {
                    DeltaOp::LightUpdate { light: light.clone() }
                } else {
                    DeltaOp::LightAdd { light: light.clone() }
                });
            }
        }
        // Luz removida/desligada na planta: sem este laço o `remove` v2 ignorava a luz e ela continuava acesa no render.
        for id in &removes {
            if self.mirror.lights.contains_key(id) {
                ops.push(DeltaOp::LightRemove { id: id.clone() });
            }
        }
        for id in &removes {
            if self.mirror.materials.contains_key(id) {
                ops.push(DeltaOp::MaterialRemove { id: id.clone() });
            }
        }
        for id in &removes {
            if self.mirror.textures.contains_key(id) {
                ops.push(DeltaOp::TextureRemove { id: id.clone() });
            }
        }

        let delta = SceneDelta {
            base_revision: self.mirror.revision,
            revision: scene_revision,
            ops,
        };
        let warnings = if delta.ops.is_empty() {
            // Só `removes` de ids inexistentes: nada muda além da revisão (não é erro).
            self.mirror.revision = scene_revision;
            Vec::new()
        } else {
            apply_delta_atomic_with_warnings(&mut self.mirror, &delta, &self.limits)?
        };
        self.mark_dirty_ops(&delta.ops);
        for (hash, arrays) in meshes {
            let bytes = mesh_bytes(&arrays);
            self.meshes.insert(hash, arrays, bytes);
        }
        self.recount_refs();
        self.release_unused();
        self.meshes.evict_lru(self.meshes.capacity_bytes());
        self.warnings.extend(warnings);
        Ok(self.mirror.revision)
    }

    fn mark_dirty_ops(&mut self, ops: &[DeltaOp]) {
        for op in ops {
            match op {
                DeltaOp::EntityAdd { entity } | DeltaOp::EntityUpdate { entity } => {
                    self.dirty.insert(entity.id.clone());
                }
                DeltaOp::EntityRemove { id } => {
                    self.dirty.insert(id.clone());
                }
                DeltaOp::MaterialAdd { material } | DeltaOp::MaterialUpdate { material } => {
                    self.dirty.insert(material.id.clone());
                }
                DeltaOp::MaterialRemove { id } => {
                    self.dirty.insert(id.clone());
                }
                DeltaOp::TextureAdd { texture } | DeltaOp::TextureUpdate { texture } => {
                    self.dirty.insert(texture.id.clone());
                }
                DeltaOp::TextureRemove { id } => {
                    self.dirty.insert(id.clone());
                }
                DeltaOp::LightAdd { light } | DeltaOp::LightUpdate { light } => {
                    self.dirty.insert(light.id.clone());
                }
                DeltaOp::LightRemove { id } => {
                    self.dirty.insert(id.clone());
                }
                DeltaOp::Ignored { .. } => {}
            }
        }
    }

    fn prepare_snapshot(&self, mut snapshot: SceneSnapshot, blobs: &BlobSet) -> Result<PreparedSnapshot, ApplyError> {
        // Teto de memória **antes** de materializar: o mesmo blob pode ser referenciado por N
        // entidades. O envelope limita o blob declarado, não a soma expandida.
        let expanded = expanded_snapshot_bytes(&snapshot);
        if expanded > self.limits.max_snapshot_bytes {
            return Err(ApplyError::Limit(format!(
                "snapshot expandido tem {expanded} bytes; limite {} (CONTRATO-CENA §7.1)",
                self.limits.max_snapshot_bytes
            )));
        }

        let mut meshes = BTreeMap::new();
        // Duas passadas: primeiro as malhas donas (blob/inline), depois as `shared`, para que a
        // ordem das entidades no snapshot não decida se a referência resolve (`§3.3`).
        for entity in &mut snapshot.entities {
            self.resolve_mesh(entity, blobs, &mut meshes, false)?;
        }
        for entity in &mut snapshot.entities {
            self.resolve_mesh(entity, blobs, &mut meshes, true)?;
        }
        let report = validate_snapshot(&snapshot, &self.limits, self.texture_policy());
        if !report.is_valid() {
            return Err(ApplyError::from_issues(report.issues));
        }
        Ok(PreparedSnapshot {
            snapshot,
            meshes,
            warnings: report.warnings,
        })
    }

    fn prepare_delta(&self, mut delta: SceneDelta, blobs: &BlobSet) -> Result<PreparedDelta, ApplyError> {
        let mut meshes = BTreeMap::new();
        for op in &mut delta.ops {
            match op {
                DeltaOp::EntityAdd { entity } | DeltaOp::EntityUpdate { entity } => {
                    self.resolve_mesh(entity, blobs, &mut meshes, false)?;
                    self.resolve_mesh(entity, blobs, &mut meshes, true)?;
                }
                _ => {}
            }
        }
        let json_bytes = serde_json::to_vec(&delta).map_or(0, |bytes| bytes.len() as u64);
        let mesh_bytes: u64 = meshes.values().map(|arrays| mesh_bytes(arrays) as u64).sum();
        let bytes = json_bytes.saturating_add(mesh_bytes);
        Ok(PreparedDelta { delta, meshes, bytes })
    }

    fn prepare_delta_v2(&self, scene_revision: u64, upserts: Vec<Value>, removes: Vec<String>, blobs: &BlobSet) -> Result<PreparedDeltaV2, ApplyError> {
        let mut json_bytes = 0_u64;
        let mut typed = Vec::with_capacity(upserts.len());
        let mut meshes = BTreeMap::new();
        for (index, value) in upserts.into_iter().enumerate() {
            json_bytes = json_bytes.saturating_add(serde_json::to_vec(&value).map_or(0, |bytes| bytes.len() as u64));
            let mut element = parse_upsert(index, value)?;
            if let UpsertElement::Entity(entity) = &mut element {
                self.resolve_mesh(entity.as_mut(), blobs, &mut meshes, false)?;
                self.resolve_mesh(entity.as_mut(), blobs, &mut meshes, true)?;
            }
            typed.push(element);
        }
        for id in &removes {
            json_bytes = json_bytes.saturating_add(id.len() as u64);
        }
        let mesh_bytes: u64 = meshes.values().map(|arrays| mesh_bytes(arrays) as u64).sum();
        Ok(PreparedDeltaV2 {
            scene_revision,
            upserts: typed,
            removes,
            meshes,
            bytes: json_bytes.saturating_add(mesh_bytes),
        })
    }

    /// Decodifica a malha binária e resolve `mesh.shared` contra a mensagem e o cache da sessão.
    ///
    /// A malha binária passa por `validate_mesh_binary` (layout + BLAKE3 do fluxo `HSM1`); o
    /// BLAKE3 do blob já foi conferido pelo reassembler do canal. Blobs repetidos por entidade são
    /// deduplicados por `mesh.hash`: só a primeira entidade materializa os arrays e as demais
    /// viram `shared` — sem N cópias na memória (`CONTRATO-CENA §3.3`).
    fn resolve_mesh(
        &self,
        entity: &mut SceneEntity,
        blobs: &BlobSet,
        resolved: &mut BTreeMap<String, Arc<MeshArrays>>,
        shared_pass: bool,
    ) -> Result<(), ApplyError> {
        let Some(mesh) = entity.mesh.as_mut() else {
            return Ok(());
        };
        if mesh.shared != shared_pass {
            return Ok(());
        }

        // Hash já resolvido nesta mensagem: reusa em vez de materializar outra cópia.
        if !mesh.shared && resolved.contains_key(&mesh.hash) {
            compartilhar(mesh);
            return Ok(());
        }

        if let Some(binary) = mesh.binary.clone() {
            let blob = blobs.get(&binary.blob_id).ok_or(ApplyError::MissingBlob { blob_id: binary.blob_id })?;
            let arrays = validate_mesh_binary(mesh, blob).map_err(|issue| ApplyError::from_issues(vec![issue]))?;
            let arrays = Arc::new(arrays);
            if self.meshes.contains(&mesh.hash) {
                // Já está no cache da sessão (delta atualiza só a entidade; bytes são deduplicados).
                compartilhar(mesh);
            } else {
                // Materializa os arrays na entidade dona; `shared` continua só com o hash (§3.3).
                mesh.positions = arrays.positions.clone();
                mesh.normals = arrays.normals.clone();
                mesh.uvs = arrays.uvs.clone();
                mesh.indices = arrays.indices.clone();
                mesh.vertex_count = (arrays.positions.len() / 3) as u32;
                mesh.index_count = arrays.indices.len() as u32;
                mesh.binary = None;
                mesh.shared = false;
            }
            resolved.insert(mesh.hash.clone(), arrays);
            return Ok(());
        }

        if mesh.shared {
            let hash = mesh.hash.clone();
            if resolved.contains_key(&hash) {
                return Ok(());
            }
            let Some(arrays) = self.meshes.peek(&hash).cloned() else {
                return Err(ApplyError::CacheLost { hash });
            };
            resolved.insert(hash, arrays);
            return Ok(());
        }

        // Malha inline: confere o hash declarado (`CONTRATO-CENA §5.1`) e entra no cache pelo
        // hash para que `shared` funcione na sequência.
        if mesh.has_valid_hash_shape() {
            let arrays = MeshArrays {
                positions: mesh.positions.clone(),
                normals: mesh.normals.clone(),
                uvs: mesh.uvs.clone(),
                indices: mesh.indices.clone(),
            };
            verify_mesh_hash(&arrays.parts(&mesh.groups), &mesh.hash).map_err(|issue| ApplyError::from_issues(vec![issue]))?;
            if resolved.contains_key(&mesh.hash) || self.meshes.contains(&mesh.hash) {
                compartilhar(mesh);
            } else {
                resolved.insert(mesh.hash.clone(), Arc::new(arrays));
            }
        }
        Ok(())
    }

    fn commit_snapshot(&mut self, prepared: PreparedSnapshot) {
        let PreparedSnapshot { snapshot, meshes, warnings } = prepared;
        self.meta = Some(SnapshotMeta {
            contract: snapshot.contract.clone(),
            units: snapshot.units.clone(),
            axes: snapshot.axes.clone(),
            scene_hash: snapshot.scene_hash.clone(),
        });
        let mut refs: BTreeMap<String, u32> = BTreeMap::new();
        for entity in &snapshot.entities {
            if let Some(mesh) = &entity.mesh {
                *refs.entry(mesh.hash.clone()).or_default() += 1;
            }
        }

        let mut cache = MeshCache::new(cache_capacity(self.limits));
        for (hash, arrays) in meshes {
            let bytes = mesh_bytes(&arrays);
            cache.insert(hash, arrays, bytes);
        }
        for (hash, count) in refs {
            cache.set_refs(&hash, count);
        }
        cache.evict_lru(cache.capacity_bytes());

        self.meshes = cache;
        self.mirror.load_snapshot(&snapshot);
        self.camera = Some(snapshot.camera);
        self.terrain = Some(snapshot.terrain);
        self.visibility = Some(snapshot.visibility);
        // O snapshot não **alimenta** o espelho vivo (o dono é o `OverrideStore`); guarda o mapa
        // do projeto para o dispatch semear o store uma vez (`L7`, `M2`).
        self.snapshot_overrides = snapshot.overrides;
        // Snapshot novo é a autoridade: deltas preservados de uma cadeia que falhou no terminal
        // ficam obsoletos (`PROTOCOLO §3.3`). Um snapshot só chega aqui fora de job.
        self.buffered.clear();
        // `snapshot.overrides` não apaga um override aplicado pelo host (`M2`,
        // `CONTRATO-CENA §5.3`); a semeadura é feita por `Dispatch::adopt_snapshot_overrides`.
        self.warning_reset_after_snapshot(warnings);
    }

    fn warning_reset_after_snapshot(&mut self, warnings: Vec<SceneWarning>) {
        self.material_rev = 0;
        self.warnings = warnings;
        self.dirty.clear();
    }

    /// Atualiza apenas materiais e texturas **no mesmo espelho** (`scene.materials.update`),
    /// sem remontar entidades nem invalidar o cache de malhas (`G-materiais-vivo`).
    pub fn update_materials_in_place(&mut self, materials: Vec<SceneMaterial>, textures: Vec<SceneTexture>) -> Result<usize, ApplyError> {
        if !self.has_snapshot() {
            return Err(ApplyError::NoSnapshot);
        }
        if self.job_active {
            return Err(ApplyError::JobActive);
        }
        let mut updated = 0_usize;
        for material in materials {
            self.mirror.materials.insert(material.id.clone(), material);
            updated += 1;
        }
        for texture in textures {
            self.mirror.textures.insert(texture.id.clone(), texture);
        }
        if updated > 0 {
            self.material_rev = self.material_rev.saturating_add(1);
        }
        Ok(updated)
    }

    fn recount_refs(&mut self) {
        let hashes: Vec<String> = self.meshes.hashes().into_iter().cloned().collect();
        for hash in hashes {
            self.meshes.set_refs(&hash, 0);
        }
        let mut refs: BTreeMap<String, u32> = BTreeMap::new();
        for entity in self.mirror.entities.values() {
            if let Some(mesh) = &entity.mesh {
                *refs.entry(mesh.hash.clone()).or_default() += 1;
            }
        }
        for (hash, count) in refs {
            self.meshes.set_refs(&hash, count);
        }
    }

    /// Libera hashes sem nenhuma entidade (`CONTRATO-CENA §4.3`: a última referência solta o
    /// buffer). O LRU sob pressão roda depois, mas nunca remove hash em uso.
    fn release_unused(&mut self) {
        let unused: Vec<String> = self.meshes.hashes().into_iter().filter(|hash| self.meshes.refs(hash) == 0).cloned().collect();
        for hash in unused {
            self.meshes.remove(&hash);
        }
    }

    fn texture_policy(&self) -> TexturePolicy {
        match self.limits.backend {
            Backend::Desktop => TexturePolicy::RejectTooLarge,
            Backend::Web => TexturePolicy::DownscaleAnnounced,
        }
    }
}

/// Erro de forma de um `upsert`/`remove` v2, sem resync (delta malformado é `bad_request`).
fn v2_issue(field: &str, id: Option<String>, message: impl Into<String>) -> ApplyError {
    ApplyError::InvalidScene(vec![Issue::new(IssueCode::InvalidScene, field, id, message)])
}

/// Classifica um `upserts[]` v2 pela forma do elemento (o contrato não traz tag de tipo).
///
/// Os marcadores são os campos obrigatórios de cada tipo do snapshot: textura tem `mime`/`uri`,
/// entidade tem `transform`/`visible`/`mesh`, material tem `gloss`/`doubleSided`/`uvSource` e luz
/// tem `position`/`intensity`/`unit`. Forma ambígua ou desconhecida é recusa explícita.
fn parse_upsert(index: usize, value: Value) -> Result<UpsertElement, ApplyError> {
    let field = format!("upserts[{index}]");
    let Some(object) = value.as_object() else {
        return Err(v2_issue(&field, None, "upsert deve ser um objeto"));
    };
    let texture = object.contains_key("mime") || object.contains_key("uri");
    let entity = object.contains_key("transform") || object.contains_key("visible") || object.contains_key("mesh") || object.contains_key("materialIds");
    let material = object.contains_key("gloss")
        || object.contains_key("doubleSided")
        || object.contains_key("uvSource")
        || object.contains_key("textureMapping")
        || object.contains_key("alphaMode");
    let light = object.contains_key("position") || object.contains_key("intensity") || object.contains_key("unit");
    let parsers = [texture, entity, material, light].into_iter().filter(|chosen| *chosen).count();
    if parsers != 1 {
        return Err(v2_issue(
            &field,
            None,
            "upsert sem forma única de entity/material/texture/light (CONTRATO-CENA §3)",
        ));
    }
    let decode_error = |target: &str, error: serde_json::Error| v2_issue(&field, None, format!("{target} inválido: {error}"));
    if texture {
        return serde_json::from_value(value)
            .map(UpsertElement::Texture)
            .map_err(|error| decode_error("texture", error));
    }
    if entity {
        return serde_json::from_value(value)
            .map(|entity| UpsertElement::Entity(Box::new(entity)))
            .map_err(|error| decode_error("entity", error));
    }
    if material {
        return serde_json::from_value(value)
            .map(UpsertElement::Material)
            .map_err(|error| decode_error("material", error));
    }
    serde_json::from_value(value)
        .map(UpsertElement::Light)
        .map_err(|error| decode_error("light", error))
}

/// Teto do cache de malhas: o próprio limite de snapshot do backend. O cache ainda só evicta
/// entradas **sem referência**; geometria em uso nunca é descartada.
fn cache_capacity(limits: Limits) -> usize {
    usize::try_from(limits.max_snapshot_bytes).unwrap_or(usize::MAX)
}

/// Marca a malha como `shared`: o cache já contém o hash, então a entidade não carrega cópia.
fn compartilhar(mesh: &mut SceneMesh) {
    mesh.positions = Vec::new();
    mesh.normals = Vec::new();
    mesh.uvs = Vec::new();
    mesh.indices = Vec::new();
    mesh.binary = None;
    mesh.shared = true;
}

/// Soma dos arrays **expandidos** por hash único (`A1`): o mesmo blob repetido em N entidades
/// conta uma vez porque `resolve_mesh` deduplica por `mesh.hash`. Blobs distintos somam.
fn expanded_snapshot_bytes(snapshot: &SceneSnapshot) -> u64 {
    let mut per_hash: BTreeMap<&str, u64> = BTreeMap::new();
    for entity in &snapshot.entities {
        let Some(mesh) = &entity.mesh else { continue };
        if mesh.shared {
            continue;
        }
        let bytes = expanded_mesh_bytes(mesh);
        per_hash
            .entry(mesh.hash.as_str())
            .and_modify(|current| *current = (*current).max(bytes))
            .or_insert(bytes);
    }
    per_hash.values().copied().sum()
}

/// Estimativa conservadora (maior entre declarado e arrays inline) dos bytes materializados.
fn expanded_mesh_bytes(mesh: &SceneMesh) -> u64 {
    let vertex = u64::from(mesh.vertex_count);
    let index = u64::from(mesh.index_count);
    let attributes = match &mesh.binary {
        Some(binary) => 3 + if binary.layout.normals.is_some() { 3 } else { 0 } + if binary.layout.uvs.is_some() { 2 } else { 0 },
        None => 3 + if mesh.normals.is_empty() { 0 } else { 3 } + if mesh.uvs.is_empty() { 0 } else { 2 },
    };
    let declared = vertex.saturating_mul(attributes).saturating_mul(4).saturating_add(index.saturating_mul(4));
    let inline = ((mesh.positions.len() + mesh.normals.len() + mesh.uvs.len() + mesh.indices.len()) as u64).saturating_mul(4);
    declared.max(inline)
}

/// Bytes aproximados de uma malha (arrays do fluxo canônico).
#[must_use]
pub fn mesh_bytes(arrays: &MeshArrays) -> usize {
    (arrays.positions.len() + arrays.normals.len() + arrays.uvs.len() + arrays.indices.len()) * std::mem::size_of::<f32>()
}

/// Reexport de conveniência para quem monta um estado web.
#[must_use]
pub fn web_state() -> SceneState {
    SceneState::new(Limits::web())
}

/// Conjunto de hashes usados por uma cena (diagnóstico e testes de cache).
#[must_use]
pub fn used_hashes(snapshot: &SceneSnapshot) -> BTreeSet<String> {
    snapshot
        .entities
        .iter()
        .filter_map(|entity| entity.mesh.as_ref().map(|mesh| mesh.hash.clone()))
        .collect()
}

#[cfg(test)]
mod live_material_tests {
    use super::*;
    use render_core::scene::{SceneAxes, SceneHash, SceneUnits, Terrain, Visibility};

    #[test]
    fn update_materials_in_place_updates_mirror_without_changing_scene_revision() {
        let mut state = SceneState::default();
        let snap = SceneSnapshot {
            contract: "render-scene/1.2".to_owned(),
            project_id: "p1".to_owned(),
            project_name: "Teste".to_owned(),
            revision: 3,
            units: SceneUnits::default(),
            axes: SceneAxes::default(),
            scene_hash: SceneHash::sha256("0".repeat(64)),
            entities: Vec::new(),
            materials: Vec::new(),
            textures: Vec::new(),
            lights: Vec::new(),
            camera: Camera::default(),
            terrain: Terrain::default(),
            visibility: Visibility::default(),
            overrides: BTreeMap::new(),
        };
        assert_eq!(state.update_materials_in_place(Vec::new(), Vec::new()), Err(ApplyError::NoSnapshot));
        state.apply_snapshot(snap, &BlobSet::new()).expect("snapshot");
        let mat: SceneMaterial = serde_json::from_value(serde_json::json!({
            "id": "mat_tinta",
            "name": "Tinta",
            "color": "#ff0000",
            "gloss": 0.5,
            "opacity": 1.0
        }))
        .expect("mat");
        let updated = state.update_materials_in_place(vec![mat], Vec::new()).expect("update ok");
        assert_eq!(updated, 1);
        assert_eq!(state.revision(), 3);
        assert_eq!(state.material_revision(), 1);
        assert_eq!(state.mirror().materials.get("mat_tinta").map(|m| m.color.as_str()), Some("#ff0000"));
    }
}

#[cfg(test)]
mod binary_incremental_tests {
    use super::*;
    use render_core::hash::mesh_hash;
    use render_core::scene::{MeshGroup, MeshParts, SceneAxes, SceneHash, SceneUnits, Terrain, Visibility};
    use render_protocol::blob::{blake3_hex, BlobHeader, BlobKind, FLAG_LAST_CHUNK, HEADER_VERSION};
    use render_protocol::Message;

    use crate::scene_channel::SceneChannel;

    fn pack_aligned_f32(blob: &mut Vec<u8>, data: &[f32]) -> u64 {
        while !blob.len().is_multiple_of(16) {
            blob.push(0);
        }
        let off = blob.len() as u64;
        for v in data {
            blob.extend_from_slice(&v.to_le_bytes());
        }
        off
    }

    fn pack_aligned_u32(blob: &mut Vec<u8>, data: &[u32]) -> u64 {
        while !blob.len().is_multiple_of(16) {
            blob.push(0);
        }
        let off = blob.len() as u64;
        for v in data {
            blob.extend_from_slice(&v.to_le_bytes());
        }
        off
    }

    fn tri_hash(pos: &[f32], idx: &[u32]) -> String {
        mesh_hash(&MeshParts {
            vertex_count: (pos.len() / 3) as u32,
            index_count: idx.len() as u32,
            positions: pos,
            normals: &[],
            uvs: &[],
            indices: idx,
            groups: &[MeshGroup {
                start: 0,
                count: idx.len() as u32,
                material_id: None,
            }],
        })
    }

    fn wrap_hsr1(seq: u32, blob_id: u32, payload: &[u8]) -> Vec<u8> {
        let header = BlobHeader {
            version: HEADER_VERSION,
            kind: BlobKind::Scene,
            flags: FLAG_LAST_CHUNK,
            seq,
            blob_id,
            chunk_index: 0,
            chunk_count: 1,
            payload_len: payload.len() as u32,
        }
        .encode();
        let mut frame = Vec::with_capacity(header.len() + payload.len());
        frame.extend_from_slice(&header);
        frame.extend_from_slice(payload);
        frame
    }

    #[test]
    fn multi_mesh_binary_blob_and_shared_incremental_delta_work_end_to_end() {
        let mut channel = SceneChannel::desktop();
        let mut state = SceneState::default();

        let p1 = vec![0.0_f32, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0];
        let i1 = vec![0_u32, 1, 2];
        let h1 = tri_hash(&p1, &i1);

        let p2 = vec![0.0_f32, 0.0, 1.0, 2.0, 0.0, 1.0, 0.0, 2.0, 1.0];
        let i2 = vec![0_u32, 1, 2];
        let h2 = tri_hash(&p2, &i2);

        let mut blob = Vec::new();
        let o1_p = pack_aligned_f32(&mut blob, &p1);
        let o1_i = pack_aligned_u32(&mut blob, &i1);
        let o2_p = pack_aligned_f32(&mut blob, &p2);
        let o2_i = pack_aligned_u32(&mut blob, &i2);
        while !blob.len().is_multiple_of(16) {
            blob.push(0);
        }
        let blob_hash = format!("blake3:{}", blake3_hex(&blob));

        let snap_msg: Message = serde_json::from_value(serde_json::json!({
            "t": "scene.snapshot",
            "seq": 2,
            "snapshot": {
                "contract": "render-scene/1.2",
                "projectId": "proj-bin",
                "projectName": "Projeto Binario",
                "revision": 1,
                "units": SceneUnits::default(),
                "axes": SceneAxes::default(),
                "sceneHash": SceneHash::sha256("0".repeat(64)),
                "entities": [
                    {
                        "id": "e1",
                        "kind": "wall",
                        "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
                        "visible": true,
                        "mesh": {
                            "vertexCount": 3,
                            "indexCount": 3,
                            "positions": [],
                            "indices": [],
                            "groups": [{ "start": 0, "count": 3, "materialId": null }],
                            "hash": h1,
                            "binary": {
                                "blobId": 1,
                                "byteLength": blob.len(),
                                "layout": {
                                    "positions": { "offset": o1_p, "type": "f32x3" },
                                    "indices": { "offset": o1_i, "type": "u32" }
                                }
                            }
                        }
                    },
                    {
                        "id": "e2",
                        "kind": "wall",
                        "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 5,0,0,1],
                        "visible": true,
                        "mesh": {
                            "vertexCount": 3,
                            "indexCount": 3,
                            "positions": [],
                            "indices": [],
                            "groups": [{ "start": 0, "count": 3, "materialId": null }],
                            "hash": h1,
                            "shared": true
                        }
                    },
                    {
                        "id": "e3",
                        "kind": "slab",
                        "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
                        "visible": true,
                        "mesh": {
                            "vertexCount": 3,
                            "indexCount": 3,
                            "positions": [],
                            "indices": [],
                            "groups": [{ "start": 0, "count": 3, "materialId": null }],
                            "hash": h2,
                            "binary": {
                                "blobId": 1,
                                "byteLength": blob.len(),
                                "layout": {
                                    "positions": { "offset": o2_p, "type": "f32x3" },
                                    "indices": { "offset": o2_i, "type": "u32" }
                                }
                            }
                        }
                    }
                ],
                "materials": [],
                "textures": [],
                "camera": Camera::default(),
                "terrain": Terrain::default(),
                "visibility": Visibility::default(),
                "overrides": BTreeMap::<String, MaterialOverride>::new()
            },
            "blobs": [{
                "id": 1,
                "kind": "mesh",
                "byteLength": blob.len(),
                "chunks": 1,
                "hash": blob_hash
            }]
        }))
        .expect("valid snapshot message");

        let resp = channel.on_json(snap_msg, &mut state, 0).expect("json accepted");
        assert_eq!(resp.awaiting_chunks, Some(1));
        assert!(resp.ack.is_none());

        let frame = wrap_hsr1(2, 1, &blob);
        let resp = channel.on_binary(&frame, &mut state).expect("binary accepted");
        assert_eq!(resp.ack, Some(2));
        assert_eq!(state.revision(), 1);
        let hydrated = state.render_snapshot().expect("snapshot ready");
        assert_eq!(hydrated.entities.len(), 3);
        assert!(hydrated.entities.iter().all(|e| !e.mesh.as_ref().unwrap().positions.is_empty()));

        // Delta incremental usando `mesh.shared` para e4 (reaproveita h1 sem blob) + light.add.
        let delta_msg: Message = serde_json::from_value(serde_json::json!({
            "t": "scene.delta",
            "seq": 3,
            "delta": {
                "baseRevision": 1,
                "revision": 2,
                "ops": [
                    {
                        "op": "entity.add",
                        "entity": {
                            "id": "e4",
                            "kind": "wall",
                            "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 10,0,0,1],
                            "visible": true,
                            "mesh": {
                                "vertexCount": 3,
                                "indexCount": 3,
                                "positions": [],
                                "indices": [],
                                "groups": [{ "start": 0, "count": 3, "materialId": null }],
                                "hash": h1,
                                "shared": true
                            }
                        }
                    },
                    {
                        "op": "light.add",
                        "light": {
                            "id": "lum-1",
                            "kind": "point",
                            "position": [1.0, 1.0, 2.5],
                            "color": "#fff5e4",
                            "intensity": 64.0,
                            "unit": "cd"
                        }
                    }
                ]
            }
        }))
        .expect("valid delta");
        let resp = channel.on_json(delta_msg, &mut state, 10).expect("delta applied");
        assert_eq!(resp.ack, Some(3));
        assert_eq!(state.revision(), 2);
        let hydrated2 = state.render_snapshot().expect("hydrated after delta");
        assert_eq!(hydrated2.entities.len(), 4);
        assert_eq!(hydrated2.lights.len(), 1);
        assert_eq!(hydrated2.lights[0].id, "lum-1");

        // Blob corrompido gera resync BlobHash e preserva a cena anterior (revisão 2).
        let bad_snap: Message = serde_json::from_value(serde_json::json!({
            "t": "scene.snapshot",
            "seq": 4,
            "snapshot": hydrated2,
            "blobs": [{
                "id": 1,
                "kind": "mesh",
                "byteLength": blob.len(),
                "chunks": 1,
                "hash": blob_hash
            }]
        }))
        .expect("snap msg");
        let _ = channel.on_json(bad_snap, &mut state, 20).expect("awaiting");
        let mut corrupt_blob = blob.clone();
        corrupt_blob[0] ^= 0xFF;
        let bad_frame = wrap_hsr1(4, 1, &corrupt_blob);
        let resp = channel.on_binary(&bad_frame, &mut state).expect("resync instead of panic");
        assert_eq!(resp.resync, Some(ResyncReason::BlobHash));
        assert_eq!(state.revision(), 2);
        assert_eq!(state.render_snapshot().expect("scene kept").entities.len(), 4);
    }
}

#[cfg(test)]
mod scene_delta_v2_tests {
    use super::*;
    use render_core::Mat4;
    use render_protocol::Message;

    use crate::scene_channel::SceneChannel;

    fn entidade(id: &str, x: f32) -> SceneEntity {
        let mut entity = SceneEntity::new(id, "wall");
        entity.transform = Mat4::IDENTITY;
        entity.transform.0[12] = x;
        entity
    }

    fn material(id: &str, color: &str) -> SceneMaterial {
        serde_json::from_value(serde_json::json!({
            "id": id,
            "color": color,
            "gloss": 0.5
        }))
        .expect("material")
    }

    fn snapshot(revision: u64, entities: Vec<SceneEntity>, materials: Vec<SceneMaterial>) -> SceneSnapshot {
        SceneSnapshot {
            contract: "render-scene/1.3".to_owned(),
            project_id: "p_v2".to_owned(),
            project_name: "Delta v2".to_owned(),
            revision,
            units: SceneUnits::default(),
            axes: SceneAxes::default(),
            scene_hash: SceneHash::sha256("0".repeat(64)),
            entities,
            materials,
            textures: Vec::new(),
            lights: Vec::new(),
            camera: Camera::default(),
            terrain: Terrain::default(),
            visibility: Visibility::default(),
            overrides: BTreeMap::new(),
        }
    }

    fn upsert(entity: &SceneEntity) -> Value {
        serde_json::to_value(entity).expect("entidade serializa")
    }

    #[test]
    fn upsert_novo_insere_por_id_na_revisao_seguinte() {
        let mut state = SceneState::default();
        state
            .apply_snapshot(snapshot(1, vec![entidade("e1", 0.0)], Vec::new()), &BlobSet::new())
            .expect("snapshot");
        let outcome = state
            .apply_scene_delta_v2(2, vec![upsert(&entidade("e2", 3.0))], Vec::new(), &BlobSet::new())
            .expect("upsert novo");
        assert_eq!(outcome, ApplyOutcome::Applied { revision: 2 });
        assert_eq!(state.revision(), 2);
        assert!(state.mirror().entities.contains_key("e1"));
        assert_eq!(state.mirror().entities.get("e2").expect("e2").transform.0[12], 3.0);
        assert_eq!(state.dirty_elements().iter().map(String::as_str).collect::<Vec<_>>(), vec!["e2"]);
    }

    #[test]
    fn upsert_substitui_o_elemento_existente() {
        let mut state = SceneState::default();
        state
            .apply_snapshot(snapshot(1, vec![entidade("e1", 0.0)], Vec::new()), &BlobSet::new())
            .expect("snapshot");
        state
            .apply_scene_delta_v2(2, vec![upsert(&entidade("e1", 5.0))], Vec::new(), &BlobSet::new())
            .expect("upsert substitui");
        assert_eq!(state.mirror().entities.len(), 1);
        assert_eq!(state.mirror().entities.get("e1").expect("e1").transform.0[12], 5.0);
        assert_eq!(state.dirty_elements().iter().map(String::as_str).collect::<Vec<_>>(), vec!["e1"]);
    }

    #[test]
    fn remove_apaga_por_id_em_qualquer_colecao() {
        let mut state = SceneState::default();
        state
            .apply_snapshot(
                snapshot(1, vec![entidade("e1", 0.0), entidade("e2", 1.0)], vec![material("m1", "#ffffff")]),
                &BlobSet::new(),
            )
            .expect("snapshot");
        let outcome = state
            .apply_scene_delta_v2(2, Vec::new(), vec!["e1".to_owned(), "m1".to_owned()], &BlobSet::new())
            .expect("remove");
        assert_eq!(outcome, ApplyOutcome::Applied { revision: 2 });
        assert!(!state.mirror().entities.contains_key("e1"));
        assert!(state.mirror().entities.contains_key("e2"));
        assert!(!state.mirror().materials.contains_key("m1"));
        assert_eq!(state.dirty_elements().iter().map(String::as_str).collect::<Vec<_>>(), vec!["e1", "m1"]);
    }

    #[test]
    fn remove_de_id_inexistente_nao_e_erro_e_avanca_a_revisao() {
        let mut state = SceneState::default();
        state
            .apply_snapshot(snapshot(1, vec![entidade("e1", 0.0)], Vec::new()), &BlobSet::new())
            .expect("snapshot");
        let outcome = state
            .apply_scene_delta_v2(2, Vec::new(), vec!["nao-existe".to_owned()], &BlobSet::new())
            .expect("remove inexistente");
        assert_eq!(outcome, ApplyOutcome::Applied { revision: 2 });
        assert_eq!(state.revision(), 2);
        assert!(state.mirror().entities.contains_key("e1"));
        assert!(state.dirty_elements().is_empty());
    }

    #[test]
    fn revisao_fora_de_ordem_pede_snapshot_sem_tocar_na_cena() {
        let mut state = SceneState::default();
        state
            .apply_snapshot(snapshot(1, vec![entidade("e1", 0.0)], Vec::new()), &BlobSet::new())
            .expect("snapshot");
        let error = state
            .apply_scene_delta_v2(3, vec![upsert(&entidade("e2", 2.0))], Vec::new(), &BlobSet::new())
            .expect_err("revisão salta");
        assert_eq!(error, ApplyError::BaseRevisionMismatch { expected: 1, received: 3 });
        assert_eq!(error.resync_reason(), Some(ResyncReason::BaseRevisionMismatch));
        assert_eq!(state.revision(), 1);
        assert!(!state.mirror().entities.contains_key("e2"));
        // Delta antes de qualquer snapshot também é resync (nada a aplicar).
        let mut vazio = SceneState::default();
        assert_eq!(
            vazio.apply_scene_delta_v2(1, Vec::new(), vec!["x".to_owned()], &BlobSet::new()),
            Err(ApplyError::NoSnapshot)
        );
    }

    #[test]
    fn so_os_elementos_alterados_ficam_sujos() {
        let mut state = SceneState::default();
        state
            .apply_snapshot(
                snapshot(
                    1,
                    vec![entidade("e1", 0.0), entidade("e2", 1.0)],
                    vec![material("m1", "#ffffff"), material("m2", "#000000")],
                ),
                &BlobSet::new(),
            )
            .expect("snapshot");
        state
            .apply_scene_delta_v2(
                2,
                vec![upsert(&entidade("e1", 9.0)), serde_json::to_value(material("m1", "#ff0000")).expect("material")],
                Vec::new(),
                &BlobSet::new(),
            )
            .expect("delta com dois sujos");
        assert_eq!(state.dirty_elements().iter().map(String::as_str).collect::<Vec<_>>(), vec!["e1", "m1"]);
        // O que não apareceu no delta continua intacto (o uploader o reusa pelo hash/assinatura).
        assert_eq!(state.mirror().entities.get("e2").expect("e2").transform.0[12], 1.0);
        assert_eq!(state.mirror().materials.get("m2").expect("m2").color, "#000000");
    }

    fn luz(id: &str, z: f32) -> Value {
        serde_json::json!({
            "id": id,
            "kind": "point",
            "position": { "x": 1.0, "y": 2.0, "z": z },
            "color": "#fff5e4",
            "intensity": 64.0,
            "unit": "cd"
        })
    }

    fn snapshot_com_luz(revision: u64) -> SceneSnapshot {
        let mut snap = snapshot(revision, vec![entidade("e1", 0.0)], Vec::new());
        snap.lights = vec![serde_json::from_value(luz("luz:c1", 2.5)).expect("luz")];
        snap
    }

    #[test]
    fn luz_alterada_por_upsert_move_a_luz_existente() {
        let mut state = SceneState::default();
        state.apply_snapshot(snapshot_com_luz(1), &BlobSet::new()).expect("snapshot");
        state
            .apply_scene_delta_v2(2, vec![luz("luz:c1", 1.8)], Vec::new(), &BlobSet::new())
            .expect("upsert de luz");
        assert_eq!(state.mirror().lights.len(), 1);
        assert_eq!(state.mirror().lights.get("luz:c1").expect("luz").position.z, 1.8);
        let visao = state.render_snapshot().expect("visão de render");
        assert_eq!(visao.lights[0].position.z, 1.8);
    }

    #[test]
    fn remove_v2_apaga_a_luz_por_id() {
        // Regressão: `removes` do delta v2 só tratava entidade/material/textura; a luz desligada ou apagada na
        // planta ficava acesa no render (a contagem de luzes do app caía, a do sidecar não).
        let mut state = SceneState::default();
        state.apply_snapshot(snapshot_com_luz(1), &BlobSet::new()).expect("snapshot");
        let outcome = state
            .apply_scene_delta_v2(2, Vec::new(), vec!["luz:c1".to_owned()], &BlobSet::new())
            .expect("remove da luz");
        assert_eq!(outcome, ApplyOutcome::Applied { revision: 2 });
        assert!(state.mirror().lights.is_empty(), "a luz removida não pode continuar no espelho");
        assert!(state.render_snapshot().expect("visão de render").lights.is_empty());
        assert_eq!(state.dirty_elements().iter().map(String::as_str).collect::<Vec<_>>(), vec!["luz:c1"]);
    }

    #[test]
    fn scene_hash_da_visao_de_render_acompanha_o_conteudo_da_cena() {
        // O host manda um `sceneHash` fixo (DV-74) e os caches do quadro (sombra do sol, TAA, GI) são chaveados por ele:
        // sem um hash que acompanhe entidades e luzes, mover uma luz ou uma parede não invalidava nenhum deles.
        let mut state = SceneState::default();
        state.apply_snapshot(snapshot_com_luz(1), &BlobSet::new()).expect("snapshot");
        let h1 = state.render_snapshot().expect("visão").scene_hash;
        assert_eq!(h1, state.render_snapshot().expect("visão").scene_hash, "mesmo conteúdo, mesmo hash");

        state
            .apply_scene_delta_v2(2, vec![luz("luz:c1", 1.8)], Vec::new(), &BlobSet::new())
            .expect("mover a luz");
        let h2 = state.render_snapshot().expect("visão").scene_hash;
        assert_ne!(h1, h2, "mover a luz muda o hash");

        state
            .apply_scene_delta_v2(3, vec![upsert(&entidade("e1", 7.0))], Vec::new(), &BlobSet::new())
            .expect("mover a entidade");
        let h3 = state.render_snapshot().expect("visão").scene_hash;
        assert_ne!(h2, h3, "mover a entidade muda o hash");

        state
            .apply_scene_delta_v2(4, vec![upsert(&entidade("e1", 0.0)), luz("luz:c1", 2.5)], Vec::new(), &BlobSet::new())
            .expect("voltar ao início");
        assert_eq!(
            h1,
            state.render_snapshot().expect("visão").scene_hash,
            "o hash é função do conteúdo, não da revisão"
        );

        // Material e textura ficam fora do hash: têm caminho próprio (`material_revision`/`materials_fold`) e não devem
        // zerar a GI a cada ajuste de cor.
        state
            .update_materials_in_place(vec![material("m9", "#123456")], Vec::new())
            .expect("material ao vivo");
        assert_eq!(h1, state.render_snapshot().expect("visão").scene_hash);
        assert!(h1.is_sha256() && h1.value.len() == 64);
    }

    #[test]
    fn canal_aplica_delta_v2_e_responde_revisao_nova() {
        let mut state = SceneState::default();
        let mut channel = SceneChannel::desktop();
        let snapshot_msg: Message = serde_json::from_value(serde_json::json!({
            "t": "scene.snapshot",
            "seq": 1,
            "snapshot": serde_json::to_value(snapshot(1, vec![entidade("e1", 0.0)], Vec::new())).expect("snapshot json")
        }))
        .expect("mensagem de snapshot");
        let ack = channel.on_json(snapshot_msg, &mut state, 0).expect("snapshot aplicado");
        assert_eq!(ack.ack, Some(1));

        let delta_msg: Message = serde_json::from_value(serde_json::json!({
            "t": "scene.delta",
            "seq": 2,
            "sceneRevision": 2,
            "upserts": [serde_json::to_value(entidade("e2", 4.0)).expect("entidade")],
            "removes": []
        }))
        .expect("mensagem de delta v2");
        let ack = channel.on_json(delta_msg, &mut state, 1).expect("delta v2 aplicado");
        assert_eq!(ack.ack, Some(2));
        assert_eq!(ack.revision, 2);
        assert!(state.mirror().entities.contains_key("e2"));

        let fora_de_ordem: Message = serde_json::from_value(serde_json::json!({
            "t": "scene.delta",
            "seq": 3,
            "sceneRevision": 5,
            "upserts": [],
            "removes": ["e1"]
        }))
        .expect("mensagem fora de ordem");
        let resp = channel.on_json(fora_de_ordem, &mut state, 2).expect("resync");
        assert_eq!(resp.resync, Some(ResyncReason::BaseRevisionMismatch));
        assert_eq!(state.revision(), 2);
        assert!(state.mirror().entities.contains_key("e1"));
    }
}
