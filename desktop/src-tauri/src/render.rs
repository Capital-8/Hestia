//! Sidecar de render do desktop (F1.8): ciclo de vida, token e prévia.
//!
//! O processo `hestia-renderer` é empacotado como `externalBin` (`tauri.conf.json`) e **não** sobe no
//! boot: `render_spawn` é chamado pela view de render. O Rust lê o `ready` do stdout (porta/pid), o
//! `stderr` (últimas 200 linhas) e o código de saída; o token fica no arquivo `0600` do sidecar e
//! **nunca** sai deste processo: `render_auth_proof` devolve só o HMAC, nunca o valor do token, e o
//! comando `render_token` não é registrado no `invoke_handler` (nem `argv`, log ou `localStorage`).
//!
//! `render_preview_frame` devolve bytes crus (`tauri::ipc::Response`) de uma fonte registrada por
//! nome. Este módulo não conhece o formato do slot — o `HSPV` e o ring são da F1.9; aqui só há um
//! mapa de `Fn() -> Option<Vec<u8>>` e nenhum base64/JSON no caminho dos pixels.
//!
//! Relógio do encerramento (`ARQUITETURA-RUST §3.2`): `bye` → 2 s → terminate (SIGTERM) → kill após
//! 5 s. O `--parent-pid` cobre o órfão se o próprio app for morto.

use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;
use tauri::ipc::Response;
use tauri::{AppHandle, Manager};

/// Últimas linhas de `stderr` guardadas para o relatório de erro (`ARQUITETURA-RUST §3.6`).
pub const STDERR_MAX_LINHAS: usize = 200;
/// Cada linha guardada é truncada para não estourar a memória com um stack trace gigante.
const STDERR_MAX_CHARS: usize = 2_000;
/// Espera do `ready` depois do spawn (`§3.2`).
const ESPERA_READY: Duration = Duration::from_secs(10);
/// Espera do encerramento limpo antes do terminate (`§3.2`).
const ESPERA_BYE: Duration = Duration::from_secs(2);
/// Espera entre o terminate e o kill (`§3.2`: kill 5 s depois do `bye`).
const ESPERA_KILL: Duration = Duration::from_secs(3);
/// Menor token aceitável (o sidecar emite 64 caracteres hex).
const TOKEN_MIN_CHARS: usize = 32;
/// Contrato de cena anunciado pelo perfil 1.2 (fallback de diagnóstico).
const CONTRATO_PADRAO: &str = "render-scene/1.2";
/// W8: raiz de texturas entregue ao sidecar por ambiente (nunca por `argv`).
const TEXTURE_ROOTS_ENV: &str = "HESTIA_TEXTURE_ROOTS";
/// W8: nome de arquivo de textura aceito (sem separadores, sem `..`).
const TEXTURE_NOME_MAX_CHARS: usize = 120;
/// W8: teto do arquivo gravado pelo app (o mesmo teto do download no front).
const TEXTURE_BYTES_MAX: usize = 32 * 1024 * 1024;

/// Estado do processo supervisionado. `filho = None` significa que não há processo nosso vivo.
#[derive(Default)]
struct EstadoSidecar {
    filho: Option<Child>,
    pid: Option<u32>,
    porta: Option<u16>,
    protocolo: Option<String>,
    contrato: Option<String>,
    previa: Option<String>,
    /// Caminho do token (`0600`) — o **valor** nunca entra aqui.
    token_file: Option<PathBuf>,
    stderr: VecDeque<String>,
    saida: Option<i32>,
}

fn estado() -> &'static Mutex<EstadoSidecar> {
    static ESTADO: OnceLock<Mutex<EstadoSidecar>> = OnceLock::new();
    ESTADO.get_or_init(|| Mutex::new(EstadoSidecar::default()))
}

/// Mutex tolerante a envenenamento: um panic em uma thread não pode travar o ciclo de vida.
fn estado_lock() -> MutexGuard<'static, EstadoSidecar> {
    estado().lock().unwrap_or_else(|envenenado| envenenado.into_inner())
}

fn trava_spawn() -> MutexGuard<'static, ()> {
    static TRAVA: OnceLock<Mutex<()>> = OnceLock::new();
    TRAVA.get_or_init(|| Mutex::new(())).lock().unwrap_or_else(|envenenado| envenenado.into_inner())
}

fn atualizar<F: FnOnce(&mut EstadoSidecar)>(f: F) {
    let mut estado = estado_lock();
    f(&mut estado);
}

/// `ready` do sidecar, na forma que o supervisor TS consome.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProntoSidecar {
    pub pid: u32,
    pub porta: u16,
    pub protocolo: String,
    pub contrato: String,
    pub previa: String,
}

/// Estado observável para a UI (`render_status`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusSidecar {
    pub rodando: bool,
    pub pid: Option<u32>,
    pub porta: Option<u16>,
    pub saida: Option<i32>,
    pub stderr: Vec<String>,
}

/// Fonte de um quadro de prévia: bytes crus, sem conhecer o cabeçalho do slot.
type FontePrevia = Arc<dyn Fn() -> Option<Vec<u8>> + Send + Sync>;

fn fontes_previa() -> &'static Mutex<HashMap<String, FontePrevia>> {
    static FONTES: OnceLock<Mutex<HashMap<String, FontePrevia>>> = OnceLock::new();
    FONTES.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Registra/atualiza a fonte de prévia. A F1.9 chama isto quando o ring `HSPV` estiver mapeado.
#[allow(dead_code)]
pub fn registrar_fonte_previa(nome: impl Into<String>, fonte: impl Fn() -> Option<Vec<u8>> + Send + Sync + 'static) {
    let mut fontes = fontes_previa().lock().unwrap_or_else(|envenenado| envenenado.into_inner());
    fontes.insert(nome.into(), Arc::new(fonte));
}

/// Resolve o binário `externalBin`: `HESTIA_RENDERER_BIN` (testes) ou ao lado do executável do app.
///
/// Em `tauri dev`/`build` o Tauri copia `binaries/hestia-renderer-<triple>` para a pasta do binário;
/// é o mesmo caminho no pacote instalado. Nunca há download nem uso do `PATH`.
fn caminho_binario() -> Result<PathBuf, String> {
    if let Some(caminho) = std::env::var_os("HESTIA_RENDERER_BIN") {
        let caminho = PathBuf::from(caminho);
        return if caminho.is_file() {
            Ok(caminho)
        } else {
            Err(format!("HESTIA_RENDERER_BIN aponta para {}, que não existe", caminho.display()))
        };
    }
    let executavel = std::env::current_exe().map_err(|e| format!("não foi possível localizar o executável do app: {e}"))?;
    let pasta = executavel.parent().ok_or("o executável do app não tem pasta")?;
    let nome = if cfg!(windows) { "hestia-renderer.exe" } else { "hestia-renderer" };
    let caminho = pasta.join(nome);
    if caminho.is_file() {
        return Ok(caminho);
    }
    Err(format!(
        "sidecar não encontrado em {} — compile `crates/render/render-service` (binário `hestia-renderer`) e copie para \
         `desktop/src-tauri/binaries/hestia-renderer-<triple>` antes de `tauri dev`/`tauri build` (bundle.externalBin)",
        caminho.display()
    ))
}

/// No Unix, o binário copiado por cima de um arquivo sem bit de execução (placeholder do git) falha com
/// "Permissão negada" e a view só mostra "caiu duas vezes". Restaura o bit antes do spawn (melhor esforço).
fn garantir_executavel(binario: &std::path::Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(binario) {
            let mut permissoes = meta.permissions();
            if permissoes.mode() & 0o111 == 0 {
                permissoes.set_mode(permissoes.mode() | 0o755);
                let _ = std::fs::set_permissions(binario, permissoes);
            }
        }
    }
    #[cfg(not(unix))]
    let _ = binario;
}

/// Diretório de token do sidecar: o mesmo cálculo de `auth::caminho_padrao` (o sidecar não recebe
/// `--token-file`, então os dois lados precisam concordar). `app_config_dir` do Tauri inclui o
/// identificador e por isso não serve como padrão.
fn caminho_token_padrao(app: &AppHandle) -> PathBuf {
    if let Some(caminho) = std::env::var_os("HESTIA_RENDERER_TOKEN_FILE") {
        return PathBuf::from(caminho);
    }
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .or_else(|| std::env::var_os("HOME").map(|casa| PathBuf::from(casa).join(".config")))
        .or_else(|| app.path().app_config_dir().ok())
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("hestia-renderer").join("token")
}

fn caminho_token(app: &AppHandle) -> PathBuf {
    estado_lock().token_file.clone().unwrap_or_else(|| caminho_token_padrao(app))
}

/// Variáveis de ambiente extras do próximo spawn (F1.9: `HESTIA_PREVIEW_SHM`).
///
/// O nome do segmento chega por ambiente, nunca por `argv` (`ARQUITETURA-RUST §3.8`). Só as duas
/// chaves de prévia são aceitas; qualquer outra é ignorada.
fn ambiente_previa() -> &'static Mutex<Vec<(String, String)>> {
    static AMBIENTE: OnceLock<Mutex<Vec<(String, String)>>> = OnceLock::new();
    AMBIENTE.get_or_init(|| Mutex::new(Vec::new()))
}

/// Registra as variáveis de prévia para o próximo `render_spawn` (chamado pela F1.9).
#[allow(dead_code)]
pub fn configurar_ambiente_previa(variaveis: Vec<(String, String)>) {
    const PERMITIDAS: [&str; 2] = ["HESTIA_PREVIEW_SHM", "HESTIA_PREVIEW"];
    let mut destino = ambiente_previa().lock().unwrap_or_else(|envenenado| envenenado.into_inner());
    destino.clear();
    destino.extend(variaveis.into_iter().filter(|(chave, _)| PERMITIDAS.contains(&chave.as_str())));
}

/// Origin (`scheme://host[:port]`) da webview atual, para a allowlist do sidecar.
///
/// No app empacotado a origem é `tauri://localhost`; no `tauri dev` o CLI serve o front em
/// `http://127.0.0.1:<porta>`, que não está na allowlist estática. Passar a origem real evita
/// abrir a allowlist para qualquer porta de loopback.
fn origem_de_url(url: &tauri::Url) -> Option<String> {
    let host = url.host_str()?;
    Some(match url.port() {
        Some(porta) => format!("{}://{}:{}", url.scheme(), host, porta),
        None => format!("{}://{}", url.scheme(), host),
    })
}

fn origem_da_webview(app: &AppHandle) -> Option<String> {
    let janela = app.get_webview_window("main")?;
    let url = janela.url().ok()?;
    origem_de_url(&url)
}

/// Diagnóstico de abertura do render: acrescenta `<epoch_ms> <origem> <linha>` a `<app_cache_dir>/render-diag.log`.
/// Só diagnóstico: nunca falha o chamador, corta linhas longas e recomeça o arquivo ao passar de 512 KiB.
fn diag_linha(app: &AppHandle, origem: &str, linha: &str) {
    use std::io::Write;
    const LIMITE_BYTES: u64 = 512 * 1024;
    let Ok(base) = app.path().app_cache_dir() else {
        return;
    };
    let _ = std::fs::create_dir_all(&base);
    let caminho = base.join("render-diag.log");
    if std::fs::metadata(&caminho).map(|m| m.len() > LIMITE_BYTES).unwrap_or(false) {
        let _ = std::fs::remove_file(&caminho);
    }
    let agora_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let limpa: String = linha.chars().take(400).map(|c| if c == '\n' || c == '\r' { ' ' } else { c }).collect();
    if let Ok(mut arquivo) = std::fs::OpenOptions::new().create(true).append(true).open(&caminho) {
        let _ = writeln!(arquivo, "{agora_ms} {origem} {limpa}");
    }
}

/// Registro vindo do front (etapas da sessão, estados e erros não tratados), para achar onde a abertura trava.
#[tauri::command]
pub fn render_diag(app: AppHandle, linha: String) -> Result<(), String> {
    diag_linha(&app, "front", &linha);
    Ok(())
}

/// Inicia o sidecar sob demanda e devolve o `ready`. Idempotente: com processo vivo, devolve o mesmo.
fn iniciar(app: &AppHandle) -> Result<ProntoSidecar, String> {
    let _trava = trava_spawn();
    let inicio_spawn = Instant::now();
    diag_linha(app, "host", "iniciar: begin");

    {
        let mut estado = estado_lock();
        let mut vivo = false;
        let mut terminou: Option<Option<i32>> = None;
        if let Some(filho) = estado.filho.as_mut() {
            match filho.try_wait() {
                Ok(None) => vivo = true,
                Ok(Some(status)) => terminou = Some(status.code()),
                Err(_) => {
                    // Estado do filho desconhecido: encerra para não deixar dois processos.
                    let _ = filho.kill();
                    terminou = Some(None);
                }
            }
        }
        if let Some(codigo) = terminou {
            estado.saida = codigo;
            estado.filho = None;
        }
        if vivo {
            if let Some(porta) = estado.porta {
                return Ok(ProntoSidecar {
                    pid: estado.pid.unwrap_or_default(),
                    porta,
                    protocolo: estado.protocolo.clone().unwrap_or_else(|| "1.2".to_owned()),
                    contrato: estado.contrato.clone().unwrap_or_else(|| CONTRATO_PADRAO.to_owned()),
                    previa: estado.previa.clone().unwrap_or_else(|| "none".to_owned()),
                });
            }
        }
        estado.stderr.clear();
        estado.saida = None;
        estado.porta = None;
        estado.pid = None;
        estado.protocolo = None;
        estado.contrato = None;
        estado.previa = None;
    }

    let binario = caminho_binario()?;
    let token_file = caminho_token_padrao(app);

    let mut comando = Command::new(&binario);
    comando
        .arg("--port")
        .arg("0")
        .arg("--parent-pid")
        .arg(std::process::id().to_string())
        .arg("--log-level")
        .arg("info")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // O `tauri dev` serve o front em `http://127.0.0.1:<porta>` (origem diferente de
    // `tauri://localhost` no app empacotado). O sidecar recebe o Origin real da webview;
    // sem isso o handshake é 403 e a view fica preta em desenvolvimento.
    if let Some(origem) = origem_da_webview(app) {
        comando.arg("--allow-origin").arg(origem);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        comando.creation_flags(CREATE_NO_WINDOW);
    }
    // Prévia da F1.9: nome do segmento por ambiente, jamais por `argv` (visível em `ps`).
    for (chave, valor) in ambiente_previa().lock().unwrap_or_else(|envenenado| envenenado.into_inner()).iter() {
        comando.env(chave, valor);
    }
    // W8: as texturas do catálogo são baixadas pelo front para `<app_cache_dir>/texturas`; o sidecar
    // só lê arquivos sob as raízes desta variável. Só ambiente: nunca `argv` (visível em `ps`).
    comando.env(TEXTURE_ROOTS_ENV, pasta_texturas(app)?);

    garantir_executavel(&binario);
    let mut filho = comando.spawn().map_err(|e| {
        diag_linha(app, "host", &format!("spawn falhou: {e}"));
        format!("não foi possível iniciar {}: {e}", binario.display())
    })?;
    let pid = filho.id();
    diag_linha(app, "host", &format!("spawn ok pid={pid}"));
    let app_stderr = app.clone();
    let app_stdout = app.clone();

    let (Some(stdout), Some(stderr)) = (filho.stdout.take(), filho.stderr.take()) else {
        let _ = filho.kill();
        let _ = filho.wait();
        return Err("o sidecar subiu sem stdout/stderr capturáveis".to_owned());
    };

    atualizar(|estado| estado.token_file = Some(token_file));

    // `stderr` vai para o ring de 200 linhas anexado ao diagnóstico; nunca para o log do app.
    thread::spawn(move || {
        for linha in BufReader::new(stderr).lines().map_while(Result::ok) {
            diag_linha(&app_stderr, "sidecar-stderr", &linha);
            let linha = if linha.chars().count() > STDERR_MAX_CHARS {
                linha.chars().take(STDERR_MAX_CHARS).collect()
            } else {
                linha
            };
            atualizar(|estado| {
                if estado.stderr.len() >= STDERR_MAX_LINHAS {
                    estado.stderr.pop_front();
                }
                estado.stderr.push_back(linha);
            });
        }
    });

    let (eventos, recebidos) = mpsc::channel::<Result<Value, String>>();
    thread::spawn(move || {
        for linha in BufReader::new(stdout).lines().map_while(Result::ok) {
            diag_linha(&app_stdout, "sidecar-stdout", &linha);
            let Ok(valor) = serde_json::from_str::<Value>(&linha) else {
                continue;
            };
            match valor["t"].as_str() {
                Some("ready") => {
                    let porta = valor["port"].as_u64().and_then(|p| u16::try_from(p).ok());
                    let pid = valor["pid"].as_u64().and_then(|p| u32::try_from(p).ok());
                    atualizar(|estado| {
                        estado.porta = porta.or(estado.porta);
                        estado.pid = pid.or(estado.pid);
                    });
                    let _ = eventos.send(Ok(valor));
                }
                Some("token_created") => {
                    if let Some(caminho) = valor["path"].as_str() {
                        let caminho = PathBuf::from(caminho);
                        atualizar(|estado| estado.token_file = Some(caminho));
                    }
                }
                Some("fatal") => {
                    let mensagem = valor["message"].as_str().unwrap_or("fatal sem mensagem").to_owned();
                    let _ = eventos.send(Err(mensagem));
                }
                // `refused`/`closed`/`connected` são diagnóstico; o supervisor TS reconecta.
                _ => {}
            }
        }
    });

    let limite = Instant::now() + ESPERA_READY;
    let mut pronto: Option<Value> = None;
    while Instant::now() < limite {
        match recebidos.recv_timeout(Duration::from_millis(200)) {
            Ok(Ok(valor)) if valor["t"].as_str() == Some("ready") => {
                pronto = Some(valor);
                break;
            }
            Ok(Ok(_)) => {}
            Ok(Err(mensagem)) => {
                matar(&mut filho);
                return Err(format!("o renderizador abortou antes do ready: {mensagem}{}", cauda_stderr()));
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if let Ok(Some(status)) = filho.try_wait() {
                    return Err(format!("o renderizador saiu antes do ready (código {:?}){}", status.code(), cauda_stderr()));
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                matar(&mut filho);
                return Err(format!("o stdout do renderizador fechou antes do ready{}", cauda_stderr()));
            }
        }
    }

    let Some(pronto) = pronto else {
        diag_linha(app, "host", &format!("ready não chegou em {} ms", inicio_spawn.elapsed().as_millis()));
        matar(&mut filho);
        return Err(format!("o renderizador não publicou `ready` em {} s{}", ESPERA_READY.as_secs(), cauda_stderr()));
    };
    diag_linha(app, "host", &format!("ready recebido em {} ms", inicio_spawn.elapsed().as_millis()));

    let Some(porta) = pronto["port"].as_u64().and_then(|p| u16::try_from(p).ok()) else {
        matar(&mut filho);
        return Err(format!("o `ready` do renderizador não trouxe uma porta válida: {pronto}"));
    };
    let protocolo = pronto["protocol"].as_str().unwrap_or("1.2").to_owned();
    let contrato = pronto["contract"].as_str().unwrap_or(CONTRATO_PADRAO).to_owned();
    let previa = pronto["preview"].as_str().unwrap_or("none").to_owned();

    {
        let mut estado = estado_lock();
        estado.filho = Some(filho);
        estado.pid = Some(pid);
        estado.porta = Some(porta);
        estado.protocolo = Some(protocolo.clone());
        estado.contrato = Some(contrato.clone());
        estado.previa = Some(previa.clone());
        estado.saida = None;
    }

    Ok(ProntoSidecar {
        pid,
        porta,
        protocolo,
        contrato,
        previa,
    })
}

fn matar(filho: &mut Child) {
    let _ = filho.kill();
    let _ = filho.wait();
}

/// Últimas linhas do `stderr` para a mensagem de erro do spawn (a UI também pede o ring completo).
fn cauda_stderr() -> String {
    let estado = estado_lock();
    if estado.stderr.is_empty() {
        return String::new();
    }
    let inicio = estado.stderr.len().saturating_sub(20);
    let linhas: Vec<&str> = estado.stderr.iter().skip(inicio).map(String::as_str).collect();
    format!("\nstderr:\n{}", linhas.join("\n"))
}

/// `bye` + terminate ≤ 2 s + kill após 5 s. Idempotente: sem processo, é no-op.
fn encerrar_processo() -> Result<(), String> {
    let _trava = trava_spawn();
    let filho = estado_lock().filho.take();
    let Some(mut filho) = filho else {
        return Ok(());
    };

    // 1) Janela do `bye` (o TS já mandou a mensagem antes de chamar este comando).
    let limite = Instant::now() + ESPERA_BYE;
    loop {
        match filho.try_wait() {
            Ok(Some(status)) => {
                registrar_saida(status.code());
                return Ok(());
            }
            Ok(None) => {
                if Instant::now() >= limite {
                    break;
                }
                thread::sleep(Duration::from_millis(50));
            }
            Err(_) => break,
        }
    }

    // 2) terminate; 3) kill se ainda estiver vivo (5 s depois do bye).
    terminar(&filho);
    let limite = Instant::now() + ESPERA_KILL;
    while Instant::now() < limite {
        match filho.try_wait() {
            Ok(Some(status)) => {
                registrar_saida(status.code());
                return Ok(());
            }
            Ok(None) => thread::sleep(Duration::from_millis(50)),
            Err(_) => break,
        }
    }
    let _ = filho.kill();
    let status = filho.wait().ok();
    registrar_saida(status.and_then(|s| s.code()));
    Ok(())
}

#[cfg(unix)]
fn terminar(filho: &Child) {
    // SIGTERM: dá chance de o sidecar fechar o socket e soltar a GPU antes do SIGKILL.
    unsafe {
        libc::kill(filho.id() as libc::pid_t, libc::SIGTERM);
    }
}

#[cfg(not(unix))]
fn terminar(filho: &Child) {
    // Sem SIGTERM portátil no std; o `kill` do Windows encerra o processo.
    let _ = filho;
}

fn registrar_saida(codigo: Option<i32>) {
    atualizar(|estado| {
        estado.saida = codigo;
        estado.filho = None;
        estado.pid = None;
        estado.porta = None;
    });
}

/// Encerramento no `RunEvent::Exit`: sem espera, só garante que o filho não fique órfão.
pub fn encerrar_no_exit() {
    let filho = estado_lock().filho.take();
    if let Some(mut filho) = filho {
        let _ = filho.kill();
        let _ = filho.wait();
    }
}

/// HMAC-SHA256 cru (mesma primitiva de `render-service/auth.rs`).
fn hmac_sha256(token: &str, dados: &[u8]) -> Vec<u8> {
    use hmac::{Hmac, Mac};
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(token.trim().as_bytes()).expect("HMAC aceita chave de qualquer tamanho");
    mac.update(dados);
    mac.finalize().into_bytes().to_vec()
}

/// Prova HMAC-SHA256 sobre `rotulo|noncePlugin|nonceHost` (mesma cadeia de `render-service/auth.rs`).
fn prova_hmac(token: &str, rotulo: &str, nonce_plugin: &str, nonce_host: &str) -> String {
    use base64::Engine as _;
    let dados = format!("{rotulo}|{nonce_plugin}|{nonce_host}");
    base64::engine::general_purpose::STANDARD.encode(hmac_sha256(token, dados.as_bytes()))
}

/// Sobe o sidecar sob demanda e devolve porta/pid/versão do `ready`.
#[tauri::command]
pub async fn render_spawn(app: AppHandle) -> Result<ProntoSidecar, String> {
    let app_diag = app.clone();
    diag_linha(&app_diag, "host", "render_spawn: chamado");
    let resultado = tauri::async_runtime::spawn_blocking(move || iniciar(&app))
        .await
        .map_err(|e| format!("falha interna ao iniciar o renderizador: {e}"))?;
    match &resultado {
        Ok(pronto) => diag_linha(&app_diag, "host", &format!("render_spawn: devolveu porta={}", pronto.porta)),
        Err(erro) => diag_linha(&app_diag, "host", &format!("render_spawn: ERRO {erro}")),
    }
    resultado
}

/// Estado do processo para a UI (inclusive o ring de `stderr`).
#[tauri::command]
pub fn render_status() -> StatusSidecar {
    let mut estado = estado_lock();
    let mut terminou: Option<Option<i32>> = None;
    if let Some(filho) = estado.filho.as_mut() {
        if let Ok(Some(status)) = filho.try_wait() {
            terminou = Some(status.code());
        }
    }
    if let Some(codigo) = terminou {
        estado.saida = codigo;
        estado.filho = None;
        estado.pid = None;
        estado.porta = None;
    }
    StatusSidecar {
        rodando: estado.filho.is_some(),
        pid: estado.pid,
        porta: estado.porta,
        saida: estado.saida,
        stderr: estado.stderr.iter().cloned().collect(),
    }
}

/// Lê o token de pareamento (`0600`) que o sidecar gerou na primeira execução.
///
/// Uso interno de `render_auth_proof`: o valor **não** é exposto como comando Tauri, então o webview
/// nunca consegue pedi-lo (nem por XSS). `render_token` também servia ao teste de paridade antigo; a
/// fórmula HMAC continua coberta por `prova_distingue_rotulos_e_nonces`.
fn render_token(app: AppHandle) -> Result<String, String> {
    let caminho = caminho_token(&app);
    let conteudo = std::fs::read_to_string(&caminho).map_err(|e| {
        format!(
            "token de pareamento indisponível em {} ({e}); ele é criado pelo sidecar na primeira execução",
            caminho.display()
        )
    })?;
    let token = conteudo.trim().to_owned();
    if token.len() < TOKEN_MIN_CHARS || !token.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(format!(
            "o token em {} não é hexadecimal com ao menos {TOKEN_MIN_CHARS} caracteres; apague o arquivo para o sidecar gerar outro",
            caminho.display()
        ));
    }
    Ok(token)
}

/// Calcula a prova HMAC sem expor o token ao webview. `rotulo` é fechado (nada de oráculo).
#[tauri::command]
pub fn render_auth_proof(app: AppHandle, rotulo: String, nonce_plugin: String, nonce_host: String) -> Result<String, String> {
    if rotulo != "hestia-host" && rotulo != "hestia-plugin" {
        return Err("rótulo de prova inválido".to_owned());
    }
    if nonce_plugin.len() > 512 || nonce_host.len() > 512 {
        return Err("nonce acima do limite do protocolo".to_owned());
    }
    let app_diag = app.clone();
    let token = match render_token(app) {
        Ok(token) => token,
        Err(erro) => {
            diag_linha(&app_diag, "host", &format!("render_auth_proof({rotulo}): sem token: {erro}"));
            return Err(erro);
        }
    };
    diag_linha(&app_diag, "host", &format!("render_auth_proof({rotulo}): ok"));
    Ok(prova_hmac(&token, &rotulo, &nonce_plugin, &nonce_host))
}

/// Encerra o sidecar: `bye` já foi enviado pelo TS; aqui espera 2 s, terminate e kill após 5 s.
#[tauri::command]
pub async fn render_stop() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(encerrar_processo)
        .await
        .map_err(|e| format!("falha interna ao encerrar o renderizador: {e}"))?
}

/// Bytes crus de um quadro de prévia, sem base64/JSON e sem conhecer o formato do slot.
///
/// O `name` identifica a fonte registrada pela F1.9 (`registrar_fonte_previa`). Fonte desconhecida
/// é erro explícito: nada de devolver lixo para o canvas.
///
/// Contrato de thread: a cópia do quadro (~8,3 MiB em 1080p RGBA) roda em `spawn_blocking`, nunca na
/// thread do comando/UI. A F1.9 continua dona do `frameId`/`HSPV`: conferir o `frameId` **antes** de
/// copiar é requisito da fonte registrada, não deste comando.
#[tauri::command]
pub async fn render_preview_frame(name: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let fonte = {
            let fontes = fontes_previa().lock().unwrap_or_else(|envenenado| envenenado.into_inner());
            fontes.get(&name).cloned()
        };
        let Some(fonte) = fonte else {
            return Err(format!("fonte de prévia desconhecida: {name}"));
        };
        match fonte() {
            Some(bytes) => Ok(Response::new(bytes)),
            None => Err(format!("sem quadro de prévia disponível em {name}")),
        }
    })
    .await
    .map_err(|e| format!("falha interna ao copiar o quadro de prévia: {e}"))?
}

/// Pasta padrão das capturas sob `base`: `<base>/Hestia/Renderizacoes`, criada se faltar e devolvida
/// canonicalizada (o sidecar exige caminho absoluto que exista; F1.20/D1). Função pura, testável.
fn pasta_saida_padrao_em(base: &std::path::Path) -> Result<String, String> {
    let pasta = base.join("Hestia").join("Renderizacoes");
    std::fs::create_dir_all(&pasta).map_err(|e| format!("não foi possível criar {}: {e}", pasta.display()))?;
    let canonica = std::fs::canonicalize(&pasta).map_err(|e| format!("não foi possível resolver {}: {e}", pasta.display()))?;
    canonica
        .to_str()
        .map(str::to_owned)
        .ok_or_else(|| "a pasta de saída padrão não é UTF-8".to_owned())
}

/// Pasta padrão das capturas do render no desktop (`<Documentos>/Hestia/Renderizacoes`). A UI a usa
/// quando o usuário não escolheu uma pasta; ela também vira a raiz do `welcome.render.outputRoots`.
#[tauri::command]
pub fn render_pasta_saida_padrao(app: AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .document_dir()
        .map_err(|e| format!("a pasta Documentos não está disponível: {e}"))?;
    pasta_saida_padrao_em(&base)
}

/// Pasta de texturas do app (`<app_cache_dir>/texturas`), criada se faltar. É a primeira raiz de
/// `HESTIA_TEXTURE_ROOTS`; o sidecar canonicaliza cada `uri` relativa contra ela (W8).
fn pasta_texturas(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("o cache do app não está disponível para as texturas: {e}"))?;
    let pasta = base.join("texturas");
    std::fs::create_dir_all(&pasta).map_err(|e| format!("não foi possível criar {}: {e}", pasta.display()))?;
    Ok(pasta)
}

/// Nome de arquivo de textura aceito pelo comando: `[A-Za-z0-9._-]{1,120}`, sem `..`.
fn validar_nome_textura(nome: &str) -> Result<(), String> {
    if nome.is_empty() {
        return Err("nome de textura vazio".to_owned());
    }
    if nome.chars().count() > TEXTURE_NOME_MAX_CHARS {
        return Err(format!("nome de textura acima de {TEXTURE_NOME_MAX_CHARS} caracteres"));
    }
    if nome.contains("..") {
        return Err("nome de textura não pode conter '..'".to_owned());
    }
    if !nome.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-')) {
        return Err("nome de textura aceita só letras ASCII, dígitos, '.', '_' e '-'".to_owned());
    }
    if nome == "." {
        return Err("nome de textura inválido".to_owned());
    }
    Ok(())
}

/// Resultado de `render_gravar_textura`: caminho absoluto gravado e BLAKE3 (hex) dos bytes.
#[derive(Debug, Clone, Serialize)]
pub struct TexturaGravada {
    pub caminho: String,
    pub blake3: String,
}

/// Grava `bytes` em `<dir>/<nome>` de forma atômica (`.part` + rename) e devolve o BLAKE3 dos bytes.
///
/// Arquivo já existente com o mesmo tamanho e o mesmo BLAKE3 não é reescrito (o front reusa o cache);
/// conteúdo diferente com o mesmo tamanho é reescrito, para o hash devolvido nunca divergir do arquivo.
/// Função pura em relação ao Tauri: o teste usa uma pasta temporária.
fn gravar_textura_em(dir: &std::path::Path, nome: &str, bytes: &[u8]) -> Result<TexturaGravada, String> {
    validar_nome_textura(nome)?;
    if bytes.len() > TEXTURE_BYTES_MAX {
        return Err(format!(
            "textura de {} bytes acima do limite de {TEXTURE_BYTES_MAX} bytes",
            bytes.len()
        ));
    }
    let hash = blake3::hash(bytes).to_hex().to_string();
    let destino = dir.join(nome);
    if let Ok(meta) = std::fs::metadata(&destino) {
        if meta.is_file() && meta.len() == bytes.len() as u64 {
            if let Ok(existente) = std::fs::read(&destino) {
                if blake3::hash(&existente).to_hex().to_string() == hash {
                    return Ok(TexturaGravada {
                        caminho: caminho_utf8(&destino)?,
                        blake3: hash,
                    });
                }
            }
        }
    }
    let parcial = dir.join(format!(".{nome}.part"));
    std::fs::write(&parcial, bytes).map_err(|e| format!("não foi possível escrever {}: {e}", parcial.display()))?;
    #[cfg(windows)]
    let _ = std::fs::remove_file(&destino); // `rename` do Windows não sobrescreve arquivo existente.
    if let Err(erro) = std::fs::rename(&parcial, &destino) {
        let _ = std::fs::remove_file(&parcial);
        return Err(format!("não foi possível publicar {}: {erro}", destino.display()));
    }
    Ok(TexturaGravada {
        caminho: caminho_utf8(&destino)?,
        blake3: hash,
    })
}

fn caminho_utf8(caminho: &std::path::Path) -> Result<String, String> {
    caminho
        .to_str()
        .map(str::to_owned)
        .ok_or_else(|| format!("o caminho {} não é UTF-8", caminho.display()))
}

/// Grava uma textura baixada pelo front no cache do app e devolve o BLAKE3 dos **bytes do arquivo**
/// (o `hash` de `CONTRATO-CENA §3.5`). O comando não lê arquivos arbitrários: só escreve em
/// `<app_cache_dir>/texturas` e nunca devolve o conteúdo de outro caminho.
#[tauri::command]
pub async fn render_gravar_textura(app: AppHandle, nome: String, bytes: Vec<u8>) -> Result<TexturaGravada, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = pasta_texturas(&app)?;
        gravar_textura_em(&dir, &nome, &bytes)
    })
    .await
    .map_err(|e| format!("falha interna ao gravar a textura: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pasta_padrao_e_criada_sob_hestia_renderizacoes_e_e_absoluta() {
        let base = std::env::temp_dir().join(format!("hestia-f120-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).expect("base de teste");
        let resultado = pasta_saida_padrao_em(&base).expect("pasta criada");
        let canonica_base = std::fs::canonicalize(&base).expect("base canônica");
        assert_eq!(resultado, canonica_base.join("Hestia").join("Renderizacoes").to_str().expect("utf-8"));
        assert!(std::path::Path::new(&resultado).is_absolute());
        assert!(std::path::Path::new(&resultado).is_dir());
        // Idempotente: chamar de novo com a pasta existente não falha.
        assert_eq!(pasta_saida_padrao_em(&base).expect("segunda chamada"), resultado);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn hmac_sha256_confere_vetor_rfc4231() {
        // RFC 4231, caso 2: "Jefe" + "what do ya want for nothing?".
        let bytes = hmac_sha256("Jefe", b"what do ya want for nothing?");
        let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(hex, "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
    }

    #[test]
    fn prova_distingue_rotulos_e_nonces() {
        let prova = prova_hmac("segredo", "hestia-host", "nonceA", "nonceB");
        assert!(!prova.is_empty());
        assert_eq!(prova, prova_hmac("segredo", "hestia-host", "nonceA", "nonceB"));
        assert_ne!(prova, prova_hmac("segredo", "hestia-plugin", "nonceA", "nonceB"));
        assert_ne!(prova, prova_hmac("segredo", "hestia-host", "nonceA", "nonceC"));
    }

    #[test]
    fn nome_de_textura_aceita_catalogo_e_recusa_caminho() {
        assert!(validar_nome_textura("Bricks003_color.jpg").is_ok());
        assert!(validar_nome_textura("XadrezW8_color.jpg").is_ok());
        assert!(validar_nome_textura("../x.jpg").is_err());
        assert!(validar_nome_textura("").is_err());
        assert!(validar_nome_textura("a/b.jpg").is_err());
        assert!(validar_nome_textura(&"a".repeat(121)).is_err());
        assert!(validar_nome_textura(&format!("{}.jpg", "a".repeat(116))).is_ok(), "116 + 4 = 120");
        assert!(validar_nome_textura(".hidden.jpg").is_ok());
        assert!(validar_nome_textura("..").is_err());
    }

    #[test]
    fn blake3_dos_bytes_conhecidos_bate_com_o_vetor_literal() {
        // Vetor BLAKE3 de "abc" (mesma primitiva de `render_core::blake3_tagged`).
        let hash = blake3::hash(b"abc").to_hex().to_string();
        assert_eq!(hash, "6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85");
    }

    #[test]
    fn grava_textura_atomica_sem_part_e_devolve_o_blake3_dos_bytes() {
        let dir = std::env::temp_dir().join(format!("hestia-w8-textura-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("pasta de teste");
        let bytes = b"abc";
        let gravada = gravar_textura_em(&dir, "Bricks003_color.jpg", bytes).expect("grava");
        assert_eq!(gravada.blake3, "6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85");
        assert_eq!(
            std::fs::read(dir.join("Bricks003_color.jpg")).expect("arquivo gravado"),
            bytes.to_vec()
        );
        let nomes: Vec<String> = std::fs::read_dir(&dir)
            .expect("lista")
            .map(|entrada| entrada.expect("entrada").file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(nomes, vec!["Bricks003_color.jpg".to_owned()], "nenhum .part sobrou");
        assert_eq!(gravada.caminho, dir.join("Bricks003_color.jpg").to_str().expect("utf-8"));
        // Mesmo conteúdo: não reescreve; conteúdo diferente do mesmo tamanho: reescreve e o hash acompanha.
        assert_eq!(gravar_textura_em(&dir, "Bricks003_color.jpg", bytes).expect("idempotente").blake3, gravada.blake3);
        let outro = gravar_textura_em(&dir, "Bricks003_color.jpg", b"abd").expect("troca");
        assert_ne!(outro.blake3, gravada.blake3);
        assert_eq!(std::fs::read(dir.join("Bricks003_color.jpg")).expect("arquivo trocado"), b"abd".to_vec());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn textura_acima_do_limite_e_recusada_antes_de_gravar() {
        let dir = std::env::temp_dir().join(format!("hestia-w8-limite-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("pasta de teste");
        let bytes = vec![0_u8; TEXTURE_BYTES_MAX + 1];
        let error = gravar_textura_em(&dir, "grande.jpg", &bytes).expect_err("acima do limite");
        assert!(error.contains("limite"), "{error}");
        assert!(!dir.join("grande.jpg").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
