//! Orçamento de tempo por recurso da prévia (ficha W25c).
//!
//! Renderiza `REF-praca-v1.json` a **1280×720** e mede a mediana e o p95 do tempo de quadro
//! (parede, submit + readback do `run_frame`) depois de 120 quadros de aquecimento, em variantes
//! cumulativas e isoladas: base (`settings.default.json`), +2 pontuais com sombra, +1 luz de área
//! com sombra, bloom, grade, DOF, motion blur, névoa, nuvens e os presets `draft`/`balanced`/`high`.
//! Recursos sem campo nos settings (IBL, GI por campo dedicado e o denoise da sombra) são pulados
//! e registrados; o GI e o denoise da sombra aparecem nas variantes de preset.
//!
//! Saída: tabela Markdown no stdout e JSON em `/tmp/orcamento.json`. Código de saída **2** quando a
//! mediana da prévia padrão (`balanced`) passa de 16,7 ms.
//!
//! Uso:
//! `cargo run --release -p render-service --example orcamento -- [--quadros N] [--aquecimento N]`

use std::path::PathBuf;
use std::time::Instant;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_service::frame_graph::FrameGraph;
use render_service::orcamento::{
    formatar_tabela, json_resultado, mediana, montar_linhas, montar_variantes, p95, AdaptadorResumo, Medicao, ResumoExecucao, Tipo, ALVO_MEDIANA_MS,
    AQUECIMENTO_PADRAO, QUADROS_PADRAO,
};

const LARGURA: u32 = 1280;
const ALTURA: u32 = 720;

fn main() {
    let (quadros, aquecimento) = match argumentos() {
        Ok(valores) => valores,
        Err(mensagem) => {
            eprintln!("{mensagem}");
            eprintln!("uso: orcamento [--quadros N] [--aquecimento N]");
            std::process::exit(64);
        }
    };

    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let scene_path = root.join("tests/render/reference/scenes/REF-praca-v1.json");
    let raw = std::fs::read_to_string(&scene_path).unwrap_or_else(|error| panic!("{}: {error}", scene_path.display()));
    let envelope: serde_json::Value = serde_json::from_str(&raw).expect("JSON da cena");
    let mut snapshot: SceneSnapshot = serde_json::from_value(envelope["snapshot"].clone()).expect("snapshot render-scene/1.2");
    let settings: RenderSettings =
        serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings.default.json");

    let plano = montar_variantes(&settings, snapshot.camera.position);
    let mut graph = FrameGraph::new(LARGURA, ALTURA).expect("GpuContext");
    let adaptador = graph.adapter().clone();
    if adaptador.is_software {
        eprintln!("aviso: adaptador de software ({}) — os tempos não servem como orçamento de GPU", adaptador.name);
    }
    eprintln!(
        "orcamento: {} variantes, {} aquecimento + {} medidos a {LARGURA}x{ALTURA} em {}",
        plano.variantes.len(),
        aquecimento,
        quadros,
        adaptador.name
    );

    let mut medicoes = Vec::with_capacity(plano.variantes.len());
    for variante in &plano.variantes {
        snapshot.lights = variante.luzes.clone();
        for _ in 0..aquecimento {
            graph
                .run_frame(&snapshot, &snapshot.camera, &variante.settings)
                .unwrap_or_else(|error| panic!("aquecimento de {:?}: {error}", variante.nome));
        }
        let mut amostras = Vec::with_capacity(quadros as usize);
        for _ in 0..quadros {
            let started = Instant::now();
            graph
                .run_frame(&snapshot, &snapshot.camera, &variante.settings)
                .unwrap_or_else(|error| panic!("frame medido de {:?}: {error}", variante.nome));
            amostras.push(started.elapsed().as_secs_f64() * 1000.0);
        }
        let mediana_ms = mediana(&amostras).expect("--quadros N > 0 garante amostras");
        let p95_ms = p95(&amostras).expect("--quadros N > 0 garante amostras");
        eprintln!("  {:>34}: mediana {mediana_ms:7.2} ms  p95 {p95_ms:7.2} ms", variante.nome);
        medicoes.push(Medicao {
            nome: variante.nome.to_owned(),
            tipo: variante.tipo,
            mediana_ms,
            p95_ms,
        });
    }

    let linhas = montar_linhas(&medicoes);
    // A prévia padrão é a variante-base (`settings.default.json`, `balanced`).
    let previa_ms = linhas
        .iter()
        .find(|linha| linha.tipo == Tipo::Base)
        .map_or(f64::INFINITY, |linha| linha.mediana_ms);
    let codigo_saida = i32::from(previa_ms > ALVO_MEDIANA_MS) * 2;

    println!("# Orçamento de tempo por recurso — REF-praca-v1 @ {LARGURA}×{ALTURA}");
    println!();
    println!("Adaptador: {} ({}, software: {})", adaptador.name, adaptador.backend, adaptador.is_software);
    println!("Aquecimento: {aquecimento} quadros · medidos: {quadros} quadros por variante");
    println!();
    println!("{}", formatar_tabela(&linhas));
    println!();
    if !plano.puladas.is_empty() {
        println!("Recursos pulados (sem campo nos settings):");
        for pulada in &plano.puladas {
            println!("- **{}**: {}", pulada.nome, pulada.motivo);
        }
        println!();
    }
    println!(
        "Prévia padrão (balanced): {previa_ms:.2} ms de mediana · alvo {ALVO_MEDIANA_MS:.1} ms · {}",
        if codigo_saida == 0 {
            "dentro do alvo".to_owned()
        } else {
            "ACIMA do alvo (código 2)".to_owned()
        }
    );
    println!(
        "Nota: a sombra da luz de área (`area-shadow`) ainda não está ligada ao frame graph desta branch; a variante mede a luz de área na iluminação direta."
    );

    let resumo = ResumoExecucao {
        cena: "tests/render/reference/scenes/REF-praca-v1.json",
        largura: LARGURA,
        altura: ALTURA,
        aquecimento,
        quadros,
        adaptador: AdaptadorResumo {
            nome: &adaptador.name,
            backend: &adaptador.backend,
            software: adaptador.is_software,
        },
        linhas: &linhas,
        puladas: &plano.puladas,
        codigo_saida,
    };
    let json = json_resultado(&resumo);
    let json_path = std::env::temp_dir().join("orcamento.json");
    let texto = serde_json::to_string_pretty(&json).expect("JSON do orçamento serializa");
    std::fs::write(&json_path, format!("{texto}\n")).unwrap_or_else(|error| panic!("{}: {error}", json_path.display()));
    eprintln!("JSON: {} (todas as medições com 3 casas)", json_path.display());

    // Medição isolada da GI mundial (DDGI, W37) a 1280×720 em balanced (parada × andando × desligada).
    snapshot.lights.clear();
    let medir_gi = |graph: &mut FrameGraph, gi_on: Option<bool>, move_cam: bool| -> (f64, f64) {
        graph.set_gi_override(gi_on);
        let mut cam = snapshot.camera;
        for f in 0..aquecimento {
            if move_cam {
                let ang = f as f32 * 0.03;
                cam.position.x = snapshot.camera.position.x + ang.sin() * 0.35;
                cam.position.y = snapshot.camera.position.y + ang.cos() * 0.35;
            }
            graph.run_frame(&snapshot, &cam, &settings).expect("aquecimento gi");
        }
        let mut samples = Vec::with_capacity(quadros as usize);
        for f in 0..quadros {
            if move_cam {
                let ang = (aquecimento + f) as f32 * 0.03;
                cam.position.x = snapshot.camera.position.x + ang.sin() * 0.35;
                cam.position.y = snapshot.camera.position.y + ang.cos() * 0.35;
            }
            let started = Instant::now();
            graph.run_frame(&snapshot, &cam, &settings).expect("medida gi");
            samples.push(started.elapsed().as_secs_f64() * 1000.0);
        }
        (mediana(&samples).expect("amostras"), p95(&samples).expect("amostras"))
    };
    let (off_still_med, off_still_p95) = medir_gi(&mut graph, Some(false), false);
    let (still_med, still_p95) = medir_gi(&mut graph, Some(true), false);
    let (off_move_med, off_move_p95) = medir_gi(&mut graph, Some(false), true);
    let (move_med, move_p95) = medir_gi(&mut graph, Some(true), true);
    let (ddgi_tex_b, ddgi_buf_b) = graph.ddgi_memory_bytes();
    graph.set_gi_override(None);
    println!();
    println!("GI DDGI isolada (balanced @ {LARGURA}×{ALTURA}):");
    println!("- desligada (parada): mediana {off_still_med:.2} ms · p95 {off_still_p95:.2} ms");
    println!(
        "- câmera parada (GI ON): mediana {still_med:.2} ms (delta {:+.2} ms) · p95 {still_p95:.2} ms",
        still_med - off_still_med
    );
    println!("- desligada (movendo): mediana {off_move_med:.2} ms · p95 {off_move_p95:.2} ms");
    println!(
        "- câmera movendo (GI ON): mediana {move_med:.2} ms (delta {:+.2} ms) · p95 {move_p95:.2} ms",
        move_med - off_move_med
    );
    println!(
        "- VRAM DDGI: {:.2} MiB ({:.2} MiB texturas + {:.2} MiB buffers)",
        (ddgi_tex_b + ddgi_buf_b) as f64 / (1024.0 * 1024.0),
        ddgi_tex_b as f64 / (1024.0 * 1024.0),
        ddgi_buf_b as f64 / (1024.0 * 1024.0),
    );

    // Medição isolada das nuvens com a câmera em movimento (cruzando x=0 e orbitando, W37 rodada 2).
    let medir_nuvens_movendo = |graph: &mut FrameGraph, clouds_on: bool| -> (f64, f64) {
        let mut st = settings.clone();
        st.atmosphere.clouds.density = if clouds_on { 0.4 } else { 0.0 };
        let mut cam = snapshot.camera;
        for f in 0..aquecimento {
            let ang = f as f32 * 0.03;
            cam.position.x = snapshot.camera.position.x + ang.sin() * 0.35;
            cam.position.y = snapshot.camera.position.y + ang.cos() * 0.35;
            graph.run_frame(&snapshot, &cam, &st).expect("aquecimento nuvens movendo");
        }
        let mut samples = Vec::with_capacity(quadros as usize);
        for f in 0..quadros {
            let ang = (aquecimento + f) as f32 * 0.03;
            cam.position.x = snapshot.camera.position.x + ang.sin() * 0.35;
            cam.position.y = snapshot.camera.position.y + ang.cos() * 0.35;
            let started = Instant::now();
            graph.run_frame(&snapshot, &cam, &st).expect("medida nuvens movendo");
            samples.push(started.elapsed().as_secs_f64() * 1000.0);
        }
        (mediana(&samples).expect("amostras"), p95(&samples).expect("amostras"))
    };
    let (cld_off_med, cld_off_p95) = medir_nuvens_movendo(&mut graph, false);
    let (cld_on_med, cld_on_p95) = medir_nuvens_movendo(&mut graph, true);
    println!();
    println!("Nuvens com câmera em movimento (balanced @ {LARGURA}×{ALTURA}):");
    println!("- nuvens OFF (movendo): mediana {cld_off_med:.2} ms · p95 {cld_off_p95:.2} ms");
    println!(
        "- nuvens ON (movendo): mediana {cld_on_med:.2} ms (delta {:+.2} ms) · p95 {cld_on_p95:.2} ms",
        cld_on_med - cld_off_med
    );

    // Medição isolada do vidro arquitetônico (`alpha-pass`, W47) a 1280×720 em balanced.
    let mut glass_scene = snapshot.clone();
    let mut glass_mat = render_core::scene::SceneMaterial::renderer_default();
    glass_mat.id = "w47.orcamento.vidro".to_owned();
    glass_mat.color = "#a9d6e5".to_owned();
    glass_mat.opacity = 0.35;
    glass_mat.gloss = 0.92;
    glass_mat.alpha_mode = render_core::scene::AlphaMode::Blend;
    glass_scene.materials.push(glass_mat);
    let cam_target = glass_scene.camera.target;
    for i in 0..4 {
        let offset = (i as f32 - 1.5) * 2.2;
        let mut pane = render_core::scene::SceneEntity::new(format!("w47.vidro.{i}"), "window");
        pane.material_ids = vec!["w47.orcamento.vidro".to_owned()];
        pane.mesh = Some(glass_pane_mesh(
            [cam_target.x + offset - 0.85, cam_target.y - 2.0, 0.4],
            [cam_target.x + offset + 0.85, cam_target.y - 1.96, 2.8],
        ));
        glass_scene.entities.push(pane);
    }
    let medir_vidro = |graph: &mut FrameGraph, cena: &SceneSnapshot| -> (f64, f64) {
        for _ in 0..aquecimento {
            graph.run_frame(cena, &cena.camera, &settings).expect("aquecimento vidro");
        }
        let mut samples = Vec::with_capacity(quadros as usize);
        for _ in 0..quadros {
            let started = Instant::now();
            graph.run_frame(cena, &cena.camera, &settings).expect("medida vidro");
            samples.push(started.elapsed().as_secs_f64() * 1000.0);
        }
        (mediana(&samples).expect("amostras"), p95(&samples).expect("amostras"))
    };
    let (vidro_off_med, vidro_off_p95) = medir_vidro(&mut graph, &snapshot);
    let (vidro_on_med, vidro_on_p95) = medir_vidro(&mut graph, &glass_scene);
    println!();
    println!("Vidro arquitetônico isolado (balanced @ {LARGURA}×{ALTURA}):");
    println!("- sem vidro: mediana {vidro_off_med:.2} ms · p95 {vidro_off_p95:.2} ms");
    println!(
        "- com 4 painéis de vidro: mediana {vidro_on_med:.2} ms (delta {:+.2} ms) · p95 {vidro_on_p95:.2} ms",
        vidro_on_med - vidro_off_med
    );

    // Medição isolada dos reflexos em espaço de tela (SSR, W51) a 1280×720 em balanced.
    let mut ssr_scene = snapshot.clone();
    let mut shiny_mat = render_core::scene::SceneMaterial::renderer_default();
    shiny_mat.id = "w51.orcamento.polido".to_owned();
    shiny_mat.color = "#323842".to_owned();
    shiny_mat.gloss = 0.88;
    shiny_mat.metalness = 0.05;
    ssr_scene.materials.push(shiny_mat);
    let cam_t = ssr_scene.camera.target;
    let mut ssr_floor = render_core::scene::SceneEntity::new("w51.piso.polido", "floor");
    ssr_floor.material_ids = vec!["w51.orcamento.polido".to_owned()];
    ssr_floor.mesh = Some(glass_pane_mesh([cam_t.x - 10.0, cam_t.y - 10.0, -0.05], [cam_t.x + 10.0, cam_t.y + 10.0, 0.02]));
    ssr_scene.entities.push(ssr_floor);
    let medir_ssr = |graph: &mut FrameGraph, ssr_on: bool| -> (f64, f64) {
        graph.set_ssr_override(Some(ssr_on));
        for _ in 0..aquecimento {
            graph.run_frame(&ssr_scene, &ssr_scene.camera, &settings).expect("aquecimento ssr");
        }
        let mut samples = Vec::with_capacity(quadros as usize);
        for _ in 0..quadros {
            let started = Instant::now();
            graph.run_frame(&ssr_scene, &ssr_scene.camera, &settings).expect("medida ssr");
            samples.push(started.elapsed().as_secs_f64() * 1000.0);
        }
        (mediana(&samples).expect("amostras"), p95(&samples).expect("amostras"))
    };
    let (ssr_off_med, ssr_off_p95) = medir_ssr(&mut graph, false);
    let (ssr_on_med, ssr_on_p95) = medir_ssr(&mut graph, true);
    let ssr_delta = ssr_on_med - ssr_off_med;
    graph.set_ssr_override(None);
    println!();
    println!("SSR isolado (balanced @ {LARGURA}×{ALTURA}):");
    println!("- SSR OFF: mediana {ssr_off_med:.2} ms · p95 {ssr_off_p95:.2} ms");
    println!("- SSR ON:  mediana {ssr_on_med:.2} ms (delta {ssr_delta:+.2} ms, meta ≤ 2.00 ms) · p95 {ssr_on_p95:.2} ms");

    if codigo_saida != 0 {
        std::process::exit(codigo_saida);
    }
}

fn glass_pane_mesh(lo: [f32; 3], hi: [f32; 3]) -> render_core::scene::SceneMesh {
    let [x0, y0, z0] = lo;
    let [x1, y1, z1] = hi;
    let faces: [([f32; 3], [[f32; 3]; 4]); 6] = [
        ([0.0, 0.0, -1.0], [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]]),
        ([0.0, 0.0, 1.0], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]),
        ([0.0, -1.0, 0.0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]),
        ([0.0, 1.0, 0.0], [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]]),
        ([-1.0, 0.0, 0.0], [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]]),
        ([1.0, 0.0, 0.0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]),
    ];
    let mut positions = Vec::with_capacity(24 * 3);
    let mut normals = Vec::with_capacity(24 * 3);
    let mut uvs = Vec::with_capacity(24 * 2);
    let mut indices = Vec::with_capacity(36);
    for (f, (n, corners)) in faces.into_iter().enumerate() {
        let base = (f * 4) as u32;
        for c in corners {
            positions.extend_from_slice(&c);
            normals.extend_from_slice(&n);
            uvs.extend_from_slice(&[0.0, 0.0]);
        }
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
    render_core::scene::SceneMesh {
        hash: "w47.orcamento.pane".to_owned(),
        vertex_count: 24,
        index_count: 36,
        positions,
        normals,
        uvs,
        indices,
        aabb: Some([x0, y0, z0, x1, y1, z1]),
        ..render_core::scene::SceneMesh::default()
    }
}

/// Lê `--quadros N` (medidos) e `--aquecimento N`; ambos positivos.
fn argumentos() -> Result<(u32, u32), String> {
    let mut quadros = QUADROS_PADRAO;
    let mut aquecimento = AQUECIMENTO_PADRAO;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--quadros" => quadros = valor(&mut args, "--quadros")?,
            "--aquecimento" => aquecimento = valor(&mut args, "--aquecimento")?,
            "--ajuda" | "-h" => {
                println!("uso: orcamento [--quadros N] [--aquecimento N]");
                std::process::exit(0);
            }
            outro => return Err(format!("argumento desconhecido: {outro}")),
        }
    }
    Ok((quadros, aquecimento))
}

fn valor(args: &mut impl Iterator<Item = String>, nome: &str) -> Result<u32, String> {
    let bruto = args.next().ok_or_else(|| format!("{nome} exige um valor"))?;
    let numero: u32 = bruto.parse().map_err(|_| format!("{nome}: {bruto:?} não é inteiro positivo"))?;
    if numero == 0 {
        return Err(format!("{nome} precisa ser ≥ 1"));
    }
    Ok(numero)
}
