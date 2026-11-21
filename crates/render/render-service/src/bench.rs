//! Modo `--bench`: medição headless do frame graph sobre uma cena de referência.
//!
//! Lê um `scene.snapshot` (o bloco `reference` é ignorado), valida com o `render-core` — o mesmo
//! caminho do canal de cena —, cria o [`FrameGraph`] na resolução pedida e mede **5 warm-ups + 10
//! runs** (`BENCHMARK §5.3`). Emite **uma** linha JSON (`bench.result`) no stdout e não toca em
//! token, socket nem prévia. Sem GPU (ou com adaptador de software) a medição é recusada.
//!
//! Números de aquecimento/medição são constantes de especificação em [`crate::params`]; os
//! orçamentos continuam vindo só de `tests/render/benchmark/budgets.json` (lido pelo harness).

use std::path::Path;
use std::time::Instant;

use render_core::scene::SceneSnapshot;
use render_core::settings::RenderSettings;
use render_core::validate::{validate_snapshot, TexturePolicy};
use render_core::Limits;
use serde_json::{json, Value};

use crate::frame_graph::{FrameError, FrameGraph, FrameStats};
use crate::params::{BENCH_RUNS, BENCH_WARMUP_FRAMES};

/// Falha do modo benchmark. `Display` é a mensagem que o CLI imprime em stderr.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BenchError {
    /// Arquivo/JSON/envelope/cena inválida (inclui a validação do `render-core`).
    Scene(String),
    /// Não foi possível criar ou usar a GPU.
    Gpu(String),
    /// Um frame do warm-up ou da medição falhou.
    Frame(String),
}

impl std::fmt::Display for BenchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Scene(message) => write!(f, "cena: {message}"),
            Self::Gpu(message) => write!(f, "GPU: {message}"),
            Self::Frame(message) => write!(f, "frame: {message}"),
        }
    }
}

impl std::error::Error for BenchError {}

impl From<FrameError> for BenchError {
    fn from(error: FrameError) -> Self {
        Self::Frame(error.to_string())
    }
}

/// Estatísticas de uma lista de amostras (`BENCHMARK §5.3`: mediana e p95 nearest-rank).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Stats {
    pub median_ms: f64,
    pub p95_ms: f64,
    pub fps: f64,
}

/// Agrega as amostras de frame (ms). `None` para lista vazia; a lista de entrada não é alterada.
#[must_use]
pub fn aggregate(samples: &[f64]) -> Option<Stats> {
    if samples.is_empty() {
        return None;
    }
    let mut sorted = samples.to_vec();
    sorted.sort_by(f64::total_cmp);
    let len = sorted.len();
    let median_ms = if len.is_multiple_of(2) {
        (sorted[len / 2 - 1] + sorted[len / 2]) / 2.0
    } else {
        sorted[len / 2]
    };
    // p95 nearest-rank: ceil(n·0,95) → índice 1-based.
    let rank = ((len as f64) * 0.95).ceil() as usize;
    let p95_ms = sorted[rank.saturating_sub(1).min(len - 1)];
    let fps = if median_ms > 0.0 { 1000.0 / median_ms } else { 0.0 };
    Some(Stats { median_ms, p95_ms, fps })
}

/// Resultado completo da medição (vira uma linha `bench.result`).
#[derive(Debug, Clone)]
pub struct BenchResult {
    pub width: u32,
    pub height: u32,
    pub triangles: u64,
    pub frames_ms: Vec<f64>,
    pub stats: Stats,
    pub stats_frame: FrameStats,
}

impl BenchResult {
    /// Linha JSON de `bench.result` (stdout; não faz parte do protocolo).
    #[must_use]
    pub fn to_json(&self) -> Value {
        let adapter = &self.stats_frame.adapter;
        json!({
            "t": "bench.result",
            "adapter": {
                "name": adapter.name,
                "backend": adapter.backend,
                "deviceType": adapter.device_type,
                "driver": adapter.driver,
                "driverInfo": adapter.driver_info,
                "software": adapter.is_software,
            },
            "width": self.width,
            "height": self.height,
            "triangles": self.triangles,
            "warmup": BENCH_WARMUP_FRAMES,
            "runs": BENCH_RUNS,
            "framesMs": self.frames_ms.iter().map(|ms| round(*ms, 3)).collect::<Vec<_>>(),
            "medianMs": round(self.stats.median_ms, 3),
            "p95Ms": round(self.stats.p95_ms, 3),
            "fps": round(self.stats.fps, 2),
            "drawCalls": self.stats_frame.draw_calls,
            "culled": self.stats_frame.culled,
            "workingSetMiB": self.stats_frame.working_set_mib,
            "version": env!("CARGO_PKG_VERSION"),
        })
    }
}

/// Lê e valida uma cena de referência do disco.
pub fn load_scene(path: &Path) -> Result<SceneSnapshot, BenchError> {
    let raw = std::fs::read_to_string(path).map_err(|error| BenchError::Scene(format!("{}: {error}", path.display())))?;
    scene_from_str(&raw)
}

/// Parse do envelope `scene.snapshot` + validação do `render-core` (sem tocar no `reference`).
pub fn scene_from_str(raw: &str) -> Result<SceneSnapshot, BenchError> {
    let value: Value = serde_json::from_str(raw).map_err(|error| BenchError::Scene(format!("JSON inválido: {error}")))?;
    if value.get("t").and_then(Value::as_str) != Some("scene.snapshot") {
        return Err(BenchError::Scene("t != scene.snapshot".to_owned()));
    }
    let snapshot_value = value
        .get("snapshot")
        .ok_or_else(|| BenchError::Scene("snapshot ausente no envelope".to_owned()))?;
    let snapshot: SceneSnapshot =
        serde_json::from_value(snapshot_value.clone()).map_err(|error| BenchError::Scene(format!("snapshot fora de render-scene/1.2: {error}")))?;
    let report = validate_snapshot(&snapshot, &Limits::desktop(), TexturePolicy::RejectTooLarge);
    if !report.is_valid() {
        let issues = report.issues.iter().map(ToString::to_string).collect::<Vec<_>>().join("; ");
        return Err(BenchError::Scene(format!("validação do render-core recusou: {issues}")));
    }
    Ok(snapshot)
}

/// Executa 5 warm-ups + 10 runs com a câmera do snapshot.
pub fn run(scene_path: &Path, width: u32, height: u32) -> Result<BenchResult, BenchError> {
    let snapshot = load_scene(scene_path)?;
    let settings = RenderSettings::default();
    let width = width.max(1);
    let height = height.max(1);
    let mut graph = FrameGraph::new(width, height).map_err(|error| BenchError::Gpu(error.to_string()))?;
    if graph.adapter().is_software {
        return Err(BenchError::Gpu(format!(
            "adaptador de software ({}) não serve como baseline; instale o driver Vulkan/GPU",
            graph.adapter().name
        )));
    }
    for _ in 0..BENCH_WARMUP_FRAMES {
        graph.run_frame(&snapshot, &snapshot.camera, &settings)?;
    }
    let mut frames_ms = Vec::with_capacity(BENCH_RUNS as usize);
    let mut stats_frame = None;
    for _ in 0..BENCH_RUNS {
        let started = Instant::now();
        let frame = graph.run_frame(&snapshot, &snapshot.camera, &settings)?;
        frames_ms.push(started.elapsed().as_secs_f64() * 1000.0);
        stats_frame = Some(frame.stats);
    }
    let stats = aggregate(&frames_ms).ok_or_else(|| BenchError::Frame("nenhuma amostra coletada".to_owned()))?;
    Ok(BenchResult {
        width,
        height,
        triangles: triangle_count(&snapshot),
        frames_ms,
        stats,
        stats_frame: stats_frame.ok_or_else(|| BenchError::Frame("nenhum frame medido".to_owned()))?,
    })
}

/// Triângulos desenhados por instância (malha compartilhada conta uma vez por entidade).
#[must_use]
pub fn triangle_count(snapshot: &SceneSnapshot) -> u64 {
    snapshot
        .entities
        .iter()
        .filter_map(|entity| entity.mesh.as_ref())
        .map(|mesh| {
            if mesh.index_count > 0 {
                u64::from(mesh.index_count / 3)
            } else {
                (mesh.indices.len() / 3) as u64
            }
        })
        .sum()
}

fn round(value: f64, digits: u32) -> f64 {
    let factor = 10_f64.powi(i32::try_from(digits).unwrap_or(0));
    (value * factor).round() / factor
}

#[cfg(test)]
mod tests {
    use super::*;

    const CENA_LEVE: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../tests/render/reference/scenes/REF-praca-v1.json"));

    #[test]
    fn mediana_e_p95_com_lista_conhecida() {
        let amostras: Vec<f64> = (1..=10).map(f64::from).collect();
        let stats = aggregate(&amostras).expect("lista não vazia");
        assert!((stats.median_ms - 5.5).abs() < 1e-9, "mediana de 1..=10 é 5,5");
        assert!((stats.p95_ms - 10.0).abs() < 1e-9, "p95 nearest-rank de 10 amostras é o máximo");
        assert!((stats.fps - 1000.0 / 5.5).abs() < 1e-9);

        let stats = aggregate(&[10.0, 20.0, 30.0]).expect("lista não vazia");
        assert!((stats.median_ms - 20.0).abs() < 1e-9);
        assert!((stats.p95_ms - 30.0).abs() < 1e-9);
        assert!(aggregate(&[]).is_none());
    }

    #[test]
    fn parsing_aceita_o_envelope_e_ignora_reference() {
        let snapshot = scene_from_str(CENA_LEVE).expect("cena de referência válida");
        assert_eq!(snapshot.contract, "render-scene/1.2");
        assert!(!snapshot.entities.is_empty());
        assert!(triangle_count(&snapshot) > 0);
    }

    #[test]
    fn parsing_recusa_json_invalido_e_sem_cena() {
        let invalido = scene_from_str("{").expect_err("JSON quebrado");
        assert!(invalido.to_string().contains("JSON inválido"), "{invalido}");

        let sem_snapshot = scene_from_str(r#"{"t":"scene.snapshot","seq":1}"#).expect_err("sem snapshot");
        assert!(sem_snapshot.to_string().contains("snapshot ausente"), "{sem_snapshot}");

        let tipo_errado = scene_from_str(r#"{"t":"scene.delta","snapshot":{}}"#).expect_err("tipo errado");
        assert!(tipo_errado.to_string().contains("scene.snapshot"), "{tipo_errado}");
    }

    #[test]
    fn parsing_recusa_cena_que_o_render_core_rejeita() {
        let mut value: Value = serde_json::from_str(CENA_LEVE).expect("JSON");
        value["snapshot"]["contract"] = Value::String("render-scene/9.9".to_owned());
        let erro = scene_from_str(&value.to_string()).expect_err("contrato futuro");
        assert!(erro.to_string().contains("render-core"), "{erro}");
    }
}
