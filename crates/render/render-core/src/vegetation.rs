//! Parâmetros de vegetação, gramado 3D e instanciamento na borda do contrato de cena.
//!
//! Mantém compatibilidade total com `render-scene/1.3` (sem quebrar hashes nem literais de
//! estruturas existentes):
//! - parâmetros de gramado e folhagem de um material trafegam em `overrides[materialId].params`;
//! - instâncias de vegetação/trepadeiras usam `SceneEntity` com `kind` `"vegetation"` / `"vine"` e
//!   `mesh.shared = true`, opcionalmente acompanhadas de entidades `kind = "vegetation_asset"`
//!   (`visible = false`) que fornecem os níveis de detalhe (`l1=...`, `l2=...`).

use std::collections::BTreeMap;

use serde_json::Value;

use crate::scene::{MaterialOverride, SceneSnapshot};
use crate::settings::is_hex_color;

// spec: vegetação 0.3.0 §3 — altura mínima da lâmina de grama (1 cm).
pub const GRASS_HEIGHT_MIN_M: f32 = 0.01;
// spec: vegetação 0.3.0 §3 — altura máxima da lâmina de grama (30 cm).
pub const GRASS_HEIGHT_MAX_M: f32 = 0.30;
// spec: vegetação 0.3.0 §3 — altura padrão do gramado natural (10 cm).
pub const GRASS_HEIGHT_DEFAULT_M: f32 = 0.10;
// spec: vegetação 0.3.0 §3 — variação padrão de altura entre lâminas (35 %).
pub const GRASS_VARIATION_DEFAULT: f32 = 0.35;
// spec: vegetação 0.3.0 §3 — densidade relativa padrão do gramado (1,0).
pub const GRASS_DENSITY_DEFAULT: f32 = 1.0;
// spec: vegetação 0.3.0 §3 — densidade relativa máxima permitida do gramado (2,0).
pub const GRASS_DENSITY_MAX: f32 = 2.0;
// spec: vegetação 0.3.0 §3 — curvatura padrão da lâmina (0..1).
pub const GRASS_CURVATURE_DEFAULT: f32 = 0.45;
// spec: vegetação 0.3.0 §3 — fração padrão de folhas secas no gramado (8 %).
pub const GRASS_DRY_RATIO_DEFAULT: f32 = 0.08;
// spec: vegetação 0.3.0 §3 — inclinação máxima em relação à vertical para nascer grama (45°, cos = √2/2).
pub const GRASS_MAX_SLOPE_COS: f32 = std::f32::consts::FRAC_1_SQRT_2;

/// Parâmetros de vento em tempo real (`overrides["__hestia_wind"].params`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WindParams {
    pub enabled: bool,
    pub speed_kmh: f32,
    pub intensity: f32,
    pub dir: [f32; 2],
    pub follow_sun: bool,
    pub time_sec: Option<f32>,
    /// Intensidade das rajadas viajantes (`0..1`, padrão `0.3`).
    pub gust: f32,
    /// Período de loop estrito em segundos (`0` = contínuo sem loop).
    pub loop_sec: f32,
    /// Anima a vegetação ao vivo na prévia parada (padrão `false`, preserva fps de repouso).
    pub preview_live: bool,
    /// Sub-instantes de obturador / desfoque de movimento no vídeo (padrão `true`).
    pub motion_blur: bool,
    /// Permite animar a captura parada quando não há `windTimeSec` explícito (padrão `false` = bit-a-bit).
    pub animate_capture: bool,
}

impl Default for WindParams {
    fn default() -> Self {
        Self {
            enabled: true,
            speed_kmh: 12.0,
            intensity: 0.40,
            dir: [0.94, 0.34],
            follow_sun: false,
            time_sec: None,
            gust: crate::wind::WIND_GUST_DEFAULT,
            loop_sec: crate::wind::WIND_LOOP_SEC_DEFAULT,
            preview_live: crate::wind::WIND_PREVIEW_LIVE_DEFAULT,
            motion_blur: crate::wind::WIND_MOTION_BLUR_DEFAULT,
            animate_capture: crate::wind::WIND_ANIMATE_CAPTURE_DEFAULT,
        }
    }
}

/// Lê os parâmetros de vento opcionais do snapshot sem quebrar o schema 1.3.
#[must_use]
pub fn wind_params_from_scene(scene: &SceneSnapshot) -> WindParams {
    let Some(params) = scene.overrides.get("__hestia_wind").and_then(|o| o.params.as_ref()) else {
        return WindParams::default();
    };
    let enabled = param_bool(params, "windEnabled").unwrap_or(true);
    let (speed_kmh, raw_intensity) = if let Some(speed) = param_f32(params, "windSpeedKmh") {
        let s = speed.clamp(0.0, 120.0);
        (s, (s / 30.0).clamp(0.0, 2.5))
    } else {
        let i = param_f32(params, "windIntensity").unwrap_or(0.40).clamp(0.0, 2.5);
        (i * 30.0, i)
    };
    let intensity = if enabled { raw_intensity } else { 0.0 };
    let follow_sun = param_bool(params, "windFollowSun").unwrap_or(false);
    let dir = if let Some(deg) = param_f32(params, "windDirDeg") {
        crate::wind::wind_dir_vec(deg)
    } else {
        let dx = param_f32(params, "windDirX").unwrap_or(0.94);
        let dy = param_f32(params, "windDirY").unwrap_or(0.34);
        let len = (dx * dx + dy * dy).sqrt();
        if len > 1e-4 {
            [dx / len, dy / len]
        } else {
            [0.94, 0.34]
        }
    };
    let time_sec = param_f32(params, "windTimeSec").map(|t| t.max(0.0));
    let gust = param_f32(params, "windGust").unwrap_or(crate::wind::WIND_GUST_DEFAULT).clamp(0.0, 1.0);
    let loop_sec = param_f32(params, "windLoopSec").unwrap_or(crate::wind::WIND_LOOP_SEC_DEFAULT).max(0.0);
    let preview_live = param_bool(params, "windPreviewLive").unwrap_or(crate::wind::WIND_PREVIEW_LIVE_DEFAULT);
    let motion_blur = param_bool(params, "windMotionBlur").unwrap_or(crate::wind::WIND_MOTION_BLUR_DEFAULT);
    let animate_capture = param_bool(params, "windAnimateCapture").unwrap_or(crate::wind::WIND_ANIMATE_CAPTURE_DEFAULT);
    WindParams {
        enabled,
        speed_kmh,
        intensity,
        dir,
        follow_sun,
        time_sec,
        gust,
        loop_sec,
        preview_live,
        motion_blur,
        animate_capture,
    }
}

/// Propriedades de gramado 3D associadas a um material (`Material.aparencia.grama`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GrassParams {
    pub enabled: bool,
    pub height_m: f32,
    pub height_variation: f32,
    pub density: f32,
    pub curvature: f32,
    pub dry_ratio: f32,
}

impl Default for GrassParams {
    fn default() -> Self {
        Self {
            enabled: false,
            height_m: GRASS_HEIGHT_DEFAULT_M,
            height_variation: GRASS_VARIATION_DEFAULT,
            density: GRASS_DENSITY_DEFAULT,
            curvature: GRASS_CURVATURE_DEFAULT,
            dry_ratio: GRASS_DRY_RATIO_DEFAULT,
        }
    }
}

/// Propriedades extras de folhagem de um material (verso da folha, translucidez e vento).
#[derive(Debug, Clone, PartialEq)]
pub struct FoliageParams {
    pub back_color: Option<String>,
    pub translucency_color: Option<String>,
    pub wind_weight: f32,
}

impl Default for FoliageParams {
    fn default() -> Self {
        Self {
            back_color: None,
            translucency_color: None,
            wind_weight: 0.0,
        }
    }
}

/// Metadados compactos por instância de vegetação lidos de `entity.name` (`veg|t=RRGGBB|w=0.37|a=1.00|p=1`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VegetationInstanceMeta {
    /// Fator multiplicador linear (ou sRGB normalizado no upload) de variação entre plantas.
    pub tint_srgb: [f32; 3],
    /// Fase de vento em `[0, 1]`.
    pub wind_phase: f32,
    /// Multiplicador de amplitude do vento (`0` = estático).
    pub wind_amp: f32,
    /// Espécie palmácea (copa fecha levemente a favor do vento forte).
    pub is_palm: bool,
    /// Tag opcional de classe de espécie (`|k=tree|palm|shrub|hedge|grass`).
    pub species_kind: Option<u8>,
}

impl Default for VegetationInstanceMeta {
    fn default() -> Self {
        Self {
            tint_srgb: [1.0, 1.0, 1.0],
            wind_phase: 0.0,
            wind_amp: 1.0,
            is_palm: false,
            species_kind: None,
        }
    }
}

/// Metadados de LOD de um ativo de vegetação lidos de `entity.name` (`l1=blake3:...|l2=blake3:...`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct VegetationLodRefs {
    pub lod1_hash: Option<String>,
    pub lod2_hash: Option<String>,
}

fn param_bool(params: &BTreeMap<String, Value>, key: &str) -> Option<bool> {
    params.get(key).and_then(Value::as_bool)
}

fn param_f32(params: &BTreeMap<String, Value>, key: &str) -> Option<f32> {
    let val = params.get(key).and_then(Value::as_f64)?;
    val.is_finite().then_some(val as f32)
}

fn param_hex(params: &BTreeMap<String, Value>, key: &str) -> Option<String> {
    let s = params.get(key).and_then(Value::as_str)?;
    is_hex_color(s).then(|| s.to_owned())
}

/// Extrai os parâmetros de gramado 3D de `overrides[material_id].params`.
#[must_use]
pub fn grass_params_from_override(over: Option<&MaterialOverride>) -> Option<GrassParams> {
    let params = over?.params.as_ref()?;
    let enabled = param_bool(params, "grassEnabled")?;
    if !enabled {
        return None;
    }
    Some(GrassParams {
        enabled: true,
        height_m: param_f32(params, "grassHeightM")
            .unwrap_or(GRASS_HEIGHT_DEFAULT_M)
            .clamp(GRASS_HEIGHT_MIN_M, GRASS_HEIGHT_MAX_M),
        height_variation: param_f32(params, "grassHeightVariation").unwrap_or(GRASS_VARIATION_DEFAULT).clamp(0.0, 1.0),
        density: param_f32(params, "grassDensity")
            .unwrap_or(GRASS_DENSITY_DEFAULT)
            .clamp(0.05, GRASS_DENSITY_MAX),
        curvature: param_f32(params, "grassCurvature").unwrap_or(GRASS_CURVATURE_DEFAULT).clamp(0.0, 1.0),
        dry_ratio: param_f32(params, "grassDryRatio").unwrap_or(GRASS_DRY_RATIO_DEFAULT).clamp(0.0, 1.0),
    })
}

/// Extrai os parâmetros de folhagem de `overrides[material_id].params`.
#[must_use]
pub fn foliage_params_from_override(over: Option<&MaterialOverride>) -> FoliageParams {
    let Some(params) = over.and_then(|o| o.params.as_ref()) else {
        return FoliageParams::default();
    };
    FoliageParams {
        back_color: param_hex(params, "backColor"),
        translucency_color: param_hex(params, "translucencyColor"),
        wind_weight: param_f32(params, "windWeight").unwrap_or(0.0).clamp(0.0, 2.0),
    }
}

/// Verifica se uma entidade da cena é instância de vegetação (árvore, palmeira, arbusto, forração, trepadeira).
#[must_use]
pub fn is_vegetation_entity_kind(kind: &str) -> bool {
    matches!(kind, "vegetation" | "vine")
}

/// Verifica se uma entidade da cena é apenas um ativo de malha/LOD para instanciamento.
#[must_use]
pub fn is_vegetation_asset_kind(kind: &str) -> bool {
    kind == "vegetation_asset"
}

/// Faz o parse de `entity.name` no formato compacto `"veg|t=RRGGBB|w=0.37|a=1.00"`.
#[must_use]
pub fn parse_vegetation_instance_meta(name: Option<&str>) -> VegetationInstanceMeta {
    let mut meta = VegetationInstanceMeta::default();
    let Some(raw) = name else {
        return meta;
    };
    if !raw.starts_with("veg|") {
        return meta;
    }
    for part in raw.split('|').skip(1) {
        if let Some(hex) = part.strip_prefix("t=") {
            if let Some(rgb) = parse_hex6(hex) {
                meta.tint_srgb = rgb;
            }
        } else if let Some(w) = part.strip_prefix("w=") {
            if let Ok(v) = w.parse::<f32>() {
                if v.is_finite() {
                    meta.wind_phase = v.fract().abs();
                }
            }
        } else if let Some(a) = part.strip_prefix("a=") {
            if let Ok(v) = a.parse::<f32>() {
                if v.is_finite() {
                    meta.wind_amp = v.clamp(0.0, 2.0);
                }
            }
        } else if let Some(p) = part.strip_prefix("p=") {
            meta.is_palm = p == "1" || p.eq_ignore_ascii_case("true");
        } else if let Some(k) = part.strip_prefix("k=") {
            meta.species_kind = Some(crate::wind::WindSpeciesKind::infer(meta.is_palm, meta.wind_amp, 4.0, Some(k)).code());
        }
    }
    meta
}

/// Faz o parse de `entity.name` de um ativo de vegetação (`"l1=blake3:...|l2=blake3:..."`).
#[must_use]
pub fn parse_vegetation_lod_refs(name: Option<&str>) -> VegetationLodRefs {
    let mut refs = VegetationLodRefs::default();
    let Some(raw) = name else {
        return refs;
    };
    for part in raw.split('|') {
        if let Some(h) = part.strip_prefix("l1=") {
            if !h.is_empty() {
                refs.lod1_hash = Some(h.to_owned());
            }
        } else if let Some(h) = part.strip_prefix("l2=") {
            if !h.is_empty() {
                refs.lod2_hash = Some(h.to_owned());
            }
        }
    }
    refs
}

/// Coleta todas as referências de LOD (`lod0_hash -> VegetationLodRefs`) declaradas no snapshot.
#[must_use]
pub fn collect_lod_map(scene: &SceneSnapshot) -> BTreeMap<String, VegetationLodRefs> {
    let mut map = BTreeMap::new();
    for entity in &scene.entities {
        if !is_vegetation_asset_kind(&entity.kind) {
            continue;
        }
        let Some(mesh) = &entity.mesh else {
            continue;
        };
        let refs = parse_vegetation_lod_refs(entity.name.as_deref());
        if refs.lod1_hash.is_some() || refs.lod2_hash.is_some() {
            map.insert(mesh.hash.clone(), refs);
        }
    }
    map
}

fn parse_hex6(hex: &str) -> Option<[f32; 3]> {
    let clean = hex.strip_prefix('#').unwrap_or(hex);
    if clean.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&clean[0..2], 16).ok()?;
    let g = u8::from_str_radix(&clean[2..4], 16).ok()?;
    let b = u8::from_str_radix(&clean[4..6], 16).ok()?;
    Some([f32::from(r) / 255.0, f32::from(g) / 255.0, f32::from(b) / 255.0])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_instance_meta_e_lod_refs() {
        let meta = parse_vegetation_instance_meta(Some("veg|t=ff8040|w=0.35|a=1.25"));
        assert!((meta.tint_srgb[0] - 1.0).abs() < 1e-3);
        assert!((meta.tint_srgb[1] - 128.0 / 255.0).abs() < 1e-3);
        assert!((meta.tint_srgb[2] - 64.0 / 255.0).abs() < 1e-3);
        assert!((meta.wind_phase - 0.35).abs() < 1e-5);
        assert!((meta.wind_amp - 1.25).abs() < 1e-5);

        let meta_palm = parse_vegetation_instance_meta(Some("veg|t=ffffff|w=0.2|a=1.0|p=1"));
        assert!(meta_palm.is_palm);
        assert!(!meta.is_palm);

        let refs = parse_vegetation_lod_refs(Some("l1=blake3:aaaa|l2=blake3:bbbb"));
        assert_eq!(refs.lod1_hash.as_deref(), Some("blake3:aaaa"));
        assert_eq!(refs.lod2_hash.as_deref(), Some("blake3:bbbb"));
    }

    #[test]
    fn wind_params_le_velocidade_direcao_e_tempo_deterministico() {
        let mut scene = SceneSnapshot {
            contract: "render-scene/1.3".to_owned(),
            project_id: "p".to_owned(),
            project_name: String::new(),
            revision: 1,
            units: crate::scene::SceneUnits::default(),
            axes: crate::scene::SceneAxes::default(),
            scene_hash: crate::scene::SceneHash::sha256("00".repeat(32)),
            entities: Vec::new(),
            materials: Vec::new(),
            textures: Vec::new(),
            lights: Vec::new(),
            camera: crate::Camera::default(),
            terrain: crate::scene::Terrain::default(),
            visibility: crate::scene::Visibility::default(),
            overrides: BTreeMap::new(),
        };
        let mut params = BTreeMap::new();
        params.insert("windEnabled".to_owned(), Value::Bool(true));
        params.insert("windSpeedKmh".to_owned(), Value::from(60.0));
        params.insert("windDirDeg".to_owned(), Value::from(90.0));
        params.insert("windTimeSec".to_owned(), Value::from(4.25));
        scene.overrides.insert(
            "__hestia_wind".to_owned(),
            MaterialOverride {
                params: Some(params),
                ..Default::default()
            },
        );
        let w = wind_params_from_scene(&scene);
        assert!(w.enabled);
        assert!((w.speed_kmh - 60.0).abs() < 1e-5);
        assert!((w.intensity - 2.0).abs() < 1e-5);
        assert!(w.dir[0].abs() < 1e-5 && (w.dir[1] - 1.0).abs() < 1e-5);
        assert_eq!(w.time_sec, Some(4.25));

        // Vento desligado zera intensidade efetiva
        scene
            .overrides
            .get_mut("__hestia_wind")
            .unwrap()
            .params
            .as_mut()
            .unwrap()
            .insert("windEnabled".to_owned(), Value::Bool(false));
        let w_off = wind_params_from_scene(&scene);
        assert!(!w_off.enabled);
        assert_eq!(w_off.intensity, 0.0);
    }

    #[test]
    fn grass_params_override_le_e_limita_valores() {
        let mut params = BTreeMap::new();
        params.insert("grassEnabled".to_owned(), Value::Bool(true));
        params.insert("grassHeightM".to_owned(), Value::from(0.14));
        params.insert("grassDryRatio".to_owned(), Value::from(0.2));
        let ov = MaterialOverride {
            params: Some(params),
            ..Default::default()
        };
        let grass = grass_params_from_override(Some(&ov)).expect("grama ativa");
        assert!(grass.enabled);
        assert!((grass.height_m - 0.14).abs() < 1e-6);
        assert!((grass.dry_ratio - 0.2).abs() < 1e-6);
    }
}
