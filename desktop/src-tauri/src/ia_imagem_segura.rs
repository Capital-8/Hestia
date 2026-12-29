//! Download seguro de imagem externa no app nativo (Tauri).
//!
//! Proteções:
//! - aceita apenas `http:` / `https:` sem credenciais na URL;
//! - bloqueia `localhost`, `.local`, `.internal` e qualquer IP privado/interno/CGNAT/metadata (IPv4 e IPv6, incluindo mapeado);
//! - resolve DNS antes de conectar e **fixa o IP validado** (`reqwest::ClientBuilder::resolve`), impedindo troca entre DNS e conexão;
//! - segue redirecionamentos manualmente (até 5), revalidando URL, DNS e fixando IP a cada salto;
//! - prazo total cobrindo conexão, cabeçalhos e leitura completa do corpo;
//! - limite máximo de bytes e validação de assinatura mágica (PNG, JPEG, WebP).

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use reqwest::redirect::Policy;
use reqwest::{header, Client};
use serde::Serialize;
use tauri::Url;

const MAX_IMAGEM_BYTES: usize = 4 * 1024 * 1024;
const MAX_REDIRECIONAMENTOS: usize = 5;
const TIMEOUT_TOTAL: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IaImagemSeguraRes {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url_final: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub motivo: Option<String>,
}

impl IaImagemSeguraRes {
    fn erro(motivo: impl Into<String>) -> Self {
        Self {
            ok: false,
            mime: None,
            base64: None,
            url_final: None,
            motivo: Some(motivo.into()),
        }
    }
}

fn eh_ipv4_privado(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_unspecified()
        || ip.is_multicast()
        || a == 0
        || (a == 100 && (64..=127).contains(&b)) // CGNAT 100.64.0.0/10
        || (a == 192 && b == 0 && c == 0)
        || (a == 198 && (b == 18 || b == 19)) // benchmarking
        || a >= 240
}

fn eh_ipv6_privado(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return eh_ipv4_privado(v4);
    }
    let segs = ip.segments();
    ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        || (segs[0] & 0xfe00) == 0xfc00 // fc00::/7 (ULA)
        || (segs[0] & 0xffc0) == 0xfe80 // fe80::/10 (link-local)
        || (segs[0] == 0x2001 && segs[1] == 0x0db8) // documentação
        || segs[0] == 0x0064 && segs[1] == 0xff9b // NAT64
}

#[must_use]
pub fn eh_ip_privado_ou_local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => eh_ipv4_privado(v4),
        IpAddr::V6(v6) => eh_ipv6_privado(v6),
    }
}

pub fn validar_url_externa(raw: &str) -> Result<(Url, String, u16), String> {
    let limpa = raw.trim();
    if limpa.is_empty() || limpa.len() > 2000 {
        return Err("endereço inválido ou grande demais".to_owned());
    }
    let url = Url::parse(limpa).map_err(|_| "endereço inválido".to_owned())?;
    if url.scheme() != "https" && url.scheme() != "http" {
        return Err("apenas endereços http ou https são permitidos".to_owned());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("endereços com credenciais são recusados".to_owned());
    }
    let host_bruto = url
        .host_str()
        .ok_or_else(|| "endereço sem host".to_owned())?;
    let host = host_bruto.trim_matches(['[', ']']).to_ascii_lowercase();
    if host.is_empty()
        || host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || host.ends_with(".home.arpa")
    {
        return Err("endereço local ou interno recusado".to_owned());
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        if eh_ip_privado_ou_local(ip) {
            return Err("endereço de rede local ou interna recusado".to_owned());
        }
    }
    let port = url
        .port_or_known_default()
        .ok_or_else(|| "porta inválida".to_owned())?;
    Ok((url, host, port))
}

#[must_use]
pub fn detectar_mime_imagem(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 8 && bytes[..8] == [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] {
        return Some("image/png");
    }
    if bytes.len() >= 3 && bytes[..3] == [0xff, 0xd8, 0xff] {
        return Some("image/jpeg");
    }
    if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    None
}

async fn resolver_e_validar_ip(host: &str, port: u16) -> Result<SocketAddr, String> {
    if let Ok(ip) = host.parse::<IpAddr>() {
        if eh_ip_privado_ou_local(ip) {
            return Err("endereço de rede local ou interna recusado".to_owned());
        }
        return Ok(SocketAddr::new(ip, port));
    }
    let host_owned = host.to_owned();
    let addrs: Vec<SocketAddr> = tauri::async_runtime::spawn_blocking(move || {
        use std::net::ToSocketAddrs;
        (host_owned.as_str(), port)
            .to_socket_addrs()
            .map(|iter| iter.collect::<Vec<_>>())
    })
    .await
    .map_err(|_| "falha ao resolver o endereço".to_owned())?
    .map_err(|_| "não foi possível resolver o endereço".to_owned())?;
    if addrs.is_empty() {
        return Err("endereço sem resposta DNS".to_owned());
    }
    for addr in &addrs {
        if eh_ip_privado_ou_local(addr.ip()) {
            return Err("o endereço resolve para rede local ou interna e foi recusado".to_owned());
        }
    }
    Ok(addrs[0])
}

#[tauri::command]
pub async fn ia_buscar_imagem_segura(url: String) -> Result<IaImagemSeguraRes, String> {
    let mut atual = url;
    let deadline = Instant::now() + TIMEOUT_TOTAL;

    for salto in 0..=MAX_REDIRECIONAMENTOS {
        let restante = deadline.saturating_duration_since(Instant::now());
        if restante.is_zero() {
            return Ok(IaImagemSeguraRes::erro(
                "tempo esgotado ao baixar imagem externa",
            ));
        }

        let (parsed, host, port) = match validar_url_externa(&atual) {
            Ok(v) => v,
            Err(m) => return Ok(IaImagemSeguraRes::erro(m)),
        };

        let pinned = match resolver_e_validar_ip(&host, port).await {
            Ok(ip) => ip,
            Err(m) => return Ok(IaImagemSeguraRes::erro(m)),
        };

        // Fixa exatamente o IP validado nesta conexão para impedir troca de DNS entre checagem e download.
        let mut builder = Client::builder()
            .redirect(Policy::none())
            .connect_timeout(restante)
            .timeout(restante);
        if host.parse::<IpAddr>().is_err() {
            builder = builder.resolve(&host, pinned);
        }
        let client = match builder.build() {
            Ok(c) => c,
            Err(_) => {
                return Ok(IaImagemSeguraRes::erro(
                    "falha ao preparar cliente HTTP seguro",
                ));
            }
        };

        let mut resp = match client
            .get(parsed.clone())
            .header(header::ACCEPT, "image/png,image/jpeg,image/webp")
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                let msg = if e.is_timeout() {
                    "tempo esgotado ao baixar imagem externa"
                } else {
                    "falha ao baixar a imagem externa"
                };
                return Ok(IaImagemSeguraRes::erro(msg));
            }
        };

        let status = resp.status();
        if status.is_redirection() {
            let Some(loc) = resp
                .headers()
                .get(header::LOCATION)
                .and_then(|v| v.to_str().ok())
            else {
                return Ok(IaImagemSeguraRes::erro("redirecionamento sem destino"));
            };
            if salto >= MAX_REDIRECIONAMENTOS {
                return Ok(IaImagemSeguraRes::erro("muitos redirecionamentos"));
            }
            let Ok(proximo) = parsed.join(loc) else {
                return Ok(IaImagemSeguraRes::erro(
                    "endereço de redirecionamento inválido",
                ));
            };
            atual = proximo.to_string();
            continue;
        }

        if !status.is_success() {
            return Ok(IaImagemSeguraRes::erro(format!(
                "o servidor devolveu HTTP {}",
                status.as_u16()
            )));
        }

        if let Some(len) = resp.content_length() {
            if len > MAX_IMAGEM_BYTES as u64 {
                return Ok(IaImagemSeguraRes::erro("imagem acima do limite de 4 MB"));
            }
        }

        let mut bytes: Vec<u8> = Vec::new();
        loop {
            if Instant::now() >= deadline {
                return Ok(IaImagemSeguraRes::erro(
                    "tempo esgotado durante a leitura da imagem",
                ));
            }
            match resp.chunk().await {
                Ok(Some(chunk)) => {
                    if bytes.len() + chunk.len() > MAX_IMAGEM_BYTES {
                        return Ok(IaImagemSeguraRes::erro("imagem acima do limite de 4 MB"));
                    }
                    bytes.extend_from_slice(&chunk);
                }
                Ok(None) => break,
                Err(e) => {
                    let msg = if e.is_timeout() {
                        "tempo esgotado durante a leitura da imagem"
                    } else {
                        "falha ao ler o corpo da imagem"
                    };
                    return Ok(IaImagemSeguraRes::erro(msg));
                }
            }
        }

        let Some(mime) = detectar_mime_imagem(&bytes) else {
            return Ok(IaImagemSeguraRes::erro(
                "arquivo baixado não é uma imagem PNG, JPEG ou WebP válida",
            ));
        };

        return Ok(IaImagemSeguraRes {
            ok: true,
            mime: Some(mime.to_owned()),
            base64: Some(BASE64_STD.encode(&bytes)),
            url_final: Some(parsed.to_string()),
            motivo: None,
        });
    }

    Ok(IaImagemSeguraRes::erro("muitos redirecionamentos"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bloqueia_ips_privados_locais_cgnat_e_metadata() {
        for s in [
            "127.0.0.1",
            "10.0.0.1",
            "172.16.0.5",
            "192.168.1.10",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "::1",
            "fc00::1",
            "fe80::1",
            "::ffff:127.0.0.1",
            "::ffff:169.254.169.254",
        ] {
            let ip: IpAddr = s.parse().unwrap();
            assert!(eh_ip_privado_ou_local(ip), "deveria bloquear {s}");
        }
        assert!(!eh_ip_privado_ou_local("93.184.216.34".parse().unwrap()));
    }

    #[test]
    fn valida_urls_externas() {
        assert!(validar_url_externa("https://example.com/foto.png").is_ok());
        assert!(validar_url_externa("http://127.0.0.1/a.png").is_err());
        assert!(validar_url_externa("http://localhost:8080/a.png").is_err());
        assert!(validar_url_externa("https://user:pass@example.com/a.png").is_err());
        assert!(validar_url_externa("file:///etc/passwd").is_err());
        assert!(validar_url_externa("https://interno.local/a.png").is_err());
    }

    #[test]
    fn detecta_assinatura_png_jpeg_webp() {
        assert_eq!(
            detectar_mime_imagem(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
            Some("image/png")
        );
        assert_eq!(
            detectar_mime_imagem(&[0xff, 0xd8, 0xff, 0xe0]),
            Some("image/jpeg")
        );
        assert_eq!(
            detectar_mime_imagem(b"RIFF\x10\x00\x00\x00WEBP"),
            Some("image/webp")
        );
        assert_eq!(detectar_mime_imagem(b"<html>nope</html>"), None);
    }
}
