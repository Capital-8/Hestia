//! Pareamento por token do host nativo (`ARQUITETURA-RUST §3.5`, `PROTOCOLO §8`).
//!
//! O token (256 bits, hexadecimal) é gerado na primeira execução e guardado num arquivo legível
//! só pelo usuário (`0600` em Unix). Ele **nunca** trafega, **nunca** vai em `argv` e **nunca** é
//! logado: cada lado prova que o conhece com HMAC-SHA256 sobre os dois nonces.
//!
//! ```text
//! prova do host   = HMAC(token, "hestia-host|"   + nonce_plugin + "|" + nonce_host)
//! prova do plugin = HMAC(token, "hestia-plugin|" + nonce_plugin + "|" + nonce_host)
//! ```
//!
//! Os nonces são base64; a mesma cadeia textual entra no cálculo dos dois lados. Este módulo não
//! abre socket e não imprime nada — o valor do token não tem `Debug` que o revele.

use std::fmt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use hmac::{Hmac, Mac};
use sha2::Sha256;

use crate::params::{AUTH_LOCK_SECONDS, AUTH_MAX_FAILURES, TOKEN_BYTES, TOKEN_FILE_MODE, TOKEN_HEX_CHARS};

type HmacSha256 = Hmac<Sha256>;

/// Falhas seguidas de autenticação que bloqueiam novas conexões.
pub const MAX_FAILURES: u32 = AUTH_MAX_FAILURES;
/// Tempo de bloqueio depois de `MAX_FAILURES` falhas seguidas, em segundos.
pub const LOCK_SECONDS: u64 = AUTH_LOCK_SECONDS;

fn bytes_aleatorios<const N: usize>() -> [u8; N] {
    let mut b = [0u8; N];
    getrandom::getrandom(&mut b).expect("o sistema não forneceu bytes aleatórios");
    b
}

/// Nonce de 16 bytes aleatórios, em base64.
#[must_use]
pub fn novo_nonce() -> String {
    STANDARD.encode(bytes_aleatorios::<16>())
}

/// Token novo: `TOKEN_BYTES` bytes aleatórios em hexadecimal (64 caracteres, 256 bits).
#[must_use]
pub fn gerar_token() -> String {
    bytes_aleatorios::<TOKEN_BYTES>().iter().map(|b| format!("{b:02x}")).collect()
}

fn mac(token: &str, rotulo: &str, nonce_plugin: &str, nonce_host: &str) -> HmacSha256 {
    let mut m = HmacSha256::new_from_slice(token.trim().as_bytes()).expect("HMAC aceita chave de qualquer tamanho");
    m.update(format!("{rotulo}|{nonce_plugin}|{nonce_host}").as_bytes());
    m
}

/// Prova (base64) de que quem fala conhece o token.
#[must_use]
pub fn prova(token: &str, rotulo: &str, nonce_plugin: &str, nonce_host: &str) -> String {
    STANDARD.encode(mac(token, rotulo, nonce_plugin, nonce_host).finalize().into_bytes())
}

/// Confere a prova recebida em tempo constante (`verify_slice` não sai no primeiro byte diferente).
#[must_use]
pub fn confere(token: &str, rotulo: &str, nonce_plugin: &str, nonce_host: &str, prova_recebida: &str) -> bool {
    let Ok(bytes) = STANDARD.decode(prova_recebida) else {
        return false;
    };
    mac(token, rotulo, nonce_plugin, nonce_host).verify_slice(&bytes).is_ok()
}

/// Bloqueio por falhas seguidas: depois de `MAX_FAILURES`, recusa novas tentativas por `LOCK_SECONDS`.
pub struct Lockout {
    failures: u32,
    locked_until: Option<Instant>,
    lock: Duration,
}

impl Default for Lockout {
    fn default() -> Self {
        Self::new(LOCK_SECONDS)
    }
}

impl Lockout {
    /// `lock_seconds` é a duração do bloqueio (o padrão é `LOCK_SECONDS`; `--lock-seconds` existe para os testes).
    #[must_use]
    pub fn new(lock_seconds: u64) -> Self {
        Self {
            failures: 0,
            locked_until: None,
            lock: Duration::from_secs(lock_seconds),
        }
    }

    #[must_use]
    pub fn is_locked(&self, now: Instant) -> bool {
        self.locked_until.is_some_and(|t| now < t)
    }

    pub fn record_failure(&mut self, now: Instant) {
        self.failures += 1;
        if self.failures >= MAX_FAILURES {
            self.locked_until = Some(now + self.lock);
            self.failures = 0;
        }
    }

    pub fn record_success(&mut self) {
        self.failures = 0;
        self.locked_until = None;
    }
}

/// Como o processo trata o token: `token = None` é o modo legado (`--no-require-token`, só desenvolvimento).
///
/// O `Debug` redige o valor: um `dbg!`, um `expect` ou um log de struct nunca imprime o token.
pub struct AuthMode {
    pub token: Option<String>,
}

impl fmt::Debug for AuthMode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AuthMode").field("token", &self.token.as_ref().map(|_| "<redigido>")).finish()
    }
}

impl AuthMode {
    #[must_use]
    pub fn token(&self) -> Option<&str> {
        self.token.as_deref()
    }
}

/// Arquivo padrão do token: `HESTIA_RENDERER_TOKEN_FILE`, ou `app_config_dir/hestia-renderer/token`.
#[must_use]
pub fn caminho_padrao() -> Option<PathBuf> {
    if let Some(p) = std::env::var_os("HESTIA_RENDERER_TOKEN_FILE") {
        return Some(p.into());
    }
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(base.join("hestia-renderer").join("token"))
}

/// Resultado de carregar o token: o texto e se ele acabou de ser criado.
///
/// `criado` é o que autoriza o evento `token_created` (só o caminho; nunca o valor).
pub struct TokenCarregado {
    pub token: String,
    pub criado: bool,
}

/// Lê o token do arquivo; se não existir, gera e grava com `0600`.
///
/// O arquivo existente precisa ter exatamente 256 bits em hexadecimal. A permissão é reaplicada a
/// cada boot e **falha de `chmod` é fail-closed**: o token não é usado (o arquivo é removido quando
/// possível) e o processo não autentica ninguém (`ARQUITETURA-RUST §3.5/§7.2 #4`).
pub fn carregar_ou_criar(path: &Path) -> Result<TokenCarregado, String> {
    carregar_ou_criar_com(path, restringe)
}

fn carregar_ou_criar_com(path: &Path, aplicar_permissoes: impl Fn(&Path) -> std::io::Result<()>) -> Result<TokenCarregado, String> {
    // A inspeção do caminho vem **antes** da leitura: um symlink/hardlink/FIFO não pode ser aberto
    // (o link esconderia outro arquivo e um FIFO bloquearia o `read_to_string`) —
    // `ARQUITETURA-RUST §3.5`.
    match std::fs::symlink_metadata(path) {
        Ok(_) => conferir_arquivo(path)?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return criar_token(path),
        Err(e) => return Err(format!("não foi possível inspecionar {}: {e}", path.display())),
    }

    let s = std::fs::read_to_string(path).map_err(|e| format!("não foi possível ler {}: {e}", path.display()))?;
    let t = s.trim().to_owned();
    if !token_valido(&t) {
        return Err(format!(
            "o token em {} não é hexadecimal de exatamente {TOKEN_HEX_CHARS} caracteres (256 bits); apague o arquivo para gerar outro",
            path.display()
        ));
    }
    // Reforça a permissão a cada boot: um `chmod` manual não sobrevive ao próximo início.
    if let Err(e) = aplicar_permissoes(path) {
        let removido = std::fs::remove_file(path).is_ok();
        return Err(format!(
            "não foi possível reaplicar 0600 em {} ({e}); o token não será usado{}",
            path.display(),
            if removido { " e o arquivo foi removido" } else { "" }
        ));
    }
    conferir_privacidade(path)?;
    Ok(TokenCarregado { token: t, criado: false })
}

/// Token de primeiro boot: cria o diretório e grava com `0600` (`create_new`).
fn criar_token(path: &Path) -> Result<TokenCarregado, String> {
    if let Some(dir) = path.parent().filter(|dir| !dir.as_os_str().is_empty()) {
        std::fs::create_dir_all(dir).map_err(|e| format!("não foi possível criar {}: {e}", dir.display()))?;
    }
    let token = gerar_token();
    grava_privado(path, &token).map_err(|e| format!("não foi possível gravar {}: {e}", path.display()))?;
    Ok(TokenCarregado { token, criado: true })
}

/// Recusa symlink/hardlink (e qualquer não-arquivo) no caminho do token (`ARQUITETURA-RUST §3.5`):
/// um link esconde um arquivo de outro dono/caminho e não pode ser autenticado.
#[cfg(unix)]
fn conferir_arquivo(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::MetadataExt;
    let meta = std::fs::symlink_metadata(path).map_err(|e| format!("não foi possível inspecionar {}: {e}", path.display()))?;
    if meta.file_type().is_symlink() {
        return Err(format!("o token em {} é um symlink; recusado", path.display()));
    }
    if !meta.file_type().is_file() {
        return Err(format!("o token em {} não é um arquivo regular; recusado", path.display()));
    }
    if meta.nlink() > 1 {
        return Err(format!("o token em {} tem hardlink ({} links); recusado", path.display(), meta.nlink()));
    }
    Ok(())
}

#[cfg(not(unix))]
fn conferir_arquivo(_path: &Path) -> Result<(), String> {
    Ok(())
}

/// Depois do `chmod`, confirma que nenhum grupo/outro consegue ler o token. Um `chmod` que retorna
/// sucesso mas não produz `0600` (FS estranho) também é fail-closed.
#[cfg(unix)]
fn conferir_privacidade(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    let mode = std::fs::metadata(path)
        .map_err(|e| format!("não foi possível reler {}: {e}", path.display()))?
        .permissions()
        .mode()
        & 0o777;
    if mode & 0o077 != 0 {
        let _ = std::fs::remove_file(path);
        return Err(format!("{} ficou com modo {mode:o}, não 0600; token recusado", path.display()));
    }
    Ok(())
}

#[cfg(not(unix))]
fn conferir_privacidade(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(unix)]
fn grava_privado(path: &Path, conteudo: &str) -> std::io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    let mut f = std::fs::OpenOptions::new().write(true).create_new(true).mode(TOKEN_FILE_MODE).open(path)?;
    f.write_all(conteudo.as_bytes())
}

#[cfg(not(unix))]
fn grava_privado(path: &Path, conteudo: &str) -> std::io::Result<()> {
    use std::io::Write;
    let mut f = std::fs::OpenOptions::new().write(true).create_new(true).open(path)?;
    f.write_all(conteudo.as_bytes())
}

/// Reaplica `0600` ao arquivo existente (Unix). Falha de permissão não impede a leitura.
#[cfg(unix)]
fn restringe(path: &Path) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(TOKEN_FILE_MODE))
}

#[cfg(not(unix))]
fn restringe(_path: &Path) -> std::io::Result<()> {
    Ok(())
}

/// Verifica se um texto parece um token hexadecimal de 256 bits.
#[must_use]
pub fn token_valido(token: &str) -> bool {
    token.len() == TOKEN_HEX_CHARS && token.chars().all(|c| c.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(nome: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hestia-f16-{nome}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn prova_certa_confere_e_errada_nao() {
        let t = gerar_token();
        let (np, nh) = (novo_nonce(), novo_nonce());
        let p = prova(&t, "hestia-host", &np, &nh);
        assert!(confere(&t, "hestia-host", &np, &nh, &p));
        assert!(!confere(&gerar_token(), "hestia-host", &np, &nh, &p), "token diferente");
        assert!(!confere(&t, "hestia-plugin", &np, &nh, &p), "rótulo diferente");
        assert!(!confere(&t, "hestia-host", &novo_nonce(), &nh, &p), "nonce do plugin diferente");
        assert!(!confere(&t, "hestia-host", &np, &novo_nonce(), &p), "nonce do host diferente");
        assert!(!confere(&t, "hestia-host", &np, &nh, "lixo!!"), "base64 inválido");
        assert!(!confere(&t, "hestia-host", &np, &nh, ""), "prova vazia");
    }

    #[test]
    fn vetor_conhecido_do_hmac_sha256() {
        // RFC 4231, caso 2, com chave "Jefe": confirma que o cálculo é HMAC-SHA256 padrão.
        let mut m = HmacSha256::new_from_slice(b"Jefe").unwrap();
        m.update(b"what do ya want for nothing?");
        let hex: String = m.finalize().into_bytes().iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(hex, "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
    }

    #[test]
    fn token_tem_256_bits_e_nonce_16_bytes() {
        let t = gerar_token();
        assert_eq!(t.len(), TOKEN_HEX_CHARS);
        assert!(token_valido(&t));
        assert_ne!(t, gerar_token());
        assert_eq!(STANDARD.decode(novo_nonce()).unwrap().len(), 16);
    }

    #[test]
    fn tres_falhas_seguidas_bloqueiam_e_sucesso_zera() {
        let t0 = Instant::now();
        let mut l = Lockout::default();
        l.record_failure(t0);
        l.record_failure(t0);
        assert!(!l.is_locked(t0));
        l.record_success();
        l.record_failure(t0);
        l.record_failure(t0);
        assert!(!l.is_locked(t0), "o sucesso zerou a contagem");
        l.record_failure(t0);
        assert!(l.is_locked(t0));
        assert!(l.is_locked(t0 + Duration::from_secs(LOCK_SECONDS - 1)));
        assert!(!l.is_locked(t0 + Duration::from_secs(LOCK_SECONDS + 1)));
    }

    #[test]
    fn token_e_criado_uma_vez_com_0600_e_relido() {
        let dir = temp_dir("token");
        let f = dir.join("sub").join("token");
        let a = carregar_ou_criar(&f).unwrap();
        assert!(a.criado);
        let b = carregar_ou_criar(&f).unwrap();
        assert!(!b.criado);
        assert_eq!(a.token, b.token);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&f).unwrap().permissions().mode() & 0o777, TOKEN_FILE_MODE);
        }
        std::fs::write(&f, "curto").unwrap();
        assert!(carregar_ou_criar(&f).is_err());
        std::fs::write(&f, "a".repeat(32)).unwrap();
        assert!(carregar_ou_criar(&f).is_err(), "128 bits não basta: o contrato pede 256");
        std::fs::write(&f, "z".repeat(64)).unwrap();
        assert!(carregar_ou_criar(&f).is_err(), "não hexadecimal");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn falha_de_chmod_e_fail_closed_e_remove_o_token() {
        let dir = temp_dir("chmod");
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("token");
        std::fs::write(&f, gerar_token()).unwrap();
        let error = carregar_ou_criar_com(&f, |_| Err(std::io::Error::from(std::io::ErrorKind::PermissionDenied)))
            .err()
            .expect("chmod falho não pode autenticar");
        assert!(error.contains("0600"), "{error}");
        assert!(!f.exists(), "token legível é removido quando não dá para restringir");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_e_hardlink_do_token_sao_recusados() {
        use std::os::unix::fs::symlink;
        let dir = temp_dir("links");
        std::fs::create_dir_all(&dir).unwrap();
        let real = dir.join("real");
        std::fs::write(&real, gerar_token()).unwrap();
        let link = dir.join("link");
        symlink(&real, &link).unwrap();
        assert!(carregar_ou_criar(&link).is_err(), "symlink não é token");
        let hard = dir.join("hard");
        std::fs::hard_link(&real, &hard).unwrap();
        assert!(carregar_ou_criar(&hard).is_err(), "hardlink não é token");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// O link é recusado **antes** de a leitura abrir o destino: um destino de diretório prova a
    /// ordem (o `read_to_string` falharia com `EISDIR`, não com "symlink").
    #[cfg(unix)]
    #[test]
    fn symlink_e_recusado_antes_de_ler_o_destino() {
        use std::os::unix::fs::symlink;
        let dir = temp_dir("link-ordem");
        std::fs::create_dir_all(&dir).unwrap();
        let alvo = dir.join("dir-alvo");
        std::fs::create_dir_all(&alvo).unwrap();
        let link = dir.join("token");
        symlink(&alvo, &link).unwrap();

        let error = carregar_ou_criar(&link).err().expect("link não é token");
        assert!(error.contains("symlink"), "a checagem de link vem antes da leitura: {error}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Diretório/FIFO no caminho do token não é lido como se fosse arquivo de token.
    #[cfg(unix)]
    #[test]
    fn arquivo_nao_regular_e_recusado_sem_leitura() {
        let dir = temp_dir("nao-regular");
        std::fs::create_dir_all(&dir).unwrap();
        let caminho = dir.join("token");
        std::fs::create_dir_all(&caminho).unwrap();

        let error = carregar_ou_criar(&caminho).err().expect("diretório não é token");
        assert!(error.contains("arquivo regular"), "{error}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn debug_do_modo_nao_mostra_o_token() {
        let token = gerar_token();
        let mode = AuthMode { token: Some(token.clone()) };
        let texto = format!("{mode:?}");
        assert!(!texto.contains(&token));
        assert!(texto.contains("redigido"));
    }
}
