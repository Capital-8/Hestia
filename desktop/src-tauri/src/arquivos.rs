//! Arquivos escolhidos pelo usuário (`ctx.fs` / `io.file`): gravação mediada em blocos.
//!
//! O seletor de salvamento é nativo (`tauri-plugin-dialog`). O destino escolhido é aberto como um arquivo
//! temporário `.part` ao lado dele; cada bloco é acrescentado com limites (8 MiB por bloco, 512 MiB no total) e
//! `fs_salvar_fim` publica o arquivo com renomeação atômica (no Windows, apaga o destino antes) e devolve o nome
//! final. As sessões ficam em memória sob um `Mutex` e são indexadas por um id aleatório opaco para o webview.
//!
//! Nada aqui lê arquivos arbitrários: só grava no caminho que o usuário escolheu no diálogo do sistema.

use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::hash::{BuildHasher, Hasher};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

/// Mesmos tetos do lado TypeScript (`packages/plugin-api/src/fsPort.ts`).
const MAX_BLOCO_BYTES: usize = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 512 * 1024 * 1024;
/// Teto de sessões de gravação simultâneas e tempo de vida de cada uma (abandono sem abortar).
const MAX_SESSOES_ABERTAS: usize = 16;
/// O destino é escolhido ANTES do cálculo, e uma tarefa de suplemento pode durar até 60 min (`MAX_JOB_TIMEOUT_MS`).
const VIDA_MAX_SESSAO: Duration = Duration::from_secs(65 * 60);
/// Quantos destinos já gravados o app lembra para mostrar o caminho e abrir a pasta.
const MAX_SALVOS: usize = 32;

struct Sessao {
    arquivo: File,
    parcial: PathBuf,
    destino: PathBuf,
    nome: String,
    total: u64,
    aberta_em: Instant,
}

const EXTENSOES_BLOQUEADAS: &[&str] = &[
    "exe", "dll", "so", "dylib", "bat", "cmd", "com", "scr", "msi", "msp", "app", "sh", "bash", "zsh", "csh", "ps1", "psm1",
    "vbs", "vbe", "wsf", "wsh", "jse", "jar", "desktop", "lnk", "reg", "pif", "cpl", "hta", "appimage", "command", "run",
];

static CONTADOR: AtomicU64 = AtomicU64::new(0);
/// Últimos arquivos gravados, por id de sessão: o webview só pede "abrir a pasta" de algo que o usuário salvou aqui.
static SALVOS: Mutex<Vec<(String, PathBuf)>> = Mutex::new(Vec::new());
static SESSOES: OnceLock<Mutex<HashMap<String, Sessao>>> = OnceLock::new();

fn sessoes() -> &'static Mutex<HashMap<String, Sessao>> {
    SESSOES.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Id opaco de 128 bits. Usa `/dev/urandom` quando existe (Unix) e cai para hashing com chaves aleatórias do
/// `RandomState` + relógio/contador nos demais sistemas. O front ainda confere o DONO de cada id antes de chamar.
fn novo_id() -> String {
    let mut bytes = [0u8; 16];
    let mut preenchido = false;
    #[cfg(unix)]
    {
        use std::io::Read;
        if let Ok(mut f) = File::open("/dev/urandom") {
            preenchido = f.read_exact(&mut bytes).is_ok();
        }
    }
    if !preenchido {
        let n = CONTADOR.fetch_add(1, Ordering::Relaxed);
        let t = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos() as u64;
        let pid = u64::from(std::process::id());
        let mut h1 = std::collections::hash_map::RandomState::new().build_hasher();
        h1.write_u64(t);
        h1.write_u64(pid);
        h1.write_u64(n);
        let a = h1.finish().to_le_bytes();
        let mut h2 = std::collections::hash_map::RandomState::new().build_hasher();
        h2.write_u64(n ^ 0x9e37_79b9_7f4a_7c15);
        h2.write_u64(t.rotate_left(17) ^ pid);
        let b = h2.finish().to_le_bytes();
        bytes[..8].copy_from_slice(&a);
        bytes[8..].copy_from_slice(&b);
    }
    let mut out = String::with_capacity(32);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(out, "{b:02x}");
    }
    out
}

/// Nome de arquivo como um único segmento seguro (a web também normaliza; aqui é a última barreira).
fn validar_nome(nome: &str) -> Result<String, String> {
    let limpo = nome.trim();
    let reservado = limpo.is_empty()
        || limpo == "."
        || limpo == ".."
        || limpo.chars().count() > 200
        || limpo.chars().any(|c| c == '/' || c == '\\' || c == '\0' || c == ':')
        || limpo.chars().any(|c| c.is_control())
        || limpo.chars().any(|c| matches!(c, '*' | '?' | '"' | '<' | '>' | '|'));
    if reservado || limpo.ends_with('.') || limpo.ends_with(' ') {
        return Err("nome de arquivo inválido".into());
    }
    // Executáveis, scripts e atalhos: o nome vem do suplemento (dado não confiável). Mesma lista do TypeScript
    // (`packages/plugin-api/src/outputExt.ts`).
    if let Some((_, ext)) = limpo.rsplit_once('.') {
        if EXTENSOES_BLOQUEADAS.contains(&ext.trim().to_lowercase().as_str()) {
            return Err("tipo de arquivo não permitido para suplementos".into());
        }
    }
    Ok(limpo.to_string())
}

fn descartar(sessao: Sessao) {
    let Sessao { arquivo, parcial, .. } = sessao;
    drop(arquivo);
    let _ = fs::remove_file(&parcial);
}

/// Remove e descarta sessões que passaram do tempo de vida (cada uma apaga o seu `.part`).
fn podar_expiradas(mapa: &mut HashMap<String, Sessao>, agora: Instant, vida: Duration) {
    let expiradas: Vec<String> = mapa
        .iter()
        .filter(|(_, s)| agora.saturating_duration_since(s.aberta_em) > vida)
        .map(|(id, _)| id.clone())
        .collect();
    for id in expiradas {
        if let Some(sessao) = mapa.remove(&id) {
            descartar(sessao);
        }
    }
}

/// Registra uma sessão nova respeitando o teto de quantidade (descarta o `.part` se recusar).
fn registrar_sessao(
    mapa: &mut HashMap<String, Sessao>,
    id: String,
    sessao: Sessao,
    agora: Instant,
) -> Result<(), String> {
    podar_expiradas(mapa, agora, VIDA_MAX_SESSAO);
    if mapa.len() >= MAX_SESSOES_ABERTAS {
        descartar(sessao);
        return Err(format!(
            "limite de {MAX_SESSOES_ABERTAS} sessões de gravação abertas atingido"
        ));
    }
    mapa.insert(id, sessao);
    Ok(())
}

fn nome_suplemento(valor: Option<&str>) -> Option<String> {
    let limpo: String = valor?
        .chars()
        .filter(|c| !c.is_control())
        .take(80)
        .collect::<String>()
        .trim()
        .to_string();
    (!limpo.is_empty()).then_some(limpo)
}

fn titulo_dialogo(suplemento: Option<&str>) -> String {
    match nome_suplemento(suplemento) {
        Some(nome) => format!("Salvar arquivo — {nome}"),
        None => "Salvar arquivo".to_string(),
    }
}

fn abrir_sessao(destino: PathBuf, nome: String) -> Result<(String, Sessao), String> {
    let id = novo_id();
    let base = destino
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "destino sem nome de arquivo válido".to_string())?;
    let parcial = destino.with_file_name(format!(".{base}.{id}.part"));
    let arquivo = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&parcial)
        .map_err(|e| format!("não foi possível abrir o arquivo temporário: {e}"))?;
    Ok((
        id,
        Sessao {
            arquivo,
            parcial,
            destino,
            nome,
            total: 0,
            aberta_em: Instant::now(),
        },
    ))
}

fn erro_sessao_desconhecida() -> String {
    "sessão de gravação desconhecida ou expirada".into()
}

/// Abre o diálogo "Salvar", cria o `.part` ao lado do destino escolhido e devolve o id da sessão (ou `None` se o
/// usuário cancelou).
#[tauri::command]
pub async fn fs_salvar_iniciar(
    app: AppHandle,
    nome: String,
    mime: Option<String>,
    suplemento: Option<String>,
) -> Result<Option<String>, String> {
    let nome = validar_nome(&nome)?;
    let _ = mime; // o seletor nativo filtra pela extensão do nome sugerido; o MIME fica reservado ao fallback web
    let titulo = titulo_dialogo(suplemento.as_deref());
    let escolhido = tauri::async_runtime::spawn_blocking(move || {
        let mut dialogo = app.dialog().file().set_file_name(&nome).set_title(titulo.as_str());
        if let Ok(dir) = app.path().document_dir().or_else(|_| app.path().home_dir()) {
            dialogo = dialogo.set_directory(dir);
        }
        if let Some(janela) = app.get_webview_window("main") {
            dialogo = dialogo.set_parent(&janela);
        }
        dialogo.blocking_save_file()
    })
    .await
    .map_err(|e| format!("falha ao abrir o diálogo de salvar: {e}"))?;
    let Some(arquivo) = escolhido else {
        return Ok(None);
    };
    let destino = arquivo
        .into_path()
        .map_err(|e| format!("caminho inválido: {e}"))?;
    let nome_final = destino
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "destino sem nome de arquivo válido".to_string())?
        .to_string();
    let (id, sessao) = abrir_sessao(destino, nome_final)?;
    let mut mapa = sessoes()
        .lock()
        .map_err(|_| "estado de gravação indisponível".to_string())?;
    registrar_sessao(&mut mapa, id.clone(), sessao, Instant::now())?;
    Ok(Some(id))
}

/// Acrescenta um bloco ao `.part`. Limites por bloco e no total; erro descarta a sessão/arquivo temporário.
#[tauri::command]
pub fn fs_salvar_bloco(id: String, bytes: Vec<u8>) -> Result<(), String> {
    let mut mapa = sessoes()
        .lock()
        .map_err(|_| "estado de gravação indisponível".to_string())?;
    podar_expiradas(&mut mapa, Instant::now(), VIDA_MAX_SESSAO);
    let Some(mut sessao) = mapa.remove(&id) else {
        return Err(erro_sessao_desconhecida());
    };
    if bytes.len() > MAX_BLOCO_BYTES {
        descartar(sessao);
        return Err(format!(
            "bloco de {} bytes acima do limite de {MAX_BLOCO_BYTES} bytes",
            bytes.len()
        ));
    }
    if sessao.total.saturating_add(bytes.len() as u64) > MAX_TOTAL_BYTES {
        descartar(sessao);
        return Err(format!(
            "arquivo acima do limite de {} MiB",
            MAX_TOTAL_BYTES / (1024 * 1024)
        ));
    }
    if let Err(e) = sessao.arquivo.write_all(&bytes) {
        descartar(sessao);
        return Err(format!("falha ao gravar bloco: {e}"));
    }
    sessao.total += bytes.len() as u64;
    mapa.insert(id, sessao);
    Ok(())
}

/// Fecha o `.part`, publica no destino com renomeação atômica e devolve o nome final.
#[tauri::command]
pub fn fs_salvar_fim(id: String) -> Result<String, String> {
    let mut mapa = sessoes()
        .lock()
        .map_err(|_| "estado de gravação indisponível".to_string())?;
    podar_expiradas(&mut mapa, Instant::now(), VIDA_MAX_SESSAO);
    let Some(sessao) = mapa.remove(&id) else {
        return Err(erro_sessao_desconhecida());
    };
    let Sessao {
        arquivo,
        parcial,
        destino,
        nome,
        ..
    } = sessao;
    let _ = arquivo.sync_all();
    drop(arquivo);
    #[cfg(windows)]
    {
        let _ = fs::remove_file(&destino); // o rename do Windows não sobrescreve
    }
    if let Err(e) = fs::rename(&parcial, &destino) {
        let _ = fs::remove_file(&parcial);
        return Err(format!("não foi possível concluir a gravação: {e}"));
    }
    if let Ok(mut salvos) = SALVOS.lock() {
        if salvos.len() >= MAX_SALVOS {
            salvos.remove(0);
        }
        salvos.push((id, destino));
    }
    Ok(nome)
}

fn salvo(id: &str) -> Result<PathBuf, String> {
    SALVOS
        .lock()
        .map_err(|_| "estado de gravação indisponível".to_string())?
        .iter()
        .find(|(i, _)| i == id)
        .map(|(_, caminho)| caminho.clone())
        .ok_or_else(|| "arquivo gravado desconhecido".to_string())
}

/// Caminho completo de um arquivo gravado nesta execução (mostrado pelo app; não vai para o suplemento).
#[tauri::command]
pub fn fs_caminho_salvo(id: String) -> Result<String, String> {
    Ok(salvo(&id)?.to_string_lossy().into_owned())
}

/// Abre a pasta de um arquivo gravado nesta execução no gerenciador de arquivos do sistema.
#[tauri::command]
pub fn fs_mostrar_na_pasta(id: String) -> Result<(), String> {
    let caminho = salvo(&id)?;
    let pasta = caminho
        .parent()
        .filter(|p| p.is_dir())
        .ok_or_else(|| "a pasta do arquivo não existe mais".to_string())?;
    #[cfg(target_os = "windows")]
    let programa = "explorer";
    #[cfg(target_os = "macos")]
    let programa = "open";
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let programa = "xdg-open";
    std::process::Command::new(programa)
        .arg(pasta)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("não foi possível abrir a pasta: {e}"))
}

/// Cancela a sessão e remove o `.part` (idempotente: id desconhecido não é erro).
#[tauri::command]
pub fn fs_salvar_abortar(id: String) -> Result<(), String> {
    let mut mapa = sessoes()
        .lock()
        .map_err(|_| "estado de gravação indisponível".to_string())?;
    podar_expiradas(&mut mapa, Instant::now(), VIDA_MAX_SESSAO);
    if let Some(sessao) = mapa.remove(&id) {
        descartar(sessao);
    }
    Ok(())
}

/// Limpa sessões órfãs quando o app fecha.
pub fn encerrar_no_exit() {
    if let Ok(mut mapa) = sessoes().lock() {
        for (_, sessao) in mapa.drain() {
            descartar(sessao);
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn temp(nome: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("hestia-fs-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn valida_nome_de_arquivo() {
        assert_eq!(validar_nome("  relatorio.csv  ").unwrap(), "relatorio.csv");
        for ruim in ["", "..", "a/b.txt", "a\\b.txt", "a:b.txt", "x\0y", "a.exe", "run.SH", "x.desktop", "a.bat.", "a.cmd "] {
            assert!(validar_nome(ruim).is_err(), "deveria recusar {ruim:?}");
        }
    }

    #[test]
    fn ids_sao_diferentes() {
        assert_ne!(novo_id(), novo_id());
    }

    #[test]
    fn grava_blocos_e_publica_atomico() {
        let dir = temp("publicar");
        let destino = dir.join("saida.bin");
        let (id, sessao) = abrir_sessao(destino.clone(), "saida.bin".into()).unwrap();
        let parcial = sessao.parcial.clone();
        sessoes().lock().unwrap().insert(id.clone(), sessao);
        fs_salvar_bloco(id.clone(), vec![1, 2, 3]).unwrap();
        fs_salvar_bloco(id.clone(), vec![4, 5]).unwrap();
        assert!(parcial.is_file());
        assert_eq!(fs_salvar_fim(id.clone()).unwrap(), "saida.bin");
        assert!(fs_caminho_salvo(id).unwrap().ends_with("saida.bin"));
        assert!(fs_caminho_salvo("desconhecido".into()).is_err());
        assert!(fs_mostrar_na_pasta("desconhecido".into()).is_err());
        assert_eq!(fs::read(&destino).unwrap(), vec![1, 2, 3, 4, 5]);
        assert!(!parcial.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn abortar_remove_o_parcial() {
        let dir = temp("abortar");
        let destino = dir.join("a.txt");
        let (id, sessao) = abrir_sessao(destino.clone(), "a.txt".into()).unwrap();
        let parcial = sessao.parcial.clone();
        sessoes().lock().unwrap().insert(id.clone(), sessao);
        fs_salvar_bloco(id.clone(), b"parcial".to_vec()).unwrap();
        fs_salvar_abortar(id.clone()).unwrap();
        assert!(!parcial.exists());
        assert!(!destino.exists());
        // idempotente e id desconhecido não explode
        fs_salvar_abortar(id).unwrap();
        assert!(fs_salvar_bloco("desconhecido".into(), vec![1]).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn titulo_do_dialogo_mostra_o_suplemento() {
        assert_eq!(titulo_dialogo(Some("Relatório HTML")), "Salvar arquivo — Relatório HTML");
        assert_eq!(titulo_dialogo(Some("  ")), "Salvar arquivo");
        assert_eq!(titulo_dialogo(None), "Salvar arquivo");
        assert_eq!(titulo_dialogo(Some("a\u{0000}b")), "Salvar arquivo — ab");
    }

    #[test]
    fn sessoes_expiradas_sao_descartadas_e_o_teto_e_respeitado() {
        let dir = temp("sessoes");
        let agora = Instant::now();

        // Tempo de vida: sessão vencida sai do mapa e apaga o .part.
        let destino = dir.join("velha.bin");
        let (idVelho, mut velha) = abrir_sessao(destino, "velha.bin".into()).unwrap();
        let parcialVelho = velha.parcial.clone();
        velha.aberta_em = agora - (VIDA_MAX_SESSAO + Duration::from_secs(1));
        let mut mapa = HashMap::new();
        mapa.insert(idVelho.clone(), velha);
        podar_expiradas(&mut mapa, agora, VIDA_MAX_SESSAO);
        assert!(!mapa.contains_key(&idVelho));
        assert!(!parcialVelho.exists());

        // Teto de quantidade: a sessão excedente é recusada e o .part dela é removido.
        let mut mapa = HashMap::new();
        for i in 0..MAX_SESSOES_ABERTAS {
            let d = dir.join(format!("ok-{i}.bin"));
            let (id, sessao) = abrir_sessao(d, format!("ok-{i}.bin")).unwrap();
            registrar_sessao(&mut mapa, id, sessao, agora).unwrap();
        }
        let dExcedente = dir.join("excedente.bin");
        let (idExcedente, sessaoExcedente) = abrir_sessao(dExcedente, "excedente.bin".into()).unwrap();
        let parcialExcedente = sessaoExcedente.parcial.clone();
        assert!(registrar_sessao(&mut mapa, idExcedente, sessaoExcedente, agora).is_err());
        assert!(!parcialExcedente.exists());
        assert_eq!(mapa.len(), MAX_SESSOES_ABERTAS);
        for (_, sessao) in mapa.drain() {
            descartar(sessao);
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn limite_total_descarta_a_sessao_e_o_parcial() {
        let dir = temp("limite");
        let destino = dir.join("grande.bin");
        let (id, mut sessao) = abrir_sessao(destino.clone(), "grande.bin".into()).unwrap();
        sessao.total = MAX_TOTAL_BYTES - 1;
        let parcial = sessao.parcial.clone();
        sessoes().lock().unwrap().insert(id.clone(), sessao);
        assert!(fs_salvar_bloco(id.clone(), vec![0, 0]).is_err());
        assert!(!parcial.exists());
        assert!(fs_salvar_fim(id).is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
