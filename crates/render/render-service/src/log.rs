//! Log JSONL do sidecar nativo (`ARQUITETURA-RUST §3.6`).
//!
//! Um objeto por linha com `ts`, `level`, `target`, `span`, `msg`, `pid`, `sessionId`, `jobId` e
//! `frameId`. Rotação por tamanho: `10 MB × 5` arquivos (o atual + `.1`…`.4`), em
//! `app_log_dir/hestia-renderer/`.
//!
//! **Proibido logar** pixels, buffers de cena, conteúdo de materiais, o token e caminho absoluto
//! de projeto em telemetria. O logger não recebe o token em nenhum ponto; o caminho do arquivo de
//! token pode aparecer no evento `token_created` do stdout, nunca o valor.
//!
//! O log nunca bloqueia o renderizador: falha de escrita é absorvida (fica em [`Logger::last_error`])
//! e o `Drop` fecha o arquivo.

use std::fmt;
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::params::{LOG_ROTATE_BYTES, LOG_ROTATE_FILES};

/// Nível de log, em ordem crescente de detalhe.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Level {
    Error = 0,
    Warn = 1,
    Info = 2,
    Debug = 3,
    Trace = 4,
}

impl Level {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Level::Error => "error",
            Level::Warn => "warn",
            Level::Info => "info",
            Level::Debug => "debug",
            Level::Trace => "trace",
        }
    }

    /// Aceita rótulos isolados (`debug`) e diretivas `target=level` (usa o nível mais detalhado).
    #[must_use]
    pub fn from_directives(value: &str) -> Option<Self> {
        let mut chosen: Option<Self> = None;
        for part in value.split(',') {
            let part = part.trim();
            if part.is_empty() {
                continue;
            }
            let candidate = part.rsplit_once('=').map_or(part, |(_, level)| level);
            let level = Self::from_str(candidate).ok()?;
            chosen = Some(chosen.map_or(level, |c| c.max(level)));
        }
        chosen
    }
}

impl FromStr for Level {
    type Err = ();

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        Ok(match value.trim().to_ascii_lowercase().as_str() {
            "error" | "err" => Self::Error,
            "warn" | "warning" => Self::Warn,
            "info" => Self::Info,
            "debug" => Self::Debug,
            "trace" => Self::Trace,
            _ => return Err(()),
        })
    }
}

impl fmt::Display for Level {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

struct Inner {
    file: Option<File>,
    size: u64,
    session: Option<String>,
}

/// Logger JSONL com rotação. `path = None` desliga o arquivo (modo teste/sem permissão).
pub struct Logger {
    inner: Mutex<Inner>,
    level: Level,
    path: Option<PathBuf>,
    rotate_bytes: u64,
    keep: u8,
    pid: u32,
    last_error: Mutex<Option<String>>,
}

impl Logger {
    /// Logger desligado (útil em testes e quando não há onde gravar).
    #[must_use]
    pub fn disabled(level: Level) -> Self {
        Self {
            inner: Mutex::new(Inner {
                file: None,
                size: 0,
                session: None,
            }),
            level,
            path: None,
            rotate_bytes: LOG_ROTATE_BYTES,
            keep: LOG_ROTATE_FILES,
            pid: std::process::id(),
            last_error: Mutex::new(None),
        }
    }

    /// Abre (ou cria) o arquivo de log. Sem `--log-file`, usa o caminho padrão do usuário.
    pub fn open(path: PathBuf, level: Level) -> std::io::Result<Self> {
        if let Some(dir) = path.parent().filter(|dir| !dir.as_os_str().is_empty()) {
            std::fs::create_dir_all(dir)?;
        }
        let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        let file = open_append(&path)?;
        Ok(Self {
            inner: Mutex::new(Inner {
                file: Some(file),
                size,
                session: None,
            }),
            level,
            path: Some(path),
            rotate_bytes: LOG_ROTATE_BYTES,
            keep: LOG_ROTATE_FILES,
            pid: std::process::id(),
            last_error: Mutex::new(None),
        })
    }

    /// Variante com limites explícitos (teste de rotação sem escrever 10 MB).
    #[doc(hidden)]
    pub fn open_with_limits(path: PathBuf, level: Level, rotate_bytes: u64, keep: u8) -> std::io::Result<Self> {
        let mut logger = Self::open(path, level)?;
        logger.rotate_bytes = rotate_bytes.max(1);
        logger.keep = keep.max(1);
        Ok(logger)
    }

    /// Caminho padrão: `$XDG_STATE_HOME/hestia-renderer/sidecar.log` (Unix) ou `%APPDATA%`.
    #[must_use]
    pub fn default_path() -> Option<PathBuf> {
        if let Some(p) = std::env::var_os("HESTIA_RENDERER_LOG_FILE") {
            return Some(p.into());
        }
        let base = std::env::var_os("XDG_STATE_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/state")))?;
        Some(base.join("hestia-renderer").join("sidecar.log"))
    }

    #[must_use]
    pub fn level(&self) -> Level {
        self.level
    }

    #[must_use]
    pub fn enabled(&self, level: Level) -> bool {
        level <= self.level
    }

    #[must_use]
    pub fn path(&self) -> Option<&Path> {
        self.path.as_deref()
    }

    /// Marca a sessão atual (aparece como `sessionId` nas linhas seguintes).
    pub fn set_session(&self, session: Option<String>) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.session = session;
        }
    }

    #[must_use]
    pub fn last_error(&self) -> Option<String> {
        self.last_error.lock().ok().and_then(|mut e| e.take())
    }

    pub fn error(&self, target: &str, msg: &str) {
        self.log(Level::Error, target, msg);
    }

    pub fn warn(&self, target: &str, msg: &str) {
        self.log(Level::Warn, target, msg);
    }

    pub fn info(&self, target: &str, msg: &str) {
        self.log(Level::Info, target, msg);
    }

    pub fn debug(&self, target: &str, msg: &str) {
        self.log(Level::Debug, target, msg);
    }

    pub fn trace(&self, target: &str, msg: &str) {
        self.log(Level::Trace, target, msg);
    }

    /// Escreve uma linha JSONL. O `msg` é texto; nenhum chamador passa o token.
    pub fn log(&self, level: Level, target: &str, msg: &str) {
        if !self.enabled(level) {
            return;
        }
        let Ok(mut inner) = self.inner.lock() else {
            return;
        };
        let line = json!({
            "ts": now_ms(),
            "level": level.as_str(),
            "target": target,
            "span": Value::Null,
            "msg": msg,
            "pid": self.pid,
            "sessionId": inner.session.clone(),
            "jobId": Value::Null,
            "frameId": Value::Null,
        })
        .to_string();
        let bytes = line.len() as u64 + 1;
        if inner.size > 0 && inner.size.saturating_add(bytes) > self.rotate_bytes {
            self.rotate(&mut inner);
        }
        if let Some(file) = inner.file.as_mut() {
            if let Err(e) = file.write_all(line.as_bytes()).and_then(|()| file.write_all(b"\n")) {
                if let Ok(mut last) = self.last_error.lock() {
                    *last = Some(e.to_string());
                }
                return;
            }
            inner.size = inner.size.saturating_add(bytes);
        }
    }

    fn rotate(&self, inner: &mut Inner) {
        let Some(path) = &self.path else { return };
        inner.file = None;
        // `10 MB × 5`: atual + `.1`..`.4`; o mais antigo é descartado.
        if self.keep > 1 {
            // `keep` arquivos no total: atual + `.1`..`.{keep-1}`; o mais antigo é descartado.
            for index in (1..self.keep - 1).rev() {
                let from = rotated(path, index);
                let to = rotated(path, index + 1);
                if from.exists() {
                    let _ = std::fs::rename(&from, &to);
                }
            }
            let _ = std::fs::rename(path, rotated(path, 1));
        }
        match open_append(path) {
            Ok(file) => {
                inner.file = Some(file);
                inner.size = 0;
            }
            Err(e) => {
                if let Ok(mut last) = self.last_error.lock() {
                    *last = Some(e.to_string());
                }
            }
        }
    }
}

impl Drop for Logger {
    fn drop(&mut self) {
        if let Ok(mut inner) = self.inner.lock() {
            if let Some(file) = inner.file.as_mut() {
                let _ = file.flush();
            }
        }
    }
}

fn open_append(path: &Path) -> std::io::Result<File> {
    OpenOptions::new().create(true).append(true).open(path)
}

fn rotated(path: &Path, index: u8) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(format!(".{index}"));
    PathBuf::from(name)
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(nome: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hestia-f16-log-{nome}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn nivel_aceita_diretivas_do_rust_log() {
        assert_eq!(Level::from_directives("debug"), Some(Level::Debug));
        assert_eq!(Level::from_directives("hestia=warn"), Some(Level::Warn));
        assert_eq!(Level::from_directives("info,hestia_renderer=trace"), Some(Level::Trace));
        assert_eq!(Level::from_directives("nada"), None);
        assert!(Level::Error < Level::Info && Level::Info < Level::Trace);
    }

    #[test]
    fn linha_jsonl_tem_os_campos_da_arquitetura() {
        let dir = temp_dir("campos");
        let path = dir.join("sidecar.log");
        let logger = Logger::open(path.clone(), Level::Info).unwrap();
        logger.set_session(Some("s_1".to_owned()));
        logger.info("host", "pronto");
        logger.debug("host", "não deve aparecer");
        drop(logger);
        let text = std::fs::read_to_string(&path).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.len(), 1);
        let value: Value = serde_json::from_str(lines[0]).unwrap();
        for field in ["ts", "level", "target", "span", "msg", "pid", "sessionId", "jobId", "frameId"] {
            assert!(value.get(field).is_some(), "campo {field} ausente");
        }
        assert_eq!(value["level"], "info");
        assert_eq!(value["sessionId"], "s_1");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rotacao_padrao_e_10_mb_vezes_5() {
        assert_eq!(LOG_ROTATE_BYTES, 10 * 1024 * 1024);
        assert_eq!(LOG_ROTATE_FILES, 5);
        let logger = Logger::disabled(Level::Info);
        assert_eq!(logger.rotate_bytes, LOG_ROTATE_BYTES);
        assert_eq!(logger.keep, LOG_ROTATE_FILES);
    }

    #[test]
    fn rotacao_respeita_quantidade_e_tamanho() {
        let dir = temp_dir("rotacao");
        let path = dir.join("sidecar.log");
        let logger = Logger::open_with_limits(path.clone(), Level::Info, 256, 3).unwrap();
        for i in 0..40 {
            logger.info("host", &format!("linha {i} com algum conteúdo para girar o arquivo"));
        }
        drop(logger);
        assert!(path.exists(), "arquivo atual");
        assert!(rotated(&path, 1).exists(), ".1 existe");
        assert!(rotated(&path, 2).exists(), ".2 existe");
        assert!(!rotated(&path, 3).exists(), "só 3 arquivos são mantidos");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sem_arquivo_nao_falha() {
        let logger = Logger::disabled(Level::Info);
        logger.info("host", "sem destino");
        assert!(logger.path().is_none());
    }
}
