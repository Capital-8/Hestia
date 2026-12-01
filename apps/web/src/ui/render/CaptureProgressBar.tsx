/**
 * Faixa da captura em andamento (W35a): barra, amostras feitas/total, tempo decorrido e
 * estimado, **Cancelar** (`render.cancel`) e **Parar e salvar** (`render.job.stop`).
 *
 * O quadro exibido no canvas é o acumulado que o sidecar publica no canal da prévia; esta faixa
 * só lê o snapshot da sessão (sem pixel, sem segundo canal). O relógio local só atualiza o
 * "decorrido"; a fração vem do progresso monotônico do job.
 */

import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';

export interface CaptureProgressState {
  jobId: string;
  kind?: 'still' | 'video';
  phase: string;
  fraction: number;
  samplesDone: number | null;
  totalSamples: number | null;
  frame?: number | null;
  totalFrames?: number | null;
  paused?: boolean;
  etaMs: number | null;
  /** W75: etapa da preparação (`pipelines | clouds | gi`); `null` nas amostras. */
  stage: string | null;
  startedAt: number;
  stopRequested: boolean;
}

export interface CaptureProgressBarProps {
  captura: CaptureProgressState;
  onCancel: () => void;
  onStopAndSave: () => void;
  onPauseVideo?: () => void;
  onResumeVideo?: () => void;
  /** Relógio injetável no teste. */
  agora?: () => number;
}

/** Duração curta e neutra (`0:07`, `2:03`); o idioma não muda números. */
export function formatarDuracao(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '—';
  const total = Math.round(ms / 1000);
  const minutos = Math.floor(total / 60);
  const segundos = total % 60;
  return `${minutos}:${String(segundos).padStart(2, '0')}`;
}

const relogioPadrao = (): number => Date.now();

export function CaptureProgressBar({
  captura,
  onCancel,
  onStopAndSave,
  onPauseVideo,
  onResumeVideo,
  agora,
}: CaptureProgressBarProps): ReactElement {
  const { t } = useT();
  const relogio = agora ?? relogioPadrao;
  const [agoraMs, setAgoraMs] = useState(relogio);
  useEffect(() => {
    const id = setInterval(() => setAgoraMs(relogio()), 250);
    return () => clearInterval(id);
  }, [relogio]);
  const decorrido = Math.max(0, agoraMs - captura.startedAt);
  const isVideo = captura.kind === 'video';
  const total = captura.totalSamples === null ? '—' : String(captura.totalSamples);
  const feitas = captura.samplesDone === null ? '—' : String(captura.samplesDone);
  const quadroFeito = captura.frame ?? 0;
  const quadroTotal = captura.totalFrames ?? 0;
  // W75: durante a preparação ou denoising por IA a linha mostra a etapa correspondente.
  const preparando = captura.stage !== null || captura.phase === 'preparing' || captura.phase === 'denoising';
  const etapa =
    captura.stage === 'pipelines'
      ? t('rv_capture_stage_pipelines')
      : captura.stage === 'clouds'
        ? t('rv_capture_stage_clouds')
        : captura.stage === 'gi'
          ? t('rv_capture_stage_gi')
          : captura.phase === 'denoising'
            ? t('rv_capture_stage_denoising')
            : t('rv_capture_stage');
  return (
    <div className="rv-capture" role="status" aria-live="polite" data-job={captura.jobId} data-phase={captura.phase} data-kind={captura.kind ?? 'still'}>
      <p className="rv-capture-title">{t(isVideo ? 'rv_video_progress_title' : 'rv_capture_progress_title')}</p>
      <progress className="rv-capture-progress" value={Math.max(0, Math.min(1, captura.fraction))} max={1} />
      {preparando ? (
        <p className="rv-capture-line" data-testid="capture-stage" data-stage={captura.stage ?? captura.phase}>
          {etapa}
        </p>
      ) : null}
      {isVideo ? (
        <p className="rv-capture-line" data-testid="video-frames">
          {t('rv_video_progress_frames', { frame: quadroFeito, total: quadroTotal })}
        </p>
      ) : (
        <p className="rv-capture-line" data-testid="capture-samples">
          {t('rv_capture_samples', { done: feitas, total })}
        </p>
      )}
      <p className="rv-capture-line" data-testid="capture-times">
        {t('rv_capture_elapsed', { time: formatarDuracao(decorrido) })} · {t('rv_capture_eta', { time: formatarDuracao(captura.etaMs) })}
      </p>
      <div className="rv-capture-actions">
        <button type="button" className="rv-capture-button" onClick={onCancel} disabled={captura.stopRequested}>
          {t('rv_capture_cancel')}
        </button>
        {isVideo ? (
          <button
            type="button"
            className="rv-capture-button rv-capture-button-primary"
            onClick={captura.paused ? onResumeVideo : onPauseVideo}
          >
            {t(captura.paused ? 'rv_video_resume' : 'rv_video_pause')}
          </button>
        ) : (
          <button
            type="button"
            className="rv-capture-button rv-capture-button-primary"
            onClick={onStopAndSave}
            disabled={captura.stopRequested}
          >
            {captura.stopRequested ? t('rv_capture_saving') : t('rv_capture_stop_save')}
          </button>
        )}
      </div>
    </div>
  );
}
