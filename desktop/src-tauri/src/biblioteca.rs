//! Biblioteca de projetos em pasta (um projeto por pasta).
//!
//! A interface web escolhe a pasta uma vez e depois só pede listar/ler/gravar; quem fala com o disco é este módulo.
//! Nada de plugin `fs` com escopo amplo: cada comando recebe a pasta RAIZ que o usuário escolheu e só mexe dentro dela
//! (o nome da pasta do projeto é validado como um único segmento, sem `..` nem separadores).

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const ARQUIVO_PROJETO: &str = "projeto.hestia.json";
const ARQUIVO_BACKUP: &str = "projeto.hestia.json.bak";
const ARQUIVO_INDICE: &str = "biblioteca.json";
const ARQUIVO_RAIZ: &str = "biblioteca-raiz.txt";
const PASTA_LIXEIRA: &str = ".lixeira";

/// Projeto encontrado ao varrer a pasta raiz. `modificadoEm` em milissegundos (a web converte para ISO).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjetoNaLista {
    pasta: String,
    modificado_em: u64,
}

/// Resultado de gravar um documento.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjetoGravado {
    pasta: String,
    nome: String,
    modificado_em: u64,
    bytes: u64,
    pasta_nova: bool,
}

fn ms(instante: SystemTime) -> u64 {
    instante
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn exigir_pasta(caminho: &Path) -> Result<(), String> {
    if caminho.is_dir() {
        Ok(())
    } else {
        Err(format!(
            "a pasta de projetos não existe: {}",
            caminho.display()
        ))
    }
}

/// Nome da pasta do projeto como um segmento simples (a raiz já é confiável; isto impede sair dela).
fn pasta_segura(pasta: &str) -> Result<&str, String> {
    let ok = !pasta.is_empty()
        && pasta != "."
        && pasta != ".."
        && pasta != PASTA_LIXEIRA
        && !pasta.contains('/')
        && !pasta.contains('\\')
        && !pasta.contains(':')
        && !pasta.contains('\0');
    if ok {
        Ok(pasta)
    } else {
        Err(format!("nome de pasta inválido: {pasta}"))
    }
}

fn arquivo_da_raiz(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("sem a pasta de configuração do app: {e}"))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("não foi possível criar {}: {e}", dir.display()))?;
    Ok(dir.join(ARQUIVO_RAIZ))
}

fn raiz_guardada(app: &AppHandle) -> Option<PathBuf> {
    let arquivo = arquivo_da_raiz(app).ok()?;
    let texto = fs::read_to_string(arquivo).ok()?;
    let caminho = PathBuf::from(texto.trim());
    // Pasta apagada/movida desde a última vez: a tela inicial pede de novo em vez de abrir um erro.
    caminho.is_dir().then_some(caminho)
}

/// Escolhe a pasta raiz dos projetos (seletor do sistema) e lembra a escolha.
#[tauri::command]
pub async fn biblioteca_escolher_raiz(app: AppHandle) -> Result<Option<String>, String> {
    let app_dialogo = app.clone();
    let escolhida = tauri::async_runtime::spawn_blocking(move || {
        app_dialogo.dialog().file().blocking_pick_folder()
    })
    .await
    .map_err(|e| format!("seletor de pastas falhou: {e}"))?;
    let Some(arquivo) = escolhida else {
        return Ok(None);
    };
    let caminho = arquivo
        .into_path()
        .map_err(|e| format!("caminho inválido: {e}"))?;
    if !caminho.is_dir() {
        return Err("a escolha não é uma pasta".into());
    }
    gravar_raiz(&app, &caminho)?;
    Ok(Some(caminho.to_string_lossy().to_string()))
}

/// Escolhe OUTRA pasta para guardar um projeto ("Salvar como…"). Não vira a raiz da biblioteca e não é lembrada.
#[tauri::command]
pub async fn biblioteca_escolher_destino(app: AppHandle) -> Result<Option<String>, String> {
    let app_dialogo = app.clone();
    let escolhida = tauri::async_runtime::spawn_blocking(move || {
        app_dialogo.dialog().file().blocking_pick_folder()
    })
    .await
    .map_err(|e| format!("seletor de pastas falhou: {e}"))?;
    let Some(arquivo) = escolhida else {
        return Ok(None);
    };
    let caminho = arquivo
        .into_path()
        .map_err(|e| format!("caminho inválido: {e}"))?;
    if !caminho.is_dir() {
        return Err("a escolha não é uma pasta".into());
    }
    Ok(Some(caminho.to_string_lossy().to_string()))
}

fn gravar_raiz(app: &AppHandle, caminho: &Path) -> Result<(), String> {
    let arquivo = arquivo_da_raiz(app)?;
    fs::write(&arquivo, caminho.to_string_lossy().as_bytes())
        .map_err(|e| format!("não foi possível lembrar a pasta: {e}"))
}

/// Pasta raiz lembrada, se ela ainda existir.
#[tauri::command]
pub fn biblioteca_raiz_lembrada(app: AppHandle) -> Option<String> {
    raiz_guardada(&app).map(|p| p.to_string_lossy().to_string())
}

/// Esquece a pasta escolhida (os arquivos continuam no disco).
#[tauri::command]
pub fn biblioteca_esquecer(app: AppHandle) -> Result<(), String> {
    let arquivo = arquivo_da_raiz(&app)?;
    match fs::remove_file(&arquivo) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("não foi possível esquecer a pasta: {e}")),
    }
}

/// Conteúdo de `biblioteca.json` (índice/cache da tela inicial), ou `None` quando ainda não existe.
#[tauri::command]
pub fn biblioteca_ler_indice(raiz: String) -> Result<Option<String>, String> {
    let dir = PathBuf::from(&raiz);
    exigir_pasta(&dir)?;
    match fs::read_to_string(dir.join(ARQUIVO_INDICE)) {
        Ok(texto) => Ok(Some(texto)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("não foi possível ler o índice: {e}")),
    }
}

/// Pastas de projeto na raiz (as que têm `projeto.hestia.json`), com a data do documento.
#[tauri::command]
pub fn biblioteca_listar(raiz: String) -> Result<Vec<ProjetoNaLista>, String> {
    let dir = PathBuf::from(&raiz);
    exigir_pasta(&dir)?;
    let entradas = fs::read_dir(&dir)
        .map_err(|e| format!("não foi possível listar {}: {e}", dir.display()))?;
    let mut out = Vec::new();
    for entrada in entradas.flatten() {
        let caminho = entrada.path();
        if !caminho.is_dir() {
            continue;
        }
        let pasta = entrada.file_name().to_string_lossy().to_string();
        if pasta == PASTA_LIXEIRA {
            continue;
        }
        let documento = caminho.join(ARQUIVO_PROJETO);
        let Ok(meta) = fs::metadata(&documento) else {
            continue;
        };
        out.push(ProjetoNaLista {
            pasta,
            modificado_em: meta.modified().map(ms).unwrap_or(0),
        });
    }
    Ok(out)
}

/// Documento de um projeto.
#[tauri::command]
pub fn biblioteca_ler(raiz: String, pasta: String) -> Result<Option<String>, String> {
    let dir = PathBuf::from(&raiz).join(pasta_segura(&pasta)?);
    match fs::read_to_string(dir.join(ARQUIVO_PROJETO)) {
        Ok(texto) => Ok(Some(texto)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("não foi possível ler o projeto: {e}")),
    }
}

/// Grava o documento: a versão anterior vira `.bak` e a nova entra por arquivo temporário + renomeação.
#[tauri::command]
pub fn biblioteca_gravar(
    raiz: String,
    pasta: String,
    nome: String,
    conteudo: String,
) -> Result<ProjetoGravado, String> {
    let base = PathBuf::from(&raiz);
    exigir_pasta(&base)?;
    let pasta = pasta_segura(&pasta)?.to_string();
    let destino = base.join(&pasta);
    let pasta_nova = !destino.is_dir();
    fs::create_dir_all(&destino)
        .map_err(|e| format!("não foi possível criar a pasta do projeto: {e}"))?;

    let arquivo = destino.join(ARQUIVO_PROJETO);
    // Backup: a gravação anterior vira `.bak` antes da nova entrar.
    if arquivo.exists() {
        fs::copy(&arquivo, destino.join(ARQUIVO_BACKUP))
            .map_err(|e| format!("não foi possível guardar a versão anterior: {e}"))?;
    }
    let temporario = destino.join(format!("{ARQUIVO_PROJETO}.tmp"));
    if temporario.is_dir() {
        let _ = fs::remove_dir_all(&temporario);
    }
    fs::write(&temporario, conteudo.as_bytes())
        .map_err(|e| format!("não foi possível gravar: {e}"))?;
    // O `rename` do Windows não sobrescreve: apaga o destino antes (o `.bak` acima cobre o intervalo).
    if arquivo.exists() {
        fs::remove_file(&arquivo).map_err(|e| format!("não foi possível trocar o arquivo: {e}"))?;
    }
    if let Err(e) = fs::rename(&temporario, &arquivo) {
        // Nada pode se perder: se a troca falhar, volta a versão anterior do `.bak` (quando existir).
        let backup = destino.join(ARQUIVO_BACKUP);
        if backup.exists() && !arquivo.exists() {
            let _ = fs::copy(&backup, &arquivo);
        }
        let _ = fs::remove_file(&temporario);
        return Err(format!("não foi possível concluir a gravação: {e}"));
    }

    let meta =
        fs::metadata(&arquivo).map_err(|e| format!("projeto gravado, mas sem leitura: {e}"))?;
    Ok(ProjetoGravado {
        pasta,
        nome,
        modificado_em: meta
            .modified()
            .map(ms)
            .unwrap_or_else(|_| ms(SystemTime::now())),
        bytes: meta.len(),
        pasta_nova,
    })
}

/// Renomeia a pasta de um projeto dentro da raiz. Nunca sobrescreve: se `para` já existe, ou se o sistema recusa (pasta
/// aberta em outro programa no Windows), devolve erro e a pasta `de` continua como estava.
#[tauri::command]
pub fn biblioteca_renomear(raiz: String, de: String, para: String) -> Result<(), String> {
    let base = PathBuf::from(&raiz);
    exigir_pasta(&base)?;
    let origem = base.join(pasta_segura(&de)?);
    let destino = base.join(pasta_segura(&para)?);
    if !origem.is_dir() {
        return Err(format!("a pasta do projeto não existe: {de}"));
    }
    // `exists` no Windows ignora maiúsculas: "casa" -> "Casa" seria visto como destino existente (a web nem pede isso).
    if destino.exists() {
        return Err(format!("já existe uma pasta chamada {para}"));
    }
    fs::rename(&origem, &destino).map_err(|e| {
        format!("não foi possível renomear a pasta (ela pode estar aberta em outro programa): {e}")
    })
}

/// Grava o índice da tela inicial.
#[tauri::command]
pub fn biblioteca_gravar_indice(raiz: String, texto: String) -> Result<(), String> {
    let dir = PathBuf::from(&raiz);
    exigir_pasta(&dir)?;
    fs::write(dir.join(ARQUIVO_INDICE), texto.as_bytes())
        .map_err(|e| format!("não foi possível gravar o índice: {e}"))
}

/// Sufixo numérico livre dentro de uma pasta, comparando sem diferenciar maiúsculas.
fn nome_unico_em(dir: &Path, base: &str) -> String {
    let ocupado = |nome: &str| -> bool {
        let alvo = dir.join(nome);
        if alvo.exists() {
            return true;
        }
        // Em sistemas sensíveis a maiúsculas, confere também variações de caixa.
        fs::read_dir(dir)
            .map(|it| {
                it.flatten().any(|e| {
                    e.file_name()
                        .to_string_lossy()
                        .eq_ignore_ascii_case(nome)
                })
            })
            .unwrap_or(false)
    };
    if !ocupado(base) {
        return base.to_string();
    }
    for i in 2..10_000u32 {
        let c = format!("{base}_{i}");
        if !ocupado(&c) {
            return c;
        }
    }
    format!("{base}_{}", ms(SystemTime::now()))
}

fn procurar_lixeira(base: &Path) -> PathBuf {
    base.join(PASTA_LIXEIRA)
}

/// Move a pasta de um projeto para `.lixeira` dentro da raiz. Nunca apaga: só renomeia dentro da mesma raiz, depois
/// de conferir que é um segmento simples e que a pasta contém o documento do projeto.
#[tauri::command]
pub fn biblioteca_mover_lixeira(
    raiz: String,
    pasta: String,
    nome_lixeira: Option<String>,
) -> Result<String, String> {
    let base = PathBuf::from(&raiz);
    exigir_pasta(&base)?;
    let pasta = pasta_segura(&pasta)?;
    if pasta == PASTA_LIXEIRA {
        return Err("a pasta da lixeira não pode ir para a lixeira".into());
    }
    let origem = base.join(pasta);
    if !origem.is_dir() {
        return Err(format!("a pasta do projeto não existe: {pasta}"));
    }
    if !origem.join(ARQUIVO_PROJETO).is_file() {
        return Err(format!("a pasta não contém um projeto: {pasta}"));
    }
    let lixeira = procurar_lixeira(&base);
    fs::create_dir_all(&lixeira)
        .map_err(|e| format!("não foi possível preparar a lixeira: {e}"))?;
    let base_nome = match nome_lixeira {
        Some(n) => pasta_segura(&n)?.to_string(),
        None => pasta.to_string(),
    };
    if base_nome == PASTA_LIXEIRA {
        return Err("nome de lixeira inválido".into());
    }
    let nome = nome_unico_em(&lixeira, &base_nome);
    let destino = lixeira.join(&nome);
    fs::rename(&origem, &destino)
        .map_err(|e| format!("não foi possível mover para a lixeira: {e}"))?;
    Ok(nome)
}

/// Lista os itens da `.lixeira` que são pastas de projeto (contêm o documento).
#[tauri::command]
pub fn biblioteca_listar_lixeira(raiz: String) -> Result<Vec<String>, String> {
    let base = PathBuf::from(&raiz);
    exigir_pasta(&base)?;
    let lixeira = procurar_lixeira(&base);
    if !lixeira.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entrada in fs::read_dir(&lixeira)
        .map_err(|e| format!("não foi possível listar a lixeira: {e}"))?
        .flatten()
    {
        let caminho = entrada.path();
        if caminho.is_dir() && caminho.join(ARQUIVO_PROJETO).is_file() {
            out.push(entrada.file_name().to_string_lossy().to_string());
        }
    }
    out.sort();
    Ok(out)
}

/// Restaura uma pasta da `.lixeira` para a raiz, com nome único (nunca sobrescreve outro projeto).
#[tauri::command]
pub fn biblioteca_restaurar_lixeira(
    raiz: String,
    nome_lixeira: String,
    pasta: Option<String>,
) -> Result<String, String> {
    let base = PathBuf::from(&raiz);
    exigir_pasta(&base)?;
    let nome_lixeira = pasta_segura(&nome_lixeira)?;
    if nome_lixeira == PASTA_LIXEIRA {
        return Err("nome de lixeira inválido".into());
    }
    let origem = procurar_lixeira(&base).join(nome_lixeira);
    if !origem.is_dir() || !origem.join(ARQUIVO_PROJETO).is_file() {
        return Err(format!("item não existe na lixeira: {nome_lixeira}"));
    }
    let base_destino = match pasta {
        Some(p) => pasta_segura(&p)?.to_string(),
        None => nome_lixeira
            .rsplit_once("__")
            .map(|(a, _)| a.to_string())
            .unwrap_or_else(|| nome_lixeira.to_string()),
    };
    let base_destino = pasta_segura(&base_destino)?.to_string();
    if base_destino == PASTA_LIXEIRA {
        return Err("nome de pasta inválido".into());
    }
    let destino_nome = nome_unico_em(&base, &base_destino);
    let destino = base.join(&destino_nome);
    fs::rename(&origem, &destino)
        .map_err(|e| format!("não foi possível restaurar o projeto: {e}"))?;
    Ok(destino_nome)
}

/// Abre a pasta do projeto no gerenciador de arquivos do sistema (desktop).
#[tauri::command]
pub fn biblioteca_mostrar_na_pasta(raiz: String, pasta: String) -> Result<(), String> {
    let base = PathBuf::from(&raiz);
    exigir_pasta(&base)?;
    let alvo = base.join(pasta_segura(&pasta)?);
    if !alvo.is_dir() {
        return Err(format!("a pasta do projeto não existe: {pasta}"));
    }
    #[cfg(target_os = "windows")]
    let resultado = std::process::Command::new("explorer").arg(&alvo).spawn();
    #[cfg(target_os = "macos")]
    let resultado = std::process::Command::new("open").arg(&alvo).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let resultado = std::process::Command::new("xdg-open").arg(&alvo).spawn();
    resultado
        .map(|_| ())
        .map_err(|e| format!("não foi possível abrir a pasta: {e}"))
}

/// Um arquivo (externo à biblioteca) ainda existe? Usado para marcar recentes sumidos.
#[tauri::command]
pub fn biblioteca_arquivo_existe(caminho: String) -> bool {
    Path::new(&caminho).is_file()
}

#[cfg(test)]
mod testes {
    use super::*;

    fn temp(nome: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("hestia-bib-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn renomeia_mantendo_o_conteudo_e_o_bak() {
        let raiz = temp("renomear");
        let r = raiz.to_string_lossy().to_string();
        biblioteca_gravar(
            r.clone(),
            "Projeto sem título".into(),
            "teste".into(),
            "v1".into(),
        )
        .unwrap();
        biblioteca_gravar(
            r.clone(),
            "Projeto sem título".into(),
            "teste".into(),
            "v2".into(),
        )
        .unwrap();
        biblioteca_renomear(r.clone(), "Projeto sem título".into(), "teste".into()).unwrap();
        assert!(!raiz.join("Projeto sem título").exists());
        assert_eq!(
            fs::read_to_string(raiz.join("teste").join(ARQUIVO_PROJETO)).unwrap(),
            "v2"
        );
        assert_eq!(
            fs::read_to_string(raiz.join("teste").join(ARQUIVO_BACKUP)).unwrap(),
            "v1"
        );
        let _ = fs::remove_dir_all(&raiz);
    }

    #[test]
    fn nao_sobrescreve_destino_existente_nem_aceita_nome_invalido() {
        let raiz = temp("colisao");
        let r = raiz.to_string_lossy().to_string();
        biblioteca_gravar(r.clone(), "a".into(), "a".into(), "A".into()).unwrap();
        biblioteca_gravar(r.clone(), "b".into(), "b".into(), "B".into()).unwrap();
        assert!(biblioteca_renomear(r.clone(), "a".into(), "b".into()).is_err());
        assert!(biblioteca_renomear(r.clone(), "a".into(), "..".into()).is_err());
        assert!(biblioteca_renomear(r.clone(), "a".into(), "x/y".into()).is_err());
        assert!(biblioteca_renomear(r.clone(), "nao-existe".into(), "z".into()).is_err());
        assert_eq!(
            fs::read_to_string(raiz.join("a").join(ARQUIVO_PROJETO)).unwrap(),
            "A"
        );
        assert_eq!(
            fs::read_to_string(raiz.join("b").join(ARQUIVO_PROJETO)).unwrap(),
            "B"
        );
        let _ = fs::remove_dir_all(&raiz);
    }
    #[test]
    fn lixeira_move_sem_apagar_e_restaura_com_conteudo() {
        let raiz = temp("lixeira");
        let r = raiz.to_string_lossy().to_string();
        biblioteca_gravar(r.clone(), "Casa".into(), "Casa".into(), "v1".into()).unwrap();
        let nome = biblioteca_mover_lixeira(r.clone(), "Casa".into(), None).unwrap();
        assert!(!raiz.join("Casa").exists());
        let guardado = raiz.join(PASTA_LIXEIRA).join(&nome);
        assert_eq!(fs::read_to_string(guardado.join(ARQUIVO_PROJETO)).unwrap(), "v1");
        assert_eq!(biblioteca_listar_lixeira(r.clone()).unwrap(), vec![nome.clone()]);
        let restaurada = biblioteca_restaurar_lixeira(r.clone(), nome, None).unwrap();
        assert_eq!(restaurada, "Casa");
        assert_eq!(fs::read_to_string(raiz.join("Casa").join(ARQUIVO_PROJETO)).unwrap(), "v1");
        assert!(!raiz.join(PASTA_LIXEIRA).join("Casa__0").exists());
        let _ = fs::remove_dir_all(&raiz);
    }

    #[test]
    fn lixeira_usa_nome_unico_e_restaura_sem_sobrescrever() {
        let raiz = temp("lixeira-unica");
        let r = raiz.to_string_lossy().to_string();
        biblioteca_gravar(r.clone(), "a".into(), "a".into(), "A".into()).unwrap();
        biblioteca_gravar(r.clone(), "b".into(), "b".into(), "B".into()).unwrap();
        let primeiro = biblioteca_mover_lixeira(r.clone(), "a".into(), Some("Item__1".into())).unwrap();
        let segundo = biblioteca_mover_lixeira(r.clone(), "b".into(), Some("Item__1".into())).unwrap();
        assert_ne!(primeiro, segundo);
        biblioteca_gravar(r.clone(), "a".into(), "a".into(), "NOVO".into()).unwrap();
        let restaurado = biblioteca_restaurar_lixeira(r.clone(), primeiro, None).unwrap();
        assert_ne!(restaurado, "a");
        assert_eq!(fs::read_to_string(raiz.join("a").join(ARQUIVO_PROJETO)).unwrap(), "NOVO");
        assert_eq!(fs::read_to_string(raiz.join(&restaurado).join(ARQUIVO_PROJETO)).unwrap(), "A");
        let _ = fs::remove_dir_all(&raiz);
    }

    #[test]
    fn lixeira_recusa_caminho_malicioso_e_pasta_sem_projeto() {
        let raiz = temp("lixeira-mal");
        let r = raiz.to_string_lossy().to_string();
        fs::create_dir_all(raiz.join("solto")).unwrap();
        assert!(biblioteca_mover_lixeira(r.clone(), "solto".into(), None).is_err());
        assert!(raiz.join("solto").is_dir());
        biblioteca_gravar(r.clone(), "ok".into(), "ok".into(), "X".into()).unwrap();
        assert!(biblioteca_mover_lixeira(r.clone(), "../fora".into(), None).is_err());
        assert!(biblioteca_mover_lixeira(r.clone(), "ok".into(), Some("../mal".into())).is_err());
        assert!(biblioteca_mover_lixeira(r.clone(), PASTA_LIXEIRA.into(), None).is_err());
        assert!(biblioteca_restaurar_lixeira(r.clone(), "../fora".into(), None).is_err());
        assert!(raiz.join("ok").is_dir());
        assert!(biblioteca_arquivo_existe(raiz.join("ok").join(ARQUIVO_PROJETO).to_string_lossy().to_string()));
        assert!(!biblioteca_arquivo_existe(raiz.join("nao-existe.txt").to_string_lossy().to_string()));
        let _ = fs::remove_dir_all(&raiz);
    }

    #[test]
    fn falha_no_meio_da_gravacao_preserva_o_documento_anterior() {
        let raiz = temp("falha");
        let r = raiz.to_string_lossy().to_string();
        biblioteca_gravar(r.clone(), "Casa".into(), "Casa".into(), "v1".into()).unwrap();
        // Um diretório ocupando o caminho do backup força a falha no meio da gravação, antes de trocar o documento.
        fs::create_dir_all(raiz.join("Casa").join(ARQUIVO_BACKUP)).unwrap();
        assert!(biblioteca_gravar(r.clone(), "Casa".into(), "Casa".into(), "v2".into()).is_err());
        assert_eq!(fs::read_to_string(raiz.join("Casa").join(ARQUIVO_PROJETO)).unwrap(), "v1");
        let _ = fs::remove_dir_all(&raiz);
    }
}
