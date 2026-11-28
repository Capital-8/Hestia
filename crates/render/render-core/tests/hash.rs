//! Hashes de cena — `T-V1-003`, `T-V1-004` e `T-V1-005`.
//!
//! Fixture de malha conhecida: triângulo com grupo, codificação `HSM1` de `CONTRATO-CENA §5.1`
//! (32 B de cabeçalho + 36 B de posições + 12 B de índices + 20 B de grupo com `m_concreto`).
//! O hash pinado abaixo é o oráculo do fluxo canônico: mudar qualquer byte muda o valor, e o TS de
//! F1.5 precisa reproduzi-lo (T-V1-007).

use render_core::hash::{blake3_tagged, mesh_hash, scene_hash, scene_manifest, sha256_hex, texture_hash};
use render_core::limits::Limits;
use render_core::math::Mat4;
use render_core::scene::{BinaryAttribute, BinaryLayout, MeshBinary, MeshGroup, SceneEntity, SceneMesh, SceneSnapshot, SceneTexture, TextureMapping};
use render_core::validate::{validate_mesh_binary, validate_snapshot, verify_mesh_hash, TexturePolicy};

const SNAPSHOT_JSON: &str = include_str!("../../../../tests/render/fixtures/scene-snapshot.small.json");

/// `HSM1` do triângulo de fixture — `blake3:` + 64 hex (T-V1-003).
const TRIANGLE_HASH: &str = "blake3:5990ca1833d1e2e027785809a6830ce0203724a17f7467443640b83c698eafec";

/// Manifesto `HSC1` da fixture `scene-snapshot.small.json`, gerado **fora do crate** por uma
/// implementação JS independente da gramática fixada em `hash.rs` (oráculo de T-V1-007/F1.5).
const SCENE_MANIFEST_ORACLE: &str = "HSC1\ne_triangulo\nwall\nl_terreo\n3f800000,00000000,00000000,00000000,00000000,3f800000,00000000,00000000,00000000,00000000,3f800000,00000000,00000000,00000000,00000000,3f800000\n1\nblake3:0000000000000000000000000000000000000000000000000000000000000000\nm_concreto\nm_concreto\n#b8b4aa\n3e800000\n3f800000\n00000000\nopaque\n0\n3f800000\n\n3f800000:00000000:00000000:00000000:1\nnull\nnull\n#9d9c96\n3f733333\n";

/// SHA-256 do manifesto acima, também calculado fora do crate (oráculo real, não a fixture zerada).
const SCENE_HASH_ORACLE: &str = "b9d827d55496009cac97f967da4779182372e7e164cf052d5599a8184f9f83d4";

fn triangle_mesh() -> SceneMesh {
    SceneMesh {
        hash: TRIANGLE_HASH.to_owned(),
        vertex_count: 3,
        index_count: 3,
        positions: vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
        normals: Vec::new(),
        uvs: Vec::new(),
        indices: vec![0, 1, 2],
        groups: vec![MeshGroup {
            start: 0,
            count: 3,
            material_id: Some("m_concreto".to_owned()),
        }],
        ..SceneMesh::default()
    }
}

/// Blob de 60 bytes de `T-V1-005`: posições 0–35, padding 36–47, índices 48–59.
fn blob_60(mesh: &SceneMesh) -> Vec<u8> {
    let mut blob = vec![0_u8; 60];
    for (position, value) in mesh.positions.iter().enumerate() {
        blob[position * 4..position * 4 + 4].copy_from_slice(&value.to_bits().to_le_bytes());
    }
    for (position, index) in mesh.indices.iter().enumerate() {
        let offset = 48 + position * 4;
        blob[offset..offset + 4].copy_from_slice(&index.to_le_bytes());
    }
    blob
}

fn blob_mesh(declared_hash: &str, indices_offset: u64) -> SceneMesh {
    SceneMesh {
        hash: declared_hash.to_owned(),
        vertex_count: 3,
        index_count: 3,
        groups: vec![MeshGroup {
            start: 0,
            count: 3,
            material_id: Some("m_concreto".to_owned()),
        }],
        binary: Some(MeshBinary {
            blob_id: 1,
            byte_length: 60,
            layout: BinaryLayout {
                positions: Some(BinaryAttribute {
                    offset: 0,
                    kind: "f32x3".to_owned(),
                }),
                indices: Some(BinaryAttribute {
                    offset: indices_offset,
                    kind: "u32".to_owned(),
                }),
                ..BinaryLayout::default()
            },
        }),
        ..SceneMesh::default()
    }
}

fn snapshot() -> SceneSnapshot {
    // A fixture é a mensagem `scene.snapshot` do protocolo; o contrato de cena é o objeto interno.
    let envelope: serde_json::Value = serde_json::from_str(SNAPSHOT_JSON).expect("envelope JSON");
    serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot interno decodifica em CONTRATO-CENA §3")
}

fn with_extra_collections(snapshot: &SceneSnapshot) -> SceneSnapshot {
    let mut out = snapshot.clone();
    let mut second_entity = snapshot.entities[0].clone();
    second_entity.id = "e_piso".to_owned();
    second_entity.kind = "floor".to_owned();
    second_entity.material_ids = vec!["m_outro".to_owned()];
    second_entity.transform = Mat4::from_cols_array([1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]);
    out.entities.push(second_entity);

    let mut material = snapshot.materials[0].clone();
    material.id = "m_outro".to_owned();
    material.color = "#101010".to_owned();
    material.texture_mapping = TextureMapping {
        scale_meters: 0.5,
        rotation_deg: 30.0,
        offset_meters: [1.0, -2.0],
        repeat: false,
        ..Default::default()
    };
    out.materials.push(material);

    out.textures.push(SceneTexture {
        id: "t_concreto".to_owned(),
        mime: "image/png".to_owned(),
        hash: "blake3:1111111111111111111111111111111111111111111111111111111111111111".to_owned(),
        uri: "textures/concreto.png".to_owned(),
        color_space: render_core::scene::ColorSpace::Srgb,
        normal_convention: Default::default(),
        width: Some(1024),
        height: Some(1024),
    });
    out.textures.push(SceneTexture {
        id: "t_normal".to_owned(),
        mime: "image/png".to_owned(),
        hash: "blake3:2222222222222222222222222222222222222222222222222222222222222222".to_owned(),
        uri: "textures/normal.png".to_owned(),
        color_space: render_core::scene::ColorSpace::Linear,
        normal_convention: Default::default(),
        width: Some(512),
        height: Some(512),
    });
    out
}

#[test]
fn t_v1_003_hash_de_malha_conhecido_e_sensivel_a_um_bit() {
    let mesh = triangle_mesh();
    let hash = mesh_hash(&mesh.parts());
    assert_eq!(hash, TRIANGLE_HASH, "hash HSM1 do triângulo de fixture");

    let mut altered = mesh.clone();
    altered.positions[0] = f32::from_bits(altered.positions[0].to_bits() ^ 1);
    assert_ne!(mesh_hash(&altered.parts()), hash, "1 bit alterado muda o hash");

    let mut renamed = mesh.clone();
    renamed.groups[0].material_id = Some("m_outro".to_owned());
    assert_ne!(mesh_hash(&renamed.parts()), hash, "material do grupo entra no hash");

    // O hash de malha não conhece entidade: transform/visible/name não são entradas.
    let mut entity = SceneEntity::new("e_triangulo", "wall");
    entity.mesh = Some(mesh.clone());
    let before = mesh_hash(&entity.mesh_parts().expect("malha"));
    entity.transform = Mat4::from_cols_array([2.0, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 9.0, 9.0, 9.0, 1.0]);
    entity.visible = false;
    entity.name = Some("Outro nome".to_owned());
    assert_eq!(mesh_hash(&entity.mesh_parts().expect("malha")), before);
}

#[test]
fn t_v1_003_inline_e_blob_do_mesmo_conteudo_dao_o_mesmo_hash() {
    let inline = triangle_mesh();
    let inline_hash = mesh_hash(&inline.parts());

    let blobbed = blob_mesh(TRIANGLE_HASH, 48);
    let arrays = blobbed.decode_blob(&blob_60(&inline)).expect("blob de 60 bytes decodifica");
    assert_eq!(&arrays.positions, &inline.positions);
    assert_eq!(&arrays.indices, &inline.indices);
    assert_eq!(mesh_hash(&arrays.parts(&blobbed.groups)), inline_hash, "transporte não muda o hash");

    // E o verificador de integridade aceita o hash declarado e recusa um divergente.
    assert!(verify_mesh_hash(&arrays.parts(&blobbed.groups), TRIANGLE_HASH).is_ok());
    assert!(verify_mesh_hash(
        &arrays.parts(&blobbed.groups),
        "blake3:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
    )
    .is_err());
}

#[test]
fn t_v1_005_blob_de_60_bytes_e_desalinhamento_recusado() {
    let inline = triangle_mesh();
    let blob = blob_60(&inline);
    assert_eq!(blob.len(), 60);

    let aligned = blob_mesh(TRIANGLE_HASH, 48);
    let arrays = validate_mesh_binary(&aligned, &blob).expect("layout 0/48 alinhado a 16 é válido");
    assert_eq!(arrays.indices, vec![0, 1, 2]);

    // Desalinhamento (50 não é múltiplo de 16) ⇒ invalid_scene.
    let misaligned = blob_mesh(TRIANGLE_HASH, 50);
    let error = validate_mesh_binary(&misaligned, &blob).expect_err("offset 50 tem de ser recusado");
    assert_eq!(error.code, render_core::validate::IssueCode::InvalidScene);
    assert!(error.field.starts_with("mesh.binary"), "campo = {}", error.field);

    // Também pela validação de cena, com o snapshot inteiro.
    let mut snapshot = snapshot();
    snapshot.entities[0].mesh = Some(misaligned);
    let report = validate_snapshot(&snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge);
    assert!(
        report.issues.iter().any(|issue| issue.field == "entities.mesh.binary.layout"),
        "issues = {:?}",
        report.issues
    );
}

#[test]
fn t_v1_004_hash_de_cena_e_permutacao_e_exclusoes() {
    let original = with_extra_collections(&snapshot());
    let hash = scene_hash(&original);

    let mut permuted = original.clone();
    permuted.entities.reverse();
    permuted.materials.reverse();
    permuted.textures.reverse();
    permuted.entities.iter_mut().for_each(|entity| entity.material_ids.reverse());
    assert_eq!(scene_hash(&permuted), hash, "ordem de entidades/materiais/texturas não muda o hash");

    // Nome e câmera/overrides/revisão/projeto ficam de fora.
    let mut ignored = original.clone();
    ignored.entities[0].name = Some("renomeada".to_owned());
    ignored.camera.position.x += 5.0;
    ignored.revision = 999;
    ignored.project_id = "p_outro".to_owned();
    ignored.project_name = "Outro".to_owned();
    ignored.overrides.insert("m_concreto".to_owned(), Default::default());
    assert_eq!(scene_hash(&ignored), hash, "nome/câmera/overrides/revisão/projeto não entram no sceneHash");

    // Geometria (hash da malha), material e transform mudam o hash.
    let mut changed_geometry = original.clone();
    changed_geometry.entities[0].mesh.as_mut().expect("malha").hash = "blake3:3333333333333333333333333333333333333333333333333333333333333333".to_owned();
    assert_ne!(scene_hash(&changed_geometry), hash);

    let mut changed_material = original.clone();
    changed_material.materials[0].color = "#c8c4ba".to_owned();
    assert_ne!(scene_hash(&changed_material), hash);

    let mut changed_transform = original.clone();
    changed_transform.entities[0].transform = Mat4::from_cols_array([1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 2.0, 0.0, 0.0, 1.0]);
    assert_ne!(scene_hash(&changed_transform), hash);

    let mut hidden = original.clone();
    hidden.entities[0].visible = false;
    assert_ne!(scene_hash(&hidden), hash, "visible entra no hash de cena (§5.3)");
}

#[test]
fn t_v1_004_manifesto_hsc1_tem_gramatica_fixada_e_oraculo_externo() {
    let snapshot = snapshot();
    assert_eq!(
        scene_manifest(&snapshot),
        SCENE_MANIFEST_ORACLE,
        "a gramática HSC1 (separadores, ordem, escape) é normativa para o TS de F1.5"
    );
    assert_eq!(scene_hash(&snapshot), SCENE_HASH_ORACLE, "SHA-256 do manifesto de fixture");
    assert_eq!(snapshot.scene_hash.value, SCENE_HASH_ORACLE, "a fixture carrega o hash real, não 64 zeros");
    assert_eq!(snapshot.scene_hash.algo, "sha256");
}

#[test]
fn t_v1_004_newline_e_virgula_nos_textos_nao_colidem_o_hsc1() {
    // Sem escape, `id="a", kind="b\nc"` e `id="a\nb", kind="c"` produziriam o mesmo manifesto.
    let base = snapshot();
    let mut a = base.clone();
    a.entities[0].id = "a".to_owned();
    a.entities[0].kind = "b\nc".to_owned();
    let mut b = base.clone();
    b.entities[0].id = "a\nb".to_owned();
    b.entities[0].kind = "c".to_owned();
    assert_ne!(scene_hash(&a), scene_hash(&b), "newline em id/kind não pode colidir");
    assert_ne!(scene_manifest(&a), scene_manifest(&b));
    assert!(scene_manifest(&a).contains("b\\nc"), "newline é escapado no manifesto");
    assert!(!scene_manifest(&a).contains("b\nc"), "nenhum newline cru dentro do campo");

    // A vírgula separa materialIds; sem escape, ["a,b"] e ["a","b"] colidiriam.
    let mut c = base.clone();
    c.entities[0].material_ids = vec!["a,b".to_owned()];
    let mut d = base.clone();
    d.entities[0].material_ids = vec!["a".to_owned(), "b".to_owned()];
    assert_ne!(scene_hash(&c), scene_hash(&d), "vírgula em materialId não pode colidir");

    // Escape é reversível/não ambíguo: barra invertida literal ≠ escape de newline.
    let mut e = base.clone();
    e.entities[0].kind = "b\\nc".to_owned();
    assert_ne!(scene_hash(&a), scene_hash(&e));
}

#[test]
fn t_v1_004_hash_de_textura_e_dos_bytes_do_arquivo() {
    let png = [0x89_u8, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    let mut altered = png;
    altered[4] ^= 1;
    assert_eq!(texture_hash(&png), blake3_tagged(&png));
    assert_ne!(texture_hash(&png), texture_hash(&altered), "1 bit muda o hash de textura");
    assert_eq!(sha256_hex(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
}

#[test]
fn t_v1_004_material_nao_muda_por_nome_do_material() {
    let original = with_extra_collections(&snapshot());
    let hash = scene_hash(&original);
    let mut renamed = original;
    renamed.materials[0].name = Some("Outro nome".to_owned());
    assert_eq!(scene_hash(&renamed), hash, "nome de material não entra em canonicalMaterial");
}

#[test]
fn validacao_de_snapshot_com_colecoes_extras_passa() {
    let snapshot = with_extra_collections(&snapshot());
    let report = validate_snapshot(&snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge);
    assert!(report.is_valid(), "issues = {:?}", report.issues);
}

// spec: CONTRATO-CENA §3.5 (normalConvention entra no hash só quando `dx`; `gl` = default, hash inalterado)
#[test]
fn normal_convention_dx_muda_o_hash_de_cena_e_gl_nao() {
    let original = with_extra_collections(&snapshot());
    let hash_original = render_core::hash::scene_hash(&original);

    let mut explicit_gl = original.clone();
    explicit_gl
        .textures
        .iter_mut()
        .for_each(|texture| texture.normal_convention = render_core::scene::NormalConvention::Gl);
    assert_eq!(render_core::hash::scene_hash(&explicit_gl), hash_original);

    let mut dx = original.clone();
    let normal = dx.textures.iter_mut().find(|texture| texture.id == "t_normal").expect("textura de normal");
    normal.normal_convention = render_core::scene::NormalConvention::Dx;
    assert_ne!(render_core::hash::scene_hash(&dx), hash_original);
}
