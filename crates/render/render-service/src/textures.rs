//! Texturas do sidecar (F2.2b): a `SceneTexture.uri` vira bytes, os bytes viram imagem decodificada e a
//! imagem entra no `MeshUploader`, que sobe a cadeia de mips para a GPU (`render-raster/material.rs`).
//!
//! Decisões de contrato (`CONTRATO-CENA §3.5`, `§5.2`, `§7.1.1`, `PROTOCOLO §1.1`):
//! - os bytes **não** viajam no protocolo: a `uri` é relativa à raiz do projeto ou absoluta dentro de
//!   uma raiz permitida. `data:`, esquemas de rede e `..` são recusados (`is_safe_texture_uri`);
//! - as raízes vêm do host por `HESTIA_TEXTURE_ROOTS` ([`texture_roots_from_env`]); o protocolo ainda não
//!   tem campo para isso (ver relatório F2.2b). Sem raiz, nenhuma `uri` é lida;
//! - `hash` é BLAKE3 dos **bytes do arquivo**; divergência = recusa com aviso, nunca carga silenciosa.
//!   Hash que não seja hexadecimal de 64 caracteres (ETag do bucket, caminho) é *não verificável*:
//!   carrega como hoje e o host reescreve para o BLAKE3 real na ponte do app (W8);
//! - decode PNG e JPEG 8 bits (`decode_png_rgba8`, `decode_jpeg_rgba8`), com os mesmos limites de lado
//!   e de bytes; JPEG baseline/progressivo, cinza/RGB (W8);
//! - falha em qualquer etapa ⇒ o slot cai para o fator do material e vira um [`SceneWarning`]
//!   (`texture_fallback`), uma vez por par `id + hash`. Nada derruba a sessão.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError, Weak};

use render_core::limits::Limits;
use render_core::scene::{NormalConvention, SceneTexture};
use render_core::validate::{is_safe_texture_uri, SceneWarning, WarningCode};
use render_raster::texture_cpu::{apply_normal_convention, decode_jpeg_rgba8, decode_png_rgba8, decode_webp_rgba8, CpuImage, TextureError};
use render_raster::texture_disk_cache::{texture_cache_key, CachedMipChain, CachedMipLevel, CachedTexFormat, TextureDiskCache};
use render_raster::MeshUploader;

use crate::params::{TEXTURE_FILE_MAX_BYTES, TEXTURE_ROOTS_ENV};

/// Raízes de textura declaradas pelo host (`HESTIA_TEXTURE_ROOTS`). Lista vazia se a variável faltar.
#[must_use]
pub fn texture_roots_from_env() -> Vec<PathBuf> {
    std::env::var_os(TEXTURE_ROOTS_ENV)
        .map(|value| std::env::split_paths(&value).filter(|path| !path.as_os_str().is_empty()).collect())
        .unwrap_or_default()
}

/// Motivo de uma textura não carregada. A mensagem vai no aviso; nunca vira erro de sessão.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TextureLoadError {
    /// `uri` vazia, com `..`, com esquema (`data:`, `file:`, …) ou UNC.
    UriRefused(String),
    /// `uri` relativa sem nenhuma raiz configurada.
    NoRoot(String),
    /// `uri` absoluta (ou que escapa por symlink) fora das raízes permitidas.
    OutsideRoots(String),
    /// Arquivo inexistente.
    Missing(String),
    /// Arquivo maior que [`TEXTURE_FILE_MAX_BYTES`].
    FileTooLarge { bytes: u64, limit: u64 },
    /// Erro de leitura do sistema de arquivos.
    Io(String),
    /// BLAKE3 dos bytes do arquivo diferente do `hash` declarado.
    HashMismatch { declared: String, actual: String },
    /// Formato sem decoder nesta versão (PNG de 16 bits, paleta não expandida, JPEG CMYK).
    Unsupported(String),
    /// Arquivo corrompido ou não decodificável.
    Decode(String),
    /// `width`/`height` declarados diferentes do decodificado (`CONTRATO-CENA §3.5`).
    DimensionMismatch { declared: (u32, u32), decoded: (u32, u32) },
    /// Lado acima do limite do desktop (`asset_too_large`, `CONTRATO-CENA §7.1.1`).
    DimensionTooLarge { width: u32, height: u32, limit: u32 },
}

impl std::fmt::Display for TextureLoadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::UriRefused(uri) => write!(f, "uri {uri:?} recusada (esquema, .. ou vazia)"),
            Self::NoRoot(uri) => write!(f, "uri relativa {uri:?} sem raiz de textura configurada"),
            Self::OutsideRoots(uri) => write!(f, "uri {uri:?} fora das raízes de textura permitidas"),
            Self::Missing(uri) => write!(f, "arquivo {uri:?} ausente (asset_missing)"),
            Self::FileTooLarge { bytes, limit } => write!(f, "arquivo de {bytes} bytes acima do limite de {limit} bytes"),
            Self::Io(message) => write!(f, "erro de leitura: {message}"),
            Self::HashMismatch { declared, actual } => write!(f, "hash {actual} diferente do declarado {declared}"),
            Self::Unsupported(message) => write!(f, "não suportado: {message}"),
            Self::Decode(message) => write!(f, "decode falhou: {message}"),
            Self::DimensionMismatch { declared, decoded } => {
                write!(
                    f,
                    "dimensão declarada {}x{} difere da decodificada {}x{}",
                    declared.0, declared.1, decoded.0, decoded.1
                )
            }
            Self::DimensionTooLarge { width, height, limit } => write!(f, "textura {width}x{height} acima do lado máximo {limit} (asset_too_large)"),
        }
    }
}

impl std::error::Error for TextureLoadError {}

/// Resolve a `uri` para um caminho canônico dentro de uma das raízes.
///
/// Relativa: procura em todas as raízes em ordem (a primeira que existir vence). Absoluta: precisa
/// estar sob alguma raiz depois de canonicalizar, o que recusa symlink que escapa.
pub fn resolve_texture_path(roots: &[PathBuf], uri: &str) -> Result<PathBuf, TextureLoadError> {
    if !is_safe_texture_uri(uri) {
        return Err(TextureLoadError::UriRefused(uri.to_owned()));
    }
    let canonical_roots: Vec<PathBuf> = roots.iter().filter_map(|root| root.canonicalize().ok()).collect();
    if Path::new(uri).is_absolute() {
        let real = PathBuf::from(uri).canonicalize().map_err(|error| match error.kind() {
            std::io::ErrorKind::NotFound => TextureLoadError::Missing(uri.to_owned()),
            _ => TextureLoadError::Io(error.to_string()),
        })?;
        if !canonical_roots.iter().any(|root| real.starts_with(root)) {
            return Err(TextureLoadError::OutsideRoots(uri.to_owned()));
        }
        return Ok(real);
    }
    if roots.is_empty() {
        return Err(TextureLoadError::NoRoot(uri.to_owned()));
    }
    let mut last_io_err: Option<String> = None;
    for root in roots {
        match root.join(uri).canonicalize() {
            Ok(real) => {
                if canonical_roots.iter().any(|allowed| real.starts_with(allowed)) {
                    return Ok(real);
                }
                return Err(TextureLoadError::OutsideRoots(uri.to_owned()));
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => last_io_err = Some(error.to_string()),
        }
    }
    match last_io_err {
        Some(message) => Err(TextureLoadError::Io(message)),
        None => Err(TextureLoadError::Missing(uri.to_owned())),
    }
}

/// `true` se o `hash` declarado é um BLAKE3 verificável: 64 caracteres hex, com ou sem o prefixo
/// `blake3:`. ETag do bucket, caminho e hash curto são "não verificáveis" (`CONTRATO-CENA §3.5`).
#[must_use]
pub fn is_verifiable_texture_hash(hash: &str) -> bool {
    let hex = hash.strip_prefix("blake3:").unwrap_or(hash);
    hex.len() == 64 && hex.chars().all(|character| character.is_ascii_hexdigit())
}

/// Compara o hash declarado com o `blake3_tagged` calculado dos bytes, aceitando as duas formas.
fn hash_matches(declared: &str, actual: &str) -> bool {
    let declared = declared.strip_prefix("blake3:").unwrap_or(declared);
    let actual = actual.strip_prefix("blake3:").unwrap_or(actual);
    declared.eq_ignore_ascii_case(actual)
}

/// Confere o hash, decodifica e valida as dimensões de um arquivo já lido.
pub fn decode_texture_bytes(bytes: &[u8], texture: &SceneTexture) -> Result<CpuImage, TextureLoadError> {
    let actual = render_core::blake3_tagged(bytes);
    if is_verifiable_texture_hash(&texture.hash) && !hash_matches(&texture.hash, &actual) {
        return Err(TextureLoadError::HashMismatch {
            declared: texture.hash.clone(),
            actual,
        });
    }
    // PNG 8 bits (assinatura), JPEG 8 bits (FF D8 FF) e WebP (RIFF....WEBP).
    let image = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        decode_png_rgba8(bytes)
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        decode_jpeg_rgba8(bytes)
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        decode_webp_rgba8(bytes)
    } else {
        return Err(TextureLoadError::Unsupported("formato de textura não suportado (PNG, JPEG ou WebP)".to_owned()));
    }
    .map_err(|error| match error {
        TextureError::Unsupported(message) => TextureLoadError::Unsupported(message),
        other => TextureLoadError::Decode(other.to_string()),
    })?;
    if let (Some(width), Some(height)) = (texture.width, texture.height) {
        if (width, height) != (image.width, image.height) {
            return Err(TextureLoadError::DimensionMismatch {
                declared: (width, height),
                decoded: (image.width, image.height),
            });
        }
    }
    let limit = Limits::desktop().max_texture_dim;
    if image.width > limit || image.height > limit {
        return Err(TextureLoadError::DimensionTooLarge {
            width: image.width,
            height: image.height,
            limit,
        });
    }
    Ok(image)
}

/// Carrega uma textura da cena do disco: resolve, confere o tamanho, lê, confere o hash e decodifica.
pub fn load_texture(roots: &[PathBuf], texture: &SceneTexture) -> Result<CpuImage, TextureLoadError> {
    read_texture(&resolve_texture_path(roots, &texture.uri)?, texture)
}

fn read_texture(path: &Path, texture: &SceneTexture) -> Result<CpuImage, TextureLoadError> {
    let metadata = std::fs::metadata(path).map_err(|error| TextureLoadError::Io(error.to_string()))?;
    if !metadata.is_file() {
        return Err(TextureLoadError::Io(format!("{} não é arquivo", path.display())));
    }
    if metadata.len() > TEXTURE_FILE_MAX_BYTES {
        return Err(TextureLoadError::FileTooLarge {
            bytes: metadata.len(),
            limit: TEXTURE_FILE_MAX_BYTES,
        });
    }
    let bytes = std::fs::read(path).map_err(|error| TextureLoadError::Io(error.to_string()))?;
    decode_texture_bytes(&bytes, texture)
}

/// Identidade dos pixels: BLAKE3 do arquivo (hex minúsculo) e convenção de normal já aplicada.
type SharedKey = (String, NormalConvention);

/// Imagens decodificadas vivas em algum uploader do processo. O grafo da prévia e o da captura usam as
/// mesmas texturas: o segundo reaproveita os pixels em vez de ler e decodificar tudo de novo.
static SHARED_IMAGES: Mutex<BTreeMap<SharedKey, Weak<CpuImage>>> = Mutex::new(BTreeMap::new());

fn normal_conv_tag(convention: NormalConvention) -> &'static str {
    match convention {
        NormalConvention::Gl => "gl",
        NormalConvention::Dx => "dx",
    }
}

/// Como [`load_texture`], já na convenção `gl` (eixo Y para cima) e reaproveitando a imagem viva de mesmo conteúdo
/// ou o nível 0 salvo no cache em disco. Só hash verificável entra: ele foi conferido contra os bytes de quem carregou primeiro.
fn load_shared_texture(
    roots: &[PathBuf],
    disk_cache: Option<&TextureDiskCache>,
    texture: &SceneTexture,
) -> Result<(Arc<CpuImage>, Option<String>), TextureLoadError> {
    let path = resolve_texture_path(roots, &texture.uri)?;
    let key = is_verifiable_texture_hash(&texture.hash).then(|| {
        let hex = texture.hash.strip_prefix("blake3:").unwrap_or(&texture.hash);
        (hex.to_ascii_lowercase(), texture.normal_convention)
    });
    let content_key = key.as_ref().map(|(hex, conv)| format!("{hex}:{}", normal_conv_tag(*conv)));
    let declared = |image: &CpuImage| texture.width.zip(texture.height).is_none_or(|size| size == (image.width, image.height));
    let live_in = |shared: &BTreeMap<SharedKey, Weak<CpuImage>>, key: &SharedKey| shared.get(key).and_then(Weak::upgrade).filter(|image| declared(image));
    if let Some(key) = &key {
        if let Some(image) = live_in(&SHARED_IMAGES.lock().unwrap_or_else(PoisonError::into_inner), key) {
            return Ok((image, content_key));
        }
    }
    let metadata = std::fs::metadata(&path).map_err(|error| TextureLoadError::Io(error.to_string()))?;
    if !metadata.is_file() {
        return Err(TextureLoadError::Io(format!("{} não é arquivo", path.display())));
    }
    if metadata.len() > TEXTURE_FILE_MAX_BYTES {
        return Err(TextureLoadError::FileTooLarge {
            bytes: metadata.len(),
            limit: TEXTURE_FILE_MAX_BYTES,
        });
    }
    let lvl0_disk_key = content_key
        .as_deref()
        .map(|ck| texture_cache_key(ck, "lvl0", 0, CachedTexFormat::Rgba8Unorm));
    if let (Some(cache), Some(dk), Some(shared_key)) = (disk_cache, &lvl0_disk_key, &key) {
        if let Some(mut levels) = cache.load(dk).and_then(CachedMipChain::into_rgba_chain) {
            if levels.len() == 1 && declared(&levels[0]) {
                let image = Arc::new(levels.pop().expect("len == 1"));
                let mut shared = SHARED_IMAGES.lock().unwrap_or_else(PoisonError::into_inner);
                shared.retain(|_, live| live.strong_count() > 0);
                if let Some(first) = live_in(&shared, shared_key) {
                    return Ok((first, content_key));
                }
                shared.insert(shared_key.clone(), Arc::downgrade(&image));
                return Ok((image, content_key));
            }
        }
    }
    let mut image = read_texture(&path, texture)?;
    // Inversão do verde antes de qualquer mip: a cadeia é gerada no upload, depois daqui.
    apply_normal_convention(&mut image, texture.normal_convention);
    if let (Some(cache), Some(dk)) = (disk_cache, &lvl0_disk_key) {
        let cached = CachedMipChain {
            format: CachedTexFormat::Rgba8Unorm,
            levels: vec![CachedMipLevel {
                width: image.width,
                height: image.height,
                data: image.rgba.clone(),
            }],
        };
        let _ = cache.store(dk, &cached);
    }
    let image = Arc::new(image);
    if let Some(key) = key {
        let mut shared = SHARED_IMAGES.lock().unwrap_or_else(PoisonError::into_inner);
        shared.retain(|_, live| live.strong_count() > 0);
        // Outra linha de execução pode ter carregado o mesmo arquivo enquanto este era lido: vale a primeira.
        if let Some(first) = live_in(&shared, &key) {
            return Ok((first, content_key));
        }
        shared.insert(key, Arc::downgrade(&image));
    }
    Ok((image, content_key))
}

/// Mantém as texturas da cena no `MeshUploader`: carrega o que entrou ou mudou de hash, descarta o que saiu.
///
/// Uma textura só é relida quando o `hash` muda (ou as raízes mudam); uma falha não é repetida a cada
/// frame. O estado guarda o último resultado por id, em `BTreeMap` (ordem determinística).
#[derive(Debug, Default)]
pub struct TextureLoader {
    roots: Vec<PathBuf>,
    /// Último resultado por id: hash e convenção tentados e se carregou. A convenção entra na chave:
    /// mudar só `normalConvention` relê o mesmo arquivo com a inversão nova.
    attempted: BTreeMap<String, (String, NormalConvention, bool)>,
    /// Pares `id + hash` já avisados (aviso uma vez por hash, `CONTRATO-CENA §3.5`).
    warned: BTreeSet<(String, String)>,
}

impl TextureLoader {
    #[must_use]
    pub fn new(roots: Vec<PathBuf>) -> Self {
        Self {
            roots,
            attempted: BTreeMap::new(),
            warned: BTreeSet::new(),
        }
    }

    /// Troca as raízes; tudo é relido na próxima sincronização.
    pub fn set_roots(&mut self, roots: Vec<PathBuf>) {
        self.roots = roots;
        self.attempted.clear();
    }

    /// Raízes de textura atualmente configuradas.
    #[must_use]
    pub fn roots(&self) -> &[PathBuf] {
        &self.roots
    }

    /// `true` se a textura `id` está carregada com o hash `hash`.
    #[must_use]
    pub fn is_loaded(&self, id: &str, hash: &str) -> bool {
        self.attempted.get(id).is_some_and(|(attempted, _, ok)| *ok && attempted == hash)
    }

    /// Sincroniza com as texturas da cena e devolve só os avisos novos desta chamada.
    pub fn sync(&mut self, uploader: &mut MeshUploader, textures: &[SceneTexture]) -> Vec<SceneWarning> {
        let present: BTreeSet<&str> = textures.iter().map(|texture| texture.id.as_str()).collect();
        let gone: Vec<String> = self.attempted.keys().filter(|id| !present.contains(id.as_str())).cloned().collect();
        for id in gone {
            uploader.unregister_image(&id);
            self.attempted.remove(&id);
        }

        let mut warnings = Vec::new();
        // Leitura e decode em paralelo; o registro segue a ordem da cena.
        let pending: Vec<&SceneTexture> = textures
            .iter()
            .filter(|texture| {
                self.attempted
                    .get(&texture.id)
                    .is_none_or(|(hash, convention, _)| *hash != texture.hash || *convention != texture.normal_convention)
            })
            .collect();
        let disk_cache = TextureDiskCache::default_location();
        let loaded = render_core::paralelo::mapear(&pending, |texture| load_shared_texture(&self.roots, disk_cache.as_ref(), texture));
        for (texture, result) in pending.into_iter().zip(loaded) {
            match result {
                Ok((image, content_key)) => {
                    uploader.register_shared_image_with_key(&texture.id, content_key, image);
                    self.attempted
                        .insert(texture.id.clone(), (texture.hash.clone(), texture.normal_convention, true));
                }
                Err(error) => {
                    uploader.unregister_image(&texture.id);
                    self.attempted
                        .insert(texture.id.clone(), (texture.hash.clone(), texture.normal_convention, false));
                    if self.warned.insert((texture.id.clone(), texture.hash.clone())) {
                        warnings.push(SceneWarning::new(
                            WarningCode::TextureFallback,
                            "textures.uri",
                            Some(texture.id.clone()),
                            format!("{error}; o slot cai para o fator do material"),
                        ));
                    }
                }
            }
        }
        warnings
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// PNG 2×2 RGBA literal (75 bytes, IHDR 2×2 8 bits tipo 6; IDAT zlib das quatro casas).
    const CHECKER_PNG: [u8; 75] = [
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x02, 0x08,
        0x06, 0x00, 0x00, 0x00, 0x72, 0xb6, 0x0d, 0x24, 0x00, 0x00, 0x00, 0x12, 0x49, 0x44, 0x41, 0x54, 0x78, 0xda, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x42, 0x40,
        0x0c, 0x24, 0x40, 0x2c, 0x00, 0x43, 0xce, 0x07, 0xf9, 0xe9, 0x06, 0xd5, 0x19, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ];

    /// Quatro casas: vermelho, azul, azul, vermelho (checker 2×2), alfa 255; o PNG acima codifica estes bytes.
    const CHECKER: [u8; 16] = [255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255, 255, 0, 0, 255];

    /// JPEG 2×2 vermelho uniforme, 632 bytes literais (baseline 4:4:4, qualidade 95), gravado no
    /// teste sem passar pelo código de produção. O esperado é `(255,0,0,255)` por pixel, ±6/255.
    const JPEG_VERMELHO_2X2: [u8; 632] = [
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00,
        0x02, 0x01, 0x01, 0x02, 0x02, 0x04, 0x05, 0x06, 0x01, 0x01, 0x01, 0x02, 0x03, 0x06, 0x06, 0x06, 0x01, 0x01, 0x02, 0x02, 0x04, 0x06, 0x07, 0x06, 0x01,
        0x02, 0x02, 0x03, 0x05, 0x09, 0x08, 0x06, 0x02, 0x02, 0x04, 0x06, 0x07, 0x0b, 0x0a, 0x08, 0x02, 0x04, 0x06, 0x06, 0x08, 0x0a, 0x0b, 0x09, 0x05, 0x06,
        0x08, 0x09, 0x0a, 0x0c, 0x0c, 0x0a, 0x07, 0x09, 0x0a, 0x0a, 0x0b, 0x0a, 0x0a, 0x0a, 0xff, 0xdb, 0x00, 0x43, 0x01, 0x02, 0x02, 0x02, 0x05, 0x0a, 0x0a,
        0x0a, 0x0a, 0x02, 0x02, 0x03, 0x07, 0x0a, 0x0a, 0x0a, 0x0a, 0x02, 0x03, 0x06, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x05, 0x07, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a,
        0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a,
        0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0x0a, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x02, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03,
        0x11, 0x01, 0xff, 0xc4, 0x00, 0x1f, 0x00, 0x00, 0x01, 0x05, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01,
        0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0xff, 0xc4, 0x00, 0xb5, 0x10, 0x00, 0x02, 0x01, 0x03, 0x03, 0x02, 0x04, 0x03, 0x05, 0x05,
        0x04, 0x04, 0x00, 0x00, 0x01, 0x7d, 0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14,
        0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a,
        0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56,
        0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87,
        0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5,
        0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
        0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa, 0xff, 0xc4, 0x00, 0x1f, 0x01, 0x00, 0x03,
        0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a,
        0x0b, 0xff, 0xc4, 0x00, 0xb5, 0x11, 0x00, 0x02, 0x01, 0x02, 0x04, 0x04, 0x03, 0x04, 0x07, 0x05, 0x04, 0x04, 0x00, 0x01, 0x02, 0x77, 0x00, 0x01, 0x02,
        0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09,
        0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x35,
        0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66,
        0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95,
        0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
        0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
        0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa, 0xff, 0xda, 0x00, 0x0c, 0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00, 0xf8, 0xc2,
        0xbf, 0x94, 0xcf, 0xf7, 0xf8, 0xff, 0xd9,
    ];
    const JPEG_CINZA_2X2: &[u8] = include_bytes!("../../../../tests/render/fixtures/w8/projeto/textures/cinza-2x2.jpg");
    const JPEG_XADREZ_2X2_PROGRESSIVO: &[u8] = include_bytes!("../../../../tests/render/fixtures/w8/projeto/textures/xadrez-2x2-256-progressivo.jpg");

    fn texture_for(bytes: &[u8], uri: &str) -> SceneTexture {
        SceneTexture {
            id: "t_checker".to_owned(),
            mime: "image/png".to_owned(),
            hash: render_core::blake3_tagged(bytes),
            uri: uri.to_owned(),
            color_space: Default::default(),
            normal_convention: Default::default(),
            width: None,
            height: None,
        }
    }

    fn scratch_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hestia-f22b-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("pasta temporária");
        dir
    }

    #[test]
    fn decode_png_2x2_devolve_os_quatro_pixels_literais() {
        let bytes = CHECKER_PNG.to_vec();
        let texture = texture_for(&bytes, "x.png");
        let image = decode_texture_bytes(&bytes, &texture).expect("PNG 2×2");
        assert_eq!((image.width, image.height), (2, 2));
        assert_eq!(image.rgba, CHECKER.to_vec());
    }

    #[test]
    fn png_corrompido_e_erro_tratado_nao_panic() {
        let mut bytes = CHECKER_PNG.to_vec();
        bytes.truncate(20);
        let texture = texture_for(&bytes, "x.png");
        assert!(matches!(decode_texture_bytes(&bytes, &texture), Err(TextureLoadError::Decode(_))));
    }

    #[test]
    fn hash_divergente_e_recusado_com_aviso() {
        let bytes = CHECKER_PNG.to_vec();
        let mut texture = texture_for(&bytes, "x.png");
        texture.hash = format!("blake3:{}", "0".repeat(64));
        match decode_texture_bytes(&bytes, &texture) {
            Err(TextureLoadError::HashMismatch { declared, actual }) => {
                assert_eq!(declared, format!("blake3:{}", "0".repeat(64)));
                assert_eq!(actual, texture_for(&bytes, "x.png").hash);
            }
            other => panic!("esperava HashMismatch, veio {other:?}"),
        }
    }

    #[test]
    fn jpeg_2x2_decodifica_com_erro_ate_6_por_canal() {
        let texture = texture_for(&JPEG_VERMELHO_2X2, "vermelho.jpg");
        let image = decode_texture_bytes(&JPEG_VERMELHO_2X2, &texture).expect("JPEG 2×2");
        assert_eq!((image.width, image.height), (2, 2));
        for pixel in image.rgba.chunks_exact(4) {
            assert_pixel_within(pixel, [255, 0, 0, 255], 6, "vermelho");
        }
    }

    #[test]
    fn jpeg_cinza_2x2_replica_o_cinza_nos_tres_canais() {
        let texture = texture_for(JPEG_CINZA_2X2, "cinza.jpg");
        let image = decode_texture_bytes(JPEG_CINZA_2X2, &texture).expect("JPEG cinza 2×2");
        assert_eq!((image.width, image.height), (2, 2));
        for pixel in image.rgba.chunks_exact(4) {
            assert_pixel_within(pixel, [128, 128, 128, 255], 6, "cinza");
        }
    }

    #[test]
    fn jpeg_progressivo_decodifica_as_casas_do_checker() {
        let texture = texture_for(JPEG_XADREZ_2X2_PROGRESSIVO, "xadrez-progressivo.jpg");
        let image = decode_texture_bytes(JPEG_XADREZ_2X2_PROGRESSIVO, &texture).expect("JPEG progressivo 256×256");
        assert_eq!((image.width, image.height), (256, 256));
        let pixel = |x: usize, y: usize| -> [u8; 4] {
            let offset = (y * 256 + x) * 4;
            [image.rgba[offset], image.rgba[offset + 1], image.rgba[offset + 2], image.rgba[offset + 3]]
        };
        // TL vermelho, TR azul, BL azul, BR vermelho (mesma ordem do PNG de referência no quadro).
        assert_pixel_within(&pixel(64, 64), [255, 0, 0, 255], 8, "TL");
        assert_pixel_within(&pixel(192, 64), [0, 0, 255, 255], 8, "TR");
        assert_pixel_within(&pixel(64, 192), [0, 0, 255, 255], 8, "BL");
        assert_pixel_within(&pixel(192, 192), [255, 0, 0, 255], 8, "BR");
    }

    #[test]
    fn jpeg_corrompido_e_erro_de_decode_sem_panic() {
        let corrompido = &JPEG_VERMELHO_2X2[..40];
        let texture = texture_for(corrompido, "quebrado.jpg");
        assert!(matches!(decode_texture_bytes(corrompido, &texture), Err(TextureLoadError::Decode(_))));
    }

    #[test]
    fn hash_nao_blake3_e_nao_verificavel_e_carrega() {
        let mut texture = texture_for(&JPEG_VERMELHO_2X2, "vermelho.jpg");
        texture.hash = "etag-w8-vermelho".to_owned();
        assert!(!is_verifiable_texture_hash(&texture.hash));
        let image = decode_texture_bytes(&JPEG_VERMELHO_2X2, &texture).expect("hash não verificável não recusa");
        assert_eq!((image.width, image.height), (2, 2));
    }

    #[test]
    fn hash_blake3_de_64_hex_continua_verificavel_com_e_sem_prefixo() {
        assert!(is_verifiable_texture_hash(&format!("blake3:{}", "a".repeat(64))));
        assert!(is_verifiable_texture_hash(&"a".repeat(64)));
        assert!(!is_verifiable_texture_hash("a".repeat(63).as_str()));
        assert!(!is_verifiable_texture_hash("etag-w8"));
        assert!(!is_verifiable_texture_hash(&format!("blake3:{}", "z".repeat(64))));
    }

    #[test]
    fn formato_desconhecido_e_unsupported() {
        let bytes = b"isto nao e imagem";
        let texture = texture_for(bytes, "x.bin");
        assert!(matches!(decode_texture_bytes(bytes, &texture), Err(TextureLoadError::Unsupported(_))));
    }

    fn assert_pixel_within(actual: &[u8], expected: [u8; 4], tolerance: i32, label: &str) {
        for channel in 0..4 {
            let diff = i32::from(actual[channel]) - i32::from(expected[channel]);
            assert!(
                diff.abs() <= tolerance,
                "{label}: canal {channel} = {} (esperado {}, tolerância ±{tolerance})",
                actual[channel],
                expected[channel]
            );
        }
    }

    #[test]
    fn dimensao_declarada_diferente_e_recusada() {
        let bytes = CHECKER_PNG.to_vec();
        let mut texture = texture_for(&bytes, "x.png");
        texture.width = Some(4);
        texture.height = Some(2);
        assert_eq!(
            decode_texture_bytes(&bytes, &texture),
            Err(TextureLoadError::DimensionMismatch {
                declared: (4, 2),
                decoded: (2, 2),
            })
        );
    }

    #[test]
    fn data_uri_e_recusada_antes_de_qualquer_leitura() {
        let roots = vec![scratch_dir("data")];
        let error = resolve_texture_path(&roots, "data:image/png;base64,AAAA").expect_err("data: recusado");
        assert!(matches!(error, TextureLoadError::UriRefused(_)));
        let error = resolve_texture_path(&roots, "../fora.png").expect_err(".. recusado");
        assert!(matches!(error, TextureLoadError::UriRefused(_)));
    }

    /// W9: arquivo acima de 32 MiB é recusado antes de ler (vira aviso + fator).
    #[test]
    fn arquivo_acima_de_32_mib_e_recusado_antes_de_ler() {
        let dir = scratch_dir("teto-32mib");
        let limite = 32 * 1024 * 1024_u64;
        let grande = std::fs::File::create(dir.join("grande.png")).expect("cria arquivo");
        grande.set_len(limite + 1).expect("arquivo esparso de 32 MiB + 1");
        let texture = texture_for(CHECKER_PNG.as_ref(), "grande.png");
        match load_texture(std::slice::from_ref(&dir), &texture) {
            Err(TextureLoadError::FileTooLarge { bytes, limit }) => {
                assert_eq!(bytes, limite + 1);
                assert_eq!(limit, limite);
            }
            other => panic!("esperava FileTooLarge, veio {other:?}"),
        }
        let mut uploader = MeshUploader::new();
        let mut loader = TextureLoader::new(vec![dir.clone()]);
        let warnings = loader.sync(&mut uploader, std::slice::from_ref(&texture));
        assert_eq!(warnings.len(), 1);
        assert_eq!(warnings[0].code, WarningCode::TextureFallback);
        assert!(!loader.is_loaded("t_checker", &texture.hash));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn caminho_inexistente_vira_aviso_e_fator() {
        let roots = vec![scratch_dir("inexistente")];
        let texture = texture_for(CHECKER_PNG.as_ref(), "naoexiste.png");
        let mut uploader = MeshUploader::new();
        let mut loader = TextureLoader::new(roots);
        let warnings = loader.sync(&mut uploader, std::slice::from_ref(&texture));
        assert_eq!(warnings.len(), 1);
        assert_eq!(warnings[0].code, WarningCode::TextureFallback);
        assert!(warnings[0].message.contains("ausente"), "{}", warnings[0].message);
        assert!(!loader.is_loaded("t_checker", &texture.hash));
        // Mesmo hash no frame seguinte: sem reler e sem repetir o aviso.
        assert!(loader.sync(&mut uploader, std::slice::from_ref(&texture)).is_empty());
    }

    /// W20d: os slots `metalness`, `ao` e `emissive` usam o mesmo carregamento/cache da rugosidade. Uma
    /// textura que falha vira um `texture_fallback` por par `id + hash` e o material cai no fator.
    #[test]
    fn slots_metal_ao_e_emissivo_ausentes_viram_aviso_e_fator() {
        let roots = vec![scratch_dir("slots-avancados")];
        let textures: Vec<SceneTexture> = ["metal", "ao", "emissivo"]
            .into_iter()
            .map(|nome| SceneTexture {
                id: format!("t_{nome}"),
                mime: "image/png".to_owned(),
                hash: format!("blake3:{}", "a".repeat(64)),
                uri: format!("{nome}.png"),
                color_space: Default::default(),
                normal_convention: Default::default(),
                width: None,
                height: None,
            })
            .collect();
        let mut uploader = MeshUploader::new();
        let mut loader = TextureLoader::new(roots);
        let warnings = loader.sync(&mut uploader, &textures);
        assert_eq!(warnings.len(), 3, "{warnings:?}");
        assert!(warnings.iter().all(|warning| warning.code == WarningCode::TextureFallback));
        for texture in &textures {
            assert!(!loader.is_loaded(&texture.id, &texture.hash), "{} não carregou", texture.id);
        }
        // Mesmo hash na chamada seguinte: não relê e não repete o aviso.
        assert!(loader.sync(&mut uploader, &textures).is_empty());
    }

    #[test]
    fn sem_raiz_uri_relativa_nao_e_lida() {
        let texture = texture_for(CHECKER_PNG.as_ref(), "x.png");
        let error = load_texture(&[], &texture).expect_err("sem raiz");
        assert!(matches!(error, TextureLoadError::NoRoot(_)));
    }

    #[test]
    fn arquivo_valido_na_raiz_carrega_e_sai_do_registro_quando_some() {
        let dir = scratch_dir("valido");
        let bytes = CHECKER_PNG.to_vec();
        std::fs::write(dir.join("checker.png"), &bytes).expect("grava PNG");
        let texture = texture_for(&bytes, "checker.png");
        let mut uploader = MeshUploader::new();
        let mut loader = TextureLoader::new(vec![dir.clone()]);
        assert!(loader.sync(&mut uploader, std::slice::from_ref(&texture)).is_empty());
        assert!(loader.is_loaded("t_checker", &texture.hash));
        // A textura sai da cena: o registro do uploader também sai.
        loader.sync(&mut uploader, &[]);
        assert!(!loader.is_loaded("t_checker", &texture.hash));
        assert!(!uploader.unregister_image("t_checker"), "já saiu do registro");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn mesmo_hash_nao_rele_o_arquivo_nem_avisa_de_novo() {
        let dir = scratch_dir("mesmo-hash");
        let bytes = CHECKER_PNG.to_vec();
        std::fs::write(dir.join("checker.png"), &bytes).expect("grava PNG");
        let texture = texture_for(&bytes, "checker.png");
        let mut uploader = MeshUploader::new();
        let mut loader = TextureLoader::new(vec![dir.clone()]);
        assert!(loader.sync(&mut uploader, std::slice::from_ref(&texture)).is_empty());
        // O arquivo some, mas o hash da cena não muda: a textura já carregada continua valendo
        // (`CONTRATO-CENA §5.4`: recarrega só quando `texture.id + hash` muda).
        std::fs::remove_file(dir.join("checker.png")).expect("remove PNG");
        assert!(loader.sync(&mut uploader, std::slice::from_ref(&texture)).is_empty());
        assert!(loader.is_loaded("t_checker", &texture.hash));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn mudar_so_a_convencao_relê_o_arquivo() {
        let dir = scratch_dir("convencao");
        let bytes = CHECKER_PNG.to_vec();
        std::fs::write(dir.join("checker.png"), &bytes).expect("grava PNG");
        let gl = texture_for(&bytes, "checker.png");
        let mut uploader = MeshUploader::new();
        let mut loader = TextureLoader::new(vec![dir.clone()]);
        assert!(loader.sync(&mut uploader, std::slice::from_ref(&gl)).is_empty());
        // Mesmo id e mesmo hash, convenção `dx`: a chave do cache inclui a convenção, então relê.
        // Sem o arquivo, a releitura falha e vira o aviso `texture_fallback`.
        std::fs::remove_file(dir.join("checker.png")).expect("remove PNG");
        let dx = SceneTexture {
            normal_convention: NormalConvention::Dx,
            ..gl
        };
        let avisos = loader.sync(&mut uploader, std::slice::from_ref(&dx));
        assert_eq!(avisos.len(), 1, "{avisos:?}");
        assert!(!loader.is_loaded("t_checker", &dx.hash));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn webp_decodifica_pelo_magic_riff_webp() {
        // WebP 2×2 sem perdas (VP8L): vermelho, verde, azul, branco.
        const WEBP_2X2: [u8; 52] = [
            0x52, 0x49, 0x46, 0x46, 0x2c, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 0x1f, 0x00, 0x00, 0x00, 0x2f, 0x01, 0x40, 0x00,
            0x00, 0x1f, 0x20, 0x10, 0x48, 0xde, 0x1f, 0x3a, 0x8d, 0xf9, 0x17, 0x10, 0x14, 0xfc, 0x1f, 0xdd, 0xfc, 0x47, 0x64, 0x0f, 0xe0, 0x06, 0x0c, 0x11,
            0xfd, 0x0f, 0x01, 0x00,
        ];
        let texture = SceneTexture {
            mime: "image/webp".to_owned(),
            ..texture_for(&WEBP_2X2, "x.webp")
        };
        let image = decode_texture_bytes(&WEBP_2X2, &texture).expect("decode webp");
        assert_eq!((image.width, image.height), (2, 2));
        assert_eq!(image.rgba, vec![255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
    }

    #[test]
    fn multi_raiz_encontra_na_segunda_raiz_e_bloqueia_escape() {
        let r1 = scratch_dir("multi-r1");
        let r2 = scratch_dir("multi-r2");
        let fora = scratch_dir("multi-fora");
        std::fs::write(r2.join("segunda.png"), CHECKER_PNG).expect("grava na 2a raiz");
        std::fs::write(fora.join("segredo.png"), CHECKER_PNG).expect("grava fora");

        let resolved = resolve_texture_path(&[r1.clone(), r2.clone()], "segunda.png").expect("acha na 2a raiz");
        assert_eq!(resolved, r2.join("segunda.png").canonicalize().unwrap());

        let err_missing = resolve_texture_path(&[r1.clone(), r2.clone()], "nao_existe.png").expect_err("ausente");
        assert!(matches!(err_missing, TextureLoadError::Missing(_)));

        let outside = fora.join("segredo.png");
        let err_out = resolve_texture_path(&[r1.clone(), r2.clone()], &outside.to_string_lossy()).expect_err("fora das raízes");
        assert!(matches!(err_out, TextureLoadError::OutsideRoots(_)));

        #[cfg(unix)]
        {
            let link = r1.join("escape.png");
            let _ = std::fs::remove_file(&link);
            std::os::unix::fs::symlink(&outside, &link).expect("symlink");
            let err_sym = resolve_texture_path(&[r1.clone(), r2.clone()], "escape.png").expect_err("symlink escape");
            assert!(matches!(err_sym, TextureLoadError::OutsideRoots(_)));
        }

        let _ = std::fs::remove_dir_all(r1);
        let _ = std::fs::remove_dir_all(r2);
        let _ = std::fs::remove_dir_all(fora);
    }

    #[test]
    fn dois_uploaders_compartilham_os_pixels_mas_nao_entre_convencoes() {
        let dir = scratch_dir("compartilha");
        std::fs::write(dir.join("c.png"), CHECKER_PNG).expect("gravar");
        let mut texture = texture_for(&CHECKER_PNG, "c.png");
        let (mut a, mut b) = (MeshUploader::new(), MeshUploader::new());
        let (mut la, mut lb) = (TextureLoader::new(vec![dir.clone()]), TextureLoader::new(vec![dir.clone()]));
        assert!(la.sync(&mut a, std::slice::from_ref(&texture)).is_empty());
        assert!(lb.sync(&mut b, std::slice::from_ref(&texture)).is_empty());
        assert!(Arc::ptr_eq(&a.cpu_images()["t_checker"], &b.cpu_images()["t_checker"]));

        // Só a convenção muda: relê, com o verde invertido, sem tocar nos pixels do outro uploader.
        texture.normal_convention = NormalConvention::Dx;
        assert!(lb.sync(&mut b, std::slice::from_ref(&texture)).is_empty());
        assert_eq!(a.cpu_images()["t_checker"].rgba, CHECKER.to_vec());
        assert_eq!(b.cpu_images()["t_checker"].rgba[1], 255);
        let _ = std::fs::remove_dir_all(dir);
    }
}
