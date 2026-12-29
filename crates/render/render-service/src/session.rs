//! Lado do plugin do protocolo 1.2 no host nativo (`PROTOCOLO §1`/`§2`).
//!
//! Uma conexão por vez. Antes da prova HMAC (`auth`/`auth.ok`) só passam `ack`/`ping`/`pong`/
//! `bye`/`error`; nenhuma mensagem de cena, câmera ou settings é processada sem token. O `hello`
//! carrega `render.limits` e os blocos aditivos de [`crate::host::HelloConfig`].
//!
//! Este é o laço da thread `control` (`ARQUITETURA-RUST §6.1`): leitura/escrita WS, handshake,
//! `seq`/`ack`, janela de 8, heartbeat, dispatch de câmera/settings/overrides e ponte para o
//! [`SceneChannel`] da F1.4. A cena aplicada é retida entre conexões ([`Retained`]) para o
//! `hello.resume`; o despacho puro vive em [`crate::dispatch`].

use std::collections::BTreeSet;
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use base64::Engine as _;
use render_core::scene::{SceneMaterial, SceneTexture};
use render_protocol::{
    decode_str, find_image_payload, Envelope, ErrorCode, HelloRender, JobAcceptedMsg, JobErrorCode, JobKind, Message, PrepareStage, PreviewChannel,
    ProtocolError, ProtocolLimits, RenderMaterialPreviewResultMsg, RenderPickResultMsg, RenderPrepareStageMsg, RenderWarmupMsg, ResyncReason, WarmupState,
};
use serde_json::{json, Value};
use tungstenite::{Error as WsError, Message as WsMessage, WebSocket};

use crate::auth::{self, AuthMode, Lockout};
use crate::capture_warmup::{Aquecimento, EstadoAquecimento};
use crate::dispatch::{CameraDecision, Dispatch, Inbound, JobPins, LegacyKind, PinError, SessionPhase};
use crate::frame_graph::FrameGraph;
use crate::heartbeat::HeartbeatAction;
use crate::host::{build_hello, HelloConfig, HostState};
use crate::job::{ActiveJob, JobProgressEvent, OutputPolicy, StillOutcome};
use crate::lifecycle::Shutdown;
use crate::log::Logger;
use crate::material_preview::{render_studio_png, take_preview_extras, MaterialPreviewJob, MaterialPreviewQueue, PreviewExtras, SphereDiskCache};
use crate::params::HANDSHAKE_TIMEOUT_MS;
use crate::pick::{pick_scene_pixel, PickHit};
use crate::preview_render::{camera_to_core, PreviewInput, PreviewRenderer};
use crate::recuperacao_gpu::{AcaoRecuperacao, RecuperacaoGpu};
use crate::scene_channel::{SceneChannel, SceneResponse};
use crate::settings_class::classificar_atualizacao_material;
use crate::state::{ApplyError, JobOutcome, SceneState};

/// Última sessão conhecida, enviada em `hello.resume` ao reconectar (`ARQUITETURA-RUST §3.7`).
///
/// A cena e o estado de sessão (settings/overrides/câmera/fase) sobrevivem à queda do socket;
/// numeração, janela e heartbeat são por conexão e voltam em [`Dispatch::begin_connection`].
#[derive(Default)]
pub struct Retained {
    pub session_id: Option<String>,
    pub scene: SceneState,
    pub dispatch: Dispatch,
    /// Pipelines pré-compilados no arranque do sidecar antes mesmo de a view Render abrir.
    pub preview_warmup: Option<Aquecimento<FrameGraph>>,
    /// `FrameGraph` retido após queda/fechamento de socket para reconexões rápidas sem recompilar pipelines.
    pub preview_graph: Option<FrameGraph>,
}

impl std::fmt::Debug for Retained {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Retained")
            .field("session_id", &self.session_id)
            .field("scene", &self.scene)
            .field("dispatch", &self.dispatch)
            .field("preview_warmup", &self.preview_warmup.as_ref().map(Aquecimento::pendente))
            .field("preview_graph", &self.preview_graph.is_some())
            .finish()
    }
}

/// Fim de uma conexão.
pub enum End {
    /// Encerra o processo (fechamento limpo: `bye`, `quit`, pai ausente).
    Quit(String),
    /// Encerra só a conexão; o processo fica vivo para a reconexão do supervisor.
    Closed(String),
}

/// Espera máxima por mensagem com a prévia ociosa (o mesmo de antes).
// fonte: teste no app (2026-11-26) — leitura do socket da sessão.
const SESSION_IDLE_READ_MS: u64 = 30;
/// Espera por mensagem enquanto a prévia está produzindo quadros: o laço não pode dormir entre
/// quadros (atrasava a convergência e somava 30 ms por quadro).
// fonte: teste no app (2026-11-26).
const SESSION_BUSY_READ_MS: u64 = 1;
/// Máximo de mensagens drenadas por volta do laço antes de desenhar: as poses de câmera chegam a
/// 30–60 Hz e o quadro leva 40–100 ms; lendo **uma** por volta a fila crescia sem limite (atraso
/// crescente ao andar, mudança de direção demorando). A pose aplicada é sempre a mais nova.
// fonte: teste no app (2026-11-26).
const SESSION_DRAIN_MAX: u32 = 256;

struct Peer {
    ws: WebSocket<TcpStream>,
    started: Instant,
    auth_required: bool,
    authed: bool,
    nonce_plugin: String,
    hello_render: Option<HelloRender>,
    /// `welcome.granted`; `None` até o welcome, quando a checagem de capacidade começa.
    granted: Option<Vec<String>>,
    bad_binary: u64,
    /// `welcome.render.outputRoots`: allowlist do still. Vazio recusa todo `dir` (`bad_output`,
    /// M3): não existe fallback para `/tmp` no perfil nativo.
    output_roots: Vec<PathBuf>,
    /// Job de captura da conexão; não sobrevive à queda do socket (`A1-RR`).
    job: Option<ActiveJob>,
    /// `jobId` já admitidos nesta conexão (inclusive terminais). Um `render.cancel` para um id
    /// daqui é idempotente (`PROTOCOLO §3.12`): só `ack`, sem `unknown_job`.
    known_jobs: BTreeSet<String>,
    /// Última `(fase, etapa)` do job registrada no log e o instante em que o job começou (diagnóstico do `render.log`).
    job_log: Option<(String, Instant)>,
    /// Fila de baixa prioridade para esferas PBR (`G-materiais-vivo`).
    material_queue: MaterialPreviewQueue,
    /// Forma/giro das miniaturas pedidas, por hash (o hash do pedido já os distingue).
    preview_extras: std::collections::HashMap<String, PreviewExtras>,
    /// Grafo leve dedicado às esferas 96/256 px (nunca disputa o canvas principal da prévia).
    studio_graph: Option<FrameGraph>,
    /// Cache em disco de esferas renderizadas, quando `HESTIA_SPHERE_CACHE_DIR` está definido.
    sphere_cache: Option<SphereDiskCache>,
}

impl Drop for Peer {
    fn drop(&mut self) {
        if let Some(job) = self.job.take() {
            // Cancelamento e join: nenhuma thread de job sobrevive à conexão nem deixa `.part`.
            let _ = job.cancel();
        }
    }
}

#[allow(clippy::result_large_err)]
impl Peer {
    fn now_ms(&self) -> u64 {
        u64::try_from(self.started.elapsed().as_millis()).unwrap_or(u64::MAX)
    }

    fn now_ns(&self) -> u64 {
        u64::try_from(self.started.elapsed().as_nanos()).unwrap_or(u64::MAX)
    }

    fn send_value(&mut self, value: Value) -> Result<(), WsError> {
        self.ws.send(WsMessage::text(value.to_string()))
    }

    /// Quadro binário transiente (`kind=2` de prévia); sem `seq`/`ack` (`PROTOCOLO §1.6`).
    fn send_binary(&mut self, bytes: Vec<u8>) -> Result<(), WsError> {
        self.ws.send(WsMessage::Binary(bytes))
    }

    /// Numera (janela de 8) e escreve o que a janela permitir.
    fn send_numbered(&mut self, value: Value, dispatch: &mut Dispatch) -> Result<(), WsError> {
        let now = self.now_ms();
        let ready = dispatch.sequencer.push(value, now);
        for value in ready {
            self.send_value(value)?;
        }
        Ok(())
    }

    /// Libera a janela depois de um `ack` e descarrega a fila.
    fn acknowledge(&mut self, ack: u32, dispatch: &mut Dispatch) -> Result<(), WsError> {
        if !dispatch.sequencer.acknowledge(ack) {
            return Ok(());
        }
        let now = self.now_ms();
        for value in dispatch.sequencer.flush(now) {
            self.send_value(value)?;
        }
        Ok(())
    }

    fn send_ack(&mut self, seq: u32) -> Result<(), WsError> {
        self.send_value(json!({ "t": "ack", "ack": seq }))
    }

    /// Fecha a conexão de forma explícita (`close` + flush) para que o último quadro
    /// (`error`/`bye`) chegue ao cliente antes do FIN — o fechamento por deadline não pode
    /// depender do timing do drop do socket (`ARQUITETURA-RUST §6.2`).
    fn fechar(&mut self) {
        let _ = self.ws.send(WsMessage::Close(None));
        let _ = self.ws.flush();
    }
}

/// Roda uma conexão até terminar e encerra o que é dela quando o socket cai (`A1-RR`).
#[allow(clippy::too_many_arguments)]
pub fn run_connection(
    ws: WebSocket<TcpStream>,
    state: &mut HostState,
    retained: &mut Retained,
    mode: &AuthMode,
    lockout: &mut Lockout,
    logger: &Arc<Logger>,
    shutdown: &Shutdown,
    hello_config: &HelloConfig,
    limits: &ProtocolLimits,
) -> End {
    let mut preview: Option<PreviewRenderer> = None;
    let end = run_connection_inner(ws, state, retained, mode, lockout, logger, shutdown, hello_config, limits, &mut preview);
    match end {
        End::Closed(_) => {
            // `A1-RR`: job ativo não sobrevive à queda. Sem encerrar aqui, toda reconexão herdaria
            // `busy` e o snapshot do `hello.resume` seria recusado por `JobActive` para sempre.
            if let Some(outcome) = retained.dispatch.abort_job(&mut retained.scene) {
                log_job_released(logger, "queda da conexão", &outcome);
            }
            if let Some(graph) = preview.take().and_then(PreviewRenderer::into_graph) {
                retained.preview_graph = Some(graph);
            }
        }
        End::Quit(_) => {
            drop(preview.take());
            retained.preview_graph = None;
        }
    }
    end
}

/// Corpo de [`run_connection`]; os terminais `End::Closed` são tratados pelo chamador.
#[allow(clippy::too_many_arguments)]
fn run_connection_inner(
    ws: WebSocket<TcpStream>,
    state: &mut HostState,
    retained: &mut Retained,
    mode: &AuthMode,
    lockout: &mut Lockout,
    logger: &Arc<Logger>,
    shutdown: &Shutdown,
    hello_config: &HelloConfig,
    limits: &ProtocolLimits,
    preview: &mut Option<PreviewRenderer>,
) -> End {
    let auth_required = mode.token().is_some();
    state.authenticated = false;
    logger.set_session(None);

    let Retained {
        session_id,
        scene,
        dispatch,
        preview_warmup,
        preview_graph,
    } = retained;
    if let Some(outcome) = dispatch.begin_connection(scene, 0) {
        log_job_released(logger, "início da conexão", &outcome);
    }
    let mut channel = SceneChannel::new(*limits);
    // Produtor da prévia (`F1.10`): criado só quando a fase chega a `Preview`. Falha de GPU/canal
    // desliga o loop nesta conexão (não derruba a sessão); os frames são transientes.
    let mut preview_off = false;
    let mut preview_errors = 0_u64;
    let mut preview_recovery = RecuperacaoGpu::nova();
    // W35a: no tique seguinte ao terminal do still, rearma a janela da prévia para o quadro
    // normal substituir a imagem acumulada (o gate rejeitaria a mesma chave).
    let mut capture_was_active = false;
    let mut preview_busy = false;
    let mut peer = Peer {
        ws,
        started: Instant::now(),
        auth_required,
        authed: false,
        nonce_plugin: auth::novo_nonce(),
        hello_render: None,
        granted: None,
        bad_binary: 0,
        output_roots: Vec::new(),
        job: None,
        known_jobs: BTreeSet::new(),
        job_log: None,
        material_queue: MaterialPreviewQueue::new(),
        preview_extras: std::collections::HashMap::new(),
        studio_graph: None,
        sphere_cache: std::env::var_os("HESTIA_SPHERE_CACHE_DIR").map(|dir| SphereDiskCache::new(PathBuf::from(dir))),
    };

    let resume = session_id.as_deref().map(|id| (id.to_owned(), scene.revision()));
    let requested_resume = resume.is_some();
    let hello = build_hello(
        hello_config,
        &peer.nonce_plugin,
        auth_required,
        resume.as_ref().map(|(id, rev)| (id.as_str(), *rev)),
    );
    peer.hello_render = hello.render.clone();
    // A `Message` é a forma de fio com o discriminante `t`; `HelloMsg` sozinho não o carrega.
    let hello_value = match serde_json::to_value(Message::Hello(hello)) {
        Ok(value) => value,
        Err(e) => return End::Closed(format!("hello: {e}")),
    };
    if let Err(e) = peer.send_numbered(hello_value, dispatch) {
        return End::Closed(format!("hello: {e}"));
    }
    logger.info(
        "session",
        &format!(
            "hello 1.2 (token: {}, prévia: {:?}, revisão: {}, resume: {})",
            if auth_required { "exigido" } else { "desligado" },
            hello_config.preview,
            scene.revision(),
            requested_resume
        ),
    );

    loop {
        if shutdown.is_stopped() {
            let _ = peer.send_value(json!({ "t": "bye", "reason": "parent_exited" }));
            return End::Quit("parent_exited".to_owned());
        }
        // Deadline de pré-auth (`ARQUITETURA-RUST §6.2`): `ping`/`ack` não renovam esta janela, e
        // uma conexão muda não segura o slot único indefinidamente.
        if peer.auth_required && !peer.authed && peer.now_ms() > HANDSHAKE_TIMEOUT_MS {
            logger.warn("auth", "conexão não provou o token dentro de 5 s");
            let _ = peer.send_value(json!({
                "t": "error",
                "error": { "code": "not_handshaken", "message": "autenticação não concluída em 5 s", "fatal": true }
            }));
            peer.fechar();
            return End::Closed("auth_timeout".to_owned());
        }

        // Drena TODAS as mensagens já recebidas antes de desenhar (a pose mais nova vence); a
        // primeira leitura espera pouco quando a prévia está produzindo quadros.
        // W60: com quadro em voo o laço acorda em 1 ms — o orçamento mede submissão → leitura
        // pronta; o timeout ocioso de 30 ms quantizaria o tempo e degradaria a prévia sem motivo.
        // Pose coalescida pelo portão de 60 Hz também acorda em 1 ms: sem isto a última pose de um gesto esperava até
        // 30 ms (o timeout ocioso) para ser aplicada.
        let nativo_cam_pendente = crate::nativo::link().is_some_and(|l| l.shared.has_pending_camera());
        let wait = if preview_busy
            || nativo_cam_pendente
            || dispatch.camera.pending().is_some()
            || preview.as_ref().is_some_and(PreviewRenderer::aguardando_leitura)
        {
            SESSION_BUSY_READ_MS
        } else {
            SESSION_IDLE_READ_MS
        };
        let _ = peer.ws.get_ref().set_read_timeout(Some(std::time::Duration::from_millis(wait)));
        let mut drained = 0_u32;
        loop {
            match peer.ws.read() {
                Ok(WsMessage::Text(txt)) => {
                    if peer.authed || !peer.auth_required {
                        dispatch.heartbeat.note_seen(peer.now_ms());
                    }
                    let result = on_text(
                        &mut peer,
                        scene,
                        dispatch,
                        session_id,
                        mode,
                        lockout,
                        logger,
                        &txt,
                        limits,
                        &mut channel,
                        requested_resume,
                        preview,
                    );
                    if let Err(end) = result {
                        return end;
                    }
                }
                Ok(WsMessage::Binary(frame)) => {
                    if peer.authed || !peer.auth_required {
                        dispatch.heartbeat.note_seen(peer.now_ms());
                    }
                    if let Err(end) = on_binary(&mut peer, scene, dispatch, logger, &frame, &mut channel) {
                        return end;
                    }
                }
                Ok(WsMessage::Close(_)) => {
                    channel.discard_pending();
                    return End::Closed("fechado pelo host".to_owned());
                }
                Ok(_) => {}
                Err(WsError::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => break,
                Err(e) => {
                    channel.discard_pending();
                    return End::Closed(format!("{e}"));
                }
            }
            drained += 1;
            if drained >= SESSION_DRAIN_MAX {
                break;
            }
            let _ = peer.ws.get_ref().set_read_timeout(Some(std::time::Duration::from_millis(SESSION_BUSY_READ_MS)));
        }

        let now = peer.now_ms();
        let tick = dispatch.tick(&mut channel, scene, now);
        if let Some(heartbeat) = tick.heartbeat {
            match heartbeat {
                HeartbeatAction::Ping { n } => {
                    if let Err(e) = peer.send_value(json!({ "t": "ping", "n": n })) {
                        return End::Closed(format!("ping: {e}"));
                    }
                }
                HeartbeatAction::Timeout { silent_ms } => {
                    logger.warn("session", &format!("heartbeat_timeout após {silent_ms} ms"));
                    let _ = peer.send_value(json!({
                        "t": "error",
                        "error": { "code": "heartbeat_timeout", "message": "sem sinal do host", "fatal": true }
                    }));
                    return End::Closed("heartbeat_timeout".to_owned());
                }
                HeartbeatAction::Idle => {}
            }
        }
        if let Some(seq) = tick.ack_timeout {
            // Antes da prova do token, quem fecha a conexão é a janela de handshake (5 s): o
            // `hello` numerado fica em voo e não pode disparar `ack_timeout` no mesmo instante.
            if !(peer.auth_required && !peer.authed) {
                logger.warn("session", &format!("ack_timeout na seq {seq}"));
                let _ = peer.send_value(json!({
                    "t": "error",
                    "error": { "code": "ack_timeout", "message": format!("sem ack para a seq {seq}"), "fatal": true }
                }));
                return End::Closed("ack_timeout".to_owned());
            }
        }
        if let Some(response) = tick.scene {
            let t_leitura = crate::perfil_edicao::iniciar();
            if let Err(end) = emit_scene_response(&mut peer, scene, dispatch, logger, response, "scene") {
                return end;
            }
            crate::perfil_edicao::comecar_revisao(scene.revision(), crate::perfil_edicao::decorrido_ms(t_leitura));
        }
        if let Some(pose) = tick.camera {
            logger.debug("camera", &format!("cameraRev {} aplicado (30 Hz)", pose.revision));
        }
        // Canal nativo de câmera (Bloco A): prioridade sobre WebSocket, sempre a pose mais recente.
        if let Some(link) = crate::nativo::link() {
            if let Some(nativa) = link.shared.take_latest_camera() {
                if dispatch.camera.apply_priority(nativa.revision, nativa.camera, now) && crate::medida_quadro::ATIVA {
                    dispatch.chegadas_camera.anotar(nativa.revision, nativa.published_at);
                }
            }
        }
        // Prévia: só depois da primeira cena **e** do primeiro settings (`SessionPhase::Preview`).
        // O frame atualiza cena/câmera/settings mais recentes; mudanças na janela de 33 ms colapsam
        // numa só renderização (nunca numa fila).
        // Durante um job a prévia é pausada (`ARQUITETURA-RUST §6.1`): o still usa o mesmo device
        // e a thread de controle precisa continuar lendo o socket — é a leitura que percebe a
        // queda da conexão e encerra o job (`A1-RR`).
        if dispatch.job_active() {
            capture_was_active = true;
        } else if capture_was_active {
            if let Some(renderer) = preview.as_mut() {
                renderer.resume_after_capture();
            }
            capture_was_active = false;
        }
        // A fase sobrevive à queda (o `resume` reaproveita a cena), mas nada de prévia sai antes do `welcome`: durante a
        // identificação o host só aceita a resposta dela, e um aviso de preparo no meio derrubava toda reconexão.
        if peer.granted.is_some() && dispatch.phase() == SessionPhase::Preview && !dispatch.job_active() {
            if let Some(end) = render_preview(
                &mut preview_busy,
                &mut peer,
                preview,
                preview_graph,
                preview_warmup,
                &mut preview_off,
                &mut preview_errors,
                &mut preview_recovery,
                scene,
                dispatch,
                logger,
                hello_config.preview,
            ) {
                return end;
            }
            peer.material_queue
                .set_camera_moving(preview.as_ref().is_some_and(PreviewRenderer::is_camera_moving));
            if !preview_busy {
                if let Some(end) = drain_material_preview_tick(&mut peer, dispatch, logger) {
                    return end;
                }
            }
        }
        if let Some(end) = poll_job(&mut peer, scene, dispatch, logger, preview) {
            return end;
        }
    }
}

fn emit_prepare_stage(peer: &mut Peer, stage: PrepareStage, warmup_hit: Option<bool>, elapsed_ms: Option<f64>) {
    let msg = Message::RenderPrepareStage(RenderPrepareStageMsg {
        envelope: Envelope::default(),
        stage,
        warmup_hit,
        elapsed_ms,
    });
    if let Ok(value) = serde_json::to_value(msg) {
        let _ = peer.send_value(value);
    }
}

fn emit_warmup(peer: &mut Peer, estado: EstadoAquecimento, elapsed_ms: Option<f64>) {
    let state = match estado {
        EstadoAquecimento::Pendente => WarmupState::Pendente,
        EstadoAquecimento::Pronto => WarmupState::Pronto,
        EstadoAquecimento::Falhou => WarmupState::Falhou,
    };
    let msg = Message::RenderWarmup(RenderWarmupMsg {
        envelope: Envelope::default(),
        state,
        elapsed_ms,
    });
    if let Ok(value) = serde_json::to_value(msg) {
        let _ = peer.send_value(value);
    }
}

/// Um tique do loop de prévia: abre o renderer sob demanda, escolhe a câmera corrente e publica.
#[allow(clippy::too_many_arguments)]
fn render_preview(
    busy: &mut bool,
    peer: &mut Peer,
    preview: &mut Option<PreviewRenderer>,
    preview_graph: &mut Option<FrameGraph>,
    preview_warmup: &mut Option<Aquecimento<FrameGraph>>,
    off: &mut bool,
    errors: &mut u64,
    recovery: &mut RecuperacaoGpu,
    scene: &SceneState,
    dispatch: &Dispatch,
    logger: &Arc<Logger>,
    announced: PreviewChannel,
) -> Option<End> {
    *busy = false;
    // 0.2.8: dentro do app a prévia desenha na janela (`nativo`) e o `hello` anuncia `none`
    // (nenhum pixel no fio); o elo instalado pelo app liga o modo nativo.
    let native = crate::nativo::link();
    if *off || (announced == PreviewChannel::None && native.is_none()) {
        if announced == PreviewChannel::None {
            *preview_warmup = None;
            *preview_graph = None;
        }
        return None;
    }
    // Rede de segurança: sem job ativo a prévia sempre tem o grafo da GPU. Se ele se perdeu (captura
    // que terminou sem devolvê-lo, falha de GPU), o renderer é reaberto em vez de ficar mudo para
    // sempre — foi o que congelava a vista depois de cancelar a captura.
    if peer.job.is_none() && preview.as_ref().is_some_and(|renderer| !renderer.has_graph()) {
        logger.warn("preview", "prévia sem o grafo da GPU e sem job ativo; reabrindo a prévia");
        *preview = None;
    }
    if dispatch.preview_paused() && preview.is_none() {
        return None;
    }
    if preview.is_none() {
        match recovery.pode_reabrir(peer.now_ms()) {
            AcaoRecuperacao::Aguardar { .. } => return None,
            AcaoRecuperacao::CairParaPreviaSimples => {
                *off = true;
                logger.warn("preview", "prévia nativa indisponível após as tentativas; usando a prévia simples do app");
                return None;
            }
            AcaoRecuperacao::Reabrir => {}
        }
        if let Some(link) = &native {
            // Sem retângulo da interface ainda: espera (não é falha, só não há onde desenhar).
            if link.shared.is_closed() || link.shared.size() == (0, 0) {
                return None;
            }
        }
        emit_prepare_stage(peer, PrepareStage::MateriaisShaders, None, None);
        let opened = match &native {
            Some(link) => PreviewRenderer::open_native(Arc::clone(link)),
            None => PreviewRenderer::open_with_graph(preview_graph.take(), preview_warmup.as_mut()),
        };
        match opened {
            Ok(renderer) => {
                let (width, height) = renderer.base_dimensions();
                let hit = renderer.warmup_hit();
                logger.info(
                    "preview",
                    &format!(
                        "prévia ativa: {width}×{height} a 30 Hz (canal {}; 0,5 durante a interação; warmup_hit={hit})",
                        crate::preview::canal_nome(renderer.channel())
                    ),
                );
                emit_prepare_stage(peer, PrepareStage::Iluminacao, Some(hit), None);
                recovery.registrar_sucesso();
                *preview = Some(renderer);
            }
            Err(reason) => {
                // Perda de GPU/canal na abertura: agenda uma nova tentativa com recuo; depois do
                // limite, cai para a prévia simples do app em vez de ficar tentando a cada tique.
                let acao = recovery.registrar_falha(peer.now_ms());
                if acao == AcaoRecuperacao::CairParaPreviaSimples {
                    logger.warn(
                        "preview",
                        &format!("prévia desativada após o limite de tentativas ({reason}); usando a prévia simples do app"),
                    );
                    *off = true;
                } else {
                    logger.warn("preview", &format!("prévia falhou ao abrir ({reason}); nova tentativa com recuo"));
                }
                return None;
            }
        }
    }
    let renderer = preview.as_mut()?;
    let applied = dispatch.settings.current()?;
    let era_primeiro_quadro = renderer.rendered() == 0;
    // A pose aplicada da câmera vence; sem `camera.update` ainda, o snapshot é a câmera da cena
    // (`CONTRATO-CENA §3.7`) e o primeiro frame não espera o host.
    let pose_ativa = if renderer.sem_fila_ativo() {
        dispatch.camera.latest_pose()
    } else {
        dispatch.camera.pose()
    };
    let (camera, camera_revision) = match pose_ativa {
        Some(pose) => match camera_to_core(&pose.camera) {
            Ok(camera) => (camera, pose.revision),
            Err(reason) => {
                *errors = errors.saturating_add(1);
                if *errors <= 3 {
                    logger.warn("preview", &format!("câmera da prévia inválida: {reason}"));
                }
                return None;
            }
        },
        None => (*scene.camera()?, 0),
    };
    let input = PreviewInput {
        now_ms: peer.now_ms(),
        timestamp_ns: peer.now_ns(),
        scene,
        camera: &camera,
        camera_revision,
        settings: &applied.settings,
        settings_revision: applied.revision,
        settings_class: applied.class.as_ref(),
        overrides: dispatch.overrides.applied_count(),
    };
    renderer.set_perf_override(dispatch.perf_override());
    renderer.set_highlight(dispatch.highlight().cloned());
    if crate::medida_quadro::ATIVA {
        renderer.set_chegada_camera(dispatch.chegadas_camera.de(camera_revision));
    }
    renderer.set_paused(dispatch.preview_paused());
    let tick_started = Instant::now();
    let result = renderer.tick(input);
    let eventos_aquecimento = renderer.take_warmup_events();
    for evento in &eventos_aquecimento {
        logger.info(
            "warmup",
            &format!("aquecimento da captura: {} ({} ms)", evento.estado.como_str(), evento.decorrido_ms),
        );
        emit_warmup(peer, evento.estado, Some(evento.decorrido_ms as f64));
    }
    let tick_ms = tick_started.elapsed().as_secs_f64() * 1_000.0;
    let perfil = std::env::var_os("HESTIA_PREVIEW_PERFIL").is_some();
    match result {
        Ok(Some(bytes)) => {
            let len = bytes.len();
            let send_started = Instant::now();
            if let Err(error) = peer.send_binary(bytes) {
                return Some(End::Closed(format!("prévia: {error}")));
            }
            let send_ms = send_started.elapsed().as_secs_f64() * 1_000.0;
            crate::perfil_edicao::finalizar_quadro(tick_ms, send_ms);
            if perfil && tick_ms + send_ms > 40.0 {
                let p = renderer.take_profile();
                logger.info(
                    "perfil",
                    &format!(
                        "quadro lento: tique {tick_ms:.1} ms (render {:.1} ms, settling {}) envio {send_ms:.1} ms {len} B; passes [{}]",
                        p.as_ref().map_or(0.0, |p| p.render_ms),
                        p.as_ref().is_some_and(|p| p.settling),
                        p.as_ref().map_or("", |p| p.passes.as_str())
                    ),
                );
            }
            renderer.note_ws_sent(len);
            if era_primeiro_quadro && renderer.rendered() > 0 {
                emit_prepare_stage(peer, PrepareStage::Pronto, Some(renderer.warmup_hit()), Some(tick_ms + send_ms));
            }
            *busy = true;
        }
        Ok(None) => {
            if renderer.is_native() {
                // Sem pixels no fio: o "primeiro quadro" é o primeiro apresentado na janela.
                if renderer.rendered() > 0 {
                    crate::perfil_edicao::finalizar_quadro(tick_ms, 0.0);
                }
                if era_primeiro_quadro && renderer.rendered() > 0 {
                    emit_prepare_stage(peer, PrepareStage::Pronto, Some(renderer.warmup_hit()), Some(tick_ms));
                }
                *busy = renderer.aguardando_leitura();
            }
            if renderer.is_paused() && !renderer.aguardando_leitura() {
                *busy = false;
            }
            if perfil && tick_ms > 40.0 {
                let p = renderer.take_profile();
                logger.info(
                    "perfil",
                    &format!(
                        "tique lento sem envio: {tick_ms:.1} ms (render {:.1} ms, settling {}); passes [{}]",
                        p.as_ref().map_or(0.0, |p| p.render_ms),
                        p.as_ref().is_some_and(|p| p.settling),
                        p.as_ref().map_or("", |p| p.passes.as_str())
                    ),
                );
            }
        }
        Err(reason) => {
            *errors = errors.saturating_add(1);
            renderer.note_failure();
            // Um erro de GPU se repete a cada janela; logar as primeiras três evita encher o
            // JSONL a 30 Hz sem esconder que a prévia não está saindo.
            if *errors <= 3 {
                logger.warn("preview", &format!("frame da prévia falhou: {reason}"));
            }
            let acao = recovery.registrar_falha(peer.now_ms());
            if acao == AcaoRecuperacao::CairParaPreviaSimples {
                logger.warn("preview", "limite de recuperação da prévia esgotado; usando a prévia simples do app");
                *off = true;
            }
            // Recria device/pipelines/cena na próxima tentativa: o grafo antigo pode estar inválido.
            *preview = None;
            return None;
        }
    }
    None
}

/// Drena no máximo 1 esfera PBR enfileirada por tique ocioso da prévia (G-materiais-vivo).
fn drain_material_preview_tick(peer: &mut Peer, dispatch: &mut Dispatch, logger: &Arc<Logger>) -> Option<End> {
    let job = peer.material_queue.pop_next()?;
    if let Some(cached) = peer.sphere_cache.as_ref().and_then(|c| c.get(&job.hash, job.size)) {
        let encoded = base64::engine::general_purpose::STANDARD.encode(cached);
        let reply = Message::RenderMaterialPreviewResult(RenderMaterialPreviewResultMsg {
            envelope: Envelope {
                seq: None,
                id: None,
                re: job.reply_id,
            },
            hash: job.hash,
            size: job.size,
            mime: "image/png".to_owned(),
            thumb_base64: Some(encoded),
            cached: true,
            error: None,
        });
        if let Ok(value) = serde_json::to_value(reply) {
            if let Err(e) = peer.send_numbered(value, dispatch) {
                return Some(End::Closed(format!("materialPreview.result: {e}")));
            }
        }
        return None;
    }

    let extras = peer.preview_extras.remove(&job.hash).unwrap_or_default();
    if peer.studio_graph.is_none() {
        match FrameGraph::new(job.size, job.size) {
            Ok(graph) => peer.studio_graph = Some(graph),
            Err(err) => {
                let reply = Message::RenderMaterialPreviewResult(RenderMaterialPreviewResultMsg {
                    envelope: Envelope {
                        seq: None,
                        id: None,
                        re: job.reply_id,
                    },
                    hash: job.hash,
                    size: job.size,
                    mime: "image/png".to_owned(),
                    thumb_base64: None,
                    cached: false,
                    error: Some(format!("studio_graph: {err}")),
                });
                if let Ok(value) = serde_json::to_value(reply) {
                    let _ = peer.send_numbered(value, dispatch);
                }
                return None;
            }
        }
    }

    let graph = peer.studio_graph.as_mut()?;
    let reply = match render_studio_png(graph, job.material, job.textures, job.size, job.studio, extras) {
        Ok(png_bytes) => {
            if let Some(cache) = peer.sphere_cache.as_ref() {
                let _ = cache.put(&job.hash, job.size, &png_bytes);
            }
            let encoded = base64::engine::general_purpose::STANDARD.encode(png_bytes);
            RenderMaterialPreviewResultMsg {
                envelope: Envelope {
                    seq: None,
                    id: None,
                    re: job.reply_id,
                },
                hash: job.hash,
                size: job.size,
                mime: "image/png".to_owned(),
                thumb_base64: Some(encoded),
                cached: false,
                error: None,
            }
        }
        Err(err) => {
            logger.debug("materialPreview", &format!("esfera {}: {err}", job.hash));
            RenderMaterialPreviewResultMsg {
                envelope: Envelope {
                    seq: None,
                    id: None,
                    re: job.reply_id,
                },
                hash: job.hash,
                size: job.size,
                mime: "image/png".to_owned(),
                thumb_base64: None,
                cached: false,
                error: Some(err),
            }
        }
    };
    if let Ok(value) = serde_json::to_value(Message::RenderMaterialPreviewResult(reply)) {
        if let Err(e) = peer.send_numbered(value, dispatch) {
            return Some(End::Closed(format!("materialPreview.result: {e}")));
        }
    }
    None
}

/// Progresso/terminal do job da conexão. O job roda em thread própria; aqui só se escreve
/// `render.job.progress`/`render.job.done`/`render.job.error` e se libera a sessão (`§5`/`§6.3`).
fn poll_job(peer: &mut Peer, scene: &mut SceneState, dispatch: &mut Dispatch, logger: &Arc<Logger>, preview: &mut Option<PreviewRenderer>) -> Option<End> {
    // W35a: o still publica o acumulado no canal da prévia (≤4 Hz). O único escritor continua
    // sendo o laço de controle — o job só deixa o quadro mais novo numa caixa de profundidade 1.
    let mut lives = Vec::new();
    if let Some(job) = &peer.job {
        while let Some(live) = job.take_live_frame() {
            lives.push(live);
        }
    }
    for live in lives {
        let Some(renderer) = preview.as_mut() else {
            continue;
        };
        match renderer.publish_capture(live.width, live.height, &live.pixels, peer.now_ns()) {
            Ok(Some(bytes)) => {
                let len = bytes.len();
                if let Err(e) = peer.send_binary(bytes) {
                    return Some(End::Closed(format!("prévia da captura: {e}")));
                }
                renderer.note_ws_sent(len);
            }
            Ok(None) => {}
            Err(reason) => logger.warn("preview", &format!("quadro da captura recusado: {reason}")),
        }
    }
    let events = peer.job.as_ref().map(ActiveJob::drain_progress).unwrap_or_default();
    for event in &events {
        // Log em `info` só nas trocas de fase/etapa e a cada ~10 % dos blocos: o `render.log` conta onde o job está
        // (quase não loga o resto) sem inundar o arquivo.
        let marca = format!("{}/{}", event.phase, event.stage.unwrap_or("-"));
        let (marca_antiga, inicio) = peer.job_log.clone().unwrap_or_else(|| (String::new(), Instant::now()));
        let decimo = event
            .done
            .zip(event.total)
            .filter(|&(_, total)| total > 0)
            .map(|(done, total)| done * 10 / total);
        let marca_completa = format!("{marca}#{}", decimo.map_or_else(String::new, |d| d.to_string()));
        if marca_antiga != marca_completa {
            logger.info(
                "job",
                &format!(
                    "job {}: {} (fração {:.2}{}) +{:.1}s",
                    event.job_id,
                    marca,
                    event.fraction,
                    event.done.zip(event.total).map_or_else(String::new, |(d, t)| format!(", blocos {d}/{t}")),
                    inicio.elapsed().as_secs_f64()
                ),
            );
            peer.job_log = Some((marca_completa, inicio));
        }
    }
    for event in events {
        let value = job_progress_json(&event);
        if let Err(e) = peer.send_value(value) {
            return Some(End::Closed(format!("job.progress: {e}")));
        }
    }
    if !peer.job.as_ref().is_some_and(ActiveJob::is_finished) {
        return None;
    }
    let job = peer.job.take()?;
    let job_id = job.job_id().to_owned();
    let (outcome, returned_graph) = job.finish_with_graph();
    if let (Some(graph), Some(renderer)) = (returned_graph, preview.as_mut()) {
        renderer.restore_capture_graph(graph);
    }
    let buffered = dispatch.finish_job(scene);
    let mut terminal_error = None;
    if let Some(buffered) = &buffered {
        dispatch.note_scene_warnings(scene.warnings().len());
        if let Some(reason) = buffered.resync {
            let id = dispatch.next_resync_id();
            if let Err(e) = peer.send_numbered(resync_json(reason, id), dispatch) {
                return Some(End::Closed(format!("resync: {e}")));
            }
        }
        if let Some(error) = &buffered.error {
            logger.warn("job", &format!("terminal do job falhou: {error:?}"));
        }
        // A2: um `done` já gravado **não** pode virar `stale_scene` porque um delta bufferizado
        // deixou de aplicar. A cena pede `scene.resync` e o job continua anunciado como done
        // (`PROTOCOLO §6.3`, `CONTRATO-CENA §4.6`).
        if outcome.is_done() {
            if buffered.error.is_some() {
                logger.warn("job", &format!("job {job_id}: delta bufferizado não aplicou; done preservado com scene.resync"));
            }
        } else {
            terminal_error = job_terminal_error(buffered, &job_id, None);
        }
    }
    let duracao = peer.job_log.take().map_or(0.0, |(_, inicio)| inicio.elapsed().as_secs_f64());
    match &outcome {
        StillOutcome::Done(done) => {
            if let Some(perfil) = done.stats.perfil_etapas.as_ref().and_then(crate::perfil_etapas::RegistrarEtapas::de_json) {
                logger.info("job", &format!("job {job_id} perfil por etapa:\n{}", perfil.tabela()));
            }
            logger.info(
                "job",
                &format!(
                    "job {job_id} concluído em {duracao:.1}s (done com hash; denoised={:?} aviso={:?})",
                    done.stats.denoised, done.stats.denoise_warning
                ),
            );
        }
        StillOutcome::Failed(error) => logger.warn(
            "job",
            &format!("job {job_id} terminou em erro após {duracao:.1}s: {:?} — {}", error.code, error.message),
        ),
    }
    let message = terminal_error.unwrap_or_else(|| outcome.to_value());
    if let Err(e) = peer.send_numbered(message, dispatch) {
        return Some(End::Closed(format!("job.terminal: {e}")));
    }
    None
}

fn job_progress_json(event: &JobProgressEvent) -> Value {
    let mut value = json!({
        "t": "render.job.progress",
        "jobId": event.job_id,
        "phase": event.phase,
        "fraction": event.fraction
    });
    // W35a: contagem de amostras e ETA; `total` ausente em "até eu parar".
    if let Some(done) = event.done {
        value["done"] = Value::from(done);
    }
    if let Some(total) = event.total {
        value["total"] = Value::from(total);
    }
    if let Some(eta_ms) = event.eta_ms {
        value["etaMs"] = Value::from(eta_ms);
    }
    if let Some(samples_done) = event.samples_done {
        value["samplesDone"] = Value::from(samples_done);
    }
    // W75: etapa da preparação; campo aditivo, ausente nas amostras e no backend antigo.
    if let Some(stage) = event.stage {
        value["stage"] = Value::from(stage);
    }
    if let Some(frame) = event.frame {
        value["frame"] = Value::from(frame);
    }
    if let Some(total_frames) = event.total_frames {
        value["totalFrames"] = Value::from(total_frames);
    }
    value
}

/// Valida e despacha um quadro de texto.
#[allow(clippy::too_many_arguments)]
fn on_text(
    peer: &mut Peer,
    scene: &mut SceneState,
    dispatch: &mut Dispatch,
    session_id: &mut Option<String>,
    mode: &AuthMode,
    lockout: &mut Lockout,
    logger: &Arc<Logger>,
    text: &str,
    limits: &ProtocolLimits,
    channel: &mut SceneChannel,
    requested_resume: bool,
    preview: &mut Option<PreviewRenderer>,
) -> Result<(), End> {
    let Ok(raw) = serde_json::from_str::<Value>(text) else {
        logger.warn("session", "JSON inválido recebido do host");
        let _ = peer.send_value(json!({
            "t": "error",
            "error": { "code": "bad_frame", "message": "JSON inválido", "fatal": false }
        }));
        return Ok(());
    };
    let kind = raw["t"].as_str().unwrap_or_default().to_owned();

    // Antes da prova do token, nada de cena/câmera/settings.
    if peer.auth_required && !peer.authed {
        match kind.as_str() {
            "ack" | "ping" | "pong" | "error" => {}
            // `bye` antes da prova fecha **a conexão**, não o processo: um cliente não
            // autenticado não derruba o sidecar.
            "bye" => {
                logger.warn("auth", "bye antes da autenticação");
                return Err(End::Closed("bye before auth".to_owned()));
            }
            "auth" => return on_auth(peer, dispatch, mode, lockout, logger, &raw),
            other => {
                let message = format!("mensagem {other:?} antes da autenticação");
                logger.warn("auth", &message);
                let _ = peer.send_value(json!({
                    "t": "error",
                    "error": { "code": "auth_failed", "message": message, "fatal": true }
                }));
                return Err(End::Closed("auth_failed".to_owned()));
            }
        }
    }

    // Tipos do 1.1 reaproveitados (`PROTOCOLO §3.14`) não existem no enum do 1.2.
    let legacy = LegacyKind::parse(&kind);
    if legacy.is_legacy() {
        return on_legacy(peer, scene, dispatch, logger, text, &raw, legacy, limits);
    }

    let message = match decode_str(text, limits) {
        Ok(message) => message,
        Err(error) => {
            if error.code == ErrorCode::UnknownType {
                logger.debug("session", &format!("mensagem desconhecida: {kind}"));
                let _ = peer.send_value(json!({ "t": "error", "error": error }));
                return Ok(());
            }
            logger.warn("session", &format!("quadro recusado: {} ({})", error.code.as_str(), error.message));
            // Erro de settings/feature dentro de um job é job-scoped (`PROTOCOLO §3.6/§3.13`);
            // o resto continua erro de sessão.
            let job = (kind == "render.still.request" || kind == "render.video.request")
                .then(|| raw["jobId"].as_str().or_else(|| raw["id"].as_str()).map(str::to_owned))
                .flatten()
                .zip(match error.code {
                    ErrorCode::InvalidSettings => Some(JobErrorCode::InvalidSettings),
                    ErrorCode::UnsupportedFeature => Some(JobErrorCode::UnsupportedFeature),
                    ErrorCode::Unsupported => Some(JobErrorCode::Unsupported),
                    ErrorCode::BadOutput => Some(JobErrorCode::BadOutput),
                    _ => None,
                })
                .map(|(job_id, code)| job_error_json(&job_id, raw["id"].as_str(), code, &error.message, None));
            // Mensagem numerada bem formada mas com campos inválidos: consome o `seq` e confirma
            // para a ordem não quebrar (`T-V1-009`; ack mesmo com erro).
            if let Some(seq) = error.seq {
                match dispatch.sequencer.accept(Some(seq), true) {
                    Ok(Inbound::Fresh { seq } | Inbound::Duplicate { seq }) => {
                        let _ = peer.send_ack(seq);
                    }
                    Ok(Inbound::Transient) => {}
                    Err(fatal) => {
                        let _ = peer.send_value(json!({ "t": "error", "error": fatal }));
                        return Err(End::Closed("out_of_order".to_owned()));
                    }
                }
            }
            let fatal = error.fatal;
            match job {
                Some(job) => {
                    peer.send_numbered(job, dispatch).map_err(|e| End::Closed(format!("job.error: {e}")))?;
                }
                None => {
                    let _ = peer.send_value(json!({ "t": "error", "error": error }));
                }
            }
            return if fatal { Err(End::Closed("protocol_error".to_owned())) } else { Ok(()) };
        }
    };

    let numbered = message.kind().requires_ack();
    let mut ack_after = None;
    if numbered {
        match dispatch.sequencer.accept(message.envelope().seq, true) {
            Ok(Inbound::Fresh { seq }) => ack_after = Some(seq),
            Ok(Inbound::Duplicate { seq }) => {
                // Duplicata de cena com blobs ainda pendente **não** pode ser acked antes dos
                // chunks (`PROTOCOLO §1.5`).
                if channel.pending_seq() != Some(seq) {
                    peer.send_ack(seq).map_err(|e| End::Closed(format!("ack: {e}")))?;
                }
                return Ok(());
            }
            Ok(Inbound::Transient) => {}
            Err(error) => {
                logger.warn("session", &format!("seq fora de ordem: {}", error.message));
                let _ = peer.send_value(json!({ "t": "error", "error": error }));
                return Err(End::Closed("out_of_order".to_owned()));
            }
        }
    }

    // `PROTOCOLO §2.3/§8`: cada mensagem confere a concessão do `welcome`. Antes do welcome a
    // lista ainda é `None` (a sessão está negociando); depois, `permission_denied` sem detalhe.
    if let Some(granted) = &peer.granted {
        if let Err(error) = message.check_capability(granted) {
            logger.warn("session", &format!("{} recusada: {}", message.kind(), error.code.as_str()));
            if let Some(seq) = ack_after {
                peer.send_ack(seq).map_err(|e| End::Closed(format!("ack: {e}")))?;
            }
            let _ = peer.send_value(json!({ "t": "error", "error": error }));
            return Ok(());
        }
    }

    let now = peer.now_ms();
    let end = match message {
        Message::SceneSnapshot(_) | Message::SceneDelta(_) => {
            // O ack da cena é do canal (depois dos blobs); não confirmar aqui.
            return on_scene(peer, scene, dispatch, logger, message, channel);
        }
        other => dispatch_message(peer, scene, dispatch, session_id, logger, other, now, requested_resume, preview),
    };

    if let Some(seq) = ack_after {
        peer.send_ack(seq).map_err(|e| End::Closed(format!("ack: {e}")))?;
    }
    match end {
        Some(end) => Err(end),
        None => Ok(()),
    }
}

/// Trata uma mensagem 1.2 já validada. `Some(end)` encerra a conexão/processo.
#[allow(clippy::too_many_arguments)]
fn dispatch_message(
    peer: &mut Peer,
    scene: &mut SceneState,
    dispatch: &mut Dispatch,
    session_id: &mut Option<String>,
    logger: &Arc<Logger>,
    message: Message,
    now: u64,
    requested_resume: bool,
    preview: &mut Option<PreviewRenderer>,
) -> Option<End> {
    match message {
        Message::Ack(ack) => {
            if let Err(e) = peer.acknowledge(ack.ack, dispatch) {
                return Some(End::Closed(format!("ack: {e}")));
            }
        }
        Message::Ping(ping) => {
            let _ = peer.send_value(json!({ "t": "pong", "n": ping.n }));
        }
        Message::Pong(_) => {}
        Message::Welcome(welcome) => {
            *session_id = Some(welcome.session_id.clone());
            peer.granted = Some(welcome.granted.clone());
            peer.output_roots = welcome
                .render
                .as_ref()
                .map(|render| render.output_roots.iter().map(PathBuf::from).collect())
                .unwrap_or_default();
            logger.set_session(Some(welcome.session_id.clone()));
            if !dispatch.heartbeat.set_interval_ms(u64::from(welcome.heartbeat_ms)) {
                logger.warn("session", "welcome.heartbeatMs fora da faixa; mantendo 5 s");
            }
            // Sessão nova na mesma conexão: nada da sessão anterior pode valer (câmera, settings, fase).
            if !welcome.resumed {
                if dispatch.phase() != SessionPhase::AwaitingScene {
                    dispatch.begin_session(now);
                } else {
                    dispatch.set_preview_paused(false);
                }
                if let Some(renderer) = preview.as_mut() {
                    renderer.begin_session();
                    emit_prepare_stage(peer, PrepareStage::MateriaisShaders, None, None);
                    emit_prepare_stage(peer, PrepareStage::Iluminacao, Some(true), None);
                }
            }
            dispatch.set_camera_mode(welcome.camera_mode);
            logger.info(
                "session",
                &format!(
                    "welcome protocolo {} sessão {} (resumed: {})",
                    welcome.protocol, welcome.session_id, welcome.resumed
                ),
            );
            if let Some(reason) = Dispatch::resume_mismatch(requested_resume, welcome.resumed) {
                logger.info("scene", "resume não casou; pedindo scene.resync");
                let id = dispatch.next_resync_id();
                if let Err(e) = peer.send_numbered(resync_json(reason, id), dispatch) {
                    return Some(End::Closed(format!("resync: {e}")));
                }
            }
            if dispatch.phase() != SessionPhase::Preview {
                logger.info("session", &format!("fase {}", dispatch.phase().as_str()));
            }
        }
        Message::CameraUpdate(update) => {
            log_camera(logger, dispatch.on_camera(update, now));
        }
        Message::SettingsSet(settings) => {
            let before = dispatch.phase();
            match dispatch.apply_settings(settings.settings_rev, settings.settings, now) {
                Ok(change) => {
                    logger.debug("settings", &format!("settings rev {}: {change:?}", settings.settings_rev));
                    let after = dispatch.phase();
                    if after != before {
                        logger.info("settings", &format!("fase {}", after.as_str()));
                    }
                }
                Err(error) => {
                    logger.warn("settings", &format!("settings recusado: {}", error.message));
                    let _ = peer.send_value(json!({ "t": "error", "error": error }));
                }
            }
        }
        Message::RenderPerfSet(perf) => {
            dispatch.set_perf_override(perf.level, perf.min_scale_pct);
            logger.debug(
                "settings",
                &format!("render.perf.set level={:?} minScalePct={:?}", perf.level, perf.min_scale_pct),
            );
        }
        Message::RenderHighlightSet(hl) => {
            let mode = match hl.mode {
                Some(render_protocol::HighlightMode::Outline) => render_raster::highlight_cpu::Mode::Outline,
                _ => render_raster::highlight_cpu::Mode::Pulse,
            };
            dispatch.set_highlight(&hl.material_ids, mode, peer.now_ms());
            logger.debug("settings", &format!("render.highlight.set n={} mode={mode:?}", hl.material_ids.len()));
        }
        Message::RenderCancel(cancel) => {
            let requested_active = dispatch.job_id() == Some(cancel.job_id.as_str());
            let known = peer.known_jobs.contains(&cancel.job_id);
            let Some(active) = peer.job.take() else {
                if !requested_active {
                    if known {
                        // A1: job já terminal nesta conexão. Repetir o cancel (ou cancelar depois
                        // do `done`) é idempotente: só o `ack`, nunca `unknown_job` (`§3.12`).
                        logger.info("job", &format!("render.cancel idempotente para o job terminal {}", cancel.job_id));
                        return None;
                    }
                    logger.info("job", &format!("render.cancel de job inexistente {}", cancel.job_id));
                    let error = job_error_json(
                        &cancel.job_id,
                        cancel.envelope.id.as_deref(),
                        JobErrorCode::UnknownJob,
                        "no render job is active with this jobId",
                        None,
                    );
                    if let Err(e) = peer.send_numbered(error, dispatch) {
                        return Some(End::Closed(format!("job.error: {e}")));
                    }
                    return None;
                }
                // Sem thread não deveria existir job reservado; libera a sessão mesmo assim.
                let outcome = dispatch.finish_job(scene);
                if let Some(outcome) = &outcome {
                    log_job_released(logger, "render.cancel sem thread", outcome);
                }
                let message = job_error_json(
                    &cancel.job_id,
                    cancel.envelope.id.as_deref(),
                    JobErrorCode::Cancelled,
                    "job cancelado",
                    Some(json!({ "removedPart": true })),
                );
                if let Err(e) = peer.send_numbered(message, dispatch) {
                    return Some(End::Closed(format!("job.error: {e}")));
                }
                return None;
            };
            if active.job_id() != cancel.job_id {
                // Um `render.cancel` de outro job não pode derrubar o job ativo (`§5.2` #1).
                peer.job = Some(active);
                if known {
                    // Job terminal anterior: idempotente, o ativo fica intacto.
                    logger.info("job", &format!("render.cancel idempotente para o job terminal {}", cancel.job_id));
                    return None;
                }
                logger.info("job", &format!("render.cancel de job inexistente {}", cancel.job_id));
                let error = job_error_json(
                    &cancel.job_id,
                    cancel.envelope.id.as_deref(),
                    JobErrorCode::UnknownJob,
                    "no render job is active with this jobId",
                    None,
                );
                if let Err(e) = peer.send_numbered(error, dispatch) {
                    return Some(End::Closed(format!("job.error: {e}")));
                }
                return None;
            }

            // Cancela a thread (join) para que nenhum `.part` sobreviva ao terminal; só então
            // aplica os deltas bufferizados e libera a sessão (`PROTOCOLO §5.2` #4/#10).
            let (outcome, returned_graph) = active.cancel_with_graph();
            peer.job_log = None;
            // O grafo emprestado à captura volta à prévia: sem ele a prévia fica sem GPU e a vista
            // congela depois do cancelamento (defeito do AppImage 0.2.8-rc).
            if let (Some(graph), Some(renderer)) = (returned_graph, preview.as_mut()) {
                renderer.restore_capture_graph(graph);
            }
            let buffered = dispatch.finish_job(scene);
            match &buffered {
                Some(outcome) => logger.info(
                    "job",
                    &format!(
                        "job {} cancelado; deltas aplicados {:?}, resync {:?}",
                        cancel.job_id, outcome.applied, outcome.resync
                    ),
                ),
                None => logger.warn("job", "render.cancel chegou sem job ativo"),
            }
            let mut terminal_error = None;
            if let Some(terminal) = &buffered {
                dispatch.note_scene_warnings(scene.warnings().len());
                if let Some(reason) = terminal.resync {
                    let id = dispatch.next_resync_id();
                    if let Err(e) = peer.send_numbered(resync_json(reason, id), dispatch) {
                        return Some(End::Closed(format!("resync: {e}")));
                    }
                }
                if let Some(error) = &terminal.error {
                    logger.warn("job", &format!("terminal do job falhou: {error:?}"));
                }
                // `L8`: falha ao aplicar o buffer vira terminal no fio, não só log — **exceto**
                // quando o job já produziu um `done` válido (B1: done vence o cancel tardio).
                if !outcome.is_done() {
                    terminal_error = job_terminal_error(terminal, &cancel.job_id, cancel.envelope.id.as_deref());
                }
            }
            if outcome.is_done() {
                // B1: o job concluiu e o PNG final já foi renomeado antes deste cancel. O `done`
                // vence a corrida: não troca o terminal nem apaga o arquivo (`PROTOCOLO §3.12`).
                logger.info("job", &format!("render.cancel tardio para o job {}; done preservado", cancel.job_id));
            }
            let message = cancel_terminal_json(&cancel.job_id, cancel.envelope.id.as_deref(), &outcome, terminal_error);
            if let Err(e) = peer.send_numbered(message, dispatch) {
                return Some(End::Closed(format!("job.error: {e}")));
            }
        }
        Message::JobStop(stop) => {
            // W35a: "Parar e salvar" não é cancelamento — a acumulação termina no próximo ponto
            // seguro e o job segue para encode/write/done. Idempotente como o `render.cancel`.
            let Some(active) = peer.job.as_ref() else {
                if peer.known_jobs.contains(&stop.job_id) {
                    logger.info("job", &format!("render.job.stop idempotente para o job terminal {}", stop.job_id));
                    return None;
                }
                logger.info("job", &format!("render.job.stop de job inexistente {}", stop.job_id));
                let error = job_error_json(
                    &stop.job_id,
                    stop.envelope.id.as_deref(),
                    JobErrorCode::UnknownJob,
                    "no render job is active with this jobId",
                    None,
                );
                if let Err(e) = peer.send_numbered(error, dispatch) {
                    return Some(End::Closed(format!("job.error: {e}")));
                }
                return None;
            };
            if active.job_id() != stop.job_id {
                logger.info("job", &format!("render.job.stop de outro job ({}) ignorado", stop.job_id));
                let error = job_error_json(
                    &stop.job_id,
                    stop.envelope.id.as_deref(),
                    JobErrorCode::UnknownJob,
                    "no render job is active with this jobId",
                    None,
                );
                if let Err(e) = peer.send_numbered(error, dispatch) {
                    return Some(End::Closed(format!("job.error: {e}")));
                }
                return None;
            }
            active.request_stop_and_save();
            logger.info("job", &format!("job {}: parar e salvar pedido", stop.job_id));
        }
        Message::StillRequest(request) => {
            // T-V1-008: pins são conferidos antes de qualquer trabalho; T-V1-051: feature não
            // anunciada é `unsupported_feature`, sem fallback.
            let pins = JobPins {
                scene_revision: u64::from(request.scene_revision),
                camera_rev: request.camera_rev,
                settings_rev: request.settings_rev,
                settings_hash: request.settings_hash.as_deref(),
            };
            if let Err(error) = dispatch.check_pins(scene, pins) {
                let message = job_error_json(
                    &request.job_id,
                    request.envelope.id.as_deref(),
                    pin_to_job_error(&error),
                    "scene/camera/settings pins were checked before any work",
                    Some(error.detail()),
                );
                if let Err(e) = peer.send_numbered(message, dispatch) {
                    return Some(End::Closed(format!("job.error: {e}")));
                }
                return None;
            }
            if let Some(hello) = &peer.hello_render {
                if let Err(problem) = Message::StillRequest(request.clone()).validate_against_hello(hello) {
                    let code = match problem.code {
                        ErrorCode::Unsupported => JobErrorCode::Unsupported,
                        _ => JobErrorCode::UnsupportedFeature,
                    };
                    let message = job_error_json(&request.job_id, request.envelope.id.as_deref(), code, &problem.message, None);
                    if let Err(e) = peer.send_numbered(message, dispatch) {
                        return Some(End::Closed(format!("job.error: {e}")));
                    }
                    return None;
                }
            }
            if !dispatch.begin_job(request.job_id.clone(), scene) {
                let message = job_error_json(
                    &request.job_id,
                    request.envelope.id.as_deref(),
                    JobErrorCode::Busy,
                    "a render job is already active",
                    Some(json!({ "jobActive": true })),
                );
                if let Err(e) = peer.send_numbered(message, dispatch) {
                    return Some(End::Closed(format!("job.error: {e}")));
                }
                return None;
            }
            // O job recebe um clone autocontido da cena aplicada (nunca lê a prévia nem altera a
            // sessão) e uma allowlist de saída do `welcome`. Path/feature inválidos terminam
            // antes de qualquer trabalho de GPU, sem deixar o job reservado.
            let Some(scene_snapshot) = scene.render_snapshot() else {
                let _ = dispatch.finish_job(scene);
                let message = job_error_json(
                    &request.job_id,
                    request.envelope.id.as_deref(),
                    JobErrorCode::InvalidScene,
                    "scene has no snapshot to render",
                    None,
                );
                if let Err(e) = peer.send_numbered(message, dispatch) {
                    return Some(End::Closed(format!("job.error: {e}")));
                }
                return None;
            };
            // M3: sem `welcome.render.outputRoots` não há raiz autorizada; `resolve` responde
            // `bad_output`. O fallback de `/tmp` não existe no perfil nativo.
            let policy = OutputPolicy::new(peer.output_roots.clone());
            let preview_clouds = preview.as_ref().and_then(PreviewRenderer::cloud_snapshot);
            let preview_ev = preview.as_ref().and_then(PreviewRenderer::exposure_ev);
            // Prefere o grafo já pré-aquecido (pipelines da captura, cache de nuvens, luz indireta e
            // redutor de ruído). Sem ele, empresta o grafo quente da prévia (G-repouso) e a semente
            // acumulada quando câmera/cena/settings não mudaram; sem nenhum, o job cria na preparação.
            let warm_graph = preview.as_mut().and_then(PreviewRenderer::take_capture_warmup);
            let handoff = if warm_graph.is_some() {
                preview.as_mut().map(PreviewRenderer::take_capture_background)
            } else {
                preview
                    .as_mut()
                    .and_then(|renderer| renderer.take_capture_handoff(request.output.width, request.output.height))
            };
            match ActiveJob::start_with_handoff(request.clone(), scene_snapshot, policy, preview_clouds, preview_ev, handoff, warm_graph) {
                Ok(job) => {
                    peer.known_jobs.insert(request.job_id.clone());
                    peer.job = Some(job);
                }
                Err(boxed) => {
                    let (error, returned_graph) = *boxed;
                    if let (Some(graph), Some(renderer)) = (returned_graph, preview.as_mut()) {
                        renderer.restore_capture_graph(graph);
                    }
                    let _ = dispatch.finish_job(scene);
                    logger.warn("job", &format!("job {} recusado: {error}", request.job_id));
                    let message = job_error_json(
                        &request.job_id,
                        request.envelope.id.as_deref(),
                        error.code(),
                        &error.to_string(),
                        error.detail(),
                    );
                    if let Err(e) = peer.send_numbered(message, dispatch) {
                        return Some(End::Closed(format!("job.error: {e}")));
                    }
                    return None;
                }
            }
            logger.info(
                "job",
                &format!(
                    "job {} admitido (still {}×{}, {} amostras, alfa={}, denoise={:?}, preset={:?}, formatos={:?})",
                    request.job_id,
                    request.output.width,
                    request.output.height,
                    request.output.samples,
                    request.output.alpha,
                    request.settings.quality.ai_denoise,
                    request.settings.quality.capture,
                    request.output.formats
                ),
            );
            let accepted = Message::JobAccepted(JobAcceptedMsg {
                // `PROTOCOLO §3.6/§3.9`: respostas ecoam o `id` do pedido em `re`; `id` é o
                // `jobId` (o pedido pode não ter `id`, e aí `re` fica ausente — nunca `null`).
                envelope: Envelope {
                    seq: None,
                    id: Some(request.job_id.clone()),
                    re: request.envelope.id.clone(),
                },
                job_id: request.job_id.clone(),
                kind: JobKind::Still,
                scene_revision: request.scene_revision,
                estimated_ms: None,
            });
            let accepted = match serde_json::to_value(accepted) {
                Ok(value) => value,
                Err(error) => {
                    if let Some(job) = peer.job.take() {
                        let _ = job.cancel();
                    }
                    let _ = dispatch.finish_job(scene);
                    return Some(End::Closed(format!("job.accepted: {error}")));
                }
            };
            if let Err(e) = peer.send_numbered(accepted, dispatch) {
                if let Some(job) = peer.job.take() {
                    let _ = job.cancel();
                }
                let _ = dispatch.finish_job(scene);
                return Some(End::Closed(format!("job.accepted: {e}")));
            }
        }
        Message::VideoRequest(request) => {
            let pins = JobPins {
                scene_revision: u64::from(request.scene_revision),
                camera_rev: request.camera_rev,
                settings_rev: request.settings_rev,
                settings_hash: request.settings_hash.as_deref(),
            };
            if let Err(error) = dispatch.check_pins(scene, pins) {
                let message = job_error_json(
                    &request.job_id,
                    request.envelope.id.as_deref(),
                    pin_to_job_error(&error),
                    "scene/camera/settings pins were checked before any work",
                    Some(error.detail()),
                );
                if let Err(e) = peer.send_numbered(message, dispatch) {
                    return Some(End::Closed(format!("job.error: {e}")));
                }
                return None;
            }
            if let Some(hello) = &peer.hello_render {
                if let Err(problem) = Message::VideoRequest(request.clone()).validate_against_hello(hello) {
                    let code = match problem.code {
                        ErrorCode::Unsupported => JobErrorCode::Unsupported,
                        _ => JobErrorCode::UnsupportedFeature,
                    };
                    let message = job_error_json(&request.job_id, request.envelope.id.as_deref(), code, &problem.message, None);
                    if let Err(e) = peer.send_numbered(message, dispatch) {
                        return Some(End::Closed(format!("job.error: {e}")));
                    }
                    return None;
                }
            }
            if !dispatch.begin_job(request.job_id.clone(), scene) {
                let message = job_error_json(
                    &request.job_id,
                    request.envelope.id.as_deref(),
                    JobErrorCode::Busy,
                    "a render job is already active",
                    Some(json!({ "jobActive": true })),
                );
                if let Err(e) = peer.send_numbered(message, dispatch) {
                    return Some(End::Closed(format!("job.error: {e}")));
                }
                return None;
            }
            let Some(scene_snapshot) = scene.render_snapshot() else {
                let _ = dispatch.finish_job(scene);
                let message = job_error_json(
                    &request.job_id,
                    request.envelope.id.as_deref(),
                    JobErrorCode::InvalidScene,
                    "scene has no snapshot to render",
                    None,
                );
                if let Err(e) = peer.send_numbered(message, dispatch) {
                    return Some(End::Closed(format!("job.error: {e}")));
                }
                return None;
            };
            let policy = OutputPolicy::new(peer.output_roots.clone());
            let preview_clouds = preview.as_ref().and_then(PreviewRenderer::cloud_snapshot);
            let preview_ev = preview.as_ref().and_then(PreviewRenderer::exposure_ev);
            let handoff_graph = preview
                .as_mut()
                .and_then(|renderer| renderer.take_capture_handoff(request.output.width, request.output.height))
                .and_then(|h| h.graph)
                .or_else(|| preview.as_mut().and_then(PreviewRenderer::take_capture_warmup));
            match ActiveJob::start_video(request.clone(), scene_snapshot, policy, preview_clouds, preview_ev, handoff_graph) {
                Ok(job) => {
                    peer.known_jobs.insert(request.job_id.clone());
                    peer.job = Some(job);
                }
                Err(boxed) => {
                    let (error, returned_graph) = *boxed;
                    if let (Some(graph), Some(renderer)) = (returned_graph, preview.as_mut()) {
                        renderer.restore_capture_graph(graph);
                    }
                    let _ = dispatch.finish_job(scene);
                    logger.warn("job", &format!("video job {} recusado: {error}", request.job_id));
                    let message = job_error_json(
                        &request.job_id,
                        request.envelope.id.as_deref(),
                        error.code(),
                        &error.to_string(),
                        error.detail(),
                    );
                    if let Err(e) = peer.send_numbered(message, dispatch) {
                        return Some(End::Closed(format!("job.error: {e}")));
                    }
                    return None;
                }
            }
            logger.info(
                "job",
                &format!(
                    "job {} admitido (video {}×{} @ {} fps)",
                    request.job_id, request.output.width, request.output.height, request.path.fps
                ),
            );
            let accepted = Message::JobAccepted(JobAcceptedMsg {
                envelope: Envelope {
                    seq: None,
                    id: Some(request.job_id.clone()),
                    re: request.envelope.id.clone(),
                },
                job_id: request.job_id.clone(),
                kind: JobKind::Video,
                scene_revision: request.scene_revision,
                estimated_ms: None,
            });
            let accepted = match serde_json::to_value(accepted) {
                Ok(value) => value,
                Err(error) => {
                    if let Some(job) = peer.job.take() {
                        let _ = job.cancel();
                    }
                    let _ = dispatch.finish_job(scene);
                    return Some(End::Closed(format!("job.accepted: {error}")));
                }
            };
            if let Err(e) = peer.send_numbered(accepted, dispatch) {
                if let Some(job) = peer.job.take() {
                    let _ = job.cancel();
                }
                let _ = dispatch.finish_job(scene);
                return Some(End::Closed(format!("job.accepted: {e}")));
            }
        }
        Message::JobPause(pause) => {
            if let Some(active) = peer.job.as_ref().filter(|j| j.job_id() == pause.job_id) {
                active.request_pause();
                logger.info("job", &format!("job {}: pausa pedida", pause.job_id));
            }
        }
        Message::JobResume(resume) => {
            if let Some(active) = peer.job.as_ref().filter(|j| j.job_id() == resume.job_id) {
                active.request_resume();
                logger.info("job", &format!("job {}: retomada pedida", resume.job_id));
            }
        }
        Message::PreviewPause(_) => {
            dispatch.set_preview_paused(true);
            if let Some(renderer) = preview.as_mut() {
                renderer.set_paused(true);
            }
            logger.debug("preview", "prévia pausada por render.preview.pause");
        }
        Message::PreviewResume(_) => {
            dispatch.set_preview_paused(false);
            if let Some(renderer) = preview.as_mut() {
                renderer.set_paused(false);
            }
            logger.debug("preview", "prévia retomada por render.preview.resume");
        }
        Message::SceneMaterialsUpdate(upd) => {
            let materials: Result<Vec<SceneMaterial>, _> = upd.materials.into_iter().map(serde_json::from_value).collect();
            let textures: Result<Vec<SceneTexture>, _> = upd.textures.unwrap_or_default().into_iter().map(serde_json::from_value).collect();
            match (materials, textures) {
                (Ok(mats), Ok(texs)) => {
                    let cls = classificar_atualizacao_material(mats.len());
                    match scene.update_materials_in_place(mats, texs) {
                        Ok(count) => {
                            logger.debug(
                                "scene",
                                &format!("scene.materials.update ({}): {} material(is) atualizado(s)", cls.resumo(), count),
                            );
                        }
                        Err(err) => {
                            logger.warn("scene", &format!("scene.materials.update recusado: {err:?}"));
                        }
                    }
                }
                _ => {
                    let error = ProtocolError::bad_request("scene.materials.update payload inválido");
                    let _ = peer.send_value(json!({ "t": "error", "error": error }));
                }
            }
        }
        Message::RenderPick(pick) => {
            let hit = match scene.render_snapshot() {
                Some(snap) => {
                    let cam = dispatch
                        .camera
                        .pose()
                        .and_then(|pose| camera_to_core(&pose.camera).ok())
                        .or_else(|| scene.camera().copied())
                        .unwrap_or(snap.camera);
                    let aspect = preview
                        .as_ref()
                        .map(|p| {
                            let (w, h) = p.base_dimensions();
                            if h > 0 {
                                w as f32 / h as f32
                            } else {
                                16.0 / 9.0
                            }
                        })
                        .unwrap_or(16.0 / 9.0);
                    pick_scene_pixel(&snap, &cam, pick.x, pick.y, aspect)
                }
                None => PickHit::miss(),
            };
            let reply = Message::RenderPickResult(RenderPickResultMsg {
                envelope: Envelope {
                    seq: None,
                    id: None,
                    re: pick.envelope.id,
                },
                hit: hit.hit,
                entity_id: hit.entity_id,
                material_id: hit.material_id,
                raw_material_id: hit.raw_material_id,
                origem: hit.origem,
                slot_id: hit.slot_id,
            });
            if let Ok(value) = serde_json::to_value(reply) {
                if let Err(e) = peer.send_numbered(value, dispatch) {
                    return Some(End::Closed(format!("pick.result: {e}")));
                }
            }
        }
        Message::RenderMaterialPreview(req) => {
            if let Some(cached) = peer.sphere_cache.as_ref().and_then(|c| c.get(&req.hash, req.size)) {
                let encoded = base64::engine::general_purpose::STANDARD.encode(cached);
                let reply = Message::RenderMaterialPreviewResult(RenderMaterialPreviewResultMsg {
                    envelope: Envelope {
                        seq: None,
                        id: None,
                        re: req.envelope.id,
                    },
                    hash: req.hash,
                    size: req.size,
                    mime: "image/png".to_owned(),
                    thumb_base64: Some(encoded),
                    cached: true,
                    error: None,
                });
                if let Ok(value) = serde_json::to_value(reply) {
                    if let Err(e) = peer.send_numbered(value, dispatch) {
                        return Some(End::Closed(format!("materialPreview.result: {e}")));
                    }
                }
            } else {
                let mut material_json = req.material;
                let extras = take_preview_extras(&mut material_json);
                let mat: Result<SceneMaterial, _> = serde_json::from_value(material_json);
                let texs: Result<Vec<SceneTexture>, _> = req.textures.unwrap_or_default().into_iter().map(serde_json::from_value).collect();
                if let (Ok(material), Ok(textures)) = (mat, texs) {
                    if peer.preview_extras.len() > 512 {
                        peer.preview_extras.clear();
                    }
                    peer.preview_extras.insert(req.hash.clone(), extras);
                    peer.material_queue.enqueue(MaterialPreviewJob {
                        hash: req.hash,
                        size: req.size,
                        material,
                        textures,
                        reply_id: req.envelope.id,
                        studio: req.studio.unwrap_or_default(),
                    });
                } else {
                    let reply = Message::RenderMaterialPreviewResult(RenderMaterialPreviewResultMsg {
                        envelope: Envelope {
                            seq: None,
                            id: None,
                            re: req.envelope.id,
                        },
                        hash: req.hash,
                        size: req.size,
                        mime: "image/png".to_owned(),
                        thumb_base64: None,
                        cached: false,
                        error: Some("material inválido para esfera de estúdio".to_owned()),
                    });
                    if let Ok(value) = serde_json::to_value(reply) {
                        let _ = peer.send_numbered(value, dispatch);
                    }
                }
            }
        }
        Message::Error(error) => {
            logger.warn("session", &format!("erro do host: {} ({})", error.error.code.as_str(), error.error.message));
            if error.error.fatal {
                return Some(End::Closed("host_error".to_owned()));
            }
        }
        Message::Bye(bye) => {
            logger.info("session", &format!("bye: {}", bye.reason.as_deref().unwrap_or("-")));
            return Some(End::Quit("bye".to_owned()));
        }
        Message::Hello(_)
        | Message::JobAccepted(_)
        | Message::JobProgress(_)
        | Message::JobDone(_)
        | Message::JobError(_)
        | Message::SceneResync(_)
        | Message::RenderPickResult(_)
        | Message::RenderMaterialPreviewResult(_)
        | Message::RenderPrepareStage(_)
        | Message::RenderWarmup(_)
        | Message::ViewportRect(_)
        | Message::RenderState(_)
        | Message::RenderStats(_) => {
            logger.debug("session", &format!("mensagem fora de contexto ignorada: {}", message.kind()));
        }
        Message::SceneSnapshot(_) | Message::SceneDelta(_) => unreachable!("scene is routed before dispatch_message"),
    }
    None
}

/// Despacha `overrides.*`, `camera.mode*`, `camera.set`, `cancel` e `event.connection` do 1.1.
#[allow(clippy::too_many_arguments)]
fn on_legacy(
    peer: &mut Peer,
    scene: &mut SceneState,
    dispatch: &mut Dispatch,
    logger: &Arc<Logger>,
    text: &str,
    raw: &Value,
    kind: LegacyKind,
    limits: &ProtocolLimits,
) -> Result<(), End> {
    if text.len() > limits.max_control_frame_bytes {
        let error = ProtocolError::bad_frame(format!("control frame has {} bytes", text.len()));
        let _ = peer.send_value(json!({ "t": "error", "error": error }));
        return Err(End::Closed("bad_frame".to_owned()));
    }

    let seq = raw["seq"].as_u64().and_then(|n| u32::try_from(n).ok());
    let mut ack_after = None;
    if kind.requires_ack() {
        match dispatch.sequencer.accept(seq, true) {
            Ok(Inbound::Fresh { seq }) => ack_after = Some(seq),
            Ok(Inbound::Duplicate { seq }) => {
                peer.send_ack(seq).map_err(|e| End::Closed(format!("ack: {e}")))?;
                return Ok(());
            }
            Ok(Inbound::Transient) => {}
            Err(error) => {
                let _ = peer.send_value(json!({ "t": "error", "error": error }));
                return Err(End::Closed("out_of_order".to_owned()));
            }
        }
    } else if seq.is_some() {
        // `camera.mode`/`event.connection` são notificações: consomem o `seq` para a ordem não
        // quebrar, mas não recebem `ack` (`L4`).
        match dispatch.sequencer.accept(seq, true) {
            Ok(Inbound::Fresh { .. }) => {}
            Ok(Inbound::Duplicate { .. }) => return Ok(()),
            Ok(Inbound::Transient) => {}
            Err(error) => {
                let _ = peer.send_value(json!({ "t": "error", "error": error }));
                return Err(End::Closed("out_of_order".to_owned()));
            }
        }
    }

    let mut replies = Vec::new();
    let mut failure = None;
    if let Some(path) = find_image_payload(raw) {
        failure = Some(ProtocolError::image_payload_forbidden(&path));
    } else {
        let now = peer.now_ms();
        match kind {
            LegacyKind::OverridesSet => {
                let material_id = raw["materialId"].as_str().unwrap_or_default();
                match dispatch.set_override(scene, material_id, &raw["override"]) {
                    Ok(change) => logger.debug("overrides", &format!("{change:?}")),
                    Err(error) => failure = Some(error),
                }
            }
            LegacyKind::OverridesClear => {
                let material_id = raw["materialId"].as_str().unwrap_or_default();
                match dispatch.clear_override(scene, material_id) {
                    Ok(change) => logger.debug("overrides", &format!("{change:?}")),
                    Err(error) => failure = Some(error),
                }
            }
            LegacyKind::OverridesState => {
                if let Some(overrides) = raw.get("overrides") {
                    match dispatch.replace_overrides(scene, overrides) {
                        Ok(()) => logger.debug("overrides", &format!("estado com {} entradas", dispatch.overrides.len())),
                        Err(error) => failure = Some(error),
                    }
                } else {
                    // Sem corpo: o host está pedindo o estado. A resposta referencia o `id` do
                    // pedido quando existe (`L4`); `overrides.state` continua numerado.
                    let mut reply = dispatch.overrides.state_message();
                    if let Some(id) = raw["id"].as_str() {
                        reply["re"] = json!(id);
                    }
                    replies.push(reply);
                }
            }
            LegacyKind::CameraModeSet | LegacyKind::CameraMode => {
                let mode = raw["mode"].as_str().unwrap_or_default();
                match mode {
                    "follow-hestia" => dispatch.set_camera_mode(render_protocol::hello::CameraMode::FollowHestia),
                    "plugin-drives" => dispatch.set_camera_mode(render_protocol::hello::CameraMode::PluginDrives),
                    other => failure = Some(ProtocolError::bad_request(format!("camera mode {other:?} is unknown"))),
                }
                if failure.is_none() && kind == LegacyKind::CameraModeSet {
                    let mut reply = json!({ "t": "camera.mode", "mode": mode });
                    if let Some(id) = raw["id"].as_str() {
                        reply["re"] = json!(id);
                    }
                    replies.push(reply);
                }
            }
            LegacyKind::CameraSet => match serde_json::from_value::<render_protocol::Camera>(raw["camera"].clone()) {
                Ok(camera) => {
                    let revision = raw["cameraRev"].as_u64().and_then(|n| u32::try_from(n).ok()).unwrap_or_default();
                    match dispatch.apply_camera_set(camera, revision, now) {
                        Ok(decision) => log_camera(logger, decision),
                        Err(error) => failure = Some(error),
                    }
                }
                Err(error) => failure = Some(ProtocolError::bad_request(format!("camera.set.camera: {error}"))),
            },
            LegacyKind::Cancel | LegacyKind::EventConnection => {}
            LegacyKind::Other => {}
        }
    }

    if let Some(error) = failure {
        let message = error.message.clone();
        logger.warn("control", &format!("{}: {message}", error.code.as_str()));
        let _ = peer.send_value(json!({ "t": "error", "error": error }));
    }
    if let Some(seq) = ack_after {
        peer.send_ack(seq).map_err(|e| End::Closed(format!("ack: {e}")))?;
    }
    for reply in replies {
        peer.send_numbered(reply, dispatch).map_err(|e| End::Closed(format!("reply: {e}")))?;
    }
    Ok(())
}

/// Encaminha o JSON de cena ao [`SceneChannel`] e publica `ack`/`scene.resync`/fase.
fn on_scene(
    peer: &mut Peer,
    scene: &mut SceneState,
    dispatch: &mut Dispatch,
    logger: &Arc<Logger>,
    message: Message,
    channel: &mut SceneChannel,
) -> Result<(), End> {
    let now = peer.now_ms();
    let is_snapshot = matches!(message, Message::SceneSnapshot(_));
    let label = if is_snapshot { "scene.snapshot" } else { "scene.delta" };
    let seq = message.envelope().seq;
    let t_leitura = crate::perfil_edicao::iniciar();
    match channel.on_json(message, scene, now) {
        Ok(response) => {
            if is_snapshot {
                dispatch.set_preview_paused(false);
            }
            if response.ack.is_some() {
                crate::perfil_edicao::comecar_revisao(scene.revision(), crate::perfil_edicao::decorrido_ms(t_leitura));
            }
            emit_scene_response(peer, scene, dispatch, logger, response, label)
        }
        Err(error) => {
            // A recusa precisa deixar rastro: sem isto a cena some e o cliente fica em `preparing`.
            logger.warn("scene", &format!("{label} recusado: {} ({})", error.code, error.message));
            let fatal = error.fatal;
            let _ = peer.send_value(json!({ "t": "error", "error": error }));
            if !fatal {
                if let Some(seq) = seq {
                    let _ = peer.send_ack(seq);
                }
            }
            if fatal {
                Err(End::Closed("protocol_error".to_owned()))
            } else {
                Ok(())
            }
        }
    }
}

/// Encaminha um chunk binário ao canal de cena. Quadros `kind=2` (prévia, F1.9) são ignorados
/// até o canal de prévia existir.
fn on_binary(
    peer: &mut Peer,
    scene: &mut SceneState,
    dispatch: &mut Dispatch,
    logger: &Arc<Logger>,
    frame: &[u8],
    channel: &mut SceneChannel,
) -> Result<(), End> {
    if !channel.is_awaiting_chunks() {
        if frame.get(5) == Some(&2) {
            logger.debug("preview", "quadro de prévia ignorado (canal entra na F1.9)");
            return Ok(());
        }
        peer.bad_binary = peer.bad_binary.saturating_add(1);
        let error = ProtocolError::bad_request("binary chunk without a pending scene message");
        let _ = peer.send_value(json!({ "t": "error", "error": error }));
        return Ok(());
    }
    let t_leitura = crate::perfil_edicao::iniciar();
    match channel.on_binary(frame, scene) {
        Ok(response) => {
            if response.ack.is_some() {
                crate::perfil_edicao::comecar_revisao(scene.revision(), crate::perfil_edicao::decorrido_ms(t_leitura));
            }
            emit_scene_response(peer, scene, dispatch, logger, response, "scene")
        }
        Err(error) => {
            logger.warn("scene", &format!("blob de cena recusado: {} ({})", error.code, error.message));
            let fatal = error.fatal;
            let _ = peer.send_value(json!({ "t": "error", "error": error }));
            if fatal {
                Err(End::Closed("protocol_error".to_owned()))
            } else {
                Ok(())
            }
        }
    }
}

/// Consequências de um `SceneResponse`: ack tardio, resync, contadores e fase.
fn emit_scene_response(
    peer: &mut Peer,
    scene: &mut SceneState,
    dispatch: &mut Dispatch,
    logger: &Arc<Logger>,
    response: SceneResponse,
    label: &str,
) -> Result<(), End> {
    logger.debug("scene", &format!("{label}: ack={:?} resync={:?}", response.ack, response.resync));
    if let Some(ack) = response.ack {
        peer.send_ack(ack).map_err(|e| End::Closed(format!("ack: {e}")))?;
    }
    if let Some(reason) = response.resync {
        logger.warn("scene", &format!("scene.resync: {}", reason_str(reason)));
        let id = dispatch.next_resync_id();
        peer.send_numbered(resync_json(reason, id), dispatch)
            .map_err(|e| End::Closed(format!("resync: {e}")))?;
    }
    if let Some(error) = &response.error {
        logger.debug("scene", &format!("resync por {}: {}", error.code.as_str(), error.message));
    }
    for warning in &response.warnings {
        // Sem conteúdo de cena: só código, campo e id (`ARQUITETURA-RUST §3.6`).
        logger.warn(
            "scene",
            &format!(
                "aviso {} em {}{}: {}",
                warning.code.as_str(),
                warning.field,
                warning.id.as_deref().map_or(String::new(), |id| format!(" ({id})")),
                warning.message
            ),
        );
    }
    dispatch.note_scene_warnings(response.warnings.len());
    if response.awaiting_chunks.is_none() && response.resync.is_none() {
        if response.buffered {
            dispatch.note_scene_buffered();
            logger.debug("scene", &format!("cena bufferizada durante job (revisão {})", response.revision));
        } else {
            let phase = dispatch.note_scene_applied(scene);
            // Override não é cena: o snapshot não apaga o que o host aplicou. Mas os overrides do
            // projeto (campo do snapshot) deixam de ser payload morto: o store os adota sem
            // sobrescrever o host (`L7`/`M2`) e o espelho é reescrito a partir do store.
            let adopted = dispatch.adopt_snapshot_overrides(scene);
            if adopted > 0 {
                logger.info("overrides", &format!("{adopted} override(s) do snapshot adotados"));
            }
            // Diagnóstico de "o desenho sumiu": o que o snapshot realmente trouxe (sem conteúdo, só contagens).
            let resumo = scene.render_snapshot().map_or(String::new(), |snap| {
                let com_malha = snap.entities.iter().filter(|e| e.mesh.as_ref().is_some_and(|m| !m.indices.is_empty())).count();
                let triangulos: u64 = snap.entities.iter().filter_map(|e| e.mesh.as_ref()).map(|m| m.indices.len() as u64 / 3).sum();
                format!(
                    "; {} entidades, {com_malha} com malha, {triangulos} triângulos, {} materiais, {} texturas",
                    snap.entities.len(),
                    snap.materials.len(),
                    snap.textures.len()
                )
            });
            match phase {
                Some(phase) => logger.info(
                    "scene",
                    &format!("{label} aplicado: revisão {}; fase {}{resumo}", response.revision, phase.as_str()),
                ),
                None => logger.info("scene", &format!("{label} aplicado: revisão {}{resumo}", response.revision)),
            }
        }
    } else if let Some(chunks) = response.awaiting_chunks {
        logger.debug("scene", &format!("aguardando {chunks} chunks de cena"));
    }
    Ok(())
}

fn resync_json(reason: ResyncReason, id: String) -> Value {
    json!({ "t": "scene.resync", "id": id, "reason": reason_str(reason) })
}

fn reason_str(reason: ResyncReason) -> &'static str {
    match reason {
        ResyncReason::BaseRevisionMismatch => "base_revision_mismatch",
        ResyncReason::BlobHash => "blob_hash",
        ResyncReason::BlobTimeout => "blob_timeout",
        ResyncReason::CacheLost => "cache_lost",
        ResyncReason::Limit => "limit",
        ResyncReason::ResumeMismatch => "resume_mismatch",
    }
}

fn log_camera(logger: &Logger, decision: CameraDecision) {
    match decision {
        CameraDecision::Applied { revision } => logger.debug("camera", &format!("cameraRev {revision} aplicado")),
        CameraDecision::Coalesced { revision } => logger.debug("camera", &format!("cameraRev {revision} coalescido (30 Hz)")),
        CameraDecision::Ignored { revision, applied } => logger.debug("camera", &format!("cameraRev {revision} ignorado (aplicado {applied})")),
        CameraDecision::RejectedOrigin => logger.warn("camera", "camera.update origin=plugin recusado em follow-hestia"),
    }
}

fn pin_to_job_error(error: &PinError) -> JobErrorCode {
    match error {
        PinError::Busy => JobErrorCode::Busy,
        PinError::StaleScene { .. } => JobErrorCode::StaleScene,
        PinError::StaleCamera { .. } => JobErrorCode::StaleCamera,
        PinError::StaleSettings { .. } => JobErrorCode::StaleSettings,
        PinError::SettingsHash => JobErrorCode::Other("bad_request".to_owned()),
    }
}

/// Erro terminal coerente quando aplicar o buffer do job falha (`L8`): o host recebe **por quê**
/// a cena não avançou, no lugar de um `cancelled` que esconde a falha.
fn job_terminal_error(outcome: &JobOutcome, job_id: &str, re: Option<&str>) -> Option<Value> {
    let error = outcome.error.as_ref()?;
    let code = match error {
        ApplyError::InvalidScene(_) => JobErrorCode::InvalidScene,
        ApplyError::Limit(_) => JobErrorCode::Other("scene_limit".to_owned()),
        ApplyError::NoSnapshot | ApplyError::BaseRevisionMismatch { .. } => JobErrorCode::StaleScene,
        ApplyError::MissingBlob { .. } | ApplyError::CacheLost { .. } => JobErrorCode::AssetMissing,
        ApplyError::JobActive => JobErrorCode::Internal,
    };
    let message = match error {
        ApplyError::InvalidScene(_) => "a buffered scene message failed validation at the job terminal",
        ApplyError::Limit(_) => "a buffered scene message exceeded the backend limits at the job terminal",
        ApplyError::NoSnapshot | ApplyError::BaseRevisionMismatch { .. } => "a buffered delta did not apply at the job terminal",
        ApplyError::MissingBlob { .. } | ApplyError::CacheLost { .. } => "a buffered delta referenced an asset that is no longer available",
        ApplyError::JobActive => "the job terminal could not apply the buffered scene",
    };
    let detail = match outcome.resync {
        Some(reason) => json!({ "resync": reason_str(reason) }),
        None => json!({}),
    };
    Some(job_error_json(job_id, re, code, message, Some(detail)))
}

/// Terminal do `render.cancel` (B1/A2): o `done` de um job concluído vence a corrida.
///
/// Regras de `PROTOCOLO §3.12`/`§6.3`:
/// - `done` já produzido → o `done` é preservado (nunca vira `cancelled`/`stale_scene`);
/// - falha ao aplicar o buffer em job cancelado → o erro coerente (`L8`) no lugar de `cancelled`;
/// - cancel efetivo → `cancelled`;
/// - outro erro do job (timeout, io) → o próprio erro.
fn cancel_terminal_json(job_id: &str, re: Option<&str>, outcome: &StillOutcome, terminal_error: Option<Value>) -> Value {
    if outcome.is_done() {
        return outcome.to_value();
    }
    terminal_error.unwrap_or_else(|| match outcome {
        StillOutcome::Failed(error) if error.code != JobErrorCode::Cancelled => outcome.to_value(),
        StillOutcome::Done(_) | StillOutcome::Failed(_) => {
            job_error_json(job_id, re, JobErrorCode::Cancelled, "job cancelado", Some(json!({ "removedPart": true })))
        }
    })
}

fn log_job_released(logger: &Logger, cause: &str, outcome: &JobOutcome) {
    match &outcome.error {
        Some(error) => logger.warn(
            "job",
            &format!("job encerrado por {cause}; terminal com erro: {error:?} (resync {:?})", outcome.resync),
        ),
        None => logger.info(
            "job",
            &format!("job encerrado por {cause}; deltas aplicados {:?}, resync {:?}", outcome.applied, outcome.resync),
        ),
    }
}

fn job_error_json(job_id: &str, re: Option<&str>, code: JobErrorCode, message: &str, detail: Option<Value>) -> Value {
    let mut value = json!({
        "t": "render.job.error",
        "id": job_id,
        "jobId": job_id,
        "code": code.as_str(),
        "message": message,
        "retryable": code.default_retryable()
    });
    // `re` só existe quando o pedido tinha `id`; `"re": null` não é a mesma coisa que ausente
    // (`L3`).
    if let Some(re) = re {
        value["re"] = json!(re);
    }
    if let Some(detail) = detail {
        value["detail"] = detail;
    }
    value
}

/// Confere a prova do host e responde com a nossa. Prova errada conta para o bloqueio.
fn on_auth(peer: &mut Peer, dispatch: &mut Dispatch, mode: &AuthMode, lockout: &mut Lockout, logger: &Arc<Logger>, raw: &Value) -> Result<(), End> {
    let token = mode.token().unwrap_or_default();
    let nonce_host = raw["nonce"].as_str().unwrap_or_default();
    let proof = raw["proof"].as_str().unwrap_or_default();
    if nonce_host.is_empty() || !auth::confere(token, "hestia-host", &peer.nonce_plugin, nonce_host, proof) {
        lockout.record_failure(Instant::now());
        logger.warn("auth", "o host não provou conhecer o token");
        let _ = peer.send_value(json!({
            "t": "error",
            "error": { "code": "auth_failed", "message": "o host não provou conhecer o token de pareamento", "fatal": true }
        }));
        return Err(End::Closed("auth_failed".to_owned()));
    }
    peer.authed = true;
    lockout.record_success();
    let proof = auth::prova(token, "hestia-plugin", &peer.nonce_plugin, nonce_host);
    peer.send_numbered(json!({ "t": "auth.ok", "proof": proof }), dispatch)
        .map_err(|e| End::Closed(format!("auth.ok: {e}")))?;
    logger.info("auth", "pareamento aceito");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::HEARTBEAT_INTERVAL_MS;

    #[test]
    fn heartbeat_vem_dos_parametros() {
        assert_eq!(HEARTBEAT_INTERVAL_MS, 5_000);
    }

    #[test]
    fn motivos_de_resync_tem_forma_snake_case() {
        assert_eq!(reason_str(ResyncReason::ResumeMismatch), "resume_mismatch");
        let message = resync_json(ResyncReason::BlobTimeout, "rs_7".to_owned());
        assert_eq!(message["reason"], "blob_timeout");
        assert_eq!(message["id"], "rs_7", "scene.resync carrega o id de PROTOCOLO §3.3");
    }

    fn done_message(job_id: &str) -> StillOutcome {
        use render_protocol::render::{JobDoneMsg, OutputFile, Stats};
        StillOutcome::Done(Box::new(JobDoneMsg {
            envelope: Envelope {
                seq: None,
                id: Some(job_id.to_owned()),
                re: None,
            },
            job_id: job_id.to_owned(),
            kind: JobKind::Still,
            scene_revision: 7,
            settings_hash: format!("blake3:{}", "0".repeat(64)),
            seed: 42,
            frame_index: 0,
            exposure_ev: Some(0.0),
            outputs: vec![OutputFile {
                kind: "color".to_owned(),
                format: "png".to_owned(),
                path: Some("/tmp/job.png".to_owned()),
                handle: None,
                mime: Some("image/png".to_owned()),
                width: 640,
                height: 360,
                bytes: 1,
                hash: format!("blake3:{}", "1".repeat(64)),
                color_space: Some("srgb".to_owned()),
                icc: Some("sRGB2014".to_owned()),
                fps: None,
                frames: None,
                duration_ms: None,
            }],
            thumbnail: None,
            stats: Stats {
                ms: 1.0,
                wall_ms: None,
                gpu_ms: None,
                oidn_ms: None,
                denoised: None,
                denoise_warning: None,
                encode_ms: None,
                write_ms: None,
                thumbnail_ms: None,
                samples: Some(1),
                triangles: None,
                draw_calls: None,
                peak_vram_mb: None,
                backend: render_protocol::render::Backend::Vulkan,
                preset: None,
                perfil_etapas: None,
            },
        }))
    }

    fn failed_message(job_id: &str, code: JobErrorCode) -> StillOutcome {
        StillOutcome::Failed(Box::new(render_protocol::JobErrorMsg {
            envelope: Envelope {
                seq: None,
                id: Some(job_id.to_owned()),
                re: None,
            },
            job_id: Some(job_id.to_owned()),
            phase: Some(render_protocol::Phase::new("rendering")),
            code,
            message: "falha de teste".to_owned(),
            retryable: false,
            detail: None,
        }))
    }

    /// B1: um `done` concluído vence o `render.cancel` tardio **e** a falha de um delta
    /// bufferizado (A2); o terminal nunca vira `cancelled`/`stale_scene`.
    #[test]
    fn done_vence_cancel_tardio_e_erro_de_buffer() {
        let done = done_message("job_done");
        let stale = json!({"t": "render.job.error", "code": "stale_scene"});
        let value = cancel_terminal_json("job_done", Some("cancel_1"), &done, Some(stale));
        assert_eq!(value["t"], "render.job.done", "B1: done preservado: {value}");
        assert_eq!(value["jobId"], "job_done");
        assert_eq!(value["outputs"][0]["path"], "/tmp/job.png");
    }

    /// Cancel efetivo continua `cancelled`; a falha do buffer só vira terminal quando o job
    /// **não** concluiu (`L8`).
    #[test]
    fn cancel_efetivo_respeita_erro_do_buffer() {
        let cancelled = failed_message("job_c", JobErrorCode::Cancelled);
        let stale = json!({"t": "render.job.error", "code": "stale_scene"});
        let with_buffer = cancel_terminal_json("job_c", Some("cancel_c"), &cancelled, Some(stale));
        assert_eq!(with_buffer["code"], "stale_scene", "L8: o buffer explica o terminal");

        let plain = cancel_terminal_json("job_c", Some("cancel_c"), &cancelled, None);
        assert_eq!(plain["t"], "render.job.error");
        assert_eq!(plain["code"], "cancelled");
        assert_eq!(plain["re"], "cancel_c");
    }
}
