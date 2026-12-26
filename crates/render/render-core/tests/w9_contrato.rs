//! W9 — contrato de malha compartilhada, UVs e hash (`CONTRATO-CENA §3.3`, `§3.4`, `§5.1`).
//!
//! Complementa `validate.rs` e `hash.rs` com os casos da ficha W9: malha `shared` (só hash), UV com
//! repetição, UV não finito, e hash que confere (ou não) com o conteúdo incluindo `uvs`.

use render_core::hash::mesh_hash;
use render_core::limits::Limits;
use render_core::scene::{MeshArrays, MeshGroup, SceneMesh, SceneSnapshot};
use render_core::validate::{validate_snapshot, verify_mesh_hash, IssueCode, TexturePolicy};

const SNAPSHOT_JSON: &str = include_str!("../../../../tests/render/fixtures/scene-snapshot.small.json");

/// Hash `HSM1` do triângulo de `hash.rs` (sem UVs): só serve de formato válido `blake3:<64 hex>`.
const TRIANGLE_HASH: &str = "blake3:5990ca1833d1e2e027785809a6830ce0203724a17f7467443640b83c698eafec";

fn snapshot() -> SceneSnapshot {
    let envelope: serde_json::Value = serde_json::from_str(SNAPSHOT_JSON).expect("envelope JSON");
    serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot decodifica")
}

fn report(snapshot: &SceneSnapshot) -> render_core::validate::ValidationReport {
    validate_snapshot(snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge)
}

fn has_error_on(snapshot: &SceneSnapshot, field: &str) -> bool {
    report(snapshot)
        .issues
        .iter()
        .any(|issue| issue.code == IssueCode::InvalidScene && issue.field.starts_with(field))
}

/// Triângulo com UVs: 3 vértices, `uvs` com `2 × vertexCount` floats.
fn triangle_arrays(uvs: Vec<f32>) -> MeshArrays {
    MeshArrays {
        positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
        normals: Vec::new(),
        uvs,
        indices: vec![0, 1, 2],
        wind_weights: Vec::new(),
    }
}

fn triangle_groups() -> Vec<MeshGroup> {
    vec![MeshGroup {
        start: 0,
        count: 3,
        material_id: None,
    }]
}

/// Malha `shared` (só hash): o contrato aceita arrays vazios; o dono é resolvido pelo cache na aplicação
/// (`render-service`, `CacheLost`), não pela validação estrutural do snapshot.
#[test]
fn malha_shared_so_com_hash_passa_a_validacao_estrutural() {
    let mut snap = snapshot();
    snap.entities[0].mesh = Some(SceneMesh::shared(TRIANGLE_HASH));
    let rep = report(&snap);
    assert!(
        !rep.issues.iter().any(|issue| issue.field.starts_with("entities.mesh")),
        "malha shared não deve gerar erro de geometria: {:?}",
        rep.issues
    );
}

/// Hash fora do formato `blake3:<64 hex>` continua recusado mesmo em malha `shared`.
#[test]
fn malha_shared_com_hash_mal_formado_e_recusada() {
    let mut snap = snapshot();
    snap.entities[0].mesh = Some(SceneMesh::shared("sha256:0123"));
    assert!(has_error_on(&snap, "entities.mesh.hash"));
}

/// UV com repetição (valores > 1, como "repete 2×") é válido: o contrato não limita UV a [0,1].
#[test]
fn uv_com_repeticao_2x_e_valida() {
    let mut snap = snapshot();
    let mesh = snap.entities[0].mesh.as_mut().expect("malha");
    mesh.uvs = vec![0.0, 0.0, 2.0, 0.0, 2.0, 2.0];
    assert!(!has_error_on(&snap, "entities.mesh.uvs"), "{:?}", report(&snap).issues);
}

/// UV não finito (NaN/inf) é recusado, sem clamp (`T-V1-001`).
#[test]
fn uv_nao_finito_e_recusado() {
    for ruim in [f32::NAN, f32::INFINITY] {
        let mut snap = snapshot();
        let mesh = snap.entities[0].mesh.as_mut().expect("malha");
        mesh.uvs = vec![0.0, 0.0, ruim, 0.0, 0.0, 1.0];
        assert!(has_error_on(&snap, "entities.mesh.uvs"), "UV {ruim} deveria ser recusado");
    }
}

/// UV com tamanho diferente de `2 × vertexCount` é recusado (já coberto para o caso curto; aqui o longo).
#[test]
fn uv_com_tamanho_excedente_e_recusado() {
    let mut snap = snapshot();
    let mesh = snap.entities[0].mesh.as_mut().expect("malha");
    mesh.uvs = vec![0.0; 2 * mesh.vertex_count as usize + 2];
    assert!(has_error_on(&snap, "entities.mesh.uvs"));
}

/// Índice ≥ `vertexCount` é recusado (malha inline).
#[test]
fn indice_fora_do_vertice_e_recusado() {
    let mut snap = snapshot();
    let mesh = snap.entities[0].mesh.as_mut().expect("malha");
    let vertices = mesh.vertex_count;
    mesh.indices[0] = vertices;
    assert!(has_error_on(&snap, "entities.mesh.indices"));
}

/// O hash de malha inclui as UVs: mudar só a UV muda o hash (sem isso, a textura embutida não distinguiria a malha).
#[test]
fn uvs_entram_no_hash_de_malha() {
    let groups = triangle_groups();
    let sem_uv = triangle_arrays(Vec::new());
    let com_uv = triangle_arrays(vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0]);
    let outra_uv = triangle_arrays(vec![0.0, 0.0, 2.0, 0.0, 0.0, 1.0]);
    let h_sem = mesh_hash(&sem_uv.parts(&groups));
    let h_com = mesh_hash(&com_uv.parts(&groups));
    let h_outra = mesh_hash(&outra_uv.parts(&groups));
    assert_ne!(h_sem, h_com);
    assert_ne!(h_com, h_outra);
}

/// Hash declarado que confere com o conteúdo (incluindo UVs) passa; um byte trocado é `invalid_scene`.
#[test]
fn verify_mesh_hash_confere_com_uvs_e_recusa_divergencia() {
    let groups = triangle_groups();
    let arrays = triangle_arrays(vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0]);
    let declarado = mesh_hash(&arrays.parts(&groups));
    assert!(verify_mesh_hash(&arrays.parts(&groups), &declarado).is_ok());

    let mut trocado = declarado.clone();
    let ultimo = trocado.pop().expect("hash não vazio");
    trocado.push(if ultimo == '0' { '1' } else { '0' });
    let erro = verify_mesh_hash(&arrays.parts(&groups), &trocado).expect_err("hash divergente");
    assert_eq!(erro.code, IssueCode::InvalidScene);
}
