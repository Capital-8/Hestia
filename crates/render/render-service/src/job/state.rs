//! Máquina de estados do job still (`PROTOCOLO §5.1/§5.2`).
//!
//! `idle → queued → preparing → rendering → denoising → encoding → writing → done`, com
//! `cancelled`/`error` terminais. `building_bvh` é pulado na v1; `denoising` entra quando o OIDN
//! executa ao fim da captura. A fração é **monotônica** e a fase nunca regride; terminal não aceita
//! novo avanço. Os pesos de `PROTOCOLO §5.3` ficam aqui para que o progresso não dependa da UI.

/// Fase observável de `render.job.progress` (`PROTOCOLO §5.1`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum JobPhase {
    Preparing,
    Rendering,
    Denoising,
    Encoding,
    Writing,
    Done,
    Cancelled,
    Error,
}

impl JobPhase {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Preparing => "preparing",
            Self::Rendering => "rendering",
            Self::Denoising => "denoising",
            Self::Encoding => "encoding",
            Self::Writing => "writing",
            Self::Done => "done",
            Self::Cancelled => "cancelled",
            Self::Error => "error",
        }
    }

    #[must_use]
    pub const fn is_terminal(self) -> bool {
        matches!(self, Self::Done | Self::Cancelled | Self::Error)
    }

    /// Piso da faixa de `PROTOCOLO §5.3` (still): `building_bvh` é pulado na v1, então `rendering`
    /// começa em 20 %, `denoising` em 86 % e `encoding` em 92 %.
    #[must_use]
    pub const fn floor(self) -> f64 {
        match self {
            Self::Preparing => 0.08,
            Self::Rendering => 0.20,
            Self::Denoising => 0.86,
            Self::Encoding => 0.92,
            Self::Writing => 0.97,
            Self::Done | Self::Cancelled | Self::Error => 1.0,
        }
    }

    const fn rank(self) -> u8 {
        match self {
            Self::Preparing => 0,
            Self::Rendering => 1,
            Self::Denoising => 2,
            Self::Encoding => 3,
            Self::Writing => 4,
            Self::Done | Self::Cancelled | Self::Error => 5,
        }
    }
}

/// Recusa de transição: terminal não avança e fase não regride.
#[derive(Debug, Clone, PartialEq)]
pub enum StateError {
    Terminal { current: JobPhase, requested: JobPhase },
    Regressed { current: JobPhase, requested: JobPhase },
    NonFinite(f64),
}

impl std::fmt::Display for StateError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Terminal { current, requested } => write!(f, "job terminal em {} não avança para {}", current.as_str(), requested.as_str()),
            Self::Regressed { current, requested } => write!(f, "fase {} não regride para {}", current.as_str(), requested.as_str()),
            Self::NonFinite(fraction) => write!(f, "fraction não finita: {fraction}"),
        }
    }
}

impl std::error::Error for StateError {}

/// Estado vivo do job; um por instância (`PROTOCOLO §5.2` regra 1 — a fila é do v2).
#[derive(Debug, Clone)]
pub struct JobState {
    job_id: String,
    phase: JobPhase,
    fraction: f64,
    terminal: bool,
    samples_done: Option<u64>,
    samples_total: Option<u64>,
    eta_ms: Option<u64>,
    /// W75: etapa da preparação (`pipelines`/`clouds`/`gi`), limpa quando as amostras começam.
    stage: Option<&'static str>,
    /// G-video: quadro atual (1-based) e total de quadros no job de vídeo.
    frame: Option<u64>,
    total_frames: Option<u64>,
}

impl JobState {
    #[must_use]
    pub fn new(job_id: impl Into<String>) -> Self {
        Self {
            job_id: job_id.into(),
            phase: JobPhase::Preparing,
            fraction: 0.0,
            terminal: false,
            samples_done: None,
            samples_total: None,
            eta_ms: None,
            stage: None,
            frame: None,
            total_frames: None,
        }
    }

    /// G-video: quadro atual (base 1) quando em execução de vídeo.
    #[must_use]
    pub const fn frame(&self) -> Option<u64> {
        self.frame
    }

    /// G-video: total de quadros do vídeo.
    #[must_use]
    pub const fn total_frames(&self) -> Option<u64> {
        self.total_frames
    }

    /// G-video: atualiza o quadro atual e total sem regridir a fase.
    pub fn set_video_frame(&mut self, frame: u32, total_frames: u32, eta_ms: Option<u64>) {
        self.frame = Some(u64::from(frame));
        self.total_frames = Some(u64::from(total_frames));
        self.eta_ms = eta_ms;
    }

    /// W75: etapa da preparação que o front traduz ("Preparando… (nuvens)"); `None` nas amostras.
    #[must_use]
    pub const fn stage(&self) -> Option<&'static str> {
        self.stage
    }

    /// Troca a etapa sem mexer na fase nem na fração (W75).
    pub fn set_stage(&mut self, stage: Option<&'static str>) {
        self.stage = stage;
    }

    /// Amostras já acumuladas (W35a); `None` antes do primeiro quadro da captura.
    #[must_use]
    pub const fn samples_done(&self) -> Option<u64> {
        self.samples_done
    }

    /// Alvo de amostras; `None` em "até eu parar".
    #[must_use]
    pub const fn samples_total(&self) -> Option<u64> {
        self.samples_total
    }

    #[must_use]
    pub const fn eta_ms(&self) -> Option<u64> {
        self.eta_ms
    }

    /// Progresso por amostra, dentro da fase `rendering`; não mexe na fase.
    pub fn set_samples(&mut self, done: u32, total: Option<u32>, eta_ms: Option<u64>) {
        self.samples_done = Some(u64::from(done));
        self.samples_total = total.map(u64::from);
        self.eta_ms = eta_ms;
    }

    #[must_use]
    pub fn job_id(&self) -> &str {
        &self.job_id
    }

    #[must_use]
    pub fn phase(&self) -> JobPhase {
        self.phase
    }

    #[must_use]
    pub fn fraction(&self) -> f64 {
        self.fraction
    }

    #[must_use]
    pub fn is_terminal(&self) -> bool {
        self.terminal
    }

    /// Entra numa fase avançando a fração até, no mínimo, `fraction`.
    ///
    /// Regras de `PROTOCOLO §5.2` #2/#3: terminal é imutável, fase não regride e `fraction` é
    /// monotônica. A fração é limitada a `[0, 1]` e nunca abaixo da atual.
    pub fn enter(&mut self, phase: JobPhase, fraction: f64) -> Result<f64, StateError> {
        if self.terminal {
            return Err(StateError::Terminal {
                current: self.phase,
                requested: phase,
            });
        }
        if !fraction.is_finite() {
            return Err(StateError::NonFinite(fraction));
        }
        if phase.rank() < self.phase.rank() {
            return Err(StateError::Regressed {
                current: self.phase,
                requested: phase,
            });
        }
        self.phase = phase;
        self.fraction = fraction.clamp(0.0, 1.0).max(self.fraction).max(phase.floor());
        if phase.is_terminal() {
            self.terminal = true;
            self.fraction = 1.0;
        }
        Ok(self.fraction)
    }

    /// Atualiza só a fração dentro da fase atual (nunca regride).
    pub fn set_fraction(&mut self, fraction: f64) -> Result<f64, StateError> {
        if self.terminal {
            return Err(StateError::Terminal {
                current: self.phase,
                requested: self.phase,
            });
        }
        if !fraction.is_finite() {
            return Err(StateError::NonFinite(fraction));
        }
        self.fraction = fraction.clamp(0.0, 1.0).max(self.fraction);
        Ok(self.fraction)
    }

    /// Terminal `done`.
    pub fn finish_done(&mut self) -> Result<f64, StateError> {
        self.enter(JobPhase::Done, 1.0)
    }

    /// Terminal `cancelled`.
    pub fn finish_cancelled(&mut self) -> Result<f64, StateError> {
        self.enter(JobPhase::Cancelled, 1.0)
    }

    /// Terminal `error`.
    pub fn finish_error(&mut self) -> Result<f64, StateError> {
        self.enter(JobPhase::Error, 1.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fase_avanca_e_fraction_e_monotonica() {
        let mut state = JobState::new("job_1");
        assert_eq!(state.enter(JobPhase::Rendering, 0.20), Ok(0.20));
        assert_eq!(state.enter(JobPhase::Rendering, 0.10), Ok(0.20), "fração nunca regride");
        assert_eq!(state.enter(JobPhase::Denoising, 0.86), Ok(0.86));
        assert_eq!(state.enter(JobPhase::Encoding, 0.92), Ok(0.92));
        assert_eq!(state.enter(JobPhase::Writing, 0.97), Ok(0.97));
        assert_eq!(state.finish_done(), Ok(1.0));
        assert!(state.is_terminal());

        let mut without_denoise = JobState::new("job_no_oidn");
        assert_eq!(without_denoise.enter(JobPhase::Rendering, 0.20), Ok(0.20));
        assert_eq!(without_denoise.enter(JobPhase::Encoding, 0.92), Ok(0.92));
        assert_eq!(without_denoise.finish_done(), Ok(1.0));
    }

    #[test]
    fn terminal_nao_avanca_e_fase_nao_regride() {
        let mut state = JobState::new("job_2");
        state.finish_cancelled().expect("terminal");
        assert!(matches!(state.enter(JobPhase::Writing, 0.99), Err(StateError::Terminal { .. })));

        let mut state = JobState::new("job_3");
        state.enter(JobPhase::Encoding, 0.92).expect("encoding");
        assert!(matches!(state.enter(JobPhase::Rendering, 0.5), Err(StateError::Regressed { .. })));
    }
}
