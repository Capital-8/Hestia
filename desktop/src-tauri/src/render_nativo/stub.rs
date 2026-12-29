//! Apresentador desligado: build sem a feature `render-nativo` ou plataforma sem apresentador
//! (Windows/macOS nesta fase). Nada aqui entra em pânico e nada sobe: o app segue com o sidecar.

use tauri::AppHandle;

use super::{MiniaturaVista, PontoArea, RectCss};

/// Sem apresentador: o retângulo é aceito e ignorado.
pub fn aplicar_rect(_rect: RectCss) -> bool {
    false
}

/// Sem apresentador nativo: pede fallback para o WebSocket.
pub fn publicar_camera(_rev: u32, _camera: serde_json::Value) -> Result<bool, String> {
    Ok(false)
}

/// Sem apresentador nativo: sinaliza fallback automático ao TS.
pub fn gerar_paredes_rust(_paredes: Vec<serde_json::Value>) -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({ "ativo": false, "paredes": [] }))
}

pub fn definir_foco_janela(_focado: bool) {}

#[must_use]
pub fn esta_ativo() -> bool {
    false
}

#[must_use]
pub fn porta_embutida() -> Option<u16> {
    None
}

/// Não sobe nada: o chamador usa o sidecar.
pub fn iniciar_em_processo(
    _app: &AppHandle,
    _token_file: std::path::PathBuf,
    _origens: Vec<String>,
    _sem_token: bool,
) -> Result<u16, String> {
    Err("prévia nativa indisponível neste build (feature render-nativo ausente ou plataforma sem apresentador)".to_owned())
}

pub fn parar_host() {}

pub fn encerrar() {}

/// Sem apresentador não há ponteiro sobre a imagem.
#[must_use]
pub fn ponteiro_na_area() -> Option<PontoArea> {
    None
}

/// Sem apresentador não há imagem a ler: a interface segue sem miniatura.
pub fn capturar_vista(_alvo: (u32, u32)) -> Result<Option<MiniaturaVista>, String> {
    Ok(None)
}
