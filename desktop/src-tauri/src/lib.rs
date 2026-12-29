//! Casca desktop do Hestia: abre a janela com o app web já gerado em
//! `apps/web/dist`. A interface web decide quando verificar/instalar atualizações;
//! aqui ficam só os comandos que falam com o `tauri_plugin_updater` e com a pasta
//! de projetos (`biblioteca`, um projeto por pasta).

use std::process::{Command, Stdio};
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

mod biblioteca;
mod collab;
// Ponte MCP externa: caminho absoluto do executável único empacotado como externalBin.
mod assistente;
// F1.8: sidecar `hestia-renderer` (spawn sob demanda, token, prévia).
mod render;
// 0.2.8: renderizacao externa com Blender Cycles em segundo plano a partir de .glb.
mod blender_render;
// 0.2.8 (F1): prévia do render numa superfície nativa dentro da janela do app (feature `render-nativo`).
mod render_nativo;
// G-ia-denoise + G-video: gerenciador unificado de componentes opcionais (OIDN + FFmpeg LGPL).
mod optional_components;
// G-ia-denoise: fachada legada de comandos Intel OIDN sobre `optional_components`.
mod oidn_component;
// G-video: codificador MP4 via FFmpeg (componente opcional > PATH > somente PNG).
mod video_encode;
// G-materiais-vivo: cache em disco das esferas PBR.
mod material_cache;
// SUPLEMENTOS (Fase D): leitura de pasta de suplemento em desenvolvimento.
mod suplementos;
// Plataforma de plugins: gravação de arquivos escolhidos pelo usuário (`ctx.fs`, `.part` + rename atômico).
mod arquivos;
// 0.2.9 (E1): chat nativo de IA no app + cofre de senhas do sistema.
mod ia_chat;
mod ia_cofre;
mod ia_imagem_segura;

const URL_FORMULARIO_CATALOGO: &str =
    "https://github.com/engdennylsonsantos-cloud/Hestia-suplementos/issues/new";
const URL_FORMULARIO_ERRO_HESTIA: &str =
    "https://github.com/engdennylsonsantos-cloud/Hestia/issues/new";
const URL_GUIA_CONTRIBUICAO_HESTIA: &str =
    "https://github.com/engdennylsonsantos-cloud/Hestia/blob/main/CONTRIBUTING.md";
const URL_REPOSITORIO_HESTIA: &str = "https://github.com/engdennylsonsantos-cloud/Hestia";
const URL_LICENCA_HESTIA: &str =
    "https://github.com/engdennylsonsantos-cloud/Hestia/blob/main/LICENSE";
const URL_CONTRIBUIDORES_HESTIA: &str =
    "https://github.com/engdennylsonsantos-cloud/Hestia/graphs/contributors";
const URL_CODIGO_FONTE_HESTIA: &str = "https://github.com/engdennylsonsantos-cloud/Hestia/tree/v";

fn url_externa_permitida(url: &str) -> bool {
    if url.is_empty() || url.len() > 2000 {
        return false;
    }
    if url.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return false;
    }
    let com_query = |base: &str| {
        url == base
            || url
                .strip_prefix(base)
                .is_some_and(|resto| resto.starts_with('?'))
    };
    com_query(URL_FORMULARIO_CATALOGO)
        || com_query(URL_FORMULARIO_ERRO_HESTIA)
        || url == URL_GUIA_CONTRIBUICAO_HESTIA
        || url == URL_REPOSITORIO_HESTIA
        || url == URL_LICENCA_HESTIA
        || url == URL_CONTRIBUIDORES_HESTIA
        || url
            .strip_prefix(URL_CODIGO_FONTE_HESTIA)
            .is_some_and(|versao| {
                !versao.is_empty()
                    && versao
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '+'))
            })
}

/// Abre uma URL no navegador padrão usando o mesmo abridor do sistema das pastas (sem shell do webview).
fn abrir_url_no_sistema(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let mut comando = Command::new("explorer");
    #[cfg(target_os = "macos")]
    let mut comando = Command::new("open");
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut comando = Command::new("xdg-open");
    comando
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("não foi possível abrir o endereço no navegador: {e}"))
}

/// Abre somente o formulário de envio do catálogo no navegador padrão (desktop/Tauri).
#[tauri::command]
fn abrir_url_externa(url: String) -> Result<(), String> {
    if !url_externa_permitida(&url) {
        return Err("endereço não permitido para abertura externa".into());
    }
    abrir_url_no_sistema(&url)
}

/// Consulta o updater e devolve a versão nova com as notas (`notes` do latest.json).
/// `null` significa que já estamos na versão mais recente.
#[tauri::command]
async fn verificar_atualizacao(app: AppHandle) -> Result<Option<serde_json::Value>, String> {
    let atualizador = app
        .updater()
        .map_err(|e| format!("atualizador indisponível: {e}"))?;

    let Some(atualizacao) = atualizador
        .check()
        .await
        .map_err(|e| format!("falha ao verificar atualização: {e}"))?
    else {
        return Ok(None);
    };

    Ok(Some(serde_json::json!({
        "versao": atualizacao.version,
        "notas": atualizacao.body,
    })))
}

/// Baixa, confere a assinatura, instala e reinicia. O app web chama isto apenas
/// depois da confirmação do usuário no diálogo "Sobre" ou no aviso de abertura.
#[tauri::command]
async fn instalar_atualizacao(app: AppHandle) -> Result<(), String> {
    let atualizador = app
        .updater()
        .map_err(|e| format!("atualizador indisponível: {e}"))?;

    let Some(atualizacao) = atualizador
        .check()
        .await
        .map_err(|e| format!("falha ao verificar atualização: {e}"))?
    else {
        return Ok(());
    };

    atualizacao
        .download_and_install(|_bytes, _total| {}, || {})
        .await
        .map_err(|e| format!("falha ao baixar ou instalar a atualização: {e}"))?;

    // O plugin de processo expõe reinício por `restart`; no Tauri 2.4 o reinício
    // ordenado é `request_restart` (o mesmo que o comando do plugin usa).
    app.request_restart();
    Ok(())
}

pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            // Bancada manual da prévia nativa (só com a feature e `HESTIA_NATIVO_BANCO`); no-op no app normal.
            render_nativo::banco_se_pedido(app.handle().clone());
            assistente::renovar_copia_da_ponte(app.handle());
            Ok(())
        })
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            verificar_atualizacao,
            instalar_atualizacao,
            abrir_url_externa,
            assistente::assistente_caminho_mcp,
            biblioteca::biblioteca_escolher_raiz,
            biblioteca::biblioteca_escolher_destino,
            biblioteca::biblioteca_renomear,
            biblioteca::biblioteca_raiz_lembrada,
            biblioteca::biblioteca_esquecer,
            biblioteca::biblioteca_ler_indice,
            biblioteca::biblioteca_listar,
            biblioteca::biblioteca_ler,
            biblioteca::biblioteca_gravar,
            biblioteca::biblioteca_gravar_indice,
            biblioteca::biblioteca_mover_lixeira,
            biblioteca::biblioteca_listar_lixeira,
            biblioteca::biblioteca_restaurar_lixeira,
            biblioteca::biblioteca_mostrar_na_pasta,
            biblioteca::biblioteca_arquivo_existe,
            collab::collab_iniciar_servidor,
            collab::collab_parar_servidor,
            collab::collab_status_servidor,
            // F1.8 — sidecar de render (o processo só sobe quando a view chama `render_spawn`).
            render::render_spawn,
            render::render_stop,
            render::render_status,
            render::render_auth_proof,
            render::render_preview_frame,
            render::render_pasta_saida_padrao,
            // W71 — cria/valida a pasta de saída antes do still (fallback para a pasta padrão).
            render::render_preparar_pasta_saida,
            // W8 — cache local de texturas baixadas pelo front (nunca lê arquivo arbitrário).
            render::render_gravar_textura,
            render::render_gravar_textura_binario,
            render::render_preparar_texturas_nativas,
            render::render_verificar_texturas,
            // 0.3.0 — galeria padrão de HDRI: presença e bytes só de nomes da lista fechada.
            render::render_hdri_galeria_presentes,
            render::render_hdri_galeria_ler,
            // W10c — galeria da pasta de saída (só metadados/bytes de .png/.exr dentro da pasta).
            render::render_listar_capturas,
            render::render_ler_captura,
            render::render_caminho_captura,
            render::render_ler_miniatura,
            render::render_gerar_miniaturas_faltantes,
            render::render_excluir_captura,
            // W35b — pasta do projeto, metadados ao lado, salvar como, abrir pasta e mover antigas.
            render::render_pasta_capturas,
            render::render_gravar_metadados,
            render::render_ler_metadados,
            render::render_preferencias_ler,
            render::render_preferencias_gravar,
            render::render_salvar_captura_como,
            render::render_abrir_pasta,
            render::render_mover_capturas_do_padrao,
            render::render_diag,
            // 0.2.8 (F1) — `viewport.rect` da interface e estado da prévia nativa (no-op sem a feature).
            render_nativo::render_viewport_rect,
            render_nativo::render_camera_nativa,
            render_nativo::render_gerar_parede_rust,
            render_nativo::render_nativo_status,
            // 0.2.8 (r14) — ponteiro sobre a imagem (soltar material) e miniatura da vista nativa.
            render_nativo::render_ponteiro_na_area,
            render_nativo::render_miniatura_vista,
            // G-ia-denoise + G-video — componentes opcionais + codificador MP4
            optional_components::optional_components_list,
            optional_components::optional_component_status,
            optional_components::optional_component_install,
            optional_components::optional_component_install_from_file,
            optional_components::optional_component_cancel,
            optional_components::optional_component_remove,
            oidn_component::oidn_component_status,
            oidn_component::oidn_component_install,
            oidn_component::oidn_component_cancel,
            oidn_component::oidn_component_remove,
            video_encode::render_ffmpeg_status,
            video_encode::render_encode_video_mp4,
            // G-materiais-vivo — cache em disco das esferas PBR
            material_cache::render_sphere_cache_get,
            material_cache::render_sphere_cache_put,
            // 0.2.8 — Renderizar com Blender
            blender_render::blender_status,
            blender_render::blender_set_path,
            blender_render::blender_pick_executable,
            blender_render::blender_pick_output_dir,
            blender_render::blender_render_start,
            blender_render::blender_render_poll,
            blender_render::blender_render_cancel,
            // SUPLEMENTOS (Fase D)
            suplementos::suplementos_ler_pasta,
            // 0.2.9 (E1) — chat nativo de IA (cofre + provedor + streaming SSE)
            ia_chat::ia_info,
            ia_chat::ia_listar_modelos,
            ia_chat::ia_salvar_config,
            ia_chat::ia_esquecer_chave,
            ia_chat::ia_chamada_json,
            ia_chat::ia_stream_iniciar,
            ia_chat::ia_stream_cancelar,
            ia_imagem_segura::ia_buscar_imagem_segura,
            // Plataforma (`io.file` / `ctx.fs`): gravação mediada pelo usuário em `.part` + rename atômico.
            arquivos::fs_salvar_iniciar,
            arquivos::fs_salvar_bloco,
            arquivos::fs_salvar_fim,
            arquivos::fs_salvar_abortar,
            arquivos::fs_caminho_salvo,
            arquivos::fs_mostrar_na_pasta
        ])
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o Hestia");

    app.run(|_app, evento| match evento {
        tauri::RunEvent::WindowEvent {
            event: tauri::WindowEvent::Focused(focado),
            ..
        } => render_nativo::definir_foco_janela(focado),
        // A janela filha da prévia nativa tem de sumir antes do toplevel ser destruído.
        tauri::RunEvent::WindowEvent {
            event: tauri::WindowEvent::CloseRequested { .. },
            ..
        } => render_nativo::encerrar(),
        // `Drop` do supervisor: nada de filho órfão ao fechar o app (`ARQUITETURA-RUST §3.2`).
        tauri::RunEvent::Exit => {
            render_nativo::encerrar();
            render::encerrar_no_exit();
            blender_render::encerrar_no_exit();
            ia_chat::encerrar_no_exit();
            arquivos::encerrar_no_exit();
        }
        _ => {}
    });
}

#[cfg(test)]
mod testes_url_externa {
    use super::*;

    #[test]
    fn aceita_somente_o_formulario_do_catalogo() {
        assert!(url_externa_permitida(URL_FORMULARIO_CATALOGO));
        assert!(url_externa_permitida(&format!(
            "{URL_FORMULARIO_CATALOGO}?template=enviar.yml"
        )));
        assert!(url_externa_permitida(URL_FORMULARIO_ERRO_HESTIA));
        assert!(url_externa_permitida(&format!(
            "{URL_FORMULARIO_ERRO_HESTIA}?template=bug.yml"
        )));
        assert!(url_externa_permitida(URL_GUIA_CONTRIBUICAO_HESTIA));
        assert!(!url_externa_permitida(&format!(
            "{URL_GUIA_CONTRIBUICAO_HESTIA}?x=1"
        )));
        assert!(!url_externa_permitida("https://exemplo.invalid/"));
        assert!(!url_externa_permitida(&format!(
            "{URL_FORMULARIO_CATALOGO}/extra"
        )));
        assert!(!url_externa_permitida(&format!(
            "{URL_FORMULARIO_CATALOGO}?x=1 2"
        )));
    }

    #[test]
    fn aceita_repositorio_licenca_e_etiqueta_de_versao() {
        assert!(url_externa_permitida(URL_REPOSITORIO_HESTIA));
        assert!(url_externa_permitida(URL_LICENCA_HESTIA));
        assert!(url_externa_permitida(&format!(
            "{URL_CODIGO_FONTE_HESTIA}0.3.0"
        )));
        assert!(url_externa_permitida(&format!(
            "{URL_CODIGO_FONTE_HESTIA}0.3.0-rc.1+build"
        )));
        assert!(!url_externa_permitida(URL_CODIGO_FONTE_HESTIA));
        assert!(!url_externa_permitida(&format!(
            "{URL_CODIGO_FONTE_HESTIA}0.3.0/extra"
        )));
        assert!(!url_externa_permitida(&format!("{URL_LICENCA_HESTIA}?x=1")));
        assert!(!url_externa_permitida("https://exemplo.invalid/Hestia"));
    }
}
