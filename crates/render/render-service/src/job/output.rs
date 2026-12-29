//! Caminho de saída e escrita atômica do still (`SCHEMAS §2.3`, `ARQUITETURA §3.9`, F1.11).
//!
//! O backend **não** aceita qualquer caminho: `output.dir` precisa ser absoluto e estar sob uma
//! das raízes de `welcome.render.outputRoots`. Fora disso é `bad_output`, nunca `clamp` nem
//! “ajuste” para uma pasta vizinha. O nome final é `<basename>.png` e o parcial é
//! `<basename>.png.part` — os dois dentro do diretório já canonicalizado.

use std::path::{Path, PathBuf};

use render_protocol::render::{OutputSpec, StillFormat};

use crate::job::{CancelToken, StillError};

/// Arquivo de saída resolvido (diretório validado contra a allowlist).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutputTarget {
    pub dir: PathBuf,
    pub path: PathBuf,
    pub part: PathBuf,
}

/// Allowlist de diretórios de saída.
#[derive(Debug, Clone, Default)]
pub struct OutputPolicy {
    roots: Vec<PathBuf>,
}

impl OutputPolicy {
    /// Cria a política com as raízes informadas. Raízes inexistentes/sem canonicalização são
    /// descartadas: uma raiz que não resolve não autoriza nada.
    #[must_use]
    pub fn new(roots: impl IntoIterator<Item = PathBuf>) -> Self {
        let roots = roots.into_iter().filter_map(|root| std::fs::canonicalize(root).ok()).collect();
        Self { roots }
    }

    /// Política de fumaça/testes quando o caminho é escolhido pelo próprio teste: o diretório
    /// temporário do processo e `/tmp` (quando existir). **Não** é usada pelo laço do sidecar:
    /// no perfil nativo, `welcome.render.outputRoots` vazio recusa com `bad_output` (M3).
    #[must_use]
    pub fn defaults() -> Self {
        let mut roots = vec![std::env::temp_dir()];
        #[cfg(unix)]
        roots.push(PathBuf::from("/tmp"));
        Self::new(roots)
    }

    #[must_use]
    pub fn roots(&self) -> &[PathBuf] {
        &self.roots
    }

    /// Resolve e valida `output` antes de qualquer trabalho de GPU.
    pub fn resolve(&self, spec: &OutputSpec) -> Result<OutputTarget, StillError> {
        if !spec.layers.is_empty() {
            return Err(StillError::UnsupportedFeature("output.layers is contract-only in v1 (C16)".to_owned()));
        }
        if spec.object_id_map {
            return Err(StillError::UnsupportedFeature("output.objectIdMap is v2 and is refused in v1 (C16)".to_owned()));
        }
        if spec.formats.is_empty() {
            return Err(StillError::BadOutput("output.formats needs at least one format".to_owned()));
        }
        if spec.formats.iter().any(|format| *format != StillFormat::Png) {
            // EXR/alpha/depth são F4; anunciar `done` sem o arquivo seria sucesso parcial.
            return Err(StillError::UnsupportedFeature("output.formats: only png is implemented in F1".to_owned()));
        }

        validate_basename(&spec.basename)?;
        let dir = spec
            .dir
            .as_deref()
            .ok_or_else(|| StillError::BadOutput("output.dir is required on the desktop profile".to_owned()))?;
        if dir.is_empty() || dir.contains('\0') {
            return Err(StillError::BadOutput("output.dir is empty or has NUL".to_owned()));
        }
        let raw = Path::new(dir);
        if !raw.is_absolute() {
            return Err(StillError::BadOutput(format!("output.dir must be absolute: {dir}")));
        }
        let dir = std::fs::canonicalize(raw).map_err(|error| StillError::BadOutput(format!("output.dir does not resolve: {dir}: {error}")))?;
        if !self.roots.iter().any(|root| dir.starts_with(root)) {
            return Err(StillError::BadOutput(format!(
                "output.dir is outside welcome.render.outputRoots: {}",
                dir.display()
            )));
        }
        if !dir.is_dir() {
            return Err(StillError::BadOutput(format!("output.dir is not a directory: {}", dir.display())));
        }
        let path = dir.join(format!("{}.png", spec.basename));
        let part = dir.join(format!("{}.png.part", spec.basename));
        Ok(OutputTarget { dir, path, part })
    }

    /// Resolve e cria a subpasta de quadros de vídeo `<dir>/<basename>/` dentro da allowlist (`G-video`).
    pub fn resolve_video_dir(&self, dir: Option<&str>, basename: &str) -> Result<PathBuf, StillError> {
        validate_basename(basename)?;
        let raw_dir = dir.ok_or_else(|| StillError::BadOutput("output.dir is required on the desktop profile".to_owned()))?;
        if raw_dir.is_empty() || raw_dir.contains('\0') {
            return Err(StillError::BadOutput("output.dir is empty or has NUL".to_owned()));
        }
        let raw = Path::new(raw_dir);
        if !raw.is_absolute() {
            return Err(StillError::BadOutput(format!("output.dir must be absolute: {raw_dir}")));
        }
        let parent = std::fs::canonicalize(raw).map_err(|error| StillError::BadOutput(format!("output.dir does not resolve: {raw_dir}: {error}")))?;
        if !self.roots.iter().any(|root| parent.starts_with(root)) {
            return Err(StillError::BadOutput(format!(
                "output.dir is outside welcome.render.outputRoots: {}",
                parent.display()
            )));
        }
        if !parent.is_dir() {
            return Err(StillError::BadOutput(format!("output.dir is not a directory: {}", parent.display())));
        }
        let frames_dir = parent.join(basename);
        std::fs::create_dir_all(&frames_dir).map_err(|e| StillError::Io(format!("falha ao criar pasta do vídeo: {e}")))?;
        Ok(frames_dir)
    }
}

/// Nome numerado de quadro de vídeo em base 1 (`frame_00001.png`, `G-video`).
#[must_use]
pub fn video_frame_filename(frame_1based: u32) -> String {
    format!("frame_{:05}.png", frame_1based.max(1))
}

fn validate_basename(basename: &str) -> Result<(), StillError> {
    let valid = !basename.is_empty()
        && basename.chars().count() <= 120
        && basename.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
        && !basename.contains("..")
        && basename != ".";
    if valid {
        Ok(())
    } else {
        Err(StillError::BadOutput(format!(
            "output.basename must match [A-Za-z0-9._-]{{1,120}} without '..': {basename:?}"
        )))
    }
}

/// Remove um `.part` de cancelamento/falha (idempotente).
pub fn remove_part(part: &Path) {
    match std::fs::remove_file(part) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => {}
    }
}

/// Grava um quadro de vídeo de forma atômica (`.part` → `rename`) sem `fsync` por quadro,
/// evitando saturação de escrita em sequências longas; preserva recusa de sobrescrita e limpeza em erro.
pub fn write_video_frame_atomic(target: &OutputTarget, bytes: &[u8], cancel: &CancelToken) -> Result<u64, StillError> {
    use std::io::Write;

    if cancel.is_cancelled() {
        remove_part(&target.part);
        return Err(StillError::Cancelled);
    }
    if target.path.exists() {
        return Err(StillError::BadOutput(format!("destination already exists: {}", target.path.display())));
    }
    remove_part(&target.part);
    let written = (|| -> std::io::Result<()> {
        let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&target.part)?;
        file.write_all(bytes)?;
        Ok(())
    })();
    if let Err(error) = written {
        remove_part(&target.part);
        return Err(StillError::Io(error.to_string()));
    }
    if cancel.is_cancelled() {
        remove_part(&target.part);
        return Err(StillError::Cancelled);
    }
    if let Err(error) = std::fs::rename(&target.part, &target.path) {
        remove_part(&target.part);
        return Err(StillError::Io(error.to_string()));
    }
    Ok(bytes.len() as u64)
}

/// Grava o PNG de forma atômica e cancelável: `.part` → `fsync` → `rename` → `fsync` do diretório.
///
/// Recusa sobrescrever o destino (M6): o still nunca troca um arquivo existente por acidente.
/// Em erro ou cancelamento, o `.part` é removido antes de devolver.
pub fn write_png_cancellable(target: &OutputTarget, bytes: &[u8], cancel: &CancelToken) -> Result<u64, StillError> {
    write_png_atomic_bytes(&target.dir, &target.path, &target.part, bytes, cancel, false)
}

/// Escrita atômica e cancelável compartilhada entre a imagem final (sem overwrite) e a miniatura.
pub(crate) fn write_png_atomic_bytes(
    dir: &Path,
    path: &Path,
    part: &Path,
    bytes: &[u8],
    cancel: &CancelToken,
    allow_overwrite: bool,
) -> Result<u64, StillError> {
    use std::io::Write;

    if cancel.is_cancelled() {
        remove_part(part);
        return Err(StillError::Cancelled);
    }
    if !allow_overwrite && path.exists() {
        return Err(StillError::BadOutput(format!("destination already exists: {}", path.display())));
    }
    // `.part` órfão de uma execução anterior não vira o arquivo novo.
    remove_part(part);
    let written = (|| -> std::io::Result<()> {
        let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(part)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();
    if let Err(error) = written {
        remove_part(part);
        return Err(StillError::Io(error.to_string()));
    }
    if cancel.is_cancelled() {
        remove_part(part);
        return Err(StillError::Cancelled);
    }
    #[cfg(windows)]
    if allow_overwrite {
        let _ = std::fs::remove_file(path);
    }
    if let Err(error) = std::fs::rename(part, path) {
        remove_part(part);
        return Err(StillError::Io(error.to_string()));
    }
    if let Err(error) = std::fs::File::open(dir).and_then(|d| d.sync_all()) {
        // O arquivo final já está no lugar; a falha de fsync do diretório é diagnóstico, não
        // transforma o arquivo válido em sucesso parcial.
        return Err(StillError::Io(format!("fsync of output directory failed: {error}")));
    }
    Ok(bytes.len() as u64)
}
