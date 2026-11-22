//! Texturas do sidecar (F2.2b): a `SceneTexture.uri` vira bytes, os bytes viram imagem decodificada e a
//! imagem entra no `MeshUploader`, que sobe a cadeia de mips para a GPU (`render-raster/material.rs`).
//!
//! Decisões de contrato (`CONTRATO-CENA §3.5`, `§5.2`, `§7.1.1`, `PROTOCOLO §1.1`):
//! - os bytes **não** viajam no protocolo: a `uri` é relativa à raiz do projeto ou absoluta dentro de
//!   uma raiz permitida. `data:`, esquemas de rede e `..` são recusados (`is_safe_texture_uri`);
//! - as raízes vêm do host por `HESTIA_TEXTURE_ROOTS` ([`texture_roots_from_env`]); o protocolo ainda não
//!   tem campo para isso (ver relatório F2.2b). Sem raiz, nenhuma `uri` é lida;
//! - `hash` é BLAKE3 dos **bytes do arquivo**; divergência = recusa com aviso, nunca carga silenciosa;
//! - decode PNG 8 bits (`decode_png_rgba8`). JPEG não tem decoder no workspace: é recusado com aviso
//!   claro (a allowlist v1 aceita `image/jpeg`, mas o decode fica para a ficha de JPEG);
//! - falha em qualquer etapa ⇒ o slot cai para o fator do material e vira um [`SceneWarning`]
//!   (`texture_fallback`), uma vez por par `id + hash`. Nada derruba a sessão.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use render_core::limits::Limits;
use render_core::scene::SceneTexture;
use render_core::validate::{is_safe_texture_uri, SceneWarning, WarningCode};
use render_raster::texture_cpu::{decode_png_rgba8, CpuImage, TextureError};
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
    /// Formato sem decoder nesta versão (JPEG, PNG de 16 bits, paleta não expandida).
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
/// Relativa: junta à primeira raiz (raiz do projeto). Absoluta: precisa estar sob alguma raiz depois
/// de canonicalizar, o que recusa symlink que escapa.
pub fn resolve_texture_path(roots: &[PathBuf], uri: &str) -> Result<PathBuf, TextureLoadError> {
    if !is_safe_texture_uri(uri) {
        return Err(TextureLoadError::UriRefused(uri.to_owned()));
    }
    let candidate = if Path::new(uri).is_absolute() {
        PathBuf::from(uri)
    } else {
        let Some(root) = roots.first() else {
            return Err(TextureLoadError::NoRoot(uri.to_owned()));
        };
        root.join(uri)
    };
    let real = candidate.canonicalize().map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => TextureLoadError::Missing(uri.to_owned()),
        _ => TextureLoadError::Io(error.to_string()),
    })?;
    let allowed = roots.iter().filter_map(|root| root.canonicalize().ok()).any(|root| real.starts_with(&root));
    if !allowed {
        return Err(TextureLoadError::OutsideRoots(uri.to_owned()));
    }
    Ok(real)
}

/// Confere o hash, decodifica e valida as dimensões de um arquivo já lido.
pub fn decode_texture_bytes(bytes: &[u8], texture: &SceneTexture) -> Result<CpuImage, TextureLoadError> {
    let actual = render_core::blake3_tagged(bytes);
    if !actual.eq_ignore_ascii_case(&texture.hash) {
        return Err(TextureLoadError::HashMismatch {
            declared: texture.hash.clone(),
            actual,
        });
    }
    // JPEG (FF D8 FF): sem decoder no workspace nesta versão; aviso claro, não erro de formato.
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Err(TextureLoadError::Unsupported("JPEG sem decoder nesta versão (use PNG)".to_owned()));
    }
    let image = decode_png_rgba8(bytes).map_err(|error| match error {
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
    let path = resolve_texture_path(roots, &texture.uri)?;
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
    let bytes = std::fs::read(&path).map_err(|error| TextureLoadError::Io(error.to_string()))?;
    decode_texture_bytes(&bytes, texture)
}

/// Mantém as texturas da cena no `MeshUploader`: carrega o que entrou ou mudou de hash, descarta o que saiu.
///
/// Uma textura só é relida quando o `hash` muda (ou as raízes mudam); uma falha não é repetida a cada
/// frame. O estado guarda o último resultado por id, em `BTreeMap` (ordem determinística).
#[derive(Debug, Default)]
pub struct TextureLoader {
    roots: Vec<PathBuf>,
    /// Último resultado por id: hash tentado e se carregou.
    attempted: BTreeMap<String, (String, bool)>,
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

    /// `true` se a textura `id` está carregada com o hash `hash`.
    #[must_use]
    pub fn is_loaded(&self, id: &str, hash: &str) -> bool {
        self.attempted.get(id).is_some_and(|(attempted, ok)| *ok && attempted == hash)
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
        for texture in textures {
            if self.attempted.get(&texture.id).is_some_and(|(hash, _)| *hash == texture.hash) {
                continue;
            }
            match load_texture(&self.roots, texture) {
                Ok(image) => {
                    uploader.register_image(&texture.id, image);
                    self.attempted.insert(texture.id.clone(), (texture.hash.clone(), true));
                }
                Err(error) => {
                    uploader.unregister_image(&texture.id);
                    self.attempted.insert(texture.id.clone(), (texture.hash.clone(), false));
                    if self.warned.insert((texture.id.clone(), texture.hash.clone())) {
                        warnings.push(SceneWarning::new(
                            WarningCode::TextureFallback,
                            "textures.uri",
                            Some(texture.id.clone()),
                            format!("{error}; o material usa o fator de cor"),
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

    fn texture_for(bytes: &[u8], uri: &str) -> SceneTexture {
        SceneTexture {
            id: "t_checker".to_owned(),
            mime: "image/png".to_owned(),
            hash: render_core::blake3_tagged(bytes),
            uri: uri.to_owned(),
            color_space: Default::default(),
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
    fn jpeg_e_recusado_com_aviso_claro() {
        let jpeg = [0xFF_u8, 0xD8, 0xFF, 0xE0, 0, 16];
        let texture = texture_for(&jpeg, "x.jpg");
        assert!(matches!(decode_texture_bytes(&jpeg, &texture), Err(TextureLoadError::Unsupported(_))));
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
}
