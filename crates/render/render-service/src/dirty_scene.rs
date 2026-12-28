//! Detecção incremental pura de mudanças por domínio na cena (geometria, materiais, luzes).
//!
//! Usada pela prévia ao vivo para evitar remontar malhas, recriar `BindGroup`s de materiais,
//! recalcular `enclosure_faces`/`scene_bounds` ou invalidar sombras do Sol quando apenas a câmera,
//! uma luminária ou as propriedades escalares de um material mudaram.

use render_core::scene::{SceneAnisotropy, SceneEntity, SceneLight, SceneMaterial, SceneOptics, SceneSnapshot, SceneTexture};
use render_raster::MaterialUploadConfig;

/// Chave de ambiente para ligar atualização parcial (opt-in até reduzir o gargalo de raios).
pub const ENV_PARTIAL_UPDATE: &str = "HESTIA_RENDER_PARTIAL_UPDATE";

/// Retorna `true` apenas quando `HESTIA_RENDER_PARTIAL_UPDATE=1` (opt-in; padrão seguro é upload completo).
#[must_use]
pub fn partial_update_enabled() -> bool {
    #[cfg(not(target_arch = "wasm32"))]
    {
        static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        *ENABLED.get_or_init(|| matches!(std::env::var(ENV_PARTIAL_UPDATE).ok().as_deref().map(str::trim), Some("1" | "true" | "TRUE")))
    }
    #[cfg(target_arch = "wasm32")]
    {
        false
    }
}

/// Classificação do que mudou entre dois quadros consecutivos.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UploadChange {
    /// Nenhuma mudança em geometria, materiais, extras ou configuração de upload.
    None,
    /// Mesmo conjunto de entidades/texturas/quantidade de materiais: só fatores escalares do buffer mudaram.
    MaterialFactorsOnly,
    /// Mesmo conjunto de entidades, malhas e materiais: só matrizes `transform` mudaram (0 rebuild de BLAS).
    TransformsOnly,
    /// Subconjunto de entidades mudou forma/visibilidade/adição/remoção com materiais e texturas iguais.
    GeometryPartial,
    /// Geometria, visibilidade, extras, texturas ou conjunto de materiais mudaram: exige novo `SceneUpload`.
    Full,
}

/// Assinaturas separadas do último upload de cena enviado à GPU.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SceneUploadSignature {
    pub geometry_sig: u64,
    /// Assinatura de geometria ignorando `transform`: igual significa que só matrizes mudaram.
    pub geometry_structure_sig: u64,
    pub material_ids_textures_sig: u64,
    pub material_factors_sig: u64,
    pub lights_sig: u64,
    pub upload_cfg_sig: u64,
}

impl SceneUploadSignature {
    /// Compara esta assinatura com a anterior para escolher o caminho mínimo de atualização.
    #[must_use]
    pub fn diff_from(self, prev: Option<Self>) -> UploadChange {
        self.diff_from_with_partial(prev, partial_update_enabled())
    }

    /// Variante explícita (testável sem depender de variável de ambiente).
    #[must_use]
    pub fn diff_from_with_partial(self, prev: Option<Self>, allow_partial: bool) -> UploadChange {
        let Some(prev) = prev else {
            return UploadChange::Full;
        };
        if self.material_ids_textures_sig != prev.material_ids_textures_sig || self.upload_cfg_sig != prev.upload_cfg_sig {
            return UploadChange::Full;
        }
        if self.geometry_sig != prev.geometry_sig {
            if !allow_partial || self.material_factors_sig != prev.material_factors_sig {
                return UploadChange::Full;
            }
            return if self.geometry_structure_sig == prev.geometry_structure_sig {
                UploadChange::TransformsOnly
            } else {
                UploadChange::GeometryPartial
            };
        }
        if self.material_factors_sig != prev.material_factors_sig {
            return UploadChange::MaterialFactorsOnly;
        }
        UploadChange::None
    }
}

#[inline]
fn fnv_bytes(h: &mut u64, bytes: &[u8]) {
    for &b in bytes {
        *h ^= u64::from(b);
        *h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
}

#[inline]
fn fnv_u64(h: &mut u64, v: u64) {
    fnv_bytes(h, &v.to_le_bytes());
}

#[inline]
fn fnv_f32(h: &mut u64, v: f32) {
    fnv_bytes(h, &v.to_bits().to_le_bytes());
}

#[inline]
fn fnv_str(h: &mut u64, s: &str) {
    fnv_u64(h, s.len() as u64);
    fnv_bytes(h, s.as_bytes());
}

fn hash_entity(h: &mut u64, e: &SceneEntity, include_transform: bool) {
    fnv_str(h, &e.id);
    fnv_str(h, &e.kind);
    fnv_bytes(h, &[u8::from(e.visible)]);
    if include_transform {
        for m in &e.transform.0 {
            fnv_f32(h, *m);
        }
    }
    fnv_u64(h, e.material_ids.len() as u64);
    for id in &e.material_ids {
        fnv_str(h, id);
    }
    match &e.mesh {
        Some(mesh) => {
            fnv_bytes(h, &[1]);
            fnv_str(h, &mesh.hash);
            fnv_u64(h, mesh.positions.len() as u64);
            fnv_u64(h, mesh.indices.len() as u64);
            fnv_u64(h, mesh.groups.len() as u64);
            for g in &mesh.groups {
                fnv_u64(h, u64::from(g.start));
                fnv_u64(h, u64::from(g.count));
                if let Some(id) = &g.material_id {
                    fnv_bytes(h, &[1]);
                    fnv_str(h, id);
                } else {
                    fnv_bytes(h, &[0]);
                }
            }
        }
        None => fnv_bytes(h, &[0]),
    }
}

/// Assinatura apenas de geometria, visibilidade, transformações e vínculos de material.
#[must_use]
pub fn geometry_signature(scene: &SceneSnapshot, extra_entities: &[SceneEntity]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    fnv_u64(&mut h, scene.entities.len() as u64);
    fnv_u64(&mut h, extra_entities.len() as u64);
    for e in scene.entities.iter().chain(extra_entities) {
        if !e.visible || render_core::is_vegetation_entity_kind(&e.kind) || render_core::is_vegetation_asset_kind(&e.kind) {
            continue;
        }
        hash_entity(&mut h, e, true);
    }
    h
}

/// Assinatura de geometria ignorando matrizes `transform` (detecta `TransformsOnly`).
#[must_use]
pub fn geometry_structure_signature(scene: &SceneSnapshot, extra_entities: &[SceneEntity]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    fnv_u64(&mut h, scene.entities.len() as u64);
    fnv_u64(&mut h, extra_entities.len() as u64);
    for e in scene.entities.iter().chain(extra_entities) {
        if !e.visible || render_core::is_vegetation_entity_kind(&e.kind) || render_core::is_vegetation_asset_kind(&e.kind) {
            continue;
        }
        hash_entity(&mut h, e, false);
    }
    h
}

fn hash_material_structure(h: &mut u64, m: &SceneMaterial) {
    fnv_str(h, &m.id);
    fnv_bytes(h, &[m.alpha_mode as u8, u8::from(m.double_sided), m.uv_source as u8]);
    fnv_u64(h, m.textures.len() as u64);
    for t in &m.textures {
        fnv_bytes(h, &[t.slot as u8]);
        fnv_str(h, &t.texture_id);
    }
    // Opacidade cruzando 1.0 muda o conjunto de materiais transparentes (`shadow` / `alpha-pass`).
    fnv_bytes(h, &[u8::from(m.opacity < 0.999)]);
    fnv_bytes(h, &[u8::from(m.alpha_cutoff.is_some())]);
    if let Some(c) = m.alpha_cutoff {
        fnv_f32(h, c);
    }
}

fn fnv_opt_f32(h: &mut u64, v: Option<f32>) {
    fnv_bytes(h, &[u8::from(v.is_some())]);
    fnv_f32(h, v.unwrap_or(0.0));
}

fn hash_optics(h: &mut u64, optics: Option<&SceneOptics>) {
    fnv_bytes(h, &[u8::from(optics.is_some())]);
    let Some(SceneOptics {
        diffuse_transmission,
        absorption,
        ripple,
    }) = optics
    else {
        return;
    };
    fnv_f32(h, *diffuse_transmission);
    fnv_bytes(h, &[u8::from(absorption.is_some()), u8::from(ripple.is_some())]);
    if let Some(a) = absorption {
        fnv_str(h, &a.color);
        fnv_f32(h, a.distance);
    }
    if let Some(r) = ripple {
        fnv_f32(h, r.amplitude);
        fnv_f32(h, r.wavelength);
        fnv_f32(h, r.phase);
    }
}

fn hash_material_factors(h: &mut u64, m: &SceneMaterial) {
    // Desestruturação completa de propósito: um campo novo no contrato não compila até alguém decidir
    // aqui se ele muda a imagem (era assim que subsuperfície, IOR e óptica ficavam de fora).
    let SceneMaterial {
        // Em `hash_material_structure`.
        id: _,
        alpha_mode: _,
        double_sided: _,
        textures: _,
        uv_source: _,
        alpha_cutoff: _,
        // Rótulo, não muda a imagem.
        name: _,
        color,
        gloss,
        opacity,
        metalness,
        normal_scale,
        texture_mapping,
        emissive,
        clearcoat,
        clearcoat_roughness,
        subsurface,
        sheen,
        anisotropy,
        height_scale,
        ior,
        optics,
    } = m;
    fnv_str(h, color);
    for v in [gloss, opacity, metalness, normal_scale, clearcoat, clearcoat_roughness, subsurface] {
        fnv_f32(h, *v);
    }
    if let Some(sh) = sheen {
        fnv_bytes(h, &[1]);
        fnv_str(h, &sh.color);
        fnv_f32(h, sh.roughness);
        fnv_f32(h, sh.intensity);
    } else {
        fnv_bytes(h, &[0]);
    }
    if let Some(e) = emissive {
        fnv_bytes(h, &[1]);
        fnv_str(h, &e.color);
        fnv_f32(h, e.intensity);
    } else {
        fnv_bytes(h, &[0]);
    }
    if let Some(SceneAnisotropy { strength, rotation_deg }) = anisotropy {
        fnv_bytes(h, &[1]);
        fnv_f32(h, *strength);
        fnv_f32(h, *rotation_deg);
    } else {
        fnv_bytes(h, &[0]);
    }
    fnv_opt_f32(h, *height_scale);
    fnv_opt_f32(h, *ior);
    hash_optics(h, optics.as_ref());
    fnv_f32(h, texture_mapping.scale_meters);
    fnv_f32(h, texture_mapping.rotation_deg);
    fnv_f32(h, texture_mapping.offset_meters[0]);
    fnv_f32(h, texture_mapping.offset_meters[1]);
    fnv_bytes(h, &[u8::from(texture_mapping.repeat), u8::from(texture_mapping.variation)]);
}

/// Assinatura das texturas da cena: tudo o que faz o `TextureLoader` reler os pixels de um id.
#[must_use]
pub fn textures_signature(textures: &[SceneTexture]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    fnv_u64(&mut h, textures.len() as u64);
    for t in textures {
        fnv_str(&mut h, &t.id);
        fnv_str(&mut h, &t.hash);
        fnv_str(&mut h, t.normal_convention.as_str());
    }
    h
}

/// Assinaturas de estrutura (id/texturas/alpha/doubleSided) e fatores escalares de todos os materiais.
#[must_use]
pub fn materials_signatures(scene: &SceneSnapshot, extra_materials: &[SceneMaterial]) -> (u64, u64) {
    let mut hs = 0xcbf2_9ce4_8422_2325_u64;
    let mut hf = 0xcbf2_9ce4_8422_2325_u64;
    fnv_u64(&mut hs, scene.materials.len() as u64);
    fnv_u64(&mut hs, extra_materials.len() as u64);
    for m in scene.materials.iter().chain(extra_materials) {
        hash_material_structure(&mut hs, m);
        hash_material_factors(&mut hf, m);
    }
    (hs, hf)
}

/// Assinatura das luzes artificiais (exclui geometria e materiais).
#[must_use]
pub fn lights_signature(lights: &[SceneLight]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    fnv_u64(&mut h, lights.len() as u64);
    for l in lights {
        fnv_str(&mut h, &l.id);
        fnv_bytes(&mut h, &[l.kind as u8, u8::from(l.cast_shadow), u8::from(l.visible_lamp == Some(true))]);
        fnv_f32(&mut h, l.position.x);
        fnv_f32(&mut h, l.position.y);
        fnv_f32(&mut h, l.position.z);
        if let Some(d) = l.direction {
            fnv_f32(&mut h, d.x);
            fnv_f32(&mut h, d.y);
            fnv_f32(&mut h, d.z);
        }
        fnv_str(&mut h, &l.color);
        fnv_f32(&mut h, l.intensity);
        fnv_f32(&mut h, l.range.unwrap_or(0.0));
        fnv_f32(&mut h, l.inner_cone_deg.unwrap_or(0.0));
        fnv_f32(&mut h, l.outer_cone_deg.unwrap_or(0.0));
        fnv_f32(&mut h, l.width.unwrap_or(0.0));
        fnv_f32(&mut h, l.height.unwrap_or(0.0));
    }
    h
}

/// Assinatura da configuração de upload de materiais/texturas.
#[must_use]
pub fn upload_config_signature(cfg: MaterialUploadConfig) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    fnv_u64(&mut h, u64::from(cfg.texture_max_side));
    fnv_f32(&mut h, cfg.normal_strength);
    fnv_bytes(&mut h, &[u8::from(cfg.global_anti_tiling)]);
    fnv_f32(&mut h, cfg.emissive_scale);
    fnv_u64(&mut h, u64::from(cfg.veg_bark_max_side));
    h
}

/// Calcula a assinatura completa de um quadro de cena (sem tocar na GPU).
#[must_use]
pub fn compute_upload_signature(
    scene: &SceneSnapshot,
    extra_entities: &[SceneEntity],
    extra_materials: &[SceneMaterial],
    lights: &[SceneLight],
    upload_cfg: MaterialUploadConfig,
) -> SceneUploadSignature {
    let (material_ids_textures_sig, material_factors_sig) = materials_signatures(scene, extra_materials);
    SceneUploadSignature {
        geometry_sig: geometry_signature(scene, extra_entities),
        geometry_structure_sig: geometry_structure_signature(scene, extra_entities),
        material_ids_textures_sig,
        material_factors_sig,
        lights_sig: lights_signature(lights),
        upload_cfg_sig: upload_config_signature(upload_cfg),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{LightKind, SceneEntity, SceneMesh};
    use render_core::{Mat4, Vec3};

    fn base_scene() -> SceneSnapshot {
        let mut s: SceneSnapshot = serde_json::from_str(
            r##"{
              "contract": "render-scene/1.2",
              "projectId": "p",
              "projectName": "n",
              "units": { "length": "m", "angle": "rad" },
              "axes": { "up": "z", "handedness": "right", "east": "x", "north": "y" },
              "revision": 1,
              "sceneHash": { "algo": "sha256", "value": "0000000000000000000000000000000000000000000000000000000000000000" },
              "camera": {
                "projection": "perspective",
                "position": { "x": 0, "y": -5, "z": 2 },
                "target": { "x": 0, "y": 0, "z": 1 },
                "up": { "x": 0, "y": 0, "z": 1 },
                "fovY": 0.8,
                "near": 0.1,
                "far": 100
              },
              "entities": [],
              "materials": [{ "id": "m1", "color": "#cccccc", "gloss": 0.2 }],
              "lights": [{ "id": "l1", "kind": "point", "position": { "x": 0, "y": 0, "z": 2 }, "color": "#ffffff", "intensity": 10.0, "unit": "cd" }],
              "terrain": { "entityId": null, "planeFallback": { "color": "#9d9c96", "roughness": 0.95 } }
            }"##,
        )
        .unwrap();
        let mut e = SceneEntity::new("e1", "wall");
        e.transform = Mat4::IDENTITY;
        e.material_ids = vec!["m1".to_owned()];
        e.mesh = Some(SceneMesh::shared("h1"));
        s.entities.push(e);
        s
    }

    #[test]
    fn editar_luz_nao_invalida_upload_de_geometria_nem_materiais() {
        let mut scene = base_scene();
        let cfg = MaterialUploadConfig::default();
        let sig0 = compute_upload_signature(&scene, &[], &[], &scene.lights, cfg);
        scene.lights[0].position = Vec3::new(1.0, 2.0, 3.0);
        scene.lights[0].intensity = 50.0;
        scene.revision += 1;
        let sig1 = compute_upload_signature(&scene, &[], &[], &scene.lights, cfg);
        assert_eq!(sig1.diff_from(Some(sig0)), UploadChange::None);
        assert_ne!(sig1.lights_sig, sig0.lights_sig);
        assert_eq!(sig1.geometry_sig, sig0.geometry_sig);
        assert_eq!(sig1.material_ids_textures_sig, sig0.material_ids_textures_sig);
    }

    #[test]
    fn editar_cor_ou_rugosidade_do_material_classifica_material_factors_only() {
        let mut scene = base_scene();
        let cfg = MaterialUploadConfig::default();
        let sig0 = compute_upload_signature(&scene, &[], &[], &scene.lights, cfg);
        scene.materials[0].color = "#ff5500".to_owned();
        scene.materials[0].gloss = 0.8;
        let sig1 = compute_upload_signature(&scene, &[], &[], &scene.lights, cfg);
        assert_eq!(sig1.diff_from(Some(sig0)), UploadChange::MaterialFactorsOnly);
        assert_eq!(sig1.geometry_sig, sig0.geometry_sig);
    }

    #[test]
    fn trocar_opacidade_para_transparente_ou_mover_entidade_classifica_parcial_ou_full() {
        let mut scene = base_scene();
        let cfg = MaterialUploadConfig::default();
        let sig0 = compute_upload_signature(&scene, &[], &[], &scene.lights, cfg);
        scene.materials[0].opacity = 0.5;
        let sig1 = compute_upload_signature(&scene, &[], &[], &scene.lights, cfg);
        assert_eq!(sig1.diff_from_with_partial(Some(sig0), true), UploadChange::Full);

        let mut scene2 = base_scene();
        scene2.entities[0].transform.0[12] = 2.0;
        let sig2 = compute_upload_signature(&scene2, &[], &[], &scene2.lights, cfg);
        assert_eq!(sig2.diff_from_with_partial(Some(sig0), true), UploadChange::TransformsOnly);
        assert_eq!(sig2.diff_from_with_partial(Some(sig0), false), UploadChange::Full, "fallback desliga parcial");
        assert_eq!(scene2.lights[0].kind, LightKind::Point);

        let mut scene3 = base_scene();
        scene3.entities[0].mesh = Some(SceneMesh::shared("h2"));
        let sig3 = compute_upload_signature(&scene3, &[], &[], &scene3.lights, cfg);
        assert_eq!(sig3.diff_from_with_partial(Some(sig0), true), UploadChange::GeometryPartial);
        assert_eq!(sig3.diff_from_with_partial(Some(sig0), false), UploadChange::Full);
    }

    #[test]
    fn cada_fator_do_material_estatico_atualiza_a_previa() {
        use render_core::scene::{SceneAbsorption, SceneRipple};
        let cfg = MaterialUploadConfig::default();
        type Edicao = fn(&mut SceneMaterial);
        let edicoes: [(&str, Edicao); 8] = [
            ("subsuperfície", |m| m.subsurface = 0.4),
            ("refração", |m| m.ior = Some(1.33)),
            ("altura", |m| m.height_scale = Some(0.02)),
            ("anisotropia", |m| {
                m.anisotropy = Some(SceneAnisotropy {
                    strength: 0.5,
                    rotation_deg: 0.0,
                });
            }),
            ("transmissão difusa", |m| {
                m.optics = Some(SceneOptics {
                    diffuse_transmission: 0.5,
                    ..SceneOptics::default()
                });
            }),
            ("absorção", |m| {
                m.optics = Some(SceneOptics {
                    absorption: Some(SceneAbsorption {
                        color: "#88ccff".to_owned(),
                        distance: 2.0,
                    }),
                    ..SceneOptics::default()
                });
            }),
            ("ondulação", |m| {
                m.optics = Some(SceneOptics {
                    ripple: Some(SceneRipple {
                        amplitude: 0.01,
                        wavelength: 0.35,
                        phase: 0.0,
                    }),
                    ..SceneOptics::default()
                });
            }),
            ("fase da ondulação", |m| {
                m.optics = Some(SceneOptics {
                    ripple: Some(SceneRipple {
                        amplitude: 0.01,
                        wavelength: 0.35,
                        phase: 1.0,
                    }),
                    ..SceneOptics::default()
                });
            }),
        ];
        let mut vistas = vec![compute_upload_signature(&base_scene(), &[], &[], &[], cfg)];
        for (nome, editar) in edicoes {
            let mut scene = base_scene();
            editar(&mut scene.materials[0]);
            let sig = compute_upload_signature(&scene, &[], &[], &[], cfg);
            for anterior in &vistas {
                assert_eq!(sig.diff_from(Some(*anterior)), UploadChange::MaterialFactorsOnly, "{nome}");
            }
            vistas.push(sig);
        }
    }

    #[test]
    fn mudar_so_a_convencao_do_mapa_normal_muda_a_assinatura_das_texturas() {
        let mut t: SceneTexture = serde_json::from_str(r#"{ "id": "n", "mime": "image/png", "hash": "h", "uri": "n.png" }"#).unwrap();
        let gl = textures_signature(std::slice::from_ref(&t));
        assert_eq!(gl, textures_signature(std::slice::from_ref(&t)));
        t.normal_convention = render_core::scene::NormalConvention::Dx;
        assert_ne!(gl, textures_signature(std::slice::from_ref(&t)));
    }
}
