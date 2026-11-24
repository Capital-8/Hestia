//! Aplicação **atômica** de `SceneDelta` (`CONTRATO-CENA §4.2/§4.4`).
//!
//! O delta só vale quando `baseRevision` é exatamente a revisão aplicada; fora de ordem o chamador
//! pede `scene.resync` e **nada** é aplicado (`§4.5`, `PROTOCOLO §3.3`). Para garantir atomicidade
//! sem clonar a cena (que pode ter milhões de triângulos), o delta é primeiro **planejado** contra
//! um conjunto de ids: se qualquer op for inválida, o espelho não é tocado. As ops aprovadas são
//! infalíveis e aplicadas na ordem do array (`§4.4`).

use std::collections::BTreeSet;

use crate::limits::Limits;
use crate::scene::{DeltaOp, SceneDelta, SceneEntity, SceneMaterial, SceneMirror, SceneTexture};
use crate::validate::{validate_delta, Issue, IssueCode, SceneWarning};

/// Recusa de aplicação de delta.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeltaError {
    /// Ainda não há snapshot aplicado; o host precisa mandar `scene.snapshot` (`§3.1`).
    NoSnapshot,
    /// `baseRevision` não é a revisão aplicada → `scene.resync` (`§4.2`).
    BaseRevisionMismatch { expected: u64, received: u64 },
    /// Delta estruturalmente inválido (op sobre id inexistente, id duplicado, registro incompleto).
    Invalid(Vec<Issue>),
}

impl DeltaError {
    /// `true` quando a saída correta é pedir `scene.resync` em vez de erro fatal.
    #[must_use]
    pub fn needs_resync(&self) -> bool {
        matches!(self, Self::NoSnapshot | Self::BaseRevisionMismatch { .. })
    }
}

/// Aplica `delta` no espelho de forma atômica.
///
/// Devolve `Err` sem alterar `mirror` quando a revisão não casa ou quando qualquer op viola o
/// contrato. O `revision` do espelho passa a ser o `revision` do delta apenas no caminho de sucesso.
///
/// Ops ignoradas (`§4.1`: `visibility.update`/desconhecidas) não são erro; para recebê-las como
/// aviso use [`apply_delta_atomic_with_warnings`].
pub fn apply_delta_atomic(mirror: &mut SceneMirror, delta: &SceneDelta, limits: &Limits) -> Result<(), DeltaError> {
    apply_delta_atomic_with_warnings(mirror, delta, limits).map(|_| ())
}

/// Como [`apply_delta_atomic`], devolvendo os avisos de ops ignoradas (`§4.1`).
///
/// O delta é aplicado por inteiro (as ops válidas) e as ops de fase futura/desconhecidas são
/// ignoradas com aviso; op **malformada** nem chega aqui (falha na decodificação, `§4.2`).
pub fn apply_delta_atomic_with_warnings(mirror: &mut SceneMirror, delta: &SceneDelta, limits: &Limits) -> Result<Vec<SceneWarning>, DeltaError> {
    if !mirror.has_snapshot {
        return Err(DeltaError::NoSnapshot);
    }
    if delta.base_revision != mirror.revision {
        return Err(DeltaError::BaseRevisionMismatch {
            expected: mirror.revision,
            received: delta.base_revision,
        });
    }

    let (issues, warnings) = plan_delta(mirror, delta, limits);
    if !issues.is_empty() {
        return Err(DeltaError::Invalid(issues));
    }

    // Todas as ops foram aprovadas; `apply_delta` não pode falhar neste ponto.
    let _ = mirror.apply_delta(delta);
    Ok(warnings)
}

/// Valida o delta e simula a sequência de ops sobre os ids, sem tocar no espelho.
fn plan_delta(mirror: &SceneMirror, delta: &SceneDelta, limits: &Limits) -> (Vec<Issue>, Vec<SceneWarning>) {
    let report = validate_delta(delta, mirror.revision, limits);
    let mut issues = report.issues;
    let warnings = report.warnings;

    let mut entities: BTreeSet<String> = mirror.entities.keys().cloned().collect();
    let mut materials: BTreeSet<String> = mirror.materials.keys().cloned().collect();
    let mut textures: BTreeSet<String> = mirror.textures.keys().cloned().collect();
    let mut lights: BTreeSet<String> = mirror.lights.keys().cloned().collect();

    for (index, op) in delta.ops.iter().enumerate() {
        match op {
            DeltaOp::EntityAdd { entity } => {
                check_add(&mut issues, index, "entity", &mut entities, &entity.id);
                check_entity(&mut issues, index, entity, &materials);
            }
            DeltaOp::EntityUpdate { entity } => {
                check_update(&mut issues, index, "entity", &entities, &entity.id);
                check_entity(&mut issues, index, entity, &materials);
            }
            DeltaOp::EntityRemove { id } => {
                check_remove(&mut issues, index, "entity", &mut entities, id);
            }
            DeltaOp::MaterialAdd { material } => {
                check_add(&mut issues, index, "material", &mut materials, &material.id);
                check_material(&mut issues, index, material, &textures);
            }
            DeltaOp::MaterialUpdate { material } => {
                check_update(&mut issues, index, "material", &materials, &material.id);
                check_material(&mut issues, index, material, &textures);
            }
            DeltaOp::MaterialRemove { id } => {
                check_remove(&mut issues, index, "material", &mut materials, id);
            }
            DeltaOp::TextureAdd { texture } => {
                check_add(&mut issues, index, "texture", &mut textures, &texture.id);
                check_texture(&mut issues, index, texture);
            }
            DeltaOp::TextureUpdate { texture } => {
                check_update(&mut issues, index, "texture", &textures, &texture.id);
                check_texture(&mut issues, index, texture);
            }
            DeltaOp::TextureRemove { id } => {
                check_remove(&mut issues, index, "texture", &mut textures, id);
            }
            // 1.3: luzes são aceitas e guardadas; a validação de cada luz é feita por `validate_delta`.
            DeltaOp::LightAdd { light } => {
                check_add(&mut issues, index, "light", &mut lights, &light.id);
            }
            DeltaOp::LightUpdate { light } => {
                check_update(&mut issues, index, "light", &lights, &light.id);
            }
            DeltaOp::LightRemove { id } => {
                check_remove(&mut issues, index, "light", &mut lights, id);
            }
            // desconhecida/futura: ignorada com aviso (`§4.1`); o aviso vem de `validate_delta`.
            DeltaOp::Ignored { .. } => {}
        }
    }
    (issues, warnings)
}

fn check_add(issues: &mut Vec<Issue>, index: usize, collection: &str, ids: &mut BTreeSet<String>, id: &str) {
    if !ids.insert(id.to_owned()) {
        issues.push(Issue::new(
            IssueCode::InvalidScene,
            format!("ops[{index}]"),
            Some(id.to_owned()),
            format!("{collection}.add de id já existente ({id}); substituir é erro (CONTRATO-CENA §4.1)"),
        ));
    }
}

fn check_update(issues: &mut Vec<Issue>, index: usize, collection: &str, ids: &BTreeSet<String>, id: &str) {
    if !ids.contains(id) {
        issues.push(Issue::new(
            IssueCode::InvalidScene,
            format!("ops[{index}]"),
            Some(id.to_owned()),
            format!("{collection}.update de id inexistente ({id}); o registro completo precisa existir"),
        ));
    }
}

fn check_remove(issues: &mut Vec<Issue>, index: usize, collection: &str, ids: &mut BTreeSet<String>, id: &str) {
    if !ids.remove(id) {
        issues.push(Issue::new(
            IssueCode::InvalidScene,
            format!("ops[{index}]"),
            Some(id.to_owned()),
            format!("{collection}.remove de id inexistente ({id})"),
        ));
    }
}

fn check_entity(issues: &mut Vec<Issue>, index: usize, entity: &SceneEntity, materials: &BTreeSet<String>) {
    let Some(mesh) = &entity.mesh else { return };
    for (group, span) in mesh.groups.iter().enumerate() {
        let Some(material_id) = &span.material_id else { continue };
        if !materials.contains(material_id) {
            issues.push(Issue::new(
                IssueCode::InvalidScene,
                format!("ops[{index}].entity.mesh.groups[{group}].materialId"),
                Some(entity.id.clone()),
                format!("material {material_id:?} não existe após o delta (CONTRATO-CENA §3.4)"),
            ));
        }
    }
}

fn check_material(issues: &mut Vec<Issue>, index: usize, material: &SceneMaterial, textures: &BTreeSet<String>) {
    for (slot, reference) in material.textures.iter().enumerate() {
        if !textures.contains(&reference.texture_id) {
            issues.push(Issue::new(
                IssueCode::InvalidScene,
                format!("ops[{index}].material.textures[{slot}].textureId"),
                Some(material.id.clone()),
                format!("textura {:?} não existe após o delta (CONTRATO-CENA §3.4)", reference.texture_id),
            ));
        }
    }
}

fn check_texture(_issues: &mut Vec<Issue>, _index: usize, _texture: &SceneTexture) {}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::Mat4;
    use crate::scene::{SceneEntity, SceneSnapshot};
    use crate::validate::IssueCode;

    fn snapshot(revision: u64) -> SceneSnapshot {
        let contract = crate::params::SCENE_CONTRACT.to_owned();
        let mut snapshot = SceneSnapshot {
            contract,
            project_id: "p_test".to_owned(),
            project_name: "Teste".to_owned(),
            revision,
            units: Default::default(),
            axes: Default::default(),
            scene_hash: crate::scene::SceneHash::sha256("0".repeat(64)),
            entities: vec![SceneEntity::new("e_a", "wall")],
            materials: Vec::new(),
            textures: Vec::new(),
            lights: Vec::new(),
            camera: crate::camera::Camera::default(),
            terrain: Default::default(),
            visibility: Default::default(),
            overrides: Default::default(),
        };
        snapshot.entities[0].transform = Mat4::IDENTITY;
        snapshot
    }

    fn mirror() -> SceneMirror {
        let mut mirror = SceneMirror::new();
        mirror.load_snapshot(&snapshot(1));
        mirror
    }

    fn delta(base: u64, ops: Vec<DeltaOp>) -> SceneDelta {
        SceneDelta {
            base_revision: base,
            revision: base + 1,
            ops,
        }
    }

    #[test]
    fn base_fora_de_ordem_nao_altera_nada() {
        let mut mirror = mirror();
        let delta = delta(7, vec![DeltaOp::EntityRemove { id: "e_a".to_owned() }]);
        let err = apply_delta_atomic(&mut mirror, &delta, &Limits::desktop()).unwrap_err();
        assert_eq!(err, DeltaError::BaseRevisionMismatch { expected: 1, received: 7 });
        assert!(err.needs_resync());
        assert_eq!(mirror.revision, 1);
        assert!(mirror.entities.contains_key("e_a"));
    }

    #[test]
    fn op_invalida_nao_aplica_nem_a_primeira() {
        let mut mirror = mirror();
        let delta = delta(
            1,
            vec![
                DeltaOp::EntityAdd {
                    entity: SceneEntity::new("e_b", "floor"),
                },
                // id que já existe: erro no plano; `e_b` não pode ficar aplicado.
                DeltaOp::EntityAdd {
                    entity: SceneEntity::new("e_a", "wall"),
                },
            ],
        );
        let err = apply_delta_atomic(&mut mirror, &delta, &Limits::desktop()).unwrap_err();
        let DeltaError::Invalid(issues) = err else { panic!("esperava Invalid") };
        assert_eq!(issues[0].code, IssueCode::InvalidScene);
        assert_eq!(mirror.revision, 1);
        assert!(!mirror.entities.contains_key("e_b"));
    }

    #[test]
    fn delta_valido_aplica_na_ordem() {
        let mut mirror = mirror();
        let delta = delta(
            1,
            vec![
                DeltaOp::EntityAdd {
                    entity: SceneEntity::new("e_b", "floor"),
                },
                DeltaOp::EntityRemove { id: "e_a".to_owned() },
            ],
        );
        apply_delta_atomic(&mut mirror, &delta, &Limits::desktop()).unwrap();
        assert_eq!(mirror.revision, 2);
        assert!(!mirror.entities.contains_key("e_a"));
        assert!(mirror.entities.contains_key("e_b"));
    }
}
