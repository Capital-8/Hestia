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
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::ipc::Response;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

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
/// Pilar 3: ativa pré-compilação de pipelines GPU em segundo plano assim que o sidecar sobe.
const PREWARM_GPU_ENV: &str = "HESTIA_PREWARM_GPU";
/// W8: nome de arquivo de textura aceito (sem separadores, sem `..`).
const TEXTURE_NOME_MAX_CHARS: usize = 120;
/// W8: teto do arquivo gravado pelo app (o mesmo teto do download no front).
const TEXTURE_BYTES_MAX: usize = 32 * 1024 * 1024;
/// W10c: nome de arquivo de captura aceito pela galeria (o mesmo teto do nome de textura).
const CAPTURA_NOME_MAX_CHARS: usize = 120;
/// W10c: teto de leitura de uma captura servida à galeria (PNG 8K RGBA não chega perto dele).
const CAPTURA_BYTES_MAX: u64 = 64 * 1024 * 1024;
/// W10c: a galeria recebe no máximo 500 capturas por listagem (mais novas primeiro).
const CAPTURAS_LISTA_MAX: usize = 500;
/// Pasta interna de miniaturas (256 px max) dentro da pasta de capturas.
const THUMB_DIR: &str = ".thumbs";
/// Lado máximo das miniaturas gravadas em `.thumbs/`.
const THUMB_MAX_SIDE: u32 = 256;
/// Teto de leitura de uma miniatura servida à galeria.
const THUMB_BYTES_MAX: u64 = 2 * 1024 * 1024;
/// Limite padrão de miniaturas antigas geradas por lote em segundo plano.
const THUMB_BACKFILL_MAX: usize = 100;
/// W35b: subpasta de capturas dentro da pasta do projeto (`<pasta do projeto>/Renders`).
const PASTA_RENDERS: &str = "Renders";
/// W35b: sufixo do arquivo de metadados ao lado da imagem (`<imagem>.json`).
const METADADOS_SUFIXO: &str = ".json";
/// W35b: teto do JSON de metadados lido/gravado (câmera + atmosfera cabem com folga).
const METADADOS_BYTES_MAX: u64 = 64 * 1024;
/// W35b: arquivo de preferências da saída (`ultimaPasta`, `salvarSemPerguntar`).
const ARQUIVO_PREFERENCIAS_SAIDA: &str = "render-preferencias.json";
/// W35b: versão do formato dos metadados da captura.
const METADADOS_VERSAO: u32 = 1;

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
    estado()
        .lock()
        .unwrap_or_else(|envenenado| envenenado.into_inner())
}

fn trava_spawn() -> MutexGuard<'static, ()> {
    static TRAVA: OnceLock<Mutex<()>> = OnceLock::new();
    TRAVA
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|envenenado| envenenado.into_inner())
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
    /// 0.2.8: `true` quando o render roda dentro do app e desenha na janela (prévia nativa): o
    /// `pid` é o do próprio app, `previa` é `none` (nenhum pixel no fio) e a interface recebe os
    /// eventos `render:state`, `render:stats` e `render:input`.
    pub nativo: bool,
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
pub fn registrar_fonte_previa(
    nome: impl Into<String>,
    fonte: impl Fn() -> Option<Vec<u8>> + Send + Sync + 'static,
) {
    let mut fontes = fontes_previa()
        .lock()
        .unwrap_or_else(|envenenado| envenenado.into_inner());
    fontes.insert(nome.into(), Arc::new(fonte));
}

const fn nome_binario_sidecar(windows: bool) -> &'static str {
    if windows {
        "hestia-renderer.exe"
    } else {
        "hestia-renderer"
    }
}

fn resolver_binario_em(
    executavel: &std::path::Path,
    env_override: Option<&std::ffi::OsStr>,
    windows: bool,
) -> Result<PathBuf, String> {
    if let Some(caminho) = env_override {
        let caminho = PathBuf::from(caminho);
        return if caminho.is_file() {
            Ok(caminho)
        } else {
            Err(format!(
                "HESTIA_RENDERER_BIN aponta para {}, que não existe",
                caminho.display()
            ))
        };
    }
    let pasta = executavel
        .parent()
        .ok_or("o executável do app não tem pasta")?;
    let caminho = pasta.join(nome_binario_sidecar(windows));
    if caminho.is_file() {
        return Ok(caminho);
    }
    Err(format!(
        "sidecar não encontrado em {} — compile `crates/render/render-service` (binário `hestia-renderer`) e copie para \
         `desktop/src-tauri/binaries/hestia-renderer-<triple>` antes de `tauri dev`/`tauri build` (bundle.externalBin)",
        caminho.display()
    ))
}

/// Resolve o binário `externalBin`: `HESTIA_RENDERER_BIN` (testes) ou ao lado do executável do app.
///
/// Em `tauri dev`/`build` o Tauri copia `binaries/hestia-renderer-<triple>` para a pasta do binário;
/// é o mesmo caminho no pacote instalado (Linux `usr/bin/`, Windows junto do `.exe`, macOS `Contents/MacOS/`).
/// Nunca há download nem uso do `PATH`.
fn caminho_binario() -> Result<PathBuf, String> {
    let executavel = std::env::current_exe()
        .map_err(|e| format!("não foi possível localizar o executável do app: {e}"))?;
    resolver_binario_em(
        &executavel,
        std::env::var_os("HESTIA_RENDERER_BIN").as_deref(),
        cfg!(windows),
    )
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
    estado_lock()
        .token_file
        .clone()
        .unwrap_or_else(|| caminho_token_padrao(app))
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
    let mut destino = ambiente_previa()
        .lock()
        .unwrap_or_else(|envenenado| envenenado.into_inner());
    destino.clear();
    destino.extend(
        variaveis
            .into_iter()
            .filter(|(chave, _)| PERMITIDAS.contains(&chave.as_str())),
    );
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
    if std::fs::metadata(&caminho)
        .map(|m| m.len() > LIMITE_BYTES)
        .unwrap_or(false)
    {
        let _ = std::fs::remove_file(&caminho);
    }
    let agora_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let limpa: String = linha
        .chars()
        .take(400)
        .map(|c| if c == '\n' || c == '\r' { ' ' } else { c })
        .collect();
    if let Ok(mut arquivo) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&caminho)
    {
        let _ = writeln!(arquivo, "{agora_ms} {origem} {limpa}");
    }
}

/// Teto do log de `stderr` do sidecar antes da rotação (`<app_data_dir>/logs/render.log`).
const LOG_RENDER_LIMITE_BYTES: u64 = 2 * 1024 * 1024;
/// Nome do arquivo de log do sidecar dentro de `<app_data_dir>/logs`.
const LOG_RENDER_ARQUIVO: &str = "render.log";

/// Caminho do log do sidecar a partir da raiz de dados do app (`<base>/logs/render.log`).
fn caminho_log_em(base: &Path) -> PathBuf {
    base.join("logs").join(LOG_RENDER_ARQUIVO)
}

/// Caminho do log do sidecar da instância atual; `None` quando o Tauri não informa a pasta.
fn caminho_log_render(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|base| caminho_log_em(&base))
}

/// Caminho do arquivo rotacionado (`render.log.1`), montado sem exigir UTF-8 no caminho.
fn caminho_log_rotacionado(caminho: &Path) -> PathBuf {
    let mut nome = caminho.as_os_str().to_os_string();
    nome.push(".1");
    PathBuf::from(nome)
}

/// Data/hora em UTC no formato `AAAA-MM-DDTHH:MM:SSZ` (sem dependência de crate de data).
fn agora_iso_utc() -> String {
    let segundos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let dias = (segundos / 86_400) as i64;
    let resto = segundos % 86_400;
    let (ano, mes, dia) = civil_de_dias(dias);
    format!(
        "{ano:04}-{mes:02}-{dia:02}T{:02}:{:02}:{:02}Z",
        resto / 3_600,
        (resto % 3_600) / 60,
        resto % 60
    )
}

/// Converte dias desde 1970-01-01 para (ano, mês, dia) — algoritmo civil de Howard Hinnant.
fn civil_de_dias(dias: i64) -> (i64, u32, u32) {
    let z = dias + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let ano = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let dia = doy - (153 * mp + 2) / 5 + 1;
    let mes = if mp < 10 { mp + 3 } else { mp - 9 };
    (if mes <= 2 { ano + 1 } else { ano }, mes as u32, dia as u32)
}

/// Lê o token de pareamento para mascarar o valor nas linhas do log; ausente/inválido vira `None`.
fn ler_token_log(caminho: &Path) -> Option<String> {
    let token = std::fs::read_to_string(caminho).ok()?.trim().to_owned();
    (!token.is_empty()).then_some(token)
}

fn eh_nome_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

fn delimitador_valor(byte: u8) -> bool {
    byte.is_ascii_whitespace()
        || matches!(
            byte,
            b'"' | b'\'' | b',' | b';' | b'&' | b'}' | b']' | b')' | b'<' | b'>' | b'|'
        )
}

/// Mascara segredos em `chave=valor` / `chave: valor` (`token`, `authorization`, `password`,
/// `secret`) e no esquema `Bearer <segredo>`, além de qualquer ocorrência do token atual.
fn mascarar_log(linha: &str, token: Option<&str>) -> String {
    let mut texto = mascarar_valores_sensiveis(linha);
    if let Some(token) = token.map(str::trim).filter(|t| t.chars().count() >= 8) {
        texto = texto.replace(token, "***");
    }
    texto
}

fn mascarar_valores_sensiveis(linha: &str) -> String {
    const CHAVES: [&str; 5] = ["authorization", "bearer", "token", "password", "secret"];
    let bytes = linha.as_bytes();
    let mut saida = String::with_capacity(linha.len());
    let mut copiado = 0usize;
    let mut i = 0usize;
    while i < bytes.len() {
        let Some(chave) = CHAVES.iter().copied().find(|chave| {
            let fim = i + chave.len();
            fim <= bytes.len() && bytes[i..fim].eq_ignore_ascii_case(chave.as_bytes())
        }) else {
            i += 1;
            continue;
        };
        let mut j = i + chave.len();
        while j < bytes.len() && matches!(bytes[j], b'"' | b'\'' | b' ' | b'\t') {
            j += 1;
        }
        let com_separador = j < bytes.len() && matches!(bytes[j], b'=' | b':');
        if com_separador {
            j += 1;
            while j < bytes.len() && matches!(bytes[j], b'"' | b'\'' | b' ' | b'\t') {
                j += 1;
            }
        } else if chave != "bearer" {
            i += 1;
            continue;
        }

        let inicio_valor = j;
        let mut fim = j;
        // `Authorization: Bearer <segredo>`: o segredo é o campo depois de `Bearer`.
        if fim + 6 <= bytes.len()
            && bytes[fim..fim + 6].eq_ignore_ascii_case(b"bearer")
            && (fim + 6 == bytes.len() || !eh_nome_byte(bytes[fim + 6]))
        {
            fim += 6;
            while fim < bytes.len() && matches!(bytes[fim], b'"' | b'\'' | b' ' | b'\t') {
                fim += 1;
            }
        }
        while fim < bytes.len() && !delimitador_valor(bytes[fim]) {
            fim += 1;
        }
        if fim <= inicio_valor {
            i = inicio_valor.max(i + 1);
            continue;
        }
        saida.push_str(&linha[copiado..inicio_valor]);
        saida.push_str("***");
        copiado = fim;
        i = fim;
    }
    saida.push_str(&linha[copiado..]);
    saida
}

/// Acrescenta uma linha ao log do sidecar, criando `<app_data_dir>/logs`.
///
/// Rotação simples: ao somar mais de `limite` bytes, o arquivo atual vira `.1` (sobrescrevendo o
/// anterior) e o novo começa vazio — no máximo dois arquivos. Erros de IO voltam ao chamador, que
/// os ignora: o log nunca pode derrubar o render.
fn anexar_log_em(caminho: &Path, linha: &str, limite: u64) -> std::io::Result<()> {
    use std::io::Write;
    if let Some(pai) = caminho.parent() {
        std::fs::create_dir_all(pai)?;
    }
    let mut texto = String::with_capacity(linha.len() + 1);
    for caractere in linha.chars() {
        texto.push(if caractere == '\n' || caractere == '\r' {
            ' '
        } else {
            caractere
        });
    }
    texto.push('\n');
    let tamanho = std::fs::metadata(caminho).map(|m| m.len()).unwrap_or(0);
    if tamanho > 0 && tamanho.saturating_add(texto.len() as u64) > limite {
        let anterior = caminho_log_rotacionado(caminho);
        let _ = std::fs::remove_file(&anterior);
        std::fs::rename(caminho, &anterior)?;
    }
    let mut arquivo = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(caminho)?;
    arquivo.write_all(texto.as_bytes())
}

/// Cabeçalho de abertura de sessão do sidecar (data/hora, versão do app e caminho do binário).
fn cabecalho_log_render(versao: &str, binario: &Path) -> String {
    format!(
        "{} hestia-renderer: início da sessão versão={versao} binário={}",
        agora_iso_utc(),
        binario.display()
    )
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
                    contrato: estado
                        .contrato
                        .clone()
                        .unwrap_or_else(|| CONTRATO_PADRAO.to_owned()),
                    previa: estado.previa.clone().unwrap_or_else(|| "none".to_owned()),
                    nativo: false,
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

    // Diagnóstico: a interface pode estar pedindo a área nativa; se o host vai de sidecar, o log diz por quê.
    let pedido_nativo = std::env::var(crate::render_nativo::ENV_LIGAR).ok();
    if !crate::render_nativo::ligada_por_ambiente(pedido_nativo.as_deref()) {
        diag_linha(
            app,
            "host",
            &format!(
                "prévia nativa desligada: feature render-nativo compilada={}, {}={:?} (usando o sidecar com prévia por WebSocket)",
                crate::render_nativo::compilado(),
                crate::render_nativo::ENV_LIGAR,
                pedido_nativo
            ),
        );
    }
    if crate::render_nativo::ligada_por_ambiente(
        std::env::var(crate::render_nativo::ENV_LIGAR)
            .ok()
            .as_deref(),
    ) {
        match iniciar_nativo(app) {
            Ok(pronto) => {
                diag_linha(
                    app,
                    "host",
                    &format!(
                        "prévia nativa: render no processo do app, porta={}",
                        pronto.porta
                    ),
                );
                return Ok(pronto);
            }
            // Sem X11/GPU compatível o app segue com o sidecar (prévia por WebSocket): nunca fica sem render.
            Err(erro) => diag_linha(
                app,
                "host",
                &format!("prévia nativa indisponível, usando o sidecar: {erro}"),
            ),
        }
    }

    let binario = caminho_binario()?;
    let token_file = caminho_token_padrao(app);

    let mut comando = Command::new(&binario);
    comando
        .arg("--port")
        .arg("0")
        .arg("--parent-pid")
        .arg(std::process::id().to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // O sidecar já lê `RUST_LOG` do ambiente herdado; só fixamos `info` quando ninguém definiu o nível.
    if std::env::var_os("RUST_LOG").is_none() {
        comando.arg("--log-level").arg("info");
    }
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
    for (chave, valor) in ambiente_previa()
        .lock()
        .unwrap_or_else(|envenenado| envenenado.into_inner())
        .iter()
    {
        comando.env(chave, valor);
    }
    // W8 + rust2-render: texturas do cache do app e assets locais empacotados (texturas-basicas,
    // texturas-vegetacao); o sidecar só lê arquivos sob as raízes desta variável (nunca `argv`).
    comando.env(TEXTURE_ROOTS_ENV, pastas_texturas_permitidas(app)?);
    // Pilar 3: pré-compila pipelines GPU em segundo plano enquanto o usuário ainda navega no editor.
    comando.env(PREWARM_GPU_ENV, "1");
    // G-ia-denoise: quando o componente opcional Intel OIDN estiver instalado, entrega o caminho ao sidecar.
    if let Some(oidn_dir) = crate::oidn_component::installed_lib_dir(app) {
        comando.env(crate::oidn_component::OIDN_DIR_ENV, oidn_dir);
    }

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

    atualizar(|estado| estado.token_file = Some(token_file.clone()));

    // Log em arquivo do `stderr` (além do ring em memória): cabeçalho por sessão e linhas já
    // mascaradas. O token compartilhado é atualizado quando o sidecar cria o arquivo no 1º boot.
    let caminho_log = caminho_log_render(app);
    let token_log = Arc::new(Mutex::new(ler_token_log(&token_file)));
    if let Some(caminho) = caminho_log.as_deref() {
        let versao = app.package_info().version.to_string();
        let cabecalho = cabecalho_log_render(&versao, &binario);
        let token = token_log
            .lock()
            .unwrap_or_else(|envenenado| envenenado.into_inner())
            .clone();
        let _ = anexar_log_em(
            caminho,
            &mascarar_log(&cabecalho, token.as_deref()),
            LOG_RENDER_LIMITE_BYTES,
        );
    }
    let token_log_stderr = Arc::clone(&token_log);
    let token_log_stdout = Arc::clone(&token_log);
    let caminho_log_stderr = caminho_log.clone();

    // `stderr` continua indo para o ring de 200 linhas e agora também para `render.log` (sem token).
    thread::spawn(move || {
        for linha in BufReader::new(stderr).lines().map_while(Result::ok) {
            diag_linha(&app_stderr, "sidecar-stderr", &linha);
            if let Some(caminho) = caminho_log_stderr.as_deref() {
                let token = token_log_stderr
                    .lock()
                    .unwrap_or_else(|envenenado| envenenado.into_inner())
                    .clone();
                let _ = anexar_log_em(
                    caminho,
                    &mascarar_log(&linha, token.as_deref()),
                    LOG_RENDER_LIMITE_BYTES,
                );
            }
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
                        if let Some(token) = ler_token_log(&caminho) {
                            *token_log_stdout
                                .lock()
                                .unwrap_or_else(|envenenado| envenenado.into_inner()) = Some(token);
                        }
                        atualizar(|estado| estado.token_file = Some(caminho));
                    }
                }
                Some("fatal") => {
                    let mensagem = valor["message"]
                        .as_str()
                        .unwrap_or("fatal sem mensagem")
                        .to_owned();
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
                return Err(format!(
                    "o renderizador abortou antes do ready: {mensagem}{}",
                    cauda_stderr()
                ));
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if let Ok(Some(status)) = filho.try_wait() {
                    return Err(format!(
                        "o renderizador saiu antes do ready (código {:?}){}",
                        status.code(),
                        cauda_stderr()
                    ));
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                matar(&mut filho);
                return Err(format!(
                    "o stdout do renderizador fechou antes do ready{}",
                    cauda_stderr()
                ));
            }
        }
    }

    let Some(pronto) = pronto else {
        diag_linha(
            app,
            "host",
            &format!(
                "ready não chegou em {} ms",
                inicio_spawn.elapsed().as_millis()
            ),
        );
        matar(&mut filho);
        return Err(format!(
            "o renderizador não publicou `ready` em {} s{}",
            ESPERA_READY.as_secs(),
            cauda_stderr()
        ));
    };
    diag_linha(
        app,
        "host",
        &format!(
            "ready recebido em {} ms",
            inicio_spawn.elapsed().as_millis()
        ),
    );

    let Some(porta) = pronto["port"].as_u64().and_then(|p| u16::try_from(p).ok()) else {
        matar(&mut filho);
        return Err(format!(
            "o `ready` do renderizador não trouxe uma porta válida: {pronto}"
        ));
    };
    let protocolo = pronto["protocol"].as_str().unwrap_or("1.2").to_owned();
    let contrato = pronto["contract"]
        .as_str()
        .unwrap_or(CONTRATO_PADRAO)
        .to_owned();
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
        nativo: false,
    })
}

/// 0.2.8 (F1): sobe o render **dentro do app** com a prévia na janela, quando a feature
/// `render-nativo` está compilada e `HESTIA_RENDER_NATIVO=1`. Mesmo token, mesma prova HMAC e mesmo
/// protocolo 1.2 por loopback do sidecar; só os pixels deixam de existir no fio.
fn iniciar_nativo(app: &AppHandle) -> Result<ProntoSidecar, String> {
    let pronto = |porta: u16| ProntoSidecar {
        pid: std::process::id(),
        porta,
        protocolo: "1.2".to_owned(),
        contrato: CONTRATO_PADRAO.to_owned(),
        previa: "none".to_owned(),
        nativo: true,
    };
    if let Some(porta) = crate::render_nativo::porta_embutida() {
        return Ok(pronto(porta));
    }
    let token_file = caminho_token_padrao(app);
    // O host embutido lê o ambiente do próprio processo (o sidecar recebia por `Command::env`).
    std::env::set_var(TEXTURE_ROOTS_ENV, pastas_texturas_permitidas(app)?);
    if let Some(oidn_dir) = crate::oidn_component::installed_lib_dir(app) {
        std::env::set_var(crate::oidn_component::OIDN_DIR_ENV, oidn_dir);
    }
    let origens: Vec<String> = origem_da_webview(app).into_iter().collect();
    let porta = crate::render_nativo::iniciar_em_processo(app, token_file.clone(), origens, false)?;
    atualizar(|estado| {
        estado.token_file = Some(token_file);
        estado.pid = Some(std::process::id());
        estado.porta = Some(porta);
        estado.protocolo = Some("1.2".to_owned());
        estado.contrato = Some(CONTRATO_PADRAO.to_owned());
        estado.previa = Some("none".to_owned());
        estado.saida = None;
    });
    Ok(pronto(porta))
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
    let linhas: Vec<&str> = estado
        .stderr
        .iter()
        .skip(inicio)
        .map(String::as_str)
        .collect();
    format!("\nstderr:\n{}", linhas.join("\n"))
}

/// `bye` + terminate ≤ 2 s + kill após 5 s. Idempotente: sem processo, é no-op.
fn encerrar_processo() -> Result<(), String> {
    let _trava = trava_spawn();
    // 0.2.8: com a prévia nativa o "processo" é uma thread do app; para o host e a janela filha.
    if crate::render_nativo::porta_embutida().is_some() {
        crate::render_nativo::parar_host();
        atualizar(|estado| {
            estado.pid = None;
            estado.porta = None;
        });
    }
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
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(token.trim().as_bytes())
        .expect("HMAC aceita chave de qualquer tamanho");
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
        Ok(pronto) => diag_linha(
            &app_diag,
            "host",
            &format!(
                "render_spawn: devolveu porta={} nativo={} previa={}",
                pronto.porta, pronto.nativo, pronto.previa
            ),
        ),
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
        rodando: estado.filho.is_some() || crate::render_nativo::porta_embutida().is_some(),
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
pub fn render_auth_proof(
    app: AppHandle,
    rotulo: String,
    nonce_plugin: String,
    nonce_host: String,
) -> Result<String, String> {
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
            diag_linha(
                &app_diag,
                "host",
                &format!("render_auth_proof({rotulo}): sem token: {erro}"),
            );
            return Err(erro);
        }
    };
    diag_linha(
        &app_diag,
        "host",
        &format!("render_auth_proof({rotulo}): ok"),
    );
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
            let fontes = fontes_previa()
                .lock()
                .unwrap_or_else(|envenenado| envenenado.into_inner());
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
    std::fs::create_dir_all(&pasta)
        .map_err(|e| format!("não foi possível criar {}: {e}", pasta.display()))?;
    let canonica = std::fs::canonicalize(&pasta)
        .map_err(|e| format!("não foi possível resolver {}: {e}", pasta.display()))?;
    canonica
        .to_str()
        .map(str::to_owned)
        .ok_or_else(|| "a pasta de saída padrão não é UTF-8".to_owned())
}

/// Pasta do projeto aberto, como o webview a conhece: raiz da biblioteca (ou local do
/// "Salvar como…") + nome da pasta. Os dois campos são validados antes de tocar no disco.
#[derive(Debug, Clone, Deserialize)]
pub struct PastaProjeto {
    pub raiz: String,
    pub pasta: String,
}

/// Nome de pasta de projeto aceito: um único segmento, sem `..`, separadores ou drive.
fn validar_pasta_projeto(pasta: &str) -> Result<(), String> {
    if pasta.is_empty() || pasta == "." || pasta == ".." {
        return Err(format!("nome de pasta do projeto inválido: {pasta:?}"));
    }
    if pasta.contains('/') || pasta.contains('\\') || pasta.contains(':') {
        return Err("a pasta do projeto é um único segmento, sem separadores".to_owned());
    }
    Ok(())
}

/// W35b: `<raiz>/<pasta>/Renders`, criada se faltar e canonicalizada. Função pura (o teste usa
/// pastas temporárias): a raiz precisa ser absoluta e a pasta do projeto já existir.
fn pasta_capturas_do_projeto_em(raiz: &Path, pasta: &str) -> Result<PathBuf, String> {
    validar_pasta_projeto(pasta)?;
    if !raiz.is_absolute() {
        return Err(format!(
            "a raiz do projeto precisa ser absoluta: {}",
            raiz.display()
        ));
    }
    if !raiz.is_dir() {
        return Err(format!("a raiz do projeto não existe: {}", raiz.display()));
    }
    let pasta_projeto = raiz.join(pasta);
    if !pasta_projeto.is_dir() {
        return Err(format!(
            "a pasta do projeto não existe: {}",
            pasta_projeto.display()
        ));
    }
    let renders = pasta_projeto.join(PASTA_RENDERS);
    std::fs::create_dir_all(&renders)
        .map_err(|e| format!("não foi possível criar {}: {e}", renders.display()))?;
    std::fs::canonicalize(&renders)
        .map_err(|e| format!("não foi possível resolver {}: {e}", renders.display()))
}

/// W71: pasta de saída preparada antes do still: a pedida (criada/canonicalizada) ou a padrão.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PastaSaidaPreparada {
    pub dir: String,
    /// `true` quando a pasta pedida não pôde ser criada e o host caiu no padrão do app.
    pub fallback: bool,
}

/// W71: garante a pasta de saída antes de o front pedir o still. Cria e canonicaliza a pasta
/// pedida; caminho relativo, criação recusada ou pasta que não resolve caem no padrão do app
/// (já criado pelo chamador), com `fallback = true` para a UI avisar. Pura: testável em tempdir.
fn preparar_pasta_saida_em(
    dir: Option<&Path>,
    padrao: &Path,
) -> Result<PastaSaidaPreparada, String> {
    let pedida = dir.filter(|caminho| !caminho.as_os_str().is_empty());
    if let Some(preparada) = pedida.and_then(tentar_pasta_pedida) {
        return Ok(preparada);
    }
    let canonica = std::fs::canonicalize(padrao).map_err(|e| {
        format!(
            "não foi possível resolver a pasta padrão {}: {e}",
            padrao.display()
        )
    })?;
    if !canonica.is_dir() {
        return Err(format!(
            "a pasta padrão de saída não é um diretório: {}",
            canonica.display()
        ));
    }
    Ok(PastaSaidaPreparada {
        dir: caminho_utf8(&canonica)?,
        fallback: pedida.is_some(),
    })
}

/// W71: tenta usar a pasta pedida (absoluta, criada e canonicalizada). `None` = precisa do padrão.
fn tentar_pasta_pedida(caminho: &Path) -> Option<PastaSaidaPreparada> {
    if !caminho.is_absolute() || std::fs::create_dir_all(caminho).is_err() {
        return None;
    }
    let canonica = std::fs::canonicalize(caminho).ok()?;
    Some(PastaSaidaPreparada {
        dir: caminho_utf8(&canonica).ok()?,
        fallback: false,
    })
}

/// W71: cria a pasta de saída do próximo still e devolve o caminho canonicalizado; se a pasta
/// pedida não puder ser usada, devolve a padrão do app (`<Documentos>/Hestia/Renderizacoes`) com
/// `fallback = true`. O front passa o caminho devolvido no `render.still.request`.
#[tauri::command]
pub async fn render_preparar_pasta_saida(
    app: AppHandle,
    dir: Option<String>,
) -> Result<PastaSaidaPreparada, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pedida = dir
            .as_deref()
            .map(Path::new)
            .filter(|caminho| !caminho.as_os_str().is_empty());
        // A pasta pedida não depende da pasta Documentos: só resolve o padrão quando precisa dele.
        if let Some(preparada) = pedida.and_then(tentar_pasta_pedida) {
            return Ok(preparada);
        }
        let padrao = pasta_saida_do_app(&app)?;
        preparar_pasta_saida_em(pedida, &padrao)
    })
    .await
    .map_err(|e| format!("falha interna ao preparar a pasta de saída: {e}"))?
}

/// Pasta de capturas pedida pela interface: a do projeto quando há uma; senão o padrão do app.
fn resolver_pasta_capturas(
    app: &AppHandle,
    projeto: Option<&PastaProjeto>,
) -> Result<PathBuf, String> {
    match projeto {
        Some(projeto) => pasta_capturas_do_projeto_em(Path::new(&projeto.raiz), &projeto.pasta),
        None => pasta_saida_do_app(app),
    }
}

pub(crate) fn resolver_pasta_capturas_pub(
    app: &AppHandle,
    projeto: Option<&PastaProjeto>,
) -> Result<PathBuf, String> {
    resolver_pasta_capturas(app, projeto)
}

/// W35b: pasta de capturas do projeto (`<projeto>/Renders`) ou a padrão do app, já criada.
#[tauri::command]
pub async fn render_pasta_capturas(
    app: AppHandle,
    projeto: Option<PastaProjeto>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pasta = resolver_pasta_capturas(&app, projeto.as_ref())?;
        caminho_utf8(&pasta)
    })
    .await
    .map_err(|e| format!("falha interna ao resolver a pasta de capturas: {e}"))?
}

/// Pasta padrão das capturas do render no desktop (`<Documentos>/Hestia/Renderizacoes`), criada se
/// faltar. É a única raiz que os comandos da galeria (W10c) conhecem.
fn pasta_saida_do_app(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .document_dir()
        .map_err(|e| format!("a pasta Documentos não está disponível: {e}"))?;
    pasta_saida_padrao_em(&base).map(PathBuf::from)
}

/// Pasta padrão das capturas do render no desktop (`<Documentos>/Hestia/Renderizacoes`). A UI a usa
/// quando o usuário não escolheu uma pasta; ela também vira a raiz do `welcome.render.outputRoots`.
#[tauri::command]
pub fn render_pasta_saida_padrao(app: AppHandle) -> Result<String, String> {
    let pasta = pasta_saida_do_app(&app)?;
    caminho_utf8(&pasta)
}

/// Pasta de texturas do app (`<app_cache_dir>/texturas`), criada se faltar. É a primeira raiz de
/// `HESTIA_TEXTURE_ROOTS`; o sidecar canonicaliza cada `uri` relativa contra ela (W8).
fn pasta_texturas(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("o cache do app não está disponível para as texturas: {e}"))?;
    let pasta = base.join("texturas");
    std::fs::create_dir_all(&pasta)
        .map_err(|e| format!("não foi possível criar {}: {e}", pasta.display()))?;
    Ok(pasta)
}

/// Raízes somente-leitura com os assets locais do app (`texturas-basicas`, `texturas-vegetacao`).
fn pastas_assets_texturas(app: &AppHandle) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let mut push_if_dir = |p: PathBuf| {
        if p.is_dir() && !dirs.iter().any(|existing: &PathBuf| existing == &p) {
            dirs.push(p);
        }
    };
    if let Some(dir) = std::env::var_os("HESTIA_ASSETS_DIR") {
        if !dir.is_empty() {
            push_if_dir(PathBuf::from(dir));
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        push_if_dir(res_dir);
    }
    if cfg!(debug_assertions) {
        push_if_dir(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../apps/web/public"));
    }
    dirs
}

/// Raízes de `HESTIA_TEXTURE_ROOTS` unidas com o separador portátil da plataforma (`:`/`;`).
fn pastas_texturas_permitidas(app: &AppHandle) -> Result<std::ffi::OsString, String> {
    let mut roots = vec![pasta_texturas(app)?];
    roots.extend(pastas_assets_texturas(app));
    std::env::join_paths(&roots)
        .map_err(|e| format!("não foi possível montar HESTIA_TEXTURE_ROOTS: {e}"))
}

/// Hosts remotos permitidos para download nativo do catálogo de texturas.
const CATALOGO_HOSTS_PERMITIDOS: &[&str] = &[
    "pub-8902f5770d27459b9c9a712765874108.r2.dev",
    "engdennylsonsantos-cloud.github.io",
];

type CacheHashEntrada = (u64, std::time::SystemTime, String);

fn cache_hashes_locais() -> &'static Mutex<HashMap<PathBuf, CacheHashEntrada>> {
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, CacheHashEntrada>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn validar_uri_asset_relativa(uri: &str) -> Result<(), String> {
    if uri.is_empty() || uri.len() > 260 {
        return Err("uri relativa vazia ou longa demais".to_owned());
    }
    if uri.starts_with('/') || uri.starts_with('\\') || uri.contains("..") || uri.contains('\\') || uri.contains(':') {
        return Err("uri relativa inválida".to_owned());
    }
    let ext = Path::new(uri)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if !matches!(ext.as_str(), "webp" | "png" | "jpg" | "jpeg") {
        return Err(format!("extensão de textura não suportada: {ext}"));
    }
    if !uri.starts_with("texturas-basicas/") && !uri.starts_with("texturas-vegetacao/") {
        return Err("prefixo de asset não permitido".to_owned());
    }
    Ok(())
}

fn mime_da_extensao(uri: &str, fallback: Option<&str>) -> String {
    let lower = uri.to_ascii_lowercase();
    if lower.ends_with(".webp") {
        "image/webp".to_owned()
    } else if lower.ends_with(".png") {
        "image/png".to_owned()
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg".to_owned()
    } else {
        fallback.unwrap_or("image/png").to_owned()
    }
}

fn blake3_arquivo_com_cache(caminho: &Path) -> Result<String, String> {
    let meta = std::fs::metadata(caminho)
        .map_err(|e| format!("falha ao inspecionar {}: {e}", caminho.display()))?;
    if !meta.is_file() {
        return Err(format!("{} não é arquivo", caminho.display()));
    }
    if meta.len() as usize > TEXTURE_BYTES_MAX {
        return Err(format!(
            "textura de {} bytes acima do limite de {TEXTURE_BYTES_MAX} bytes",
            meta.len()
        ));
    }
    let len = meta.len();
    let mtime = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
    if let Some((cached_len, cached_mtime, cached_hash)) = cache_hashes_locais()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(caminho)
    {
        if *cached_len == len && *cached_mtime == mtime {
            return Ok(cached_hash.clone());
        }
    }
    let bytes = std::fs::read(caminho)
        .map_err(|e| format!("falha ao ler {}: {e}", caminho.display()))?;
    let hash = blake3::hash(&bytes).to_hex().to_string();
    cache_hashes_locais()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(caminho.to_path_buf(), (len, mtime, hash.clone()));
    Ok(hash)
}

fn resolver_asset_local_em(roots: &[PathBuf], uri_relativa: &str) -> Result<Option<(PathBuf, String)>, String> {
    validar_uri_asset_relativa(uri_relativa)?;
    let canonical_roots: Vec<PathBuf> = roots.iter().filter_map(|r| r.canonicalize().ok()).collect();
    for root in roots {
        let cand = root.join(uri_relativa);
        let Ok(real) = cand.canonicalize() else {
            continue;
        };
        if !canonical_roots.iter().any(|allowed| real.starts_with(allowed)) {
            return Err("asset fora das raízes permitidas".to_owned());
        }
        let hash = blake3_arquivo_com_cache(&real)?;
        return Ok(Some((real, hash)));
    }
    Ok(None)
}

fn nome_cache_para_asset(uri_relativa: &str) -> Result<String, String> {
    let base = uri_relativa.replace('/', "_");
    let sanitizado: String = base
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') { c } else { '_' })
        .collect();
    let trimmed = if sanitizado.chars().count() > TEXTURE_NOME_MAX_CHARS {
        let hash_prefix = &blake3::hash(uri_relativa.as_bytes()).to_hex().to_string()[..12];
        let ext = Path::new(&sanitizado).extension().and_then(|e| e.to_str()).unwrap_or("bin");
        format!("ast_{hash_prefix}.{ext}")
    } else {
        sanitizado
    };
    validar_nome_textura(&trimmed)?;
    Ok(trimmed)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PedidoTexturaNativa {
    pub id: String,
    pub origem: String,
    pub uri_relativa: Option<String>,
    pub url: Option<String>,
    pub nome_cache: Option<String>,
    pub mime: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultadoTexturaNativa {
    pub id: String,
    pub ok: bool,
    pub uri: Option<String>,
    pub mime: Option<String>,
    pub hash: Option<String>,
    pub erro: Option<String>,
}

fn host_catalogo_permitido(url: &str) -> Result<(), String> {
    let rest = url
        .strip_prefix("https://")
        .ok_or_else(|| "url de catálogo precisa ser https://".to_owned())?;
    let host_port = rest.split('/').next().unwrap_or("");
    let host = host_port.split('?').next().unwrap_or("").split('#').next().unwrap_or("");
    if CATALOGO_HOSTS_PERMITIDOS.iter().any(|allowed| *allowed == host) {
        Ok(())
    } else {
        Err(format!("host {host} fora da lista do catálogo"))
    }
}

async fn preparar_catalogo_nativo(
    client: &reqwest::Client,
    cache_dir: &Path,
    pedido: PedidoTexturaNativa,
) -> ResultadoTexturaNativa {
    let fail = |msg: String| ResultadoTexturaNativa {
        id: pedido.id.clone(),
        ok: false,
        uri: None,
        mime: None,
        hash: None,
        erro: Some(msg),
    };
    let Some(url) = pedido.url.as_deref() else {
        return fail("pedido de catálogo sem url".to_owned());
    };
    if let Err(err) = host_catalogo_permitido(url) {
        return fail(err);
    }
    let Some(nome_cache) = pedido.nome_cache.as_deref() else {
        return fail("pedido de catálogo sem nomeCache".to_owned());
    };
    if let Err(err) = validar_nome_textura(nome_cache) {
        return fail(err);
    }
    let mut resp = match client.get(url).send().await {
        Ok(r) => r,
        Err(e) => return fail(format!("download falhou: {e}")),
    };
    if !resp.status().is_success() {
        return fail(format!("HTTP {}", resp.status()));
    }
    if let Some(cl) = resp.content_length() {
        if cl as usize > TEXTURE_BYTES_MAX {
            return fail(format!("textura de {cl} bytes acima do limite de {TEXTURE_BYTES_MAX} bytes"));
        }
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = match resp.chunk().await {
        Ok(c) => c,
        Err(e) => return fail(format!("erro lendo stream: {e}")),
    } {
        if bytes.len().saturating_add(chunk.len()) > TEXTURE_BYTES_MAX {
            return fail(format!("textura acima do limite de {TEXTURE_BYTES_MAX} bytes"));
        }
        bytes.extend_from_slice(&chunk);
    }
    match gravar_textura_em(cache_dir, nome_cache, &bytes) {
        Ok(gravada) => ResultadoTexturaNativa {
            id: pedido.id,
            ok: true,
            uri: Some(nome_cache.to_owned()),
            mime: Some(mime_da_extensao(nome_cache, pedido.mime.as_deref())),
            hash: Some(format!("blake3:{}", gravada.blake3)),
            erro: None,
        },
        Err(err) => fail(err),
    }
}

/// Texturas por fio, em até 6 fios. Nunca 0: `chunks(0)` derrubava o pedido inteiro quando só havia textura do catálogo.
fn tamanho_da_fatia(texturas: usize) -> usize {
    texturas.div_ceil(texturas.clamp(1, 6)).max(1)
}

/// Prepara em lote texturas locais (`basica:`, `vegetacao`) e do catálogo (`https://`) direto no
/// lado nativo, sem base64 e sem reencodificar `.webp` em `.png`. Falha individual não derruba o lote.
#[tauri::command]
pub async fn render_preparar_texturas_nativas(
    app: AppHandle,
    pedidos: Vec<PedidoTexturaNativa>,
) -> Result<Vec<ResultadoTexturaNativa>, String> {
    if pedidos.is_empty() {
        return Ok(Vec::new());
    }
    let cache_dir = pasta_texturas(&app)?;
    let asset_roots = pastas_assets_texturas(&app);

    let mut locais = Vec::new();
    let mut remotos = Vec::new();
    let mut resultados_imediatos = Vec::new();
    for pedido in pedidos {
        match pedido.origem.as_str() {
            "basica" | "vegetacao" => locais.push(pedido),
            "catalogo" => remotos.push(pedido),
            other => resultados_imediatos.push(ResultadoTexturaNativa {
                id: pedido.id,
                ok: false,
                uri: None,
                mime: None,
                hash: None,
                erro: Some(format!("origem não suportada: {other}")),
            }),
        }
    }

    let app_local = app.clone();
    let cache_dir_local = cache_dir.clone();
    let locais_res = tauri::async_runtime::spawn_blocking(move || {
        let mut out: Vec<Option<ResultadoTexturaNativa>> = vec![None; locais.len()];
        let chunk_size = tamanho_da_fatia(locais.len());
        std::thread::scope(|scope| {
            let mut handles = Vec::new();
            for (slice, out_slice) in locais.chunks(chunk_size).zip(out.chunks_mut(chunk_size)) {
                let app_ref = &app_local;
                let roots_ref = &asset_roots;
                let cache_ref = &cache_dir_local;
                handles.push(scope.spawn(move || {
                    for (pedido, slot) in slice.iter().zip(out_slice.iter_mut()) {
                        let fail = |msg: String| ResultadoTexturaNativa {
                            id: pedido.id.clone(),
                            ok: false,
                            uri: None,
                            mime: None,
                            hash: None,
                            erro: Some(msg),
                        };
                        let Some(uri_rel) = pedido.uri_relativa.as_deref() else {
                            *slot = Some(fail("uriRelativa ausente".to_owned()));
                            continue;
                        };
                        match resolver_asset_local_em(roots_ref, uri_rel) {
                            Ok(Some((_real, hash))) => {
                                *slot = Some(ResultadoTexturaNativa {
                                    id: pedido.id.clone(),
                                    ok: true,
                                    uri: Some(uri_rel.to_owned()),
                                    mime: Some(mime_da_extensao(uri_rel, pedido.mime.as_deref())),
                                    hash: Some(format!("blake3:{hash}")),
                                    erro: None,
                                });
                            }
                            Ok(None) => {
                                // Build empacotado sem arquivos soltos em disco: lê do bundle embutido.
                                let asset_key = format!("/{uri_rel}");
                                let resolved = app_ref
                                    .asset_resolver()
                                    .get(asset_key)
                                    .or_else(|| app_ref.asset_resolver().get(uri_rel.to_owned()));
                                if let Some(asset) = resolved {
                                    match nome_cache_para_asset(uri_rel)
                                        .and_then(|nome| gravar_textura_em(cache_ref, &nome, &asset.bytes).map(|g| (nome, g)))
                                    {
                                        Ok((nome, gravada)) => {
                                            *slot = Some(ResultadoTexturaNativa {
                                                id: pedido.id.clone(),
                                                ok: true,
                                                uri: Some(nome),
                                                mime: Some(mime_da_extensao(uri_rel, pedido.mime.as_deref())),
                                                hash: Some(format!("blake3:{}", gravada.blake3)),
                                                erro: None,
                                            });
                                        }
                                        Err(err) => *slot = Some(fail(err)),
                                    }
                                } else {
                                    *slot = Some(fail(format!("asset local ausente: {uri_rel}")));
                                }
                            }
                            Err(err) => *slot = Some(fail(err)),
                        }
                    }
                }));
            }
            for h in handles {
                let _ = h.join();
            }
        });
        out.into_iter().flatten().collect::<Vec<_>>()
    })
    .await
    .map_err(|e| format!("falha interna ao preparar texturas locais: {e}"))?;

    resultados_imediatos.extend(locais_res);

    if !remotos.is_empty() {
        let client = reqwest::Client::builder()
            .user_agent(concat!("Hestia/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| format!("erro ao iniciar cliente HTTP: {e}"))?;
        let mut iter = remotos.into_iter();
        loop {
            let batch: Vec<_> = iter.by_ref().take(4).collect();
            if batch.is_empty() {
                break;
            }
            let mut handles = Vec::with_capacity(batch.len());
            for pedido in batch {
                let client_c = client.clone();
                let dir_c = cache_dir.clone();
                handles.push(tauri::async_runtime::spawn(async move {
                    preparar_catalogo_nativo(&client_c, &dir_c, pedido).await
                }));
            }
            for h in handles {
                match h.await {
                    Ok(res) => resultados_imediatos.push(res),
                    Err(e) => resultados_imediatos.push(ResultadoTexturaNativa {
                        id: String::new(),
                        ok: false,
                        uri: None,
                        mime: None,
                        hash: None,
                        erro: Some(format!("falha de tarefa HTTP: {e}")),
                    }),
                }
            }
        }
    }

    Ok(resultados_imediatos)
}

/// Grava bytes crus (`InvokeBody::Raw`) no cache do app sem passar por base64/JSON.
#[tauri::command]
pub async fn render_gravar_textura_binario(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<TexturaGravada, String> {
    let nome = request
        .headers()
        .get("x-tex-name")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned)
        .ok_or_else(|| "header x-tex-name ausente".to_owned())?;
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(data) => data.clone(),
        tauri::ipc::InvokeBody::Json(_) => {
            return Err("render_gravar_textura_binario exige corpo binário bruto".to_owned())
        }
    };
    tauri::async_runtime::spawn_blocking(move || {
        let dir = pasta_texturas(&app)?;
        gravar_textura_em(&dir, &nome, &bytes)
    })
    .await
    .map_err(|e| format!("falha interna ao gravar textura binária: {e}"))?
}

/// Nome de arquivo de textura aceito pelo comando: `[A-Za-z0-9._-]{1,120}`, sem `..`.
fn validar_nome_textura(nome: &str) -> Result<(), String> {
    if nome.is_empty() {
        return Err("nome de textura vazio".to_owned());
    }
    if nome.chars().count() > TEXTURE_NOME_MAX_CHARS {
        return Err(format!(
            "nome de textura acima de {TEXTURE_NOME_MAX_CHARS} caracteres"
        ));
    }
    if nome.contains("..") {
        return Err("nome de textura não pode conter '..'".to_owned());
    }
    if !nome
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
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
fn gravar_textura_em(
    dir: &std::path::Path,
    nome: &str,
    bytes: &[u8],
) -> Result<TexturaGravada, String> {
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
    std::fs::write(&parcial, bytes)
        .map_err(|e| format!("não foi possível escrever {}: {e}", parcial.display()))?;
    #[cfg(windows)]
    let _ = std::fs::remove_file(&destino); // `rename` do Windows não sobrescreve arquivo existente.
    if let Err(erro) = std::fs::rename(&parcial, &destino) {
        let _ = std::fs::remove_file(&parcial);
        return Err(format!(
            "não foi possível publicar {}: {erro}",
            destino.display()
        ));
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

/// Bytes de uma textura vinda da interface em base64, com o teto conferido antes de decodificar.
fn bytes_da_textura(dados: &str) -> Result<Vec<u8>, String> {
    use base64::Engine as _;
    if dados.len() / 4 * 3 > TEXTURE_BYTES_MAX + 2 {
        return Err(format!(
            "textura acima do limite de {TEXTURE_BYTES_MAX} bytes"
        ));
    }
    base64::engine::general_purpose::STANDARD
        .decode(dados)
        .map_err(|e| format!("textura com base64 inválido: {e}"))
}

/// Grava uma textura baixada pelo front no cache do app e devolve o BLAKE3 dos **bytes do arquivo**
/// (o `hash` de `CONTRATO-CENA §3.5`). O comando não lê arquivos arbitrários: só escreve em
/// `<app_cache_dir>/texturas` e nunca devolve o conteúdo de outro caminho.
#[tauri::command]
pub async fn render_gravar_textura(
    app: AppHandle,
    nome: String,
    dados: String,
) -> Result<TexturaGravada, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = bytes_da_textura(&dados)?;
        let dir = pasta_texturas(&app)?;
        gravar_textura_em(&dir, &nome, &bytes)
    })
    .await
    .map_err(|e| format!("falha interna ao gravar a textura: {e}"))?
}

/// Verifica quais arquivos de textura ainda existem no cache do app e devolve o mapa `nome -> blake3`.
/// Usado para reaproveitar o índice persistente do front sem reenviar megabytes de base64 por IPC.
fn verificar_texturas_em(
    dir: &std::path::Path,
    nomes: &[String],
) -> std::collections::HashMap<String, String> {
    let mut out = std::collections::HashMap::new();
    for nome in nomes {
        if validar_nome_textura(nome).is_err() {
            continue;
        }
        let caminho = dir.join(nome);
        let Ok(meta) = std::fs::metadata(&caminho) else {
            continue;
        };
        if !meta.is_file() || meta.len() as usize > TEXTURE_BYTES_MAX {
            continue;
        }
        if let Ok(bytes) = std::fs::read(&caminho) {
            out.insert(nome.clone(), blake3::hash(&bytes).to_hex().to_string());
        }
    }
    out
}

#[tauri::command]
pub async fn render_verificar_texturas(
    app: AppHandle,
    nomes: Vec<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = pasta_texturas(&app)?;
        Ok(verificar_texturas_em(&dir, &nomes))
    })
    .await
    .map_err(|e| format!("falha interna ao verificar texturas: {e}"))?
}

/// Arquivos da galeria padrão de HDRI (0.3.0): lista fechada; o comando nunca lê outro nome.
const HDRI_GALERIA_ARQUIVOS: &[&str] = &[
    "ceu-limpo.hdr",
    "parcialmente-nublado.hdr",
    "nublado.hdr",
    "por-do-sol.hdr",
    "crepusculo.hdr",
    "estudio.hdr",
];

/// Pasta da galeria de HDRI, fora do git: `HESTIA_HDRI_GALERIA_DIR` (desenvolvimento) ou `<resource_dir>/hdri-galeria`.
fn pasta_galeria_hdri(app: &AppHandle) -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("HESTIA_HDRI_GALERIA_DIR") {
        return Some(PathBuf::from(dir));
    }
    app.path()
        .resource_dir()
        .ok()
        .map(|dir| dir.join("hdri-galeria"))
}

/// Nomes da galeria presentes na pasta de recursos (lista vazia quando a pasta não existe).
#[tauri::command]
pub async fn render_hdri_galeria_presentes(app: AppHandle) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(dir) = pasta_galeria_hdri(&app) else {
            return Vec::new();
        };
        HDRI_GALERIA_ARQUIVOS
            .iter()
            .filter(|nome| dir.join(nome).is_file())
            .map(|nome| (*nome).to_owned())
            .collect()
    })
    .await
    .map_err(|e| format!("falha interna ao listar a galeria de HDRI: {e}"))
}

/// Bytes crus de um `.hdr` da galeria (`Response`, sem JSON). Nome fora da lista fechada é recusado.
#[tauri::command]
pub async fn render_hdri_galeria_ler(app: AppHandle, nome: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !HDRI_GALERIA_ARQUIVOS.contains(&nome.as_str()) {
            return Err("arquivo fora da galeria de HDRI".to_owned());
        }
        let dir = pasta_galeria_hdri(&app)
            .ok_or_else(|| "pasta de recursos da galeria de HDRI indisponível".to_owned())?;
        std::fs::read(dir.join(&nome))
            .map_err(|e| format!("arquivo da galeria ausente: {nome} ({e})"))
    })
    .await
    .map_err(|e| format!("falha interna ao ler a galeria de HDRI: {e}"))?
    .map(Response::new)
}

/// Metadados de uma captura para a galeria (W10c), nunca o conteúdo.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturaInfo {
    pub nome: String,
    pub tamanho_bytes: u64,
    pub modificado_epoch_ms: u64,
    /// Largura do PNG lida apenas dos primeiros 24 bytes (IHDR), sem decodificar a imagem.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub largura: Option<u32>,
    /// Altura do PNG lida apenas dos primeiros 24 bytes (IHDR), sem decodificar a imagem.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub altura: Option<u32>,
    /// `true` quando `.thumbs/<nome>` já existe em disco.
    #[serde(default)]
    pub tem_miniatura: bool,
    /// W35b: metadados gravados ao lado (`<nome>.json`), quando existem e são válidos.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metadados: Option<CapturaMetadados>,
}

/// Ponto 3D dos metadados (câmera e vetores da pose).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetaVetor {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

/// Pose da câmera no momento da captura (mesma forma de `render.camera` do fio).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetaCamera {
    pub projection: String,
    pub position: MetaVetor,
    pub target: MetaVetor,
    pub up: MetaVetor,
    pub fov_y: f64,
    pub ortho_height: f64,
    pub near: f64,
    pub far: f64,
}

/// Data, hora e local do sol usados na captura (`render.atmosphere`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetaAtmosfera {
    pub date: String,
    pub time_of_day: f64,
    pub time_zone: f64,
    pub latitude: f64,
    pub longitude: f64,
    pub true_north_offset: f64,
}

/// Nuvens do céu (`render.atmosphere.clouds`), guardadas inteiras para o "Refazer".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetaNuvens {
    pub auto: bool,
    pub density: f64,
    pub variety: f64,
    pub cirrus: f64,
    pub contrails: f64,
    pub base_height: f64,
    pub thickness: f64,
    pub offset_x: f64,
    pub offset_z: f64,
    /// Céu em camadas (0.2.9); ausente = o céu de sempre.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub altocumulus: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub haze: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sky_boost: Option<f64>,
}

/// Qualidade e amostras do still.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetaQualidade {
    pub capture: String,
    pub atmosphere: String,
    pub shadows: String,
    pub denoise: bool,
    pub samples: u32,
    pub preview: String,
    #[serde(rename = "temporalAA")]
    pub temporal_aa: bool,
}

/// Resolução efetiva do arquivo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetaResolucao {
    pub largura: u32,
    pub altura: u32,
}

/// Vista salva da câmera (`render.views`) que corresponde à pose, quando existe.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetaVista {
    pub slot: u32,
}

/// W35b: `<imagem>.json` ao lado da captura. Tudo que o "Refazer este render" precisa e um
/// retrato do que foi renderizado; nenhum pixel trafega.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturaMetadados {
    pub versao: u32,
    pub criado_em_epoch_ms: u64,
    pub imagem: String,
    pub formato: String,
    pub resolucao: MetaResolucao,
    pub camera: MetaCamera,
    pub atmosfera: MetaAtmosfera,
    pub nuvens: MetaNuvens,
    pub qualidade: MetaQualidade,
    pub projeto_nome: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vista: Option<MetaVista>,
}

/// Preferências da saída de capturas (W35b), guardadas na configuração do app.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreferenciasSaida {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ultima_pasta: Option<String>,
    #[serde(default)]
    pub salvar_sem_perguntar: bool,
}

/// Extensão aceita pela galeria: `png` (sRGB), `exr` (linear) ou `mp4` (vídeo), sem diferenciar
/// maiúsculas.
fn extensao_captura(nome: &str) -> Option<&'static str> {
    let (prefixo, extensao) = nome.rsplit_once('.')?;
    if prefixo.is_empty() {
        return None;
    }
    match extensao.to_ascii_lowercase().as_str() {
        "png" => Some("png"),
        "exr" => Some("exr"),
        "mp4" => Some("mp4"),
        _ => None,
    }
}

/// Valida o `nome` de uma captura antes de tocar no disco (W10c).
///
/// O webview só manda o nome do arquivo: nada de separadores, `..`, caminho absoluto ou extensão
/// fora de `.png`/`.exr`/`.mp4`. Qualquer coisa diferente disso é recusada antes de resolvê-la
/// contra a pasta de saída.
fn validar_nome_captura(nome: &str) -> Result<(), String> {
    if nome.is_empty() {
        return Err("nome de captura vazio".to_owned());
    }
    if nome.chars().count() > CAPTURA_NOME_MAX_CHARS {
        return Err(format!(
            "nome de captura acima de {CAPTURA_NOME_MAX_CHARS} caracteres"
        ));
    }
    if nome.contains("..") {
        return Err("nome de captura não pode conter '..'".to_owned());
    }
    if nome.contains('/') || nome.contains('\\') {
        return Err("nome de captura é só o nome do arquivo, sem separadores".to_owned());
    }
    if !nome
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err("nome de captura aceita só letras ASCII, dígitos, '.', '_' e '-'".to_owned());
    }
    if extensao_captura(nome).is_none() {
        return Err("captura precisa ter extensão .png, .exr ou .mp4".to_owned());
    }
    Ok(())
}

/// Data de modificação em milissegundos desde a época (`0` quando o sistema não informa).
fn modificado_epoch_ms(meta: &std::fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|quando| quando.duration_since(std::time::UNIX_EPOCH).ok())
        .and_then(|duracao| u64::try_from(duracao.as_millis()).ok())
        .unwrap_or(0)
}

/// Resolve a pasta de capturas para o caminho canônico (a raiz da conferência de contenção).
fn pasta_de_capturas(dir: &std::path::Path) -> Result<PathBuf, String> {
    std::fs::canonicalize(dir)
        .map_err(|e| format!("pasta de capturas indisponível em {}: {e}", dir.display()))
}

/// Caminho real de uma captura **dentro** da pasta canônica; symlink que escapa é recusado.
fn captura_no_disco(pasta_canonica: &std::path::Path, nome: &str) -> Result<PathBuf, String> {
    validar_nome_captura(nome)?;
    let candidato = pasta_canonica.join(nome);
    let resolvido =
        std::fs::canonicalize(&candidato).map_err(|_| format!("captura não encontrada: {nome}"))?;
    if !resolvido.starts_with(pasta_canonica) {
        return Err(format!("captura fora da pasta de saída: {nome}"));
    }
    Ok(resolvido)
}

/// Lê largura/altura nos primeiros 24 bytes do PNG (assinatura + chunk `IHDR`), sem decodificar pixels.
fn ler_dimensoes_ihdr_png(caminho: &Path) -> Option<(u32, u32)> {
    use std::io::Read as _;
    let mut file = std::fs::File::open(caminho).ok()?;
    let mut cabecalho = [0_u8; 24];
    file.read_exact(&mut cabecalho).ok()?;
    if cabecalho[..8] != [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] {
        return None;
    }
    if &cabecalho[12..16] != b"IHDR" {
        return None;
    }
    let largura = u32::from_be_bytes([cabecalho[16], cabecalho[17], cabecalho[18], cabecalho[19]]);
    let altura = u32::from_be_bytes([cabecalho[20], cabecalho[21], cabecalho[22], cabecalho[23]]);
    if largura == 0 || altura == 0 {
        return None;
    }
    Some((largura, altura))
}

fn expandir_para_rgba8(
    bytes: &[u8],
    color_type: png::ColorType,
    width: u32,
    height: u32,
) -> Result<Vec<u8>, String> {
    let pixels = usize::try_from(width.saturating_mul(height))
        .map_err(|_| "dimensão inválida".to_owned())?;
    let mut out = Vec::with_capacity(pixels.saturating_mul(4));
    match color_type {
        png::ColorType::Rgba => {
            if bytes.len() < pixels.saturating_mul(4) {
                return Err("buffer RGBA truncado".to_owned());
            }
            out.extend_from_slice(&bytes[..pixels * 4]);
        }
        png::ColorType::Rgb => {
            if bytes.len() < pixels.saturating_mul(3) {
                return Err("buffer RGB truncado".to_owned());
            }
            for rgb in bytes[..pixels * 3].chunks_exact(3) {
                out.extend_from_slice(&[rgb[0], rgb[1], rgb[2], 255]);
            }
        }
        png::ColorType::GrayscaleAlpha => {
            if bytes.len() < pixels.saturating_mul(2) {
                return Err("buffer cinza+alfa truncado".to_owned());
            }
            for ga in bytes[..pixels * 2].chunks_exact(2) {
                out.extend_from_slice(&[ga[0], ga[0], ga[0], ga[1]]);
            }
        }
        png::ColorType::Grayscale => {
            if bytes.len() < pixels {
                return Err("buffer cinza truncado".to_owned());
            }
            for &g in &bytes[..pixels] {
                out.extend_from_slice(&[g, g, g, 255]);
            }
        }
        png::ColorType::Indexed => {
            return Err("PNG indexado inesperado após EXPAND".to_owned());
        }
    }
    Ok(out)
}

fn downsample_rgba_max_side(
    src: &[u8],
    src_w: u32,
    src_h: u32,
    max_side: u32,
) -> (u32, u32, Vec<u8>) {
    if src_w == 0 || src_h == 0 || src_w.max(src_h) <= max_side {
        return (src_w, src_h, src.to_vec());
    }
    let scale = f64::from(max_side) / f64::from(src_w.max(src_h));
    let dst_w = ((f64::from(src_w) * scale).round() as u32).max(1);
    let dst_h = ((f64::from(src_h) * scale).round() as u32).max(1);
    let mut out =
        vec![0_u8; usize::try_from(dst_w.saturating_mul(dst_h).saturating_mul(4)).unwrap_or(0)];
    for dy in 0..dst_h {
        let y0 = (u64::from(dy) * u64::from(src_h) / u64::from(dst_h)) as u32;
        let y1 = (((u64::from(dy) + 1) * u64::from(src_h)).div_ceil(u64::from(dst_h)) as u32)
            .clamp(y0 + 1, src_h);
        for dx in 0..dst_w {
            let x0 = (u64::from(dx) * u64::from(src_w) / u64::from(dst_w)) as u32;
            let x1 = (((u64::from(dx) + 1) * u64::from(src_w)).div_ceil(u64::from(dst_w)) as u32)
                .clamp(x0 + 1, src_w);
            let mut sum = [0_u64; 4];
            let mut count = 0_u64;
            for sy in y0..y1 {
                for sx in x0..x1 {
                    let idx = ((sy as usize * src_w as usize) + sx as usize) * 4;
                    if idx + 3 < src.len() {
                        sum[0] += u64::from(src[idx]);
                        sum[1] += u64::from(src[idx + 1]);
                        sum[2] += u64::from(src[idx + 2]);
                        sum[3] += u64::from(src[idx + 3]);
                        count += 1;
                    }
                }
            }
            let out_idx = ((dy as usize * dst_w as usize) + dx as usize) * 4;
            if count > 0 && out_idx + 3 < out.len() {
                out[out_idx] = (sum[0] / count) as u8;
                out[out_idx + 1] = (sum[1] / count) as u8;
                out[out_idx + 2] = (sum[2] / count) as u8;
                out[out_idx + 3] = (sum[3] / count) as u8;
            }
        }
    }
    (dst_w, dst_h, out)
}

fn gerar_miniatura_png_bytes(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder
        .read_info()
        .map_err(|e| format!("falha ao abrir PNG da captura: {e}"))?;
    let buffer_size = reader
        .output_buffer_size()
        .ok_or_else(|| "PNG grande demais".to_owned())?;
    let mut decoded = vec![0_u8; buffer_size];
    let info = reader
        .next_frame(&mut decoded)
        .map_err(|e| format!("falha ao decodificar PNG: {e}"))?;
    let rgba = expandir_para_rgba8(
        &decoded[..info.buffer_size()],
        info.color_type,
        info.width,
        info.height,
    )?;
    let (tw, th, thumb_rgba) =
        downsample_rgba_max_side(&rgba, info.width, info.height, THUMB_MAX_SIDE);
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, tw, th);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder
            .write_header()
            .map_err(|e| format!("falha no cabeçalho da miniatura: {e}"))?;
        writer
            .write_image_data(&thumb_rgba)
            .map_err(|e| format!("falha ao gravar pixels da miniatura: {e}"))?;
    }
    Ok(out)
}

fn caminho_miniatura(pasta_canonica: &Path, nome: &str) -> Result<PathBuf, String> {
    validar_nome_captura(nome)?;
    Ok(pasta_canonica.join(THUMB_DIR).join(nome))
}

fn gravar_miniatura_atomica(destino: &Path, bytes: &[u8]) -> Result<(), String> {
    let Some(pai) = destino.parent() else {
        return Err("caminho de miniatura inválido".to_owned());
    };
    std::fs::create_dir_all(pai)
        .map_err(|e| format!("não foi possível criar pasta de miniaturas: {e}"))?;
    let nome_arq = destino
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("thumb");
    let parcial = pai.join(format!("{nome_arq}.part.{}", std::process::id()));
    if let Err(erro) = std::fs::write(&parcial, bytes) {
        let _ = std::fs::remove_file(&parcial);
        return Err(format!("não foi possível gravar miniatura: {erro}"));
    }
    let _ = std::fs::remove_file(destino);
    if let Err(erro) = std::fs::rename(&parcial, destino) {
        let _ = std::fs::remove_file(&parcial);
        return Err(format!("não foi possível finalizar miniatura: {erro}"));
    }
    Ok(())
}

/// Lê `.thumbs/<nome>` se já existir; para `.png` legado sem miniatura, gera uma de até 256 px e salva em `.thumbs/`.
fn ler_ou_gerar_miniatura_em(dir: &Path, nome: &str) -> Result<Vec<u8>, String> {
    let pasta = pasta_de_capturas(dir)?;
    let orig_caminho = captura_no_disco(&pasta, nome)?;
    let thumb_caminho = caminho_miniatura(&pasta, nome)?;
    if let Ok(meta) = std::fs::symlink_metadata(&thumb_caminho) {
        if meta.file_type().is_file()
            && !meta.file_type().is_symlink()
            && meta.len() > 0
            && meta.len() <= THUMB_BYTES_MAX
        {
            if let Ok(bytes) = std::fs::read(&thumb_caminho) {
                return Ok(bytes);
            }
        }
    }
    if extensao_captura(nome) != Some("png") {
        return Err(format!("{nome} não possui miniatura em imagem"));
    }
    let meta_orig = std::fs::metadata(&orig_caminho)
        .map_err(|e| format!("não foi possível medir {nome}: {e}"))?;
    if !meta_orig.is_file() || meta_orig.len() > CAPTURA_BYTES_MAX {
        return Err(format!("captura {nome} inválida para gerar miniatura"));
    }
    let orig_bytes =
        std::fs::read(&orig_caminho).map_err(|e| format!("não foi possível ler {nome}: {e}"))?;
    let thumb_bytes = gerar_miniatura_png_bytes(&orig_bytes)?;
    let _ = gravar_miniatura_atomica(&thumb_caminho, &thumb_bytes);
    Ok(thumb_bytes)
}

/// Preenche em segundo plano `.thumbs/<nome>` para capturas PNG antigas sem miniatura (até `limite`).
fn gerar_miniaturas_faltantes_em(dir: &Path, limite: usize) -> Result<usize, String> {
    let teto = limite.clamp(1, THUMB_BACKFILL_MAX);
    let capturas = listar_capturas_em(dir)?;
    let mut geradas = 0_usize;
    for captura in capturas {
        if geradas >= teto {
            break;
        }
        if captura.tem_miniatura || extensao_captura(&captura.nome) != Some("png") {
            continue;
        }
        if ler_ou_gerar_miniatura_em(dir, &captura.nome).is_ok() {
            geradas += 1;
        }
    }
    Ok(geradas)
}

/// Lista as capturas da pasta: só `.png`/`.exr`/`.mp4` com nome válido, mais novas primeiro, no
/// máximo `CAPTURAS_LISTA_MAX`. O desempate por nome mantém a saída determinística (regra 10).
fn listar_capturas_em(dir: &std::path::Path) -> Result<Vec<CapturaInfo>, String> {
    let pasta = pasta_de_capturas(dir)?;
    let thumbs_dir = pasta.join(THUMB_DIR);
    let entradas = std::fs::read_dir(&pasta)
        .map_err(|e| format!("não foi possível listar {}: {e}", pasta.display()))?;
    let mut capturas = Vec::new();
    for entrada in entradas {
        let Ok(entrada) = entrada else { continue };
        let Ok(nome) = entrada.file_name().into_string() else {
            continue;
        };
        if validar_nome_captura(&nome).is_err() {
            continue;
        }
        let Ok(meta) = entrada.metadata() else {
            continue;
        };
        // `file_type()` não segue symlink: um atalho que escapa da pasta não vira cartão.
        match entrada.file_type() {
            Ok(tipo) if tipo.is_file() && !tipo.is_symlink() => {}
            _ => continue,
        }
        if !meta.is_file() {
            continue;
        }
        let eh_png = extensao_captura(&nome) == Some("png");
        let dims = if eh_png {
            ler_dimensoes_ihdr_png(&entrada.path())
        } else {
            None
        };
        let tem_miniatura = eh_png && thumbs_dir.join(&nome).is_file();
        capturas.push(CapturaInfo {
            nome,
            tamanho_bytes: meta.len(),
            modificado_epoch_ms: modificado_epoch_ms(&meta),
            largura: dims.map(|(w, _)| w),
            altura: dims.map(|(_, h)| h),
            tem_miniatura,
            metadados: None,
        });
    }
    capturas.sort_by(|a, b| {
        b.modificado_epoch_ms
            .cmp(&a.modificado_epoch_ms)
            .then_with(|| a.nome.cmp(&b.nome))
    });
    capturas.truncate(CAPTURAS_LISTA_MAX);
    for captura in &mut capturas {
        captura.metadados = ler_metadados_em(&pasta, &captura.nome).ok().flatten();
    }
    Ok(capturas)
}

/// Lê uma captura da pasta, com teto de tamanho e contenção no caminho canônico.
fn ler_captura_em(dir: &std::path::Path, nome: &str, limite_bytes: u64) -> Result<Vec<u8>, String> {
    let pasta = pasta_de_capturas(dir)?;
    let caminho = captura_no_disco(&pasta, nome)?;
    let meta =
        std::fs::metadata(&caminho).map_err(|e| format!("não foi possível medir {nome}: {e}"))?;
    if !meta.is_file() {
        return Err(format!("{nome} não é um arquivo de captura"));
    }
    if meta.len() > limite_bytes {
        return Err(format!(
            "captura {nome} tem {} bytes acima do limite de {limite_bytes} bytes",
            meta.len()
        ));
    }
    std::fs::read(&caminho).map_err(|e| format!("não foi possível ler {nome}: {e}"))
}

/// Apaga uma captura da pasta de saída (ação destrutiva confirmada no front; W10c).
fn excluir_captura_em(dir: &std::path::Path, nome: &str) -> Result<(), String> {
    let pasta = pasta_de_capturas(dir)?;
    let caminho = captura_no_disco(&pasta, nome)?;
    let meta =
        std::fs::metadata(&caminho).map_err(|e| format!("não foi possível medir {nome}: {e}"))?;
    if !meta.is_file() {
        return Err(format!("{nome} não é um arquivo de captura"));
    }
    std::fs::remove_file(&caminho).map_err(|e| format!("não foi possível excluir {nome}: {e}"))?;
    let thumb = pasta.join(THUMB_DIR).join(nome);
    if thumb.is_file() {
        let _ = std::fs::remove_file(thumb);
    }
    Ok(())
}

/// Caminho do `.json` de metadados de uma captura dentro da pasta canônica.
fn caminho_metadados(pasta_canonica: &Path, imagem: &str) -> Result<PathBuf, String> {
    validar_nome_captura(imagem)?;
    Ok(pasta_canonica.join(format!("{imagem}{METADADOS_SUFIXO}")))
}

/// W35b: grava `<imagem>.json` (atômico) ao lado da captura. O nome do arquivo e o formato são
/// fixados pelo host; o JSON do front não pode apontar para outro arquivo.
fn gravar_metadados_em(
    pasta: &Path,
    imagem: &str,
    mut metadados: CapturaMetadados,
) -> Result<(), String> {
    let pasta = pasta_de_capturas(pasta)?;
    let destino = caminho_metadados(&pasta, imagem)?;
    metadados.versao = METADADOS_VERSAO;
    metadados.imagem = imagem.to_owned();
    metadados.formato = extensao_captura(imagem).unwrap_or("png").to_owned();
    let json = serde_json::to_string_pretty(&metadados)
        .map_err(|e| format!("metadados inválidos: {e}"))?;
    if json.len() as u64 > METADADOS_BYTES_MAX {
        return Err(format!(
            "metadados acima do limite de {METADADOS_BYTES_MAX} bytes"
        ));
    }
    let parcial = pasta.join(format!(".{imagem}{METADADOS_SUFIXO}.part"));
    std::fs::write(&parcial, json.as_bytes())
        .map_err(|e| format!("não foi possível escrever {}: {e}", parcial.display()))?;
    #[cfg(windows)]
    let _ = std::fs::remove_file(&destino);
    if let Err(erro) = std::fs::rename(&parcial, &destino) {
        let _ = std::fs::remove_file(&parcial);
        return Err(format!(
            "não foi possível publicar {}: {erro}",
            destino.display()
        ));
    }
    Ok(())
}

pub(crate) fn gravar_metadados_pub(
    pasta: &Path,
    imagem: &str,
    metadados: CapturaMetadados,
) -> Result<(), String> {
    gravar_metadados_em(pasta, imagem, metadados)
}

/// W35b: lê `<imagem>.json`; ausente ou ilegível devolve `None` (a galeria nunca quebra por um
/// arquivo de metadados corrompido).
fn ler_metadados_em(pasta: &Path, imagem: &str) -> Result<Option<CapturaMetadados>, String> {
    let pasta = pasta_de_capturas(pasta)?;
    let caminho = caminho_metadados(&pasta, imagem)?;
    let meta = match std::fs::metadata(&caminho) {
        Ok(meta) => meta,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("não foi possível medir {}: {e}", caminho.display())),
    };
    if !meta.is_file() || meta.len() > METADADOS_BYTES_MAX {
        return Ok(None);
    }
    let texto = std::fs::read_to_string(&caminho)
        .map_err(|e| format!("não foi possível ler {}: {e}", caminho.display()))?;
    Ok(serde_json::from_str(&texto).ok())
}

/// W35b: grava os metadados de uma captura na pasta de saída efetiva (`output.dir` do still).
#[tauri::command]
pub async fn render_gravar_metadados(
    pasta: String,
    imagem: String,
    metadados: CapturaMetadados,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        gravar_metadados_em(Path::new(&pasta), &imagem, metadados)
    })
    .await
    .map_err(|e| format!("falha interna ao gravar os metadados: {e}"))?
}

/// W35b: lê os metadados de uma captura da pasta do projeto (ou do padrão quando não há projeto).
#[tauri::command]
pub async fn render_ler_metadados(
    app: AppHandle,
    projeto: Option<PastaProjeto>,
    imagem: String,
) -> Result<Option<CapturaMetadados>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pasta = resolver_pasta_capturas(&app, projeto.as_ref())?;
        ler_metadados_em(&pasta, &imagem)
    })
    .await
    .map_err(|e| format!("falha interna ao ler os metadados: {e}"))?
}

/// Arquivo de preferências da saída (config do app), criado ao gravar.
fn arquivo_preferencias(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("sem a pasta de configuração do app: {e}"))?;
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("não foi possível criar {}: {e}", dir.display()))?;
    Ok(dir.join(ARQUIVO_PREFERENCIAS_SAIDA))
}

/// Lê as preferências; arquivo ausente/corrompido cai no padrão (não pergunta nada ao usuário).
fn ler_preferencias_em(arquivo: &Path) -> PreferenciasSaida {
    std::fs::read_to_string(arquivo)
        .ok()
        .and_then(|texto| serde_json::from_str(&texto).ok())
        .unwrap_or_default()
}

fn gravar_preferencias_em(arquivo: &Path, prefs: &PreferenciasSaida) -> Result<(), String> {
    let json =
        serde_json::to_string_pretty(prefs).map_err(|e| format!("preferências inválidas: {e}"))?;
    std::fs::write(arquivo, json.as_bytes())
        .map_err(|e| format!("não foi possível gravar {}: {e}", arquivo.display()))
}

/// Preferências da saída de capturas (`ultimaPasta`, `salvarSemPerguntar`).
#[tauri::command]
pub fn render_preferencias_ler(app: AppHandle) -> Result<PreferenciasSaida, String> {
    Ok(ler_preferencias_em(&arquivo_preferencias(&app)?))
}

/// Grava só a opção "salvar automaticamente sem perguntar" (a última pasta é atualizada ao salvar).
#[tauri::command]
pub fn render_preferencias_gravar(
    app: AppHandle,
    salvar_sem_perguntar: bool,
) -> Result<(), String> {
    let arquivo = arquivo_preferencias(&app)?;
    let mut prefs = ler_preferencias_em(&arquivo);
    prefs.salvar_sem_perguntar = salvar_sem_perguntar;
    gravar_preferencias_em(&arquivo, &prefs)
}

/// Pasta inicial do diálogo "Salvar como…": a última usada (quando ainda existe) ou a pasta de
/// capturas do projeto. Função pura para o teste conferir a preferência com caminhos literais.
fn pasta_inicial_salvar(ultima: Option<&str>, pasta_capturas: Option<&Path>) -> Option<PathBuf> {
    if let Some(ultima) = ultima {
        let caminho = PathBuf::from(ultima);
        if caminho.is_dir() {
            return Some(caminho);
        }
    }
    pasta_capturas
        .filter(|pasta| pasta.is_dir())
        .map(Path::to_path_buf)
}

/// Copia a captura e o `.json` de metadados para o destino, criando a pasta quando faltar. Devolve
/// o caminho final (com a extensão da origem quando o usuário não digitou uma).
fn copiar_captura_para(origem: &Path, destino: &Path) -> Result<PathBuf, String> {
    let pasta_destino = destino
        .parent()
        .ok_or_else(|| format!("destino inválido: {}", destino.display()))?;
    std::fs::create_dir_all(pasta_destino)
        .map_err(|e| format!("não foi possível criar {}: {e}", pasta_destino.display()))?;
    let mut final_ = destino.to_path_buf();
    if final_.extension().is_none() {
        let extensao = origem
            .extension()
            .map(|e| e.to_string_lossy().into_owned())
            .unwrap_or_else(|| "png".to_owned());
        final_.set_extension(extensao);
    }
    std::fs::copy(origem, &final_)
        .map_err(|e| format!("não foi possível salvar {}: {e}", final_.display()))?;
    let nome_origem = origem
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let metadados = origem.with_file_name(format!("{nome_origem}{METADADOS_SUFIXO}"));
    if metadados.is_file() {
        let nome_destino = final_
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let destino_meta = final_.with_file_name(format!("{nome_destino}{METADADOS_SUFIXO}"));
        let _ = std::fs::copy(&metadados, &destino_meta);
    }
    Ok(final_)
}

/// W35b: "Salvar como…" de uma captura. Com a preferência ligada e uma última pasta válida, copia
/// sem perguntar; senão abre o diálogo do sistema já na última pasta (ou na pasta do projeto).
#[tauri::command]
pub async fn render_salvar_captura_como(
    app: AppHandle,
    projeto: Option<PastaProjeto>,
    imagem: String,
) -> Result<Option<String>, String> {
    let app_dialogo = app.clone();
    let pasta_origem = {
        let app_origem = app.clone();
        let projeto_origem = projeto.clone();
        tauri::async_runtime::spawn_blocking(move || {
            resolver_pasta_capturas(&app_origem, projeto_origem.as_ref())
        })
        .await
        .map_err(|e| format!("falha interna ao resolver a captura: {e}"))??
    };
    let origem = captura_no_disco(&pasta_origem, &imagem)?;
    let arquivo_prefs = arquivo_preferencias(&app)?;
    let prefs = ler_preferencias_em(&arquivo_prefs);
    let inicial = pasta_inicial_salvar(prefs.ultima_pasta.as_deref(), Some(&pasta_origem));
    let destino = match (prefs.salvar_sem_perguntar, inicial) {
        (true, Some(pasta)) => Some(pasta.join(imagem.clone())),
        (_, inicial) => {
            let mut dialogo = app_dialogo.dialog().file().set_file_name(&imagem);
            if let Some(pasta) = inicial {
                dialogo = dialogo.set_directory(pasta);
            }
            match tauri::async_runtime::spawn_blocking(move || dialogo.blocking_save_file())
                .await
                .map_err(|e| format!("diálogo de salvar falhou: {e}"))?
            {
                Some(caminho) => Some(
                    caminho
                        .into_path()
                        .map_err(|e| format!("caminho inválido: {e}"))?,
                ),
                None => None,
            }
        }
    };
    let Some(destino) = destino else {
        return Ok(None);
    };
    let final_ = copiar_captura_para(&origem, &destino)?;
    if let Some(pai) = final_.parent() {
        let mut novo = prefs;
        novo.ultima_pasta = Some(pai.to_string_lossy().to_string());
        let _ = gravar_preferencias_em(&arquivo_prefs, &novo);
    }
    Ok(Some(final_.to_string_lossy().to_string()))
}

/// Abre uma pasta no gerenciador de arquivos do sistema (sem shell do webview).
fn abrir_pasta_no_sistema(pasta: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let mut comando = Command::new("explorer");
    #[cfg(target_os = "macos")]
    let mut comando = Command::new("open");
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut comando = Command::new("xdg-open");
    comando
        .arg(pasta)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("não foi possível abrir {}: {e}", pasta.display()))
}

/// W35b: abre no sistema a pasta de capturas do projeto (ou a padrão).
#[tauri::command]
pub async fn render_abrir_pasta(
    app: AppHandle,
    projeto: Option<PastaProjeto>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pasta = resolver_pasta_capturas(&app, projeto.as_ref())?;
        abrir_pasta_no_sistema(&pasta)
    })
    .await
    .map_err(|e| format!("falha interna ao abrir a pasta: {e}"))?
}

/// Nome livre numa pasta, sem sobrescrever: `a.png` → `a-2.png` → `a-3.png`…
fn nome_livre_em(pasta: &Path, nome: &str) -> String {
    let candidato = pasta.join(nome);
    if !candidato.exists() {
        return nome.to_owned();
    }
    let (base, extensao) = match nome.rsplit_once('.') {
        Some((base, extensao)) => (base, Some(extensao)),
        None => (nome, None),
    };
    for n in 2..10_000_u32 {
        let novo = match extensao {
            Some(extensao) => format!("{base}-{n}.{extensao}"),
            None => format!("{base}-{n}"),
        };
        if !pasta.join(&novo).exists() {
            return novo;
        }
    }
    nome.to_owned()
}

/// W35b: move as capturas (imagem + `.json`) da pasta padrão para a do projeto sem sobrescrever.
/// Devolve quantas imagens foram movidas; metadados acompanham o novo nome.
fn mover_capturas_entre(origem: &Path, destino: &Path) -> Result<u32, String> {
    let origem = pasta_de_capturas(origem)?;
    let destino = pasta_de_capturas(destino)?;
    if origem == destino {
        return Ok(0);
    }
    let entradas = std::fs::read_dir(&origem)
        .map_err(|e| format!("não foi possível listar {}: {e}", origem.display()))?;
    let mut movidas = 0_u32;
    for entrada in entradas.flatten() {
        let Ok(nome) = entrada.file_name().into_string() else {
            continue;
        };
        if validar_nome_captura(&nome).is_err() {
            continue;
        }
        let Ok(tipo) = entrada.file_type() else {
            continue;
        };
        if !tipo.is_file() || tipo.is_symlink() {
            continue;
        }
        let novo_nome = nome_livre_em(&destino, &nome);
        let de = origem.join(&nome);
        let para = destino.join(&novo_nome);
        if std::fs::rename(&de, &para).is_err() {
            continue;
        }
        let meta_de = origem.join(format!("{nome}{METADADOS_SUFIXO}"));
        if meta_de.is_file() {
            if novo_nome != nome {
                if let Ok(Some(mut metadados)) = ler_metadados_em(&origem, &nome) {
                    metadados.imagem = novo_nome.clone();
                    let _ = gravar_metadados_em(&destino, &novo_nome, metadados);
                    let _ = std::fs::remove_file(&meta_de);
                } else {
                    let meta_para = destino.join(format!("{novo_nome}{METADADOS_SUFIXO}"));
                    let _ = std::fs::rename(&meta_de, &meta_para);
                }
            } else {
                let meta_para = destino.join(format!("{novo_nome}{METADADOS_SUFIXO}"));
                let _ = std::fs::rename(&meta_de, &meta_para);
            }
        }
        let thumb_de = origem.join(THUMB_DIR).join(&nome);
        if thumb_de.is_file() {
            let thumb_dir_dest = destino.join(THUMB_DIR);
            if std::fs::create_dir_all(&thumb_dir_dest).is_ok() {
                let _ = std::fs::rename(&thumb_de, thumb_dir_dest.join(&novo_nome));
            }
        }
        movidas += 1;
    }
    Ok(movidas)
}

/// W35b: "oferece mover" — leva as capturas antigas de `Documentos/Hestia/Renderizacoes` para a
/// pasta do projeto depois que ele é salvo. Nunca sobrescreve.
#[tauri::command]
pub async fn render_mover_capturas_do_padrao(
    app: AppHandle,
    projeto: Option<PastaProjeto>,
) -> Result<u32, String> {
    let Some(projeto) = projeto else {
        return Err("o projeto ainda não tem pasta para receber as capturas".to_owned());
    };
    tauri::async_runtime::spawn_blocking(move || {
        let destino = pasta_capturas_do_projeto_em(Path::new(&projeto.raiz), &projeto.pasta)?;
        let origem = pasta_saida_do_app(&app)?;
        mover_capturas_entre(&origem, &destino)
    })
    .await
    .map_err(|e| format!("falha interna ao mover as capturas: {e}"))?
}

/// Lista as capturas da pasta do projeto (ou da padrão) para a galeria: metadados só, nunca bytes.
#[tauri::command]
pub async fn render_listar_capturas(
    app: AppHandle,
    projeto: Option<PastaProjeto>,
) -> Result<Vec<CapturaInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pasta = resolver_pasta_capturas(&app, projeto.as_ref())?;
        listar_capturas_em(&pasta)
    })
    .await
    .map_err(|e| format!("falha interna ao listar as capturas: {e}"))?
}

/// Bytes crus de uma captura (`Response`, sem base64/JSON), com teto de 64 MiB (W10c).
#[tauri::command]
pub async fn render_ler_captura(
    app: AppHandle,
    nome: String,
    projeto: Option<PastaProjeto>,
) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pasta = resolver_pasta_capturas(&app, projeto.as_ref())?;
        ler_captura_em(&pasta, &nome, CAPTURA_BYTES_MAX)
    })
    .await
    .map_err(|e| format!("falha interna ao ler a captura: {e}"))?
    .map(Response::new)
}

/// Caminho absoluto de uma captura validada dentro da pasta de saída (para tocar vídeo no webview).
#[tauri::command]
pub async fn render_caminho_captura(
    app: AppHandle,
    nome: String,
    projeto: Option<PastaProjeto>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pasta = resolver_pasta_capturas(&app, projeto.as_ref())?;
        let caminho = captura_no_disco(&pasta, &nome)?;
        app.asset_protocol_scope()
            .allow_file(&caminho)
            .map_err(|e| format!("não foi possível liberar a captura para o player: {e}"))?;
        Ok(caminho.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("falha interna ao resolver o caminho da captura: {e}"))?
}

/// Bytes crus da miniatura PNG (≤ 256 px em `.thumbs/<nome>`), gerando sob demanda para capturas antigas.
#[tauri::command]
pub async fn render_ler_miniatura(
    app: AppHandle,
    nome: String,
    projeto: Option<PastaProjeto>,
) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pasta = resolver_pasta_capturas(&app, projeto.as_ref())?;
        ler_ou_gerar_miniatura_em(&pasta, &nome)
    })
    .await
    .map_err(|e| format!("falha interna ao ler a miniatura: {e}"))?
    .map(Response::new)
}

/// Gera miniaturas ausentes em `.thumbs/` para capturas PNG antigas sem bloquear a listagem da galeria.
#[tauri::command]
pub async fn render_gerar_miniaturas_faltantes(
    app: AppHandle,
    projeto: Option<PastaProjeto>,
    limite: Option<usize>,
) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pasta = resolver_pasta_capturas(&app, projeto.as_ref())?;
        gerar_miniaturas_faltantes_em(&pasta, limite.unwrap_or(24))
    })
    .await
    .map_err(|e| format!("falha interna ao gerar miniaturas: {e}"))?
}

/// Exclui uma captura do disco (o front confirma antes; W10c). Nome validado e contido na pasta.
#[tauri::command]
pub async fn render_excluir_captura(
    app: AppHandle,
    nome: String,
    projeto: Option<PastaProjeto>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pasta = resolver_pasta_capturas(&app, projeto.as_ref())?;
        excluir_captura_em(&pasta, &nome)
    })
    .await
    .map_err(|e| format!("falha interna ao excluir a captura: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fatia_de_texturas_nunca_e_zero() {
        assert_eq!(tamanho_da_fatia(0), 1);
        assert_eq!(tamanho_da_fatia(1), 1);
        assert_eq!(tamanho_da_fatia(6), 1);
        assert_eq!(tamanho_da_fatia(13), 3);
    }

    #[test]
    fn pasta_padrao_e_criada_sob_hestia_renderizacoes_e_e_absoluta() {
        let base = std::env::temp_dir().join(format!("hestia-f120-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).expect("base de teste");
        let resultado = pasta_saida_padrao_em(&base).expect("pasta criada");
        let canonica_base = std::fs::canonicalize(&base).expect("base canônica");
        assert_eq!(
            resultado,
            canonica_base
                .join("Hestia")
                .join("Renderizacoes")
                .to_str()
                .expect("utf-8")
        );
        assert!(std::path::Path::new(&resultado).is_absolute());
        assert!(std::path::Path::new(&resultado).is_dir());
        // Idempotente: chamar de novo com a pasta existente não falha.
        assert_eq!(
            pasta_saida_padrao_em(&base).expect("segunda chamada"),
            resultado
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn hmac_sha256_confere_vetor_rfc4231() {
        // RFC 4231, caso 2: "Jefe" + "what do ya want for nothing?".
        let bytes = hmac_sha256("Jefe", b"what do ya want for nothing?");
        let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex,
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
    }

    #[test]
    fn prova_distingue_rotulos_e_nonces() {
        let prova = prova_hmac("segredo", "hestia-host", "nonceA", "nonceB");
        assert!(!prova.is_empty());
        assert_eq!(
            prova,
            prova_hmac("segredo", "hestia-host", "nonceA", "nonceB")
        );
        assert_ne!(
            prova,
            prova_hmac("segredo", "hestia-plugin", "nonceA", "nonceB")
        );
        assert_ne!(
            prova,
            prova_hmac("segredo", "hestia-host", "nonceA", "nonceC")
        );
    }

    #[test]
    fn nome_de_textura_aceita_catalogo_e_recusa_caminho() {
        assert!(validar_nome_textura("Bricks003_color.jpg").is_ok());
        assert!(validar_nome_textura("XadrezW8_color.jpg").is_ok());
        assert!(validar_nome_textura("../x.jpg").is_err());
        assert!(validar_nome_textura("").is_err());
        assert!(validar_nome_textura("a/b.jpg").is_err());
        assert!(validar_nome_textura(&"a".repeat(121)).is_err());
        assert!(
            validar_nome_textura(&format!("{}.jpg", "a".repeat(116))).is_ok(),
            "116 + 4 = 120"
        );
        assert!(validar_nome_textura(".hidden.jpg").is_ok());
        assert!(validar_nome_textura("..").is_err());
    }

    #[test]
    fn blake3_dos_bytes_conhecidos_bate_com_o_vetor_literal() {
        // Vetor BLAKE3 de "abc" (mesma primitiva de `render_core::blake3_tagged`).
        let hash = blake3::hash(b"abc").to_hex().to_string();
        assert_eq!(
            hash,
            "6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85"
        );
    }

    #[test]
    fn grava_textura_atomica_sem_part_e_devolve_o_blake3_dos_bytes() {
        let dir = std::env::temp_dir().join(format!("hestia-w8-textura-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("pasta de teste");
        let bytes = b"abc";
        let gravada = gravar_textura_em(&dir, "Bricks003_color.jpg", bytes).expect("grava");
        assert_eq!(
            gravada.blake3,
            "6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85"
        );
        assert_eq!(
            std::fs::read(dir.join("Bricks003_color.jpg")).expect("arquivo gravado"),
            bytes.to_vec()
        );
        let nomes: Vec<String> = std::fs::read_dir(&dir)
            .expect("lista")
            .map(|entrada| {
                entrada
                    .expect("entrada")
                    .file_name()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        assert_eq!(
            nomes,
            vec!["Bricks003_color.jpg".to_owned()],
            "nenhum .part sobrou"
        );
        assert_eq!(
            gravada.caminho,
            dir.join("Bricks003_color.jpg").to_str().expect("utf-8")
        );
        // Mesmo conteúdo: não reescreve; conteúdo diferente do mesmo tamanho: reescreve e o hash acompanha.
        assert_eq!(
            gravar_textura_em(&dir, "Bricks003_color.jpg", bytes)
                .expect("idempotente")
                .blake3,
            gravada.blake3
        );
        let outro = gravar_textura_em(&dir, "Bricks003_color.jpg", b"abd").expect("troca");
        assert_ne!(outro.blake3, gravada.blake3);
        assert_eq!(
            std::fs::read(dir.join("Bricks003_color.jpg")).expect("arquivo trocado"),
            b"abd".to_vec()
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn textura_em_base64_volta_aos_mesmos_bytes_e_recusa_lixo_e_excesso() {
        assert_eq!(
            super::bytes_da_textura("AAECA/8=").unwrap(),
            [0, 1, 2, 3, 255]
        );
        assert!(super::bytes_da_textura("não é base64").is_err());
        let excesso = "A".repeat((super::TEXTURE_BYTES_MAX / 3 + 2) * 4);
        assert!(super::bytes_da_textura(&excesso)
            .unwrap_err()
            .contains("limite"));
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

    #[test]
    fn verificar_texturas_em_devolve_hashes_validos_e_ignora_ausentes_invalidos_e_grandes() {
        let dir = std::env::temp_dir().join(format!("hestia-verificar-texturas-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("pasta de teste");
        std::fs::create_dir_all(dir.join("sub")).expect("subpasta");
        std::fs::write(dir.join("sub").join("aninhada.png"), b"xyz").expect("arquivo em subpasta");

        let bytes = b"abc";
        let esperada = gravar_textura_em(&dir, "valida.png", bytes).expect("grava valida");
        let grande = std::fs::File::create(dir.join("grande.png")).expect("cria grande");
        grande
            .set_len(TEXTURE_BYTES_MAX as u64 + 1)
            .expect("define tamanho acima do limite");

        let nomes = vec![
            "valida.png".to_owned(),
            "ausente.png".to_owned(),
            "sub".to_owned(),
            "sub/aninhada.png".to_owned(),
            "".to_owned(),
            "../fora.png".to_owned(),
            "grande.png".to_owned(),
        ];
        let mapa = verificar_texturas_em(&dir, &nomes);
        assert_eq!(mapa.len(), 1, "{mapa:?}");
        assert_eq!(mapa.get("valida.png"), Some(&esperada.blake3));
        assert!(!mapa.contains_key("ausente.png"));
        assert!(!mapa.contains_key("sub"));
        assert!(!mapa.contains_key("sub/aninhada.png"));
        assert!(!mapa.contains_key(""));
        assert!(!mapa.contains_key("../fora.png"));
        assert!(!mapa.contains_key("grande.png"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolver_asset_local_aceita_segunda_raiz_e_recusa_escape() {
        let r1 = std::env::temp_dir().join(format!("hestia-nat-r1-{}", std::process::id()));
        let r2 = std::env::temp_dir().join(format!("hestia-nat-r2-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&r1);
        let _ = std::fs::remove_dir_all(&r2);
        std::fs::create_dir_all(r1.join("texturas-basicas")).expect("r1");
        std::fs::create_dir_all(r2.join("texturas-basicas")).expect("r2");
        std::fs::write(r2.join("texturas-basicas").join("Wood022.webp"), b"RIFF1234WEBP").expect("webp");

        let hit = resolver_asset_local_em(&[r1.clone(), r2.clone()], "texturas-basicas/Wood022.webp")
            .expect("sem erro")
            .expect("encontrado na 2a raiz");
        assert_eq!(hit.1, blake3::hash(b"RIFF1234WEBP").to_hex().to_string());
        assert!(resolver_asset_local_em(&[r1.clone(), r2.clone()], "texturas-basicas/ausente.webp").unwrap().is_none());
        assert!(resolver_asset_local_em(&[r1.clone(), r2.clone()], "../fora.webp").is_err());
        assert!(resolver_asset_local_em(&[r1.clone(), r2.clone()], "outra/Wood022.webp").is_err());
        assert!(host_catalogo_permitido("https://pub-8902f5770d27459b9c9a712765874108.r2.dev/a.png").is_ok());
        assert!(host_catalogo_permitido("https://evil.example/a.png").is_err());
        assert!(host_catalogo_permitido("http://pub-8902f5770d27459b9c9a712765874108.r2.dev/a.png").is_err());

        let _ = std::fs::remove_dir_all(&r1);
        let _ = std::fs::remove_dir_all(&r2);
    }

    // ── W10c: galeria de capturas ────────────────────────────────────────────

    fn pasta_temporaria(sufixo: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hestia-w10c-{sufixo}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("pasta de teste");
        dir
    }

    fn gravar_captura(dir: &std::path::Path, nome: &str, bytes: &[u8], mtime_ms: u64) {
        let caminho = dir.join(nome);
        std::fs::write(&caminho, bytes).expect("arquivo de teste");
        let quando = std::time::UNIX_EPOCH + std::time::Duration::from_millis(mtime_ms);
        std::fs::File::options()
            .write(true)
            .open(&caminho)
            .expect("abre para ajustar o mtime")
            .set_modified(quando)
            .expect("mtime de teste");
    }

    #[test]
    fn nome_de_captura_aceita_png_exr_e_recusa_caminho() {
        for aceito in [
            "render-20261123-120000.png",
            "render-20261123-120000.exr",
            "tour-20261123-120000.mp4",
            "A.PNG",
            "captura_1.exr",
        ] {
            assert!(
                validar_nome_captura(aceito).is_ok(),
                "{aceito} deveria passar"
            );
        }
        for recusado in [
            "",
            "..",
            "../x.png",
            "a/b.png",
            "a\\b.png",
            ".png",
            "render-20261123.txt",
            "render 1.png",
            "captura.jpeg",
            "tour-20261123.webm",
        ] {
            assert!(
                validar_nome_captura(recusado).is_err(),
                "{recusado:?} deveria ser recusado"
            );
        }
        assert!(
            validar_nome_captura(&format!("{}.png", "a".repeat(116))).is_ok(),
            "116 + 4 = 120"
        );
        assert!(
            validar_nome_captura(&format!("{}.png", "a".repeat(117))).is_err(),
            "117 + 4 = 121"
        );
    }

    #[test]
    fn lista_ordena_por_data_e_ignora_o_que_nao_e_captura() {
        let dir = pasta_temporaria("lista");
        gravar_captura(&dir, "a.png", b"a", 1_000);
        gravar_captura(&dir, "b.png", b"b", 3_000);
        gravar_captura(&dir, "c.exr", b"c", 2_000);
        gravar_captura(&dir, "d.png", b"d", 7_000);
        gravar_captura(&dir, "e.png", b"e", 7_000);
        gravar_captura(&dir, "nota.txt", b"x", 9_000);
        std::fs::create_dir_all(dir.join("sub.png")).expect("pasta com nome de captura");

        let lista = listar_capturas_em(&dir).expect("lista");
        let nomes: Vec<&str> = lista.iter().map(|c| c.nome.as_str()).collect();
        assert_eq!(
            nomes,
            vec!["d.png", "e.png", "b.png", "c.exr", "a.png"],
            "mais novas primeiro; empate resolvido por nome"
        );
        assert_eq!(lista[0].tamanho_bytes, 1);
        assert_eq!(lista[0].modificado_epoch_ms, 7_000);
        assert_eq!(lista[4].modificado_epoch_ms, 1_000);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn lista_inclui_mp4_valido_e_recusa_nome_fora_do_padrao() {
        let dir = pasta_temporaria("lista-mp4");
        gravar_captura(&dir, "render-20261123-120000.png", b"png", 1_000);
        gravar_captura(&dir, "tour-20261123-120500.mp4", b"mp4", 3_000);
        gravar_captura(&dir, "tour com espaço.mp4", b"x", 4_000);
        gravar_captura(&dir, "tour-20261123.webm", b"x", 5_000);

        let lista = listar_capturas_em(&dir).expect("lista");
        let nomes: Vec<&str> = lista.iter().map(|c| c.nome.as_str()).collect();
        assert_eq!(
            nomes,
            vec!["tour-20261123-120500.mp4", "render-20261123-120000.png"],
            "mp4 válido entra; nome com espaço e extensão fora da regra ficam de fora"
        );
        let mp4 = &lista[0];
        assert_eq!(mp4.largura, None);
        assert_eq!(mp4.altura, None);
        assert!(!mp4.tem_miniatura, "vídeo não gera miniatura em imagem");
        let pasta = pasta_de_capturas(&dir).expect("pasta canônica");
        let caminho = captura_no_disco(&pasta, "tour-20261123-120500.mp4").expect("caminho");
        assert!(caminho.starts_with(&pasta));
        assert!(captura_no_disco(&pasta, "../tour-20261123-120500.mp4").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn lista_tem_teto_de_500_capturas() {
        let dir = pasta_temporaria("teto");
        for i in 0..505_u64 {
            gravar_captura(&dir, &format!("c-{i:04}.png"), b"x", 1_000 + i);
        }
        let lista = listar_capturas_em(&dir).expect("lista");
        assert_eq!(lista.len(), CAPTURAS_LISTA_MAX);
        assert_eq!(lista[0].nome, "c-0504.png");
        assert_eq!(lista[499].nome, "c-0005.png");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn le_captura_da_pasta_e_recusa_traversal_e_teto() {
        let dir = pasta_temporaria("ler");
        gravar_captura(&dir, "render-20261123-120000.png", b"PNG!", 1_000);
        assert_eq!(
            ler_captura_em(&dir, "render-20261123-120000.png", 4).expect("lê no teto"),
            b"PNG!".to_vec()
        );
        let erro =
            ler_captura_em(&dir, "render-20261123-120000.png", 3).expect_err("acima do teto");
        assert!(erro.contains("limite"), "{erro}");
        // O arquivo de fora existe, mas o nome com caminho é recusado antes de tocar no disco.
        let fora = dir
            .parent()
            .expect("pai")
            .join(format!("hestia-w10c-fora-{}.png", std::process::id()));
        std::fs::write(&fora, b"segredo").expect("arquivo fora");
        let nome_fora = format!("../{}", fora.file_name().expect("nome").to_string_lossy());
        assert!(ler_captura_em(&dir, &nome_fora, 64).is_err());
        assert!(ler_captura_em(&dir, "nao-existe.png", 64).is_err());
        let _ = std::fs::remove_file(&fora);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn captura_que_escapa_por_symlink_e_recusada() {
        let dir = pasta_temporaria("symlink");
        let alvo = dir
            .parent()
            .expect("pai")
            .join(format!("hestia-w10c-alvo-{}.png", std::process::id()));
        std::fs::write(&alvo, b"segredo").expect("alvo");
        std::os::unix::fs::symlink(&alvo, dir.join("link.png")).expect("symlink");
        let erro = ler_captura_em(&dir, "link.png", 64).expect_err("symlink para fora");
        assert!(erro.contains("fora da pasta"), "{erro}");
        assert!(
            excluir_captura_em(&dir, "link.png").is_err(),
            "exclusão também fica presa"
        );
        assert!(alvo.exists(), "o arquivo de fora continua intacto");
        let nomes: Vec<String> = listar_capturas_em(&dir)
            .expect("lista")
            .into_iter()
            .map(|c| c.nome)
            .collect();
        assert!(nomes.is_empty(), "symlink não entra na listagem: {nomes:?}");
        let _ = std::fs::remove_file(&alvo);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn exclui_captura_da_pasta_e_recusa_nome_invalido() {
        let dir = pasta_temporaria("excluir");
        gravar_captura(&dir, "antiga.png", b"x", 1_000);
        excluir_captura_em(&dir, "antiga.png").expect("exclui");
        assert!(!dir.join("antiga.png").exists());
        assert!(
            excluir_captura_em(&dir, "antiga.png").is_err(),
            "já não existe"
        );
        assert!(excluir_captura_em(&dir, "a/b.png").is_err());
        assert!(excluir_captura_em(&dir, "./x.png").is_err());
        assert!(excluir_captura_em(&dir, "..").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    // ── W35b: pasta do projeto, metadados, salvar como e mover ────────────────

    fn metadados_de_teste(imagem: &str) -> CapturaMetadados {
        CapturaMetadados {
            versao: METADADOS_VERSAO,
            criado_em_epoch_ms: 1_795_435_200_000,
            imagem: imagem.to_owned(),
            formato: "png".to_owned(),
            resolucao: MetaResolucao {
                largura: 3840,
                altura: 2160,
            },
            camera: MetaCamera {
                projection: "perspective".to_owned(),
                position: MetaVetor {
                    x: 1.5,
                    y: -2.25,
                    z: 1.6,
                },
                target: MetaVetor {
                    x: 0.0,
                    y: 0.0,
                    z: 1.2,
                },
                up: MetaVetor {
                    x: 0.0,
                    y: 0.0,
                    z: 1.0,
                },
                fov_y: 0.5235987755982988,
                ortho_height: 0.0,
                near: 0.05,
                far: 500.0,
            },
            atmosfera: MetaAtmosfera {
                date: "2026-11-26".to_owned(),
                time_of_day: 18.5,
                time_zone: -3.0,
                latitude: -23.55,
                longitude: -46.63,
                true_north_offset: 12.0,
            },
            nuvens: MetaNuvens {
                auto: false,
                density: 0.4,
                variety: 0.5,
                cirrus: 0.3,
                contrails: 0.0,
                base_height: 1200.0,
                thickness: 800.0,
                offset_x: 0.0,
                offset_z: 0.0,
                style: None,
                altocumulus: None,
                preset: None,
                haze: None,
                sky_boost: None,
            },
            qualidade: MetaQualidade {
                capture: "capture".to_owned(),
                atmosphere: "high".to_owned(),
                shadows: "high".to_owned(),
                denoise: false,
                samples: 64,
                preview: "balanced".to_owned(),
                temporal_aa: true,
            },
            projeto_nome: "Casa da Praça".to_owned(),
            vista: Some(MetaVista { slot: 3 }),
        }
    }

    #[test]
    fn pasta_do_projeto_e_renders_com_canonicalizacao_e_recusa_escapar() {
        let raiz = pasta_temporaria("w35b-raiz");
        let projeto = raiz.join("Casa da Praça");
        std::fs::create_dir_all(&projeto).expect("pasta do projeto");
        let canonica = std::fs::canonicalize(&raiz).expect("raiz canônica");
        let pasta = pasta_capturas_do_projeto_em(&raiz, "Casa da Praça").expect("pasta do projeto");
        assert_eq!(pasta, canonica.join("Casa da Praça").join("Renders"));
        assert!(pasta.is_dir(), "Renders criada");
        assert_eq!(
            pasta_capturas_do_projeto_em(&raiz, "Casa da Praça").expect("idempotente"),
            pasta
        );
        for invalida in ["", ".", "..", "a/b", "a\\b", "C:"] {
            assert!(
                pasta_capturas_do_projeto_em(&raiz, invalida).is_err(),
                "{invalida:?} deveria falhar"
            );
        }
        assert!(pasta_capturas_do_projeto_em(&raiz, "nao-existe").is_err());
        assert!(
            pasta_capturas_do_projeto_em(std::path::Path::new("relativa"), "Casa").is_err(),
            "raiz relativa é recusada"
        );
        let _ = std::fs::remove_dir_all(&raiz);
    }

    #[test]
    fn preparar_pasta_de_saida_cria_a_pedida_e_cai_na_padrao_quando_nao_pode() {
        let base = pasta_temporaria("w71-saida");
        let padrao = std::fs::canonicalize(pasta_saida_padrao_em(&base).expect("padrão"))
            .expect("padrão canônico");
        let pedida = base.join("Projeto").join("Renders");
        assert!(!pedida.exists(), "a pasta ainda não existia");

        // Cria a pasta pedida (inclusive a pasta do projeto) e devolve o caminho canonicalizado.
        let preparada = preparar_pasta_saida_em(Some(&pedida), &padrao).expect("prepara");
        assert!(!preparada.fallback);
        assert!(pedida.is_dir());
        assert_eq!(
            PathBuf::from(&preparada.dir),
            std::fs::canonicalize(&pedida).expect("canônica")
        );
        // Idempotente.
        assert_eq!(
            preparar_pasta_saida_em(Some(&pedida), &padrao).expect("idempotente"),
            preparada
        );

        // Sem pasta pedida: usa a padrão e não é fallback.
        let sem = preparar_pasta_saida_em(None, &padrao).expect("sem pedido");
        assert!(!sem.fallback);
        assert_eq!(PathBuf::from(&sem.dir), padrao);

        // Caminho relativo não é aceito: cai na padrão com aviso.
        let relativo =
            preparar_pasta_saida_em(Some(Path::new("Renders")), &padrao).expect("relativo");
        assert!(relativo.fallback);
        assert_eq!(PathBuf::from(&relativo.dir), padrao);

        // Pai que é arquivo: a criação falha e cai na padrão com aviso.
        let bloqueio = base.join("arquivo");
        std::fs::write(&bloqueio, b"x").expect("arquivo");
        let impossivel =
            preparar_pasta_saida_em(Some(&bloqueio.join("Renders")), &padrao).expect("impossível");
        assert!(impossivel.fallback);
        assert_eq!(PathBuf::from(&impossivel.dir), padrao);

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn fallback_sem_projeto_continua_em_documentos_hestia_renderizacoes() {
        let base = pasta_temporaria("w35b-fallback");
        let pasta = pasta_saida_padrao_em(&base).expect("pasta padrão");
        assert_eq!(
            pasta,
            std::fs::canonicalize(&base)
                .expect("base canônica")
                .join("Hestia")
                .join("Renderizacoes")
                .to_str()
                .expect("utf-8")
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn metadados_gravados_e_lidos_com_valores_literais() {
        let dir = pasta_temporaria("w35b-meta");
        gravar_captura(&dir, "render-20261126-183000.png", b"PNG!", 1_000);
        gravar_metadados_em(
            &dir,
            "render-20261126-183000.png",
            metadados_de_teste("ignorado.png"),
        )
        .expect("grava");

        let lido = ler_metadados_em(&dir, "render-20261126-183000.png")
            .expect("lê")
            .expect("existe");
        assert_eq!(
            lido.imagem, "render-20261126-183000.png",
            "host fixa o nome real"
        );
        assert_eq!(lido.formato, "png");
        assert_eq!(
            lido.resolucao,
            MetaResolucao {
                largura: 3840,
                altura: 2160
            }
        );
        assert_eq!(
            lido.camera.position,
            MetaVetor {
                x: 1.5,
                y: -2.25,
                z: 1.6
            }
        );
        assert_eq!(lido.camera.fov_y, 0.5235987755982988);
        assert_eq!(lido.atmosfera.date, "2026-11-26");
        assert_eq!(lido.atmosfera.time_of_day, 18.5);
        assert_eq!(lido.atmosfera.latitude, -23.55);
        assert_eq!(lido.nuvens.base_height, 1200.0);
        assert_eq!(lido.qualidade.samples, 64);
        assert!(lido.qualidade.temporal_aa);
        assert_eq!(lido.vista, Some(MetaVista { slot: 3 }));
        let texto =
            std::fs::read_to_string(dir.join("render-20261126-183000.png.json")).expect("json");
        assert!(texto.contains("\"temporalAA\": true"), "{texto}");
        assert!(texto.contains("\"trueNorthOffset\": 12.0"), "{texto}");

        // JSON corrompido não derruba a listagem nem o "Refazer": vira `None`.
        std::fs::write(dir.join("render-20261126-183000.png.json"), b"{quebrado")
            .expect("corrompe");
        assert_eq!(
            ler_metadados_em(&dir, "render-20261126-183000.png").expect("tolerante"),
            None
        );
        let lista = listar_capturas_em(&dir).expect("lista");
        assert_eq!(lista[0].metadados, None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn listagem_ordenada_traz_metadados_da_imagem() {
        let dir = pasta_temporaria("w35b-lista-meta");
        gravar_captura(&dir, "a.png", b"a", 1_000);
        gravar_captura(&dir, "b.png", b"b", 2_000);
        gravar_metadados_em(&dir, "b.png", metadados_de_teste("b.png")).expect("grava b");
        let lista = listar_capturas_em(&dir).expect("lista");
        let nomes: Vec<&str> = lista.iter().map(|c| c.nome.as_str()).collect();
        assert_eq!(nomes, vec!["b.png", "a.png"]);
        assert_eq!(
            lista[0].metadados.as_ref().map(|m| m.imagem.as_str()),
            Some("b.png")
        );
        assert_eq!(lista[1].metadados, None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn salvar_como_usa_a_ultima_pasta_quando_ela_ainda_existe() {
        let raiz = pasta_temporaria("w35b-salvar");
        let ultima = raiz.join("Escolhida");
        let projeto = raiz.join("Projeto");
        std::fs::create_dir_all(&ultima).expect("ultima");
        std::fs::create_dir_all(&projeto).expect("projeto");
        assert_eq!(
            pasta_inicial_salvar(Some(ultima.to_str().expect("utf-8")), Some(&projeto)),
            Some(ultima.clone())
        );
        // Última pasta apagada: cai na pasta de capturas do projeto.
        assert_eq!(
            pasta_inicial_salvar(Some("/nao/existe/mais"), Some(&projeto)),
            Some(projeto.clone())
        );
        // Sem preferência e sem projeto: sem pasta inicial (o diálogo abre onde o sistema quiser).
        assert_eq!(pasta_inicial_salvar(None, None), None);
        let _ = std::fs::remove_dir_all(&raiz);
    }

    #[test]
    fn mover_capturas_do_padrao_leva_imagem_e_metadados_sem_sobrescrever() {
        let origem = pasta_temporaria("w35b-mover-origem");
        let destino = pasta_temporaria("w35b-mover-destino");
        gravar_captura(&origem, "a.png", b"a", 1_000);
        gravar_metadados_em(&origem, "a.png", metadados_de_teste("a.png")).expect("meta");
        gravar_captura(&origem, "b.png", b"b", 2_000);
        gravar_captura(&destino, "b.png", b"antigo", 500);
        assert_eq!(mover_capturas_entre(&origem, &destino).expect("move"), 2);
        assert!(destino.join("a.png").is_file());
        assert!(destino.join("a.png.json").is_file());
        assert_eq!(
            std::fs::read(destino.join("a.png")).expect("a"),
            b"a".to_vec()
        );
        assert_eq!(
            std::fs::read(destino.join("b.png")).expect("b antigo"),
            b"antigo".to_vec()
        );
        assert_eq!(
            std::fs::read(destino.join("b-2.png")).expect("b novo"),
            b"b".to_vec()
        );
        let meta = ler_metadados_em(&destino, "a.png")
            .expect("lê")
            .expect("existe");
        assert_eq!(meta.imagem, "a.png");
        assert!(!origem.join("a.png").exists());
        let _ = std::fs::remove_dir_all(&origem);
        let _ = std::fs::remove_dir_all(&destino);
    }

    fn criar_png_rgb(largura: u32, altura: u32) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut out, largura, altura);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().expect("cabeçalho png");
            let pixels = vec![180_u8; usize::try_from(largura * altura * 4).expect("pixels")];
            writer.write_image_data(&pixels).expect("pixels png");
        }
        out
    }

    #[test]
    fn listagem_de_100_pngs_le_dimensoes_ihdr_e_gera_miniaturas_em_thumbs() {
        let dir = pasta_temporaria("estabilidade-100-thumbs");
        let png_bytes = criar_png_rgb(640, 360);
        for i in 0..100_u32 {
            gravar_captura(
                &dir,
                &format!("cap_{i:03}.png"),
                &png_bytes,
                1_000 + u64::from(i),
            );
        }

        let lista = listar_capturas_em(&dir).expect("lista 100");
        assert_eq!(lista.len(), 100);
        assert_eq!(lista[0].largura, Some(640));
        assert_eq!(lista[0].altura, Some(360));
        assert!(!lista[0].tem_miniatura);

        let thumb = ler_ou_gerar_miniatura_em(&dir, "cap_099.png").expect("gera miniatura");
        assert!(dir.join(THUMB_DIR).join("cap_099.png").is_file());
        let (tw, th) =
            ler_dimensoes_ihdr_png(&dir.join(THUMB_DIR).join("cap_099.png")).expect("ihdr thumb");
        assert_eq!(tw, 256);
        assert_eq!(th, 144);
        assert_eq!(
            ler_ou_gerar_miniatura_em(&dir, "cap_099.png").expect("reusa cache"),
            thumb
        );

        let geradas = gerar_miniaturas_faltantes_em(&dir, 5).expect("backfill 5");
        assert_eq!(geradas, 5);
        let lista_depois = listar_capturas_em(&dir).expect("lista depois");
        assert_eq!(lista_depois.iter().filter(|c| c.tem_miniatura).count(), 6);

        excluir_captura_em(&dir, "cap_099.png").expect("exclui captura + thumb");
        assert!(!dir.join(THUMB_DIR).join("cap_099.png").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_sidecar_ao_lado_do_executavel_nas_tres_plataformas() {
        let base = pasta_temporaria("sidecar-paths");

        // Linux / macOS: binário sem .exe ao lado do executável (`usr/bin/` ou `Contents/MacOS/`).
        let unix_dir = base.join("unix");
        std::fs::create_dir_all(&unix_dir).expect("unix dir");
        let unix_exe = unix_dir.join("hestia-desktop");
        let unix_sidecar = unix_dir.join(nome_binario_sidecar(false));
        std::fs::write(&unix_sidecar, b"").expect("unix sidecar");
        assert_eq!(
            resolver_binario_em(&unix_exe, None, false).expect("unix resolve"),
            unix_sidecar
        );

        // Windows: binário `hestia-renderer.exe` ao lado de `Hestia.exe`.
        let win_dir = base.join("win");
        std::fs::create_dir_all(&win_dir).expect("win dir");
        let win_exe = win_dir.join("Hestia.exe");
        let win_sidecar = win_dir.join(nome_binario_sidecar(true));
        std::fs::write(&win_sidecar, b"").expect("win sidecar");
        assert_eq!(
            resolver_binario_em(&win_exe, None, true).expect("win resolve"),
            win_sidecar
        );

        // Override explícito por variável tem precedência; inexistente devolve erro claro.
        let custom = base.join("custom-renderer");
        std::fs::write(&custom, b"").expect("custom");
        assert_eq!(
            resolver_binario_em(&unix_exe, Some(custom.as_os_str()), false).expect("env resolve"),
            custom
        );
        assert!(resolver_binario_em(
            &unix_exe,
            Some(std::ffi::OsStr::new("/nao-existe-hestia")),
            false
        )
        .is_err());

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn mascarar_log_remove_token_e_campos_sensiveis() {
        let token = "0123456789abcdef0123456789abcdef";
        let linha = format!(
            "conectando token={token} Authorization: Bearer segredo123 e valor solto {token} fim"
        );
        let mascarada = mascarar_log(&linha, Some(token));
        assert!(!mascarada.contains(token));
        assert!(!mascarada.contains("segredo123"));
        assert!(mascarada.contains("***"));
        assert!(mascarada.starts_with("conectando"));
        assert!(mascarada.ends_with("fim"));

        // JSON do sidecar (`{"token":"..."}`) e `password=...` também são mascarados.
        let json = mascarar_log(r#"{"token":"abc12345","password":"outro"}"#, None);
        assert_eq!(json, r#"{"token":"***","password":"***"}"#);

        // Sem token conhecido, o esquema `Bearer` isolado continua protegido.
        let bearer = mascarar_log("Bearer abc.def-123", None);
        assert_eq!(bearer, "Bearer ***");
    }

    #[test]
    fn anexar_log_cria_pasta_e_rotaciona_ao_passar_do_limite() {
        let base = pasta_temporaria("render-log");
        let caminho = caminho_log_em(&base);
        let pasta_logs = caminho.parent().expect("pasta logs").to_path_buf();
        assert!(!pasta_logs.exists());

        // A primeira linha cria `<base>/logs` e o arquivo.
        anexar_log_em(&caminho, "primeira", 20).expect("cria pasta e arquivo");
        assert!(pasta_logs.is_dir());
        assert_eq!(
            std::fs::read_to_string(&caminho).expect("lê log"),
            "primeira\n"
        );

        // 9 + 14 bytes passam de 20: o atual vira `.1` e o novo recomeça.
        anexar_log_em(&caminho, "segunda linha", 20).expect("rotaciona");
        let anterior = caminho_log_rotacionado(&caminho);
        assert_eq!(
            std::fs::read_to_string(&anterior).expect("lê .1"),
            "primeira\n"
        );
        assert_eq!(
            std::fs::read_to_string(&caminho).expect("lê novo"),
            "segunda linha\n"
        );

        // Nova rotação sobrescreve o `.1`: no máximo dois arquivos.
        anexar_log_em(&caminho, "terceira", 20).expect("rotaciona de novo");
        assert_eq!(
            std::fs::read_to_string(&anterior).expect("lê .1 novo"),
            "segunda linha\n"
        );
        assert_eq!(
            std::fs::read_to_string(&caminho).expect("lê atual"),
            "terceira\n"
        );
        let arquivos = std::fs::read_dir(&pasta_logs)
            .expect("lista logs")
            .filter_map(Result::ok)
            .filter(|entrada| entrada.path().is_file())
            .count();
        assert_eq!(arquivos, 2);

        let _ = std::fs::remove_dir_all(&base);
    }
}
