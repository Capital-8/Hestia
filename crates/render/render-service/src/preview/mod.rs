//! Canal de prévia do desktop — spike A (shm) × C (WebSocket binário) e implementação.
//!
//! **Decisão medida (F1-S2):** com frames sintéticos 1080p na mesma máquina, o `p95` de entrega do
//! shm ficou bem abaixo de `0,75 ×` o do WS e o custo de CPU do canal ficou abaixo de `0,25` core,
//! então o caminho de produção é **shm** (`DECISOES-TECNICAS-F1 §3.4`). O fallback WS binário
//! continua implementado, anunciado e testado (`§3.5` #8). Números e ambiente no relatório
//! `docs/render/reviews/F1.9-RELATORIO-PREVIA.md`.
//!
//! Fronteiras (`ARQUITETURA-RUST §3.8`):
//! - o shm transporta **só** frames de prévia; cena/câmera/settings/jobs continuam no WebSocket;
//! - still/panorama/vídeo continuam em arquivo — este módulo não conhece job nenhum;
//! - nenhum pixel de cena/still entra no segmento: o único produtor é [`Sink::publish`], que recebe
//!   um frame de prévia explícito.
//!
//! `preview::init` é o ponto único de integração: F1.10 chama `init` (ou `Sink::open`) e publica;
//! `host::init_preview` só anuncia o canal escolhido e delega a decisão para [`plan`].

pub mod header;
#[cfg(unix)]
pub mod shm;
pub mod ws;

use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Mutex;

use render_protocol::hello::{ShmBlock, ShmPreview};
use render_protocol::PreviewChannel;
use serde_json::{json, Value};

use crate::host::{PreviewInit, PREVIEW_SHM_PREFIX};
use crate::params::{PREVIEW_SHM_SLOTS, PREVIEW_STRIDE_ALIGNMENT};
use header::{ColorSpace, Format, Geometry};

#[cfg(unix)]
pub use shm::{ReadOutcome, ReaderStats, ShmError, ShmReader, ShmWriter};
pub use ws::{WsError, WsSink, WsStats};

/// Variável que força/desliga o canal (`§3.5` #8: `HESTIA_PREVIEW=ws` é debug/fallback).
pub const PREVIEW_MODE_ENV: &str = "HESTIA_PREVIEW";
/// Fallback se o **primeiro frame** não for publicado em 2 s (`§3.5` #8).
pub const FIRST_FRAME_DEADLINE_MS: u64 = 2_000;
/// Fallback com **≥ 3 frames rasgados em 5 s** (`§3.5` #8).
pub const TORN_FRAMES_LIMIT: u32 = 3;
pub const TORN_WINDOW_MS: u64 = 5_000;

/// Um frame de prévia pronto para publicar: geometria + pixels compactos (`width × 4 × height`).
#[derive(Debug, Clone, Copy)]
pub struct Frame<'a> {
    pub width: u32,
    pub height: u32,
    pub format: Format,
    pub color_space: ColorSpace,
    pub pixels: &'a [u8],
}

/// Frame inválido (geometria ou tamanho). Nunca vira frame no fio.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FrameError {
    Geometry,
    Size,
}

impl FrameError {
    #[must_use]
    pub fn detail(self) -> &'static str {
        match self {
            Self::Geometry => "frame_geometry",
            Self::Size => "frame_size",
        }
    }
}

impl<'a> Frame<'a> {
    /// Valida a geometria e exige pixels compactos (sem padding) — o slot aplica `stride`.
    pub fn new(geometry: Geometry, pixels: &'a [u8]) -> Result<Self, FrameError> {
        geometry.validate().map_err(|_| FrameError::Geometry)?;
        if pixels.len() != geometry.tight_bytes() {
            return Err(FrameError::Size);
        }
        Ok(Self {
            width: geometry.width,
            height: geometry.height,
            format: geometry.format,
            color_space: geometry.color_space,
            pixels,
        })
    }

    #[must_use]
    pub fn geometry(&self) -> Geometry {
        Geometry {
            width: self.width,
            height: self.height,
            format: self.format,
            color_space: self.color_space,
        }
    }
}

/// Modo pedido por ambiente; `Auto` mantém o comportamento do `hello`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Auto,
    Shm,
    Ws,
    None,
}

impl Mode {
    /// Lê `HESTIA_PREVIEW` (`auto`/`shm`/`ws`/`none`). Valor desconhecido não muda o canal.
    #[must_use]
    pub fn from_env() -> (Self, Option<String>) {
        match std::env::var(PREVIEW_MODE_ENV) {
            Ok(value) => match value.trim().to_ascii_lowercase().as_str() {
                "" | "auto" => (Self::Auto, None),
                "shm" => (Self::Shm, None),
                "ws" => (Self::Ws, None),
                "none" | "off" => (Self::None, None),
                other => (Self::Auto, Some(format!("{PREVIEW_MODE_ENV}={other:?} desconhecido; usando o canal anunciado"))),
            },
            Err(_) => (Self::Auto, None),
        }
    }
}

/// Decisão do canal para o `hello`, delegada por `host::init_preview` (uma linha no host).
///
/// Regras (`PROTOCOLO §2.1`, `§3.5` #8): `headless` = `none`; `HESTIA_PREVIEW=ws|none` vence o
/// ambiente; nome de segmento válido = `shm` + bloco `shm`. Nome **ausente** ou **inválido** cai
/// para `ws` **anunciado** (com o motivo no log e `stats.preview_fallback = "shm_invalid"`), nunca
/// para um `none` silencioso (`§3.5` #7/#8, F1-S5).
#[must_use]
pub fn plan(headless: bool, env_name: Option<&str>) -> PreviewInit {
    plan_com(headless, env_name, cfg!(unix))
}

/// Igual a [`plan`] com a disponibilidade de `shm` explícita; existe para testar o caminho de
/// plataforma (Windows/macOS) nesta máquina Unix (`MÉDIO-2`).
#[must_use]
pub fn plan_com(headless: bool, env_name: Option<&str>, shm_suportado: bool) -> PreviewInit {
    plan_with(headless, env_name, shm_suportado, segment_geometry)
}

/// Geometria do segmento já criado pelo app, sem mapear (só o cabeçalho de 256 bytes).
///
/// O app cria o segmento no tamanho real da área de exibição (`§3.5` #1); anunciar essa geometria
/// no `hello.render.shm.preview` é o caminho existente para a prévia seguir a exibição em vez do
/// teto fixo 1920×1080 (W33a). Sem segmento (ou inválido), cai no teto do perfil.
#[cfg(unix)]
fn segment_geometry(name: &str) -> Option<Geometry> {
    shm::geometry_of(std::path::Path::new(shm::SHM_DIR), name)
}

/// Em plataforma sem `shm` não há segmento para medir (`MÉDIO-2`).
#[cfg(not(unix))]
fn segment_geometry(_name: &str) -> Option<Geometry> {
    None
}

/// Corpo de [`plan_com`] com a sonda de geometria injetável (teste sem `/dev/shm`).
fn plan_with(headless: bool, env_name: Option<&str>, shm_suportado: bool, geometry: impl Fn(&str) -> Option<Geometry>) -> PreviewInit {
    if headless {
        return PreviewInit {
            channel: PreviewChannel::None,
            shm: None,
            refusal: None,
            fallback: None,
        };
    }
    let (mode, aviso) = Mode::from_env();
    match mode {
        Mode::None => PreviewInit {
            channel: PreviewChannel::None,
            shm: None,
            refusal: aviso,
            fallback: None,
        },
        Mode::Ws => PreviewInit {
            channel: PreviewChannel::Ws,
            shm: None,
            refusal: aviso,
            fallback: None,
        },
        Mode::Auto | Mode::Shm => match env_name {
            Some(name) if shm_nome_valido(name) && shm_suportado => {
                let medida = geometry(name).unwrap_or_else(Geometry::preview_1080p);
                PreviewInit {
                    channel: PreviewChannel::Shm,
                    shm: Some(ShmBlock {
                        preview: ShmPreview {
                            slots: PREVIEW_SHM_SLOTS,
                            stride_align: PREVIEW_STRIDE_ALIGNMENT,
                            max_width: medida.width,
                            max_height: medida.height,
                            header: "HSPV".to_owned(),
                            version: header::VERSION.into(),
                            unlink_after_first_frame: true,
                        },
                    }),
                    refusal: aviso,
                    fallback: None,
                }
            }
            // `shm` não existe nesta plataforma (Windows): o `hello` anuncia `ws`, e não um `shm`
            // que o runtime não consegue abrir (`MÉDIO-2`).
            Some(_name) if !shm_suportado => PreviewInit {
                channel: PreviewChannel::Ws,
                shm: None,
                refusal: Some(format!("{PREVIEW_MODE_ENV}: shm indisponível nesta plataforma; prévia por ws")),
                fallback: Some(("shm_invalid", "unsupported")),
            },
            Some(name) => PreviewInit {
                channel: PreviewChannel::Ws,
                shm: None,
                refusal: Some(format!(
                    "{PREVIEW_MODE_ENV} sem segmento: {name:?} não segue {PREVIEW_SHM_PREFIX}<pid>-<nonce>; prévia por ws"
                )),
                fallback: Some(("shm_invalid", "bad_name")),
            },
            None if mode == Mode::Shm => PreviewInit {
                channel: PreviewChannel::Ws,
                shm: None,
                refusal: Some("HESTIA_PREVIEW=shm sem HESTIA_PREVIEW_SHM; prévia por ws".to_owned()),
                fallback: Some(("shm_invalid", "missing_name")),
            },
            None => PreviewInit {
                channel: PreviewChannel::Ws,
                shm: None,
                refusal: Some("HESTIA_PREVIEW_SHM ausente; prévia por ws".to_owned()),
                fallback: Some(("shm_invalid", "missing_name")),
            },
        },
    }
}

/// Nome aceito de segmento. Delega à regra do host, que é a dona do contrato.
#[must_use]
pub fn shm_nome_valido(name: &str) -> bool {
    crate::host::shm_name_valido(name)
}

/// Estatísticas do canal no lado do serviço. As chaves JSON são as de `stats` no protocolo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stats {
    pub channel: PreviewChannel,
    /// `Some("shm_invalid")` etc. depois de um fallback (`stats.preview_fallback`).
    pub fallback: Option<&'static str>,
    /// Detalhe do último erro de shm (log; o fio só vê `shm_invalid`).
    pub detail: Option<&'static str>,
    pub published: u64,
    pub dropped: u64,
    /// Frames **perdidos** por rasgo, detectados pelo **leitor** (app/Tauri); no serviço é 0.
    pub tearing: u64,
    /// Passadas rasgadas (recuperadas ou não) do seqlock, do **leitor**; no serviço é 0.
    pub torn_attempts: u64,
    /// Bytes de prévia escritos no WebSocket (`F1-S3` exige 0 no canal shm).
    pub ws_preview_bytes: u64,
}

impl Stats {
    #[must_use]
    pub fn to_json(&self) -> Value {
        json!({
            "preview_channel": canal_nome(self.channel),
            "preview_fallback": self.fallback,
            "preview_detail": self.detail,
            "preview_published": self.published,
            "preview_dropped": self.dropped,
            "preview_tearing": self.tearing,
            "preview_torn_attempts": self.torn_attempts,
            "ws_preview_bytes": self.ws_preview_bytes,
        })
    }
}

/// Nome do canal no fio (`PROTOCOLO §2.1`: `shm`/`ws`/`none`).
#[must_use]
pub fn canal_nome(channel: PreviewChannel) -> &'static str {
    match channel {
        PreviewChannel::Shm => "shm",
        PreviewChannel::Ws => "ws",
        PreviewChannel::None => "none",
    }
}

/// Resultado de uma publicação.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Publish {
    pub channel: PreviewChannel,
    pub frame_id: Option<u64>,
    pub fallback: Option<&'static str>,
}

#[derive(Debug)]
enum Inner {
    None,
    Ws,
    #[cfg(unix)]
    Shm(ShmWriter),
}

/// Sink do canal de prévia: dono do escritor shm (quando há) e da fila de fallback WS.
///
/// É `Send + Sync` e publicado por `&self`: o escritor escolhe o slot por `AtomicUsize` e o
/// seqlock protege o leitor; a fila WS é um `Mutex` de profundidade 1.
#[derive(Debug)]
pub struct Sink {
    inner: Mutex<Inner>,
    ws: WsSink,
    channel: AtomicU8,
    /// Geometria do segmento/canal: no `shm` é a do segmento anexado (o app pode criá-lo no
    /// tamanho real da exibição); no `ws` é a geometria pedida (o teto do perfil).
    geometry: Geometry,
    published: std::sync::atomic::AtomicU64,
    dropped: std::sync::atomic::AtomicU64,
    /// `(código, detalhe)` do fallback; `None` enquanto o canal anunciado funciona.
    fallback: Mutex<Option<(&'static str, &'static str)>>,
}

fn canal_codigo(channel: PreviewChannel) -> u8 {
    match channel {
        PreviewChannel::Shm => 1,
        PreviewChannel::Ws => 2,
        PreviewChannel::None => 0,
    }
}

fn canal_de_codigo(code: u8) -> PreviewChannel {
    match code {
        1 => PreviewChannel::Shm,
        2 => PreviewChannel::Ws,
        _ => PreviewChannel::None,
    }
}

impl Sink {
    #[must_use]
    pub fn none() -> Self {
        Self::montar(Inner::None, Geometry::preview_1080p())
    }

    #[must_use]
    pub fn ws() -> Self {
        Self::ws_com(Geometry::preview_1080p())
    }

    #[must_use]
    fn ws_com(geometry: Geometry) -> Self {
        Self::montar(Inner::Ws, geometry)
    }

    #[cfg(unix)]
    #[must_use]
    pub fn shm(writer: ShmWriter) -> Self {
        Self::montar(Inner::Shm(writer), Geometry::preview_1080p())
    }

    fn montar(inner: Inner, geometry: Geometry) -> Self {
        let channel = match inner {
            Inner::None => PreviewChannel::None,
            Inner::Ws => PreviewChannel::Ws,
            #[cfg(unix)]
            Inner::Shm(_) => PreviewChannel::Shm,
        };
        let geometry = match &inner {
            #[cfg(unix)]
            Inner::Shm(writer) => writer.geometry(),
            _ => geometry,
        };
        Self {
            inner: Mutex::new(inner),
            ws: WsSink::new(),
            channel: AtomicU8::new(canal_codigo(channel)),
            geometry,
            published: std::sync::atomic::AtomicU64::new(0),
            dropped: std::sync::atomic::AtomicU64::new(0),
            fallback: Mutex::new(None),
        }
    }

    /// Geometria do canal (segmento no `shm`; teto pedido no `ws`).
    #[must_use]
    pub fn geometry(&self) -> Geometry {
        self.geometry
    }

    /// Abre o sink conforme o canal anunciado. Falha de shm cai para `ws` com o motivo em `stats`.
    ///
    /// O segmento é **anexado** se já existir (caso normal: o app criou) e criado com `0600` se
    /// não existir (ponte da v1, registrada no relatório da F1.9).
    #[must_use]
    pub fn open(channel: PreviewChannel, shm_name: Option<&str>, geometry: Geometry) -> Self {
        #[cfg(unix)]
        {
            Self::open_in(std::path::Path::new(shm::SHM_DIR), channel, shm_name, geometry)
        }
        #[cfg(not(unix))]
        {
            Self::open_in(std::path::Path::new("."), channel, shm_name, geometry)
        }
    }

    /// Variante com diretório explícito do segmento (testes; em produção `/dev/shm`). O caminho de
    /// validação/`mmap` é o mesmo de [`Self::open`].
    #[must_use]
    pub fn open_in(dir: &std::path::Path, channel: PreviewChannel, shm_name: Option<&str>, geometry: Geometry) -> Self {
        match channel {
            PreviewChannel::None => Self::montar(Inner::None, geometry),
            PreviewChannel::Ws => Self::ws_com(geometry),
            PreviewChannel::Shm => {
                #[cfg(unix)]
                {
                    let Some(name) = shm_name.filter(|name| shm_nome_valido(name)) else {
                        return Self::fallback("shm_invalid", "bad_name", geometry);
                    };
                    match ShmWriter::attach_in(dir, name).or_else(|error| match error {
                        ShmError::Open => ShmWriter::create_in(dir, name, geometry),
                        other => Err(other),
                    }) {
                        Ok(writer) => Self::shm(writer),
                        Err(error) => Self::fallback("shm_invalid", error.detail(), geometry),
                    }
                }
                #[cfg(not(unix))]
                {
                    let _ = (dir, shm_name, geometry);
                    Self::fallback("shm_invalid", "unsupported", geometry)
                }
            }
        }
    }

    /// Ponto único da F1.9/F1.10: decide o canal (via [`plan`]) e abre o sink. Quando o `plan` já
    /// rebaixou para `ws` (nome ausente/inválido ou plataforma sem `shm`), o motivo entra em
    /// `stats.preview_fallback` — o fallback nunca é silencioso (`§3.5` #8).
    #[must_use]
    pub fn init(headless: bool, env_name: Option<&str>, geometry: Geometry) -> Self {
        // BAIXO-2: um `SIGKILL` antes do 1º frame não roda `Drop`; a varredura de boot remove
        // somente segmentos cujo `pid` no nome não existe mais.
        #[cfg(unix)]
        {
            let _ = shm::remove_orphans();
        }
        let plano = plan(headless, env_name);
        let sink = Self::open(plano.channel, env_name, geometry);
        if let Some((code, detail)) = plano.fallback {
            *sink.fallback.lock().unwrap_or_else(|envenenado| envenenado.into_inner()) = Some((code, detail));
        }
        sink
    }

    fn fallback(fallback: &'static str, detail: &'static str, geometry: Geometry) -> Self {
        let sink = Self::ws_com(geometry);
        *sink.fallback.lock().unwrap_or_else(|envenenado| envenenado.into_inner()) = Some((fallback, detail));
        sink
    }

    #[must_use]
    pub fn channel(&self) -> PreviewChannel {
        canal_de_codigo(self.channel.load(Ordering::Acquire))
    }

    /// Publica um frame de prévia (o **único** produtor de pixels do canal).
    ///
    /// Erro no shm não derruba a sessão: vira fallback `ws` e o motivo vai para `stats`
    /// (`§3.5` #7/#8).
    pub fn publish(&self, frame: &Frame<'_>, timestamp_ns: u64) -> Publish {
        let mut inner = self.inner.lock().unwrap_or_else(|envenenado| envenenado.into_inner());
        let geometry = frame.geometry();
        match &mut *inner {
            Inner::None => Publish {
                channel: PreviewChannel::None,
                frame_id: None,
                fallback: None,
            },
            Inner::Ws => match ws::encode(ws::frame_id_no_fio(self.published.load(Ordering::Relaxed) + 1), geometry, frame.pixels) {
                Ok(bytes) => {
                    self.ws.publish(bytes);
                    let id = self.published.fetch_add(1, Ordering::AcqRel) + 1;
                    Publish {
                        channel: PreviewChannel::Ws,
                        frame_id: Some(id),
                        fallback: None,
                    }
                }
                Err(error) => {
                    self.dropped.fetch_add(1, Ordering::Relaxed);
                    Publish {
                        channel: PreviewChannel::Ws,
                        frame_id: None,
                        fallback: Some(error.detail()),
                    }
                }
            },
            #[cfg(unix)]
            Inner::Shm(writer) => match writer.publish(frame, timestamp_ns) {
                Ok(frame_id) => {
                    self.published.store(frame_id, Ordering::Release);
                    Publish {
                        channel: PreviewChannel::Shm,
                        frame_id: Some(frame_id),
                        fallback: None,
                    }
                }
                Err(error) => {
                    // `§3.5` #8: header/tamanho divergente ou escrita impossível ⇒ `ws`, anunciado.
                    let detail = error.detail();
                    *inner = Inner::Ws;
                    self.channel.store(canal_codigo(PreviewChannel::Ws), Ordering::Release);
                    *self.fallback.lock().unwrap_or_else(|envenenado| envenenado.into_inner()) = Some(("shm_invalid", detail));
                    self.dropped.fetch_add(1, Ordering::Relaxed);
                    let id = self.published.fetch_add(1, Ordering::AcqRel) + 1;
                    if let Ok(bytes) = ws::encode(ws::frame_id_no_fio(id), geometry, frame.pixels) {
                        self.ws.publish(bytes);
                    }
                    Publish {
                        channel: PreviewChannel::Ws,
                        frame_id: Some(id),
                        fallback: Some("shm_invalid"),
                    }
                }
            },
        }
    }

    /// Anota o quadro `ws` pendente; no `shm` não há o que anotar.
    pub fn anotar_ws(&self, medida: &crate::medida_quadro::MedidaQuadro) {
        self.ws.anotar_pendente(medida);
    }

    /// Retira o quadro de fallback pendente (o laço de controle envia e chama [`Self::note_ws_sent`]).
    #[must_use]
    pub fn take_ws_frame(&self) -> Option<Vec<u8>> {
        self.ws.take_latest()
    }

    /// Registra os bytes de prévia escritos no WebSocket (`ws_preview_bytes`).
    pub fn note_ws_sent(&self, bytes: usize) {
        self.ws.note_sent(bytes);
    }

    #[must_use]
    pub fn stats(&self) -> Stats {
        let inner = self.inner.lock().unwrap_or_else(|envenenado| envenenado.into_inner());
        let (published, dropped) = match &*inner {
            #[cfg(unix)]
            Inner::Shm(writer) => (writer.published(), 0),
            _ => {
                let ws = self.ws.stats();
                (self.published.load(Ordering::Acquire), ws.dropped + self.dropped.load(Ordering::Acquire))
            }
        };
        let (fallback, detail) = {
            let guard = self.fallback.lock().unwrap_or_else(|envenenado| envenenado.into_inner());
            guard.map_or((None, None), |(fallback, detail)| (Some(fallback), Some(detail)))
        };
        Stats {
            channel: canal_de_codigo(self.channel.load(Ordering::Acquire)),
            fallback,
            detail,
            published,
            dropped,
            tearing: 0,
            torn_attempts: 0,
            ws_preview_bytes: self.ws.stats().bytes_sent,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nome(sufixo: u32) -> String {
        format!("hestia-render-preview-{}-{:032x}", std::process::id(), sufixo)
    }

    fn dir() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("hestia-preview-sink-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn headless_nao_anuncia_previa_nem_shm() {
        let plano = plan(true, Some(&nome(1)));
        assert_eq!(plano.channel, PreviewChannel::None);
        assert!(plano.shm.is_none());
    }

    #[test]
    fn ambiente_valido_anuncia_shm_com_o_bloco_do_protocolo() {
        let plano = plan(false, Some(&nome(2)));
        assert_eq!(plano.channel, PreviewChannel::Shm);
        let shm = plano.shm.expect("bloco shm");
        assert_eq!(shm.preview.slots, 3);
        assert_eq!(shm.preview.stride_align, 256);
        assert_eq!(shm.preview.header, "HSPV");
        assert_eq!(shm.preview.version, 1);
        assert!(shm.preview.unlink_after_first_frame);
        assert_eq!((shm.preview.max_width, shm.preview.max_height), (1920, 1080));
    }

    #[test]
    fn nome_ruim_cai_para_ws_anunciado() {
        let plano = plan(false, Some("--preview-shm=1"));
        assert_eq!(plano.channel, PreviewChannel::Ws);
        assert!(plano.shm.is_none());
        assert!(plano.refusal.is_some());
        assert_eq!(plano.fallback, Some(("shm_invalid", "bad_name")));
    }

    #[test]
    fn sem_nome_cai_para_ws_anunciado() {
        let plano = plan(false, None);
        assert_eq!(plano.channel, PreviewChannel::Ws);
        assert!(plano.shm.is_none());
        assert!(plano.refusal.is_some());
        assert_eq!(plano.fallback, Some(("shm_invalid", "missing_name")));
    }

    #[test]
    fn plataforma_sem_shm_anuncia_ws_no_hello() {
        // `MÉDIO-2`: Windows/macOS não têm o ramo `mmap` desta v1; o `hello` não pode mentir `shm`.
        let plano = plan_com(false, Some(&nome(6)), false);
        assert_eq!(plano.channel, PreviewChannel::Ws);
        assert!(plano.shm.is_none());
        assert_eq!(plano.fallback, Some(("shm_invalid", "unsupported")));
    }

    #[test]
    fn plan_invalido_entrega_pelo_sink_com_fallback_visivel() {
        // `ALTO-2`/`F1-S5` ponta a ponta: `plan` decide `ws`, `Sink::init` abre e publica por ws.
        let geo = Geometry::new(64, 8).unwrap();
        let sink = Sink::init(false, Some("outro-nome"), geo);
        assert_eq!(sink.channel(), PreviewChannel::Ws);
        let stats = sink.stats();
        assert_eq!(stats.fallback, Some("shm_invalid"));
        assert_eq!(stats.detail, Some("bad_name"));
        let pixels = vec![3u8; geo.tight_bytes()];
        let frame = Frame::new(geo, &pixels).unwrap();
        assert_eq!(sink.publish(&frame, 1).channel, PreviewChannel::Ws);
        assert!(sink.take_ws_frame().is_some());
    }

    #[test]
    fn plan_anuncia_a_geometria_real_do_segmento_e_cai_no_teto_sem_ele() {
        let pedido = nome(23);
        let com_segmento = plan_with(false, Some(&pedido), true, |_| Geometry::new(1_280, 720).ok());
        assert_eq!(com_segmento.channel, PreviewChannel::Shm);
        let shm = com_segmento.shm.expect("bloco shm");
        assert_eq!(
            (shm.preview.max_width, shm.preview.max_height),
            (1_280, 720),
            "o hello anuncia o tamanho real da exibição, não o teto"
        );

        let sem_segmento = plan_with(false, Some(&pedido), true, |_| None);
        let shm = sem_segmento.shm.expect("bloco shm");
        assert_eq!(
            (shm.preview.max_width, shm.preview.max_height),
            (1_920, 1_080),
            "sem segmento anuncia o teto do perfil"
        );
    }

    #[test]
    fn geometria_do_sink_vem_do_segmento_no_shm_e_do_pedido_no_ws() {
        let dir = dir();
        let geo = Geometry::new(640, 360).unwrap();
        let name = nome(13);
        let writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        let shm = Sink::shm(writer);
        assert_eq!(shm.geometry(), geo, "o segmento do app manda no tamanho real da exibição");

        let pedida = Geometry::new(1_280, 720).unwrap();
        assert_eq!(Sink::ws_com(pedida).geometry(), pedida);
        // Fallback anuncia o motivo sem perder a geometria pedida.
        assert_eq!(Sink::fallback("shm_invalid", "bad_name", pedida).geometry(), pedida);
    }

    #[test]
    fn sink_none_nao_publica_nem_escreve_no_ws() {
        let sink = Sink::none();
        let geo = Geometry::new(16, 4).unwrap();
        let pixels = vec![7u8; geo.tight_bytes()];
        let frame = Frame::new(geo, &pixels).unwrap();
        let publicado = sink.publish(&frame, 1);
        assert_eq!(publicado.channel, PreviewChannel::None);
        assert!(sink.take_ws_frame().is_none());
        let stats = sink.stats();
        assert_eq!(stats.ws_preview_bytes, 0);
        assert_eq!(stats.channel, PreviewChannel::None);
    }

    #[test]
    fn sink_shm_publica_e_nao_usa_o_websocket() {
        let dir = dir();
        let geo = Geometry::new(64, 8).unwrap();
        let name = nome(3);
        let writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        let sink = Sink::shm(writer);
        let pixels = vec![9u8; geo.tight_bytes()];
        let frame = Frame::new(geo, &pixels).unwrap();
        let publicado = sink.publish(&frame, 42);
        assert_eq!(publicado.channel, PreviewChannel::Shm);
        assert_eq!(publicado.frame_id, Some(1));
        assert!(publicado.fallback.is_none());
        // `F1-S3`: zero byte de prévia no WebSocket no canal shm.
        assert!(sink.take_ws_frame().is_none());
        let stats = sink.stats();
        assert_eq!(stats.ws_preview_bytes, 0);
        assert_eq!(stats.published, 1);
        assert_eq!(stats.fallback, None);
    }

    #[test]
    fn erro_no_shm_vira_fallback_ws_anunciado() {
        let dir = dir();
        let geo = Geometry::new(64, 8).unwrap();
        let name = nome(4);
        let writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        let sink = Sink::shm(writer);
        // Geometria diferente da fixa do segmento ⇒ o escritor recusa ⇒ fallback `ws`.
        let outro = Geometry::new(32, 8).unwrap();
        let pixels = vec![1u8; outro.tight_bytes()];
        let frame = Frame::new(outro, &pixels).unwrap();
        let publicado = sink.publish(&frame, 1);
        assert_eq!(publicado.channel, PreviewChannel::Ws);
        assert_eq!(publicado.fallback, Some("shm_invalid"));
        assert!(sink.take_ws_frame().is_some());
        assert_eq!(sink.channel(), PreviewChannel::Ws);
        let stats = sink.stats();
        assert_eq!(stats.fallback, Some("shm_invalid"));
        assert_eq!(stats.detail, Some("geometry_mismatch"));
    }

    #[test]
    fn open_sem_segmento_anexavel_cai_para_ws_com_stats() {
        // Nome válido, segmento ausente e diretório de produção: `create` funciona em `/dev/shm`
        // quando existe; se não existir, o resultado ainda tem de ser `ws` com motivo.
        let name = nome(5);
        let sink = Sink::open(PreviewChannel::Shm, Some(&name), Geometry::new(64, 8).unwrap());
        let stats = sink.stats();
        assert!(matches!(stats.channel, PreviewChannel::Shm | PreviewChannel::Ws));
        if stats.channel == PreviewChannel::Ws {
            assert_eq!(stats.fallback, Some("shm_invalid"));
        } else {
            assert_eq!(stats.fallback, None);
        }
        // Limpeza: o escritor criado em `/dev/shm` é removido no drop.
        drop(sink);
    }

    #[test]
    fn nome_invalido_no_open_cai_para_ws_sem_tocar_em_shm() {
        let sink = Sink::open(PreviewChannel::Shm, Some("nome-ruim"), Geometry::new(64, 8).unwrap());
        assert_eq!(sink.channel(), PreviewChannel::Ws);
        let stats = sink.stats();
        assert_eq!(stats.fallback, Some("shm_invalid"));
        assert_eq!(stats.detail, Some("bad_name"));
    }

    #[test]
    fn stats_json_usa_as_chaves_do_protocolo() {
        let stats = Sink::none().stats();
        let value = stats.to_json();
        assert_eq!(value["preview_channel"], "none");
        assert_eq!(value["preview_tearing"], 0);
        assert_eq!(value["preview_torn_attempts"], 0);
        assert_eq!(value["ws_preview_bytes"], 0);
        assert!(value.get("preview_fallback").is_some());
    }
}
