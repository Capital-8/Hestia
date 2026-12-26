//! Chão do renderizador (`ground.mode`, F2.8): plano sintético ou terreno da própria cena.
//!
//! Função **pura**: não toca na GPU nem altera a cena. O frame graph sobe a entidade e o material
//! devolvidos junto da cena (`MeshUploader::upload_scene_with`), sem copiá-los para o snapshot.
//!
//! - `none`: nenhum chão;
//! - `plane`: plano neutro em `Z = 0` com `settings.ground`;
//! - `project`: o terreno da cena (`terrain.entityId`, visível) é desenhado como malha comum; sem
//!   terreno, cai no plano de fallback (`terrain.planeFallback`) e marca `terrain_missing`.

use render_core::scene::{SceneEntity, SceneMaterial, SceneMesh, SceneSnapshot, Terrain};
use render_core::settings::{GroundMode, RenderSettings};
use render_core::{Mat4, Vec3};

/// Id estável da entidade do chão.
pub const GROUND_ENTITY_ID: &str = "hestia.ground";
/// Id estável do material sintético do chão.
pub const GROUND_MATERIAL_ID: &str = "hestia.ground.material";
/// `kind` da entidade do chão (terreno).
const GROUND_KIND: &str = "terrain";
// spec: PLANO-F2 §2.8 — meia-largura mínima do plano em metros, também para cena vazia.
const GROUND_MIN_HALF_EXTENT_M: f32 = 500.0;
// spec: PLANO-F2 §2.8 — meia-largura de 20 × extensão XY da cena, limitada ao `far` da câmera.
const GROUND_EXTENT_FACTOR: f32 = 20.0;
// spec: PLANO-F2 §2.8 — o plano sintético fica 1 cm ABAIXO de Z = 0. O topo do piso/laje do Térreo
// está exatamente em Z = 0; com os dois na mesma cota a profundidade empata e a textura do chão do
// mundo briga com a do piso (z-fighting, pior com o jitter do TAA). Rebaixar a geometria mantém o
// chão sempre atrás de qualquer superfície do projeto (reverse-Z Depth32Float: 1 cm a 300 m ainda
// são centenas de passos de profundidade) e não cria artefato nas bordas do piso (a laje tem
// espessura, o degrau de 1 cm fica oculto). O terreno topográfico da cena não passa por aqui.
// Segunda proteção: o chão é mascarado por profundidade na visão primária (`PISO-MASCARA.md`, `fs_ground`).
const GROUND_DEPTH_OFFSET_M: f32 = -0.01;
/// Normal do plano (Z-up, `CONTRATO-CENA §2.2`).
const GROUND_NORMAL: [f32; 3] = [0.0, 0.0, 1.0];

/// O chão sintético pode entrar nos passes de oclusão (CSM, BVH do RT e sombra das luzes)?
///
/// **Não** (W26b): ele é só a superfície de visibilidade. O piso/laje/terreno do projeto fica na
/// mesma cota (ou 1 cm abaixo) e o plano não tem espessura; como oclusor ele escureceria justamente
/// o que cobre (CSM: o chão fica entre o sol e a superfície coplanar; BVH: idem por raio). O chão
/// continua **receptor** de sombra (está no GBuffer), então a sombra de contato do projeto sobre ele
/// não se perde. Mesmo critério da máscara de visão (`F2.8`, `PISO-MASCARA.md`).
#[must_use]
pub fn casts_shadow(id: &str) -> bool {
    id != GROUND_ENTITY_ID && !crate::lamp_mesh::is_lamp_entity(id)
}

/// Resultado de [`ground_plane`]: o que o frame graph deve somar à cena.
#[derive(Debug, Clone, PartialEq)]
pub struct GroundPlan {
    /// Entidade extra do chão, ou `None` (modo `none`, ou terreno da cena já presente).
    pub entity: Option<SceneEntity>,
    /// Material sintético referenciado por `entity.material_ids`.
    pub material: Option<SceneMaterial>,
    /// `project` sem terreno visível: o plano de fallback foi usado.
    pub terrain_missing: bool,
}

impl GroundPlan {
    fn none(terrain_missing: bool) -> Self {
        Self {
            entity: None,
            material: None,
            terrain_missing,
        }
    }
}

/// Plano do chão para a cena e o modo de `settings.ground` (`F2.8`).
#[must_use]
pub fn ground_plane(settings: &RenderSettings, scene: &SceneSnapshot, camera_far: f32) -> GroundPlan {
    match settings.ground.mode {
        GroundMode::None => GroundPlan::none(false),
        GroundMode::Plane => plane(&settings.ground.color, settings.ground.roughness as f32, scene, camera_far),
        GroundMode::Project if terrain_present(scene) => GroundPlan::none(false),
        GroundMode::Project => {
            let fallback = &scene.terrain.plane_fallback;
            let mut plan = plane(&fallback.color, fallback.roughness, scene, camera_far);
            plan.terrain_missing = true;
            plan
        }
    }
}

/// `project` aponta para uma entidade existente e visível?
fn terrain_present(scene: &SceneSnapshot) -> bool {
    let Terrain { entity_id, .. } = &scene.terrain;
    entity_id
        .as_deref()
        .is_some_and(|id| scene.entities.iter().any(|entity| entity.visible && entity.id == id))
}

fn plane(color: &str, roughness: f32, scene: &SceneSnapshot, camera_far: f32) -> GroundPlan {
    let (center_x, center_y, extent) = footprint(scene);
    let half = (GROUND_EXTENT_FACTOR * extent).max(GROUND_MIN_HALF_EXTENT_M).min(camera_far);
    let (min_x, min_y, max_x, max_y) = (center_x - half, center_y - half, center_x + half, center_y + half);

    let z = GROUND_DEPTH_OFFSET_M;
    let positions = vec![min_x, min_y, z, max_x, min_y, z, max_x, max_y, z, min_x, max_y, z];
    // UV em metros: a textura de chão (quando houver) mapeia 1 unidade por metro.
    let uvs = vec![min_x, min_y, max_x, min_y, max_x, max_y, min_x, max_y];
    let normals = GROUND_NORMAL.iter().copied().cycle().take(12).collect();
    let aabb = [min_x, min_y, z, max_x, max_y, z];

    // O hash entra na chave do cache de malhas: precisa mudar quando a geometria muda.
    let hash = format!("hestia.ground/{:08x}{:08x}{:08x}", center_x.to_bits(), center_y.to_bits(), half.to_bits());
    let mesh = SceneMesh {
        hash,
        vertex_count: 4,
        index_count: 6,
        positions,
        normals,
        uvs,
        indices: vec![0, 1, 2, 0, 2, 3],
        aabb: Some(aabb),
        ..SceneMesh::default()
    };

    let mut entity = SceneEntity::new(GROUND_ENTITY_ID, GROUND_KIND);
    entity.material_ids = vec![GROUND_MATERIAL_ID.to_owned()];
    entity.transform = Mat4::IDENTITY;
    entity.mesh = Some(mesh);
    entity.aabb = Some(aabb);

    let mut material = SceneMaterial::renderer_default();
    material.id = GROUND_MATERIAL_ID.to_owned();
    material.color = color.to_owned();
    // Roughness do fio, gloss = 1 − roughness (`CONTRATO-CENA §3.4`).
    material.gloss = (1.0 - roughness).clamp(0.0, 1.0);
    material.metalness = 0.0;

    GroundPlan {
        entity: Some(entity),
        material: Some(material),
        terrain_missing: false,
    }
}

/// Centro XY e extensão máxima XY das entidades visíveis, em coordenadas de mundo.
/// Cena sem nada visível: origem e extensão zero.
///
/// Sem alocar: roda a cada quadro da prévia e, sem `aabb`, percorre todos os vértices da cena (centenas de
/// milhares numa obra grande); antes cada entidade copiava seus pontos para um `Vec` só para somar o mínimo e o máximo.
fn footprint(scene: &SceneSnapshot) -> (f32, f32, f32) {
    // Prévia: a cena quase nunca muda entre quadros, mas o percurso pelos vértices custava ~20 ms por quadro numa obra
    // grande. A assinatura abaixo só olha o que decide o resultado (visibilidade, transformação, caixa e identidade da
    // malha) e só vale quando toda malha sem caixa traz o hash do conteúdo.
    if let Some(assinatura) = assinatura_da_extensao(scene) {
        if let Some(valor) = FOOTPRINT_CACHE.with(|c| c.get().filter(|(a, _)| *a == assinatura).map(|(_, v)| v)) {
            return valor;
        }
        let valor = footprint_calculado(scene);
        FOOTPRINT_CACHE.with(|c| c.set(Some((assinatura, valor))));
        return valor;
    }
    footprint_calculado(scene)
}

/// Assinatura da cena e `(centro_x, centro_y, extensão)` calculados para ela.
type Pegada = (u64, (f32, f32, f32));

thread_local! {
    /// Último `(assinatura, (centro_x, centro_y, extensão))`; por thread (o renderizador roda numa só).
    static FOOTPRINT_CACHE: std::cell::Cell<Option<Pegada>> = const { std::cell::Cell::new(None) };
}

/// `None` quando alguma entidade visível precisa dos vértices mas não tem hash de conteúdo (não dá para saber se mudou).
fn assinatura_da_extensao(scene: &SceneSnapshot) -> Option<u64> {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    let mut mistura = |bytes: &[u8]| {
        for b in bytes {
            hash = (hash ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    mistura(&(scene.entities.len() as u64).to_le_bytes());
    for entity in scene.entities.iter().filter(|entity| entity.visible) {
        mistura(entity.id.as_bytes());
        for f in entity.transform.0 {
            mistura(&f.to_bits().to_le_bytes());
        }
        let caixa = entity.aabb.or_else(|| entity.mesh.as_ref().and_then(|mesh| mesh.aabb));
        match caixa {
            Some(c) => {
                mistura(&[1]);
                for f in c {
                    mistura(&f.to_bits().to_le_bytes());
                }
            }
            None => {
                mistura(&[0]);
                if let Some(mesh) = entity.mesh.as_ref() {
                    if mesh.hash.is_empty() && !mesh.positions.is_empty() {
                        return None;
                    }
                    mistura(mesh.hash.as_bytes());
                    mistura(&(mesh.positions.len() as u64).to_le_bytes());
                }
            }
        }
    }
    Some(hash)
}

fn footprint_calculado(scene: &SceneSnapshot) -> (f32, f32, f32) {
    let mut bounds: Option<[f32; 4]> = None;
    let mut acumula = |point: Vec3| {
        bounds = Some(match bounds {
            None => [point.x, point.y, point.x, point.y],
            Some([min_x, min_y, max_x, max_y]) => [min_x.min(point.x), min_y.min(point.y), max_x.max(point.x), max_y.max(point.y)],
        });
    };
    for entity in scene.entities.iter().filter(|entity| entity.visible) {
        for_each_world_point(entity, &mut acumula);
    }
    match bounds {
        None => (0.0, 0.0, 0.0),
        Some([min_x, min_y, max_x, max_y]) => ((min_x + max_x) * 0.5, (min_y + max_y) * 0.5, (max_x - min_x).max(max_y - min_y)),
    }
}

/// Pontos de mundo que delimitam a entidade: AABB local (oito cantos) transformado, ou posições.
fn for_each_world_point(entity: &SceneEntity, f: &mut impl FnMut(Vec3)) {
    let local_box = entity.aabb.or_else(|| entity.mesh.as_ref().and_then(|mesh| mesh.aabb));
    match local_box {
        Some([min_x, min_y, min_z, max_x, max_y, max_z]) => {
            for x in [min_x, max_x] {
                for y in [min_y, max_y] {
                    for z in [min_z, max_z] {
                        f(entity.transform.transform_point(Vec3::new(x, y, z)));
                    }
                }
            }
        }
        None => {
            if let Some(mesh) = entity.mesh.as_ref() {
                for p in mesh.positions.chunks_exact(3) {
                    f(entity.transform.transform_point(Vec3::new(p[0], p[1], p[2])));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::params::SCENE_CONTRACT;
    use render_core::scene::{PlaneFallback, SceneAxes, SceneHash, SceneUnits, Visibility};
    use render_core::Camera;
    use std::collections::BTreeMap;

    fn snapshot(entities: Vec<SceneEntity>, terrain: Terrain) -> SceneSnapshot {
        SceneSnapshot {
            contract: SCENE_CONTRACT.to_owned(),
            project_id: "projeto-teste".to_owned(),
            project_name: String::new(),
            revision: 1,
            units: SceneUnits::default(),
            axes: SceneAxes::default(),
            scene_hash: SceneHash::sha256(String::new()),
            entities,
            materials: Vec::new(),
            textures: Vec::new(),
            lights: Vec::new(),
            camera: Camera::default(),
            terrain,
            visibility: Visibility::default(),
            overrides: BTreeMap::new(),
        }
    }

    /// Entidade visível com AABB local dado (sem malha): só o que o plano consulta.
    fn boxed(id: &str, aabb: [f32; 6]) -> SceneEntity {
        let mut entity = SceneEntity::new(id, "box");
        entity.aabb = Some(aabb);
        entity
    }

    fn settings(mode: GroundMode) -> RenderSettings {
        let mut settings = RenderSettings::default();
        settings.ground.mode = mode;
        settings
    }

    fn plan_mesh(plan: &GroundPlan) -> &SceneMesh {
        plan.entity
            .as_ref()
            .and_then(|entity| entity.mesh.as_ref())
            .expect("entidade de plano com malha")
    }

    #[test]
    fn chao_sintetico_nao_e_oclusor_e_o_projeto_e() {
        assert!(!casts_shadow(GROUND_ENTITY_ID), "o chão sintético não pode sombrear o projeto");
        assert!(casts_shadow("piso"));
        assert!(casts_shadow("terreno"), "terreno do projeto é geometria comum, continua oclusor");
        assert!(casts_shadow("hestia.ground.ref"), "só o id estável do plano sintético fica de fora");
        assert!(!casts_shadow("__hestia_lamp_s1"), "malha sintética de lâmpada visível não projeta sombra");
    }

    #[test]
    fn none_nao_tem_entidade_nem_aviso() {
        let scene = snapshot(Vec::new(), Terrain::default());
        let plan = ground_plane(&settings(GroundMode::None), &scene, 1000.0);
        assert!(plan.entity.is_none());
        assert!(plan.material.is_none());
        assert!(!plan.terrain_missing);
    }

    #[test]
    fn plane_monta_dois_triangulos_um_cm_abaixo_de_z_zero_com_normal_para_cima() {
        let scene = snapshot(Vec::new(), Terrain::default());
        let plan = ground_plane(&settings(GroundMode::Plane), &scene, 1000.0);
        let entity = plan.entity.as_ref().expect("plano");
        let mesh = plan_mesh(&plan);

        assert_eq!(entity.id, "hestia.ground");
        assert_eq!(entity.kind, "terrain");
        assert_eq!(entity.material_ids, vec!["hestia.ground.material".to_owned()]);
        assert_eq!(mesh.vertex_count, 4);
        assert_eq!(mesh.index_count, 6);
        assert_eq!(mesh.indices, vec![0, 1, 2, 0, 2, 3]);
        assert_eq!(mesh.positions.len(), 12);
        for z in mesh.positions.chunks_exact(3).map(|p| p[2]) {
            assert_eq!(z, -0.01, "o chão fica 1 cm abaixo do topo do piso (z-fighting)");
        }
        for normal in mesh.normals.chunks_exact(3) {
            assert_eq!(normal, [0.0, 0.0, 1.0]);
        }
        assert!(!plan.terrain_missing);
    }

    #[test]
    fn plane_usa_cor_e_rugosidade_do_settings() {
        let scene = snapshot(Vec::new(), Terrain::default());
        let mut settings = settings(GroundMode::Plane);
        settings.ground.color = "#9d9c96".to_owned();
        settings.ground.roughness = 0.95;
        let plan = ground_plane(&settings, &scene, 1000.0);
        let material = plan.material.expect("material do plano");
        assert_eq!(material.id, "hestia.ground.material");
        assert_eq!(material.color, "#9d9c96");
        assert!((material.gloss - 0.05).abs() < 1e-6, "gloss = 1 − 0,95");
        assert_eq!(material.metalness, 0.0);
    }

    #[test]
    fn project_com_terreno_presente_nao_adiciona_plano() {
        let terrain = Terrain {
            entity_id: Some("piso".to_owned()),
            ..Terrain::default()
        };
        let scene = snapshot(vec![boxed("piso", [-30.0, -30.0, 0.0, 30.0, 30.0, 0.0])], terrain);
        let plan = ground_plane(&settings(GroundMode::Project), &scene, 1000.0);
        assert!(plan.entity.is_none());
        assert!(plan.material.is_none());
        assert!(!plan.terrain_missing);
    }

    #[test]
    fn project_com_terreno_invisivel_conta_como_ausente() {
        let terrain = Terrain {
            entity_id: Some("piso".to_owned()),
            ..Terrain::default()
        };
        let mut floor = boxed("piso", [-30.0, -30.0, 0.0, 30.0, 30.0, 0.0]);
        floor.visible = false;
        let scene = snapshot(vec![floor], terrain);
        let plan = ground_plane(&settings(GroundMode::Project), &scene, 1000.0);
        assert!(plan.entity.is_some());
        assert!(plan.terrain_missing);
    }

    #[test]
    fn project_sem_terreno_usa_plano_de_fallback_e_avisa() {
        let scene = snapshot(Vec::new(), Terrain::default());
        let plan = ground_plane(&settings(GroundMode::Project), &scene, 1000.0);
        let material = plan.material.as_ref().expect("material de fallback");
        assert_eq!(material.color, "#9d9c96");
        assert!((material.gloss - 0.05).abs() < 1e-6);
        assert!(plan.entity.is_some());
        assert!(plan.terrain_missing);
    }

    #[test]
    fn project_sem_terreno_usa_a_cor_do_plane_fallback_da_cena() {
        let terrain = Terrain {
            entity_id: None,
            mesh_hash: None,
            plane_fallback: PlaneFallback {
                color: "#112233".to_owned(),
                roughness: 0.5,
            },
        };
        let scene = snapshot(Vec::new(), terrain);
        let plan = ground_plane(&settings(GroundMode::Project), &scene, 1000.0);
        let material = plan.material.expect("material de fallback");
        assert_eq!(material.color, "#112233");
        assert_eq!(material.gloss, 0.5);
        assert!(plan.terrain_missing);
    }

    #[test]
    fn meia_largura_de_cena_vazia_e_500_metros() {
        let scene = snapshot(Vec::new(), Terrain::default());
        let plan = ground_plane(&settings(GroundMode::Plane), &scene, 1000.0);
        let mesh = plan_mesh(&plan);
        assert_eq!(mesh.positions[0], -500.0);
        assert_eq!(mesh.positions[1], -500.0);
        assert_eq!(mesh.positions[3], 500.0);
        assert_eq!(mesh.positions[7], 500.0);
    }

    #[test]
    fn meia_largura_de_cena_de_100_metros_fica_limitada_ao_far() {
        // Extensão XY 100 m (de x 0..100, y 0..10): centro (50, 5); 20 × 100 = 2000, limitado a far = 1000.
        let scene = snapshot(vec![boxed("caixa", [0.0, 0.0, 0.0, 100.0, 10.0, 2.0])], Terrain::default());
        let plan = ground_plane(&settings(GroundMode::Plane), &scene, 1000.0);
        let mesh = plan_mesh(&plan);
        assert_eq!(mesh.positions[0], -950.0, "x mínimo = 50 − 1000");
        assert_eq!(mesh.positions[1], -995.0, "y mínimo = 5 − 1000");
    }

    #[test]
    fn meia_largura_de_cena_de_100_metros_sem_limite_de_far_e_2000() {
        // Mesmo caso com far = 5000: não limita; meia-largura = 2000.
        let scene = snapshot(vec![boxed("caixa", [0.0, 0.0, 0.0, 100.0, 10.0, 2.0])], Terrain::default());
        let plan = ground_plane(&settings(GroundMode::Plane), &scene, 5000.0);
        let mesh = plan_mesh(&plan);
        assert_eq!(mesh.positions[0], -1950.0, "x mínimo = 50 − 2000");
        assert_eq!(mesh.positions[1], -1995.0, "y mínimo = 5 − 2000");
    }

    #[test]
    fn entidades_invisiveis_nao_entram_na_extensao() {
        let mut hidden = boxed("oculta", [0.0, 0.0, 0.0, 4000.0, 4000.0, 1.0]);
        hidden.visible = false;
        let scene = snapshot(vec![hidden], Terrain::default());
        let plan = ground_plane(&settings(GroundMode::Plane), &scene, 1000.0);
        let mesh = plan_mesh(&plan);
        assert_eq!(mesh.positions[0], -500.0, "cena sem visíveis usa a meia-largura mínima");
    }

    #[test]
    fn extensao_sem_aabb_usa_os_vertices_transformados() {
        // Sem `aabb`, a extensão vem das posições da malha já levadas ao mundo (translação em X de 100 m; o x vai de 100 a 200).
        let mut entity = SceneEntity::new("malha", "wall");
        entity.mesh = Some(SceneMesh {
            positions: vec![0.0, 0.0, 0.0, 100.0, 0.0, 0.0, 100.0, 4.0, 0.0],
            indices: vec![0, 1, 2],
            ..SceneMesh::default()
        });
        entity.transform.0[12] = 100.0;
        let scene = snapshot(vec![entity], Terrain::default());
        let plan = ground_plane(&settings(GroundMode::Plane), &scene, 5000.0);
        let mesh = plan_mesh(&plan);
        // centro (150, 2), extensão 100 m → meia-largura 20 × 100 = 2000 m.
        assert_eq!(mesh.positions[0], 150.0 - 2000.0);
        assert_eq!(mesh.positions[1], 2.0 - 2000.0);
    }

    #[test]
    fn extensao_em_cache_acompanha_mudancas_da_cena() {
        let malha = |dx: f32| {
            let mut entity = SceneEntity::new("m", "wall");
            entity.mesh = Some(SceneMesh {
                hash: "blake3:abc".into(),
                positions: vec![0.0, 0.0, 0.0, 100.0, 0.0, 0.0, 100.0, 4.0, 0.0],
                indices: vec![0, 1, 2],
                ..SceneMesh::default()
            });
            entity.transform.0[12] = dx;
            entity
        };
        let primeira = snapshot(vec![malha(0.0)], Terrain::default());
        let a = footprint(&primeira);
        assert_eq!(footprint(&primeira), a, "segunda chamada vem do cache e é igual");
        let movida = snapshot(vec![malha(500.0)], Terrain::default());
        let b = footprint(&movida);
        assert_eq!(b.0, a.0 + 500.0, "mover a entidade invalida o cache");
        assert_eq!(footprint_calculado(&movida), b);
        // Sem hash de conteúdo não há cache: a mudança dos vértices é vista na hora.
        let mut sem_hash = malha(0.0);
        sem_hash.mesh.as_mut().unwrap().hash.clear();
        let c = footprint(&snapshot(vec![sem_hash.clone()], Terrain::default()));
        sem_hash.mesh.as_mut().unwrap().positions = vec![0.0, 0.0, 0.0, 300.0, 0.0, 0.0, 300.0, 4.0, 0.0];
        let d = footprint(&snapshot(vec![sem_hash], Terrain::default()));
        assert_ne!(c, d);
    }
}
