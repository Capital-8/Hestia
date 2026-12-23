//! Caminho do executável da ponte MCP empacotado como `externalBin` (`binaries/hestia-mcp`).
//!
//! O app instalado gera a configuração do assistente com o caminho absoluto real desse executável, que fica ao
//! lado do executável do app (`usr/bin/` no Linux, pasta do `.exe` no Windows, `Contents/MacOS/` no macOS).
//! `HESTIA_MCP_BIN` serve só para testes/diagnóstico, como o override do renderizador.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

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

/// Devolve o caminho absoluto do executável único da ponte MCP (ao lado do executável do app).
#[tauri::command]
pub fn assistente_caminho_mcp() -> Result<String, String> {
    let executavel = std::env::current_exe()
        .map_err(|e| format!("não foi possível localizar o executável do app: {e}"))?;
    let caminho = resolver_binario_em(
        &executavel,
        std::env::var_os("HESTIA_MCP_BIN").as_deref(),
        cfg!(windows),
    )?;
    Ok(caminho.to_string_lossy().into_owned())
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
