// Evita a janela de console extra no Windows em versões de release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    if std::env::var_os("JSC_forceRAMSize").is_none() {
        // Ajusta o teto de RAM visto pelo coletor do motor web embutido para antecipar coletas de buffers 3D.
        std::env::set_var("JSC_forceRAMSize", "1610612736");
    }
    hestia_desktop_lib::run()
}
