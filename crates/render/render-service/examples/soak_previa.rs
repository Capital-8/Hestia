//! Teste de desempenho e estabilidade da prévia ao vivo, pelo mesmo `PreviewRenderer::tick` que a sessão do sidecar usa.
//!
//! Uso: `soak_previa PASTA... --cenario matriz|latencia|troca|soak [--secs 60] [--sky velho|camadas] [--fx on|off]
//! [--csv saida.csv] [--rapido]`. Cada PASTA tem `cena.json` (`{snapshot, camera}`) e `settings.json` (formato do exportador
//! diagnóstico `exportarCenaDeProjeto.diag.test.ts`). A primeira PASTA é a cena principal; `troca` usa a segunda.
//!
//! Medidas por trecho de movimento (orbitar, andar, girar): quadros apresentados por segundo, intervalo entre quadros
//! (mediana/p95/p99/máx), engasgos (> 50 ms), duração de cada `tick` (o que a thread da sessão fica presa) e, em
//! amostras periódicas, RSS do processo e VRAM/GTT (sysfs do amdgpu + fdinfo do próprio processo).

use render_core::Camera as CoreCamera;
use render_protocol::{Message, RenderSettings as WireSettings};
use render_service::preview_render::{PreviewInput, PreviewRenderer};
use render_service::scene_channel::SceneChannel;
use render_service::state::SceneState;
use serde_json::{json, Value};
use std::io::Write;
use std::path::PathBuf;
use std::time::{Duration, Instant};

struct Caso {
    snapshot: Value,
    camera: CoreCamera,
    settings: Value,
    centro: [f32; 3],
    raio: f32,
}

fn ler(p: &std::path::Path, n: &str) -> Value {
    serde_json::from_str(&std::fs::read_to_string(p.join(n)).unwrap()).unwrap()
}

fn carregar(pasta: &str) -> Caso {
    let p = PathBuf::from(pasta);
    let cena = ler(&p, "cena.json");
    let sj = ler(&p, "settings.json");
    let settings = sj.get("settings").cloned().unwrap_or(sj);
    let camera: CoreCamera = serde_json::from_value(cena["camera"].clone()).expect("camera");
    // Centro e raio da cena: caixa dos vértices (já em metros, Z para cima).
    let (mut mn, mut mx) = ([f32::MAX; 3], [f32::MIN; 3]);
    for e in cena["snapshot"]["entities"].as_array().unwrap() {
        if let Some(v) = e["mesh"]["positions"].as_array() {
            for t in v.chunks(3) {
                for k in 0..3 {
                    let x = t[k].as_f64().unwrap() as f32;
                    mn[k] = mn[k].min(x);
                    mx[k] = mx[k].max(x);
                }
            }
        }
    }
    let centro = [(mn[0] + mx[0]) / 2.0, (mn[1] + mx[1]) / 2.0, mn[2].max(0.0)];
    let raio = ((mx[0] - mn[0]).powi(2) + (mx[1] - mn[1]).powi(2)).sqrt() / 2.0;
    Caso {
        snapshot: cena["snapshot"].clone(),
        camera,
        settings,
        centro,
        raio,
    }
}

fn aplicar(estado: &mut SceneState, canal: &mut SceneChannel, caso: &Caso, seq: u32) {
    let m: Message = serde_json::from_value(json!({ "t": "scene.snapshot", "seq": seq, "snapshot": caso.snapshot })).expect("mensagem");
    canal.on_json(m, estado, 0).expect("aplicar cena");
}

fn ajustar(base: &Value, ceu: &str, fx: bool) -> WireSettings {
    let mut s = base.clone();
    s["atmosphere"]["clouds"]["style"] = if ceu == "camadas" { json!("layered") } else { Value::Null };
    if ceu != "camadas" {
        s["atmosphere"]["clouds"].as_object_mut().unwrap().remove("style");
    }
    s["photo"]["lensFlare"] = json!(if fx { 0.15 } else { 0.0 });
    if fx {
        s["photo"]["godRays"] = json!(0.8);
    } else {
        s["photo"].as_object_mut().unwrap().remove("godRays");
    }
    serde_json::from_value(s).expect("settings")
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Mov {
    Orbitar,
    Andar,
    Girar,
    Parado,
}

fn pose(caso: &Caso, mov: Mov, t: f32) -> CoreCamera {
    let mut c = caso.camera;
    let [cx, cy, cz] = caso.centro;
    match mov {
        Mov::Orbitar => {
            let a = t * 30f32.to_radians();
            let r = caso.raio * 1.4;
            c.position.x = cx + r * a.cos();
            c.position.y = cy + r * a.sin();
            c.position.z = cz + caso.raio * 0.5;
            c.target.x = cx;
            c.target.y = cy;
            c.target.z = cz + 1.0;
        }
        Mov::Andar => {
            let (rx, ry) = (caso.raio * 0.3, caso.raio * 0.25);
            let f = |t: f32| (cx + rx * (0.31 * t).sin(), cy + ry * (0.21 * t).sin());
            let (px, py) = f(t);
            let (qx, qy) = f(t + 0.5);
            c.position.x = px;
            c.position.y = py;
            c.position.z = cz + 1.6 + 0.03 * (6.0 * t).sin();
            c.target.x = qx;
            c.target.y = qy;
            c.target.z = cz + 1.6;
        }
        Mov::Girar => {
            let a = t * 60f32.to_radians();
            c.position.x = cx;
            c.position.y = cy;
            c.position.z = cz + 1.6;
            c.target.x = cx + 5.0 * a.cos();
            c.target.y = cy + 5.0 * a.sin();
            c.target.z = cz + 1.6;
        }
        Mov::Parado => {}
    }
    c
}

fn pct(v: &mut [f64], q: f64) -> f64 {
    if v.is_empty() {
        return 0.0;
    }
    v.sort_by(f64::total_cmp);
    v[((v.len() as f64 * q).ceil() as usize).saturating_sub(1).min(v.len() - 1)]
}

fn rss_mb() -> f64 {
    std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|s| {
            s.lines()
                .find(|l| l.starts_with("VmRSS"))
                .and_then(|l| l.split_whitespace().nth(1)?.parse::<f64>().ok())
        })
        .unwrap_or(0.0)
        / 1024.0
}

fn sysfs_mb(nome: &str) -> f64 {
    for card in ["card0", "card1", "card2"] {
        let p = format!("/sys/class/drm/{card}/device/{nome}");
        if let Some(b) = std::fs::read_to_string(&p).ok().and_then(|s| s.trim().parse::<f64>().ok()) {
            return b / 1048576.0;
        }
    }
    0.0
}

/// VRAM e GTT do próprio processo (fdinfo do DRM), em MiB.
fn fdinfo_mb() -> (f64, f64) {
    let (mut vram, mut gtt) = (0.0, 0.0);
    let mut vistos = std::collections::HashSet::new();
    if let Ok(rd) = std::fs::read_dir("/proc/self/fd") {
        for f in rd.flatten() {
            let n = f.file_name().to_string_lossy().to_string();
            let Ok(txt) = std::fs::read_to_string(format!("/proc/self/fdinfo/{n}")) else {
                continue;
            };
            if !txt.contains("drm-driver") {
                continue;
            }
            let id = txt.lines().find(|l| l.starts_with("drm-client-id")).map(|l| l.to_string()).unwrap_or(n);
            if !vistos.insert(id) {
                continue;
            }
            for l in txt.lines() {
                let kv = |l: &str| l.split_whitespace().nth(1).and_then(|x| x.parse::<f64>().ok()).unwrap_or(0.0) / 1024.0;
                if l.starts_with("drm-memory-vram") {
                    vram += kv(l);
                } else if l.starts_with("drm-memory-gtt") {
                    gtt += kv(l);
                }
            }
        }
    }
    (vram, gtt)
}

struct Amostrador {
    csv: Option<std::fs::File>,
    t0: Instant,
    ultimo: Instant,
    rotulo: String,
    pub serie: Vec<(f64, f64, f64, f64, f64, f64)>,
}

impl Amostrador {
    fn novo(csv: Option<String>) -> Self {
        let mut f = csv.map(|p| std::fs::File::create(p).unwrap());
        if let Some(f) = f.as_mut() {
            writeln!(f, "t_s,rotulo,rss_mb,vram_proc_mb,gtt_proc_mb,vram_placa_mb,gtt_placa_mb").unwrap();
        }
        Self {
            csv: f,
            t0: Instant::now(),
            ultimo: Instant::now() - Duration::from_secs(99),
            rotulo: String::new(),
            serie: vec![],
        }
    }
    fn tique(&mut self, cada: Duration) {
        if self.ultimo.elapsed() < cada {
            return;
        }
        self.agora();
    }
    fn agora(&mut self) {
        self.ultimo = Instant::now();
        let (vp, gp) = fdinfo_mb();
        let t = self.t0.elapsed().as_secs_f64();
        let m = (t, rss_mb(), vp, gp, sysfs_mb("mem_info_vram_used"), sysfs_mb("mem_info_gtt_used"));
        if let Some(f) = self.csv.as_mut() {
            writeln!(f, "{:.1},{},{:.1},{:.1},{:.1},{:.1},{:.1}", m.0, self.rotulo, m.1, m.2, m.3, m.4, m.5).unwrap();
        }
        self.serie.push(m);
    }
}

#[derive(Default)]
struct Metricas {
    intervalos: Vec<f64>,
    ticks: Vec<f64>,
    quadros: u64,
    secs: f64,
}

impl Metricas {
    fn imprimir(&mut self, nome: &str) {
        let engasgos = self.intervalos.iter().filter(|x| **x > 50.0).count();
        let tk50 = self.ticks.iter().filter(|x| **x > 50.0).count();
        let fps = self.quadros as f64 / self.secs.max(1e-9);
        let (i50, i95, i99, imax) = (
            pct(&mut self.intervalos.clone(), 0.5),
            pct(&mut self.intervalos.clone(), 0.95),
            pct(&mut self.intervalos.clone(), 0.99),
            pct(&mut self.intervalos.clone(), 1.0),
        );
        let (t50, t95, t99, tmax) = (
            pct(&mut self.ticks.clone(), 0.5),
            pct(&mut self.ticks.clone(), 0.95),
            pct(&mut self.ticks.clone(), 0.99),
            pct(&mut self.ticks.clone(), 1.0),
        );
        println!("| {nome} | {fps:.1} | {i50:.1} | {i95:.1} | {i99:.1} | {imax:.0} | {engasgos} | {t50:.2} | {t95:.2} | {t99:.2} | {tmax:.0} | {tk50} |");
    }
}

struct Sessao {
    r: PreviewRenderer,
    estado: SceneState,
    canal: SceneChannel,
    t0: Instant,
    rev_cam: u32,
    rev_set: u32,
    proximo_seq: u32,
}

impl Sessao {
    fn abrir(caso: &Caso) -> (Self, f64) {
        let t = Instant::now();
        let mut estado = SceneState::default();
        let mut canal = SceneChannel::desktop();
        aplicar(&mut estado, &mut canal, caso, 2);
        let r = PreviewRenderer::open().expect("abrir prévia (GPU)");
        let ms = t.elapsed().as_secs_f64() * 1000.0;
        (
            Self {
                r,
                estado,
                canal,
                t0: Instant::now(),
                rev_cam: 0,
                rev_set: 1,
                proximo_seq: 3,
            },
            ms,
        )
    }

    /// Um tique da prévia; devolve (houve quadro, duração do tique em ms).
    fn tique(&mut self, cam: &CoreCamera, set: &WireSettings) -> (bool, f64) {
        let now_ms = self.t0.elapsed().as_millis() as u64;
        let ini = Instant::now();
        let out = self
            .r
            .tick(PreviewInput {
                now_ms,
                timestamp_ns: self.t0.elapsed().as_nanos() as u64,
                scene: &self.estado,
                camera: cam,
                camera_revision: self.rev_cam,
                settings: set,
                settings_revision: self.rev_set,
                settings_class: None,
                overrides: 0,
            })
            .expect("tick");
        (out.is_some(), ini.elapsed().as_secs_f64() * 1000.0)
    }
}

/// Roda `secs` segundos de `mov` com a pose enviada a cada 16 ms; acumula em `m`.
// Passo de um roteiro de medição: cada parâmetro é um eixo independente do ensaio.
#[allow(clippy::too_many_arguments)]
fn trecho(s: &mut Sessao, caso: &Caso, set: &WireSettings, mov: Mov, secs: f64, m: &mut Metricas, am: &mut Amostrador, cada: Duration) {
    let ini = Instant::now();
    let mut prox_pose = Instant::now();
    let mut ultimo_quadro: Option<Instant> = None;
    let mut cam = pose(caso, mov, 0.0);
    let mut n0 = m.quadros;
    let mut serie = std::env::var("HESTIA_SERIE")
        .ok()
        .and_then(|p| std::fs::OpenOptions::new().create(true).append(true).open(p).ok());
    while ini.elapsed().as_secs_f64() < secs {
        if Instant::now() >= prox_pose {
            prox_pose += Duration::from_millis(16);
            if prox_pose < Instant::now() {
                prox_pose = Instant::now() + Duration::from_millis(16);
            }
            if mov != Mov::Parado {
                cam = pose(caso, mov, ini.elapsed().as_secs_f32());
                s.rev_cam += 1;
            }
        }
        let (quadro, ms) = s.tique(&cam, set);
        m.ticks.push(ms);
        if quadro {
            let agora = Instant::now();
            if let Some(u) = ultimo_quadro {
                m.intervalos.push((agora - u).as_secs_f64() * 1000.0);
                if let Some(f) = serie.as_mut() {
                    let _ = writeln!(f, "{:.1} {:.1}", ini.elapsed().as_secs_f64() * 1000.0, (agora - u).as_secs_f64() * 1000.0);
                }
            }
            ultimo_quadro = Some(agora);
            m.quadros += 1;
        }
        am.tique(cada);
        std::thread::sleep(Duration::from_micros(500));
    }
    m.secs += ini.elapsed().as_secs_f64();
    let _ = &mut n0;
}

fn aquecer(s: &mut Sessao, caso: &Caso, set: &WireSettings, secs: f64) {
    let cam = pose(caso, Mov::Parado, 0.0);
    let t = Instant::now();
    while t.elapsed().as_secs_f64() < secs {
        s.tique(&cam, set);
        std::thread::sleep(Duration::from_millis(2));
    }
}

fn cabecalho() {
    println!("| trecho | quadros/s | intervalo p50 ms | p95 | p99 | máx | engasgos >50 ms | tique p50 ms | p95 | p99 | máx | tiques >50 ms |");
    println!("|---|---|---|---|---|---|---|---|---|---|---|---|");
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let pastas: Vec<&String> = a.iter().skip(1).take_while(|x| !x.starts_with("--")).collect();
    let opt = |n: &str| a.iter().position(|x| x == n).and_then(|i| a.get(i + 1)).cloned();
    let cenario = opt("--cenario").unwrap_or_else(|| "matriz".into());
    let secs: f64 = opt("--secs").map(|v| v.parse().unwrap()).unwrap_or(20.0);
    let caso = carregar(pastas[0]);
    let mut am = Amostrador::novo(opt("--csv"));
    am.agora();
    println!(
        "# cenário {cenario}, cena {} ({} entidades), centro {:?} raio {:.1}",
        pastas[0],
        caso.snapshot["entities"].as_array().unwrap().len(),
        caso.centro,
        caso.raio
    );

    match cenario.as_str() {
        "matriz" => {
            cabecalho();
            let rapido = a.iter().any(|x| x == "--rapido");
            for ceu in ["velho", "camadas"] {
                for fx in [false, true] {
                    if rapido && (ceu != "velho" || fx) {
                        continue;
                    }
                    let set = ajustar(&caso.settings, ceu, fx);
                    let (mut s, abrir_ms) = Sessao::abrir(&caso);
                    am.rotulo = format!("{ceu}/fx{}", fx as u8);
                    aquecer(&mut s, &caso, &set, 4.0);
                    for mov in if rapido {
                        vec![Mov::Orbitar, Mov::Andar]
                    } else {
                        vec![Mov::Orbitar, Mov::Andar, Mov::Girar, Mov::Parado]
                    } {
                        let mut m = Metricas::default();
                        trecho(&mut s, &caso, &set, mov, secs, &mut m, &mut am, Duration::from_secs(2));
                        m.imprimir(&format!("céu {ceu}, fx {}, {:?}", if fx { "sim" } else { "não" }, mov));
                    }
                    eprintln!("abrir {ceu}/fx{} = {abrir_ms:.0} ms", fx as u8);
                    drop(s);
                    am.agora();
                }
            }
        }
        "latencia" => {
            let set = ajustar(
                &caso.settings,
                opt("--sky").as_deref().unwrap_or("camadas"),
                opt("--fx").as_deref() == Some("on"),
            );
            let (mut s, _) = Sessao::abrir(&caso);
            aquecer(&mut s, &caso, &set, 5.0);
            let mut lat = Vec::new();
            let mut sem_resposta = 0;
            for i in 0..60 {
                // repouso: drena e deixa estabilizar; guarda o último quadro parado
                let cam0 = pose(&caso, Mov::Parado, 0.0);
                let t = Instant::now();
                let mut ref_q: Option<Vec<u8>> = None;
                while t.elapsed().as_millis() < 1500 {
                    s.tique(&cam0, &set);
                    std::thread::sleep(Duration::from_millis(2));
                }
                // coleta dois quadros parados consecutivos para o ruído de repouso
                let t = Instant::now();
                let mut dif_repouso = 0.0f64;
                while t.elapsed().as_millis() < 400 {
                    let now_ms = s.t0.elapsed().as_millis() as u64;
                    let out =
                        s.r.tick(PreviewInput {
                            now_ms,
                            timestamp_ns: 0,
                            scene: &s.estado,
                            camera: &cam0,
                            camera_revision: s.rev_cam,
                            settings: &set,
                            settings_revision: s.rev_set,
                            settings_class: None,
                            overrides: 0,
                        })
                        .unwrap();
                    if let Some(b) = out {
                        if let Some(r) = &ref_q {
                            dif_repouso = dif_repouso.max(dif(r, &b));
                        }
                        ref_q = Some(b);
                    }
                    std::thread::sleep(Duration::from_millis(2));
                }
                let ref_q = ref_q.expect("quadro parado");
                // salto de pose de 8 graus de giro, enviado numa fase aleatória da grade de 16 ms
                std::thread::sleep(Duration::from_micros(((i * 2711) % 16000) as u64));
                let mut cam1 = cam0;
                let (dx, dy) = (cam1.target.x - cam1.position.x, cam1.target.y - cam1.position.y);
                let g = 8f32.to_radians();
                cam1.target.x = cam1.position.x + dx * g.cos() - dy * g.sin();
                cam1.target.y = cam1.position.y + dx * g.sin() + dy * g.cos();
                s.rev_cam += 1;
                let envio = Instant::now();
                let mut achou = None;
                while envio.elapsed().as_millis() < 1000 {
                    let now_ms = s.t0.elapsed().as_millis() as u64;
                    let out =
                        s.r.tick(PreviewInput {
                            now_ms,
                            timestamp_ns: 0,
                            scene: &s.estado,
                            camera: &cam1,
                            camera_revision: s.rev_cam,
                            settings: &set,
                            settings_revision: s.rev_set,
                            settings_class: None,
                            overrides: 0,
                        })
                        .unwrap();
                    if let Some(b) = out {
                        if dif(&ref_q, &b) > (dif_repouso * 4.0).max(0.5) {
                            achou = Some(envio.elapsed().as_secs_f64() * 1000.0);
                            break;
                        }
                    }
                    std::thread::sleep(Duration::from_micros(500));
                }
                match achou {
                    Some(ms) => lat.push(ms),
                    None => sem_resposta += 1,
                }
                am.tique(Duration::from_secs(5));
            }
            println!(
                "latência pose→quadro com a mudança visível (n={}, sem resposta {sem_resposta}): p50 {:.1} ms  p95 {:.1} ms  máx {:.1} ms  mín {:.1} ms",
                lat.len(),
                pct(&mut lat.clone(), 0.5),
                pct(&mut lat.clone(), 0.95),
                pct(&mut lat.clone(), 1.0),
                pct(&mut lat.clone(), 0.0)
            );
        }
        "troca" => {
            let outra = carregar(pastas.get(1).expect("segunda pasta"));
            let set = ajustar(&caso.settings, "camadas", false);
            let set2 = ajustar(&outra.settings, "camadas", false);
            // reinício de sessão: fecha e reabre N vezes
            println!("## reinício de sessão (fechar e reabrir, tempo até o 1º quadro)");
            let mut aber = Vec::new();
            let mut primeiro = Vec::new();
            for i in 0..12 {
                let t = Instant::now();
                let (mut s, a_ms) = Sessao::abrir(&caso);
                let cam = pose(&caso, Mov::Orbitar, 0.0);
                let mut maxtick = 0.0f64;
                let mut t1 = None;
                while t.elapsed().as_secs_f64() < 6.0 && t1.is_none() {
                    let (q, ms) = s.tique(&cam, &set);
                    maxtick = maxtick.max(ms);
                    if q {
                        t1 = Some(t.elapsed().as_secs_f64() * 1000.0);
                    }
                    std::thread::sleep(Duration::from_millis(1));
                }
                println!(
                    "- reinício {i}: abrir {a_ms:.0} ms, 1º quadro {:.0} ms, maior tique {maxtick:.0} ms",
                    t1.unwrap_or(-1.0)
                );
                aber.push(a_ms);
                primeiro.push(t1.unwrap_or(-1.0));
                aquecer(&mut s, &caso, &set, 3.0);
                drop(s);
                am.rotulo = format!("reinicio{i}");
                am.agora();
            }
            println!(
                "abrir p50 {:.0} ms; 1º quadro p50 {:.0} ms p95 {:.0} ms",
                pct(&mut aber, 0.5),
                pct(&mut primeiro.clone(), 0.5),
                pct(&mut primeiro, 0.95)
            );
            // troca de projeto/vista na mesma sessão: A → B → A, e saltos de câmera (vistas)
            println!("## troca de projeto e de vista na mesma sessão");
            let (mut s, _) = Sessao::abrir(&caso);
            aquecer(&mut s, &caso, &set, 4.0);
            for (i, (c, st)) in [(&outra, &set2), (&caso, &set), (&outra, &set2), (&caso, &set)].into_iter().enumerate() {
                let t = Instant::now();
                aplicar(&mut s.estado, &mut s.canal, c, s.proximo_seq);
                s.proximo_seq += 1;
                s.rev_set += 1;
                let apl = t.elapsed().as_secs_f64() * 1000.0;
                let cam = pose(c, Mov::Orbitar, 0.0);
                s.rev_cam += 1;
                let (mut maxtick, mut primeiro_q, mut qs, mut ult) = (0.0f64, None, 0u32, Instant::now());
                let mut maxint = 0.0f64;
                let t = Instant::now();
                while t.elapsed().as_secs_f64() < 4.0 {
                    let (q, ms) = s.tique(&cam, st);
                    maxtick = maxtick.max(ms);
                    if q {
                        let n = Instant::now();
                        if qs > 0 {
                            maxint = maxint.max((n - ult).as_secs_f64() * 1000.0);
                        }
                        ult = n;
                        qs += 1;
                        primeiro_q.get_or_insert(t.elapsed().as_secs_f64() * 1000.0);
                    }
                    std::thread::sleep(Duration::from_millis(1));
                }
                println!("- troca de projeto {i}: aplicar cena {apl:.0} ms, 1º quadro novo {:.0} ms, maior tique {maxtick:.0} ms, maior intervalo {maxint:.0} ms, quadros em 4 s {qs}", primeiro_q.unwrap_or(-1.0));
                am.rotulo = format!("troca{i}");
                am.agora();
            }
            // saltos de vista (câmera) entre 6 poses distantes
            let mut m = Metricas::default();
            let set_v = ajustar(&caso.settings, "camadas", false);
            let mut maxs = Vec::new();
            for i in 0..30 {
                let mov = [Mov::Orbitar, Mov::Andar, Mov::Girar][i % 3];
                let cam = pose(&caso, mov, 3.0 + 7.0 * i as f32);
                s.rev_cam += 1;
                let t = Instant::now();
                let mut max_tick = 0.0f64;
                let mut visto = false;
                while t.elapsed().as_millis() < 800 {
                    let (q, ms) = s.tique(&cam, &set_v);
                    max_tick = max_tick.max(ms);
                    if q && !visto {
                        visto = true;
                        maxs.push(t.elapsed().as_secs_f64() * 1000.0);
                    }
                    std::thread::sleep(Duration::from_millis(1));
                }
                m.ticks.push(max_tick);
            }
            println!(
                "salto de vista (30 saltos): 1º quadro p50 {:.0} ms p95 {:.0} ms máx {:.0} ms; maior tique p50 {:.0} ms máx {:.0} ms",
                pct(&mut maxs.clone(), 0.5),
                pct(&mut maxs.clone(), 0.95),
                pct(&mut maxs, 1.0),
                pct(&mut m.ticks.clone(), 0.5),
                pct(&mut m.ticks, 1.0)
            );
        }
        "primeiro" => {
            // Tempo até o 1º quadro de uma sessão nova (abrir + cena + 1º quadro), com erros do tique à vista.
            let set = ajustar(&caso.settings, "camadas", false);
            for i in 0..3 {
                let t = Instant::now();
                let (mut s, a_ms) = Sessao::abrir(&caso);
                let cam = pose(&caso, Mov::Orbitar, 0.0);
                s.rev_cam += 1;
                let (mut erros, mut ultimo_erro, mut primeiro, mut ticks) = (0u32, String::new(), None, 0u32);
                while t.elapsed().as_secs_f64() < 90.0 && primeiro.is_none() {
                    let now_ms = s.t0.elapsed().as_millis() as u64;
                    match s.r.tick(PreviewInput {
                        now_ms,
                        timestamp_ns: 0,
                        scene: &s.estado,
                        camera: &cam,
                        camera_revision: s.rev_cam,
                        settings: &set,
                        settings_revision: s.rev_set,
                        settings_class: None,
                        overrides: 0,
                    }) {
                        Ok(Some(_)) => primeiro = Some(t.elapsed().as_secs_f64() * 1000.0),
                        Ok(None) => {}
                        Err(e) => {
                            erros += 1;
                            ultimo_erro = e;
                        }
                    }
                    ticks += 1;
                    std::thread::sleep(Duration::from_millis(1));
                }
                println!(
                    "- sessão {i}: abrir+cena {a_ms:.0} ms, 1º quadro {} ms, tiques {ticks}, erros {erros} {ultimo_erro}",
                    primeiro.map_or(-1.0, |x| x.round())
                );
                drop(s);
                am.agora();
            }
        }
        "soak" => {
            let total: f64 = opt("--secs").map(|v| v.parse().unwrap()).unwrap_or(600.0);
            let set = ajustar(
                &caso.settings,
                opt("--sky").as_deref().unwrap_or("camadas"),
                opt("--fx").as_deref() != Some("off"),
            );
            let (mut s, _) = Sessao::abrir(&caso);
            aquecer(&mut s, &caso, &set, 5.0);
            am.rotulo = "soak".into();
            am.agora();
            cabecalho();
            let ini = Instant::now();
            let mut ciclo = 0;
            let mut ultima_troca = Instant::now();
            let mut janelas: Vec<(f64, Metricas)> = vec![];
            while ini.elapsed().as_secs_f64() < total {
                for (mov, d) in [(Mov::Orbitar, 20.0), (Mov::Andar, 20.0), (Mov::Girar, 20.0), (Mov::Parado, 5.0)] {
                    let mut m = Metricas::default();
                    trecho(&mut s, &caso, &set, mov, d, &mut m, &mut am, Duration::from_secs(3));
                    m.imprimir(&format!("t={:.0}s {:?}", ini.elapsed().as_secs_f64(), mov));
                    janelas.push((ini.elapsed().as_secs_f64(), m));
                    if ini.elapsed().as_secs_f64() >= total {
                        break;
                    }
                }
                ciclo += 1;
                if ultima_troca.elapsed().as_secs() >= 120 {
                    aplicar(&mut s.estado, &mut s.canal, &caso, s.proximo_seq);
                    s.proximo_seq += 1;
                    s.rev_set += 1;
                    ultima_troca = Instant::now();
                }
            }
            let _ = ciclo;
        }
        _ => panic!("cenário desconhecido"),
    }
    am.agora();
    // resumo de memória
    if let (Some(p), Some(u)) = (am.serie.get(1).or(am.serie.first()), am.serie.last()) {
        println!(
            "memória: início RSS {:.0} MB, VRAM proc {:.0} MB, VRAM placa {:.0} MB → fim RSS {:.0} MB, VRAM proc {:.0} MB, VRAM placa {:.0} MB",
            p.1, p.2, p.4, u.1, u.2, u.4
        );
    }
}

/// Diferença média absoluta por byte (0..255) entre dois quadros `ws` de mesmo tamanho (ignora o cabeçalho).
fn dif(a: &[u8], b: &[u8]) -> f64 {
    let n = a.len().min(b.len());
    if n < 64 {
        return 0.0;
    }
    let passo = 7;
    let (mut soma, mut k) = (0u64, 0u64);
    let mut i = 64;
    while i < n {
        soma += (a[i] as i32 - b[i] as i32).unsigned_abs() as u64;
        k += 1;
        i += passo;
    }
    soma as f64 / k.max(1) as f64
}
