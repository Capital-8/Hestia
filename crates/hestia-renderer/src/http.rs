//! Rota HTTP de quadros (loopback): o canal de IMAGEM do renderizador.
//!
//! O protocolo de plugins proíbe imagem na sincronização (`image_payload_forbidden`), então o quadro NÃO viaja pelo
//! WebSocket. O app pede `GET /render.png` na mesma porta; a conexão é separada do WebSocket antes do aperto de mãos
//! (`is_websocket`). Segurança: o mesmo `Host`/`Origin` do WebSocket, mais uma prova de posse do token no cabeçalho
//! `X-Hestia-Proof: <ms>.<hex>`, com `hex = HMAC-SHA256(token, "hestia-render|<ms>")`, válida por 60 s. O token nunca trafega.

use crate::auth;
use crate::render::{encode_png, Options};
use crate::security::Policy;
use crate::session::{Cmd, RenderJob};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::sync::mpsc::{self, Sender};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Janela de validade da prova, em milissegundos.
pub const PROOF_WINDOW_MS: u64 = 60_000;

pub struct HttpCtx {
    pub policy: Policy,
    pub token: Option<String>,
    pub jobs: Sender<Cmd>,
}

/// Espia o início da requisição sem consumi-lo: `true` = pedido de upgrade para WebSocket. `None` = não deu para ler.
pub fn is_websocket(stream: &TcpStream) -> Option<bool> {
    let mut buf = [0u8; 4096];
    for _ in 0..60 {
        let n = stream.peek(&mut buf).ok()?;
        let head = String::from_utf8_lossy(&buf[..n]).to_ascii_lowercase();
        if head.contains("\r\n\r\n") {
            return Some(head.contains("upgrade: websocket"));
        }
        if n == buf.len() {
            return Some(false);
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    None
}

#[cfg(test)]
pub fn prova_http(token: &str, ts_ms: u64) -> String {
    auth::hmac_hex(token, &format!("hestia-render|{ts_ms}"))
}

/// Confere o cabeçalho `<ms>.<hex>` em tempo constante e dentro da janela de validade.
pub fn confere_http(token: &str, header: &str, now_ms: u64) -> bool {
    let Some((ts, hex)) = header.trim().split_once('.') else { return false };
    let Ok(ts) = ts.parse::<u64>() else { return false };
    if now_ms.abs_diff(ts) > PROOF_WINDOW_MS {
        return false;
    }
    auth::hmac_hex_confere(token, &format!("hestia-render|{ts}"), hex)
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

struct Req {
    method: String,
    path: String,
    query: Vec<(String, String)>,
    headers: Vec<(String, String)>,
}

impl Req {
    fn header(&self, k: &str) -> Option<&str> {
        self.headers.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str())
    }
    fn q(&self, k: &str) -> Option<&str> {
        self.query.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str())
    }
}

fn read_request(stream: &mut TcpStream) -> Option<Req> {
    let mut data = Vec::new();
    let mut chunk = [0u8; 1024];
    while !data.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = stream.read(&mut chunk).ok()?;
        if n == 0 || data.len() > 8192 {
            return None;
        }
        data.extend_from_slice(&chunk[..n]);
    }
    let text = String::from_utf8_lossy(&data).into_owned();
    let mut lines = text.split("\r\n");
    let mut first = lines.next()?.split(' ');
    let method = first.next()?.to_owned();
    let target = first.next()?;
    let (path, qs) = target.split_once('?').unwrap_or((target, ""));
    let query = qs.split('&').filter_map(|p| p.split_once('=')).map(|(k, v)| (k.to_owned(), v.to_owned())).collect();
    let headers = lines.take_while(|l| !l.is_empty()).filter_map(|l| l.split_once(':')).map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_owned())).collect();
    Some(Req { method, path: path.to_owned(), query, headers })
}

fn respond(stream: &mut TcpStream, status: &str, extra: &[(&str, String)], content_type: &str, body: &[u8]) {
    let mut head = format!("HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n", body.len());
    for (k, v) in extra {
        head.push_str(&format!("{k}: {v}\r\n"));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn json_error(stream: &mut TcpStream, status: &str, cors: &[(&str, String)], code: &str, message: &str) {
    let body = serde_json::json!({ "error": { "code": code, "message": message } }).to_string();
    respond(stream, status, cors, "application/json", body.as_bytes());
}

pub fn options_from_query(req_q: impl Fn(&str) -> Option<String>) -> Options {
    let mut o = Options::default();
    let int = |k: &str, lo: usize, hi: usize, d: usize| req_q(k).and_then(|v| v.parse::<usize>().ok()).map_or(d, |v| v.clamp(lo, hi));
    let flt = |k: &str, lo: f32, hi: f32, d: f32| req_q(k).and_then(|v| v.parse::<f32>().ok()).filter(|v| v.is_finite()).map_or(d, |v| v.clamp(lo, hi));
    o.width = int("width", 64, 2560, o.width);
    o.height = int("height", 64, 1600, o.height);
    o.sun_azimuth_deg = flt("az", -360.0, 360.0, o.sun_azimuth_deg);
    o.sun_elevation_deg = flt("el", 1.0, 90.0, o.sun_elevation_deg);
    o.exposure = flt("exposure", 0.05, 8.0, o.exposure);
    o.shadows = req_q("shadows").is_none_or(|v| v != "0");
    // Quadros grandes perdem o supersampling para caber no tempo de espera do app.
    o.ssaa = if o.width * o.height > 1_000_000 { 1 } else { 2 };
    o
}

/// Trata uma conexão HTTP (a thread já foi separada pelo chamador).
pub fn handle(mut stream: TcpStream, ctx: &HttpCtx) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let Some(req) = read_request(&mut stream) else {
        return respond(&mut stream, "400 Bad Request", &[], "text/plain", b"requisicao invalida");
    };
    let origin = req.header("origin").map(str::to_owned);
    if let Err(r) = ctx.policy.check(req.header("host"), origin.as_deref()) {
        return respond(&mut stream, "403 Forbidden", &[], "text/plain", r.message().as_bytes());
    }
    let mut cors: Vec<(&str, String)> = vec![("Vary", "Origin".into())];
    if let Some(o) = &origin {
        cors.push(("Access-Control-Allow-Origin", o.clone()));
        cors.push(("Access-Control-Allow-Headers", "x-hestia-proof".into()));
        cors.push(("Access-Control-Allow-Methods", "GET, OPTIONS".into()));
        cors.push(("Access-Control-Expose-Headers", "x-hestia-render-ms, x-hestia-triangles".into()));
    }
    match (req.method.as_str(), req.path.as_str()) {
        ("OPTIONS", _) => respond(&mut stream, "204 No Content", &cors, "text/plain", b""),
        ("GET", "/health") => respond(&mut stream, "200 OK", &cors, "application/json", br#"{"app":"hestia-renderer","render":"cpu-v1"}"#),
        ("GET", "/render.png") => {
            if let Some(token) = &ctx.token {
                let ok = req.header("x-hestia-proof").is_some_and(|h| confere_http(token, h, now_ms()));
                if !ok {
                    return json_error(&mut stream, "401 Unauthorized", &cors, "auth_failed", "prova do token ausente, inválida ou vencida");
                }
            }
            let opts = options_from_query(|k| req.q(k).map(str::to_owned));
            let (tx, rx) = mpsc::channel();
            if ctx.jobs.send(Cmd::Render(RenderJob { opts, reply: tx })).is_err() {
                return json_error(&mut stream, "503 Service Unavailable", &cors, "unavailable", "o renderizador está encerrando");
            }
            match rx.recv_timeout(Duration::from_secs(120)) {
                Ok(Ok(frame)) => {
                    let png = encode_png(frame.width, frame.height, &frame.rgba);
                    cors.push(("X-Hestia-Render-Ms", frame.ms.to_string()));
                    cors.push(("X-Hestia-Triangles", frame.triangles.to_string()));
                    respond(&mut stream, "200 OK", &cors, "image/png", &png);
                }
                Ok(Err(msg)) => json_error(&mut stream, "409 Conflict", &cors, "no_scene", &msg),
                Err(_) => json_error(&mut stream, "504 Gateway Timeout", &cors, "timeout", "o renderizador não respondeu a tempo"),
            }
        }
        _ => respond(&mut stream, "404 Not Found", &cors, "text/plain", b"nao encontrado"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prova_certa_vale_e_errada_ou_vencida_nao() {
        let t = "a".repeat(64);
        let now = 1_700_000_000_000u64;
        let h = format!("{now}.{}", prova_http(&t, now));
        assert!(confere_http(&t, &h, now + 59_000));
        assert!(!confere_http(&t, &h, now + 61_000), "prova vencida");
        assert!(!confere_http("b".repeat(64).as_str(), &h, now), "token diferente");
        assert!(!confere_http(&t, &format!("{now}.00"), now));
        assert!(!confere_http(&t, "lixo", now));
    }

    #[test]
    fn consulta_e_limitada_e_sombra_pode_ser_desligada() {
        let o = options_from_query(|k| match k {
            "width" => Some("99999".into()),
            "height" => Some("10".into()),
            "el" => Some("0".into()),
            "shadows" => Some("0".into()),
            _ => None,
        });
        assert_eq!((o.width, o.height), (2560, 64));
        assert_eq!(o.sun_elevation_deg, 1.0);
        assert!(!o.shadows);
        assert_eq!(o.ssaa, 2, "163.840 pixels: cabe no supersampling");
    }
}
