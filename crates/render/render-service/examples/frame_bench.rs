//! Benchmark de fumaça do frame mínimo (F1-P1/F1-P2) na cena de referência.
//!
//! Uso:
//! `cargo run -p render-service --example frame_bench -- [cena.json] [saida.png]`
//!
//! Mede 5 warm-ups + 10 runs (BENCHMARK §5.3), imprime mediana/p95, working set de GPU e o
//! adaptador **realmente** usado (inclui `software: true` quando for llvmpipe). Salva o PNG do
//! último frame via `render-post` (encode fora do frame time).

use std::path::PathBuf;
use std::time::Instant;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_service::frame_graph::FrameGraph;

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let mut args = std::env::args().skip(1);
    let scene_path = args
        .next()
        .map_or_else(|| root.join("tests/render/reference/scenes/REF-praca-v1.json"), PathBuf::from);
    let output_path = args
        .next()
        .map_or_else(|| std::env::temp_dir().join("hestia-f1-10-primeiro-frame.png"), PathBuf::from);

    let raw = std::fs::read_to_string(&scene_path).unwrap_or_else(|error| panic!("{}: {error}", scene_path.display()));
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let settings: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");

    let created = Instant::now();
    let mut graph = FrameGraph::new(1920, 1080).expect("GpuContext");
    let graph_ms = created.elapsed().as_secs_f64() * 1000.0;

    let first = Instant::now();
    let frame = graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("primeiro frame");
    let first_frame_ms = first.elapsed().as_secs_f64() * 1000.0;

    for _ in 0..5 {
        graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("warm-up");
    }
    let mut samples = Vec::new();
    let mut last = frame.clone();
    for _ in 0..10 {
        let started = Instant::now();
        last = graph.run_frame(&snapshot, &snapshot.camera, &settings).expect("frame medido");
        samples.push(started.elapsed().as_secs_f64() * 1000.0);
    }
    samples.sort_by(f64::total_cmp);
    // B2: 10 amostras → mediana é a média das posições 4 e 5; p95 é nearest-rank (máximo com 10).
    let median = (samples[4] + samples[5]) / 2.0;
    let p95 = samples[(samples.len() as f64 * 0.95).ceil() as usize - 1];

    // B1: o PNG anunciado como “primeiro frame” é o primeiro frame renderizado, não o 10º run.
    // O bench usa o caminho de rascunho (sobrescreve); o still usa a escrita que recusa overwrite.
    render_post::write_png_atomic_srgb_overwriting(&output_path, frame.width, frame.height, &frame.pixels).expect("PNG do primeiro frame");

    let stats = &last.stats;
    let median_fps = 1000.0 / median;
    // B3: registro de ambiente no formato de BENCHMARK §5.5. `vramPeakMb` fica nulo: só o
    // working set próprio é estimado; o pico real (T-V1-049) depende de `medir-gpu-memoria.mjs`.
    let env_json = format!(
        "{{\"gpu\":\"{}\",\"backend\":\"{}\",\"deviceType\":\"{}\",\"driver\":\"{}\",\"software\":{},\
         \"os\":\"{}\",\"preset\":\"balanced\",\"resolution\":\"{}x{}\",\"warmup\":5,\"runs\":10,\
         \"graphCreateMs\":{graph_ms:.2},\"firstFrameMs\":{first_frame_ms:.2},\
         \"medianFrameMs\":{median:.2},\"p95FrameMs\":{p95:.2},\"medianFps\":{median_fps:.1},\
         \"drawCalls\":{},\"culled\":{},\"workingSetMiB\":{},\"vramPeakMb\":null,\
         \"vramTarget\":{},\"vramLimit\":{},\"notes\":\"working set do renderer, não pico de VRAM (DV-62)\",\
         \"png\":\"{}\"}}",
        stats.adapter.name,
        stats.adapter.backend,
        stats.adapter.device_type,
        stats.adapter.driver,
        stats.adapter.is_software,
        std::env::consts::OS,
        frame.width,
        frame.height,
        stats.draw_calls,
        stats.culled,
        stats.working_set_mib,
        stats.within_target,
        stats.within_limit,
        output_path.display()
    );
    println!("{env_json}");
    println!("passes: {:?}", stats.passes);
    println!(
        "skippedBinary={} skippedMeshless={} cpuMs={:.2}",
        stats.skipped_binary, stats.skipped_meshless, stats.cpu_ms
    );

    let bench_dir = root.join("tests/render/out/benchmark");
    if bench_dir.is_dir() {
        let json_path = bench_dir.join("f1.10-frame-bench.json");
        let _ = std::fs::write(&json_path, format!("{env_json}\n"));
    }
}
