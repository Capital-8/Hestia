//! Ring de 3 slots em memória compartilhada (`ARQUITETURA-RUST §3.8`, `DECISOES-TECNICAS-F1 §3.5`).
//!
//! O **app cria** o segmento antes de subir o sidecar e passa o nome por `HESTIA_PREVIEW_SHM`; o
//! sidecar abre, **valida tamanho/magic/versão/`stride` antes do `mmap`** e só então mapeia
//! (`§3.5` #7). O nome em `/dev/shm` é `hestia-render-preview-<pid>-<nonce>` com permissão `0600`
//! e é removido (`unlink`) logo depois do primeiro frame publicado (`§3.5` #4).
//!
//! **Dono do `unlink` (decisão da revisão F1.9 / MÉDIO-1):** quem remove é o **escritor (sidecar)**,
//! no primeiro `publish`, e não o app. Motivo: a ponte `DV-37` permite que o sidecar crie o
//! segmento quando o app não criou; nesse caso é o único processo que sabe que o 1º frame existiu.
//! POSIX mantém válido o mapeamento de quem já anexou. A contrapartida é deliberada: **attach por
//! nome depois do 1º frame é recusado** (`Open`), então o supervisor deve anexar o leitor antes de
//! liberar a publicação (o `Sink::open` abre o leitor antes de o raster começar).
//!
//! Aqui não há `shm_open`: o segmento é um arquivo comum em `/dev/shm` com o basename do contrato.
//! Isso mantém `unlink`, `0600` e o tamanho fixo iguais aos do POSIX shm, sem `libc`/`librt` extra —
//! só `mmap`/`munmap` são declarados. Funciona em qualquer filesystem (os testes usam `/tmp`).

#![cfg(unix)]

use std::fs::{File, OpenOptions};
use std::io::Read;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{fence, AtomicBool, AtomicU64, AtomicUsize, Ordering};

use super::header::{self, begin_write_seq, end_write_seq, read_frame_meta, read_write_seq, slot_offset, Geometry, Header, SLOTS};
use super::Frame;

const PROT_READ: i32 = 1;
const PROT_WRITE: i32 = 2;
const MAP_SHARED: i32 = 1;

/// `O_NOFOLLOW` do Linux/Android (`0o400000`). Em outros Unix fica 0: o `0600` + nonce continuam
/// valendo e o symlink é registrado como pendência no relatório da F1.9 (BAIXO-1).
#[cfg(any(target_os = "linux", target_os = "android"))]
const O_NOFOLLOW: i32 = 0o400_000;
#[cfg(not(any(target_os = "linux", target_os = "android")))]
const O_NOFOLLOW: i32 = 0;

extern "C" {
    fn mmap(addr: *mut std::ffi::c_void, len: usize, prot: i32, flags: i32, fd: i32, offset: i64) -> *mut std::ffi::c_void;
    fn munmap(addr: *mut std::ffi::c_void, len: usize) -> i32;
    /// `geteuid` é seguro de declarar à mão (sem `libc`), como `mmap`/`munmap`.
    fn geteuid() -> u32;
}

/// `true` se o arquivo pertence ao usuário efetivo do processo (`§3.5` #7: nunca abrir segmento de
/// outro usuário). `0600` só protege contra *outros* usuários no disco, não contra um root/uid
/// diferente que tenha criado o arquivo com o mesmo nome.
fn dono_confere(meta: &std::fs::Metadata) -> bool {
    // SAFETY: `geteuid` não tem pré-condição e não falha.
    meta.uid() == unsafe { geteuid() }
}

/// Diretório do segmento em produção (o mesmo `/dev/shm` que o `ls` de `F1-S4` inspeciona).
pub const SHM_DIR: &str = "/dev/shm";

/// Falha do canal de memória compartilhada. O fio só conhece `shm_invalid` (`§3.5` #7); o detalhe
/// vai para o log e para `stats.preview_fallback`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShmError {
    /// Nome fora de `hestia-render-preview-<pid>-<nonce>` (nada de nome vindo de mensagem).
    BadName,
    /// Segmento já existe: o nome carrega `pid` + `nonce`, então colisão é sinal de ataque/lixo.
    Exists,
    /// `open`/`create` falhou (permissão, `noexec`, `/dev/shm` ausente).
    Open,
    /// Permissão além de `0600` (`§3.5` #7; não abrir segmento de outro usuário).
    Permission,
    /// Não é arquivo regular.
    NotAFile,
    /// Tamanho diferente de `3 × (header + stride × height)`.
    Size,
    /// Cabeçalho inválido (magic/versão/geometria/`stride`).
    Header(header::HeaderError),
    /// `mmap`/`munmap` falhou.
    Map,
    /// Frame não bate com a geometria fixa do segmento (v1: redimensionar é restart).
    GeometryMismatch,
    /// `pixels` não tem `width × 4 × height` bytes compactos.
    FrameSize,
}

impl ShmError {
    /// Motivo estável para `stats.preview_fallback`/log (`§3.5` #7).
    #[must_use]
    pub fn detail(self) -> &'static str {
        match self {
            Self::BadName => "bad_name",
            Self::Exists => "already_exists",
            Self::Open => "open_failed",
            Self::Permission => "bad_permission",
            Self::NotAFile => "not_a_file",
            Self::Size => "bad_size",
            Self::Header(error) => error.detail(),
            Self::Map => "mmap_failed",
            Self::GeometryMismatch => "geometry_mismatch",
            Self::FrameSize => "frame_size",
        }
    }
}

impl std::fmt::Display for ShmError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.detail())
    }
}

/// Segmento mapeado. O `fd` é fechado logo após o `mmap` (o mapeamento sobrevive ao `close` e ao
/// `unlink`), então o `Drop` só precisa de `munmap`.
struct Mapped {
    base: *mut u8,
    len: usize,
}

impl std::fmt::Debug for Mapped {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        // Só metadados: o endereço não ajuda no diagnóstico e não deve virar log por acidente.
        f.debug_struct("Mapped").field("len", &self.len).finish_non_exhaustive()
    }
}

// SAFETY: o mapeamento é memória do processo, válido até o `Drop`; `Mapped` não é `Clone` e só é
// compartilhado quando o dono decide (o `Sink` serializa a escrita por slot via seqlock).
unsafe impl Send for Mapped {}
unsafe impl Sync for Mapped {}

impl Mapped {
    fn slot_base(&self, slot: usize, geometry: Geometry) -> *mut u8 {
        // SAFETY: `slot_offset` fica dentro do segmento validado em `create`/`attach`.
        unsafe { self.base.add(slot_offset(geometry, slot)) }
    }
}

impl Drop for Mapped {
    fn drop(&mut self) {
        if !self.base.is_null() {
            // SAFETY: par exato do `mmap` feito em `Mapped::map`.
            unsafe {
                munmap(self.base.cast(), self.len);
            }
        }
    }
}

fn map_segment(file: &File, len: usize, writable: bool) -> Result<Mapped, ShmError> {
    use std::os::fd::AsRawFd;
    let prot = if writable { PROT_READ | PROT_WRITE } else { PROT_READ };
    // SAFETY: `len` > 0 e o `fd` é válido durante a chamada; o mapeamento é `MAP_SHARED` para o
    // outro processo ver as escritas. `off_t` é `i64` no Linux x86-64/aarch64.
    let base = unsafe { mmap(std::ptr::null_mut(), len, prot, MAP_SHARED, file.as_raw_fd(), 0) };
    if base.is_null() || base as isize == -1 {
        return Err(ShmError::Map);
    }
    Ok(Mapped { base: base.cast(), len })
}

/// Caminho do segmento: `<dir>/<nome>`. O nome em si é validado por `host::shm_name_valido`.
#[must_use]
pub fn caminho(dir: &Path, name: &str) -> PathBuf {
    dir.join(name)
}

/// Tamanho do arquivo conferido contra o esperado (`§3.5` #7): rejeita **antes** do `mmap`.
fn confere_tamanho(len: u64, geometry: Geometry) -> Result<(), ShmError> {
    if usize::try_from(len).ok() != Some(geometry.segment_bytes()) {
        return Err(ShmError::Size);
    }
    Ok(())
}

/// Lê e valida o primeiro cabeçalho, sem mapear o segmento inteiro.
fn ler_cabecalho(file: &mut File) -> Result<Header, ShmError> {
    let mut bytes = [0u8; header::HEADER_BYTES];
    file.read_exact(&mut bytes).map_err(|_| ShmError::Size)?;
    Header::decode(&bytes).map_err(ShmError::Header)
}

/// Geometria de um segmento já criado pelo app, **sem mapear**: só o cabeçalho de 256 bytes.
///
/// Mesmas checagens do [`ShmWriter::attach_in`] antes do `mmap` (nome, `0600` exato, dono, arquivo
/// regular, magic/versão/`stride` e tamanho do segmento). `None` = sem segmento válido; quem chama
/// cai no teto do perfil. Serve para o `hello` anunciar a geometria real da exibição (W33a).
#[must_use]
pub fn geometry_of(dir: &Path, name: &str) -> Option<Geometry> {
    if !caminho_valido(name) {
        return None;
    }
    let path = caminho(dir, name);
    let mut file = OpenOptions::new().read(true).custom_flags(O_NOFOLLOW).open(&path).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.mode() & 0o777 != 0o600 || !dono_confere(&meta) {
        return None;
    }
    let header = ler_cabecalho(&mut file).ok()?;
    confere_tamanho(meta.len(), header.geometry).ok()?;
    Some(header.geometry)
}

/// Lado escritor do segmento (sidecar/render). Um escritor por segmento.
#[derive(Debug)]
pub struct ShmWriter {
    path: PathBuf,
    mapping: Mapped,
    geometry: Geometry,
    /// Próximo slot (round-robin); o leitor escolhe pelo maior `frameId` (*latest-wins*).
    next_slot: AtomicUsize,
    /// `true` depois do `unlink` do primeiro frame (`§3.5` #4).
    unlinked: AtomicBool,
    published: AtomicU64,
}

impl ShmWriter {
    /// Cria o segmento em `/dev/shm` com `0600` e o tamanho fixo da sessão.
    pub fn create(name: &str, geometry: Geometry) -> Result<Self, ShmError> {
        Self::create_in(Path::new(SHM_DIR), name, geometry)
    }

    /// Variante com diretório explícito (testes usam `/tmp`; não é um caminho de produção).
    pub fn create_in(dir: &Path, name: &str, geometry: Geometry) -> Result<Self, ShmError> {
        if !caminho_valido(name) {
            return Err(ShmError::BadName);
        }
        geometry.validate().map_err(ShmError::Header)?;
        let path = caminho(dir, name);
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&path)
            .map_err(|e| match e.kind() {
                std::io::ErrorKind::AlreadyExists => ShmError::Exists,
                _ => ShmError::Open,
            })?;
        // `mode` já pede `0600`; o `set_permissions` garante o valor mesmo com `umask` exótico.
        if file.set_permissions(std::fs::Permissions::from_mode(0o600)).is_err() {
            let _ = std::fs::remove_file(&path);
            return Err(ShmError::Permission);
        }
        if file.set_len(geometry.segment_bytes() as u64).is_err() {
            let _ = std::fs::remove_file(&path);
            return Err(ShmError::Size);
        }
        let mapping = match map_segment(&file, geometry.segment_bytes(), true) {
            Ok(mapping) => mapping,
            Err(error) => {
                let _ = std::fs::remove_file(&path);
                return Err(error);
            }
        };
        drop(file);
        // Cabeçalho estático de cada slot; `frameId` começa em 0 (nenhum frame publicado).
        for slot in 0..SLOTS as usize {
            // SAFETY: mapeamento recém-criado, ninguém lê ainda, slot dentro do segmento.
            unsafe { header::init_slot(mapping.slot_base(slot, geometry), &Header::new(geometry)) };
        }
        Ok(Self {
            path,
            mapping,
            geometry,
            next_slot: AtomicUsize::new(0),
            unlinked: AtomicBool::new(false),
            published: AtomicU64::new(0),
        })
    }

    /// Abre um segmento **já criado pelo app** e publica nele (`ARQUITETURA-RUST §3.8`).
    ///
    /// A validação é a mesma do leitor (magic/versão/`stride`/tamanho/`0600`) e acontece antes do
    /// `mmap`; `create` só existe para quando não há criador do lado do app (testes e ponte da v1).
    pub fn attach(name: &str) -> Result<Self, ShmError> {
        Self::attach_in(Path::new(SHM_DIR), name)
    }

    /// Variante com diretório explícito (testes).
    pub fn attach_in(dir: &Path, name: &str) -> Result<Self, ShmError> {
        if !caminho_valido(name) {
            return Err(ShmError::BadName);
        }
        let path = caminho(dir, name);
        let mut file = OpenOptions::new()
            .read(true)
            .write(true)
            .custom_flags(O_NOFOLLOW)
            .open(&path)
            .map_err(|_| ShmError::Open)?;
        let meta = file.metadata().map_err(|_| ShmError::Open)?;
        if !meta.is_file() {
            return Err(ShmError::NotAFile);
        }
        // `0600` **exato**: `0700`/`0640` também expõem o segmento a outro processo/usuário.
        if meta.mode() & 0o777 != 0o600 || !dono_confere(&meta) {
            return Err(ShmError::Permission);
        }
        let header = ler_cabecalho(&mut file)?;
        confere_tamanho(meta.len(), header.geometry)?;
        let mapping = map_segment(&file, header.geometry.segment_bytes(), true)?;
        drop(file);
        // Retoma a numeração se o segmento já tinha frames (sidecar reiniciado no mesmo nome).
        let mut maior = 0u64;
        for slot in 0..SLOTS as usize {
            // SAFETY: mapeamento validado; só leituras voláteis antes de qualquer escrita nossa.
            let (frame_id, _, _) = unsafe { read_frame_meta(mapping.slot_base(slot, header.geometry)) };
            maior = maior.max(frame_id);
        }
        Ok(Self {
            path,
            geometry: header.geometry,
            mapping,
            next_slot: AtomicUsize::new(usize::try_from(maior).unwrap_or(0) % SLOTS as usize),
            unlinked: AtomicBool::new(false),
            published: AtomicU64::new(maior),
        })
    }

    #[must_use]
    pub fn geometry(&self) -> Geometry {
        self.geometry
    }

    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    #[must_use]
    pub fn published(&self) -> u64 {
        self.published.load(Ordering::Acquire)
    }

    /// `true` depois do `unlink` do primeiro frame.
    #[must_use]
    pub fn unlinked(&self) -> bool {
        self.unlinked.load(Ordering::Acquire)
    }

    /// Publica um frame no próximo slot do ring e devolve o `frameId`.
    ///
    /// O **escritor** remove o nome **depois** do primeiro frame publicado (`§3.5` #4; dono
    /// decidido em MÉDIO-1): o mapeamento continua válido, leitores já anexados seguem lendo e não
    /// sobra segmento órfão em `/dev/shm`. Attach por nome depois deste ponto é recusado por
    /// desenho (o leitor deve anexar antes do raster começar).
    pub fn publish(&self, frame: &Frame<'_>, timestamp_ns: u64) -> Result<u64, ShmError> {
        if frame.geometry() != self.geometry {
            return Err(ShmError::GeometryMismatch);
        }
        if frame.pixels.len() != self.geometry.tight_bytes() {
            return Err(ShmError::FrameSize);
        }
        let slot = self.next_slot.fetch_add(1, Ordering::Relaxed) % SLOTS as usize;
        let base = self.mapping.slot_base(slot, self.geometry);
        let frame_id = self.published.load(Ordering::Relaxed).saturating_add(1);
        let width = self.geometry.width as usize;
        let stride = self.geometry.stride() as usize;
        let payload = self.geometry.payload_bytes();

        // SAFETY: `base` é o início de um slot do segmento mapeado; o escritor é único e o
        // seqlock é o que protege o leitor (`§3.5` #5).
        unsafe {
            let seq = begin_write_seq(base);
            let dst = base.add(header::HEADER_BYTES);
            if stride == width * 4 {
                std::ptr::copy_nonoverlapping(frame.pixels.as_ptr(), dst, payload);
            } else {
                for row in 0..self.geometry.height as usize {
                    std::ptr::copy_nonoverlapping(frame.pixels.as_ptr().add(row * width * 4), dst.add(row * stride), width * 4);
                }
            }
            header::write_frame_meta(base, frame_id, timestamp_ns, 0);
            end_write_seq(base, seq);
        }

        self.published.store(frame_id, Ordering::Release);
        if !self.unlinked.swap(true, Ordering::AcqRel) {
            // ENOENT é esperado se outro processo (o app) já fez o unlink.
            let _ = std::fs::remove_file(&self.path);
        }
        Ok(frame_id)
    }
}

impl Drop for ShmWriter {
    fn drop(&mut self) {
        // Sessão que fechou antes do primeiro frame: limpa o nome. Depois do unlink, é no-op.
        if !self.unlinked.load(Ordering::Acquire) {
            let _ = std::fs::remove_file(&self.path);
        }
    }
}

/// Remove segmentos de prévia cujo `pid` do nome não existe mais (BAIXO-2: `SIGKILL` antes do
/// 1º frame; o `unlink`/`Drop` nunca rodou). Só Linux: a liveness vem de `/proc/<pid>`.
///
/// Chamado no boot por [`crate::preview::Sink::init`]; é seguro com sidecars vivos (o pid do nome é
/// preservado) e não toca em arquivos de outro prefixo.
#[cfg(target_os = "linux")]
#[must_use]
pub fn remove_orphans_in(dir: &Path) -> usize {
    let atual = std::process::id();
    let Ok(entradas) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut removidos = 0;
    for entrada in entradas.flatten() {
        let nome = entrada.file_name();
        let Some(nome) = nome.to_str() else { continue };
        let Some(resto) = nome.strip_prefix(crate::host::PREVIEW_SHM_PREFIX) else {
            continue;
        };
        let Some((pid, nonce)) = resto.split_once('-') else { continue };
        if nonce.len() != 32 || !nonce.chars().all(|c| c.is_ascii_hexdigit()) {
            continue;
        }
        let Ok(pid) = pid.parse::<u32>() else { continue };
        if pid == atual || Path::new(&format!("/proc/{pid}")).exists() {
            continue;
        }
        if std::fs::remove_file(entrada.path()).is_ok() {
            removidos += 1;
        }
    }
    removidos
}

#[cfg(not(target_os = "linux"))]
#[must_use]
pub fn remove_orphans_in(_dir: &Path) -> usize {
    0
}

/// Remove órfãos do diretório de produção (`/dev/shm`).
#[cfg(target_os = "linux")]
#[must_use]
pub fn remove_orphans() -> usize {
    remove_orphans_in(Path::new(SHM_DIR))
}

#[cfg(not(target_os = "linux"))]
#[must_use]
pub fn remove_orphans() -> usize {
    0
}

/// Contadores do leitor (o `preview_tearing` de `stats` é o `tearing` daqui).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ReaderStats {
    /// Frames **perdidos**: as duas passadas do seqlock rasgaram (o que a UI sente).
    pub tearing: u64,
    /// Passadas do seqlock que detectaram `writeSeq` mudado durante a cópia — inclusive as que
    /// foram **recuperadas** na segunda passada. `tearing == 0` com `torn_attempts > 0` significa
    /// contenção real do canal sem frame perdido (MÉDIO-5).
    pub torn_attempts: u64,
    /// Leituras que encontraram um slot com `writeSeq` ímpar (escritor ativo), sem rasgo.
    pub busy: u64,
    /// Leituras que devolveram frame.
    pub frames: u64,
}

/// O que uma leitura devolveu.
#[derive(Debug, Clone, Copy, Default)]
pub struct ReadOutcome {
    pub header: Option<Header>,
    /// `true` quando o seqlock detectou escrita concorrente (incrementa `preview_tearing`).
    pub torn: bool,
}

/// Lado leitor do segmento (app/Tauri). Só mapeia depois de validar o cabeçalho.
#[derive(Debug)]
pub struct ShmReader {
    mapping: Mapped,
    geometry: Geometry,
    tearing: AtomicU64,
    torn_attempts: AtomicU64,
    busy: AtomicU64,
    frames: AtomicU64,
}

impl ShmReader {
    /// Abre e valida o segmento; qualquer divergência é `shm_invalid` **antes** do `mmap`.
    pub fn attach(name: &str) -> Result<Self, ShmError> {
        Self::attach_in(Path::new(SHM_DIR), name)
    }

    /// Variante com diretório explícito (testes).
    pub fn attach_in(dir: &Path, name: &str) -> Result<Self, ShmError> {
        if !caminho_valido(name) {
            return Err(ShmError::BadName);
        }
        let path = caminho(dir, name);
        // `O_NOFOLLOW` fecha symlink; o `uid` do arquivo tem de ser o do processo (BAIXO-1).
        let mut file = OpenOptions::new().read(true).custom_flags(O_NOFOLLOW).open(&path).map_err(|_| ShmError::Open)?;
        let meta = file.metadata().map_err(|_| ShmError::Open)?;
        if !meta.is_file() {
            return Err(ShmError::NotAFile);
        }
        // `§3.5` #7: `0600`/DACL só-dono. `0700` não é "mais restrito" para o contrato: o modo
        // esperado é 0600 exato, e o dono tem de ser este uid.
        if meta.mode() & 0o777 != 0o600 || !dono_confere(&meta) {
            return Err(ShmError::Permission);
        }
        let header = ler_cabecalho(&mut file)?;
        confere_tamanho(meta.len(), header.geometry)?;
        let mapping = map_segment(&file, header.geometry.segment_bytes(), false)?;
        drop(file);
        Ok(Self {
            mapping,
            geometry: header.geometry,
            tearing: AtomicU64::new(0),
            torn_attempts: AtomicU64::new(0),
            busy: AtomicU64::new(0),
            frames: AtomicU64::new(0),
        })
    }

    #[must_use]
    pub fn geometry(&self) -> Geometry {
        self.geometry
    }

    #[must_use]
    pub fn stats(&self) -> ReaderStats {
        ReaderStats {
            tearing: self.tearing.load(Ordering::Acquire),
            torn_attempts: self.torn_attempts.load(Ordering::Acquire),
            busy: self.busy.load(Ordering::Acquire),
            frames: self.frames.load(Ordering::Acquire),
        }
    }

    /// Cabeçalho do frame mais novo **sem copiar pixels** (`frameId`/`timestampNs`).
    ///
    /// É o que o comando Tauri usa para decidir se vale a pena copiar: ler três cabeçalhos custa
    /// dezenas de nanossegundos; copiar 8 MiB a cada `requestAnimationFrame` custaria um núcleo.
    pub fn peek(&self) -> Option<Header> {
        self.peek_latest_slot().map(|(_, header)| header)
    }

    /// Varre os três slots e devolve `(slot, header)` do maior `frameId` estável.
    fn peek_latest_slot(&self) -> Option<(usize, Header)> {
        let mut best: Option<(usize, Header)> = None;
        for slot in 0..SLOTS as usize {
            let base = self.mapping.slot_base(slot, self.geometry);
            // SAFETY: slot dentro do mapeamento validado; só leituras voláteis.
            let seq1 = unsafe { read_write_seq(base) };
            if seq1 & 1 == 1 {
                self.busy.fetch_add(1, Ordering::Relaxed);
                continue;
            }
            // `Acquire` entre o marcador e os metadados: em aarch64 os campos não podem ser
            // lidos antes do `writeSeq` par (MÉDIO-4).
            fence(Ordering::Acquire);
            // SAFETY: idem.
            let meta = unsafe { read_frame_meta(base) };
            // `Acquire` antes do segundo marcador: os metadados têm de estar lidos para a
            // comparação `seq1 == seq2` valer.
            fence(Ordering::Acquire);
            // SAFETY: idem.
            let seq2 = unsafe { read_write_seq(base) };
            if seq1 != seq2 || seq2 & 1 == 1 {
                // Slot em escrita neste instante: não é frame rasgado (nada foi copiado), é o
                // escritor trabalhando. Só a mudança **durante a cópia** conta em `preview_tearing`.
                self.busy.fetch_add(1, Ordering::Relaxed);
                continue;
            }
            // `frameId == 0` é o cabeçalho recém-criado: nenhum frame publicado ainda.
            if meta.0 == 0 {
                continue;
            }
            let header = Header {
                geometry: self.geometry,
                frame_id: meta.0,
                timestamp_ns: meta.1,
                flags: meta.2,
                write_seq: seq2,
            };
            if best.as_ref().is_none_or(|(_, atual)| header.frame_id > atual.frame_id) {
                best = Some((slot, header));
            }
        }
        best
    }

    /// Lê o frame de maior `frameId` para `out` (pixels compactos, `width × 4 × height`).
    ///
    /// *Latest-wins*: não há fila nem `ack`; se o slot mais novo for sobrescrito durante a cópia,
    /// a leitura é descartada e o contador `tearing` sobe (`§3.5` #5). Para evitar cópia inútil,
    /// chame [`Self::peek`] antes e só copie quando o `frameId` mudou.
    pub fn read_into(&self, out: &mut Vec<u8>) -> ReadOutcome {
        // Seqlock com **uma** nova tentativa: se o escritor começou a reescrever o slot durante a
        // cópia, o frame não foi entregue e outra passagem quase sempre o recupera no mesmo poll.
        // `preview_tearing` conta só o frame que ficou **perdido** (duas passagens rasgadas), que é
        // o que a UI sente (`§3.5` #5).
        for _ in 0..2 {
            match self.copiar_ultimo(out) {
                Ok(Some(header)) => {
                    self.frames.fetch_add(1, Ordering::Relaxed);
                    return ReadOutcome {
                        header: Some(header),
                        torn: false,
                    };
                }
                Ok(None) => return ReadOutcome::default(),
                Err(()) => {
                    // Passada rasgada: conta mesmo quando a retentativa recupera o frame.
                    self.torn_attempts.fetch_add(1, Ordering::Relaxed);
                    continue;
                }
            }
        }
        self.tearing.fetch_add(1, Ordering::Relaxed);
        ReadOutcome { header: None, torn: true }
    }

    /// Uma passagem do seqlock: `Ok(None)` = nenhum frame, `Err(())` = rasgou durante a cópia.
    fn copiar_ultimo(&self, out: &mut Vec<u8>) -> Result<Option<Header>, ()> {
        let Some((slot, header)) = self.peek_latest_slot() else {
            return Ok(None);
        };
        let frame_id = header.frame_id;
        let base = self.mapping.slot_base(slot, self.geometry);
        // SAFETY: idem; segunda passagem no slot escolhido.
        let seq1 = unsafe { read_write_seq(base) };
        if seq1 & 1 == 1 {
            // Slot em escrita: não é rasgo, nada foi copiado.
            self.busy.fetch_add(1, Ordering::Relaxed);
            return Ok(None);
        }
        // `Acquire` antes de ler metadados/pixels (MÉDIO-4; em x86-64/TSO é no-op).
        fence(Ordering::Acquire);
        // SAFETY: idem.
        let (current, timestamp_ns, flags) = unsafe { read_frame_meta(base) };
        if current != frame_id {
            return Err(());
        }

        let width = self.geometry.width as usize;
        let stride = self.geometry.stride() as usize;
        let tight = self.geometry.tight_bytes();
        if out.len() != tight {
            out.resize(tight, 0);
        }
        // SAFETY: `out` tem `tight` bytes e `base + HEADER_BYTES` tem `stride × height`; a cópia
        // linha a linha respeita o padding do slot.
        unsafe {
            let src = base.add(header::HEADER_BYTES);
            if stride == width * 4 {
                std::ptr::copy_nonoverlapping(src, out.as_mut_ptr(), tight);
            } else {
                for row in 0..self.geometry.height as usize {
                    std::ptr::copy_nonoverlapping(src.add(row * stride), out.as_mut_ptr().add(row * width * 4), width * 4);
                }
            }
        }
        // `Acquire` antes do segundo marcador: a cópia dos pixels tem de terminar antes de reler o
        // `writeSeq` (MÉDIO-4). Sem isso, um núcleo aarch64 poderia validar `seq2` com pixels
        // ainda não lidos e entregar um frame misto.
        fence(Ordering::Acquire);
        // SAFETY: idem.
        let seq2 = unsafe { read_write_seq(base) };
        if seq1 != seq2 {
            // O escritor reescreveu o slot no meio da cópia: os pixels em `out` não são de um frame
            // inteiro. Quem chamou tenta de novo.
            return Err(());
        }
        Ok(Some(Header {
            geometry: self.geometry,
            frame_id,
            timestamp_ns,
            flags,
            write_seq: seq2,
        }))
    }
}

/// Nome aceito: exatamente o padrão de `ARQUITETURA-RUST §3.8`.
///
/// A validação canônica vive em [`crate::host::shm_name_valido`]; duplicá-la aqui evita que um
/// chamador futuro use o `shm` sem passar por `host`.
fn caminho_valido(name: &str) -> bool {
    let Some(rest) = name.strip_prefix("hestia-render-preview-") else {
        return false;
    };
    let Some((pid, nonce)) = rest.split_once('-') else {
        return false;
    };
    !pid.is_empty() && pid.chars().all(|c| c.is_ascii_digit()) && nonce.len() == 32 && nonce.chars().all(|c| c.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::preview::header::Geometry;

    fn dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hestia-preview-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn nome(sufixo: u32) -> String {
        format!("hestia-render-preview-{}-{:032x}", std::process::id(), sufixo)
    }

    fn pixels(geo: Geometry, seed: u8) -> Vec<u8> {
        let mut pixels = vec![0u8; geo.tight_bytes()];
        for (i, byte) in pixels.iter_mut().enumerate() {
            *byte = seed.wrapping_add((i % 251) as u8);
        }
        pixels
    }

    #[test]
    fn geometry_of_le_o_segmento_real_da_exibicao_sem_mapear() {
        let dir = dir();
        let geo = Geometry::new(1_280, 720).unwrap();
        let name = nome(20);
        let _writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        assert_eq!(geometry_of(&dir, &name), Some(geo), "o hello anuncia 1280×720, não o teto 1920×1080");
    }

    #[test]
    fn geometry_of_recusa_nome_invalido_ausente_e_permissao_larga() {
        let dir = dir();
        assert_eq!(geometry_of(&dir, "outro-nome"), None, "nome fora do contrato não abre segmento");
        assert_eq!(geometry_of(&dir, &nome(21)), None, "segmento ausente cai no teto");

        let geo = Geometry::new(640, 360).unwrap();
        let name = nome(22);
        let _writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        std::fs::set_permissions(caminho(&dir, &name), std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(geometry_of(&dir, &name), None, "permissão além de 0600 é recusada como no attach");
    }

    #[test]
    fn publica_e_le_o_ultimo_frame() {
        let dir = dir();
        let geo = Geometry::new(64, 8).unwrap();
        let name = nome(1);
        let writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        let reader = ShmReader::attach_in(&dir, &name).unwrap();
        assert_eq!(reader.geometry(), geo);

        let mut out = Vec::new();
        assert!(reader.read_into(&mut out).header.is_none(), "nenhum frame publicado ainda");

        let primeiro = pixels(geo, 3);
        let frame = Frame::new(geo, &primeiro).unwrap();
        assert_eq!(writer.publish(&frame, 10).unwrap(), 1);
        let outcome = reader.read_into(&mut out);
        let header = outcome.header.expect("frame publicado");
        assert_eq!(header.frame_id, 1);
        assert_eq!(header.timestamp_ns, 10);
        assert_eq!(out, frame.pixels);
        assert!(!outcome.torn);

        // *Latest-wins*: publica 4 frames e o leitor pega o maior `frameId`.
        for seed in 1..=4u8 {
            writer.publish(&Frame::new(geo, &pixels(geo, seed)).unwrap(), u64::from(seed)).unwrap();
        }
        let outcome = reader.read_into(&mut out);
        assert_eq!(outcome.header.unwrap().frame_id, 5);
        assert_eq!(out, pixels(geo, 4));
        assert_eq!(reader.stats().tearing, 0);
    }

    #[test]
    fn unlink_acontece_no_primeiro_frame_e_o_mapeamento_sobrevive() {
        let dir = dir();
        let geo = Geometry::new(32, 4).unwrap();
        let name = nome(2);
        let writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        let reader = ShmReader::attach_in(&dir, &name).unwrap();
        let path = caminho(&dir, &name);
        assert!(path.exists());
        writer.publish(&Frame::new(geo, &pixels(geo, 1)).unwrap(), 1).unwrap();
        assert!(!path.exists(), "unlink após o primeiro frame (§3.5 #4)");
        assert!(writer.unlinked());
        let mut out = Vec::new();
        assert_eq!(reader.read_into(&mut out).header.unwrap().frame_id, 1);
        assert_eq!(out, pixels(geo, 1));
    }

    #[test]
    fn drop_sem_frame_remove_o_nome() {
        let dir = dir();
        let geo = Geometry::new(32, 4).unwrap();
        let name = nome(3);
        let path = caminho(&dir, &name);
        {
            let _writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
            assert!(path.exists());
        }
        assert!(!path.exists(), "sessão sem frame não pode deixar segmento órfão");
    }

    #[test]
    fn stride_com_padding_e_compactado_na_leitura() {
        let dir = dir();
        // 1000 → stride 4096 (sem padding); 1001 → 4096 com 4 bytes de padding por linha.
        let geo = Geometry::new(1001, 3).unwrap();
        assert_eq!(geo.stride(), 4096);
        let name = nome(4);
        let writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        let reader = ShmReader::attach_in(&dir, &name).unwrap();
        writer.publish(&Frame::new(geo, &pixels(geo, 9)).unwrap(), 1).unwrap();
        let mut out = Vec::new();
        reader.read_into(&mut out);
        assert_eq!(out.len(), geo.tight_bytes());
        assert_eq!(out, pixels(geo, 9));
    }

    #[test]
    fn attach_recusa_antes_do_mmap() {
        let dir = dir();
        let geo = Geometry::new(32, 4).unwrap();

        // Nome fora do padrão.
        assert_eq!(ShmReader::attach_in(&dir, "outro-nome").unwrap_err(), ShmError::BadName);

        // Tamanho errado: arquivo curto com cabeçalho válido.
        let name = nome(5);
        let path = caminho(&dir, &name);
        let mut bytes = [0u8; header::HEADER_BYTES];
        Header::new(geo).encode(&mut bytes).unwrap();
        std::fs::write(&path, bytes).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        assert_eq!(ShmReader::attach_in(&dir, &name).unwrap_err(), ShmError::Size);

        // Magic errado.
        let mut ruim = bytes;
        ruim[0] = b'X';
        std::fs::write(&path, ruim).unwrap();
        assert_eq!(ShmReader::attach_in(&dir, &name).unwrap_err(), ShmError::Header(header::HeaderError::BadMagic));
        std::fs::remove_file(&path).unwrap();

        // Permissão frouxa: `0600` é obrigatório.
        let name = nome(6);
        let writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        let path = caminho(&dir, &name);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert_eq!(ShmReader::attach_in(&dir, &name).unwrap_err(), ShmError::Permission);
        // `0700` também é recusado: o contrato é 0600 exato (BAIXO-1).
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(ShmReader::attach_in(&dir, &name).unwrap_err(), ShmError::Permission);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        drop(writer);

        // Symlink com nome válido não pode redirecionar o attach para outro arquivo.
        let real = nome(9);
        let link = nome(10);
        let writer = ShmWriter::create_in(&dir, &real, geo).unwrap();
        std::os::unix::fs::symlink(caminho(&dir, &real), caminho(&dir, &link)).unwrap();
        assert_eq!(ShmReader::attach_in(&dir, &link).unwrap_err(), ShmError::Open);
        assert_eq!(ShmWriter::attach_in(&dir, &link).unwrap_err(), ShmError::Open);
        drop(writer);
    }

    #[test]
    fn attach_por_nome_depois_do_primeiro_frame_e_recusado_por_desenho() {
        // MÉDIO-1: o escritor é o dono do `unlink`; quem já anexou continua lendo, mas um attach
        // tardio por nome não encontra o segmento (o supervisor anexa antes do raster).
        let dir = dir();
        let geo = Geometry::new(32, 4).unwrap();
        let name = nome(11);
        let writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        let reader = ShmReader::attach_in(&dir, &name).unwrap();
        writer.publish(&Frame::new(geo, &pixels(geo, 5)).unwrap(), 7).unwrap();
        assert!(!caminho(&dir, &name).exists());
        assert_eq!(ShmReader::attach_in(&dir, &name).unwrap_err(), ShmError::Open);
        let mut out = Vec::new();
        let lido = reader.read_into(&mut out).header.expect("leitor anexado antes segue lendo");
        assert_eq!(lido.frame_id, 1);
        assert_eq!(out, pixels(geo, 5));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn varredura_remove_segmento_de_pid_morto_e_preserva_o_vivo() {
        // BAIXO-2: `SIGKILL` antes do 1º frame deixa o arquivo; o boot remove só o pid morto.
        let dir = dir();
        let morto = format!("hestia-render-preview-{}-{:032x}", 4_000_000_000u32, 1);
        let vivo = nome(12);
        std::fs::write(caminho(&dir, &morto), b"x").unwrap();
        std::fs::write(caminho(&dir, &vivo), b"x").unwrap();
        std::fs::write(dir.join("outro-arquivo"), b"x").unwrap();
        assert_eq!(remove_orphans_in(&dir), 1);
        assert!(!caminho(&dir, &morto).exists(), "órfão de pid morto removido");
        assert!(caminho(&dir, &vivo).exists(), "pid vivo preservado");
        assert!(dir.join("outro-arquivo").exists(), "prefixo alheio preservado");
    }

    #[test]
    fn publish_recusa_geometria_e_tamanho_diferentes() {
        let dir = dir();
        let geo = Geometry::new(32, 4).unwrap();
        let name = nome(7);
        let writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        let outro = Geometry::new(16, 4).unwrap();
        assert_eq!(
            writer.publish(&Frame::new(outro, &pixels(outro, 1)).unwrap(), 1).unwrap_err(),
            ShmError::GeometryMismatch
        );
        let curto = Frame {
            format: geo.format,
            color_space: geo.color_space,
            width: geo.width,
            height: geo.height,
            pixels: &[0u8; 8],
        };
        assert_eq!(writer.publish(&curto, 1).unwrap_err(), ShmError::FrameSize);
    }

    #[test]
    fn leitor_concorrente_nao_ve_frame_rasgado() {
        let dir = dir();
        let geo = Geometry::new(256, 64).unwrap();
        let name = nome(8);
        let writer = ShmWriter::create_in(&dir, &name, geo).unwrap();
        let reader = ShmReader::attach_in(&dir, &name).unwrap();
        let frames: Vec<Vec<u8>> = (0..8).map(|seed| pixels(geo, seed)).collect();
        let mut out = Vec::new();
        for (i, frame_pixels) in frames.iter().cycle().take(600).enumerate() {
            writer.publish(&Frame::new(geo, frame_pixels).unwrap(), i as u64).unwrap();
            reader.read_into(&mut out);
        }
        // Escritor e leitor alternados nunca se sobrepõem: nenhum rasgo.
        assert_eq!(reader.stats().tearing, 0);
        assert!(reader.stats().frames > 0);
    }
}
