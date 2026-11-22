//! Ordem do frame graph: a etapa de cena do raster é o prefixo literal de
//! `docs/render/render-frame-graph.json` (check 3 de `scripts/check-render-contracts.mjs`).
//!
//! O serviço é o dono da ordem completa (`ARQUITETURA-RUST §2.4` regra 5); aqui se prova que
//! o raster não removeu, reordenou nem inventou nó dentro de `stages.scene`.

use std::path::PathBuf;

use render_raster::SCENE_STAGE;

fn graph() -> serde_json::Value {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../docs/render/render-frame-graph.json");
    let raw = std::fs::read_to_string(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    serde_json::from_str(&raw).expect("render-frame-graph.json válido")
}

#[test]
fn etapa_de_cena_bate_com_o_json_em_id_ordem_e_dependencias() {
    let graph = graph();
    let passes = graph["passes"].as_array().expect("passes[]");
    assert_eq!(passes.len(), 18, "o grafo canônico tem 18 passes (ampliado na F2.0)");

    let scene_stage = graph["stages"]["scene"].as_array().expect("stages.scene");
    assert_eq!(scene_stage.len(), SCENE_STAGE.len());

    for (index, spec) in SCENE_STAGE.iter().enumerate() {
        let pass = &passes[index];
        assert_eq!(pass["id"].as_str(), Some(spec.id), "passe #{index} fora de ordem");
        let reads: Vec<&str> = pass["reads"]
            .as_array()
            .expect("reads")
            .iter()
            .map(|value| value.as_str().expect("string"))
            .collect();
        let writes: Vec<&str> = pass["writes"]
            .as_array()
            .expect("writes")
            .iter()
            .map(|value| value.as_str().expect("string"))
            .collect();
        assert_eq!(reads, spec.reads, "reads de {}", spec.id);
        assert_eq!(writes, spec.writes, "writes de {}", spec.id);
    }
}

#[test]
fn nenhum_no_do_raster_esta_fora_da_ordem_canonica() {
    let graph = graph();
    let all: Vec<&str> = graph["passes"]
        .as_array()
        .expect("passes")
        .iter()
        .map(|pass| pass["id"].as_str().expect("id"))
        .collect();
    let scene: Vec<&str> = graph["stages"]["scene"]
        .as_array()
        .expect("scene")
        .iter()
        .map(|id| id.as_str().expect("id"))
        .collect();
    let post: Vec<&str> = graph["stages"]["post"]
        .as_array()
        .expect("post")
        .iter()
        .map(|id| id.as_str().expect("id"))
        .collect();
    assert_eq!([scene.clone(), post].concat(), all, "stages ≠ passes[]");
    assert_eq!(scene, SCENE_STAGE.iter().map(|spec| spec.id).collect::<Vec<_>>());
    for spec in SCENE_STAGE {
        assert!(all.contains(&spec.id), "nó {} não está no grafo", spec.id);
    }
}
