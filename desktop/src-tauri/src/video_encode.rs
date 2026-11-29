//! Codificação MP4 (H.264 / yuv420p) a partir da sequência PNG do vídeo (`G-video`).
//!
//! Ordem de procura do `ffmpeg` (chamado diretamente sem shell, com argumentos fixos):
//! 1. Componente opcional `"ffmpeg"` em `<app_data_dir>/components/ffmpeg` (ou `HESTIA_FFMPEG_BIN` em testes);
//! 2. `ffmpeg` encontrado no `PATH` do sistema;
//! 3. Ausente: a sequência PNG fica preservada e devolve `source: "missing"` com aviso para a UI.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::optional_components;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FfmpegResolution {
    Component(PathBuf),
    System(PathBuf),
    Missing,
}

impl FfmpegResolution {
    #[must_use]
    pub const fn source_str(&self) -> &'static str {
        match self {
            Self::Component(_) => "component",
            Self::System(_) => "system",
            Self::Missing => "missing",
        }
    }

    #[must_use]
    pub fn binary_path(&self) -> Option<&Path> {
        match self {
            Self::Component(p) | Self::System(p) => Some(p),
            Self::Missing => None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegStatus {
    pub available: bool,
    pub source: &'static str,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoEncodeResult {
    pub encoded: bool,
    pub source: &'static str,
    pub mp4_path: Option<String>,
    pub frames_dir: String,
    pub warning: Option<&'static str>,
    pub error: Option<String>,
}

fn candidate_component_binaries(component_dir: &Path) -> Vec<PathBuf> {
    let exe = if cfg!(target_os = "windows") { "ffmpeg.exe" } else { "ffmpeg" };
    vec![component_dir.join(exe), component_dir.join("bin").join(exe)]
}

/// Resolve o binário do `ffmpeg` na ordem estrita: componente opcional > `PATH` > ausente.
#[must_use]
pub fn resolve_ffmpeg_binary(component_dir: Option<&Path>, path_env: Option<&OsStr>) -> FfmpegResolution {
    if let Ok(override_bin) = std::env::var("HESTIA_FFMPEG_BIN") {
        let p = PathBuf::from(override_bin);
        if p.is_file() {
            return FfmpegResolution::Component(p);
        }
    }
    if let Some(dir) = component_dir {
        for candidate in candidate_component_binaries(dir) {
            if candidate.is_file() {
                return FfmpegResolution::Component(candidate);
            }
        }
    }
    if let Some(raw_path) = path_env {
        let exe = if cfg!(target_os = "windows") { "ffmpeg.exe" } else { "ffmpeg" };
        for entry in std::env::split_paths(raw_path) {
            let candidate = entry.join(exe);
            if candidate.is_file() {
                return FfmpegResolution::System(candidate);
            }
        }
    }
    FfmpegResolution::Missing
}

/// Qualidade constante do `h264_videotoolbox` (escala 1-100). Estimativa para ficar perto do CRF 18 do x264;
/// validar visualmente em Mac real antes de fechar a 0.2.7.
pub const VIDEOTOOLBOX_QUALITY: u32 = 65;

/// Encoders H.264 tentados em ordem, por SO. Todos LGPL-compatíveis: o build do Hestia não inclui x264 (GPL).
#[must_use]
pub fn encoder_candidates(os: &str) -> &'static [&'static str] {
    match os {
        "macos" => &["h264_videotoolbox", "libopenh264"],
        _ => &["libx264", "libopenh264"],
    }
}

/// Monta os argumentos fixos do `ffmpeg` (H.264, `yuv420p`, CRF 18) sem envolver shell.
#[must_use]
pub fn build_ffmpeg_mp4_args(frames_dir: &Path, output_mp4: &Path, fps: u32, encoder: &str) -> Vec<String> {
    let safe_fps = fps.clamp(1, 120);
    let input_pattern = frames_dir.join("frame_%05d.png");
    let mut args = vec![
        "-y".to_owned(),
        "-framerate".to_owned(),
        safe_fps.to_string(),
        "-i".to_owned(),
        input_pattern.to_string_lossy().into_owned(),
        "-c:v".to_owned(),
        encoder.to_owned(),
        "-pix_fmt".to_owned(),
        "yuv420p".to_owned(),
    ];
    if encoder == "libx264" {
        args.push("-crf".to_owned());
        args.push("18".to_owned());
    } else if encoder == "h264_videotoolbox" {
        // macOS (LGPL-compatível, encoder nativo do sistema): qualidade constante (escala 1-100, maior = melhor).
        // allow_sw permite o encoder de software do macOS quando não há bloco de hardware disponível.
        args.push("-q:v".to_owned());
        args.push(VIDEOTOOLBOX_QUALITY.to_string());
        args.push("-allow_sw".to_owned());
        args.push("1".to_owned());
    } else {
        // Fallback LGPL (ex.: libopenh264 sem x264 GPL).
        args.push("-b:v".to_owned());
        args.push("16M".to_owned());
    }
    args.push("-movflags".to_owned());
    args.push("+faststart".to_owned());
    args.push(output_mp4.to_string_lossy().into_owned());
    args
}

fn resolve_for_app(app: &AppHandle) -> FfmpegResolution {
    let comp_dir = optional_components::installed_component_dir(app, "ffmpeg").or_else(|| {
        app.path()
            .app_data_dir()
            .ok()
            .map(|p| p.join("components").join("ffmpeg"))
    });
    let path_env = std::env::var_os("PATH");
    resolve_ffmpeg_binary(comp_dir.as_deref(), path_env.as_deref())
}

#[tauri::command]
pub fn render_ffmpeg_status(app: AppHandle) -> FfmpegStatus {
    let res = resolve_for_app(&app);
    FfmpegStatus {
        available: !matches!(res, FfmpegResolution::Missing),
        source: res.source_str(),
        path: res.binary_path().map(|p| p.to_string_lossy().into_owned()),
    }
}

#[tauri::command]
pub async fn render_encode_video_mp4(
    app: AppHandle,
    frames_dir: String,
    output_mp4: String,
    fps: u32,
) -> Result<VideoEncodeResult, String> {
    if frames_dir.trim().is_empty() || frames_dir.contains('\0') || output_mp4.trim().is_empty() || output_mp4.contains('\0') {
        return Err("caminho inválido para codificação de vídeo".to_owned());
    }
    let frames_path = PathBuf::from(&frames_dir);
    let mp4_path = PathBuf::from(&output_mp4);
    if !frames_path.is_dir() {
        return Err(format!("pasta de quadros não existe: {frames_dir}"));
    }
    if mp4_path.extension().and_then(|s| s.to_str()).map(|s| s.eq_ignore_ascii_case("mp4")) != Some(true) {
        return Err("o arquivo de destino do vídeo deve terminar em .mp4".to_owned());
    }

    let res = resolve_for_app(&app);
    let Some(bin) = res.binary_path().map(Path::to_path_buf) else {
        return Ok(VideoEncodeResult {
            encoded: false,
            source: "missing",
            mp4_path: None,
            frames_dir,
            warning: Some("ffmpeg_missing"),
            error: None,
        });
    };
    let source = res.source_str();

    tauri::async_runtime::spawn_blocking(move || {
        let mut last_err = String::new();
        for encoder in encoder_candidates(std::env::consts::OS) {
            let args = build_ffmpeg_mp4_args(&frames_path, &mp4_path, fps, encoder);
            let output = Command::new(&bin)
                .args(&args)
                .output()
                .map_err(|e| format!("falha ao executar ffmpeg: {e}"))?;
            if output.status.success() {
                return Ok(VideoEncodeResult {
                    encoded: true,
                    source,
                    mp4_path: Some(mp4_path.to_string_lossy().into_owned()),
                    frames_dir,
                    warning: None,
                    error: None,
                });
            }
            let stderr = String::from_utf8_lossy(&output.stderr);
            last_err = stderr.lines().rev().take(6).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" | ");
            if !stderr.contains("Unknown encoder") && !stderr.contains("Encoder not found") {
                break;
            }
        }
        Ok(VideoEncodeResult {
            encoded: false,
            source,
            mp4_path: None,
            frames_dir,
            warning: Some("ffmpeg_failed"),
            error: Some(last_err),
        })
    })
    .await
    .map_err(|e| format!("falha interna na thread de codificação: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_tmp(tag: &str) -> PathBuf {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        std::env::temp_dir().join(format!("hestia_ffmpeg_{tag}_{nanos}"))
    }

    #[test]
    fn ordem_de_escolha_componente_acima_do_path_e_ausente() {
        let root = unique_tmp("order");
        let comp = root.join("comp");
        let sys = root.join("sys");
        fs::create_dir_all(&comp).unwrap();
        fs::create_dir_all(&sys).unwrap();
        let exe = if cfg!(target_os = "windows") { "ffmpeg.exe" } else { "ffmpeg" };
        let comp_bin = comp.join(exe);
        let sys_bin = sys.join(exe);
        fs::write(&comp_bin, b"comp").unwrap();
        fs::write(&sys_bin, b"sys").unwrap();

        let path_joined = std::env::join_paths([&sys]).unwrap();
        // 1. Componente vence sistema.
        assert_eq!(
            resolve_ffmpeg_binary(Some(&comp), Some(path_joined.as_os_str())),
            FfmpegResolution::Component(comp_bin)
        );
        // 2. Sem componente -> usa PATH do sistema.
        let empty = root.join("empty");
        assert_eq!(
            resolve_ffmpeg_binary(Some(&empty), Some(path_joined.as_os_str())),
            FfmpegResolution::System(sys_bin)
        );
        // 3. Sem nenhum -> Missing.
        assert_eq!(resolve_ffmpeg_binary(Some(&empty), None), FfmpegResolution::Missing);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn argumentos_fixos_do_ffmpeg_para_h264_e_lgpl() {
        let args = build_ffmpeg_mp4_args(Path::new("/tmp/frames"), Path::new("/tmp/out.mp4"), 30, "libx264");
        assert_eq!(args[0], "-y");
        assert!(args.windows(2).any(|w| w == ["-framerate", "30"]));
        assert!(args.windows(2).any(|w| w == ["-c:v", "libx264"]));
        assert!(args.windows(2).any(|w| w == ["-pix_fmt", "yuv420p"]));
        assert!(args.windows(2).any(|w| w == ["-crf", "18"]));

        let lgpl = build_ffmpeg_mp4_args(Path::new("/tmp/frames"), Path::new("/tmp/out.mp4"), 60, "libopenh264");
        assert!(lgpl.windows(2).any(|w| w == ["-c:v", "libopenh264"]));
        assert!(!lgpl.contains(&"-crf".to_owned()));
    }

    #[test]
    fn argumentos_videotoolbox_no_macos() {
        let args = build_ffmpeg_mp4_args(Path::new("/tmp/frames"), Path::new("/tmp/out.mp4"), 30, "h264_videotoolbox");
        assert!(args.windows(2).any(|w| w == ["-c:v", "h264_videotoolbox"]));
        assert!(args.windows(2).any(|w| w == ["-q:v", "65"]));
        assert!(args.windows(2).any(|w| w == ["-allow_sw", "1"]));
        assert!(args.windows(2).any(|w| w == ["-pix_fmt", "yuv420p"]));
        assert!(!args.contains(&"-crf".to_owned()));
        assert!(!args.contains(&"-b:v".to_owned()));
        assert_eq!(args.last().map(String::as_str), Some("/tmp/out.mp4"));
    }

    #[test]
    fn ordem_de_encoders_por_so() {
        assert_eq!(encoder_candidates("macos"), &["h264_videotoolbox", "libopenh264"][..]);
        assert_eq!(encoder_candidates("linux"), &["libx264", "libopenh264"][..]);
        assert_eq!(encoder_candidates("windows"), &["libx264", "libopenh264"][..]);
        // Nenhum SO tenta o x264 (GPL) antes do encoder LGPL do build do Hestia.
        assert!(encoder_candidates("macos").iter().all(|e| *e != "libx264"));
    }
}
