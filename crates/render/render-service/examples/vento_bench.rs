//! Validação visual e benchmark do vento na vegetação (rodada 5, parte B7).
//!
//! Gera cenas procedurais em memória (zero ativos externos):
//! - `parque`: 200 instâncias compartilhando 4 malhas únicas (árvore grande, palmeira, arbusto, cerca viva)
//!   sobre gramado 3D de 80×80 m e bloco arquitetônico estático ao fundo;
//! - `especies`: as 4 espécies lado a lado sobre gramado 3D para inspeção comparativa de rigidez.
//!
//! Modos:
//! - `--mode videos --out <dir>`: gera sequências PNG dos 7 cenários (fraco 8 km/h, médio 25 km/h,
//!   forte 50 km/h, espécies, loop 4 s com quadro extra `t = 4.0` para prova pixel a pixel,
//!   vento de frente e vento lateral).
//! - `--mode bench-parque [--frames 300] [--fps 30] [--width 960] [--height 540]`: mede 10 s @ 30 fps
//!   na cena de 200 árvores + gramado com vento desligado vs ligado (25 km/h, rajada 0,3).

use std::collections::BTreeMap;
use std::env;
use std::f32::consts::TAU;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use render_core::hash::blake3_tagged;
use render_core::scene::{AlphaMode, MaterialOverride, MeshGroup, SceneEntity, SceneHash, SceneMaterial, SceneMesh, SceneSnapshot, Topology, UvSource};
use render_core::settings::RenderSettings;
use render_core::{Camera, Mat4, Projection, Vec3};
use render_service::job::video::{interpolate_video_frame, GpuVideoRenderer, VideoFrameRenderer, VideoFrameRequest};
use render_service::job::{CancelToken, LiveOutput};
use serde_json::{json, Value};

#[derive(Default)]
struct MeshBuilder {
    positions: Vec<f32>,
    normals: Vec<f32>,
    uvs: Vec<f32>,
    wind_weights: Vec<f32>,
    indices: Vec<u32>,
    groups: Vec<MeshGroup>,
}

impl MeshBuilder {
    fn push_vertex(&mut self, p: [f32; 3], n: [f32; 3], uv: [f32; 2], ww: [f32; 4]) -> u32 {
        let idx = (self.positions.len() / 3) as u32;
        self.positions.extend_from_slice(&p);
        self.normals.extend_from_slice(&n);
        self.uvs.extend_from_slice(&uv);
        self.wind_weights.extend_from_slice(&ww);
        idx
    }

    fn push_tri(&mut self, a: u32, b: u32, c: u32) {
        self.indices.extend_from_slice(&[a, b, c]);
    }

    fn push_quad(&mut self, [p0, p1, p2, p3]: [[f32; 3]; 4], [ww0, ww1, ww2, ww3]: [[f32; 4]; 4]) {
        let ux = p1[0] - p0[0];
        let uy = p1[1] - p0[1];
        let uz = p1[2] - p0[2];
        let vx = p2[0] - p0[0];
        let vy = p2[1] - p0[1];
        let vz = p2[2] - p0[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        let l = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
        let n = [nx / l, ny / l, nz / l];
        let a = self.push_vertex(p0, n, [0.0, 0.0], ww0);
        let b = self.push_vertex(p1, n, [1.0, 0.0], ww1);
        let c = self.push_vertex(p2, n, [1.0, 1.0], ww2);
        let d = self.push_vertex(p3, n, [0.0, 1.0], ww3);
        self.push_tri(a, b, c);
        self.push_tri(a, c, d);
    }

    fn begin_group(&mut self) -> u32 {
        self.indices.len() as u32
    }

    fn end_group(&mut self, start: u32, material_id: &str) {
        let count = self.indices.len() as u32 - start;
        if count > 0 {
            self.groups.push(MeshGroup {
                start,
                count,
                material_id: Some(material_id.to_owned()),
            });
        }
    }

    fn add_cylinder(&mut self, [r0, r1]: [f32; 2], [z0, z1]: [f32; 2], segs: usize, curve_x: f32, h_total: f32, w_trunk_top: f32) {
        let rings = 6_usize;
        for r in 0..rings {
            let t0 = r as f32 / rings as f32;
            let t1 = (r + 1) as f32 / rings as f32;
            let za = z0 + (z1 - z0) * t0;
            let zb = z0 + (z1 - z0) * t1;
            let ra = r0 + (r1 - r0) * t0;
            let rb = r0 + (r1 - r0) * t1;
            let cxa = curve_x * t0 * t0;
            let cxb = curve_x * t1 * t1;
            let ha = (za / h_total).clamp(0.0, 1.0);
            let hb = (zb / h_total).clamp(0.0, 1.0);
            let wwa = [ha * w_trunk_top, 0.0, 0.0, ha];
            let wwb = [hb * w_trunk_top, 0.0, 0.0, hb];
            for s in 0..segs {
                let a0 = s as f32 / segs as f32 * TAU;
                let a1 = (s + 1) as f32 / segs as f32 * TAU;
                let (s0, c0) = a0.sin_cos();
                let (s1, c1) = a1.sin_cos();
                self.push_quad(
                    [
                        [cxa + c0 * ra, s0 * ra, za],
                        [cxa + c1 * ra, s1 * ra, za],
                        [cxb + c1 * rb, s1 * rb, zb],
                        [cxb + c0 * rb, s0 * rb, zb],
                    ],
                    [wwa, wwa, wwb, wwb],
                );
            }
        }
    }

    fn add_leaf_cluster(&mut self, center: [f32; 3], radius: f32, h_total: f32, seed: u32, trunk_w: f32) {
        let cards = 9_u32;
        for k in 0..cards {
            let f = (k as f32 + (seed as f32 * 0.37)) * 2.399_963;
            let tilt = 0.25 + 0.65 * (((k * 73 + seed * 19) % 100) as f32 / 100.0);
            let (sf, cf) = f.sin_cos();
            let dist = radius * (0.18 + 0.55 * (((k * 41 + seed * 11) % 100) as f32 / 100.0));
            let cx = center[0] + cf * dist;
            let cy = center[1] + sf * dist;
            let cz = center[2] + (tilt - 0.55) * radius * 0.9;
            let s = radius * (0.48 + 0.22 * (((k * 29 + seed) % 10) as f32 / 10.0));
            let tx = -sf * s;
            let ty = cf * s;
            let ux = cf * s * 0.6;
            let uy = sf * s * 0.6;
            let uz = s * (0.75 + 0.25 * tilt);
            let h_b = ((cz - uz * 0.4) / h_total).clamp(0.0, 1.0);
            let h_t = ((cz + uz * 0.6) / h_total).clamp(0.0, 1.0);
            let ww_b = [trunk_w * h_b, (0.45 * h_b).clamp(0.0, 1.0), 0.35, h_b];
            let ww_t = [trunk_w * h_t, (0.85 * h_t).clamp(0.0, 1.0), 1.0, h_t];
            self.push_quad(
                [
                    [cx - tx, cy - ty, cz - uz * 0.4],
                    [cx + tx, cy + ty, cz - uz * 0.4],
                    [cx + tx + ux * 0.45, cy + ty + uy * 0.45, cz + uz * 0.6],
                    [cx - tx + ux * 0.45, cy - ty + uy * 0.45, cz + uz * 0.6],
                ],
                [ww_b, ww_b, ww_t, ww_t],
            );
        }
    }

    fn finish(self, tag: &str) -> SceneMesh {
        let mut min_p = [f32::INFINITY; 3];
        let mut max_p = [f32::NEG_INFINITY; 3];
        for p in self.positions.chunks_exact(3) {
            for c in 0..3 {
                min_p[c] = min_p[c].min(p[c]);
                max_p[c] = max_p[c].max(p[c]);
            }
        }
        let hash = blake3_tagged(tag.as_bytes());
        SceneMesh {
            hash,
            shared: true,
            vertex_count: (self.positions.len() / 3) as u32,
            index_count: self.indices.len() as u32,
            topology: Topology::Triangles,
            positions: self.positions,
            normals: self.normals,
            uvs: self.uvs,
            wind_weights: self.wind_weights,
            indices: self.indices,
            aabb: Some([min_p[0], min_p[1], min_p[2], max_p[0], max_p[1], max_p[2]]),
            groups: self.groups,
            binary: None,
        }
    }
}

fn build_large_tree_mesh(tag: &str) -> SceneMesh {
    let mut b = MeshBuilder::default();
    let h = 8.4;
    let g0 = b.begin_group();
    b.add_cylinder([0.28, 0.14], [0.0, 3.6], 8, 0.08, h, 0.72);
    b.end_group(g0, "mat_bark");
    let g1 = b.begin_group();
    let centers = [
        ([0.0, 0.0, 5.8], 2.15, 1),
        ([1.45, 0.9, 5.0], 1.65, 2),
        ([-1.5, 0.7, 5.1], 1.75, 3),
        ([0.3, -1.45, 4.9], 1.7, 4),
        ([-0.6, -1.1, 6.2], 1.45, 5),
        ([0.9, 1.1, 6.6], 1.4, 6),
        ([0.0, 0.0, 7.3], 1.35, 7),
    ];
    for (c, r, s) in centers {
        b.add_leaf_cluster(c, r, h, s, 0.85);
    }
    b.end_group(g1, "mat_leaf_tree");
    b.finish(tag)
}

fn build_palm_mesh(tag: &str) -> SceneMesh {
    let mut b = MeshBuilder::default();
    let h = 9.2;
    let g0 = b.begin_group();
    b.add_cylinder([0.32, 0.19], [0.0, 7.2], 10, 0.25, h, 0.95);
    b.end_group(g0, "mat_bark_palm");
    let g1 = b.begin_group();
    let fronds = 12_usize;
    for i in 0..fronds {
        let ang = (i as f32 / fronds as f32) * TAU;
        let tier = if i % 2 == 0 { 0.0 } else { 0.35 };
        let (sa, ca) = ang.sin_cos();
        let px = -sa;
        let py = ca;
        let base_x = 0.25;
        let base_z = 7.1 + tier * 0.4;
        let len = if i % 2 == 0 { 3.6 } else { 2.9 };
        let segs = 5_usize;
        for s in 0..segs {
            let t0 = s as f32 / segs as f32;
            let t1 = (s + 1) as f32 / segs as f32;
            let w0 = 0.34 * (1.0 - t0 * 0.72) * (if s == 0 { 0.45 } else { 1.0 });
            let w1 = 0.34 * (1.0 - t1 * 0.72);
            let r0 = len * t0;
            let r1 = len * t1;
            let z0 = base_z + (1.05 + tier) * t0 - 2.35 * t0 * t0;
            let z1 = base_z + (1.05 + tier) * t1 - 2.35 * t1 * t1;
            let ww0 = [0.85, 0.25 + 0.75 * t0, 0.2 + 0.8 * t0, 0.8 + 0.2 * t0];
            let ww1 = [0.85, 0.25 + 0.75 * t1, 0.2 + 0.8 * t1, 0.8 + 0.2 * t1];
            b.push_quad(
                [
                    [base_x + ca * r0 - px * w0, sa * r0 - py * w0, z0],
                    [base_x + ca * r0 + px * w0, sa * r0 + py * w0, z0],
                    [base_x + ca * r1 + px * w1, sa * r1 + py * w1, z1],
                    [base_x + ca * r1 - px * w1, sa * r1 - py * w1, z1],
                ],
                [ww0, ww0, ww1, ww1],
            );
        }
    }
    b.end_group(g1, "mat_leaf_palm");
    b.finish(tag)
}

fn build_shrub_mesh(tag: &str) -> SceneMesh {
    let mut b = MeshBuilder::default();
    let h = 1.6;
    let g0 = b.begin_group();
    b.add_cylinder([0.08, 0.04], [0.0, 0.45], 6, 0.0, h, 0.35);
    b.end_group(g0, "mat_bark");
    let g1 = b.begin_group();
    for (c, r, s) in [
        ([0.0, 0.0, 0.75], 0.82, 11),
        ([0.45, 0.32, 0.65], 0.68, 12),
        ([-0.48, 0.28, 0.7], 0.7, 13),
        ([0.1, -0.46, 0.62], 0.68, 14),
    ] {
        b.add_leaf_cluster(c, r, h, s, 0.45);
    }
    b.end_group(g1, "mat_leaf_shrub");
    b.finish(tag)
}

fn build_hedge_mesh(tag: &str) -> SceneMesh {
    let mut b = MeshBuilder::default();
    let h = 1.25;
    let g = b.begin_group();
    let (hx, hy, z0, z1) = (1.15_f32, 0.38_f32, 0.05_f32, h);
    let ww_b = [0.05, 0.12, 0.20, 0.1];
    let ww_t = [0.18, 0.38, 0.90, 0.95];
    b.push_quad([[-hx, -hy, z0], [hx, -hy, z0], [hx, -hy, z1], [-hx, -hy, z1]], [ww_b, ww_b, ww_t, ww_t]);
    b.push_quad([[hx, hy, z0], [-hx, hy, z0], [-hx, hy, z1], [hx, hy, z1]], [ww_b, ww_b, ww_t, ww_t]);
    b.push_quad([[hx, -hy, z0], [hx, hy, z0], [hx, hy, z1], [hx, -hy, z1]], [ww_b, ww_b, ww_t, ww_t]);
    b.push_quad([[-hx, hy, z0], [-hx, -hy, z0], [-hx, -hy, z1], [-hx, hy, z1]], [ww_b, ww_b, ww_t, ww_t]);
    b.push_quad([[-hx, -hy, z1], [hx, -hy, z1], [hx, hy, z1], [-hx, hy, z1]], [ww_t, ww_t, ww_t, ww_t]);
    // Pequenas folhas salientes nas bordas para quebrar a silhueta rígida.
    for x in [-0.75_f32, 0.0, 0.75] {
        b.add_leaf_cluster([x, 0.0, 0.95], 0.42, h, ((x + 2.0) * 10.0) as u32, 0.12);
    }
    b.end_group(g, "mat_leaf_hedge");
    b.finish(tag)
}

fn box_mesh(tag: &str, hx: f32, hy: f32, hz: f32, mat_id: &str) -> SceneMesh {
    let mut b = MeshBuilder::default();
    let g = b.begin_group();
    let z0 = [0.0; 4];
    b.push_quad([[-hx, -hy, 0.0], [hx, -hy, 0.0], [hx, -hy, hz], [-hx, -hy, hz]], [z0, z0, z0, z0]);
    b.push_quad([[hx, hy, 0.0], [-hx, hy, 0.0], [-hx, hy, hz], [hx, hy, hz]], [z0, z0, z0, z0]);
    b.push_quad([[hx, -hy, 0.0], [hx, hy, 0.0], [hx, hy, hz], [hx, -hy, hz]], [z0, z0, z0, z0]);
    b.push_quad([[-hx, hy, 0.0], [-hx, -hy, 0.0], [-hx, -hy, hz], [-hx, hy, hz]], [z0, z0, z0, z0]);
    b.push_quad([[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]], [z0, z0, z0, z0]);
    b.end_group(g, mat_id);
    b.finish(tag)
}

fn make_mat(id: &str, color: &str, gloss: f32, double_sided: bool, subsurface: f32) -> SceneMaterial {
    SceneMaterial {
        id: id.to_owned(),
        name: Some(id.to_owned()),
        color: color.to_owned(),
        gloss,
        opacity: 1.0,
        metalness: 0.0,
        alpha_mode: AlphaMode::Opaque,
        double_sided,
        normal_scale: 1.0,
        textures: vec![],
        texture_mapping: Default::default(),
        uv_source: UvSource::World,
        emissive: None,
        alpha_cutoff: None,
        clearcoat: 0.0,
        clearcoat_roughness: 0.04,
        subsurface,
        sheen: None,
        anisotropy: None,
        height_scale: None,
        ior: None,
        optics: None,
    }
}

fn instance_mat4(x: f32, y: f32, z: f32, yaw: f32, sxy: f32, sz: f32) -> Mat4 {
    let (s, c) = yaw.sin_cos();
    Mat4::from_cols_array([c * sxy, s * sxy, 0.0, 0.0, -s * sxy, c * sxy, 0.0, 0.0, 0.0, 0.0, sz, 0.0, x, y, z, 1.0])
}

fn wind_override(enabled: bool, speed_kmh: f64, dir_deg: f64, gust: f64, loop_sec: f64) -> MaterialOverride {
    let mut params = BTreeMap::new();
    params.insert("windEnabled".to_owned(), Value::Bool(enabled));
    params.insert("windSpeedKmh".to_owned(), json!(speed_kmh));
    params.insert("windDirDeg".to_owned(), json!(dir_deg));
    params.insert("windFollowSun".to_owned(), Value::Bool(false));
    params.insert("windGust".to_owned(), json!(gust));
    params.insert("windLoopSec".to_owned(), json!(loop_sec));
    params.insert("windPreviewLive".to_owned(), Value::Bool(false));
    params.insert("windMotionBlur".to_owned(), Value::Bool(true));
    MaterialOverride {
        params: Some(params),
        ..Default::default()
    }
}

fn base_materials_and_grass_overrides() -> (Vec<SceneMaterial>, BTreeMap<String, MaterialOverride>) {
    let materials = vec![
        make_mat("mat_grass", "#47752e", 0.20, false, 0.2),
        make_mat("mat_wall", "#d9d2c7", 0.25, false, 0.0),
        make_mat("mat_bark", "#5d4a36", 0.14, false, 0.0),
        make_mat("mat_bark_palm", "#91897d", 0.20, false, 0.0),
        make_mat("mat_leaf_tree", "#386f28", 0.30, true, 0.55),
        make_mat("mat_leaf_palm", "#457e2b", 0.36, true, 0.55),
        make_mat("mat_leaf_shrub", "#2f6422", 0.28, true, 0.48),
        make_mat("mat_leaf_hedge", "#2a561e", 0.24, true, 0.35),
    ];
    let mut grass_params = BTreeMap::new();
    grass_params.insert("grassEnabled".to_owned(), Value::Bool(true));
    grass_params.insert("grassHeightM".to_owned(), json!(0.12));
    grass_params.insert("grassDensity".to_owned(), json!(1.0));
    grass_params.insert("grassVariation".to_owned(), json!(0.35));
    grass_params.insert("grassCurvature".to_owned(), json!(0.45));
    grass_params.insert("grassDryRatio".to_owned(), json!(0.08));
    let mut overrides = BTreeMap::new();
    overrides.insert(
        "mat_grass".to_owned(),
        MaterialOverride {
            params: Some(grass_params),
            ..Default::default()
        },
    );
    (materials, overrides)
}

fn build_lawn_entity() -> SceneEntity {
    let mut b = MeshBuilder::default();
    let g = b.begin_group();
    let z0 = [0.0; 4];
    b.push_quad(
        [[-40.0, -40.0, 0.0], [40.0, -40.0, 0.0], [40.0, 40.0, 0.0], [-40.0, 40.0, 0.0]],
        [z0, z0, z0, z0],
    );
    b.end_group(g, "mat_grass");
    let mut e = SceneEntity::new("ground_lawn", "floor");
    e.material_ids = vec!["mat_grass".to_owned()];
    e.mesh = Some(b.finish("lawn_80x80"));
    e
}

fn build_park_scene(wind: MaterialOverride, hash_tag: &str) -> SceneSnapshot {
    let (materials, mut overrides) = base_materials_and_grass_overrides();
    overrides.insert("__hestia_wind".to_owned(), wind);

    let m_tree = build_large_tree_mesh("asset_large_tree_v1");
    let m_palm = build_palm_mesh("asset_palm_v1");
    let m_shrub = build_shrub_mesh("asset_shrub_v1");
    let m_hedge = build_hedge_mesh("asset_hedge_v1");

    let mut entities = vec![build_lawn_entity()];

    // Bloco arquitetônico estático ao fundo para checar estabilidade temporal da arquitetura.
    let mut wall = SceneEntity::new("ref_wall", "wall");
    wall.material_ids = vec!["mat_wall".to_owned()];
    wall.transform = instance_mat4(0.0, 22.0, 0.0, 0.0, 1.0, 1.0);
    wall.mesh = Some(box_mesh("ref_wall_mesh", 9.0, 1.2, 5.5, "mat_wall"));
    entities.push(wall);

    // Ativos compartilhados (`vegetation_asset`).
    for (id, mesh, mats) in [
        ("asset_tree", &m_tree, vec!["mat_bark", "mat_leaf_tree"]),
        ("asset_palm", &m_palm, vec!["mat_bark_palm", "mat_leaf_palm"]),
        ("asset_shrub", &m_shrub, vec!["mat_bark", "mat_leaf_shrub"]),
        ("asset_hedge", &m_hedge, vec!["mat_leaf_hedge"]),
    ] {
        let mut a = SceneEntity::new(id, "vegetation_asset");
        a.visible = false;
        a.material_ids = mats.into_iter().map(str::to_owned).collect();
        a.mesh = Some(mesh.clone());
        entities.push(a);
    }

    // 200 instâncias determinísticas cobrindo 8..65 m (exercita todos os níveis de LOD de vento).
    let mut seed = 0x51a7_3c9d_u32;
    let mut next_f = || -> f32 {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        ((seed >> 8) as f32) / 16_777_216.0
    };
    let mut placed = 0_usize;
    let mut attempt = 0_usize;
    while placed < 200 && attempt < 2000 {
        attempt += 1;
        let x = (next_f() - 0.5) * 68.0;
        let y = -12.0 + next_f() * 58.0;
        // Mantém corredor livre para a câmera em (0, -14, 2.2) olhando (0, 8, 2.8) e fora da parede.
        if x.abs() < 3.6 && y < 4.0 {
            continue;
        }
        if x.abs() < 10.2 && (y - 22.0).abs() < 2.8 {
            continue;
        }
        let roll = next_f();
        let (mesh_hash, mats, name_base, s_xy, s_z) = if roll < 0.34 {
            (
                &m_tree.hash,
                vec!["mat_bark", "mat_leaf_tree"],
                "veg|t=f4fff0|a=0.85|k=tree",
                0.85 + 0.35 * next_f(),
                0.85 + 0.30 * next_f(),
            )
        } else if roll < 0.58 {
            (
                &m_palm.hash,
                vec!["mat_bark_palm", "mat_leaf_palm"],
                "veg|t=f7ffef|a=1.15|p=1|k=palm",
                0.90 + 0.25 * next_f(),
                0.85 + 0.35 * next_f(),
            )
        } else if roll < 0.82 {
            (
                &m_shrub.hash,
                vec!["mat_bark", "mat_leaf_shrub"],
                "veg|t=eefbe8|a=0.75|k=shrub",
                0.80 + 0.45 * next_f(),
                0.80 + 0.35 * next_f(),
            )
        } else {
            (
                &m_hedge.hash,
                vec!["mat_leaf_hedge"],
                "veg|t=ecf7e6|a=0.30|k=hedge",
                0.90 + 0.25 * next_f(),
                0.95 + 0.15 * next_f(),
            )
        };
        let yaw = next_f() * TAU;
        let phase = next_f();
        let mut e = SceneEntity::new(format!("veg_{placed:03}"), "vegetation");
        e.name = Some(format!("{name_base}|w={phase:.3}"));
        e.material_ids = mats.into_iter().map(str::to_owned).collect();
        e.transform = instance_mat4(x, y, 0.0, yaw, s_xy, s_z);
        e.mesh = Some(SceneMesh::shared(mesh_hash.clone()));
        entities.push(e);
        placed += 1;
    }

    SceneSnapshot {
        contract: "render-scene/1.3".to_owned(),
        project_id: "parque-vento".to_owned(),
        project_name: "Parque Vento".to_owned(),
        revision: 1,
        units: Default::default(),
        axes: Default::default(),
        scene_hash: SceneHash::sha256(format!("{:064x}", blake3_hash_u64(hash_tag))),
        entities,
        materials,
        textures: vec![],
        lights: vec![],
        camera: Camera {
            projection: Projection::Perspective,
            position: Vec3::new(0.0, -14.0, 2.4),
            target: Vec3::new(0.0, 10.0, 3.2),
            up: Vec3::new(0.0, 0.0, 1.0),
            fov_y: 0.92,
            ortho_height: 10.0,
            near: 0.1,
            far: 250.0,
        },
        terrain: Default::default(),
        visibility: Default::default(),
        overrides,
    }
}

fn build_species_scene(wind: MaterialOverride, hash_tag: &str) -> SceneSnapshot {
    let (materials, mut overrides) = base_materials_and_grass_overrides();
    overrides.insert("__hestia_wind".to_owned(), wind);

    let m_tree = build_large_tree_mesh("sp_tree_v1");
    let m_palm = build_palm_mesh("sp_palm_v1");
    let m_shrub = build_shrub_mesh("sp_shrub_v1");
    let m_hedge = build_hedge_mesh("sp_hedge_v1");

    let mut entities = vec![build_lawn_entity()];
    let mut wall = SceneEntity::new("ref_wall", "wall");
    wall.material_ids = vec!["mat_wall".to_owned()];
    wall.transform = instance_mat4(0.0, 10.0, 0.0, 0.0, 1.0, 1.0);
    wall.mesh = Some(box_mesh("sp_wall_mesh", 11.0, 0.8, 5.0, "mat_wall"));
    entities.push(wall);

    for (id, mesh, mats, x, y, name) in [
        (
            "sp_tree",
            m_tree,
            vec!["mat_bark", "mat_leaf_tree"],
            -5.2,
            2.0,
            "veg|t=f4fff0|w=0.10|a=0.85|k=tree",
        ),
        (
            "sp_palm",
            m_palm,
            vec!["mat_bark_palm", "mat_leaf_palm"],
            -0.8,
            2.4,
            "veg|t=f7ffef|w=0.22|a=1.15|p=1|k=palm",
        ),
        (
            "sp_shrub",
            m_shrub,
            vec!["mat_bark", "mat_leaf_shrub"],
            2.8,
            1.0,
            "veg|t=eefbe8|w=0.35|a=0.75|k=shrub",
        ),
        ("sp_hedge", m_hedge, vec!["mat_leaf_hedge"], 5.6, 1.0, "veg|t=ecf7e6|w=0.45|a=0.30|k=hedge"),
    ] {
        let mut e = SceneEntity::new(id, "vegetation");
        e.name = Some(name.to_owned());
        e.material_ids = mats.into_iter().map(str::to_owned).collect();
        e.transform = instance_mat4(x, y, 0.0, 0.15, 1.0, 1.0);
        e.mesh = Some(mesh);
        entities.push(e);
    }

    SceneSnapshot {
        contract: "render-scene/1.3".to_owned(),
        project_id: "especies-vento".to_owned(),
        project_name: "Espécies Vento".to_owned(),
        revision: 1,
        units: Default::default(),
        axes: Default::default(),
        scene_hash: SceneHash::sha256(format!("{:064x}", blake3_hash_u64(hash_tag))),
        entities,
        materials,
        textures: vec![],
        lights: vec![],
        camera: Camera {
            projection: Projection::Perspective,
            position: Vec3::new(0.0, -10.5, 2.8),
            target: Vec3::new(0.0, 2.0, 3.6),
            up: Vec3::new(0.0, 0.0, 1.0),
            fov_y: 0.90,
            ortho_height: 10.0,
            near: 0.1,
            far: 200.0,
        },
        terrain: Default::default(),
        visibility: Default::default(),
        overrides,
    }
}

fn blake3_hash_u64(s: &str) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    for b in s.bytes() {
        h = (h ^ u64::from(b)).wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

fn default_settings() -> RenderSettings {
    let mut s: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json válido");
    s.atmosphere.time_of_day = 10.5;
    s.atmosphere.grade.night_look = Some(false);
    s.quality.ai_denoise = Some(false);
    s
}

fn save_png(path: &Path, w: u32, h: u32, rgba: &[u8]) -> Result<(), Box<dyn std::error::Error>> {
    let png = render_post::encode_png_srgb_with_alpha(w, h, rgba, false)?;
    fs::write(path, png)?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn render_sequence_ext(
    renderer: &mut GpuVideoRenderer,
    scene: &SceneSnapshot,
    settings: &RenderSettings,
    width: u32,
    height: u32,
    frames: u32,
    fps: u32,
    samples: u32,
    fast_plan: bool,
    save_dir: Option<&Path>,
    save_loop_end_at: Option<f64>,
) -> Result<(f64, u32, f64, f64), Box<dyn std::error::Error>> {
    if let Some(dir) = save_dir {
        fs::create_dir_all(dir)?;
    }
    let live = LiveOutput::default();
    let cancel = CancelToken::new();
    let mut locked_ev = None;
    let index_offset = if let Some(t_end) = save_loop_end_at {
        // Pré-aquece 1 quadro descartado no final do ciclo anterior para travar exposição,
        // aquecer nuvens/DDGI/TLAS e inicializar `prev_view_proj` antes de gravar `t = 0.0`.
        let dt = 1.0 / f64::from(fps.max(1));
        let _ = renderer.render_video_frame(
            VideoFrameRequest {
                width,
                height,
                frame_index: 0,
                samples_per_frame: samples,
                fast_plan,
                time_s: (t_end - dt).max(0.0),
                fps,
                scene,
                camera: &scene.camera,
                settings,
            },
            &mut locked_ev,
            &live,
            &cancel,
        )?;
        1_u32
    } else {
        0_u32
    };
    let t0 = Instant::now();
    let mut frame0_ms = 0.0_f64;
    let mut steady_ms = 0.0_f64;
    for idx in 0..frames {
        let time_s = f64::from(idx) / f64::from(fps.max(1));
        let ft0 = Instant::now();
        let frame = renderer.render_video_frame(
            VideoFrameRequest {
                width,
                height,
                frame_index: idx + index_offset,
                samples_per_frame: samples,
                fast_plan,
                time_s,
                fps,
                scene,
                camera: &scene.camera,
                settings,
            },
            &mut locked_ev,
            &live,
            &cancel,
        )?;
        let f_ms = ft0.elapsed().as_secs_f64() * 1000.0;
        if idx == 0 {
            frame0_ms = f_ms;
        } else {
            steady_ms += f_ms;
        }
        if let Some(dir) = save_dir {
            save_png(&dir.join(format!("frame_{:05}.png", idx + 1)), frame.width, frame.height, &frame.pixels)?;
        }
    }
    let steady_avg = if frames > 1 { steady_ms / f64::from(frames - 1) } else { frame0_ms };
    if save_dir.is_none() && frames > 1 {
        eprintln!(
            "  [seq] frame0={frame0_ms:.1} ms | steady_med_avg={steady_avg:.2} ms/q ({} quadros)",
            frames - 1
        );
    }
    if let (Some(dir), Some(t_end)) = (save_dir, save_loop_end_at) {
        let end_frame = renderer.render_video_frame(
            VideoFrameRequest {
                width,
                height,
                frame_index: frames + index_offset,
                samples_per_frame: samples,
                fast_plan,
                time_s: t_end,
                fps,
                scene,
                camera: &scene.camera,
                settings,
            },
            &mut locked_ev,
            &live,
            &cancel,
        )?;
        save_png(&dir.join("frame_loop_end.png"), end_frame.width, end_frame.height, &end_frame.pixels)?;
    }
    Ok((t0.elapsed().as_secs_f64() * 1000.0, frames, frame0_ms, steady_avg))
}

#[allow(clippy::too_many_arguments)]
fn render_sequence(
    renderer: &mut GpuVideoRenderer,
    scene: &SceneSnapshot,
    settings: &RenderSettings,
    width: u32,
    height: u32,
    frames: u32,
    fps: u32,
    samples: u32,
    save_dir: Option<&Path>,
    save_loop_end_at: Option<f64>,
) -> Result<(f64, u32), Box<dyn std::error::Error>> {
    let (ms, done, _, _) = render_sequence_ext(renderer, scene, settings, width, height, frames, fps, samples, true, save_dir, save_loop_end_at)?;
    Ok((ms, done))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = env::args().collect();
    let mut mode = "bench-parque".to_owned();
    let mut out_dir = PathBuf::from("/tmp/hestia-vento");
    let mut width = 960_u32;
    let mut height = 540_u32;
    let mut fps = 30_u32;
    let mut frames = 300_u32;
    let mut samples = 2_u32;
    let mut only: Option<String> = None;
    let mut scene_path: Option<PathBuf> = None;
    let mut wind_speed = 25.0_f32;
    let mut wind_speed_explicit = false;
    let mut wind_dir_deg = 25.0_f32;
    let mut wind_gust = 0.35_f32;
    let mut wind_gust_explicit = false;
    let mut wind_loop = 0.0_f32;
    let mut hour_override: Option<f64> = None;
    let mut samples_explicit = false;
    let mut is_final = false;
    let mut no_oidn = false;
    let mut no_lights = false;
    let mut only_frame: Option<u32> = None;
    let mut extra_loop_frame = false;
    let mut no_save = false;
    let mut save_mid: Option<PathBuf> = None;
    let mut path_json: Option<PathBuf> = None;
    let mut probe_frames: Option<u32> = None;
    let mut max_frames: Option<u32> = None;
    let mut fixed_phys_ev: Option<f32> = None;
    let mut lod_scale: Option<f32> = None;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--mode" if i + 1 < args.len() => {
                mode = args[i + 1].clone();
                i += 2;
            }
            "--scene" if i + 1 < args.len() => {
                scene_path = Some(PathBuf::from(&args[i + 1]));
                i += 2;
            }
            "--speed" if i + 1 < args.len() => {
                wind_speed = args[i + 1].parse()?;
                wind_speed_explicit = true;
                i += 2;
            }
            "--dir" if i + 1 < args.len() => {
                wind_dir_deg = args[i + 1].parse()?;
                i += 2;
            }
            "--gust" if i + 1 < args.len() => {
                wind_gust = args[i + 1].parse()?;
                wind_gust_explicit = true;
                i += 2;
            }
            "--loop" if i + 1 < args.len() => {
                wind_loop = args[i + 1].parse()?;
                i += 2;
            }
            "--hour" if i + 1 < args.len() => {
                hour_override = Some(args[i + 1].parse()?);
                i += 2;
            }
            "--final" => {
                is_final = true;
                i += 1;
            }
            "--no-oidn" => {
                no_oidn = true;
                i += 1;
            }
            "--no-lights" => {
                no_lights = true;
                i += 1;
            }
            "--only-frame" if i + 1 < args.len() => {
                only_frame = Some(args[i + 1].parse()?);
                i += 2;
            }
            "--extra-loop-frame" => {
                extra_loop_frame = true;
                i += 1;
            }
            "--no-save" => {
                no_save = true;
                i += 1;
            }
            "--save-mid" if i + 1 < args.len() => {
                save_mid = Some(PathBuf::from(&args[i + 1]));
                i += 2;
            }
            "--path" if i + 1 < args.len() => {
                path_json = Some(PathBuf::from(&args[i + 1]));
                i += 2;
            }
            "--probe-frames" if i + 1 < args.len() => {
                probe_frames = Some(args[i + 1].parse()?);
                i += 2;
            }
            "--max-frames" if i + 1 < args.len() => {
                max_frames = Some(args[i + 1].parse()?);
                i += 2;
            }
            "--fixed-phys-ev" if i + 1 < args.len() => {
                fixed_phys_ev = Some(args[i + 1].parse()?);
                i += 2;
            }
            "--lod-scale" if i + 1 < args.len() => {
                lod_scale = Some(args[i + 1].parse()?);
                i += 2;
            }
            "--only" if i + 1 < args.len() => {
                only = Some(args[i + 1].clone());
                i += 2;
            }
            "--out" if i + 1 < args.len() => {
                out_dir = PathBuf::from(&args[i + 1]);
                i += 2;
            }
            "--width" if i + 1 < args.len() => {
                width = args[i + 1].parse()?;
                i += 2;
            }
            "--height" if i + 1 < args.len() => {
                height = args[i + 1].parse()?;
                i += 2;
            }
            "--fps" if i + 1 < args.len() => {
                fps = args[i + 1].parse()?;
                i += 2;
            }
            "--frames" if i + 1 < args.len() => {
                frames = args[i + 1].parse()?;
                i += 2;
            }
            "--samples" if i + 1 < args.len() => {
                samples = args[i + 1].parse()?;
                samples_explicit = true;
                i += 2;
            }
            _ => i += 1,
        }
    }

    fs::create_dir_all(&out_dir)?;
    let settings = default_settings();

    if mode == "videos" {
        let casos: Vec<(&str, SceneSnapshot, u32, Option<f64>)> = vec![
            (
                "fraco_8kmh",
                build_park_scene(wind_override(true, 8.0, 20.0, 0.25, 0.0), "fraco_8kmh"),
                90,
                None,
            ),
            (
                "medio_25kmh",
                build_park_scene(wind_override(true, 25.0, 20.0, 0.35, 0.0), "medio_25kmh"),
                90,
                None,
            ),
            (
                "forte_50kmh",
                build_park_scene(wind_override(true, 50.0, 20.0, 0.55, 0.0), "forte_50kmh"),
                90,
                None,
            ),
            ("especies", build_species_scene(wind_override(true, 28.0, 0.0, 0.35, 0.0), "especies"), 90, None),
            ("loop", build_park_scene(wind_override(true, 25.0, 20.0, 0.35, 4.0), "loop"), 120, Some(4.0)),
            (
                "vento_frente",
                build_park_scene(wind_override(true, 30.0, -90.0, 0.40, 0.0), "vento_frente"),
                90,
                None,
            ),
            (
                "vento_lateral",
                build_park_scene(wind_override(true, 30.0, 0.0, 0.40, 0.0), "vento_lateral"),
                90,
                None,
            ),
        ];
        for (nome, scene, n_frames, loop_end) in casos {
            if let Some(ref f) = only {
                if nome != f {
                    continue;
                }
            }
            let mut renderer = GpuVideoRenderer::new(None, None, None);
            let dir = out_dir.join(format!("frames_{nome}"));
            let (ms, done) = render_sequence(&mut renderer, &scene, &settings, width, height, n_frames, fps, samples, Some(&dir), loop_end)?;
            println!(
                "video {nome}: {done} quadros ({width}x{height}@{fps}fps) em {ms:.1} ms ({:.2} ms/quadro)",
                ms / f64::from(done)
            );
        }
    } else if mode == "bench-parque" {
        let scene_off = build_park_scene(wind_override(false, 0.0, 20.0, 0.0, 0.0), "bench_off");
        let scene_on = build_park_scene(wind_override(true, 25.0, 20.0, 0.30, 0.0), "bench_on");

        // Aquecimento curto antes da medição para evitar compilação fria.
        let mut warm = GpuVideoRenderer::new(None, None, None);
        let _ = render_sequence(&mut warm, &scene_off, &settings, width, height, 4, fps, samples, None, None)?;
        drop(warm);

        let mut r_off = GpuVideoRenderer::new(None, None, None);
        let (ms_off, done_off) = render_sequence(&mut r_off, &scene_off, &settings, width, height, frames, fps, samples, None, None)?;
        drop(r_off);

        let mut r_on = GpuVideoRenderer::new(None, None, None);
        let (ms_on, done_on) = render_sequence(&mut r_on, &scene_on, &settings, width, height, frames, fps, samples, None, None)?;
        drop(r_on);

        let delta_pct = (ms_on - ms_off) / ms_off.max(1e-6) * 100.0;
        let report = json!({
            "mode": "bench-parque",
            "trees": 200,
            "width": width,
            "height": height,
            "fps": fps,
            "frames": frames,
            "samples": samples,
            "wind_off_ms": ms_off,
            "wind_off_ms_per_frame": ms_off / f64::from(done_off),
            "wind_on_ms": ms_on,
            "wind_on_ms_per_frame": ms_on / f64::from(done_on),
            "delta_pct": delta_pct,
        });
        println!("{}", serde_json::to_string_pretty(&report)?);
        fs::write(out_dir.join("bench_parque_ultimo.json"), serde_json::to_string_pretty(&report)?)?;
    } else if mode == "cena" {
        let path = scene_path.ok_or("faltou --scene <json>")?;
        let raw = fs::read_to_string(&path)?;
        let val: Value = serde_json::from_str(&raw)?;
        let snap_val = val.get("snapshot").cloned().unwrap_or_else(|| val.clone());
        let mut scene: SceneSnapshot = serde_json::from_value(snap_val)?;
        if let Some(cam_val) = val.get("camera") {
            if let Ok(cam) = serde_json::from_value::<Camera>(cam_val.clone()) {
                scene.camera = cam;
            }
        }
        let enabled = wind_speed > 0.0;
        let mut ov = wind_override(
            enabled,
            f64::from(wind_speed),
            f64::from(wind_dir_deg),
            f64::from(wind_gust),
            f64::from(wind_loop),
        );
        if let Some(obj) = ov.params.as_mut() {
            obj.insert("windMotionBlur".to_owned(), json!(is_final && enabled));
        }
        scene.overrides.insert("__hestia_wind".to_owned(), ov);

        let mut scene_settings = default_settings();
        scene_settings.atmosphere.time_of_day = hour_override.unwrap_or(15.2);
        scene_settings.quality.ai_denoise = Some(is_final && !no_oidn);
        let eff_samples = if samples_explicit {
            samples
        } else if is_final {
            4
        } else {
            2
        };
        let loop_end = if extra_loop_frame && wind_loop > 0.0 {
            Some(f64::from(wind_loop))
        } else {
            None
        };
        let save_target = (!no_save).then_some(out_dir.as_path());
        let mut renderer = GpuVideoRenderer::new(None, None, None);
        let (ms_total, done, frame0_ms, steady_avg_ms) = render_sequence_ext(
            &mut renderer,
            &scene,
            &scene_settings,
            width,
            height,
            frames,
            fps,
            eff_samples,
            !is_final,
            save_target,
            loop_end,
        )?;
        let report = json!({
            "mode": "cena",
            "scene": path.display().to_string(),
            "width": width,
            "height": height,
            "fps": fps,
            "frames": done,
            "samples": eff_samples,
            "final": is_final,
            "oidn": is_final && !no_oidn,
            "wind_enabled": enabled,
            "wind_speed_kmh": wind_speed,
            "wind_gust": wind_gust,
            "wind_loop_sec": wind_loop,
            "ms_total": ms_total,
            "ms_per_frame": ms_total / f64::from(done.max(1)),
            "frame0_ms": frame0_ms,
            "steady_avg_ms": steady_avg_ms,
        });
        println!("{}", serde_json::to_string_pretty(&report)?);
        fs::write(out_dir.join("cena_ultimo.json"), serde_json::to_string_pretty(&report)?)?;
    } else if mode == "estresse-previa" {
        let path = scene_path.ok_or("faltou --scene <json>")?;
        let raw = fs::read_to_string(&path)?;
        let val: Value = serde_json::from_str(&raw)?;
        let snap_val = val.get("snapshot").cloned().unwrap_or_else(|| val.clone());
        let mut scene: SceneSnapshot = serde_json::from_value(snap_val)?;
        let enabled = wind_speed > 0.0;
        let mut ov = wind_override(
            enabled,
            f64::from(wind_speed),
            f64::from(wind_dir_deg),
            f64::from(wind_gust),
            f64::from(wind_loop),
        );
        if let Some(obj) = ov.params.as_mut() {
            obj.insert("windPreviewLive".to_owned(), json!(enabled));
            obj.insert("windMotionBlur".to_owned(), json!(false));
        }
        scene.overrides.insert("__hestia_wind".to_owned(), ov);

        let mut scene_settings = default_settings();
        scene_settings.atmosphere.time_of_day = hour_override.unwrap_or(15.2);
        let mut graph = render_service::frame_graph::FrameGraph::new(width, height)?;
        let base_cam = scene.camera;
        let target = base_cam.target;
        let dx0 = base_cam.position.x - target.x;
        let dy0 = base_cam.position.y - target.y;
        let radius = (dx0 * dx0 + dy0 * dy0).sqrt().max(12.0);
        let base_ang = dy0.atan2(dx0);
        let z0 = base_cam.position.z;

        let n_frames = frames.max(2);
        let mid_idx = n_frames / 2;
        let mut frame_ms: Vec<f64> = Vec::with_capacity(n_frames as usize);
        let mut mid_saved = false;
        for f in 0..n_frames {
            let ang = base_ang + (f as f32 / n_frames as f32) * TAU * 0.5;
            let mut cam = base_cam;
            cam.position = Vec3::new(target.x + radius * ang.cos(), target.y + radius * ang.sin(), z0);
            let t0 = Instant::now();
            let frame = graph.run_frame(&scene, &cam, &scene_settings)?;
            let dt_ms = t0.elapsed().as_secs_f64() * 1000.0;
            frame_ms.push(dt_ms);
            if f == mid_idx && !mid_saved {
                if let Some(ref p) = save_mid {
                    if let Some(parent) = p.parent() {
                        fs::create_dir_all(parent)?;
                    }
                    let png = render_post::encode_png_srgb_with_alpha(frame.width, frame.height, &frame.pixels, false)?;
                    fs::write(p, png)?;
                    mid_saved = true;
                }
            }
        }
        let (veg_bytes, tex_bytes) = graph.vegetation_gpu_bytes();
        let frame0_ms = frame_ms[0];
        let mut steady = frame_ms[1..].to_vec();
        steady.sort_by(|a, b| a.total_cmp(b));
        let median_ms = steady[steady.len() / 2];
        let p95_idx = ((steady.len() as f64 * 0.95).ceil() as usize).saturating_sub(1).min(steady.len() - 1);
        let p95_ms = steady[p95_idx];
        let worst_ms = *steady.last().unwrap_or(&frame0_ms);
        let mib = 1024.0 * 1024.0;
        let report = json!({
            "mode": "estresse-previa",
            "scene": path.display().to_string(),
            "width": width,
            "height": height,
            "frames": n_frames,
            "wind_enabled": enabled,
            "wind_speed_kmh": wind_speed,
            "frame0_ms": frame0_ms,
            "median_ms": median_ms,
            "p95_ms": p95_ms,
            "worst_ms": worst_ms,
            "veg_gpu_mib": (veg_bytes as f64) / mib,
            "tex_gpu_mib": (tex_bytes as f64) / mib,
            "total_tracked_mib": ((veg_bytes + tex_bytes) as f64) / mib,
        });
        println!("{}", serde_json::to_string_pretty(&report)?);
        let out_name = format!("estresse_{}.json", path.file_stem().and_then(|s| s.to_str()).unwrap_or("ultimo"));
        fs::write(
            out_dir.join(format!("{out_name}_{}", if enabled { "on" } else { "off" })),
            serde_json::to_string_pretty(&report)?,
        )?;
    } else if mode == "video-keyframes" {
        let s_path = scene_path.ok_or("faltou --scene <json>")?;
        let p_path = path_json.ok_or("faltou --path <json>")?;
        let raw_s = fs::read_to_string(&s_path)?;
        let val_s: Value = serde_json::from_str(&raw_s)?;
        let snap_val = val_s.get("snapshot").cloned().unwrap_or_else(|| val_s.clone());
        let mut scene: SceneSnapshot = serde_json::from_value(snap_val)?;
        if no_lights {
            scene.lights.clear();
        }
        if wind_speed_explicit || wind_gust_explicit {
            let entry = scene.overrides.entry("__hestia_wind".to_owned()).or_default();
            let map = entry.params.get_or_insert_with(Default::default);
            map.insert("windEnabled".to_owned(), Value::Bool(wind_speed > 0.0));
            if wind_speed_explicit {
                map.insert("windSpeedKmh".to_owned(), json!(wind_speed));
            }
            if wind_gust_explicit {
                map.insert("windGust".to_owned(), json!(wind_gust));
            }
        }
        let raw_p = fs::read_to_string(&p_path)?;
        let vpath: render_protocol::render::VideoPath = serde_json::from_str(&raw_p)?;

        let eff_fps = vpath.fps.max(1);
        let total_full = ((vpath.duration_seconds * f64::from(eff_fps)).round() as u32).max(1);
        let n_out = probe_frames.unwrap_or_else(|| max_frames.map_or(total_full, |m| m.min(total_full))).max(1);
        let req_fps = if let Some(pn) = probe_frames {
            ((f64::from(pn) / vpath.duration_seconds.max(0.1)).round() as u32).max(1)
        } else {
            eff_fps
        };
        let eff_samples = if samples_explicit { samples } else { vpath.samples_per_frame.unwrap_or(2) };
        let mut base_settings = default_settings();
        base_settings.atmosphere.wind.strength = 0.08;
        base_settings.shadows.cloud_shadow = false;
        base_settings.quality.ai_denoise = Some(!no_oidn);
        if let Some(first_date) = vpath.keyframes.iter().find_map(|k| k.date.clone()) {
            base_settings.atmosphere.date = first_date;
        }
        if let Some(first_hour) = vpath.keyframes.iter().find_map(|k| k.hour) {
            base_settings.atmosphere.time_of_day = first_hour;
        }

        let frames_dir = out_dir.join("frames");
        if !no_save {
            fs::create_dir_all(&frames_dir)?;
        }
        let mut renderer = GpuVideoRenderer::new(None, None, None);
        renderer.set_veg_lod_dist_scale_override(lod_scale);
        renderer.set_lock_fixed_exposure(fixed_phys_ev.is_some());
        let mut locked_ev: Option<f32> = None;
        let cancel = CancelToken::new();
        let live = LiveOutput::default();
        let mut prev_pixels: Option<Vec<u8>> = None;
        let mut prev_lum: Option<f64> = None;
        let mut metrics: Vec<Value> = Vec::with_capacity(n_out as usize);

        for i in 0..n_out {
            if let Some(target_q) = only_frame {
                if i + 1 != target_q {
                    continue;
                }
            }
            let time_s = if let Some(pn) = probe_frames {
                if pn <= 1 {
                    0.0
                } else {
                    (f64::from(i) / f64::from(pn - 1)) * vpath.duration_seconds
                }
            } else {
                f64::from(i) / f64::from(eff_fps)
            };
            let st = interpolate_video_frame(&vpath, &scene.camera, time_s);
            let mut frame_settings = base_settings.clone();
            if let Some(d) = st.date.as_deref() {
                frame_settings.atmosphere.date = d.to_owned();
            }
            if let Some(h) = st.hour {
                frame_settings.atmosphere.time_of_day = h;
            }
            let cur_pre_exp = render_service::frame_graph::FrameGraph::pre_exp_stops_for_settings(&scene, &frame_settings);
            if let Some(phys_ev) = fixed_phys_ev {
                locked_ev = Some(phys_ev + cur_pre_exp);
            }
            let req = VideoFrameRequest {
                width,
                height,
                frame_index: i,
                samples_per_frame: eff_samples,
                fast_plan: false,
                time_s,
                fps: req_fps,
                scene: &scene,
                camera: &st.camera,
                settings: &frame_settings,
            };
            let t0 = Instant::now();
            let frame = renderer.render_video_frame(req, &mut locked_ev, &live, &cancel)?;
            let dt_ms = t0.elapsed().as_secs_f64() * 1000.0;

            let n_px = (frame.width as usize) * (frame.height as usize);
            let mut lum_sum = 0.0_f64;
            for p in frame.pixels.chunks_exact(4) {
                lum_sum += 0.2126 * f64::from(p[0]) + 0.7152 * f64::from(p[1]) + 0.0722 * f64::from(p[2]);
            }
            let mean_lum = lum_sum / (n_px.max(1) as f64);
            let delta_lum = prev_lum.map_or(0.0, |pl| mean_lum - pl);
            let frame_diff_mae = prev_pixels.as_ref().map_or(0.0, |prev| {
                let mut diff = 0.0_f64;
                let mut cnt = 0_u64;
                for (a, b) in frame.pixels.chunks_exact(4).zip(prev.chunks_exact(4)) {
                    diff += (f64::from(a[0]) - f64::from(b[0])).abs() + (f64::from(a[1]) - f64::from(b[1])).abs() + (f64::from(a[2]) - f64::from(b[2])).abs();
                    cnt += 3;
                }
                diff / (cnt.max(1) as f64)
            });
            prev_lum = Some(mean_lum);
            prev_pixels = Some(frame.pixels.clone());

            if !no_save {
                let png = render_post::encode_png_srgb_with_alpha(frame.width, frame.height, &frame.pixels, false)?;
                fs::write(frames_dir.join(format!("frame_{:05}.png", i + 1)), png)?;
            }
            let ev_val = locked_ev.unwrap_or(0.0);
            let phys_ev_val = ev_val - cur_pre_exp;
            println!(
                "q {:04}/{:04} t={:5.2}s {} {:05.2}h ev={:+5.2} phys={:+5.2} pre={:+5.2} lum={:6.2} dlum={:+6.2} mae={:5.2} ms={:6.1}",
                i + 1,
                n_out,
                time_s,
                frame_settings.atmosphere.date,
                frame_settings.atmosphere.time_of_day,
                ev_val,
                phys_ev_val,
                cur_pre_exp,
                mean_lum,
                delta_lum,
                frame_diff_mae,
                dt_ms
            );
            metrics.push(json!({
                "frame_idx": i + 1,
                "time_s": time_s,
                "date": frame_settings.atmosphere.date,
                "hour": frame_settings.atmosphere.time_of_day,
                "ev": ev_val,
                "phys_ev": phys_ev_val,
                "pre_exp_stops": cur_pre_exp,
                "mean_lum": mean_lum,
                "delta_lum": delta_lum,
                "frame_diff_mae": frame_diff_mae,
                "ms": dt_ms,
            }));
        }
        let summary = json!({
            "mode": "video-keyframes",
            "scene": s_path.display().to_string(),
            "path": p_path.display().to_string(),
            "width": width,
            "height": height,
            "fps": eff_fps,
            "samples": eff_samples,
            "oidn": !no_oidn,
            "frames": n_out,
            "probe": probe_frames.is_some(),
            "metrics": metrics,
        });
        fs::write(out_dir.join("metrics.json"), serde_json::to_string_pretty(&summary)?)?;
    } else {
        return Err(format!("modo desconhecido: {mode}").into());
    }
    Ok(())
}
