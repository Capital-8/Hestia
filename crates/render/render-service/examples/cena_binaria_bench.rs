//! Benchmark do envio binário e incremental de cena (`G-cena-binaria`).
//!
//! Compara:
//! 1. Snapshot inline JSON vs blob empacotado `HSR1` + deduplicação `mesh.shared` (`SceneChannel` + `SceneState`).
//! 2. Edição de 1 entidade: snapshot completo JSON vs `scene.delta` incremental + cache residente.
//! 3. Reconstrução de triângulos opacos em mundo: `scene_opaque_triangles` completo vs `WorldTriCache` incremental.
//! 4. Construção de BVH: síncrono (`Bvh::build`) vs não bloqueante (`AsyncBvhBuilder::submit` no fio principal).
//! 5. (Opcional `--gpu`): upload inicial vs incremental (`MeshUploader` cache hits) + primeiro quadro `FrameGraph`.
//!
//! Uso:
//! `cargo run --release -p render-service --example cena_binaria_bench -- [--scene <pasta_cena>] [--synthetic N] [--gpu]`

use std::collections::{BTreeMap, HashSet};
use std::path::Path;
use std::time::Instant;

use render_core::hash::mesh_hash;
use render_core::scene::{
    DeltaOp, MaterialOverride, MeshGroup, MeshParts, SceneAxes, SceneEntity, SceneHash, SceneMaterial, SceneMesh, SceneSnapshot, SceneUnits, Terrain,
    Visibility,
};
use render_core::settings::RenderSettings;
use render_core::{Bvh, Camera, Mat4};
use render_protocol::blob::{blake3_hex, BlobHeader, BlobKind, FLAG_LAST_CHUNK, HEADER_VERSION};
use render_protocol::Message;
use render_raster::rt::{scene_opaque_triangles, WorldTriCache};
use render_raster::MeshUploader;
use render_service::frame_graph::FrameGraph;
use render_service::rt_bvh_async::AsyncBvhBuilder;
use render_service::scene_channel::SceneChannel;
use render_service::state::{BlobSet, SceneState};

fn parse_args() -> (Option<String>, usize, bool) {
    let mut scene_dir = None;
    let mut synthetic = 400_usize;
    let mut gpu = false;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--scene" => scene_dir = args.next(),
            "--synthetic" => {
                if let Some(raw) = args.next() {
                    synthetic = raw.parse().unwrap_or(400);
                }
            }
            "--gpu" => gpu = true,
            other => {
                eprintln!("uso: cena_binaria_bench [--scene <pasta_cena>] [--synthetic N] [--gpu] (ignorado: {other})");
            }
        }
    }
    (scene_dir, synthetic, gpu)
}

fn load_scene_dir(dir: &Path) -> (SceneSnapshot, Option<RenderSettings>) {
    let cena_path = if dir.join("cena.json").exists() {
        dir.join("cena.json")
    } else {
        dir.join("scene.json")
    };
    let raw = std::fs::read_to_string(&cena_path).unwrap_or_else(|e| panic!("{}: {e}", cena_path.display()));
    let val: serde_json::Value = serde_json::from_str(&raw).expect("JSON válido");
    let snap_val = val.get("snapshot").cloned().unwrap_or(val);
    let mut snapshot: SceneSnapshot = serde_json::from_value(snap_val).expect("SceneSnapshot válido");
    if dir.join("camera.json").exists() {
        if let Ok(cam_raw) = std::fs::read_to_string(dir.join("camera.json")) {
            if let Ok(cam) = serde_json::from_str::<Camera>(&cam_raw) {
                snapshot.camera = cam;
            }
        }
    }
    let settings = if dir.join("settings.json").exists() {
        std::fs::read_to_string(dir.join("settings.json"))
            .ok()
            .and_then(|s| serde_json::from_str::<RenderSettings>(&s).ok())
    } else {
        None
    };
    (snapshot, settings)
}

fn make_box_mesh(seed: usize) -> SceneMesh {
    let d = (seed % 5) as f32 * 0.05;
    let positions = vec![
        0.0,
        0.0,
        0.0,
        1.0 + d,
        0.0,
        0.0,
        1.0 + d,
        1.0,
        0.0,
        0.0,
        1.0,
        0.0,
        0.0,
        0.0,
        2.5,
        1.0 + d,
        0.0,
        2.5,
        1.0 + d,
        1.0,
        2.5,
        0.0,
        1.0,
        2.5,
    ];
    let normals = [0.0, 0.0, 1.0].repeat(8);
    let uvs = [0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0].repeat(2);
    let indices = vec![
        0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 0, 3, 7, 0, 7, 4,
    ];
    let groups = vec![MeshGroup {
        start: 0,
        count: indices.len() as u32,
        material_id: Some("mat_bench".to_owned()),
    }];
    let hash = mesh_hash(&MeshParts {
        vertex_count: (positions.len() / 3) as u32,
        index_count: indices.len() as u32,
        positions: &positions,
        normals: &normals,
        uvs: &uvs,
        indices: &indices,
        groups: &groups,
    });
    SceneMesh {
        vertex_count: (positions.len() / 3) as u32,
        index_count: indices.len() as u32,
        positions,
        normals,
        uvs,
        indices,
        groups,
        hash,
        shared: false,
        binary: None,
        ..SceneMesh::default()
    }
}

fn synthetic_scene(n: usize) -> SceneSnapshot {
    let distinct = 24_usize.min(n.max(1));
    let pool: Vec<SceneMesh> = (0..distinct).map(make_box_mesh).collect();
    let entities = (0..n)
        .map(|i| {
            let mut m = Mat4::IDENTITY;
            m.0[12] = (i % 32) as f32 * 2.0;
            m.0[13] = (i / 32) as f32 * 2.0;
            SceneEntity {
                id: format!("e-{i}"),
                kind: "wall".to_owned(),
                name: None,
                level_id: None,
                material_ids: vec!["mat_bench".to_owned()],
                transform: m,
                mesh: Some(pool[i % distinct].clone()),
                visible: true,
                aabb: None,
            }
        })
        .collect();
    let mut mat = SceneMaterial::renderer_default();
    mat.id = "mat_bench".to_owned();
    SceneSnapshot {
        contract: "render-scene/1.2".to_owned(),
        project_id: "bench".to_owned(),
        project_name: "Bench".to_owned(),
        revision: 1,
        units: SceneUnits::default(),
        axes: SceneAxes::default(),
        scene_hash: SceneHash::sha256("0".repeat(64)),
        entities,
        materials: vec![mat],
        textures: Vec::new(),
        lights: Vec::new(),
        camera: Camera::default(),
        terrain: Terrain::default(),
        visibility: Visibility::default(),
        overrides: BTreeMap::<String, MaterialOverride>::new(),
    }
}

fn align16(buf: &mut Vec<u8>) {
    while !buf.len().is_multiple_of(16) {
        buf.push(0);
    }
}

fn push_f32s(buf: &mut Vec<u8>, src: &[f32]) -> u64 {
    align16(buf);
    let off = buf.len() as u64;
    for v in src {
        buf.extend_from_slice(&v.to_le_bytes());
    }
    off
}

fn push_u32s(buf: &mut Vec<u8>, src: &[u32]) -> u64 {
    align16(buf);
    let off = buf.len() as u64;
    for v in src {
        buf.extend_from_slice(&v.to_le_bytes());
    }
    off
}

fn pack_snapshot_binary(snapshot: &SceneSnapshot) -> (serde_json::Value, Vec<u8>) {
    let mut blob = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut layouts: BTreeMap<String, (u64, Option<u64>, Option<u64>, u64)> = BTreeMap::new();
    for e in &snapshot.entities {
        let Some(mesh) = &e.mesh else { continue };
        if mesh.positions.is_empty() || mesh.indices.is_empty() || !seen.insert(mesh.hash.clone()) {
            continue;
        }
        let pos_off = push_f32s(&mut blob, &mesh.positions);
        let norm_off = (!mesh.normals.is_empty()).then(|| push_f32s(&mut blob, &mesh.normals));
        let uv_off = (!mesh.uvs.is_empty()).then(|| push_f32s(&mut blob, &mesh.uvs));
        let idx_off = push_u32s(&mut blob, &mesh.indices);
        layouts.insert(mesh.hash.clone(), (pos_off, norm_off, uv_off, idx_off));
    }
    align16(&mut blob);
    let blob_len = blob.len();
    let blob_hash = format!("blake3:{}", blake3_hex(&blob));

    let mut wire = snapshot.clone();
    let mut emitted = HashSet::new();
    for e in &mut wire.entities {
        let Some(mesh) = e.mesh.as_mut() else { continue };
        if emitted.contains(&mesh.hash) || !layouts.contains_key(&mesh.hash) {
            mesh.positions.clear();
            mesh.normals.clear();
            mesh.uvs.clear();
            mesh.indices.clear();
            mesh.shared = true;
            mesh.binary = None;
        } else {
            let &(pos_off, norm_off, uv_off, idx_off) = &layouts[&mesh.hash];
            emitted.insert(mesh.hash.clone());
            mesh.positions.clear();
            mesh.normals.clear();
            mesh.uvs.clear();
            mesh.indices.clear();
            mesh.shared = false;
            let mut layout = serde_json::json!({
                "positions": { "offset": pos_off, "type": "f32x3" },
                "indices": { "offset": idx_off, "type": "u32" }
            });
            if let Some(off) = norm_off {
                layout["normals"] = serde_json::json!({ "offset": off, "type": "f32x3" });
            }
            if let Some(off) = uv_off {
                layout["uvs"] = serde_json::json!({ "offset": off, "type": "f32x2" });
            }
            let _ = layout;
            mesh.binary = serde_json::from_value(serde_json::json!({
                "blobId": 1,
                "byteLength": blob_len,
                "layout": layout
            }))
            .expect("binary layout");
        }
    }

    let msg = serde_json::json!({
        "t": "scene.snapshot",
        "seq": 2,
        "snapshot": wire,
        "blobs": if blob_len > 0 {
            vec![serde_json::json!({ "id": 1, "kind": "mesh", "byteLength": blob_len, "chunks": 1, "hash": blob_hash })]
        } else {
            Vec::new()
        }
    });
    (msg, blob)
}

fn main() {
    let (scene_dir, synthetic, with_gpu) = parse_args();
    let (snapshot, maybe_settings) = match scene_dir.as_deref() {
        Some(dir) => load_scene_dir(Path::new(dir)),
        None => (synthetic_scene(synthetic), None),
    };

    // 1. JSON inline vs Binary packed HSR1
    let t_json_ser = Instant::now();
    let json_wire = serde_json::to_vec(&serde_json::json!({ "t": "scene.snapshot", "seq": 2, "snapshot": snapshot })).expect("json");
    let json_ser_ms = t_json_ser.elapsed().as_secs_f64() * 1000.0;

    let t_json_parse = Instant::now();
    let json_msg: Message = serde_json::from_slice(&json_wire).expect("parse json");
    let mut ch_json = SceneChannel::desktop();
    let mut st_json = SceneState::default();
    let _ = ch_json.on_json(json_msg, &mut st_json, 0).expect("apply json");
    let json_apply_ms = t_json_parse.elapsed().as_secs_f64() * 1000.0;

    let t_bin_pack = Instant::now();
    let (bin_msg_val, blob) = pack_snapshot_binary(&snapshot);
    let bin_json_bytes = serde_json::to_vec(&bin_msg_val).expect("bin json");
    let bin_pack_ms = t_bin_pack.elapsed().as_secs_f64() * 1000.0;

    let mut frames = Vec::new();
    if !blob.is_empty() {
        let header = BlobHeader {
            version: HEADER_VERSION,
            kind: BlobKind::Scene,
            flags: FLAG_LAST_CHUNK,
            seq: 2,
            blob_id: 1,
            chunk_index: 0,
            chunk_count: 1,
            payload_len: blob.len() as u32,
        }
        .encode();
        let mut frame = Vec::with_capacity(header.len() + blob.len());
        frame.extend_from_slice(&header);
        frame.extend_from_slice(&blob);
        frames.push(frame);
    }

    let t_bin_apply = Instant::now();
    let bin_msg: Message = serde_json::from_slice(&bin_json_bytes).expect("parse bin json");
    let mut ch_bin = SceneChannel::desktop();
    let mut st_bin = SceneState::default();
    let _ = ch_bin.on_json(bin_msg, &mut st_bin, 0).expect("json hdr");
    for f in &frames {
        let _ = ch_bin.on_binary(f, &mut st_bin).expect("binary chunk");
    }
    let bin_apply_ms = t_bin_apply.elapsed().as_secs_f64() * 1000.0;

    // 2. Edição de 1 entidade: delta incremental com cache residente
    let mut edited_snap = snapshot.clone();
    edited_snap.revision += 1;
    let mut edited_entity = edited_snap.entities[0].clone();
    edited_entity.transform.0[12] += 1.5;
    if let Some(m) = edited_entity.mesh.as_mut() {
        m.positions.clear();
        m.normals.clear();
        m.uvs.clear();
        m.indices.clear();
        m.shared = true;
    }
    let delta_msg_bytes = serde_json::to_vec(&serde_json::json!({
        "t": "scene.delta",
        "seq": 3,
        "delta": {
            "baseRevision": snapshot.revision,
            "revision": snapshot.revision + 1,
            "ops": [DeltaOp::EntityUpdate { entity: edited_entity }]
        }
    }))
    .expect("delta json");
    let t_delta = Instant::now();
    let delta_msg: Message = serde_json::from_slice(&delta_msg_bytes).expect("parse delta");
    let _ = ch_bin.on_json(delta_msg, &mut st_bin, 10).expect("delta applied");
    let delta_apply_ms = t_delta.elapsed().as_secs_f64() * 1000.0;

    // 3. WorldTriCache vs rebuild completo + AsyncBvhBuilder bloqueio no fio principal
    let t_wt_full = Instant::now();
    let _ = scene_opaque_triangles(&snapshot);
    let wt_full_ms = t_wt_full.elapsed().as_secs_f64() * 1000.0;

    let mut tri_cache = WorldTriCache::new();
    let _ = tri_cache.opaque_triangles_and_surfaces(&snapshot, false);
    tri_cache.cache_hits = 0;
    tri_cache.cache_misses = 0;
    let mut edited_for_cache = snapshot.clone();
    edited_for_cache.entities[0].transform.0[12] += 1.5;
    let t_wt_inc = Instant::now();
    let (world_inc, _) = tri_cache.opaque_triangles_and_surfaces(&edited_for_cache, false);
    let wt_inc_ms = t_wt_inc.elapsed().as_secs_f64() * 1000.0;

    let t_bvh_sync = Instant::now();
    let _ = Bvh::build(&world_inc.positions, &world_inc.indices);
    let bvh_sync_ms = t_bvh_sync.elapsed().as_secs_f64() * 1000.0;

    let mut async_bvh = AsyncBvhBuilder::new();
    let t_bvh_async = Instant::now();
    async_bvh.submit(world_inc, None);
    let bvh_async_submit_ms = t_bvh_async.elapsed().as_secs_f64() * 1000.0;

    println!("=== Benchmark G-cena-binaria ({} entidades) ===", snapshot.entities.len());
    println!(
        "Snapshot JSON inline : {:>9} B | ser {:.2} ms | recv+apply {:.2} ms",
        json_wire.len(),
        json_ser_ms,
        json_apply_ms
    );
    println!(
        "Snapshot Binario HSR1: {:>9} B ({} JSON + {} blob) | pack {:.2} ms | recv+apply {:.2} ms",
        bin_json_bytes.len() + blob.len(),
        bin_json_bytes.len(),
        blob.len(),
        bin_pack_ms,
        bin_apply_ms
    );
    println!("Delta 1 entidade     : {:>9} B | recv+apply {:.3} ms", delta_msg_bytes.len(), delta_apply_ms);
    println!(
        "WorldTri opacos      : full {:.2} ms | incremental {:.2} ms (hits={}, misses={})",
        wt_full_ms, wt_inc_ms, tri_cache.cache_hits, tri_cache.cache_misses
    );
    println!(
        "BVH                  : sync {:.2} ms | async submit (bloqueio no fio) {:.3} ms",
        bvh_sync_ms, bvh_async_submit_ms
    );

    if with_gpu {
        let mut graph = FrameGraph::new(1280, 720).expect("GPU");
        let settings: RenderSettings = maybe_settings.unwrap_or_else(|| {
            serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json")
        });
        let mut uploader = MeshUploader::new();
        let gpu_ref = render_raster::gpu::GpuContext::new_blocking().expect("gpu context");
        let mut gpu_ctx = gpu_ref;
        let t_up1 = Instant::now();
        let up1 = uploader.upload_scene(&mut gpu_ctx, &snapshot);
        let up1_ms = t_up1.elapsed().as_secs_f64() * 1000.0;
        let t_up2 = Instant::now();
        let up2 = uploader.upload_scene(&mut gpu_ctx, &edited_for_cache);
        let up2_ms = t_up2.elapsed().as_secs_f64() * 1000.0;
        let t_fg = Instant::now();
        let _ = graph.run_preview_frame(&snapshot, &snapshot.camera, &settings).expect("preview");
        let fg_ms = t_fg.elapsed().as_secs_f64() * 1000.0;
        let t_fg2 = Instant::now();
        let _ = graph
            .run_preview_frame(&edited_for_cache, &edited_for_cache.camera, &settings)
            .expect("preview2");
        let fg2_ms = t_fg2.elapsed().as_secs_f64() * 1000.0;
        println!(
            "GPU Upload           : frio {:.2} ms (up={}, hit={}) | 1-edit {:.2} ms (up={}, hit={})",
            up1_ms, up1.uploaded_meshes, up1.cache_hits, up2_ms, up2.uploaded_meshes, up2.cache_hits
        );
        println!("FrameGraph preview   : 1o quadro {:.2} ms | 1-edit async BVH {:.2} ms", fg_ms, fg2_ms);
    }

    let _ = (st_json.revision(), st_bin.revision(), BlobSet::new());
}
