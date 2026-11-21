//! Canal de cena: `scene.snapshot`/`scene.delta` como unidade lógica (`PROTOCOLO §1.5`).
//!
//! A ordem do fio é **JSON (manifesto) → chunk 0 → … → chunk n-1 → ack**. O manifesto é validado
//! antes de alocar, cada cabeçalho binário de 32 B é conferido antes do payload, os chunks são
//! remontados **na ordem** e o BLAKE3 do resultado precisa casar com o manifesto. Só depois disso
//! a cena é aplicada — de forma atômica — e o `ack` é liberado. É esse ack tardio que dá
//! backpressure de cena: enquanto ele não chega, o host não manda outro snapshot/delta com blobs.
//!
//! Hash divergente, chunk fora de ordem e timeout de 120 s descartam o parcial e devolvem
//! `scene.resync` (não fatal). Cabeçalho corrompido é `bad_frame` e nunca entra em `panic`.

use std::collections::BTreeMap;

use render_core::scene::{SceneDelta, SceneSnapshot};
use render_core::validate::SceneWarning;
use render_protocol::{
    BlobHeader, BlobKind, BlobManifest, BlobReassembler, Envelope, ErrorCode, Message, ProtocolError, ProtocolLimits, ResyncReason, SceneResyncMsg,
};
use serde_json::Value;

use crate::params::SCENE_ACK_TIMEOUT_MS;
use crate::state::{ApplyError, ApplyOutcome, BlobSet, SceneState};

/// Resposta do canal a uma mensagem de cena ou a um chunk.
#[derive(Debug, Clone)]
pub struct SceneResponse {
    /// `seq` da mensagem de cena em curso (quando conhecido).
    pub seq: Option<u32>,
    /// `ack` a enviar ao host — **só** depois de todos os chunks verificados.
    pub ack: Option<u32>,
    /// `scene.resync` pedido pelo backend (`PROTOCOLO §3.3`).
    pub resync: Option<ResyncReason>,
    /// Revisão aplicada (ou a que continua aplicada quando houve resync).
    pub revision: u64,
    /// `true` quando o delta foi acked e bufferizado por causa de um job.
    pub buffered: bool,
    /// Chunks que ainda faltam, quando o canal está aguardando binário.
    pub awaiting_chunks: Option<usize>,
    /// Erro que motivou um resync não fatal (diagnóstico); nunca substitui o `reason`.
    pub error: Option<ProtocolError>,
    /// Avisos da aplicação (`CONTRATO-CENA §4.1`): o chamador loga e conta, sem conteúdo de cena.
    pub warnings: Vec<SceneWarning>,
}

impl SceneResponse {
    fn awaiting(seq: u32, chunks: usize, revision: u64) -> Self {
        Self {
            seq: Some(seq),
            ack: None,
            resync: None,
            revision,
            buffered: false,
            awaiting_chunks: Some(chunks),
            error: None,
            warnings: Vec::new(),
        }
    }

    fn applied(seq: u32, revision: u64, buffered: bool, warnings: Vec<SceneWarning>) -> Self {
        Self {
            seq: Some(seq),
            ack: Some(seq),
            resync: None,
            revision,
            buffered,
            awaiting_chunks: None,
            error: None,
            warnings,
        }
    }

    fn resync(seq: Option<u32>, reason: ResyncReason, ack: Option<u32>, revision: u64, error: Option<ProtocolError>) -> Self {
        Self {
            seq,
            ack,
            resync: Some(reason),
            revision,
            buffered: false,
            awaiting_chunks: None,
            error,
            warnings: Vec::new(),
        }
    }
}

/// Mensagem de cena aguardando chunks binários.
#[derive(Debug)]
struct PendingScene {
    seq: u32,
    started_ms: u64,
    value: Value,
    is_delta: bool,
    manifests: Vec<BlobManifest>,
    next_blob: usize,
    reassembler: Option<BlobReassembler>,
    blobs: BlobSet,
}

impl PendingScene {
    /// Chunks (do blob atual em diante) ainda aguardados; diagnóstico do que falta receber.
    fn chunks_left(&self) -> usize {
        self.manifests[self.next_blob..].iter().map(|manifest| manifest.chunks as usize).sum()
    }
}

/// Canal de cena de uma conexão/instância.
#[derive(Debug)]
pub struct SceneChannel {
    limits: ProtocolLimits,
    pending: Option<PendingScene>,
}

impl SceneChannel {
    #[must_use]
    pub fn new(limits: ProtocolLimits) -> Self {
        Self { limits, pending: None }
    }

    #[must_use]
    pub fn desktop() -> Self {
        Self::new(ProtocolLimits::desktop())
    }

    #[must_use]
    pub fn web() -> Self {
        Self::new(ProtocolLimits::web())
    }

    /// `true` quando o JSON chegou e os blobs ainda estão sendo remontados (sem ack).
    #[must_use]
    pub fn is_awaiting_chunks(&self) -> bool {
        self.pending.is_some()
    }

    #[must_use]
    pub fn pending_seq(&self) -> Option<u32> {
        self.pending.as_ref().map(|pending| pending.seq)
    }

    /// Recebe o JSON de cena. Sem blobs, aplica imediatamente; com blobs, só valida o manifesto e
    /// passa a aguardar os chunks — **sem** ack (`PROTOCOLO §1.5`).
    ///
    /// Um snapshot que chega durante um job é recusado **aqui**, antes de qualquer manifesto ou
    /// alocação (`PROTOCOLO §6.3`): sem `PendingScene`, nenhum chunk é consumido. Deltas continuam
    /// aceitos e são bufferizados (`CONTRATO-CENA §4.6`).
    pub fn on_json(&mut self, message: Message, state: &mut SceneState, now_ms: u64) -> Result<SceneResponse, ProtocolError> {
        if self.pending.is_some() {
            return Err(ProtocolError::bad_request(
                "another scene message is pending; wait for its ack (PROTOCOLO §1.5)",
            ));
        }
        if state.job_active() && matches!(&message, Message::SceneSnapshot(_)) {
            return Err(ProtocolError::bad_request(
                "scene.snapshot during an active job; wait for the job terminal and resend (PROTOCOLO §6.3)",
            ));
        }

        let (seq, is_delta, value, manifests) = match message {
            Message::SceneSnapshot(msg) => {
                let seq = msg.envelope.seq.ok_or_else(|| ProtocolError::bad_request("scene.snapshot requires seq"))?;
                let manifests = attach_seq(msg.envelope.seq, msg.blobs.as_deref());
                (seq, false, msg.snapshot, manifests)
            }
            Message::SceneDelta(msg) => {
                let seq = msg.envelope.seq.ok_or_else(|| ProtocolError::bad_request("scene.delta requires seq"))?;
                let manifests = attach_seq(msg.envelope.seq, msg.blobs.as_deref());
                (seq, true, msg.delta, manifests)
            }
            _ => {
                return Err(ProtocolError::bad_request(format!(
                    "scene channel only accepts scene.snapshot/scene.delta, got {}",
                    message.kind()
                )))
            }
        };

        if manifests.is_empty() {
            return self.finish(seq, is_delta, value, &BTreeMap::new(), state);
        }

        // Validação explícita do manifesto **antes** de reservar qualquer buffer (`§1.4`).
        for manifest in &manifests {
            manifest.validate(&self.limits)?;
        }
        let chunks = manifests.iter().map(|manifest| manifest.chunks as usize).sum();
        self.pending = Some(PendingScene {
            seq,
            started_ms: now_ms,
            value,
            is_delta,
            manifests,
            next_blob: 0,
            reassembler: None,
            blobs: BTreeMap::new(),
        });
        Ok(SceneResponse::awaiting(seq, chunks, state.revision()))
    }

    /// Recebe um quadro binário de cena. O cabeçalho é validado antes de qualquer alocação de
    /// payload; chunk fora de ordem/hash inválido descarta o parcial e pede resync.
    pub fn on_binary(&mut self, frame: &[u8], state: &mut SceneState) -> Result<SceneResponse, ProtocolError> {
        let Some((manifest, seq)) = self.current_manifest() else {
            return Err(ProtocolError::bad_request("binary chunk without a pending scene message"));
        };

        // Cabeçalho + payload emprestado do quadro; nada é copiado ainda.
        let (header, payload) = match BlobHeader::decode(frame, &self.limits, Some(&manifest)) {
            Ok(decoded) => decoded,
            Err(error) => return self.fail_blob(seq, error, state.revision()),
        };
        if header.kind != BlobKind::Scene {
            return self.fail_blob(seq, ProtocolError::bad_request("scene channel accepts only kind=1 blobs"), state.revision());
        }

        let mut setup_error = None;
        let pushed = {
            let Some(pending) = self.pending.as_mut() else {
                return Err(ProtocolError::bad_request("binary chunk without a pending scene message"));
            };
            if header.blob_id != pending.manifests[pending.next_blob].id {
                Some(Err(ProtocolError::bad_request("binary chunk blobId is not the pending blob")))
            } else {
                if pending.reassembler.is_none() {
                    match BlobReassembler::new(pending.manifests[pending.next_blob].clone(), &self.limits) {
                        Ok(reassembler) => pending.reassembler = Some(reassembler),
                        Err(error) => setup_error = Some(error),
                    }
                }
                match setup_error {
                    Some(_) => None,
                    None => pending.reassembler.as_mut().map(|reassembler| reassembler.push(&header, payload)),
                }
            }
        };

        if let Some(error) = setup_error {
            return self.fail_blob(seq, error, state.revision());
        }
        let complete = match pushed {
            Some(Ok(complete)) => complete,
            Some(Err(error)) => return self.fail_blob(seq, error, state.revision()),
            None => return Err(ProtocolError::internal("reassembler missing after header validation")),
        };

        if !complete {
            let chunks = self.pending.as_ref().map_or(0, PendingScene::chunks_left);
            return Ok(SceneResponse::awaiting(seq, chunks, state.revision()));
        }

        let Some(pending) = self.pending.as_mut() else {
            return Err(ProtocolError::internal("pending scene disappeared"));
        };
        let bytes = pending
            .reassembler
            .take()
            .ok_or_else(|| ProtocolError::internal("blob completed without a reassembler"))?
            .into_bytes();
        let blob_id = u64::from(pending.manifests[pending.next_blob].id);
        pending.blobs.insert(blob_id, bytes);
        pending.next_blob += 1;

        if pending.next_blob < pending.manifests.len() {
            let chunks: usize = pending.manifests[pending.next_blob..].iter().map(|manifest| manifest.chunks as usize).sum();
            return Ok(SceneResponse::awaiting(seq, chunks, state.revision()));
        }

        let Some(pending) = self.pending.take() else {
            return Err(ProtocolError::internal("pending scene disappeared after the last chunk"));
        };
        self.finish(pending.seq, pending.is_delta, pending.value, &pending.blobs, state)
    }

    /// Timeout do ack de cena com blobs: 120 s (`PROTOCOLO §1.5`). Estourou = `blob_timeout` e o
    /// parcial é descartado; não é fatal.
    pub fn poll_timeout(&mut self, now_ms: u64, state: &SceneState) -> Option<SceneResponse> {
        let pending = self.pending.as_ref()?;
        if now_ms.saturating_sub(pending.started_ms) < SCENE_ACK_TIMEOUT_MS {
            return None;
        }
        let seq = pending.seq;
        self.pending = None;
        Some(SceneResponse::resync(
            Some(seq),
            ResyncReason::BlobTimeout,
            None,
            state.revision(),
            Some(ProtocolError::new(ErrorCode::BlobTimeout, "scene blob did not complete within 120 s")),
        ))
    }

    /// Descarta um parcial (ex.: conexão caiu). No reconnect, `hello.resume` decide snapshot/delta.
    pub fn discard_pending(&mut self) {
        self.pending = None;
    }

    fn current_manifest(&self) -> Option<(BlobManifest, u32)> {
        let pending = self.pending.as_ref()?;
        Some((pending.manifests.get(pending.next_blob)?.clone(), pending.seq))
    }

    /// Aplica a unidade lógica completa. `ack` só é emitido depois de todos os hashes conferidos.
    fn finish(&self, seq: u32, is_delta: bool, value: Value, blobs: &BlobSet, state: &mut SceneState) -> Result<SceneResponse, ProtocolError> {
        let revision = state.revision();
        if is_delta {
            let delta: SceneDelta = serde_json::from_value(value).map_err(|error| ProtocolError::bad_request(format!("scene.delta: {error}")))?;
            match state.apply_delta(delta, blobs) {
                Ok(outcome) => Ok(applied(seq, outcome, state.take_warnings())),
                Err(error) => apply_failure(Some(seq), Some(seq), error, revision),
            }
        } else {
            let snapshot: SceneSnapshot = serde_json::from_value(value).map_err(|error| ProtocolError::bad_request(format!("scene.snapshot: {error}")))?;
            match state.apply_snapshot(snapshot, blobs) {
                Ok(outcome) => Ok(applied(seq, outcome, state.take_warnings())),
                // `PROTOCOLO §3.1`: snapshot acima do limite é `scene_too_large` fatal, não resync.
                Err(ApplyError::Limit(message)) => Err(ProtocolError::scene_too_large(message)),
                Err(error) => apply_failure(Some(seq), Some(seq), error, revision),
            }
        }
    }

    /// Erro de blob: hash divergente é `blob_hash` (não fatal); violação de ordem/manifesto é
    /// `bad_request` fatal e não vira resync (`PROTOCOLO §1.4/§3.3`).
    fn fail_blob(&mut self, seq: u32, error: ProtocolError, revision: u64) -> Result<SceneResponse, ProtocolError> {
        self.pending = None;
        match error.code {
            ErrorCode::BadBlob => Ok(SceneResponse::resync(Some(seq), ResyncReason::BlobHash, None, revision, Some(error))),
            _ => {
                let mut fatal = error;
                fatal.fatal = true;
                Err(fatal)
            }
        }
    }
}

fn applied(seq: u32, outcome: ApplyOutcome, warnings: Vec<SceneWarning>) -> SceneResponse {
    match outcome {
        ApplyOutcome::Applied { revision } => SceneResponse::applied(seq, revision, false, warnings),
        ApplyOutcome::Buffered { revision } => SceneResponse::applied(seq, revision, true, warnings),
    }
}

/// Erro de aplicação: resync quando há motivo; `invalid_scene` é recusa sem snapshot novo.
fn apply_failure(seq: Option<u32>, ack: Option<u32>, error: ApplyError, revision: u64) -> Result<SceneResponse, ProtocolError> {
    match error.resync_reason() {
        Some(reason) => Ok(SceneResponse::resync(seq, reason, ack, revision, None)),
        None => {
            let detail = match &error {
                ApplyError::InvalidScene(issues) => issues
                    .first()
                    .map_or_else(|| "invalid scene".to_owned(), |issue| format!("{}: {}", issue.field, issue.message)),
                other => format!("{other:?}"),
            };
            Err(ProtocolError::bad_request(format!("invalid scene: {detail}")))
        }
    }
}

/// Manifestos com o `seq` do envelope aplicado (`scene.delta` não tem o atalho de `scene.snapshot`).
fn attach_seq(seq: Option<u32>, blobs: Option<&[BlobManifest]>) -> Vec<BlobManifest> {
    let seq = seq.unwrap_or_default();
    blobs
        .unwrap_or_default()
        .iter()
        .map(|blob| {
            let mut blob = blob.clone();
            blob.seq = seq;
            blob
        })
        .collect()
}

/// Monta a mensagem `scene.resync` numerada (`PROTOCOLO §3.3`).
#[must_use]
pub fn resync_message(reason: ResyncReason, seq: u32, id: impl Into<String>) -> Message {
    Message::SceneResync(SceneResyncMsg {
        envelope: Envelope {
            seq: Some(seq),
            id: Some(id.into()),
            re: None,
        },
        reason,
    })
}
