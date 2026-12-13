//! Host nativo: loopback, `Origin`/`Host`, uma conexão por vez e o ponto único do canal de prévia.
//!
//! `ARQUITETURA-RUST §3.4`: escuta **só** em `127.0.0.1`, porta efêmera, handshake conferido antes
//! de qualquer mensagem, uma conexão por vez e reconexão com recuo do lado do app. `stdout` é o
//! canal de supervisão (`ready`/`refused`/`connected`/`closed`/`fatal`), não o protocolo de cena.
//!
//! O canal de prévia da F1.9 entra por [`init_preview`] — o host não conhece shm nem WebSocket de
//! prévia. O nome do segmento chega por `HESTIA_PREVIEW_SHM` (`ARQUITETURA-RUST §3.8`), **nunca**
//! por `argv`: o `--preview-shm` do `§3.3` não existe neste binário.

use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use render_core::limits::Limits as SceneLimits;
use render_protocol::hello::{HelloAuth, HelloLimits, HelloMsg, HelloRender, ProtocolRange, ShmBlock, TextureBlock, TextureDownscale, TextureFormat};
use render_protocol::{Envelope, PreviewChannel, ProtocolLimits};
use serde_json::{json, Value};
use tungstenite::handshake::server::{ErrorResponse, Request, Response};

use crate::auth::{AuthMode, Lockout};
use crate::lifecycle::{Args, Shutdown};
use crate::log::Logger;
use crate::security::{bind_addr, Policy};
use crate::session::{run_connection, End, Retained};

/// Variável de ambiente com o nome do segmento de prévia (`ARQUITETURA-RUST §3.8`).
pub const PREVIEW_SHM_ENV: &str = "HESTIA_PREVIEW_SHM";
/// Prefixo obrigatório do segmento criado pelo app.
pub const PREVIEW_SHM_PREFIX: &str = "hestia-render-preview-";
/// Maior prévia em shm na v1 (`ARQUITETURA-RUST §3.8`).
pub const PREVIEW_MAX_WIDTH: u32 = 1_920;
pub const PREVIEW_MAX_HEIGHT: u32 = 1_080;

/// Uma linha JSON no stdout (canal de supervisão). Falha de stdout não derruba o serviço.
pub fn event(value: Value) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{value}");
    let _ = out.flush();
}

/// Resultado de decidir o canal de prévia.
#[derive(Debug, Clone)]
pub struct PreviewInit {
    pub channel: PreviewChannel,
    pub shm: Option<ShmBlock>,
    /// Motivo da recusa do nome do segmento, quando houver (vai para o log, nunca para o fio).
    pub refusal: Option<String>,
    /// `(stats.preview_fallback, detalhe)` quando o canal anunciado caiu para `ws` antes do sink
    /// abrir (nome inválido/ausente ou plataforma sem `shm`). `None` em `shm`/`none`/`ws` pedido.
    pub fallback: Option<(&'static str, &'static str)>,
}

/// Nome de segmento aceito: `hestia-render-preview-<pid>-<nonce de 128 bits em hex>`.
///
/// O backend recusa qualquer outro nome: nada de nome vindo de mensagem (`ARQUITETURA-RUST §3.8`).
#[must_use]
pub fn shm_name_valido(name: &str) -> bool {
    let Some(rest) = name.strip_prefix(PREVIEW_SHM_PREFIX) else {
        return false;
    };
    let Some((pid, nonce)) = rest.split_once('-') else {
        return false;
    };
    !pid.is_empty() && pid.chars().all(|c| c.is_ascii_digit()) && nonce.len() == 32 && nonce.chars().all(|c| c.is_ascii_hexdigit())
}

/// Ponto único de inicialização do canal de prévia (F1.9 preenche o sink e publica os frames).
///
/// Até a F1.9 não há produtor de frames: `headless`/`bench` anunciam `none`; com
/// `HESTIA_PREVIEW_SHM` válido, o `hello` anuncia o segmento `shm`; sem ele, `none` (o fallback
/// `ws` também é da F1.9). Nada aqui cria ou mapeia memória.
#[must_use]
pub fn init_preview(headless: bool, env_name: Option<&str>) -> PreviewInit {
    crate::preview::plan(headless, env_name)
}

/// O que o `hello` anuncia sobre o backend.
#[derive(Debug, Clone)]
pub struct HelloConfig {
    pub preview: PreviewChannel,
    pub shm: Option<ShmBlock>,
    pub texture: Option<TextureBlock>,
    pub machine: Option<render_protocol::MachineInfo>,
}

impl HelloConfig {
    /// Perfil desktop anunciado pela F1.6: limites reais, textura RGBA8 e `shm` quando iniciado.
    #[must_use]
    pub fn desktop(preview: PreviewInit) -> Self {
        let limits = SceneLimits::desktop();
        Self {
            preview: preview.channel,
            shm: preview.shm,
            texture: Some(TextureBlock {
                max_dimension: limits.max_texture_dim,
                formats: vec![TextureFormat::Rgba8Unorm, TextureFormat::Rgba8UnormSrgb],
                mips: "generated".to_owned(),
                compressed: false,
                // Token de política do perfil v1 (`PROTOCOLO §2.1`); o upload de GPU chega na F1.10.
                decode: "worker".to_owned(),
                cache: "id+hash".to_owned(),
                downscale: TextureDownscale::Reject,
            }),
            machine: None,
        }
    }
}

/// Manifesto efetivo do backend: só o que esta fatia entrega ponta a ponta.
fn manifest() -> Value {
    json!({
        "id": "dev.hestia.renderer",
        "name": "Renderizador arquitetônico (Rust)",
        "version": env!("CARGO_PKG_VERSION"),
        "hestiaApi": "1.0",
        "kind": "renderer",
        "capabilities": ["scene.read", "camera.read", "events.subscribe", "camera.write", "overrides.write", "render.control"],
    })
}

/// `render.limits` do desktop (`PROTOCOLO §2.1`).
#[must_use]
pub fn hello_limits() -> HelloLimits {
    let scene = SceneLimits::desktop();
    let protocol = ProtocolLimits::desktop();
    HelloLimits {
        max_entities: u64::from(scene.max_entities),
        max_triangles: u64::from(scene.max_triangles),
        max_vertices_per_mesh: u64::from(scene.max_vertices_per_mesh),
        max_snapshot_bytes: protocol.max_snapshot_bytes,
        max_delta_bytes: protocol.max_delta_bytes,
        max_texture_dim: scene.max_texture_dim,
    }
}

/// Flags efetivas de `hello.render.features` (`PROTOCOLO §2.1`, `CONTRATO-CENA §6.2`).
///
/// Normais/UVs, metalness/alpha e `terrain.plane` já são aceitos pela validação de cena; omiti-las
/// faria um host conforme não enviar esses campos.
#[must_use]
pub fn features_efetivas() -> Vec<String> {
    [
        "mesh.inline",
        "mesh.blob",
        "mesh.binary",
        "mesh.shared",
        "scene.binary",
        "scene.delta.incremental",
        "mesh.normals",
        "mesh.uvs",
        "material.metalness",
        "material.alpha",
        "terrain.plane",
        "video",
        "material-live",
        "pick",
        "material-preview",
        "highlight",
        // 1.3 (aditivo): aceitos e guardados pelo sidecar; o render ainda não os usa (`feature_parsed_not_rendered`).
        "lights",
        "material.emissive",
        "texture.slots.metalness",
        "texture.slots.ao",
        "texture.slots.emissive",
        "material.alphaMode",
    ]
    .iter()
    .map(|feature| (*feature).to_owned())
    .collect()
}

/// Monta o `hello` 1.2 com `render.limits` e os blocos aditivos aplicáveis (`PROTOCOLO §2.1`).
#[must_use]
pub fn build_hello(config: &HelloConfig, nonce: &str, auth_required: bool, resume: Option<(&str, u64)>) -> HelloMsg {
    HelloMsg {
        envelope: Envelope {
            seq: Some(1),
            ..Envelope::default()
        },
        protocol: ProtocolRange::new("1.1", "1.2"),
        manifest: manifest(),
        auth: auth_required.then(|| HelloAuth { nonce: nonce.to_owned() }),
        resume: resume.map(|(session_id, last_revision)| render_protocol::hello::HelloResume {
            session_id: session_id.to_owned(),
            last_revision,
        }),
        render: Some(HelloRender {
            protocol: "1.2".to_owned(),
            contract: render_core::params::SCENE_CONTRACT.to_owned(),
            // Anti-gaming (PLANO-F1 §1.5): a lista é a **efetiva** do que `SceneState`/`validate`
            // aceitam hoje, não a desejada. `layers`/`panorama`/`video` continuam fora.
            features: features_efetivas(),
            limits: hello_limits(),
            texture: config.texture.clone(),
            web: None,
            shm: config.shm.clone(),
            preview: config.preview,
            gpu: None,
            machine: config.machine.clone(),
        }),
    }
}

/// Limites de protocolo efetivos para `--max-frame-mb`.
///
/// O flag é de robustez: nunca aumenta o teto do perfil, só reduz o quadro de cena/binário. O
/// WebSocket usa o mesmo valor em `max_message_size`/`max_frame_size`, então nada acima dele chega
/// a ser lido.
#[must_use]
pub fn limits_for(max_frame_mb: u64) -> ProtocolLimits {
    let mut limits = ProtocolLimits::desktop();
    let bytes = usize::try_from(max_frame_mb.saturating_mul(1024 * 1024)).unwrap_or(usize::MAX);
    limits.max_scene_frame_bytes = limits.max_scene_frame_bytes.min(bytes);
    limits.max_binary_frame_bytes = limits.max_binary_frame_bytes.min(bytes);
    limits
}

/// Estado retido entre conexões (a cena sobrevive à reconexão do supervisor).
#[derive(Debug, Default)]
pub struct HostState {
    pub scene_revision: u64,
    pub snapshots: u64,
    pub deltas: u64,
    pub entities: usize,
    pub connections: u64,
    pub authenticated: bool,
    pub camera_mode: String,
    pub overrides: usize,
}

impl HostState {
    /// Aplica o espelho mínimo de um snapshot inline e devolve a revisão adotada.
    ///
    /// O snapshot completo (tipos, blobs, hash) é da F1.4/F1.7; aqui o host só prova que a
    /// mensagem lógica chegou inteira e registra a revisão para o `hello.resume`. A troca de
    /// revisão acontece **depois** da leitura do objeto — nunca há cena meio aplicada.
    pub fn record_snapshot(&mut self, snapshot: &Value) -> u64 {
        let revision = snapshot["revision"].as_u64().unwrap_or(self.scene_revision);
        let entities = snapshot["entities"].as_array().map_or(0, Vec::len);
        self.scene_revision = revision;
        self.entities = entities;
        self.snapshots = self.snapshots.saturating_add(1);
        revision
    }

    /// Avança a revisão de um delta já validado pelo protocolo (F1.4 faz o merge real).
    pub fn record_delta(&mut self, delta: &Value) -> Option<u64> {
        let revision = delta["revision"].as_u64()?;
        self.scene_revision = revision;
        self.deltas = self.deltas.saturating_add(1);
        Some(revision)
    }
}

/// Host pronto para aceitar conexões.
pub struct Host {
    pub args: Args,
    pub mode: AuthMode,
    pub hello: HelloConfig,
    pub limits: ProtocolLimits,
    pub logger: Arc<Logger>,
    pub shutdown: Shutdown,
    pub state: HostState,
    pub retained: Retained,
    policy: Policy,
    lockout: Lockout,
}

impl Host {
    #[must_use]
    pub fn new(args: Args, mode: AuthMode, preview: PreviewInit, logger: Arc<Logger>, shutdown: Shutdown, limits: ProtocolLimits) -> Self {
        if let Some(reason) = preview.refusal.as_deref() {
            logger.warn("preview", reason);
        }
        let hello = HelloConfig::desktop(preview);
        let lockout = Lockout::new(args.lock_seconds);
        // A porta real entra em `run`, depois do bind; a política é recriada com ela.
        let policy = Policy::new(0, args.origins.clone(), args.allow_no_origin);
        Self {
            args,
            mode,
            hello,
            limits,
            logger,
            shutdown,
            state: HostState::default(),
            retained: Retained::default(),
            policy,
            lockout,
        }
    }

    /// Abre o listener **apenas** em loopback (`127.0.0.1`), porta `--port` (0 = efêmera).
    pub fn bind(&self) -> std::io::Result<TcpListener> {
        let listener = TcpListener::bind(bind_addr(self.args.port))?;
        listener.set_nonblocking(true)?;
        Ok(listener)
    }

    /// Inicia em segundo plano a pré-compilação dos pipelines da GPU (usando o cache em disco)
    /// assim que o sidecar termina o `ready`, antes mesmo de o usuário abrir a view Render.
    pub fn start_preview_warmup(&mut self) {
        if self.args.headless || self.args.bench || self.hello.preview == PreviewChannel::None {
            return;
        }
        if std::env::var("HESTIA_PREWARM_GPU").as_deref() != Ok("1") {
            return;
        }
        let geom = crate::preview::header::Geometry::preview_1080p();
        let (width, height) = (geom.width, geom.height);
        let warmup = self
            .retained
            .preview_warmup
            .get_or_insert_with(|| crate::capture_warmup::Aquecimento::novo("preview-gpu"));
        if !warmup.pendente() {
            let iniciado = warmup.iniciar(move || crate::frame_graph::FrameGraph::new(width, height).ok());
            if iniciado {
                self.logger
                    .info("preview", &format!("pré-aquecimento GPU iniciado em segundo plano ({width}×{height})"));
            }
        }
    }

    /// Laço de aceitação: uma conexão por vez, `403` antes do `hello` e bloqueio após 3 falhas.
    pub fn run(mut self, listener: TcpListener) -> i32 {
        let Ok(local) = listener.local_addr() else {
            event(json!({"t":"fatal","code":"internal","message":"listener sem endereço local"}));
            return 1;
        };
        self.policy = Policy::new(local.port(), self.args.origins.clone(), self.args.allow_no_origin);
        self.logger.info("host", &format!("escutando em {local} (pid {})", std::process::id()));

        while !self.shutdown.is_stopped() {
            let stream = match listener.accept() {
                Ok((stream, _)) => stream,
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(20));
                    continue;
                }
                Err(e) => {
                    self.logger.error("host", &format!("accept falhou: {e}"));
                    continue;
                }
            };
            if self.lockout.is_locked(std::time::Instant::now()) {
                event(json!({"t":"refused","reason":"bloqueado por falhas de autenticação"}));
                self.logger.warn("auth", "conexão recusada durante o bloqueio");
                drop(stream);
                continue;
            }
            if !self.serve(stream) {
                break;
            }
        }
        self.logger.info("host", "encerrando");
        0
    }

    /// Handshake + uma conexão. `false` = o processo deve terminar.
    fn serve(&mut self, stream: TcpStream) -> bool {
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_nodelay(true);
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));

        let policy = &self.policy;
        let logger = Arc::clone(&self.logger);
        // `accept_hdr_with_config` exige `ErrorResponse` por valor (136 B); boxear mudaria a
        // assinatura do crate. O lint fica silenciado neste ponto, como no protótipo 1.1.
        #[allow(clippy::result_large_err)]
        let check = |req: &Request, resp: Response| -> Result<Response, ErrorResponse> {
            let header = |key: &str| req.headers().get(key).and_then(|v| v.to_str().ok());
            match policy.check(header("host"), header("origin")) {
                Ok(()) => Ok(resp),
                Err(refusal) => {
                    event(json!({
                        "t": "refused",
                        "reason": refusal.message(),
                        "origin": header("origin"),
                        "host": header("host"),
                    }));
                    logger.warn("security", &format!("handshake recusado: {}", refusal.message()));
                    let mut error = ErrorResponse::new(Some(refusal.message().to_owned()));
                    *error.status_mut() = tungstenite::http::StatusCode::FORBIDDEN;
                    Err(error)
                }
            }
        };

        let frame_bytes = usize::try_from(self.args.max_frame_mb.saturating_mul(1024 * 1024)).unwrap_or(usize::MAX);
        let config = tungstenite::protocol::WebSocketConfig {
            max_message_size: Some(frame_bytes),
            max_frame_size: Some(frame_bytes),
            ..Default::default()
        };
        let ws = match tungstenite::accept_hdr_with_config(stream, check, Some(config)) {
            Ok(ws) => ws,
            Err(_) => return true,
        };
        let _ = ws.get_ref().set_read_timeout(Some(Duration::from_millis(30)));
        event(json!({"t":"connected","pid":std::process::id()}));
        self.logger.info("host", "cliente conectado");

        self.state.connections = self.state.connections.saturating_add(1);
        self.state.authenticated = false;
        let end = run_connection(
            ws,
            &mut self.state,
            &mut self.retained,
            &self.mode,
            &mut self.lockout,
            &self.logger,
            &self.shutdown,
            &self.hello,
            &self.limits,
        );
        match end {
            End::Quit(reason) => {
                event(json!({"t":"closed","reason":reason}));
                self.logger.info("host", &format!("encerrando: {reason}"));
                false
            }
            End::Closed(reason) => {
                event(json!({"t":"closed","reason":reason}));
                self.logger.info("host", &format!("conexão encerrada: {reason}"));
                // Fechamento de socket sem `bye` (crash do app) é do supervisor; o processo fica
                // vivo para a reconexão e o `--parent-pid` cobre o órfão.
                true
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn preview(name: Option<&str>) -> PreviewInit {
        init_preview(false, name)
    }

    #[test]
    fn nome_do_segmento_exige_prefixo_pid_e_nonce() {
        assert!(shm_name_valido("hestia-render-preview-1234-0123456789abcdef0123456789abcdef"));
        assert!(!shm_name_valido("outro-segmento"));
        assert!(!shm_name_valido("hestia-render-preview-"));
        assert!(!shm_name_valido("hestia-render-preview-123-0123456789abcdef"));
        assert!(!shm_name_valido("hestia-render-preview-abc-0123456789abcdef0123456789abcdef"));
        assert!(!shm_name_valido("hestia-render-preview-1-gggggggggggggggggggggggggggggggg"));
    }

    #[test]
    fn headless_nao_anuncia_previa_nem_shm() {
        let p = init_preview(true, Some("hestia-render-preview-1-0123456789abcdef0123456789abcdef"));
        assert_eq!(p.channel, PreviewChannel::None);
        assert!(p.shm.is_none());
        assert!(p.refusal.is_none());
    }

    #[test]
    fn env_valido_anuncia_shm_e_nome_ruim_cai_para_ws() {
        let p = preview(Some("hestia-render-preview-9-0123456789abcdef0123456789abcdef"));
        assert_eq!(p.channel, PreviewChannel::Shm);
        let shm = p.shm.unwrap();
        assert_eq!(shm.preview.slots, 3);
        assert_eq!(shm.preview.stride_align, 256);
        assert!(shm.preview.unlink_after_first_frame);

        // ALTO-2: nome fora do padrão não some em `none`; o `hello` anuncia o fallback `ws`.
        let bad = preview(Some("--preview-shm=1"));
        assert_eq!(bad.channel, PreviewChannel::Ws);
        assert!(bad.shm.is_none());
        assert!(bad.refusal.is_some());
        assert_eq!(bad.fallback, Some(("shm_invalid", "bad_name")));
    }

    #[test]
    fn hello_anuncia_limites_e_valida_nos_tipos_do_protocolo() {
        let cfg = HelloConfig::desktop(preview(Some("hestia-render-preview-9-0123456789abcdef0123456789abcdef")));
        let hello = build_hello(&cfg, "nonce", true, None);
        let render = hello.render.as_ref().unwrap();
        assert_eq!(render.protocol, "1.2");
        assert_eq!(render.contract, render_core::params::SCENE_CONTRACT);
        for feature in [
            "mesh.inline",
            "mesh.blob",
            "mesh.normals",
            "mesh.uvs",
            "material.metalness",
            "material.alpha",
            "terrain.plane",
        ] {
            assert!(render.features.iter().any(|f| f == feature), "hello deve anunciar {feature}");
        }
        // 1.3: aceito e guardado (`CONTRATO-CENA §6.2`).
        for feature in [
            "lights",
            "material.emissive",
            "texture.slots.metalness",
            "texture.slots.ao",
            "texture.slots.emissive",
            "material.alphaMode",
        ] {
            assert!(render.features.iter().any(|f| f == feature), "hello 1.3 deve anunciar {feature}");
        }
        assert!(!render.features.iter().any(|f| f == "layers" || f == "panorama"), "v2 fora da lista efetiva");
        assert!(render.limits.max_entities > 0);
        assert_eq!(render.limits.max_texture_dim, render.texture.as_ref().unwrap().max_dimension);
        assert!(render.shm.is_some());
        assert!(render.web.is_none(), "web é F1.17");
        render.validate(&ProtocolLimits::desktop()).expect("hello dentro do perfil 1.2");
        assert_eq!(hello.envelope.seq, Some(1));
        assert!(hello.auth.is_some());
        assert!(hello.resume.is_none());
    }

    #[test]
    fn hello_sem_token_omite_auth_e_sem_shm_omite_o_bloco() {
        // Sem `HESTIA_PREVIEW_SHM` a prévia não desaparece em `none`: ela usa o fallback `ws`
        // anunciado (ALTO-2), e o bloco `shm` continua ausente.
        let cfg = HelloConfig::desktop(preview(None));
        let hello = build_hello(&cfg, "nonce", false, Some(("s_1", 7)));
        assert!(hello.auth.is_none());
        let render = hello.render.unwrap();
        assert_eq!(render.preview, PreviewChannel::Ws);
        assert!(render.shm.is_none());
        let resume = hello.resume.unwrap();
        assert_eq!(resume.session_id, "s_1");
        assert_eq!(resume.last_revision, 7);
        render.validate(&ProtocolLimits::desktop()).unwrap();
    }

    #[test]
    fn max_frame_mb_so_reduz_o_teto_do_perfil() {
        let padrão = limits_for(crate::lifecycle::DEFAULT_MAX_FRAME_MB);
        assert_eq!(padrão.max_scene_frame_bytes, ProtocolLimits::desktop().max_scene_frame_bytes);
        let pequeno = limits_for(8);
        assert_eq!(pequeno.max_scene_frame_bytes, 8 * 1024 * 1024);
        assert_eq!(pequeno.max_binary_frame_bytes, 8 * 1024 * 1024);
        assert_eq!(pequeno.max_control_frame_bytes, ProtocolLimits::desktop().max_control_frame_bytes);
        assert_eq!(limits_for(999).max_scene_frame_bytes, ProtocolLimits::desktop().max_scene_frame_bytes);
    }

    #[test]
    fn snapshot_inline_atualiza_revisao_depois_de_ler_o_objeto() {
        let mut state = HostState::default();
        let revision = state.record_snapshot(&json!({
            "revision": 42,
            "entities": [{ "id": "a" }, { "id": "b" }],
        }));
        assert_eq!(revision, 42);
        assert_eq!(state.scene_revision, 42);
        assert_eq!(state.entities, 2);
        assert_eq!(state.snapshots, 1);
        assert_eq!(state.record_delta(&json!({"revision": 43})), Some(43));
        assert_eq!(state.scene_revision, 43);
    }
}
