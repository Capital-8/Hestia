//! Pré-gera as esferas PNG de estúdio (96 px e/ou 256 px) do catálogo padrão em GPU real.
//!
//! Uso (com o app Hestia FECHADO):
//! `cargo run -p render-service --example material_spheres -- --out <pasta> [--size 96|256]`

use std::path::PathBuf;
use std::time::Instant;

use render_core::scene::SceneMaterial;
use render_service::frame_graph::FrameGraph;
use render_service::material_preview::{render_studio_sphere_png, SphereDiskCache};

fn catalog_presets() -> Vec<(&'static str, SceneMaterial)> {
    let list = [
        ("mat_tinta", "Tinta Branco", "#f4f1ea", 0.10_f32, 0.0_f32, 1.0_f32),
        ("mat_carvalho_claro", "Madeira Carvalho Claro", "#ceaa74", 0.45, 0.0, 1.0),
        ("mat_freijo", "Madeira Freijo", "#b09065", 0.45, 0.0, 1.0),
        ("mat_cumaru", "Madeira Cumaru", "#683817", 0.52, 0.0, 1.0),
        ("mat_nogueira", "Madeira Nogueira", "#41342e", 0.50, 0.0, 1.0),
        ("mat_marmore_carrara", "Marmore Branco Carrara", "#dfddd7", 0.82, 0.0, 1.0),
        ("mat_granito_sao_gabriel", "Granito Cinza", "#b4b1ac", 0.75, 0.0, 1.0),
        ("mat_concreto_aparente", "Concreto Aparente", "#8d9094", 0.20, 0.0, 1.0),
        ("mat_porcelanato", "Porcelanato Polido", "#e6e2da", 0.84, 0.0, 1.0),
        ("mat_tijolinho_ingles", "Tijolo Aparente", "#a7705e", 0.15, 0.0, 1.0),
        ("mat_tecido_linho", "Tecido Linho", "#bfb7ab", 0.12, 0.0, 1.0),
        ("mat_aco", "Aco", "#7b8189", 0.72, 1.0, 1.0),
        ("mat_aluminio", "Aluminio", "#b8bdc2", 0.75, 1.0, 1.0),
        ("mat_espelho_prata", "Espelho Prata", "#d8dde0", 0.98, 0.95, 1.0),
        ("mat_vidro", "Vidro", "#a9d6e5", 0.92, 0.0, 0.35),
        ("mat_vidro_fume", "Vidro Fume", "#4f565c", 0.92, 0.0, 0.45),
    ];
    list.into_iter()
        .map(|(id, name, color, gloss, metalness, opacity)| {
            let mat: SceneMaterial = serde_json::from_value(serde_json::json!({
                "id": id,
                "name": name,
                "color": color,
                "gloss": gloss,
                "metalness": metalness,
                "opacity": opacity,
            }))
            .expect("preset SceneMaterial valido");
            (id, mat)
        })
        .collect()
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let out_dir = args
        .iter()
        .position(|a| a == "--out")
        .and_then(|i| args.get(i + 1))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("apps/web/public/esferas-materiais"));
    let size: u32 = args
        .iter()
        .position(|a| a == "--size")
        .and_then(|i| args.get(i + 1))
        .and_then(|s| s.parse().ok())
        .filter(|&s| s == 96 || s == 256)
        .unwrap_or(96);

    let mut graph = FrameGraph::new(size, size).expect("FrameGraph para esferas");
    let cache = SphereDiskCache::new(out_dir.clone());
    let presets = catalog_presets();
    let total_t0 = Instant::now();

    for (id, mat) in &presets {
        let t0 = Instant::now();
        let png = render_studio_sphere_png(&mut graph, mat.clone(), Vec::new(), size).expect("render esfera");
        let saved = cache.put(id, size, &png).expect("gravar esfera");
        let ms = t0.elapsed().as_secs_f64() * 1_000.0;
        println!("sphere {id} ({size}px) -> {} ({ms:.1} ms)", saved.display());
    }
    let avg_ms = (total_t0.elapsed().as_secs_f64() * 1_000.0) / presets.len() as f64;
    println!(
        "total {} spheres em {:.1} ms (media {:.1} ms/esfera)",
        presets.len(),
        total_t0.elapsed().as_secs_f64() * 1_000.0,
        avg_ms
    );
}
