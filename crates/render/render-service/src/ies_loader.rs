//! Resolução de perfis IES da cena para a textura `R16Float` 128×64 (G-luminarias).
//!
//! Ordem de precedência por luz:
//! 1. `iesData` (conteúdo textual LM-63 embutido);
//! 2. `ies` (caminho relativo seguro de arquivo `.ies` sob `base_dir`, até `TAMANHO_MAXIMO_BYTES`);
//! 3. `iesProfile` (preset embutido `downlight_open`, `spot_fechado`/`spot_narrow`, `wall_washer`, `difuso`/`diffuse`).
//!
//! Função pura + leitura opcional em disco; sem estado de GPU ou aleatoriedade.

use std::collections::BTreeMap;
use std::hash::{Hash, Hasher};
use std::io::Read;
use std::path::{Component, Path, PathBuf};

use render_core::ies::{parse, parse_str, IesProfile, TAMANHO_MAXIMO_BYTES};
use render_core::scene::SceneLight;
use render_raster::ies_lights::{resolve_ies, IesPack};

/// Chave determinística do conjunto de perfis IES ativos da cena (`0` quando nenhuma luz pede IES).
#[must_use]
pub fn ies_cache_key(lights: &[SceneLight]) -> u64 {
    let mut ordered: Vec<&SceneLight> = lights
        .iter()
        .filter(|light| light.ies.is_some() || light.ies_data.is_some() || light.ies_profile.is_some())
        .collect();
    if ordered.is_empty() {
        return 0;
    }
    ordered.sort_by(|a, b| a.id.cmp(&b.id));
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    ordered.len().hash(&mut hasher);
    for light in ordered {
        light.id.hash(&mut hasher);
        light.kind.as_str().hash(&mut hasher);
        light.ies_profile.map(|p| p.as_str()).hash(&mut hasher);
        light.ies.hash(&mut hasher);
        light.ies_data.hash(&mut hasher);
    }
    // Garante que uma cena com pedido IES nunca colide com `0` (sentinela de vazio).
    hasher.finish().max(1)
}

/// Resolve todos os perfis IES solicitados pelas luzes da cena e empacota em `IesPack`.
#[must_use]
pub fn resolve_scene_ies(lights: &[SceneLight], base_dir: Option<&Path>) -> (u64, IesPack) {
    let key = ies_cache_key(lights);
    if key == 0 {
        return (0, IesPack::default());
    }
    let mut profiles: BTreeMap<String, IesProfile> = BTreeMap::new();
    for light in lights {
        if let Some(raw) = light.ies_data.as_deref() {
            if let Ok(profile) = parse_str(raw) {
                profiles.insert(light.id.clone(), profile);
                continue;
            }
        }
        if let (Some(rel), Some(root)) = (light.ies.as_deref(), base_dir) {
            if let Some(profile) = read_ies_file(root, rel) {
                profiles.insert(light.id.clone(), profile);
                continue;
            }
        }
        if let Some(preset) = light.ies_profile {
            profiles.insert(light.id.clone(), preset.profile());
        }
    }
    (key, resolve_ies(lights, &profiles))
}

fn read_ies_file(root: &Path, relative: &str) -> Option<IesProfile> {
    let path = safe_relative_ies_path(root, relative)?;
    let file = std::fs::File::open(path).ok()?;
    let limit = (TAMANHO_MAXIMO_BYTES as u64).saturating_add(1);
    let mut buf = Vec::new();
    file.take(limit).read_to_end(&mut buf).ok()?;
    parse(&buf).ok()
}

fn safe_relative_ies_path(root: &Path, relative: &str) -> Option<PathBuf> {
    let rel = Path::new(relative);
    if rel.is_absolute() || relative.is_empty() {
        return None;
    }
    for comp in rel.components() {
        match comp {
            Component::Normal(_) | Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    Some(root.join(rel))
}

#[cfg(test)]
mod tests {
    use super::*;
    use render_core::scene::{IesPreset, LightKind};
    use render_core::Vec3;

    fn luz(id: &str) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            kind: LightKind::Spot,
            position: Vec3::new(0.0, 0.0, 2.5),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            color: "#FFFFFF".to_owned(),
            intensity: 1000.0,
            unit: "cd".to_owned(),
            range: Some(6.0),
            inner_cone_deg: Some(25.0),
            outer_cone_deg: Some(50.0),
            width: None,
            height: None,
            cast_shadow: true,
            ies_profile: None,
            ies_data: None,
            ies: None,
            visible_lamp: None,
            lamp_radius: None,
            diffuser_color: None,
        }
    }

    const IES_MINIMO: &str = "IESNA:LM-63-2002\nTILT=NONE\n1 1000 1 3 1 1 1 0 0 0\n1 1 10\n0 45 90\n0\n1000 200 0\n";

    #[test]
    fn cena_sem_ies_devolve_chave_zero_e_pack_vazio() {
        let mut l = luz("l1");
        let (key, pack) = resolve_scene_ies(&[l.clone()], None);
        assert_eq!(key, 0);
        assert_eq!(pack.count(), 0);
        assert!(pack.warnings.is_empty());

        l.ies_profile = Some(IesPreset::DownlightOpen);
        let (k2, p2) = resolve_scene_ies(&[l], None);
        assert_ne!(k2, 0);
        assert_eq!(p2.count(), 1);
    }

    #[test]
    fn ies_data_tem_precedencia_sobre_ies_profile_e_muda_chave() {
        let mut l_preset = luz("l1");
        l_preset.ies_profile = Some(IesPreset::SpotNarrow);
        let (k_preset, _) = resolve_scene_ies(std::slice::from_ref(&l_preset), None);

        let mut l_custom = l_preset.clone();
        l_custom.ies_data = Some(IES_MINIMO.to_owned());
        let (k_custom, p_custom) = resolve_scene_ies(std::slice::from_ref(&l_custom), None);

        assert_ne!(k_preset, k_custom);
        assert_eq!(p_custom.count(), 1);
        assert_eq!(p_custom.layer_plus_one("l1"), 1);
    }

    #[test]
    fn recusa_caminho_ies_inseguro() {
        let root = Path::new("/tmp");
        assert!(safe_relative_ies_path(root, "../segredo.ies").is_none());
        assert!(safe_relative_ies_path(root, "/etc/passwd").is_none());
        assert!(safe_relative_ies_path(root, "perfis/spot.ies").is_some());
    }
}
