//! Fachada legada de `oidn_component_*` sobre o registro genérico [`crate::optional_components`].

use std::path::PathBuf;

use tauri::AppHandle;

use crate::optional_components::{
    self, optional_component_cancel, optional_component_install, optional_component_remove,
    optional_component_status,
};

pub use crate::optional_components::OptionalComponentStatus;

/// Variável de ambiente usada pelo sidecar para localizar a biblioteca OIDN (`desktop/src-tauri/src/render.rs`).
pub const OIDN_DIR_ENV: &str = "HESTIA_OIDN_DIR";

#[must_use]
pub fn installed_lib_dir(app: &AppHandle) -> Option<PathBuf> {
    optional_components::installed_component_dir(app, "oidn")
}

#[tauri::command]
pub fn oidn_component_status(app: AppHandle) -> Result<OptionalComponentStatus, String> {
    optional_component_status(app, "oidn".to_owned())
}

#[tauri::command]
pub fn oidn_component_cancel() -> Result<(), String> {
    optional_component_cancel("oidn".to_owned())
}

#[tauri::command]
pub fn oidn_component_remove(app: AppHandle) -> Result<OptionalComponentStatus, String> {
    optional_component_remove(app, "oidn".to_owned())
}

#[tauri::command]
pub async fn oidn_component_install(
    app: AppHandle,
    source: Option<String>,
    custom_url: Option<String>,
) -> Result<OptionalComponentStatus, String> {
    optional_component_install(app, "oidn".to_owned(), source, custom_url).await
}
