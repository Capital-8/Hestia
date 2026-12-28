//! Ciclo de vida da prévia nativa no Linux X11: janela filha + host do render dentro do app.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use render_service::embutido::{self, Embutido};
use render_service::nativo::{self, NativeEvent, NativeLink};
use tauri::{AppHandle, Emitter, Manager};

use super::x11::{abrir_alvo_de_render, Apresentador};
use super::{montar_miniatura, ponto_na_area, MiniaturaVista, PontoArea, RectCss};

/// Quanto esperar o host parar antes de destruir a janela (a thread pode estar num quadro de GPU).
const ESPERA_PARAR_HOST: Duration = Duration::from_secs(3);

struct Estado {
    host: Embutido,
    apresentador: Apresentador,
}

fn estado() -> MutexGuard<'static, Option<Estado>> {
    static ESTADO: OnceLock<Mutex<Option<Estado>>> = OnceLock::new();
    ESTADO
        .get_or_init(|| Mutex::new(None))
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Último retângulo da interface: o apresentador que sobe depois nasce no lugar certo.
fn ultimo_rect() -> MutexGuard<'static, Option<RectCss>> {
    static ULTIMO: OnceLock<Mutex<Option<RectCss>>> = OnceLock::new();
    ULTIMO
        .get_or_init(|| Mutex::new(None))
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

static JANELA_FOCADA: AtomicBool = AtomicBool::new(true);

/// Atualiza se a janela principal está em foco/visível e pausa a superfície nativa ao desfocar/minimizar.
pub fn definir_foco_janela(focado: bool) {
    JANELA_FOCADA.store(focado, Ordering::Relaxed);
    if let Some(e) = estado().as_ref() {
        let visivel = focado && ultimo_rect().as_ref().is_some_and(|r| r.visible);
        e.apresentador.shared.set_visible(visivel);
    }
}

pub fn aplicar_rect(mut rect: RectCss) -> bool {
    *ultimo_rect() = Some(rect.clone());
    rect.visible = rect.visible && JANELA_FOCADA.load(Ordering::Relaxed);
    match estado().as_ref() {
        Some(e) => {
            e.apresentador.aplicar(rect);
            true
        }
        None => false,
    }
}

/// Publica a pose mais recente da câmera direto no `NativeShared` (sem fila, prioridade sobre WS).
pub fn publicar_camera(rev: u32, camera: serde_json::Value) -> Result<bool, String> {
    let guarda = estado();
    let Some(e) = guarda.as_ref() else {
        return Ok(false);
    };
    e.apresentador.shared.publish_camera_json(rev, camera)
}

/// Gera malhas de parede reta direto no lado nativo, devolvendo apenas metadados leves.
pub fn gerar_paredes_rust(paredes: Vec<serde_json::Value>) -> Result<serde_json::Value, String> {
    if !esta_ativo() {
        return Ok(serde_json::json!({ "ativo": false, "paredes": [] }));
    }
    let mut specs = Vec::with_capacity(paredes.len());
    for p in paredes {
        let spec: render_service::parede_malha::ParedeRetaSpec =
            serde_json::from_value(p).map_err(|e| format!("parede inválida: {e}"))?;
        specs.push(spec);
    }
    let resultados = render_service::parede_malha::gerar_paredes_retas(&specs);
    let mut resumo = Vec::with_capacity(resultados.len());
    for (spec, res) in specs.iter().zip(resultados) {
        match res {
            Ok(malha) => resumo.push(serde_json::json!({
                "id": malha.id,
                "ok": true,
                "hash": malha.hash,
                "vertexCount": malha.vertex_count(),
                "indexCount": malha.index_count(),
            })),
            Err(motivo) => resumo.push(serde_json::json!({
                "id": spec.id,
                "ok": false,
                "motivo": motivo,
            })),
        }
    }
    Ok(serde_json::json!({ "ativo": true, "paredes": resumo }))
}

/// Ponteiro sobre a imagem (px CSS da área), se a prévia nativa está de pé e o ponteiro está nela.
/// Não segura o estado global enquanto espera a thread da janela responder.
#[must_use]
pub fn ponteiro_na_area() -> Option<PontoArea> {
    let (cliente, shared) = {
        let guarda = estado();
        let e = guarda.as_ref()?;
        (e.apresentador.cliente(), Arc::clone(&e.apresentador.shared))
    };
    let rect = ultimo_rect().clone()?;
    let (x, y) = cliente.ponteiro()?;
    ponto_na_area(&rect, shared.size(), x, y)
}

/// Lê o que a janela filha mostra e reamostra para `alvo` (largura, altura). `Ok(None)` sem prévia
/// nativa, janela escondida/fora da tela ou quadro ainda preto.
pub fn capturar_vista(alvo: (u32, u32)) -> Result<Option<MiniaturaVista>, String> {
    let cliente = {
        let guarda = estado();
        let Some(e) = guarda.as_ref() else {
            return Ok(None);
        };
        e.apresentador.cliente()
    };
    let Some(q) = cliente.capturar()? else {
        return Ok(None);
    };
    Ok(montar_miniatura(
        &q.pixels, q.largura, q.altura, q.ordem, alvo,
    ))
}

#[must_use]
pub fn esta_ativo() -> bool {
    estado().is_some()
}

#[must_use]
pub fn porta_embutida() -> Option<u16> {
    estado().as_ref().map(|e| e.host.port())
}

/// XID do toplevel do Tauri (somente X11). Lido na thread principal (o GTK não é thread-safe).
fn xid_da_janela(app: &AppHandle) -> Result<u64, String> {
    let (tx, rx) = mpsc::channel::<Result<u64, String>>();
    let app_main = app.clone();
    app.run_on_main_thread(move || {
        let resultado = app_main
            .get_webview_window("main")
            .ok_or_else(|| "janela `main` não encontrada".to_owned())
            .and_then(|janela| janela.window_handle().map(|h| h.as_raw()).map_err(|e| format!("handle da janela: {e}")))
            .and_then(|raw| match raw {
                RawWindowHandle::Xlib(h) => Ok(h.window),
                RawWindowHandle::Xcb(h) => Ok(u64::from(h.window.get())),
                outro => Err(format!(
                    "a prévia nativa precisa de X11 e a janela é {outro:?} (Wayland: abra com GDK_BACKEND=x11 para usar XWayland)"
                )),
            });
        let _ = tx.send(resultado);
    })
    .map_err(|e| format!("thread principal indisponível: {e}"))?;
    rx.recv_timeout(Duration::from_secs(5))
        .map_err(|_| "a thread principal não respondeu em 5 s".to_owned())?
}

/// Sobe a janela filha e o host do render no processo. Devolve a porta de loopback do protocolo.
/// Idempotente: já ativo, devolve a mesma porta.
pub fn iniciar_em_processo(
    app: &AppHandle,
    token_file: PathBuf,
    origens: Vec<String>,
    sem_token: bool,
) -> Result<u16, String> {
    let mut guarda = estado();
    if let Some(e) = guarda.as_ref() {
        if e.host.rodando() {
            return Ok(e.host.port());
        }
    }
    // Estado velho (host morreu): limpa antes de recriar.
    if let Some(mut velho) = guarda.take() {
        nativo::uninstall();
        velho.host.parar(Duration::from_millis(500));
        velho.apresentador.parar();
    }
    let pai = xid_da_janela(app)?;
    let inicial = ultimo_rect().clone();
    let apresentador = Apresentador::iniciar(pai, app.clone(), inicial)?;
    let app_eventos = app.clone();
    nativo::install(Arc::new(NativeLink {
        shared: Arc::clone(&apresentador.shared),
        factory: Box::new(abrir_alvo_de_render),
        events: Box::new(move |evento: NativeEvent| {
            // O Tauri não aceita `.` em nome de evento: `render.state` vira `render:state`.
            let _ = app_eventos.emit(&evento.name.replace('.', ":"), evento.payload);
        }),
    }));
    let host = match embutido::iniciar(embutido::Config {
        token_file,
        extra_origins: origens,
        log_file: None,
        sem_token,
    }) {
        Ok(h) => h,
        Err(e) => {
            nativo::uninstall();
            let mut apresentador = apresentador;
            apresentador.parar();
            return Err(e);
        }
    };
    let porta = host.port();
    *guarda = Some(Estado { host, apresentador });
    Ok(porta)
}

/// Para só o host (solta o grafo e a superfície) e destrói a janela. O app pode subir de novo.
pub fn parar_host() {
    let Some(mut e) = estado().take() else {
        return;
    };
    // Ordem: avisa o renderer, para o host (ele solta a superfície), só então destrói a janela.
    e.apresentador.shared.close();
    e.host.parar(ESPERA_PARAR_HOST);
    nativo::uninstall();
    e.apresentador.parar();
}

/// Fechamento do app: a janela filha precisa sumir **antes** do toplevel do Tauri.
pub fn encerrar() {
    parar_host();
}
