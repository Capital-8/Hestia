//! Quanto custa cada etapa da prévia com a câmera andando.
//!
//! Uso: `movimento_bench CENA.json PASTA_IMAGENS [quadros]`. Para dentro e fora da casa, em 1920×1080 e na escala de
//! movimento atual (67 %), mede o quadro com todas as etapas e depois dispensando uma de cada vez. O tempo é de parede
//! com a placa esvaziada a cada quadro; a cópia para a memória é medida à parte.

use std::path::Path;
use std::time::Instant;

use render_core::niveis::{orcamento, NivelQualidade};
use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::Camera;
use render_service::frame_graph::FrameGraph;
use render_service::movimento_leve::CortesMovimento as C;
use render_service::orcamento_quadro::Economia;
use render_service::repouso::PlanoRepouso;

fn mediana(v: &mut [f64]) -> (f64, f64) {
    v.sort_by(f64::total_cmp);
    (v[v.len() / 2], v[(v.len() * 95 / 100).min(v.len() - 1)])
}

fn caminho(base: &Camera, i: usize) -> Camera {
    let mut c = *base;
    let (dx, dy) = (base.target.x - base.position.x, base.target.y - base.position.y);
    let raio = (dx * dx + dy * dy).sqrt();
    // Vai e volta: gira devagar e anda poucos centímetros por quadro.
    let fase = (i as f32 * 0.02).sin();
    let ang = dy.atan2(dx) + 0.35 * fase;
    c.position.x += 0.6 * fase;
    c.target.x = c.position.x + raio * ang.cos();
    c.target.y = c.position.y + raio * ang.sin();
    c
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let quadros: usize = a.get(3).map_or(40, |v| v.parse().unwrap());
    let v: serde_json::Value = serde_json::from_slice(&std::fs::read(&a[1]).unwrap()).unwrap();
    let mut cena: SceneSnapshot = serde_json::from_value(v["snapshot"].clone()).unwrap();
    let ajustes: RenderSettings = serde_json::from_str(include_str!("../../../../tests/render/contract/fixtures/settings.default.json")).unwrap();
    let mut g = FrameGraph::new(1920, 1080).expect("GPU");
    println!("placa: {}", g.adapter().name);
    let base = cena.camera;
    let ponto = |p: [f32; 3], t: [f32; 3]| {
        let mut c = base;
        (c.position.x, c.position.y, c.position.z) = (p[0], p[1], p[2]);
        (c.target.x, c.target.y, c.target.z) = (t[0], t[1], t[2]);
        c
    };
    let vistas = [
        ("dentro", ponto([-2.0, 7.0, 1.65], [1.5, 9.2, 1.65])),
        ("fora", ponto([-8.5, 12.0, 3.5], [4.0, 11.5, 1.8])),
    ];
    let sombras = C::SOMBRA_SOL.com(C::FILTRO_SOMBRA);
    let leve = sombras
        .com(C::REFLEXOS)
        .com(C::OCLUSAO)
        .com(C::LUZ_INDIRETA)
        .com(C::NEVOA)
        .com(C::NUVENS)
        .com(C::BRILHO);
    let variantes = [
        ("hoje", C::NENHUM),
        ("sem reflexos", C::REFLEXOS),
        ("sombra do sol guardada", C::SOMBRA_SOL),
        ("borda da sombra simples", C::FILTRO_SOMBRA),
        ("sem sombra das lampadas", C::SOMBRA_LAMPADAS),
        ("oclusao simples", C::OCLUSAO),
        ("luz indireta guardada", C::LUZ_INDIRETA),
        ("sem nevoa", C::NEVOA),
        ("nuvens simples", C::NUVENS),
        ("sem brilho", C::BRILHO),
        ("leve (com sombra das lampadas)", leve),
        ("leve total", leve.com(C::SOMBRA_LAMPADAS)),
        ("hoje, de novo", C::NENHUM),
    ];
    let plano = PlanoRepouso::inativo();
    let pasta = Path::new(&a[2]);
    std::fs::create_dir_all(pasta).unwrap();
    for (nivel_nome, nivel) in [("alto", NivelQualidade::Alto)] {
        g.set_preview_orcamento_nivel(Some(orcamento(nivel)));
        g.resize_with_render_scale(1920, 1080, 75);
        for (vista, camera) in &vistas {
            cena.camera = *camera;
            g.set_cortes_movimento(C::NENHUM);
            let t = Instant::now();
            for i in 0..400 {
                g.run_preview_frame_sem_readback(&cena, &caminho(camera, i / 8), &ajustes, Economia::CHEIO, &plano)
                    .unwrap();
                g.aguardar_gpu().unwrap();
                if t.elapsed().as_secs() > 9 {
                    break;
                }
            }
            for (nome, cortes) in &variantes {
                g.set_cortes_movimento(*cortes);
                let (mut total, mut cpu) = (Vec::new(), Vec::new());
                for i in 0..quadros + 12 {
                    let c = caminho(camera, i);
                    let t = Instant::now();
                    g.run_preview_frame_sem_readback(&cena, &c, &ajustes, Economia::CHEIO, &plano).unwrap();
                    let submetido = t.elapsed().as_secs_f64() * 1e3;
                    g.aguardar_gpu().unwrap();
                    if i >= 12 {
                        cpu.push(submetido);
                        total.push(t.elapsed().as_secs_f64() * 1e3);
                    }
                }
                let ((p50, p95), (c50, _)) = (mediana(&mut total), mediana(&mut cpu));
                println!("{nivel_nome};{vista};{nome};{p50:.1};{p95:.1};cpu {c50:.1}");
                if ["hoje", "leve (com sombra das lampadas)", "leve total"].contains(nome) {
                    let f = g.run_frame(&cena, &caminho(camera, quadros + 12), &ajustes);
                    if let Ok(f) = f {
                        std::fs::write(pasta.join(format!("{vista}-{}.rgba", nome.replace(' ', "_"))), &f.pixels).unwrap();
                        println!("imagem {vista} {nome}: {}x{}", f.width, f.height);
                    }
                }
            }
        }
    }
}
