//! Cache em disco do ruído das nuvens (W41).
//!
//! A geração da forma 128³, do detalhe 32³ e do curl 128² custa ~1,8 s de CPU na primeira
//! abertura (`cloud_noise_cpu`). Depois da primeira geração os bytes exatos são gravados em
//! `$XDG_CACHE_HOME/hestia/render/cloud-noise/` (ou `~/.cache/hestia/render/cloud-noise/`) com
//! um cabeçalho de versão, tamanhos, hash dos parâmetros e hash do gerador; nas aberturas
//! seguintes o arquivo é lido e enviado direto para a GPU.
//!
//! Regras:
//! - **Falha de E/S nunca derruba**: [`load_or_generate`] devolve os campos gerados quando o
//!   arquivo falta, está truncado, é de outra versão/hash ou não pôde ser lido/gravado.
//! - **Gravação atômica**: os bytes vão para `<arquivo>.part` e só então um `rename` troca o
//!   arquivo definitivo. Uma falha remove apenas o `.part` desta pasta.
//! - **Nada fora da pasta de cache é apagado**: a única remoção possível é o `.part` ao lado do
//!   arquivo de destino.
//! - **Determinismo**: os bytes carregados são exatamente os que [`CloudNoiseFields::generate`]
//!   produz (o cabeçalho carrega o hash do payload e o teste de CPU compara os dois caminhos).
//!
//! A leitura/geração pesada roda em [`CloudNoiseJob`] (thread própria) para a prévia publicar o
//! primeiro quadro sem nuvens quando o ruído ainda não está pronto (W41 item 2).

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, TryRecvError};

use crate::cloud_noise_cpu as cpu;
use crate::cloud_noise_cpu::CloudNoiseFields;

/// Versão do formato do arquivo de cache. Mudou o layout ou a semântica dos bytes ⇒ incrementa.
// fonte: ficha W41 (2026-11-26) — primeira versão do arquivo de ruído em disco.
pub const CACHE_VERSION: u32 = 1;
/// Assinatura do arquivo (`HESTCN01`): oito bytes ASCII, sem nulo.
// fonte: ficha W41 (2026-11-26) — magic do cabeçalho de cache do ruído.
pub const CACHE_MAGIC: [u8; 8] = *b"HESTCN01";
/// Bytes do cabeçalho: magic (8) + versão (4) + forma (4) + detalhe (4) + curl (4) + hashes (32).
// fonte: ficha W41 (2026-11-26) — cabeçalho de versão/hash dos parâmetros e do gerador.
pub const HEADER_LEN: usize = 56;
/// Nome do arquivo dentro da pasta de cache.
// fonte: ficha W41 (2026-11-26) — um único arquivo com os três volumes.
pub const CACHE_FILE_NAME: &str = "cloud-noise.bin";
/// Subpasta de cache relativa à base (`$XDG_CACHE_HOME` ou `~/.cache`).
// fonte: ficha W41 (2026-11-26) — `$XDG_CACHE_HOME/hestia/render/cloud-noise/`.
pub const CACHE_DIR_PARTS: [&str; 3] = ["hestia", "render", "cloud-noise"];
/// Sufixo da gravação atômica (`.part` + `rename`).
// fonte: ficha W41 (2026-11-26) — nunca deixa arquivo parcial no nome definitivo.
pub const PART_SUFFIX: &str = ".part";

/// Bytes do volume de forma (`SHAPE_SIZE³ · 4`).
const SHAPE_BYTES: usize = cpu::SHAPE_SIZE as usize * cpu::SHAPE_SIZE as usize * cpu::SHAPE_SIZE as usize * 4;
/// Bytes do volume de detalhe (`DETAIL_SIZE³ · 4`).
const DETAIL_BYTES: usize = cpu::DETAIL_SIZE as usize * cpu::DETAIL_SIZE as usize * cpu::DETAIL_SIZE as usize * 4;
/// Bytes do volume de curl (`CURL_SIZE² · 2`).
const CURL_BYTES: usize = cpu::CURL_SIZE as usize * cpu::CURL_SIZE as usize * 2;
/// Bytes do payload de produção (8 552 448).
pub const PAYLOAD_BYTES: u64 = (SHAPE_BYTES + DETAIL_BYTES + CURL_BYTES) as u64;

/// Fonte do gerador (o mesmo arquivo que produz os bytes). Mudou a matemática ⇒ hash diferente ⇒
/// o cache antigo é regenerado.
const GENERATOR_SOURCE: &str = include_str!("cloud_noise_cpu.rs");

const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

fn fnv_push(hash: &mut u64, bytes: &[u8]) {
    for byte in bytes {
        *hash = (*hash ^ u64::from(*byte)).wrapping_mul(FNV_PRIME);
    }
}

fn fnv_u32(hash: &mut u64, value: u32) {
    fnv_push(hash, &value.to_le_bytes());
}

fn fnv_f32(hash: &mut u64, value: f32) {
    fnv_push(hash, &value.to_bits().to_le_bytes());
}

/// Hash FNV-1a dos parâmetros de geração (tamanhos, sementes, frequências, pesos, contraste,
/// épocas e o passo/slice do curl). Estável entre execuções e máquinas.
#[must_use]
pub fn params_hash() -> u64 {
    let mut hash = FNV_OFFSET;
    for value in [cpu::SHAPE_SIZE, cpu::DETAIL_SIZE, cpu::CURL_SIZE] {
        fnv_u32(&mut hash, value);
    }
    for value in cpu::SHAPE_FREQUENCIES {
        fnv_u32(&mut hash, value);
    }
    for value in cpu::SHAPE_WORLEY_WEIGHTS {
        fnv_f32(&mut hash, value);
    }
    for value in [cpu::SHAPE_WORLEY_NORM, cpu::PERLIN_CONTRAST, cpu::WORLEY_EROSION_BASE, cpu::WORLEY_EROSION_GAIN] {
        fnv_f32(&mut hash, value);
    }
    for value in cpu::DETAIL_FREQUENCIES {
        fnv_u32(&mut hash, value);
    }
    for value in [cpu::PERLIN_OCTAVES, cpu::PERLIN_BASE_PERIOD, cpu::SHAPE_SEED, cpu::DETAIL_SEED, cpu::CURL_SEED] {
        fnv_u32(&mut hash, value);
    }
    for value in [cpu::CURL_EPSILON, cpu::CURL_SLICE_Z] {
        fnv_f32(&mut hash, value);
    }
    hash
}

/// Hash do código que gera os bytes (o "shader de geração" desta implementação é o módulo Rust
/// [`crate::cloud_noise_cpu`]). Qualquer mudança no gerador invalida o cache.
#[must_use]
pub fn generator_hash() -> u64 {
    let mut hash = FNV_OFFSET;
    fnv_push(&mut hash, GENERATOR_SOURCE.as_bytes());
    hash
}

/// Cabeçalho do arquivo de cache (56 B, tudo little-endian).
///
/// | Offset | Bytes | Campo |
/// |---|---|---|
/// | 0 | 8 | magic `HESTCN01` |
/// | 8 | 4 | versão (`CACHE_VERSION`) |
/// | 12 | 4 | lado da forma |
/// | 16 | 4 | lado do detalhe |
/// | 20 | 4 | lado do curl |
/// | 24 | 8 | hash dos parâmetros |
/// | 32 | 8 | hash do gerador |
/// | 40 | 8 | bytes do payload |
/// | 48 | 8 | hash do payload (FNV-1a) |
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CloudNoiseHeader {
    pub version: u32,
    pub shape_size: u32,
    pub detail_size: u32,
    pub curl_size: u32,
    pub params_hash: u64,
    pub shader_hash: u64,
    pub payload_bytes: u64,
    pub payload_hash: u64,
}

impl CloudNoiseHeader {
    /// Cabeçalho dos três volumes de produção `(shape, detail, curl)`.
    #[must_use]
    pub fn for_production(shape: &[u8], detail: &[u8], curl: &[u8]) -> Self {
        Self {
            version: CACHE_VERSION,
            shape_size: cpu::SHAPE_SIZE,
            detail_size: cpu::DETAIL_SIZE,
            curl_size: cpu::CURL_SIZE,
            params_hash: params_hash(),
            shader_hash: generator_hash(),
            payload_bytes: (shape.len() + detail.len() + curl.len()) as u64,
            payload_hash: payload_hash(shape, detail, curl),
        }
    }

    /// Serializa o cabeçalho nos 56 bytes do formato.
    #[must_use]
    pub fn encode(&self) -> [u8; HEADER_LEN] {
        let mut bytes = [0_u8; HEADER_LEN];
        bytes[0..8].copy_from_slice(&CACHE_MAGIC);
        bytes[8..12].copy_from_slice(&self.version.to_le_bytes());
        bytes[12..16].copy_from_slice(&self.shape_size.to_le_bytes());
        bytes[16..20].copy_from_slice(&self.detail_size.to_le_bytes());
        bytes[20..24].copy_from_slice(&self.curl_size.to_le_bytes());
        bytes[24..32].copy_from_slice(&self.params_hash.to_le_bytes());
        bytes[32..40].copy_from_slice(&self.shader_hash.to_le_bytes());
        bytes[40..48].copy_from_slice(&self.payload_bytes.to_le_bytes());
        bytes[48..56].copy_from_slice(&self.payload_hash.to_le_bytes());
        bytes
    }

    /// Lê o cabeçalho; não valida versão/hashes (isso é papel de [`read_file`]).
    ///
    /// # Errors
    /// Bytes de menos para o cabeçalho, magic errado ou tamanho de payload acima do de produção.
    pub fn decode(bytes: &[u8]) -> Result<Self, CacheError> {
        if bytes.len() < HEADER_LEN {
            return Err(CacheError::Truncated {
                have: bytes.len(),
                need: HEADER_LEN,
            });
        }
        let mut magic = [0_u8; 8];
        magic.copy_from_slice(&bytes[0..8]);
        if magic != CACHE_MAGIC {
            return Err(CacheError::Magic(magic));
        }
        let read_u32 = |range: std::ops::Range<usize>| {
            let mut raw = [0_u8; 4];
            raw.copy_from_slice(&bytes[range]);
            u32::from_le_bytes(raw)
        };
        let read_u64 = |range: std::ops::Range<usize>| {
            let mut raw = [0_u8; 8];
            raw.copy_from_slice(&bytes[range]);
            u64::from_le_bytes(raw)
        };
        let header = Self {
            version: read_u32(8..12),
            shape_size: read_u32(12..16),
            detail_size: read_u32(16..20),
            curl_size: read_u32(20..24),
            params_hash: read_u64(24..32),
            shader_hash: read_u64(32..40),
            payload_bytes: read_u64(40..48),
            payload_hash: read_u64(48..56),
        };
        if header.payload_bytes > PAYLOAD_BYTES {
            return Err(CacheError::TooLarge(header.payload_bytes));
        }
        Ok(header)
    }
}

/// Hash FNV-1a dos três volumes na ordem em que são gravados (sem copiá-los para um buffer só).
#[must_use]
pub fn payload_hash(shape: &[u8], detail: &[u8], curl: &[u8]) -> u64 {
    let mut hash = FNV_OFFSET;
    fnv_push(&mut hash, shape);
    fnv_push(&mut hash, detail);
    fnv_push(&mut hash, curl);
    hash
}

/// Motivo de recusa do arquivo de cache. Os campos existem para o log de diagnóstico.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CacheError {
    /// Falha de E/S (a única ação é gerar como hoje).
    Io(String),
    /// Arquivo menor que o necessário (`have` bytes, precisava de `need`).
    Truncated { have: usize, need: usize },
    /// Assinatura diferente de [`CACHE_MAGIC`].
    Magic([u8; 8]),
    /// Versão do formato diferente de [`CACHE_VERSION`].
    Version { found: u32, expected: u32 },
    /// Tamanhos dos volumes diferentes dos de produção.
    Sizes { found: [u32; 3], expected: [u32; 3] },
    /// Parâmetros ou gerador diferentes: o arquivo é de outra versão do código.
    Stale,
    /// Payload corrompido (hash não confere).
    HashMismatch,
    /// Cabeçalho declara mais bytes que o payload de produção.
    TooLarge(u64),
}

impl std::fmt::Display for CacheError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(reason) => write!(formatter, "cache do ruído: E/S: {reason}"),
            Self::Truncated { have, need } => write!(formatter, "cache do ruído: truncado ({have} de {need} bytes)"),
            Self::Magic(found) => write!(formatter, "cache do ruído: assinatura {found:?} != {CACHE_MAGIC:?}"),
            Self::Version { found, expected } => write!(formatter, "cache do ruído: versão {found} != {expected}"),
            Self::Sizes { found, expected } => write!(formatter, "cache do ruído: tamanhos {found:?} != {expected:?}"),
            Self::Stale => write!(formatter, "cache do ruído: parâmetros/gerador mudaram"),
            Self::HashMismatch => write!(formatter, "cache do ruído: payload corrompido"),
            Self::TooLarge(bytes) => write!(formatter, "cache do ruído: payload de {bytes} bytes acima do de produção"),
        }
    }
}

impl std::error::Error for CacheError {}

/// Pasta de cache a partir de `$XDG_CACHE_HOME` e `$HOME` (pura, testável).
///
/// `xdg` só vale absoluto e não vazio (a especificação XDG exige caminho absoluto); senão cai em
/// `home/.cache`. Sem nenhum dos dois, devolve `None` e o chamador gera sem cache.
#[must_use]
pub fn cache_dir_from(xdg: Option<&str>, home: Option<&str>) -> Option<PathBuf> {
    let absolute = |value: Option<&str>| {
        value
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    };
    let base = absolute(xdg).or_else(|| absolute(home).map(|path| path.join(".cache")))?;
    let mut dir = base;
    for part in CACHE_DIR_PARTS {
        dir.push(part);
    }
    Some(dir)
}

/// Pasta de cache do processo (lê o ambiente uma única vez por chamada).
#[must_use]
pub fn default_cache_dir() -> Option<PathBuf> {
    cache_dir_from(std::env::var("XDG_CACHE_HOME").ok().as_deref(), std::env::var("HOME").ok().as_deref())
}

/// Caminho do arquivo de cache dentro de `dir`.
#[must_use]
pub fn cache_file(dir: &Path) -> PathBuf {
    dir.join(CACHE_FILE_NAME)
}

/// Grava os três volumes no formato do cache de forma atômica (`.part` + `rename`).
///
/// Cria só a pasta de destino. Em qualquer falha remove o `.part` desta pasta e devolve o erro; o
/// arquivo definitivo anterior (se houver) continua intacto.
///
/// # Errors
/// Tamanhos diferentes dos de produção ou falha de E/S.
pub fn write_file(path: &Path, fields: &CloudNoiseFields) -> Result<(), CacheError> {
    if fields.shape.len() != SHAPE_BYTES || fields.detail.len() != DETAIL_BYTES || fields.curl.len() != CURL_BYTES {
        return Err(CacheError::Sizes {
            found: [fields.shape.len() as u32, fields.detail.len() as u32, fields.curl.len() as u32],
            expected: [cpu::SHAPE_SIZE, cpu::DETAIL_SIZE, cpu::CURL_SIZE],
        });
    }
    let header = CloudNoiseHeader::for_production(&fields.shape, &fields.detail, &fields.curl);
    let mut part = path.as_os_str().to_owned();
    part.push(PART_SUFFIX);
    let part = PathBuf::from(part);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|error| CacheError::Io(error.to_string()))?;
        }
    }
    let result = (|| -> std::io::Result<()> {
        let mut file = fs::File::create(&part)?;
        file.write_all(&header.encode())?;
        file.write_all(&fields.shape)?;
        file.write_all(&fields.detail)?;
        file.write_all(&fields.curl)?;
        file.sync_all()?;
        fs::rename(&part, path)?;
        Ok(())
    })();
    if let Err(error) = result {
        let _ = fs::remove_file(&part);
        return Err(CacheError::Io(error.to_string()));
    }
    Ok(())
}

/// Lê e valida o arquivo de cache; devolve os três volumes na resolução de produção.
///
/// # Errors
/// Arquivo ausente/ilegível, truncado, de outra versão/hash ou corrompido.
pub fn read_file(path: &Path) -> Result<CloudNoiseFields, CacheError> {
    let data = fs::read(path).map_err(|error| CacheError::Io(error.to_string()))?;
    parse_bytes(&data)
}

/// Valida um bloco de bytes no formato do cache e devolve os três volumes.
///
/// Separado de [`read_file`] para o teste cobrir truncamento/versão/hash sem tocar no disco; a
/// leitura de arquivo chama exatamente esta função.
///
/// # Errors
/// Os mesmos motivos de [`read_file`].
pub fn parse_bytes(data: &[u8]) -> Result<CloudNoiseFields, CacheError> {
    let header = CloudNoiseHeader::decode(data)?;
    if header.version != CACHE_VERSION {
        return Err(CacheError::Version {
            found: header.version,
            expected: CACHE_VERSION,
        });
    }
    let expected_sizes = [cpu::SHAPE_SIZE, cpu::DETAIL_SIZE, cpu::CURL_SIZE];
    let found_sizes = [header.shape_size, header.detail_size, header.curl_size];
    if found_sizes != expected_sizes {
        return Err(CacheError::Sizes {
            found: found_sizes,
            expected: expected_sizes,
        });
    }
    if header.payload_bytes != PAYLOAD_BYTES {
        return Err(CacheError::Truncated {
            have: header.payload_bytes as usize,
            need: PAYLOAD_BYTES as usize,
        });
    }
    if header.params_hash != params_hash() || header.shader_hash != generator_hash() {
        return Err(CacheError::Stale);
    }
    let payload = &data[HEADER_LEN..];
    if payload.len() != PAYLOAD_BYTES as usize {
        return Err(CacheError::Truncated {
            have: payload.len(),
            need: PAYLOAD_BYTES as usize,
        });
    }
    if payload_hash(
        &payload[..SHAPE_BYTES],
        &payload[SHAPE_BYTES..SHAPE_BYTES + DETAIL_BYTES],
        &payload[SHAPE_BYTES + DETAIL_BYTES..],
    ) != header.payload_hash
    {
        return Err(CacheError::HashMismatch);
    }
    Ok(CloudNoiseFields {
        shape: payload[..SHAPE_BYTES].to_vec(),
        detail: payload[SHAPE_BYTES..SHAPE_BYTES + DETAIL_BYTES].to_vec(),
        curl: payload[SHAPE_BYTES + DETAIL_BYTES..].to_vec(),
    })
}

/// Lê o cache de `dir`; se faltar/for inválido, gera e tenta gravar (falha de E/S é ignorada).
///
/// Nunca entra em pânico por causa do arquivo: o pior caso é o custo de geração de hoje.
#[must_use]
pub fn load_or_generate(dir: Option<&Path>) -> CloudNoiseFields {
    let Some(dir) = dir else {
        return CloudNoiseFields::generate();
    };
    let path = cache_file(dir);
    if let Ok(fields) = read_file(&path) {
        return fields;
    }
    let fields = CloudNoiseFields::generate();
    let _ = write_file(&path, &fields);
    fields
}

/// Estado de uma tentativa de carregar/gerar o ruído fora do caminho do primeiro quadro.
pub enum CloudNoisePoll {
    /// A thread ainda está lendo/gerando.
    Pending,
    /// Os três volumes estão prontos.
    Ready(CloudNoiseFields),
    /// A thread caiu sem entregar os campos (o chamador gera em CPU como hoje).
    Failed,
}

/// Trabalho de carga/geração do ruído numa thread própria (W41 item 2).
///
/// A prévia consulta [`Self::poll`] a cada quadro e segue sem nuvens enquanto o resultado não
/// chega; o still usa [`Self::wait_fallback`] (a captura continua esperando as nuvens, W32).
pub struct CloudNoiseJob {
    receiver: Receiver<CloudNoiseFields>,
}

impl CloudNoiseJob {
    /// Dispara a carga/geração em segundo plano (`dir = None` desliga o cache em disco).
    #[must_use]
    pub fn spawn(dir: Option<PathBuf>) -> Self {
        let (sender, receiver) = mpsc::channel();
        #[cfg(not(target_arch = "wasm32"))]
        {
            // Se a thread não subir, o `sender` é descartado com o `Err`; o canal fecha e `poll`
            // devolve `Failed` (o chamador gera em CPU como hoje).
            let _ = std::thread::Builder::new().name("hestia-cloud-noise".to_owned()).spawn(move || {
                let fields = load_or_generate(dir.as_deref());
                let _ = sender.send(fields);
            });
        }
        #[cfg(target_arch = "wasm32")]
        {
            // Sem threads no wasm: carrega/gere já e entrega no canal (o `poll` vê `Ready`).
            let fields = load_or_generate(dir.as_deref());
            let _ = sender.send(fields);
        }
        Self { receiver }
    }

    /// Consulta sem bloquear.
    pub fn poll(&mut self) -> CloudNoisePoll {
        match self.receiver.try_recv() {
            Ok(fields) => CloudNoisePoll::Ready(fields),
            Err(TryRecvError::Empty) => CloudNoisePoll::Pending,
            Err(TryRecvError::Disconnected) => CloudNoisePoll::Failed,
        }
    }

    /// Espera o resultado (still) ou gera em CPU se a thread falhou.
    #[must_use]
    pub fn wait_fallback(self) -> CloudNoiseFields {
        self.receiver.recv().unwrap_or_else(|_| CloudNoiseFields::generate())
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicU32, Ordering};

    use super::*;

    static NEXT_DIR: AtomicU32 = AtomicU32::new(0);

    fn temporary_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hestia-w41-{name}-{}-{}", std::process::id(), NEXT_DIR.fetch_add(1, Ordering::Relaxed)));
        fs::create_dir_all(&dir).expect("pasta temporária de teste");
        dir
    }

    fn remove(dir: &Path) {
        let _ = fs::remove_dir_all(dir);
    }

    /// Motivo de recusa de um bloco de bytes (não exige `Debug`/`PartialEq` nos campos).
    fn rejection(data: &[u8]) -> CacheError {
        parse_bytes(data).err().expect("os bytes deveriam ser recusados")
    }

    /// Cabeçalho: magic, versão 1, 56 B, tamanhos literais e offsets fixos (little-endian).
    #[test]
    fn cabecalho_tem_o_formato_literal() {
        assert_eq!(CACHE_MAGIC, *b"HESTCN01");
        assert_eq!(CACHE_VERSION, 1);
        assert_eq!(HEADER_LEN, 56);
        assert_eq!(PAYLOAD_BYTES, 8_552_448);
        assert_eq!(CACHE_FILE_NAME, "cloud-noise.bin");
        assert_eq!(PART_SUFFIX, ".part");
        let fields = cpu::production_fields();
        let header = CloudNoiseHeader::for_production(&fields.shape, &fields.detail, &fields.curl);
        assert_eq!(
            (header.shape_size, header.detail_size, header.curl_size),
            (128, 32, 128),
            "lados literais dos três volumes"
        );
        assert_eq!(header.payload_bytes, 8_552_448);
        let bytes = header.encode();
        assert_eq!(&bytes[0..8], b"HESTCN01");
        assert_eq!(u32::from_le_bytes(bytes[8..12].try_into().expect("versão")), 1);
        assert_eq!(u32::from_le_bytes(bytes[12..16].try_into().expect("forma")), 128);
        assert_eq!(u32::from_le_bytes(bytes[16..20].try_into().expect("detalhe")), 32);
        assert_eq!(u32::from_le_bytes(bytes[20..24].try_into().expect("curl")), 128);
        assert_eq!(u64::from_le_bytes(bytes[40..48].try_into().expect("payload")), 8_552_448);
        assert_eq!(CloudNoiseHeader::decode(&bytes), Ok(header));
    }

    /// Gravação atômica: o arquivo definitivo aparece só no `rename`, nenhum `.part` sobra e um
    /// arquivo alheio na mesma pasta não é tocado.
    #[test]
    fn gravacao_e_atomica_e_preserva_arquivos_alheios() {
        let dir = temporary_dir("atômica");
        let path = cache_file(&dir);
        let alheio = dir.join("outro.bin");
        fs::write(&alheio, b"nao-apague").expect("arquivo alheio");
        let generated = cpu::production_fields();
        write_file(&path, generated).expect("gravação");
        assert!(path.exists());
        assert_eq!(fs::read(&alheio).expect("alheio intacto"), b"nao-apague");
        let restos: Vec<PathBuf> = fs::read_dir(&dir)
            .expect("pasta")
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .filter(|entry| entry.to_string_lossy().ends_with(PART_SUFFIX))
            .collect();
        assert!(restos.is_empty(), "sobrou arquivo parcial: {restos:?}");
        // Sobrescrever é atômico também (uma segunda geração nunca deixa o destino pela metade).
        write_file(&path, generated).expect("regeração");
        assert_eq!(fs::read_dir(&dir).expect("pasta").count(), 2);
        remove(&dir);
    }

    /// O arquivo guarda os bytes exatos: carregar devolve o mesmo conteúdo da geração (determinismo).
    #[test]
    fn carga_devolve_os_mesmos_bytes_da_geracao() {
        let dir = temporary_dir("determinismo");
        let path = cache_file(&dir);
        let generated = cpu::production_fields();
        write_file(&path, generated).expect("gravação");
        let loaded = read_file(&path).expect("leitura");
        assert_eq!(loaded.bytes(), 8_552_448);
        assert_eq!(cpu::hash_bytes(&loaded.shape), cpu::hash_bytes(&generated.shape));
        assert_eq!(cpu::hash_bytes(&loaded.detail), cpu::hash_bytes(&generated.detail));
        assert_eq!(cpu::hash_bytes(&loaded.curl), cpu::hash_bytes(&generated.curl));
        assert_eq!(loaded.shape, generated.shape);
        assert_eq!(loaded.detail, generated.detail);
        assert_eq!(loaded.curl, generated.curl);
        remove(&dir);
    }

    /// A leitura recusa truncado, versão errada, tamanho errado, hash velho e payload corrompido.
    #[test]
    fn leitura_recusa_arquivo_invalido() {
        let fields = cpu::production_fields();
        let valid = {
            let header = CloudNoiseHeader::for_production(&fields.shape, &fields.detail, &fields.curl);
            let mut bytes = header.encode().to_vec();
            bytes.extend_from_slice(&fields.shape);
            bytes.extend_from_slice(&fields.detail);
            bytes.extend_from_slice(&fields.curl);
            bytes
        };
        assert_eq!(valid.len(), HEADER_LEN + PAYLOAD_BYTES as usize);
        assert!(parse_bytes(&valid).is_ok());

        assert_eq!(rejection(&valid[..HEADER_LEN + 100]), CacheError::Truncated { have: 100, need: 8_552_448 });

        let mut wrong_version = valid.clone();
        wrong_version[8..12].copy_from_slice(&2_u32.to_le_bytes());
        assert_eq!(rejection(&wrong_version), CacheError::Version { found: 2, expected: 1 });

        let mut wrong_magic = valid.clone();
        wrong_magic[0] = b'X';
        assert_eq!(rejection(&wrong_magic), CacheError::Magic(*b"XESTCN01"));

        let mut wrong_size = valid.clone();
        wrong_size[12..16].copy_from_slice(&64_u32.to_le_bytes());
        assert_eq!(
            rejection(&wrong_size),
            CacheError::Sizes {
                found: [64, 32, 128],
                expected: [128, 32, 128]
            }
        );

        let mut stale = valid.clone();
        stale[24..32].copy_from_slice(&0_u64.to_le_bytes());
        assert_eq!(rejection(&stale), CacheError::Stale);

        let mut corrupt = valid;
        let last = corrupt.len() - 1;
        corrupt[last] ^= 0xff;
        assert_eq!(rejection(&corrupt), CacheError::HashMismatch);
    }

    /// Falha de E/S vira erro, nunca pânico (o carregador cai na geração).
    #[test]
    fn falha_de_es_devolve_erro_sem_panico() {
        let dir = temporary_dir("io");
        let blocker = dir.join("bloqueio");
        fs::write(&blocker, b"x").expect("arquivo de bloqueio");
        let path = blocker.join("sub").join(CACHE_FILE_NAME);
        assert!(matches!(write_file(&path, cpu::production_fields()), Err(CacheError::Io(_))));
        assert!(matches!(read_file(&path), Err(CacheError::Io(_))));
        remove(&dir);
    }

    /// `$XDG_CACHE_HOME` absoluto vence; vazio/relativo cai em `~/.cache`; sem nada, sem cache.
    #[test]
    fn pasta_de_cache_segue_xdg_e_home() {
        assert_eq!(
            cache_dir_from(Some("/var/cache/user"), Some("/home/ana")),
            Some(PathBuf::from("/var/cache/user/hestia/render/cloud-noise"))
        );
        assert_eq!(
            cache_dir_from(None, Some("/home/ana")),
            Some(PathBuf::from("/home/ana/.cache/hestia/render/cloud-noise"))
        );
        assert_eq!(
            cache_dir_from(Some(""), Some("/home/ana")),
            Some(PathBuf::from("/home/ana/.cache/hestia/render/cloud-noise"))
        );
        assert_eq!(
            cache_dir_from(Some("relativo"), Some("/home/ana")),
            Some(PathBuf::from("/home/ana/.cache/hestia/render/cloud-noise"))
        );
        assert_eq!(cache_dir_from(None, None), None);
        assert_eq!(cache_dir_from(Some("  "), Some("")), None);
    }
}
