//! Estresse em **tempo real** da prévia com vegetação: o mesmo caminho do app
//! (`SceneChannel` → `SceneState` → `PreviewRenderer::tick`, canal `shm` 1280×720), câmera andando
//! entre as plantas e edições (mover, inserir, apagar) por `scene.delta` v2. Com `--parede`, as
//! edições movem uma parede no meio da plantação.
//!
//! `HESTIA_TEXTURE_ROOTS=<repo>/apps/web/public estresse_previa --vegetacao cena.json --saida pasta [--real-min 5] [--edicao-s 3] [--parede] [--largura 1280 --altura 720]`

use std::collections::VecDeque;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use render_core::blake3_tagged;
use render_core::hash::mesh_hash;
use render_service::textures::texture_roots_from_env;
use render_core::scene::SceneMesh;
use render_core::Camera as CoreCamera;
use render_protocol::{Message, RenderSettings as WireSettings};
use render_service::preview::shm::{ShmReader, ShmWriter};
use render_service::preview::header::Geometry;
use render_service::preview_render::{PreviewInput, PreviewRenderer};
use render_service::scene_channel::SceneChannel;
use render_service::state::SceneState;
use serde_json::{json, Value};

fn arg(nome: &str) -> Option<String> {
    let a: Vec<String> = std::env::args().collect();
    a.iter().position(|x| x == nome).and_then(|i| a.get(i + 1).cloned())
}

fn pct(v: &[f64], q: f64) -> f64 {
    if v.is_empty() {
        return 0.0;
    }
    let mut v = v.to_vec();
    v.sort_by(f64::total_cmp);
    v[((v.len() as f64 * q).ceil() as usize).saturating_sub(1).min(v.len() - 1)]
}

/// (RSS atual, pico de RSS) em MiB.
fn rss() -> (f64, f64) {
    let s = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    let ler = |k: &str| s.lines().find(|l| l.starts_with(k)).and_then(|l| l.split_whitespace().nth(1)?.parse::<f64>().ok()).unwrap_or(0.0) / 1024.0;
    (ler("VmRSS"), ler("VmHWM"))
}

/// (VRAM, GTT) do próprio processo pelo fdinfo do DRM, em MiB.
fn gpu_mem() -> (f64, f64) {
    let (mut vram, mut gtt) = (0.0, 0.0);
    let mut vistos = std::collections::HashSet::new();
    let Ok(rd) = std::fs::read_dir("/proc/self/fd") else { return (0.0, 0.0) };
    for f in rd.flatten() {
        let n = f.file_name().to_string_lossy().to_string();
        let Ok(txt) = std::fs::read_to_string(format!("/proc/self/fdinfo/{n}")) else { continue };
        if !txt.contains("drm-driver") {
            continue;
        }
        let id = txt.lines().find(|l| l.starts_with("drm-client-id")).map(str::to_owned).unwrap_or(n);
        if !vistos.insert(id) {
            continue;
        }
        for l in txt.lines() {
            let v = l.split_whitespace().nth(1).and_then(|x| x.parse::<f64>().ok()).unwrap_or(0.0) / 1024.0;
            if l.starts_with("drm-memory-vram") {
                vram += v;
            } else if l.starts_with("drm-memory-gtt") {
                gtt += v;
            }
        }
    }
    (vram, gtt)
}

struct Aresta {
    x: f32,
    y: f32,
}

/// Percurso a pé por dentro da plantação (Lissajous), olhos a 1,7 m.
fn pose(base: &CoreCamera, t: f32) -> (CoreCamera, Aresta) {
    let f = |t: f32| (62.0 * (0.045 * t).sin(), 48.0 * (0.071 * t + 0.6).sin());
    let (px, py) = f(t);
    let (qx, qy) = f(t + 1.0);
    let (dx, dy) = (qx - px, qy - py);
    let n = (dx * dx + dy * dy).sqrt().max(1e-3);
    let mut c = *base;
    c.position.x = px;
    c.position.y = py;
    c.position.z = 1.7 + 0.03 * (6.0 * t).sin();
    c.target.x = px + dx / n * 10.0;
    c.target.y = py + dy / n * 10.0;
    c.target.z = 1.9;
    let frente = Aresta { x: px + dx / n * 9.0, y: py + dy / n * 9.0 };
    (c, frente)
}

#[derive(Default)]
struct Janela {
    intervalos: Vec<f64>,
    latencias: Vec<f64>,
    ticks: Vec<f64>,
    edicoes: Vec<f64>,
}

struct Edicao {
    inicio: Instant,
    tipo: &'static str,
    /// Contagem de quadros publicados a partir da qual o quadro contém a edição.
    alvo: Option<u64>,
}

struct Plantas {
    lista: Vec<Value>,
    novas: u32,
    vez: u32,
    /// `--parede`: as edições movem esta parede, e as plantas ficam paradas.
    parede: Option<Value>,
}

impl Plantas {
    fn perto(&self, p: &Aresta, pular: usize) -> usize {
        let mut d: Vec<(f32, usize)> = self
            .lista
            .iter()
            .enumerate()
            .map(|(i, e)| {
                let x = e["transform"][12].as_f64().unwrap_or(0.0) as f32;
                let y = e["transform"][13].as_f64().unwrap_or(0.0) as f32;
                ((x - p.x).powi(2) + (y - p.y).powi(2), i)
            })
            .collect();
        d.sort_by(|a, b| a.0.total_cmp(&b.0));
        d[pular.min(d.len() - 1)].1
    }

    /// Devolve (tipo, upserts, removes).
    fn proxima(&mut self, frente: &Aresta) -> (&'static str, Vec<Value>, Vec<String>) {
        if let Some(p) = self.parede.as_mut() {
            self.vez += 1;
            p["transform"][12] = json!(f64::from(frente.x));
            p["transform"][13] = json!(f64::from(frente.y) + f64::from(self.vez % 3) * 0.4);
            let mut e = p.clone();
            e["mesh"] = json!({ "hash": p["mesh"]["hash"], "vertexCount": 8, "indexCount": 36, "topology": "triangles", "shared": true });
            return ("parede", vec![e], vec![]);
        }
        let caso = self.vez % 3;
        self.vez += 1;
        match caso {
            0 => {
                let i = self.perto(frente, 0);
                let e = &mut self.lista[i];
                let x = e["transform"][12].as_f64().unwrap_or(0.0);
                e["transform"][12] = json!(x + 1.2);
                ("mover", vec![e.clone()], vec![])
            }
            1 => {
                let i = self.perto(frente, 3);
                let mut e = self.lista[i].clone();
                self.novas += 1;
                e["id"] = json!(format!("veg_nova_{}", self.novas));
                e["transform"][12] = json!(f64::from(frente.x) + 0.7);
                e["transform"][13] = json!(f64::from(frente.y) - 0.7);
                self.lista.push(e.clone());
                ("inserir", vec![e], vec![])
            }
            _ => {
                let i = self.perto(frente, 1);
                let e = self.lista.swap_remove(i);
                ("apagar", vec![], vec![e["id"].as_str().expect("id").to_owned()])
            }
        }
    }
}

fn salvar_png(leitor: &ShmReader, caminho: &std::path::Path) {
    let mut px = Vec::new();
    if leitor.read_into(&mut px).header.is_none() {
        eprintln!("sem quadro para salvar em {}", caminho.display());
        return;
    }
    let g = leitor.geometry();
    let png = render_post::encode_png_srgb_with_alpha(g.width, g.height, &px, false).expect("png");
    std::fs::write(caminho, png).expect("gravar png");
}

/// Parede de 6 × 0,2 × 3 m, com o primeiro material opaco da cena.
fn parede(material: &str) -> Value {
    let (x, y, z) = (3.0, 0.1, 3.0);
    let positions = [-x, -y, 0.0, x, -y, 0.0, x, y, 0.0, -x, y, 0.0, -x, -y, z, x, -y, z, x, y, z, -x, y, z];
    let indices = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
    json!({
        "id": "parede_estresse", "kind": "wall", "visible": true, "materialIds": [material],
        "transform": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        "mesh": { "hash": "rotulo_malha_da_parede", "vertexCount": 8, "indexCount": 36, "topology": "triangles",
                  "positions": positions.to_vec(), "indices": indices.to_vec() }
    })
}

fn hashes_reais(snapshot: Value) -> Value {
    let mut troca: Vec<(String, String)> = Vec::new();
    for e in snapshot["entities"].as_array().expect("entidades") {
        if e["mesh"]["positions"].as_array().is_some_and(|p| !p.is_empty()) {
            let m: SceneMesh = serde_json::from_value(e["mesh"].clone()).expect("malha");
            troca.push((m.hash.clone(), mesh_hash(&m.parts())));
        }
    }
    let mut texto = serde_json::to_string(&snapshot).expect("serializar");
    for (de, para) in &troca {
        texto = texto.replace(de.as_str(), para);
    }
    let mut saida: Value = serde_json::from_str(&texto).expect("JSON");
    // Quem leva os arrays é a dona da malha (`shared: false`); o gerador marca todas como `shared`.
    for e in saida["entities"].as_array_mut().expect("entidades") {
        if e["mesh"]["positions"].as_array().is_some_and(|p| !p.is_empty()) {
            e["mesh"]["shared"] = json!(false);
        }
    }
    // Como o app: materializa cada textura do catálogo (arquivo dentro de uma raiz + BLAKE3 real).
    let raizes = texture_roots_from_env();
    assert!(!raizes.is_empty(), "defina HESTIA_TEXTURE_ROOTS=<repo>/apps/web/public (sem isso a cena fica sem textura)");
    for t in saida["textures"].as_array_mut().expect("texturas") {
        let uri = t["uri"].as_str().expect("uri").to_owned();
        let bytes = raizes.iter().find_map(|r| std::fs::read(r.join(&uri)).ok()).unwrap_or_else(|| panic!("textura ausente: {uri}"));
        t["hash"] = json!(blake3_tagged(&bytes));
    }
    // O terreno do contrato é uma entidade `kind = terrain` com `meshHash` igual ao da malha.
    let mut hash_terreno = Value::Null;
    for e in saida["entities"].as_array_mut().expect("entidades") {
        if e["id"] == "TER-GRAMA" {
            e["kind"] = json!("terrain");
            hash_terreno = e["mesh"]["hash"].clone();
        }
    }
    saida["terrain"]["meshHash"] = hash_terreno;
    saida
}

pub fn main() -> i32 {
    let cena = PathBuf::from(arg("--vegetacao").expect("--vegetacao"));
    let saida = PathBuf::from(arg("--saida").expect("--saida"));
    std::fs::create_dir_all(&saida).expect("pasta de saída");
    let minutos: f64 = arg("--real-min").and_then(|v| v.parse().ok()).unwrap_or(5.0);
    let edicao_s: f64 = arg("--edicao-s").and_then(|v| v.parse().ok()).unwrap_or(3.0);
    let largura: u32 = arg("--largura").and_then(|v| v.parse().ok()).unwrap_or(1280);
    let altura: u32 = arg("--altura").and_then(|v| v.parse().ok()).unwrap_or(720);

    let t_abrir = Instant::now();
    let texto = std::fs::read_to_string(&cena).expect("cena");
    println!("carga: ler arquivo {:.0} ms ({:.1} MiB)", t_abrir.elapsed().as_secs_f64() * 1e3, texto.len() as f64 / 1048576.0);
    let t = Instant::now();
    let mut snapshot: Value = serde_json::from_str(&texto).expect("JSON");
    drop(texto);
    println!("carga: JSON → valor {:.0} ms", t.elapsed().as_secs_f64() * 1e3);
    let com_parede = std::env::args().any(|a| a == "--parede");
    if com_parede {
        let material = snapshot["materials"][0]["id"].clone();
        let p = parede(material.as_str().expect("material"));
        snapshot["entities"].as_array_mut().expect("entidades").push(p);
    }
    // O gerador grava hashes de rótulo; o caminho do app confere o BLAKE3 do conteúdo (`§5.1`).
    let t_h = Instant::now();
    snapshot = hashes_reais(snapshot);
    println!("preparo do roteiro (não conta como carga): hashes de malha {:.0} ms", t_h.elapsed().as_secs_f64() * 1e3);
    // `--especie-nova <material>`: conferência por imagem. A espécie que usa o material fica fora do
    // snapshot, entra por `scene.delta` e o quadro incremental é comparado com o de um grafo novo.
    let especie_nova = arg("--especie-nova");
    let mut retidas: Vec<Value> = Vec::new();
    if let Some(termo) = &especie_nova {
        let entidades = snapshot["entities"].as_array_mut().expect("entidades");
        let usa = |e: &Value| e["materialIds"].as_array().is_some_and(|m| m.iter().any(|id| id.as_str().is_some_and(|id| id.contains(termo.as_str()))));
        retidas = entidades.iter().filter(|e| usa(e)).cloned().collect();
        entidades.retain(|e| !usa(e));
        assert!(!retidas.is_empty(), "nenhuma planta usa {termo}");
    }
    // Vento ligado e animado na prévia (parado na conferência, para os quadros serem comparáveis).
    snapshot["overrides"]["__hestia_wind"]["params"]["windPreviewLive"] = json!(especie_nova.is_none());
    let camera: CoreCamera = serde_json::from_value(snapshot["camera"].clone()).expect("camera");
    let mut plantas = Plantas {
        lista: snapshot["entities"].as_array().expect("entidades").iter().filter(|e| e["kind"] == "vegetation").cloned().collect(),
        novas: 0,
        vez: 0,
        parede: snapshot["entities"].as_array().expect("entidades").iter().find(|e| e["id"] == "parede_estresse").cloned(),
    };
    let n_inicial = plantas.lista.len();

    let mut settings_json: Value = serde_json::from_str(include_str!("../../../../../tests/render/contract/fixtures/settings.default.json")).expect("settings");
    settings_json.as_object_mut().expect("objeto").remove("$schema");
    settings_json["atmosphere"]["timeOfDay"] = json!(15.2);
    let mut settings: WireSettings = serde_json::from_value(settings_json.clone()).expect("settings de fio");
    let mut settings_rev = 1_u32;
    let mut settings_class: Option<render_service::settings_class::SettingsClass> = None;
    let modo_aquecimento = std::env::args().any(|a| a == "--aquecimento");

    // Como o app: cria o segmento shm do tamanho da janela e a prévia se anexa a ele.
    let nome = format!("hestia-render-preview-{}-{:032x}", std::process::id(), 0x57e5_u64);
    let mut escritor = ShmWriter::create(&nome, Geometry::new(largura, altura).expect("geometria")).expect("shm");
    std::env::set_var("HESTIA_PREVIEW_SHM", &nome);
    std::env::set_var("HESTIA_PREVIEW", "shm");

    let t_carga = Instant::now();
    let t = Instant::now();
    let mut r = PreviewRenderer::open().expect("abrir prévia (GPU)");
    println!("carga: abrir prévia (dispositivo + grafo) {:.0} ms · canal {:?}", t.elapsed().as_secs_f64() * 1e3, r.channel());
    let mut leitor = ShmReader::attach(&nome).expect("leitor shm");
    let mut estado = SceneState::default();
    let mut canal = SceneChannel::desktop();
    let t = Instant::now();
    let m: Message = serde_json::from_value(json!({ "t": "scene.snapshot", "seq": 1, "snapshot": snapshot })).expect("mensagem");
    let resp = canal.on_json(m, &mut estado, 0).expect("snapshot");
    println!("carga: aplicar snapshot (decodificar + validar) {:.0} ms", t.elapsed().as_secs_f64() * 1e3);
    if !estado.has_snapshot() {
        println!("snapshot recusado: {resp:?}");
        return 2;
    }
    let ov = estado.take_snapshot_overrides();
    estado.set_overrides(ov);
    let t = Instant::now();
    let copia = estado.render_snapshot().expect("snapshot de render");
    println!(
        "carga: render_snapshot (cópia + hash de conteúdo) {:.0} ms · {} entidades · overrides {:?}",
        t.elapsed().as_secs_f64() * 1e3,
        copia.entities.len(),
        copia.overrides.keys().collect::<Vec<_>>()
    );
    drop(copia);

    let t0 = Instant::now();
    let mut rev_cam = 1_u32;
    let mut seq = 2_u32;
    let mut erros: Vec<String> = Vec::new();
    let mut reinicios = 0_u32;
    let tick = |r: &mut PreviewRenderer, estado: &SceneState, cam: &CoreCamera, rev_cam: u32, s: &WireSettings, srev: u32, sclass: Option<&render_service::settings_class::SettingsClass>| {
        r.tick(PreviewInput {
            now_ms: t0.elapsed().as_millis() as u64,
            timestamp_ns: t0.elapsed().as_nanos() as u64,
            scene: estado,
            camera: cam,
            camera_revision: rev_cam,
            settings: s,
            settings_revision: srev,
            settings_class: sclass,
            overrides: 0,
        })
    };

    if !retidas.is_empty() {
        // Câmera parada a 7 m de uma planta da espécie que ainda vai entrar.
        let alvo = retidas.iter().find(|e| e["kind"] == "vegetation").expect("instância retida");
        let (x, y) = (alvo["transform"][12].as_f64().expect("x") as f32, alvo["transform"][13].as_f64().expect("y") as f32);
        let mut cam = camera;
        (cam.position.x, cam.position.y, cam.position.z) = (x - 7.0, y - 2.0, 2.2);
        (cam.target.x, cam.target.y, cam.target.z) = (x, y, 2.0);
        let assentar = |r: &mut PreviewRenderer, leitor: &ShmReader, estado: &SceneState, nome: &str, segundos: u64| {
            let ini = Instant::now();
            while ini.elapsed() < Duration::from_secs(segundos) {
                tick(r, estado, &cam, 1, &settings, settings_rev, settings_class.as_ref()).expect("tique");
                std::thread::sleep(Duration::from_millis(5));
            }
            salvar_png(leitor, &saida.join(nome));
        };
        assentar(&mut r, &leitor, &estado, "1-sem-a-especie.png", 20);
        let rev = estado.revision() + 1;
        let msg = json!({ "t": "scene.delta", "seq": 2, "sceneRevision": rev, "upserts": retidas, "removes": [] });
        canal.on_json(serde_json::from_value(msg).expect("delta"), &mut estado, 0).expect("aplicar");
        assert_eq!(estado.revision(), rev, "delta não aplicado");
        assentar(&mut r, &leitor, &estado, "2-inserida-incremental.png", 10);
        drop(r);
        // Segmento novo: no antigo o leitor continua vendo o último quadro do renderizador fechado, e a
        // comparação sairia idêntica sem o grafo novo ter desenhado nada.
        let nome_novo = format!("hestia-render-preview-{}-{:032x}", std::process::id(), 0x57e6_u64);
        escritor = ShmWriter::create(&nome_novo, Geometry::new(largura, altura).expect("geometria")).expect("shm");
        std::env::set_var("HESTIA_PREVIEW_SHM", &nome_novo);
        r = PreviewRenderer::open().expect("reabrir prévia");
        leitor = ShmReader::attach(&nome_novo).expect("leitor shm");
        assentar(&mut r, &leitor, &estado, "3-mesma-cena-grafo-novo.png", 20);
        drop(r);
        drop(escritor);
        return 0;
    }

    // `--foto T1,T2`: câmera parada no ponto `T` do percurso; grava a prévia com 4, 30 e 240 quadros e
    // o traçado de caminhos da mesma cena e câmera (referência de cor), para conferência por imagem.
    if let Some(instantes) = arg("--foto") {
        for t_foto in instantes.split(',').filter_map(|v| v.parse::<f32>().ok()) {
            let (cam, _) = pose(&camera, t_foto);
            rev_cam += 1;
            let ini = Instant::now();
            let base = r.rendered();
            for alvo in [4_u64, 30, 240] {
                while r.rendered() - base < alvo && ini.elapsed() < Duration::from_secs(180) {
                    tick(&mut r, &estado, &cam, rev_cam, &settings, settings_rev, settings_class.as_ref()).expect("tique");
                    std::thread::sleep(Duration::from_millis(2));
                }
                salvar_png(&leitor, &saida.join(format!("previa-t{t_foto:.0}-q{alvo}.png")));
            }
        }
        if std::env::args().any(|a| a == "--sem-referencia") {
            return 0;
        }
        drop(r);
        drop(escritor);
        let mut cena_still = estado.render_snapshot().expect("snapshot de render");
        let mut core: render_core::settings::RenderSettings = serde_json::from_value(serde_json::to_value(&settings).expect("val")).expect("core");
        core.quality.ai_denoise = Some(true);
        let mut grafo = render_service::frame_graph::FrameGraph::new(largura, altura).expect("GPU");
        for t_foto in instantes.split(',').filter_map(|v| v.parse::<f32>().ok()) {
            cena_still.camera = pose(&camera, t_foto).0;
            for _ in 0..8 {
                grafo.run_frame(&cena_still, &cena_still.camera, &core).expect("quadro");
            }
            let mut progresso = |_: u32, _: u32| {};
            let mut opcoes = render_service::captura_blocos::TiledCaptureOptions {
                target_w: largura,
                target_h: altura,
                explicit_samples: Some(64),
                live: None,
                cancel: &|| false,
                stop: &|| false,
                deadline_at: None,
                on_progress: &mut progresso,
                run_final_oidn: true,
                base: None,
            };
            let q = grafo.run_tiled_capture(&cena_still, &cena_still.camera, &core, &mut opcoes).expect("captura").frame;
            let png = render_post::encode_png_srgb_with_alpha(q.width, q.height, &q.pixels, false).expect("png");
            std::fs::write(saida.join(format!("referencia-t{t_foto:.0}.png")), png).expect("gravar");
        }
        return 0;
    }

    // Primeiro quadro.
    let (cam0, _) = pose(&camera, 0.0);
    let t = Instant::now();
    let mut submetido_em = None;
    while r.rendered() == 0 {
        if let Err(e) = tick(&mut r, &estado, &cam0, rev_cam, &settings, settings_rev, settings_class.as_ref()) {
            println!("ERRO no primeiro quadro: {e}");
            return 2;
        }
        if submetido_em.is_none() {
            if let Some(p) = r.take_profile() {
                submetido_em = Some(t.elapsed().as_secs_f64() * 1e3);
                println!("carga: 1º tique com quadro (CPU) {:.0} ms · dentro de run_preview_frame {:.0} ms", t.elapsed().as_secs_f64() * 1e3, p.render_ms);
            }
        }
        std::thread::sleep(Duration::from_millis(1));
        assert!(t.elapsed() < Duration::from_secs(120), "sem primeiro quadro");
    }
    println!("carga: 1º quadro publicado {:.0} ms após o 1º tique", t.elapsed().as_secs_f64() * 1e3);
    println!("PRIMEIRO QUADRO: {:.0} ms desde abrir a prévia (sem leitura/parse do arquivo)", t_carga.elapsed().as_secs_f64() * 1e3);

    if modo_aquecimento {
        let fases: [(&str, Option<(&str, Value)>); 4] = [
            ("inicial", None),
            ("hora->10.5", Some(("hora", json!(10.5)))),
            ("nuvens->0.75", Some(("nuvens", json!(0.75)))),
            ("qualidade->high", Some(("qualidade", json!("high")))),
        ];
        let mut fila: VecDeque<Instant> = VecDeque::new();
        let mut vistos = r.rendered();
        let mut prox_pose = 0.0_f64;
        let mut prox_ed = 1.0_f64;
        let ini_aq = Instant::now();
        let mut lat_durante_todos: Vec<f64> = Vec::new();
        let mut lat_fora_todos: Vec<f64> = Vec::new();
        let mut warmup_pendente = false;
        let (mut cam, mut frente) = pose(&camera, 0.0);
        let _ = r.take_profile();
        for (nome_fase, mudanca) in fases {
            if let Some((qual, val)) = mudanca {
                let antes_core: render_core::settings::RenderSettings = serde_json::from_value(serde_json::to_value(&settings).expect("val")).expect("core");
                match qual {
                    "hora" => settings_json["atmosphere"]["timeOfDay"] = val,
                    "nuvens" => settings_json["atmosphere"]["clouds"]["density"] = val,
                    "qualidade" => settings_json["quality"]["capture"] = val,
                    _ => {}
                }
                settings = serde_json::from_value(settings_json.clone()).expect("settings de fio");
                let depois_core: render_core::settings::RenderSettings = serde_json::from_value(serde_json::to_value(&settings).expect("val")).expect("core");
                settings_class = Some(render_service::settings_class::classificar_settings(&antes_core, &depois_core));
                settings_rev += 1;
                warmup_pendente = true;
                println!("=== FASE {nome_fase} (settings_rev={settings_rev}, class={:?}) ===", settings_class.as_ref().map(|c| c.resumo()));
            } else {
                println!("=== FASE {nome_fase} ===");
            }
            let ini_fase = Instant::now();
            let mut pronto_em: Option<Instant> = None;
            let mut edicao: Option<(Edicao, bool)> = None;
            let mut lat_durante: Vec<f64> = Vec::new();
            let mut lat_fora: Vec<f64> = Vec::new();
            let mut viu_pendente = false;
            loop {
                let agora_s = ini_aq.elapsed().as_secs_f64();
                let fase_s = ini_fase.elapsed().as_secs_f64();
                if let Some(p) = pronto_em {
                    if p.elapsed() >= Duration::from_secs(5) {
                        break;
                    }
                } else if fase_s >= 60.0 {
                    break;
                }
                if agora_s >= prox_pose {
                    prox_pose = agora_s + 0.016;
                    (cam, frente) = pose(&camera, agora_s as f32);
                    rev_cam += 1;
                }
                if agora_s >= prox_ed && edicao.is_none() {
                    prox_ed = agora_s + 2.0;
                    let (tipo, upserts, removes) = plantas.proxima(&frente);
                    let inicio = Instant::now();
                    seq += 1;
                    let rev = estado.revision() + 1;
                    let msg = json!({ "t": "scene.delta", "seq": seq, "sceneRevision": rev, "upserts": upserts, "removes": removes });
                    canal.on_json(serde_json::from_value(msg).expect("delta"), &mut estado, 0).expect("aplicar");
                    if estado.revision() == rev {
                        edicao = Some((Edicao { inicio, tipo, alvo: None }, warmup_pendente));
                    }
                }
                tick(&mut r, &estado, &cam, rev_cam, &settings, settings_rev, settings_class.as_ref()).expect("tique");
                for e in r.take_warmup_events() {
                    let s = e.estado.como_str();
                    println!("  [aq {nome_fase}] t={agora_s:.2}s {s} ({} ms)", e.decorrido_ms);
                    match s {
                        "pendente" => {
                            warmup_pendente = true;
                            viu_pendente = true;
                            pronto_em = None;
                        }
                        "pronto" => {
                            warmup_pendente = false;
                            if viu_pendente || nome_fase == "inicial" {
                                pronto_em = Some(Instant::now());
                            }
                        }
                        "erro" | "cancelado" => {
                            warmup_pendente = false;
                        }
                        _ => {}
                    }
                }
                while vistos < r.rendered() {
                    vistos += 1;
                    let _ = fila.pop_front();
                    if edicao.as_ref().is_some_and(|(e, _)| e.alvo.is_some_and(|a| vistos >= a)) {
                        let (e, em_aq) = edicao.take().expect("edição");
                        let ms = e.inicio.elapsed().as_secs_f64() * 1e3;
                        if em_aq {
                            lat_durante.push(ms);
                            lat_durante_todos.push(ms);
                        } else {
                            lat_fora.push(ms);
                            lat_fora_todos.push(ms);
                        }
                        println!("  [ed {nome_fase}] t={agora_s:.2}s {} durante_aq={} {ms:.0} ms", e.tipo, em_aq);
                    }
                }
                if r.take_profile().is_some() {
                    fila.push_back(Instant::now());
                    while fila.len() > 3 {
                        fila.pop_front();
                    }
                    if let Some((e, _)) = edicao.as_mut() {
                        if e.alvo.is_none() {
                            e.alvo = Some(vistos + fila.len() as u64);
                        }
                    }
                }
                std::thread::sleep(Duration::from_millis(1));
            }
            println!(
                "RESUMO {nome_fase}: durante_aq n={} p50={:.0} p95={:.0} pior={:.0} ms · fora_aq n={} p50={:.0} p95={:.0} pior={:.0} ms",
                lat_durante.len(), pct(&lat_durante, 0.5), pct(&lat_durante, 0.95), pct(&lat_durante, 1.0),
                lat_fora.len(), pct(&lat_fora, 0.5), pct(&lat_fora, 0.95), pct(&lat_fora, 1.0),
            );
        }
        println!(
            "TOTAL AQUECIMENTO: durante_aq n={} p50={:.0} p95={:.0} pior={:.0} ms · fora_aq n={} p50={:.0} p95={:.0} pior={:.0} ms",
            lat_durante_todos.len(), pct(&lat_durante_todos, 0.5), pct(&lat_durante_todos, 0.95), pct(&lat_durante_todos, 1.0),
            lat_fora_todos.len(), pct(&lat_fora_todos, 0.5), pct(&lat_fora_todos, 0.95), pct(&lat_fora_todos, 1.0),
        );
        drop(r);
        drop(escritor);
        return 0;
    }

    let mem = |rotulo: &str| {
        let (v, g) = gpu_mem();
        let (rs, hw) = rss();
        println!("memória {rotulo}: VRAM {v:.0} MiB · GTT {g:.0} MiB · RSS {rs:.0} MiB · pico RSS {hw:.0} MiB");
        (v, g, rs, hw)
    };
    let mem_ini = mem("início");
    let mut pico = mem_ini;

    let ini = Instant::now();
    let total = minutos * 60.0;
    let mut janela = Janela::default();
    let mut tudo = Janela::default();
    let mut lat_tipo: Vec<(&'static str, f64)> = Vec::new();
    let mut apply_ms: Vec<f64> = Vec::new();
    let mut ultimo_quadro: Option<Instant> = None;
    let mut fila: VecDeque<Instant> = VecDeque::new();
    let mut submetidos = r.rendered();
    let mut vistos = r.rendered();
    let mut edicao: Option<Edicao> = None;
    let mut prox_edicao = edicao_s;
    let mut prox_janela = 30.0;
    let mut prox_pose = 0.0;
    let mut prox_mem = 0.0;
    let mut fotos = vec![0.93, 0.66, 0.38, 0.11].into_iter().map(|f| f * total).collect::<Vec<_>>();
    let mut n_foto = 0;
    let mut aquec = Vec::new();
    let (mut cam, mut frente) = pose(&camera, 0.0);
    let _ = r.take_profile();
    println!("| t (s) | quadros | fps | intervalo p50 | p95 | pior | envio→pronto p50 | p95 | tique p95 | pior | edições p50 | pior | VRAM MiB | RSS MiB | erros |");
    while ini.elapsed().as_secs_f64() < total {
        let agora_s = ini.elapsed().as_secs_f64();
        if agora_s >= prox_pose {
            prox_pose = agora_s + 0.016;
            (cam, frente) = pose(&camera, agora_s as f32);
            rev_cam += 1;
        }
        if agora_s >= prox_edicao && edicao.is_none() {
            prox_edicao += edicao_s;
            let (tipo, upserts, removes) = plantas.proxima(&frente);
            let inicio = Instant::now();
            seq += 1;
            let rev = estado.revision() + 1;
            let msg = json!({ "t": "scene.delta", "seq": seq, "sceneRevision": rev, "upserts": upserts, "removes": removes });
            let res = serde_json::from_value::<Message>(msg).map_err(|e| e.to_string()).and_then(|m| canal.on_json(m, &mut estado, 0).map_err(|e| format!("{e:?}")));
            apply_ms.push(inicio.elapsed().as_secs_f64() * 1e3);
            if let Err(e) = res {
                erros.push(format!("t={agora_s:.0}s delta {tipo}: {e}"));
            }
            if estado.revision() != rev {
                erros.push(format!("t={agora_s:.0}s delta {tipo} não aplicado (revisão {})", estado.revision()));
            } else {
                edicao = Some(Edicao { inicio, tipo, alvo: None });
            }
        }
        let t = Instant::now();
        let res = tick(&mut r, &estado, &cam, rev_cam, &settings, settings_rev, settings_class.as_ref());
        let tique_ms = t.elapsed().as_secs_f64() * 1e3;
        janela.ticks.push(tique_ms);
        if let Err(e) = res {
            erros.push(format!("t={agora_s:.0}s tique: {e}"));
            println!("ERRO t={agora_s:.0}s: {e}; reabrindo a prévia");
            reinicios += 1;
            drop(r);
            r = PreviewRenderer::open().expect("reabrir prévia");
            submetidos = 0;
            vistos = 0;
            fila.clear();
            ultimo_quadro = None;
            continue;
        }
        for e in r.take_warmup_events() {
            aquec.push((agora_s, e.estado.como_str(), e.decorrido_ms));
        }
        // Publicações primeiro (o `tick` publica o quadro anterior antes de submeter o novo).
        while vistos < r.rendered() {
            vistos += 1;
            let agora = Instant::now();
            if let Some(u) = ultimo_quadro {
                janela.intervalos.push(agora.duration_since(u).as_secs_f64() * 1e3);
            }
            ultimo_quadro = Some(agora);
            if let Some(s) = fila.pop_front() {
                janela.latencias.push(s.elapsed().as_secs_f64() * 1e3);
            }
            if edicao.as_ref().is_some_and(|e| e.alvo.is_some_and(|a| vistos >= a)) {
                let e = edicao.take().expect("edição");
                let ms = e.inicio.elapsed().as_secs_f64() * 1e3;
                janela.edicoes.push(ms);
                lat_tipo.push((e.tipo, ms));
            }
        }
        if r.take_profile().is_some() {
            submetidos += 1;
            fila.push_back(Instant::now());
            // O anel tem 3 posições: acima disso a contagem perdeu quadros descartados.
            while fila.len() > 3 {
                fila.pop_front();
                submetidos -= 1;
            }
            if let Some(e) = edicao.as_mut() {
                if e.alvo.is_none() {
                    e.alvo = Some(vistos + fila.len() as u64);
                }
            }
        }
        if agora_s >= prox_mem {
            prox_mem = agora_s + 2.0;
            let (v, g) = gpu_mem();
            let (rs, hw) = rss();
            pico = (pico.0.max(v), pico.1.max(g), pico.2.max(rs), pico.3.max(hw));
        }
        if fotos.last().is_some_and(|f| agora_s >= *f) {
            fotos.pop();
            n_foto += 1;
            salvar_png(&leitor, &saida.join(format!("quadro-{n_foto}-t{:03.0}s.png", agora_s)));
        }
        let fim = agora_s + 0.02 >= total;
        if agora_s >= prox_janela || fim {
            prox_janela += 30.0;
            let j = std::mem::take(&mut janela);
            let dur: f64 = j.intervalos.iter().sum::<f64>() / 1e3;
            println!(
                "| {agora_s:.0} | {} | {:.1} | {:.1} | {:.1} | {:.0} | {:.1} | {:.1} | {:.1} | {:.0} | {:.0} | {:.0} | {:.0} | {:.0} | {} |",
                j.intervalos.len(),
                j.intervalos.len() as f64 / dur.max(1e-9),
                pct(&j.intervalos, 0.5),
                pct(&j.intervalos, 0.95),
                pct(&j.intervalos, 1.0),
                pct(&j.latencias, 0.5),
                pct(&j.latencias, 0.95),
                pct(&j.ticks, 0.95),
                pct(&j.ticks, 1.0),
                pct(&j.edicoes, 0.5),
                pct(&j.edicoes, 1.0),
                gpu_mem().0,
                rss().0,
                erros.len()
            );
            tudo.intervalos.extend(j.intervalos);
            tudo.latencias.extend(j.latencias);
            tudo.ticks.extend(j.ticks);
            tudo.edicoes.extend(j.edicoes);
        }
        if fim {
            break;
        }
        std::thread::sleep(Duration::from_millis(1));
    }
    tudo.intervalos.extend(janela.intervalos);
    tudo.latencias.extend(janela.latencias);
    tudo.ticks.extend(janela.ticks);
    tudo.edicoes.extend(janela.edicoes);
    let mem_fim = mem("fim");
    pico = (pico.0.max(mem_fim.0), pico.1.max(mem_fim.1), pico.2.max(mem_fim.2), pico.3.max(mem_fim.3));
    println!("memória pico: VRAM {:.0} MiB · GTT {:.0} MiB · RSS {:.0} MiB (VmHWM {:.0})", pico.0, pico.1, pico.2, pico.3);
    println!(
        "TOTAL: {} quadros em {:.0} s · intervalo p50 {:.1} p95 {:.1} p99 {:.1} pior {:.0} ms · envio→pronto p50 {:.1} p95 {:.1} pior {:.0} · tique p50 {:.2} p95 {:.1} pior {:.0} ms · > 100 ms: {} intervalos",
        tudo.intervalos.len(),
        ini.elapsed().as_secs_f64(),
        pct(&tudo.intervalos, 0.5),
        pct(&tudo.intervalos, 0.95),
        pct(&tudo.intervalos, 0.99),
        pct(&tudo.intervalos, 1.0),
        pct(&tudo.latencias, 0.5),
        pct(&tudo.latencias, 0.95),
        pct(&tudo.latencias, 1.0),
        pct(&tudo.ticks, 0.5),
        pct(&tudo.ticks, 0.95),
        pct(&tudo.ticks, 1.0),
        tudo.intervalos.iter().filter(|x| **x > 100.0).count()
    );
    println!(
        "EDIÇÕES: {} refletidas · p50 {:.0} p95 {:.0} pior {:.0} ms · aplicar delta p50 {:.2} pior {:.2} ms",
        tudo.edicoes.len(),
        pct(&tudo.edicoes, 0.5),
        pct(&tudo.edicoes, 0.95),
        pct(&tudo.edicoes, 1.0),
        pct(&apply_ms, 0.5),
        pct(&apply_ms, 1.0)
    );
    for tipo in ["mover", "inserir", "apagar", "parede"] {
        let v: Vec<f64> = lat_tipo.iter().filter(|(t, _)| *t == tipo).map(|(_, m)| *m).collect();
        println!("  {tipo}: n {} · p50 {:.0} · pior {:.0} ms", v.len(), pct(&v, 0.5), pct(&v, 1.0));
    }
    println!("plantas: {n_inicial} no início, {} no fim · entidades no espelho {}", plantas.lista.len(), estado.mirror().entities.len());
    println!("aquecimento da captura em segundo plano (grafo de captura preparado pela prévia): {} eventos", aquec.len());
    for (t, estado, ms) in aquec.iter().take(12) {
        println!("  t={t:.1}s {estado} ({ms} ms)");
    }
    println!("textura lado máx. do plano de memória: {:?}", r.memoria_plano().map(|p| p.texturas_lado_max));
    println!("submetidos {submetidos} · publicados {} · falhas {} · reinícios {reinicios} · erros {}", r.rendered(), r.failed(), erros.len());
    for e in erros.iter().take(20) {
        println!("  {e}");
    }
    drop(r);
    drop(escritor);
    i32::from(reinicios > 0 || !erros.is_empty()) * 2
}
