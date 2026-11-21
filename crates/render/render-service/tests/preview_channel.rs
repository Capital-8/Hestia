//! Integração do canal de prévia da F1.9 (`ARQUITETURA-RUST §3.8`, `DECISOES-TECNICAS-F1 §3.6`).
//!
//! Cobre os critérios que não dependem de GPU/raster: `F1-S3` (zero byte no WebSocket no canal
//! shm), `F1-S4` (nenhum segmento órfão), `F1-S5` (segmento inválido recusado antes do `mmap` e
//! fallback anunciado), `F1-S7` (mesmo frame nos dois transportes) e a estabilidade de 10 min
//! (`F1-S1`, marcada `#[ignore]` porque dura 10 minutos).
//!
//! O benchmark A×C (`F1-S2`) é o exemplo `examples/preview_spike.rs`; o relatório está em
//! `docs/render/reviews/F1.9-RELATORIO-PREVIA.md`.
#![cfg(unix)]

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use render_protocol::PreviewChannel;
use render_service::preview::header::Geometry;
use render_service::preview::shm::{self as shm_impl, ShmReader, ShmWriter};
use render_service::preview::{plan, ws, Frame, Sink};

fn dir(nome: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("hestia-preview-it-{}-{nome}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("diretório de teste");
    dir
}

fn nome(sufixo: u32) -> String {
    format!("hestia-render-preview-{}-{:032x}", std::process::id(), sufixo)
}

fn pixels(geometry: Geometry, seed: u8) -> Vec<u8> {
    let mut pixels = vec![0u8; geometry.tight_bytes()];
    for (i, byte) in pixels.iter_mut().enumerate() {
        *byte = seed.wrapping_add((i % 253) as u8);
    }
    pixels
}

/// `F1-S3`: no canal shm, **zero** byte de prévia no WebSocket; o leitor recebe o frame.
#[test]
fn f1_s3_shm_nao_escreve_pixels_no_websocket() {
    let dir = dir("s3");
    let geometry = Geometry::new(64, 8).expect("geometria");
    let name = nome(1);
    let writer = ShmWriter::create_in(&dir, &name, geometry).expect("segmento");
    let sink = Sink::shm(writer);
    let frame_pixels = pixels(geometry, 7);
    let frame = Frame::new(geometry, &frame_pixels).expect("frame");

    for i in 0..10 {
        let publicado = sink.publish(&frame, i);
        assert_eq!(publicado.channel, PreviewChannel::Shm);
        assert_eq!(publicado.frame_id, Some(i + 1));
    }
    assert!(sink.take_ws_frame().is_none(), "nada de prévia na fila do WebSocket");
    let stats = sink.stats();
    assert_eq!(stats.ws_preview_bytes, 0, "F1-S3: ws_preview_bytes == 0");
    assert_eq!(stats.published, 10);
    assert_eq!(stats.tearing, 0);
    assert_eq!(stats.fallback, None);
}

/// `F1-S4`: depois do primeiro frame o nome já foi removido; um "crash" (segmento vazado) não deixa
/// `hestia-render-preview-*` para trás. Reabrir com nome novo funciona.
#[test]
fn f1_s4_crash_depois_do_primeiro_frame_nao_deixa_segmento() {
    let dir = dir("s4");
    let geometry = Geometry::new(32, 4).expect("geometria");
    let name = nome(2);
    let writer = ShmWriter::create_in(&dir, &name, geometry).expect("segmento");
    let frame_pixels = pixels(geometry, 1);
    writer.publish(&Frame::new(geometry, &frame_pixels).expect("frame"), 1).expect("publica");
    // Equivale a SIGKILL: o `Drop` nunca roda, mas o nome já saiu no primeiro frame.
    std::mem::forget(writer);
    assert!(!shm_impl::caminho(&dir, &name).exists(), "nenhum nome remanescente");
    let restantes: Vec<_> = std::fs::read_dir(&dir)
        .expect("dir")
        .filter_map(Result::ok)
        .filter(|entrada| entrada.file_name().to_string_lossy().starts_with("hestia-render-preview-"))
        .collect();
    assert!(restantes.is_empty(), "sem órfão: {restantes:?}");

    // Reabrir com nome novo funciona (o segmento antigo não bloqueia nada).
    let novo = nome(3);
    let _writer = ShmWriter::create_in(&dir, &novo, geometry).expect("nome novo");
    assert!(shm_impl::caminho(&dir, &novo).exists());
}

/// `F1-S5`: tamanho errado, magic errado e permissão frouxa são recusados **antes** do `mmap`, sem
/// panic, e o sink cai para `ws` com `stats.preview_fallback = "shm_invalid"`.
#[test]
fn f1_s5_segmento_invalido_recusa_antes_do_mmap_e_cai_para_ws() {
    let dir = dir("s5");
    let geometry = Geometry::new(32, 4).expect("geometria");
    let frame_pixels = pixels(geometry, 2);
    let frame = Frame::new(geometry, &frame_pixels).expect("frame");

    // Nome fora do padrão: `plan` anuncia `ws` (ALTO-2) e o sink entrega pelo ws.
    let plano = plan(false, Some("outro-nome"));
    assert_eq!(plano.channel, PreviewChannel::Ws, "ALTO-2: plan não pode devolver none");
    assert!(plano.shm.is_none());
    let sink = Sink::init(false, Some("outro-nome"), geometry);
    assert_eq!(sink.channel(), PreviewChannel::Ws);
    assert_eq!(sink.stats().fallback, Some("shm_invalid"));
    assert_eq!(sink.stats().detail, Some("bad_name"));
    let publicado = sink.publish(&frame, 1);
    assert_eq!(publicado.channel, PreviewChannel::Ws);
    assert!(sink.take_ws_frame().is_some(), "o fallback entrega o mesmo frame por ws");

    // Ainda pelo caminho direto (`Sink::open`), a recusa acontece sem tocar em `/dev/shm`.
    let direto = Sink::open(PreviewChannel::Shm, Some("outro-nome"), geometry);
    assert_eq!(direto.channel(), PreviewChannel::Ws);
    assert_eq!(direto.stats().detail, Some("bad_name"));

    use std::os::unix::fs::PermissionsExt;

    // Tamanho errado: `Sink::open_in` valida antes do `mmap` e cai para ws com detalhe.
    let name = nome(4);
    let caminho = shm_impl::caminho(&dir, &name);
    let mut cabecalho = [0u8; 256];
    render_service::preview::header::Header::new(geometry)
        .encode(&mut cabecalho)
        .expect("cabeçalho");
    std::fs::write(&caminho, cabecalho).expect("arquivo curto");
    std::fs::set_permissions(&caminho, std::fs::Permissions::from_mode(0o600)).expect("0600");
    let curto = Sink::open_in(&dir, PreviewChannel::Shm, Some(&name), geometry);
    assert_eq!(curto.channel(), PreviewChannel::Ws);
    assert_eq!(curto.stats().detail, Some("bad_size"));
    let erro = ShmReader::attach_in(&dir, &name).expect_err("tamanho errado");
    assert_eq!(erro, render_service::preview::ShmError::Size);

    // Magic errado: mesmo caminho, detalhe `bad_magic`.
    let name = nome(20);
    let caminho = shm_impl::caminho(&dir, &name);
    let mut bytes = vec![0u8; geometry.segment_bytes()];
    render_service::preview::header::Header::new(geometry)
        .encode(&mut bytes[..256])
        .expect("cabeçalho");
    bytes[0] = b'X';
    std::fs::write(&caminho, bytes).expect("segmento com magic ruim");
    std::fs::set_permissions(&caminho, std::fs::Permissions::from_mode(0o600)).expect("0600");
    let magic = Sink::open_in(&dir, PreviewChannel::Shm, Some(&name), geometry);
    assert_eq!(magic.channel(), PreviewChannel::Ws);
    assert_eq!(magic.stats().detail, Some("bad_magic"));

    // Permissão frouxa: recusa pelo sink e pelo leitor.
    let name = nome(5);
    let writer = ShmWriter::create_in(&dir, &name, geometry).expect("segmento");
    std::fs::set_permissions(shm_impl::caminho(&dir, &name), std::fs::Permissions::from_mode(0o644)).expect("0644");
    let frouxo = Sink::open_in(&dir, PreviewChannel::Shm, Some(&name), geometry);
    assert_eq!(frouxo.channel(), PreviewChannel::Ws);
    assert_eq!(frouxo.stats().detail, Some("bad_permission"));
    drop(frouxo);
    let erro = ShmReader::attach_in(&dir, &name).expect_err("permissão frouxa");
    assert_eq!(erro, render_service::preview::ShmError::Permission);
    drop(writer);
}

/// `F1-S7`: o mesmo frame (mesmo readback) sai byte-a-byte igual no shm e no ws — só o transporte
/// muda; a UI não muda de estado.
#[test]
fn f1_s7_mesmo_frame_nos_dois_transportes() {
    let dir = dir("s7");
    let geometry = Geometry::new(100, 3).expect("geometria com padding"); // stride 256 → 512? não: 400→512
    assert_eq!(geometry.stride(), 512);
    let name = nome(6);
    let writer = ShmWriter::create_in(&dir, &name, geometry).expect("segmento");
    let reader = ShmReader::attach_in(&dir, &name).expect("attach");
    let frame_pixels = pixels(geometry, 33);
    let frame = Frame::new(geometry, &frame_pixels).expect("frame");
    writer.publish(&frame, 42).expect("publica");

    let mut do_shm = Vec::new();
    let lido = reader.read_into(&mut do_shm);
    assert_eq!(lido.header.expect("frame").frame_id, 1);
    let do_ws = ws::encode(1, geometry, &frame_pixels).expect("encode");
    assert_eq!(&do_ws[ws::PROTOCOL_HEADER_BYTES..], &do_shm[..], "mesmos pixels, só o transporte muda");
    assert_eq!(do_shm, frame_pixels);
}

/// `F1-S1`/**parcial**/estabilidade: 10 min de canal com frames 1080p a 60 fps, leitor concorrente.
///
/// Exige `preview_tearing == 0` (frame perdido) e RSS estável ±5 %. `torn_attempts` é reportado,
/// mas **não** é uma falha: uma passada rasgada recuperada prova contenção do seqlock, não perda.
/// VRAM/present no canvas continuam em F1.10/F1.14 (`MÉDIO-5`). Rode com
/// `cargo test -p render-service --test preview_channel -- --ignored --nocapture`.
#[test]
#[ignore = "10 minutos; rode explicitamente com --ignored"]
fn f1_s1_soak_dez_minutos_sem_rasgo() {
    let minutos: u64 = std::env::var("HESTIA_SOAK_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(600_000);
    let dir = dir("soak");
    let geometry = Geometry::preview_1080p();
    let name = nome(7);
    let writer = Arc::new(ShmWriter::create_in(&dir, &name, geometry).expect("segmento"));
    let reader = Arc::new(ShmReader::attach_in(&dir, &name).expect("attach"));
    let frames: Vec<Vec<u8>> = (0..8).map(|i| pixels(geometry, i as u8)).collect();
    let publicado = Arc::new(AtomicU64::new(0));
    let recebido = Arc::new(AtomicU64::new(0));
    let parar = Arc::new(AtomicBool::new(false));

    let rss = |rotulo: &str| -> u64 {
        let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
        let kb = status
            .lines()
            .find_map(|linha| linha.strip_prefix("VmRSS:"))
            .and_then(|valor| valor.split_whitespace().next())
            .and_then(|valor| valor.parse::<u64>().ok())
            .unwrap_or(0);
        println!("RSS {rotulo}: {kb} kB");
        kb
    };
    let rss_inicio = rss("início");

    let leitor = {
        let reader = Arc::clone(&reader);
        let recebido = Arc::clone(&recebido);
        let parar = Arc::clone(&parar);
        std::thread::spawn(move || {
            let mut out = Vec::new();
            // Caminho real do app: `peek` barato e cópia **só** quando o `frameId` mudou. Copiar o
            // mesmo slot a cada poll colidiria com o escritor e produziria rasgos de sonda, não do
            // canal (`render_preview_frame` só é chamado quando há frame novo).
            let mut ultimo = 0u64;
            while !parar.load(Ordering::Acquire) {
                if let Some(header) = reader.peek() {
                    if header.frame_id > ultimo {
                        ultimo = header.frame_id;
                        if reader.read_into(&mut out).header.is_some() {
                            recebido.fetch_add(1, Ordering::Relaxed);
                        }
                    }
                }
                std::thread::sleep(Duration::from_micros(2_000));
            }
        })
    };

    let inicio = Instant::now();
    // A primeira passagem falta as páginas do segmento (23,7 MiB) e do buffer de saída; a
    // estabilidade de `F1-S1` é sobre o regime, não sobre o warm-up. A janela é proporcional à
    // duração para o soak curto (`HESTIA_SOAK_MS`) também ter ≥3 amostras **antes** do `join`
    // (o `out` do leitor é liberado no fim e não pode entrar na faixa). No soak de 10 min isso dá
    // a mesma cadência histórica: 1ª amostra em 60 s, depois a cada 60 s (clamp em 30 s).
    let duracao = Duration::from_millis(minutos);
    let mut proxima_amostra = (duracao / 5).clamp(Duration::from_secs(5), Duration::from_secs(60));
    let passo_amostra = (duracao / 10).clamp(Duration::from_secs(2), Duration::from_secs(30));
    let mut amostras: Vec<u64> = Vec::new();
    let mut i = 0usize;
    while inicio.elapsed() < duracao {
        if inicio.elapsed() >= proxima_amostra && amostras.len() < 64 {
            amostras.push(rss("amostra"));
            proxima_amostra += passo_amostra;
        }
        let frame = Frame::new(geometry, &frames[i % frames.len()]).expect("frame");
        writer.publish(&frame, u64::try_from(i).unwrap_or(u64::MAX)).expect("publica");
        publicado.fetch_add(1, Ordering::Relaxed);
        i += 1;
        // 60 fps: o alvo é **por frame** (a versão anterior só pausava a cada 60 e publicava em
        // rajada, o que fazia a sonda perder frames e colidir com o escritor).
        let alvo = Duration::from_millis(u64::try_from(i).unwrap_or(u64::MAX) * 1_000 / 60);
        if let Some(falta) = alvo.checked_sub(inicio.elapsed()) {
            std::thread::sleep(falta);
        }
    }
    parar.store(true, Ordering::Release);
    leitor.join().expect("leitor");

    let rss_fim = rss("fim");
    // O RSS pós-`join` só entra se não houve nenhuma amostra em regime: o `out` do leitor (8 MiB)
    // é liberado no fim e derrubaria a faixa, o que não é vazamento.
    if amostras.is_empty() {
        amostras.push(rss_fim);
    }
    let stats = reader.stats();
    println!(
        "soak: {} publicados, {} recebidos, tearing {} (perdidos), torn_attempts {} (recuperadas), busy {}, frames {}",
        publicado.load(Ordering::Acquire),
        recebido.load(Ordering::Acquire),
        stats.tearing,
        stats.torn_attempts,
        stats.busy,
        stats.frames
    );
    assert_eq!(stats.tearing, 0, "F1-S1: preview_tearing == 0 em 10 min (frame perdido)");
    assert!(stats.frames > 0, "o leitor recebeu frames");
    let menor = amostras.iter().copied().min().unwrap_or(rss_inicio).max(1);
    let maior = amostras.iter().copied().max().unwrap_or(rss_inicio);
    let variacao = (maior as f64 - menor as f64) / menor as f64;
    assert!(variacao <= 0.05, "RSS estável ±5 % no regime (amostras {amostras:?}, faixa {variacao:.3})");
}

/// Hello real do binário com `HESTIA_PREVIEW=ws`: o fallback é **anunciado** (`preview: "ws"`) e o
/// bloco `shm` não aparece (`PROTOCOLO §2.1`, `§3.5` #8).
#[test]
fn hello_do_binario_anuncia_ws_quando_hestia_preview_e_ws() {
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Stdio};

    use tungstenite::client::IntoClientRequest;

    let estado = dir("hello-ws").join("estado.json");
    let mut filho = Command::new(env!("CARGO_BIN_EXE_hestia-renderer"))
        .args(["--port", "0", "--no-require-token", "--log-level", "error", "--state-file"])
        .arg(&estado)
        .env("HESTIA_PREVIEW", "ws")
        .env_remove("HESTIA_PREVIEW_SHM")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("binário do sidecar");
    let mut linhas = BufReader::new(filho.stdout.take().expect("stdout"));
    let mut ready: Option<serde_json::Value> = None;
    for _ in 0..200 {
        let mut linha = String::new();
        if linhas.read_line(&mut linha).unwrap_or(0) == 0 {
            break;
        }
        if let Ok(valor) = serde_json::from_str::<serde_json::Value>(&linha) {
            if valor["t"] == "ready" {
                ready = Some(valor);
                break;
            }
        }
    }
    let ready = ready.expect("ready em stdout");
    assert_eq!(ready["preview"], "ws", "o ready anuncia o fallback");

    let porta = ready["port"].as_u64().expect("porta");
    let mut pedido = format!("ws://127.0.0.1:{porta}/").into_client_request().expect("pedido ws");
    pedido
        .headers_mut()
        .insert("Origin", tungstenite::http::HeaderValue::from_static("tauri://localhost"));
    let (mut ws, _) = tungstenite::connect(pedido).expect("handshake");
    if let tungstenite::stream::MaybeTlsStream::Plain(stream) = ws.get_mut() {
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    }
    let hello: serde_json::Value = match ws.read().expect("hello") {
        tungstenite::Message::Text(texto) => serde_json::from_str(&texto).expect("hello json"),
        outro => panic!("esperava hello de texto, veio {outro:?}"),
    };
    assert_eq!(hello["render"]["preview"], "ws");
    assert!(hello["render"].get("shm").is_none(), "sem bloco shm no fallback");

    let _ = ws.close(None);
    let _ = filho.kill();
    let _ = filho.wait();
}
