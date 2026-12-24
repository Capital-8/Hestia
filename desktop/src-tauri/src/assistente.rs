//! Caminho do executável da ponte MCP empacotado como `externalBin` (`binaries/hestia-mcp`).
//!
//! O app instalado gera a configuração do assistente com o caminho absoluto real desse executável, que fica ao
//! lado do executável do app (`usr/bin/` no Linux, pasta do `.exe` no Windows, `Contents/MacOS/` no macOS).
//! `HESTIA_MCP_BIN` serve só para testes/diagnóstico, como o override do renderizador.
//!
//! No AppImage o executável mora numa montagem temporária, que muda a cada abertura e some ao fechar o app.
//! Ali a ponte é copiada para a pasta de dados do app, e a configuração do assistente aponta para essa cópia.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

const fn nome_binario(windows: bool) -> &'static str {
    if windows {
        "hestia-mcp.exe"
    } else {
        "hestia-mcp"
    }
}

fn absolutizar(caminho: PathBuf) -> Result<PathBuf, String> {
    if caminho.is_absolute() {
        return Ok(caminho);
    }
    let atual = std::env::current_dir()
        .map_err(|e| format!("não foi possível ler a pasta atual: {e}"))?;
    Ok(atual.join(caminho))
}

fn resolver_binario_em(
    executavel: &Path,
    env_override: Option<&OsStr>,
    windows: bool,
) -> Result<PathBuf, String> {
    if let Some(caminho) = env_override {
        let caminho = PathBuf::from(caminho);
        if !caminho.is_file() {
            return Err(format!(
                "HESTIA_MCP_BIN aponta para {}, que não existe",
                caminho.display()
            ));
        }
        return absolutizar(caminho);
    }
    let pasta = executavel
        .parent()
        .ok_or("o executável do app não tem pasta")?;
    let caminho = pasta.join(nome_binario(windows));
    if !caminho.is_file() {
        return Err(format!(
            "executável da ponte MCP não encontrado em {} — gere com \
             `node scripts/dev/build-mcp-sidecar.mjs` antes de `tauri dev`/`tauri build` \
             (bundle.externalBin `binaries/hestia-mcp`)",
            caminho.display()
        ));
    }
    let caminho = absolutizar(caminho)?;
    #[cfg(unix)]
    if let Ok(real) = std::fs::canonicalize(&caminho) {
        return Ok(real);
    }
    Ok(caminho)
}

/// O app está rodando de dentro de um AppImage? (`APPDIR` é a montagem; herdada de outro programa não conta.)
fn dentro_de_appimage(executavel: &Path, appdir: Option<&OsStr>) -> bool {
    appdir.is_some_and(|d| !d.is_empty() && executavel.starts_with(d))
}

fn mesmo_conteudo(a: &Path, b: &Path) -> bool {
    let tamanho = |p: &Path| std::fs::metadata(p).map(|m| m.len()).ok();
    let resumo = |p: &Path| {
        let mut hasher = blake3::Hasher::new();
        let mut arquivo = std::fs::File::open(p).ok()?;
        std::io::copy(&mut arquivo, &mut hasher).ok()?;
        Some(hasher.finalize())
    };
    tamanho(a).is_some() && tamanho(a) == tamanho(b) && resumo(a) == resumo(b)
}

/// Copia a ponte para `<pasta_dados>/ponte/` se ainda não houver uma cópia igual. A troca é por renomeação,
/// então funciona mesmo com um assistente usando a cópia anterior.
fn copia_estavel(origem: &Path, pasta_dados: &Path) -> Result<PathBuf, String> {
    let pasta = pasta_dados.join("ponte");
    let destino = pasta.join(nome_binario(cfg!(windows)));
    if mesmo_conteudo(origem, &destino) {
        return Ok(destino);
    }
    let erro = |e: std::io::Error| {
        format!(
            "não foi possível preparar a ponte do assistente em {}: {e}",
            destino.display()
        )
    };
    std::fs::create_dir_all(&pasta).map_err(erro)?;
    let parcial = pasta.join(format!(".parcial-{}", std::process::id()));
    let copiada = std::fs::copy(origem, &parcial).and_then(|_| std::fs::rename(&parcial, &destino));
    if let Err(e) = copiada {
        let _ = std::fs::remove_file(&parcial);
        return Err(erro(e));
    }
    Ok(destino)
}

fn caminho_para_o_assistente(pasta_dados: Option<PathBuf>) -> Result<PathBuf, String> {
    let executavel = std::env::current_exe()
        .map_err(|e| format!("não foi possível localizar o executável do app: {e}"))?;
    let override_teste = std::env::var_os("HESTIA_MCP_BIN");
    let caminho = resolver_binario_em(&executavel, override_teste.as_deref(), cfg!(windows))?;
    if override_teste.is_none()
        && dentro_de_appimage(&executavel, std::env::var_os("APPDIR").as_deref())
    {
        let pasta = pasta_dados.ok_or("não foi possível localizar a pasta de dados do app")?;
        return copia_estavel(&caminho, &pasta);
    }
    Ok(caminho)
}

/// Devolve o caminho absoluto do executável único da ponte MCP, válido para pôr na configuração do assistente.
#[tauri::command]
pub async fn assistente_caminho_mcp(app: AppHandle) -> Result<String, String> {
    let pasta_dados = app.path().app_data_dir().ok();
    let caminho =
        tauri::async_runtime::spawn_blocking(move || caminho_para_o_assistente(pasta_dados))
            .await
            .map_err(|e| format!("não foi possível preparar a ponte do assistente: {e}"))??;
    Ok(caminho.to_string_lossy().into_owned())
}

/// Ao abrir o app, renova a cópia da ponte que já exista (app atualizado = ponte nova para o assistente).
pub fn renovar_copia_da_ponte(app: &AppHandle) {
    let Ok(pasta_dados) = app.path().app_data_dir() else {
        return;
    };
    if !pasta_dados.join("ponte").is_dir() {
        return;
    }
    std::thread::spawn(move || {
        if let Err(e) = caminho_para_o_assistente(Some(pasta_dados)) {
            eprintln!("{e}");
        }
    });
}

#[cfg(test)]
mod testes {
    use super::*;

    fn pasta_temporaria(nome: &str) -> PathBuf {
        let marca = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "hestia-mcp-paths-{nome}-{}-{marca}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).expect("pasta temporária");
        dir
    }

    #[test]
    fn resolve_ao_lado_do_executavel_nas_tres_plataformas() {
        let base = pasta_temporaria("tres");
        let unix_dir = base.join("unix");
        std::fs::create_dir_all(&unix_dir).expect("unix dir");
        let unix_exe = unix_dir.join("hestia-desktop");
        let unix_bin = unix_dir.join("hestia-mcp");
        std::fs::write(&unix_bin, b"").expect("bin unix");
        let resolvido = resolver_binario_em(&unix_exe, None, false).expect("unix resolve");
        assert!(resolvido.is_absolute());
        assert_eq!(resolvido, unix_bin);

        let win_dir = base.join("win");
        std::fs::create_dir_all(&win_dir).expect("win dir");
        let win_exe = win_dir.join("Hestia.exe");
        let win_bin = win_dir.join("hestia-mcp.exe");
        std::fs::write(&win_bin, b"").expect("bin win");
        assert_eq!(
            resolver_binario_em(&win_exe, None, true).expect("win resolve"),
            win_bin
        );

        let mac_dir = base.join("mac");
        std::fs::create_dir_all(&mac_dir).expect("mac dir");
        let mac_exe = mac_dir.join("Hestia");
        let mac_bin = mac_dir.join("hestia-mcp");
        std::fs::write(&mac_bin, b"").expect("bin mac");
        assert_eq!(
            resolver_binario_em(&mac_exe, None, false).expect("mac resolve"),
            mac_bin
        );

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn appimage_usa_copia_que_sobrevive_a_montagem() {
        let base = pasta_temporaria("appimage");
        let montagem = base.join(".mount_Hestia123").join("usr").join("bin");
        std::fs::create_dir_all(&montagem).expect("montagem");
        let ponte = montagem.join("hestia-mcp");
        std::fs::write(&ponte, b"versao 1").expect("ponte");
        let appdir = base.join(".mount_Hestia123");
        assert!(dentro_de_appimage(
            &montagem.join("hestia-desktop"),
            Some(appdir.as_os_str())
        ));
        assert!(!dentro_de_appimage(
            Path::new("/usr/bin/hestia-desktop"),
            Some(appdir.as_os_str())
        ));
        assert!(!dentro_de_appimage(&ponte, None));

        let dados = base.join("dados");
        let copia = copia_estavel(&ponte, &dados).expect("copia");
        assert!(copia.starts_with(&dados));
        assert_eq!(std::fs::read(&copia).expect("ler"), b"versao 1");

        std::fs::write(&ponte, b"versao 2").expect("app novo");
        assert_eq!(copia_estavel(&ponte, &dados).expect("renova"), copia);
        assert_eq!(std::fs::read(&copia).expect("ler"), b"versao 2");

        std::fs::remove_dir_all(&appdir).expect("desmonta");
        assert!(copia.is_file(), "a cópia continua valendo com o app fechado");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn ausente_e_override_tem_mensagem_clara() {
        let base = pasta_temporaria("override");
        let exe = base.join("Hestia");
        assert!(resolver_binario_em(&exe, None, false)
            .expect_err("ausente")
            .contains("hestia-mcp"));

        let custom = base.join("custom-mcp");
        std::fs::write(&custom, b"").expect("custom");
        assert_eq!(
            resolver_binario_em(&exe, Some(custom.as_os_str()), false).expect("override"),
            custom
        );
        assert!(resolver_binario_em(
            &exe,
            Some(OsStr::new("/nao-existe-hestia-mcp")),
            false
        )
        .is_err());
        let _ = std::fs::remove_dir_all(&base);
    }
}
