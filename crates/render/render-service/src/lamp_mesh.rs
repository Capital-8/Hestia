//! Geometria emissiva visível das luminárias (`visibleLamp`, G-luminarias).
//!
//! Quando uma luminária tem `visibleLamp = true` e está acesa (`intensity > 0`), gera uma malha
//! enxuta de difusor/bulbo na posição e direção da luz, com material opaco emissivo que participa do
//! HDR, do bloom e dos reflexos SSR/planar, ficando fora do passador de sombra (`ground::casts_shadow`)
//! para nunca projetar sombra em si mesma.

use render_core::hash::blake3_tagged;
use render_core::scene::{AlphaMode, LightKind, MeshGroup, SceneEmissive, SceneEntity, SceneLight, SceneMaterial, SceneMesh, UvSource};
use render_core::{Mat4, Vec3};

/// Prefixo estável das entidades sintéticas de bulbo/difusor visível.
pub const LAMP_ENTITY_PREFIX: &str = "__hestia_lamp_";
/// Prefixo estável dos materiais emissivos das lâmpadas visíveis.
pub const LAMP_MATERIAL_PREFIX: &str = "__hestia_lamp_mat_";

const LAMP_RADIAL_SEGMENTS: usize = 12;
const LAMP_POINT_RINGS: usize = 6;
const LAMP_RADIUS_MIN_M: f32 = 0.01;
const LAMP_RADIUS_MAX_M: f32 = 1.0;
const LAMP_SPOT_DEFAULT_RADIUS_M: f32 = 0.055;
const LAMP_POINT_DEFAULT_RADIUS_M: f32 = 0.06;
const LAMP_AREA_DEFAULT_SIDE_M: f32 = 0.30;
const LAMP_MIN_EMISSIVE: f32 = 6.0;
const LAMP_MAX_EMISSIVE: f32 = 40.0;
const LAMP_AREA_MAX_EMISSIVE: f32 = 36.0;
const LAMP_DEFAULT_COLOR: &str = "#fff4e0";

/// `true` se `id` pertence a uma malha sintética de lâmpada visível.
#[must_use]
pub fn is_lamp_entity(id: &str) -> bool {
    id.starts_with(LAMP_ENTITY_PREFIX)
}

/// Chave determinística para o conjunto de lâmpadas visíveis (`0` quando nenhuma lâmpada pede geometria).
#[must_use]
pub fn visible_lamps_cache_key(lights: &[SceneLight]) -> u64 {
    use std::hash::{Hash, Hasher};

    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    let mut count = 0_u32;
    for light in lights {
        if light.visible_lamp != Some(true) || !light.intensity.is_finite() || light.intensity <= 0.0 {
            continue;
        }
        count += 1;
        light.id.hash(&mut hasher);
        light.kind.as_str().hash(&mut hasher);
        light.position.x.to_bits().hash(&mut hasher);
        light.position.y.to_bits().hash(&mut hasher);
        light.position.z.to_bits().hash(&mut hasher);
        if let Some(d) = light.direction {
            d.x.to_bits().hash(&mut hasher);
            d.y.to_bits().hash(&mut hasher);
            d.z.to_bits().hash(&mut hasher);
        }
        light.lamp_radius.map(f32::to_bits).hash(&mut hasher);
        light.width.map(f32::to_bits).hash(&mut hasher);
        light.height.map(f32::to_bits).hash(&mut hasher);
        light.diffuser_color.hash(&mut hasher);
        light.color.hash(&mut hasher);
        light.intensity.to_bits().hash(&mut hasher);
    }
    if count == 0 {
        return 0;
    }
    count.hash(&mut hasher);
    hasher.finish().max(1)
}

/// Constrói as entidades e materiais emissivos extras para todas as luzes visíveis e acesas,
/// agrupando geometrias de mesmo difusor/emissivo para reduzir draw calls.
#[must_use]
pub fn build_visible_lamps(lights: &[SceneLight]) -> (Vec<SceneEntity>, Vec<SceneMaterial>) {
    use std::collections::BTreeMap;

    struct Bucket {
        color: String,
        intensity: f32,
        positions: Vec<f32>,
        normals: Vec<f32>,
        uvs: Vec<f32>,
        indices: Vec<u32>,
        hash_seed: String,
    }

    let mut buckets: BTreeMap<(String, u32), Bucket> = BTreeMap::new();

    for light in lights {
        if light.visible_lamp != Some(true) {
            continue;
        }
        if !light.intensity.is_finite() || light.intensity <= 0.0 {
            continue;
        }
        let pos = light.position;
        if !(pos.x.is_finite() && pos.y.is_finite() && pos.z.is_finite()) {
            continue;
        }

        let dir = normalize_or_default(light.direction, [0.0, 0.0, -1.0]);
        let color = valid_color_or_default(light.diffuser_color.as_deref(), &light.color);
        let emissive_intensity = emissive_for_light(light);

        let (p, n, uv, idx, dim_tag) = match light.kind {
            LightKind::Spot => {
                let radius = light
                    .lamp_radius
                    .unwrap_or(LAMP_SPOT_DEFAULT_RADIUS_M)
                    .clamp(LAMP_RADIUS_MIN_M, LAMP_RADIUS_MAX_M);
                let (p, n, uv, idx) = build_spot_cap([pos.x, pos.y, pos.z], dir, radius);
                (p, n, uv, idx, [radius, 0.0])
            }
            LightKind::Point => {
                let radius = light
                    .lamp_radius
                    .unwrap_or(LAMP_POINT_DEFAULT_RADIUS_M)
                    .clamp(LAMP_RADIUS_MIN_M, LAMP_RADIUS_MAX_M);
                let (p, n, uv, idx) = build_point_sphere([pos.x, pos.y, pos.z], radius);
                (p, n, uv, idx, [radius, 0.0])
            }
            LightKind::Area => {
                let w = light.width.unwrap_or(LAMP_AREA_DEFAULT_SIDE_M).clamp(0.02, 20.0);
                let h = light.height.unwrap_or(LAMP_AREA_DEFAULT_SIDE_M).clamp(0.02, 20.0);
                let (p, n, uv, idx) = build_area_quad([pos.x, pos.y, pos.z], dir, w, h);
                (p, n, uv, idx, [w, h])
            }
            LightKind::Unsupported => continue,
        };

        let key = (color.clone(), emissive_intensity.to_bits());
        let bucket = buckets.entry(key).or_insert_with(|| Bucket {
            color,
            intensity: emissive_intensity,
            positions: Vec::new(),
            normals: Vec::new(),
            uvs: Vec::new(),
            indices: Vec::new(),
            hash_seed: String::new(),
        });
        let base_vertex = (bucket.positions.len() / 3) as u32;
        bucket.positions.extend_from_slice(&p);
        bucket.normals.extend_from_slice(&n);
        bucket.uvs.extend_from_slice(&uv);
        bucket.indices.extend(idx.into_iter().map(|i| base_vertex + i));
        bucket.hash_seed.push_str(&format!(
            "{}:{}:{:.4},{:.4},{:.4}:{:.4},{:.4};",
            light.id,
            light.kind.as_str(),
            pos.x,
            pos.y,
            pos.z,
            dim_tag[0],
            dim_tag[1],
        ));
    }

    let mut entities = Vec::with_capacity(buckets.len());
    let mut materials = Vec::with_capacity(buckets.len());
    for (idx_bucket, ((_, _), bucket)) in buckets.into_iter().enumerate() {
        let mat_id = format!("{LAMP_MATERIAL_PREFIX}{idx_bucket}");
        let entity_id = format!("{LAMP_ENTITY_PREFIX}{idx_bucket}");
        let mesh_hash = blake3_tagged(bucket.hash_seed.as_bytes());
        let vertex_count = (bucket.positions.len() / 3) as u32;
        let index_count = bucket.indices.len() as u32;
        let aabb = compute_aabb(&bucket.positions);

        let mesh = SceneMesh {
            hash: mesh_hash,
            vertex_count,
            index_count,
            positions: bucket.positions,
            normals: bucket.normals,
            uvs: bucket.uvs,
            indices: bucket.indices,
            groups: vec![MeshGroup {
                start: 0,
                count: index_count,
                material_id: Some(mat_id.clone()),
            }],
            aabb: Some(aabb),
            ..SceneMesh::default()
        };

        let mut material = SceneMaterial::renderer_default();
        material.id = mat_id.clone();
        material.color = bucket.color.clone();
        material.gloss = 0.15;
        material.opacity = 1.0;
        material.metalness = 0.0;
        material.alpha_mode = AlphaMode::Opaque;
        material.double_sided = true;
        material.uv_source = UvSource::Mesh;
        material.emissive = Some(SceneEmissive {
            color: bucket.color,
            intensity: bucket.intensity,
        });
        materials.push(material);

        entities.push(SceneEntity {
            id: entity_id,
            kind: "lamp_diffuser".to_owned(),
            name: None,
            level_id: None,
            material_ids: vec![mat_id],
            transform: Mat4::IDENTITY,
            mesh: Some(mesh),
            visible: true,
            aabb: Some(aabb),
        });
    }

    (entities, materials)
}

fn emissive_for_light(light: &SceneLight) -> f32 {
    match light.kind {
        LightKind::Area => (light.intensity / 150.0).clamp(LAMP_MIN_EMISSIVE, LAMP_AREA_MAX_EMISSIVE),
        LightKind::Point | LightKind::Spot => (light.intensity.sqrt() * 2.2).clamp(LAMP_MIN_EMISSIVE, LAMP_MAX_EMISSIVE),
        LightKind::Unsupported => LAMP_MIN_EMISSIVE,
    }
}

fn valid_color_or_default(primary: Option<&str>, fallback: &str) -> String {
    if let Some(hex) = primary {
        if is_hex_rgb(hex) {
            return hex.to_owned();
        }
    }
    if is_hex_rgb(fallback) {
        return fallback.to_owned();
    }
    LAMP_DEFAULT_COLOR.to_owned()
}

fn is_hex_rgb(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 7 && b[0] == b'#' && b[1..].iter().all(u8::is_ascii_hexdigit)
}

fn normalize_or_default(v: Option<Vec3>, default: [f32; 3]) -> [f32; 3] {
    let Some(v) = v else {
        return default;
    };
    let len = (v.x * v.x + v.y * v.y + v.z * v.z).sqrt();
    if len.is_finite() && len > 1.0e-5 {
        [v.x / len, v.y / len, v.z / len]
    } else {
        default
    }
}

fn ortho_basis(axis: [f32; 3]) -> ([f32; 3], [f32; 3]) {
    let reference = if axis[2].abs() > 0.999 { [0.0, 1.0, 0.0] } else { [0.0, 0.0, 1.0] };
    let rx = reference[1] * axis[2] - reference[2] * axis[1];
    let ry = reference[2] * axis[0] - reference[0] * axis[2];
    let rz = reference[0] * axis[1] - reference[1] * axis[0];
    let rlen = (rx * rx + ry * ry + rz * rz).sqrt().max(1.0e-6);
    let right = [rx / rlen, ry / rlen, rz / rlen];
    let up = [
        axis[1] * right[2] - axis[2] * right[1],
        axis[2] * right[0] - axis[0] * right[2],
        axis[0] * right[1] - axis[1] * right[0],
    ];
    (right, up)
}

/// Calota esférica suave orientada na direção de emissão do spot (`dir`).
fn build_spot_cap(pos: [f32; 3], dir: [f32; 3], radius: f32) -> (Vec<f32>, Vec<f32>, Vec<f32>, Vec<u32>) {
    let (right, up) = ortho_basis(dir);
    let depth = radius * 0.28;
    // Slight offset forward so ceiling trim does not z-fight the recessed diffuser.
    let origin = [pos[0] + dir[0] * 0.002, pos[1] + dir[1] * 0.002, pos[2] + dir[2] * 0.002];

    let mut positions = Vec::new();
    let mut normals = Vec::new();
    let mut uvs = Vec::new();
    let mut indices = Vec::new();

    // Tip vertex along `dir`
    positions.extend_from_slice(&[origin[0] + dir[0] * depth, origin[1] + dir[1] * depth, origin[2] + dir[2] * depth]);
    normals.extend_from_slice(&dir);
    uvs.extend_from_slice(&[0.5, 0.5]);

    for seg in 0..LAMP_RADIAL_SEGMENTS {
        let angle = (seg as f32 / LAMP_RADIAL_SEGMENTS as f32) * std::f32::consts::TAU;
        let (sin, cos) = angle.sin_cos();
        let radial = [right[0] * cos + up[0] * sin, right[1] * cos + up[1] * sin, right[2] * cos + up[2] * sin];
        let rim = [origin[0] + radial[0] * radius, origin[1] + radial[1] * radius, origin[2] + radial[2] * radius];
        let n = normalize_pair(radial, dir, 0.35, 0.94);
        positions.extend_from_slice(&rim);
        normals.extend_from_slice(&n);
        uvs.extend_from_slice(&[0.5 + 0.5 * cos, 0.5 + 0.5 * sin]);
    }

    for seg in 0..LAMP_RADIAL_SEGMENTS {
        let next = (seg + 1) % LAMP_RADIAL_SEGMENTS;
        indices.push(0);
        indices.push(1 + seg as u32);
        indices.push(1 + next as u32);
    }

    (positions, normals, uvs, indices)
}

fn build_point_sphere(pos: [f32; 3], radius: f32) -> (Vec<f32>, Vec<f32>, Vec<f32>, Vec<u32>) {
    let mut positions = Vec::new();
    let mut normals = Vec::new();
    let mut uvs = Vec::new();
    let mut indices = Vec::new();

    for ring in 0..=LAMP_POINT_RINGS {
        let v = ring as f32 / LAMP_POINT_RINGS as f32;
        let phi = v * std::f32::consts::PI;
        let (sin_p, cos_p) = phi.sin_cos();
        for seg in 0..=LAMP_RADIAL_SEGMENTS {
            let u = seg as f32 / LAMP_RADIAL_SEGMENTS as f32;
            let theta = u * std::f32::consts::TAU;
            let (sin_t, cos_t) = theta.sin_cos();
            let nx = sin_p * cos_t;
            let ny = sin_p * sin_t;
            let nz = cos_p;
            positions.extend_from_slice(&[pos[0] + nx * radius, pos[1] + ny * radius, pos[2] + nz * radius]);
            normals.extend_from_slice(&[nx, ny, nz]);
            uvs.extend_from_slice(&[u, v]);
        }
    }

    let stride = (LAMP_RADIAL_SEGMENTS + 1) as u32;
    for ring in 0..LAMP_POINT_RINGS as u32 {
        for seg in 0..LAMP_RADIAL_SEGMENTS as u32 {
            let a = ring * stride + seg;
            let b = a + stride;
            indices.extend_from_slice(&[a, b, a + 1, a + 1, b, b + 1]);
        }
    }

    (positions, normals, uvs, indices)
}

fn build_area_quad(pos: [f32; 3], dir: [f32; 3], width: f32, height: f32) -> (Vec<f32>, Vec<f32>, Vec<f32>, Vec<u32>) {
    let (right, up) = ortho_basis(dir);
    let hw = width * 0.5;
    let hh = height * 0.5;
    let offset = [pos[0] + dir[0] * 0.002, pos[1] + dir[1] * 0.002, pos[2] + dir[2] * 0.002];
    let corners = [(-hw, -hh, 0.0, 0.0), (hw, -hh, 1.0, 0.0), (hw, hh, 1.0, 1.0), (-hw, hh, 0.0, 1.0)];

    let mut positions = Vec::with_capacity(12);
    let mut normals = Vec::with_capacity(12);
    let mut uvs = Vec::with_capacity(8);
    for (x, y, u, v) in corners {
        positions.extend_from_slice(&[
            offset[0] + right[0] * x + up[0] * y,
            offset[1] + right[1] * x + up[1] * y,
            offset[2] + right[2] * x + up[2] * y,
        ]);
        normals.extend_from_slice(&dir);
        uvs.extend_from_slice(&[u, v]);
    }
    let indices = vec![0, 1, 2, 0, 2, 3];
    (positions, normals, uvs, indices)
}

fn normalize_pair(a: [f32; 3], b: [f32; 3], wa: f32, wb: f32) -> [f32; 3] {
    let v = [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb];
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1.0e-6);
    [v[0] / len, v[1] / len, v[2] / len]
}

fn compute_aabb(positions: &[f32]) -> [f32; 6] {
    let mut min = [f32::INFINITY; 3];
    let mut max = [f32::NEG_INFINITY; 3];
    for p in positions.chunks_exact(3) {
        for c in 0..3 {
            min[c] = min[c].min(p[c]);
            max[c] = max[c].max(p[c]);
        }
    }
    [min[0], min[1], min[2], max[0], max[1], max[2]]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn light_base(id: &str, kind: LightKind) -> SceneLight {
        SceneLight {
            id: id.to_owned(),
            kind,
            position: Vec3::new(1.0, 2.0, 2.7),
            direction: Some(Vec3::new(0.0, 0.0, -1.0)),
            color: "#ffd9a0".to_owned(),
            intensity: 900.0,
            unit: "cd".to_owned(),
            range: Some(6.0),
            inner_cone_deg: Some(25.0),
            outer_cone_deg: Some(50.0),
            width: Some(0.6),
            height: Some(0.6),
            cast_shadow: true,
            ies_profile: None,
            ies_data: None,
            ies: None,
            visible_lamp: Some(true),
            lamp_radius: Some(0.06),
            diffuser_color: Some("#fff6e8".to_owned()),
        }
    }

    #[test]
    fn nao_gera_malha_quando_visible_lamp_desligado_ou_apagado() {
        let mut off = light_base("off", LightKind::Spot);
        off.visible_lamp = None;
        let mut false_lamp = light_base("false", LightKind::Point);
        false_lamp.visible_lamp = Some(false);
        let mut zero_int = light_base("zero", LightKind::Spot);
        zero_int.intensity = 0.0;

        let (entities, materials) = build_visible_lamps(&[off, false_lamp, zero_int]);
        assert!(entities.is_empty());
        assert!(materials.is_empty());
    }

    #[test]
    fn gera_geometria_e_material_emissivo_para_spot_point_e_area() {
        let spot = light_base("s1", LightKind::Spot);
        let point = light_base("p1", LightKind::Point);
        let area = light_base("a1", LightKind::Area);

        let (entities, materials) = build_visible_lamps(&[spot, point, area]);
        assert_eq!(entities.len(), 2);
        assert_eq!(materials.len(), 2);

        for (entity, mat) in entities.iter().zip(materials.iter()) {
            assert!(is_lamp_entity(&entity.id));
            assert!(!crate::ground::casts_shadow(&entity.id));
            let mesh = entity.mesh.as_ref().expect("malha gerada");
            assert!(!mesh.positions.is_empty());
            assert_eq!(mesh.positions.len(), mesh.normals.len());
            assert!(!mesh.indices.is_empty());
            assert_eq!(mat.alpha_mode, AlphaMode::Opaque);
            let em = mat.emissive.as_ref().expect("material emissivo");
            assert_eq!(em.color, "#fff6e8");
            assert!(em.intensity >= LAMP_MIN_EMISSIVE);
        }
    }

    #[test]
    fn hash_da_malha_eh_deterministico() {
        let l = light_base("s1", LightKind::Spot);
        let (e1, _) = build_visible_lamps(std::slice::from_ref(&l));
        let (e2, _) = build_visible_lamps(std::slice::from_ref(&l));
        assert_eq!(e1[0].mesh.as_ref().expect("m1").hash, e2[0].mesh.as_ref().expect("m2").hash);
    }
}
